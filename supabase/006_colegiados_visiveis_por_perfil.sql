-- Hub de Mediação: colegiados visíveis por perfil (pedido de Alexandre em 10/12/2026)
-- Cada colegiado ganha a lista de perfis que podem VÊ-LO (acompanhar matérias,
-- deliberadas e apuração), separada de quem VOTA. Quem vota sempre vê o seu.
-- Vale também para colegiado aberto: pessoas logadas com o perfil marcado
-- acompanham pelo Plenário e votam pelo endereço público, com CPF.
begin;

alter table hub.colegiados add column if not exists perfis_visiveis text[] not null default '{}';

-- vê = vota (apto) OU tem um dos perfis marcados como "pode ver"
create or replace function hub.colegiado_visivel(p_colegiado uuid, p_usuario uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_usuario is not null and (hub.colegiado_apto(p_colegiado, p_usuario) or exists (
    select 1 from hub.colegiados c join hub.perfis p on p.id = p_usuario
     where c.id = p_colegiado and c.ativo and p.perfil = any (c.perfis_visiveis)));
$$;
revoke execute on function hub.colegiado_visivel(uuid, uuid) from public, anon, authenticated;

create or replace function hub.colegiado_listar_gestao() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform hub.colegiado_exigir_gestao();
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'nome', c.nome, 'descricao', c.descricao, 'modo', c.modo, 'perfis_aptos', c.perfis_aptos, 'perfis_visiveis', c.perfis_visiveis,
      'codigo_publico', c.codigo_publico, 'restringir_cpfs', c.restringir_cpfs, 'ativo', c.ativo,
      'membros', (select coalesce(jsonb_agg(m.usuario_id), '[]') from hub.colegiado_membros m where m.colegiado_id = c.id),
      'qtd_cpfs', (select count(*) from hub.colegiado_cpfs x where x.colegiado_id = c.id),
      'total_aptos', hub.colegiado_total_aptos(c.id),
      'materias', (select coalesce(jsonb_agg(hub.colegiado_materia_json(m) ||
                     jsonb_build_object('votaram', (select count(*) from hub.colegiado_votos v where v.materia_id = m.id))
                     order by m.data_inicial desc nulls first, m.criado_em desc), '[]')
                   from hub.colegiado_materias m where m.colegiado_id = c.id)
    ) order by c.ativo desc, c.nome), '[]') from hub.colegiados c);
end $$;

create or replace function hub.colegiado_salvar(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid := nullif(p->>'id','')::uuid; v_modo text; c jsonb; v_invalidos int := 0; v_cpf text;
begin
  perform hub.colegiado_exigir_gestao();
  v_modo := case when p->>'modo' = 'aberto' then 'aberto' else 'membros' end;
  if trim(coalesce(p->>'nome','')) = '' then raise exception 'Dê um nome ao colegiado.'; end if;
  if v_id is null then
    insert into hub.colegiados (nome, criado_por) values (trim(p->>'nome'), auth.uid()) returning id into v_id;
  end if;
  update hub.colegiados set
    nome = trim(p->>'nome'), descricao = nullif(trim(coalesce(p->>'descricao','')), ''), modo = v_modo,
    perfis_aptos = case when v_modo = 'membros' then
                     coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(p->'perfis_aptos','[]')) x), '{}')
                   else '{}' end,
    perfis_visiveis = coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(p->'perfis_visiveis','[]')) x), '{}'),
    restringir_cpfs = v_modo = 'aberto' and coalesce((p->>'restringir_cpfs')::boolean, false),
    codigo_publico = case when v_modo = 'aberto' then coalesce(codigo_publico, hub.colegiado_codigo_publico()) else codigo_publico end,
    ativo = coalesce((p->>'ativo')::boolean, true), atualizado_em = now()
  where id = v_id;
  if not found then raise exception 'Colegiado não encontrado.'; end if;

  delete from hub.colegiado_membros where colegiado_id = v_id;
  if v_modo = 'membros' then
    insert into hub.colegiado_membros (colegiado_id, usuario_id)
    select v_id, x::uuid from jsonb_array_elements_text(coalesce(p->'membros','[]')) x
     where exists (select 1 from hub.perfis pf where pf.id = x::uuid)
    on conflict do nothing;
  end if;

  if coalesce((p->>'cpfs_substituir')::boolean, false) then
    delete from hub.colegiado_cpfs where colegiado_id = v_id;
  end if;
  for c in select * from jsonb_array_elements(coalesce(p->'cpfs_novos','[]')) loop
    v_cpf := regexp_replace(coalesce(c->>'cpf',''), '\D', '', 'g');
    if not hub.cpf_valido(v_cpf) then v_invalidos := v_invalidos + 1; continue; end if;
    insert into hub.colegiado_cpfs (colegiado_id, cpf_hash, nome)
    values (v_id, hub.cpf_hash(v_cpf), nullif(trim(coalesce(c->>'nome','')), ''))
    on conflict (colegiado_id, cpf_hash) do update set nome = coalesce(excluded.nome, hub.colegiado_cpfs.nome);
  end loop;

  return jsonb_build_object('ok', true, 'id', v_id, 'cpfs_invalidos', v_invalidos);
end $$;

create or replace function hub.plenario_listar() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare eu uuid := auth.uid();
begin
  if eu is null then raise exception 'Entre com seu e-mail e senha.'; end if;
  return (select coalesce(jsonb_agg(hub.colegiado_materia_json(m) || jsonb_build_object(
      'colegiado_nome', c.nome,
      'posso_votar', hub.colegiado_apto(c.id, eu),
      'modo', c.modo,
      'codigo_publico', case when c.modo = 'aberto' then c.codigo_publico end,
      'meu_voto', (select v.voto from hub.colegiado_votos v where v.materia_id = m.id and v.usuario_id = eu),
      'votaram', (select count(*) from hub.colegiado_votos v where v.materia_id = m.id),
      -- resultado só circula depois de lavrado (encerrada + texto do resultado)
      'resultado', case when m.votacao_encerrada and m.resultado is not null then m.resultado end,
      'deliberada', m.votacao_encerrada and m.resultado is not null)
    order by m.data_final nulls last, m.criado_em), '[]')
    from hub.colegiado_materias m join hub.colegiados c on c.id = m.colegiado_id
   where m.ativa and hub.colegiado_visivel(c.id, eu));
end $$;

create or replace function hub.plenario_painel(p_materia uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare eu uuid := auth.uid(); m hub.colegiado_materias; gestao boolean := hub.eh_gestao(); v_total int;
begin
  select * into m from hub.colegiado_materias where id = p_materia;
  if m.id is null then raise exception 'Matéria não encontrada.'; end if;
  if not gestao and not hub.colegiado_visivel(m.colegiado_id, eu) then raise exception 'Sem acesso a esta matéria.'; end if;
  v_total := hub.colegiado_total_aptos(m.colegiado_id);
  return jsonb_build_object('ok', true, 'materia', hub.colegiado_materia_json(m),
    'aptos', v_total,
    'votaram', (select count(*) from hub.colegiado_votos where materia_id = m.id),
    'brancos', (select count(*) from hub.colegiado_votos where materia_id = m.id and voto = 'branco'),
    'nulos', (select count(*) from hub.colegiado_votos where materia_id = m.id and voto = 'nulo'),
    'apuracao', hub.colegiado_apuracao(m.id),
    'pode_moderar', gestao,
    'comentarios', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'nome', v.nome_votante,
                      'texto', v.comentario, 'quando', v.criado_em, 'oculto', v.comentario_oculto)
                      order by v.criado_em desc), '[]')
                    from hub.colegiado_votos v
                   where v.materia_id = m.id and v.comentario is not null
                     and (gestao or (m.comentarios_visibilidade = 'todos' and not v.comentario_oculto))));
end $$;

notify pgrst, 'reload schema';
commit;
