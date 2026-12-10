-- Hub de Mediação: fórum de discussão por matéria (pedido de Alexandre em 10/12/2026)
-- Enquanto o Plenário recebe os votos, o debate em texto acontece no fórum da matéria.
--  - Abre numa data própria (antes da votação) ou, sem data, junto com a votação.
--  - Fecha junto com a votação (data final ou "votação encerrada").
--  - Depois de fechado, fica só para CONSULTA de quem votou naquela matéria (e da gestão).
--  - Enquanto aberto: escreve quem pode votar; lê quem pode votar ou pode ver o colegiado.
--  - Colegiado aberto (sem login): escreve e consulta informando CPF, com as mesmas regras do voto.
begin;

alter table hub.colegiado_materias
  add column if not exists forum_ativo boolean not null default false,
  add column if not exists forum_inicio date;

create table if not exists hub.colegiado_forum (
  id uuid primary key default gen_random_uuid(),
  materia_id uuid not null references hub.colegiado_materias(id) on delete cascade,
  usuario_id uuid references auth.users(id) on delete set null,
  cpf_hash text,
  nome text not null,
  texto text not null check (length(trim(texto)) between 1 and 4000),
  oculto boolean not null default false,
  criado_em timestamptz not null default now(),
  check ((usuario_id is not null) <> (cpf_hash is not null))
);
create index if not exists colegiado_forum_materia on hub.colegiado_forum (materia_id, criado_em);
alter table hub.colegiado_forum enable row level security;
revoke all on hub.colegiado_forum from public, anon, authenticated;

-- 'sem_forum' | 'aguardando' | 'aberto' | 'encerrado'
create or replace function hub.forum_estado(m hub.colegiado_materias) returns text
language sql stable set search_path = '' as $$
  select case
    when not m.forum_ativo then 'sem_forum'
    when m.votacao_encerrada or hub.situacao_periodo(m.data_inicial, m.data_final) = 'encerrada' then 'encerrado'
    when coalesce(m.forum_inicio, m.data_inicial) is not null
         and (now() at time zone 'America/Sao_Paulo')::date < coalesce(m.forum_inicio, m.data_inicial) then 'aguardando'
    else 'aberto' end;
$$;

create or replace function hub.colegiado_materia_json(m hub.colegiado_materias) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'colegiado_id', m.colegiado_id, 'ementa', m.ementa, 'tipo', m.tipo,
    'justificativa', m.justificativa, 'numero_pauta', m.numero_pauta,
    'data_inicial', m.data_inicial, 'data_final', m.data_final, 'perguntas', m.perguntas,
    'comentario_modo', m.comentario_modo, 'comentarios_visibilidade', m.comentarios_visibilidade,
    'votacao_encerrada', m.votacao_encerrada, 'resultado', m.resultado, 'ativa', m.ativa,
    'situacao', case when m.votacao_encerrada then 'encerrada' else hub.situacao_periodo(m.data_inicial, m.data_final) end,
    'forum_ativo', m.forum_ativo, 'forum_inicio', m.forum_inicio, 'forum_estado', hub.forum_estado(m));
$$;

create or replace function hub.colegiado_materia_salvar(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid := nullif(p->>'id','')::uuid; v_perg jsonb;
begin
  perform hub.colegiado_exigir_gestao();
  if trim(coalesce(p->>'ementa','')) = '' then raise exception 'A Ementa é obrigatória.'; end if;
  if nullif(p->>'data_final','') < nullif(p->>'data_inicial','') then
    raise exception 'A Data Final não pode ser anterior à Data Inicial.';
  end if;
  if nullif(p->>'forum_inicio','') > nullif(p->>'data_final','') then
    raise exception 'O fórum não pode abrir depois do fim da votação.';
  end if;
  v_perg := hub.colegiado_normalizar_perguntas(p->'perguntas');
  if v_id is null then
    insert into hub.colegiado_materias (colegiado_id, ementa, criado_por)
    values ((p->>'colegiado_id')::uuid, trim(p->>'ementa'), auth.uid()) returning id into v_id;
  end if;
  update hub.colegiado_materias set
    ementa = trim(p->>'ementa'), tipo = nullif(trim(coalesce(p->>'tipo','')), ''),
    justificativa = nullif(trim(coalesce(p->>'justificativa','')), ''),
    numero_pauta = nullif(trim(coalesce(p->>'numero_pauta','')), ''),
    data_inicial = nullif(p->>'data_inicial','')::date, data_final = nullif(p->>'data_final','')::date,
    perguntas = v_perg,
    comentario_modo = case when p->>'comentario_modo' in ('nao','obrigatorio') then p->>'comentario_modo' else 'opcional' end,
    comentarios_visibilidade = case when p->>'comentarios_visibilidade' = 'todos' then 'todos' else 'coordenacao' end,
    votacao_encerrada = coalesce((p->>'votacao_encerrada')::boolean, false),
    resultado = nullif(trim(coalesce(p->>'resultado','')), ''),
    forum_ativo = coalesce((p->>'forum_ativo')::boolean, false),
    forum_inicio = case when coalesce((p->>'forum_ativo')::boolean, false) then nullif(p->>'forum_inicio','')::date end,
    ativa = coalesce((p->>'ativa')::boolean, true), atualizado_em = now()
  where id = v_id;
  if not found then raise exception 'Matéria não encontrada.'; end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function hub.forum_mensagens(p_materia uuid, p_gestao boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'nome', f.nome, 'texto', f.texto, 'quando', f.criado_em,
           'oculto', f.oculto) order by f.criado_em), '[]')
    from hub.colegiado_forum f where f.materia_id = p_materia and (p_gestao or not f.oculto);
$$;

-- ---------------------------------------------------------------- com login
create or replace function hub.forum_ler(p_materia uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare eu uuid := auth.uid(); m hub.colegiado_materias; gestao boolean := hub.eh_gestao(); v_estado text; v_apto boolean; v_votou boolean;
begin
  select * into m from hub.colegiado_materias where id = p_materia;
  if m.id is null or not m.forum_ativo then raise exception 'Esta matéria não tem fórum.'; end if;
  v_estado := hub.forum_estado(m);
  v_apto := hub.colegiado_apto(m.colegiado_id, eu);
  v_votou := exists (select 1 from hub.colegiado_votos where materia_id = m.id and usuario_id = eu);
  if not gestao then
    if v_estado = 'encerrado' and not v_votou then
      raise exception 'O fórum desta matéria foi encerrado e fica disponível só para quem votou.'; end if;
    if v_estado <> 'encerrado' and not hub.colegiado_visivel(m.colegiado_id, eu) then
      raise exception 'Sem acesso a este fórum.'; end if;
  end if;
  return jsonb_build_object('ok', true, 'estado', v_estado, 'ementa', m.ementa, 'forum_inicio', m.forum_inicio,
    'data_inicial', m.data_inicial, 'data_final', m.data_final,
    'pode_escrever', v_estado = 'aberto' and v_apto, 'pode_moderar', gestao,
    'mensagens', case when v_estado = 'aguardando' and not gestao then '[]'::jsonb else hub.forum_mensagens(m.id, gestao) end);
end $$;

create or replace function hub.forum_postar(p_materia uuid, p_texto text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare eu uuid := auth.uid(); m hub.colegiado_materias; v_nome text; v_texto text := trim(coalesce(p_texto,''));
begin
  select * into m from hub.colegiado_materias where id = p_materia;
  if m.id is null or not m.forum_ativo then raise exception 'Esta matéria não tem fórum.'; end if;
  if hub.forum_estado(m) <> 'aberto' then raise exception 'O fórum desta matéria não está aberto.'; end if;
  if not hub.colegiado_apto(m.colegiado_id, eu) then raise exception 'Só quem vota nesta matéria escreve no fórum.'; end if;
  if v_texto = '' then raise exception 'Escreva a mensagem.'; end if;
  if length(v_texto) > 4000 then raise exception 'Mensagem longa demais (máximo de 4.000 caracteres).'; end if;
  select coalesce(nullif(p.nome,''), u.email) into v_nome from auth.users u left join hub.perfis p on p.id = u.id where u.id = eu;
  insert into hub.colegiado_forum (materia_id, usuario_id, nome, texto) values (m.id, eu, v_nome, v_texto);
  return jsonb_build_object('ok', true);
end $$;

create or replace function hub.forum_ocultar(p_mensagem uuid, p_oculto boolean) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform hub.colegiado_exigir_gestao();
  update hub.colegiado_forum set oculto = coalesce(p_oculto, false) where id = p_mensagem;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- sem login (colegiado aberto, por CPF)
create or replace function hub.publico_forum_ler(p_codigo text, p_materia uuid, p_cpf text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c hub.colegiados; m hub.colegiado_materias; v_estado text; v_origem text := hub._origem();
begin
  select * into c from hub.colegiados where codigo_publico = upper(trim(coalesce(p_codigo,''))) and modo = 'aberto' and ativo;
  select * into m from hub.colegiado_materias where id = p_materia and colegiado_id = c.id and ativa and forum_ativo;
  if c.id is null or m.id is null then return jsonb_build_object('ok', false, 'motivo', 'nao_encontrado'); end if;
  v_estado := hub.forum_estado(m);
  if v_estado = 'aguardando' then return jsonb_build_object('ok', true, 'estado', v_estado, 'mensagens', '[]'::jsonb); end if;
  if v_estado = 'encerrado' then
    if (select count(*) from hub.acesso_tentativas where tipo = 'voto_cpf' and origem = v_origem and not acertou
          and criado_em > now() - interval '10 minutes') >= 20 then
      return jsonb_build_object('ok', false, 'motivo', 'muitas_tentativas'); end if;
    if not hub.cpf_valido(p_cpf) or not exists (select 1 from hub.colegiado_votos where materia_id = m.id and cpf_hash = hub.cpf_hash(p_cpf)) then
      insert into hub.acesso_tentativas (tipo, origem, processo_chave, acertou) values ('voto_cpf', v_origem, null, false);
      return jsonb_build_object('ok', false, 'motivo', 'so_quem_votou');
    end if;
  end if;
  return jsonb_build_object('ok', true, 'estado', v_estado, 'mensagens', hub.forum_mensagens(m.id, false));
end $$;

create or replace function hub.publico_forum_postar_interno(p_codigo text, p_materia uuid, p_cpf text, p_nome text, p_texto text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c hub.colegiados; m hub.colegiado_materias; v_hash text; v_nome text := nullif(trim(coalesce(p_nome,'')), '');
        v_nome_lista text; v_texto text := trim(coalesce(p_texto,''));
begin
  select * into c from hub.colegiados where codigo_publico = upper(trim(coalesce(p_codigo,''))) and modo = 'aberto' and ativo;
  select * into m from hub.colegiado_materias where id = p_materia and colegiado_id = c.id and ativa and forum_ativo;
  if c.id is null or m.id is null then return jsonb_build_object('ok', false, 'motivo', 'nao_encontrado'); end if;
  if hub.forum_estado(m) <> 'aberto' then return jsonb_build_object('ok', false, 'motivo', 'forum_fechado'); end if;
  if not hub.cpf_valido(p_cpf) then return jsonb_build_object('ok', false, 'motivo', 'cpf_invalido'); end if;
  v_hash := hub.cpf_hash(p_cpf);
  if c.restringir_cpfs then
    select nome into v_nome_lista from hub.colegiado_cpfs where colegiado_id = c.id and cpf_hash = v_hash;
    if not found then return jsonb_build_object('ok', false, 'motivo', 'cpf_fora_da_lista'); end if;
    v_nome := coalesce(v_nome, v_nome_lista);
  end if;
  if v_nome is null then return jsonb_build_object('ok', false, 'motivo', 'sem_nome'); end if;
  if v_texto = '' or length(v_texto) > 4000 then return jsonb_build_object('ok', false, 'motivo', 'texto_invalido'); end if;
  -- freio: até 30 mensagens por CPF por hora em cada matéria
  if (select count(*) from hub.colegiado_forum where materia_id = m.id and cpf_hash = v_hash
        and criado_em > now() - interval '1 hour') >= 30 then
    return jsonb_build_object('ok', false, 'motivo', 'muitas_mensagens'); end if;
  insert into hub.colegiado_forum (materia_id, cpf_hash, nome, texto) values (m.id, v_hash, left(v_nome, 120), v_texto);
  return jsonb_build_object('ok', true);
end $$;

create or replace function hub.publico_forum_postar(p_codigo text, p_materia uuid, p_cpf text, p_nome text, p_texto text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_origem text := hub._origem(); r jsonb;
begin
  if (select count(*) from hub.acesso_tentativas where tipo = 'voto_cpf' and origem = v_origem and not acertou
        and criado_em > now() - interval '10 minutes') >= 20 then
    return jsonb_build_object('ok', false, 'motivo', 'muitas_tentativas');
  end if;
  r := hub.publico_forum_postar_interno(p_codigo, p_materia, p_cpf, p_nome, p_texto);
  if not coalesce((r->>'ok')::boolean, false) and r->>'motivo' in ('cpf_invalido', 'cpf_fora_da_lista') then
    insert into hub.acesso_tentativas (tipo, origem, processo_chave, acertou) values ('voto_cpf', v_origem, null, false);
  end if;
  return r;
end $$;

-- ---------------------------------------------------------------- permissões
revoke execute on function hub.forum_estado(hub.colegiado_materias), hub.forum_mensagens(uuid, boolean),
  hub.publico_forum_postar_interno(text, uuid, text, text, text) from public, anon, authenticated;
revoke execute on function hub.forum_ler(uuid), hub.forum_postar(uuid, text), hub.forum_ocultar(uuid, boolean),
  hub.publico_forum_ler(text, uuid, text), hub.publico_forum_postar(text, uuid, text, text, text) from public;
grant execute on function hub.forum_ler(uuid), hub.forum_postar(uuid, text), hub.forum_ocultar(uuid, boolean) to authenticated;
grant execute on function hub.publico_forum_ler(text, uuid, text), hub.publico_forum_postar(text, uuid, text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
