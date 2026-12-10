-- Hub de Mediação: fóruns de discussão independentes (pedido de Alexandre em 10/12/2026)
-- Fóruns próprios, sem ligação com matéria de colegiado.
--  - A gestão escolhe os PERFIS que veem cada fórum (quem vê também escreve, enquanto aberto).
--  - Período próprio: antes do início "aguardando" (ninguém lê ainda), dentro do período "aberto",
--    depois do fim "encerrado" (só consulta). "Ativo" desmarcado tira o fórum de circulação.
--  - Só com login. A gestão (gestor/equipe) vê e modera todos.
begin;

create table hub.foruns (
  id uuid primary key default gen_random_uuid(),
  titulo text not null check (length(trim(titulo)) > 0),
  descricao text,
  perfis_visiveis text[] not null default '{}',
  data_inicio date,
  data_fim date,
  ativo boolean not null default true,
  criado_por uuid references auth.users(id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  check (data_fim is null or data_inicio is null or data_fim >= data_inicio)
);

create table hub.foruns_mensagens (
  id uuid primary key default gen_random_uuid(),
  forum_id uuid not null references hub.foruns(id) on delete cascade,
  usuario_id uuid references auth.users(id) on delete set null,
  nome text not null,
  texto text not null check (length(trim(texto)) between 1 and 4000),
  oculto boolean not null default false,
  criado_em timestamptz not null default now()
);
create index foruns_mensagens_forum on hub.foruns_mensagens (forum_id, criado_em);

alter table hub.foruns enable row level security;
alter table hub.foruns_mensagens enable row level security;
revoke all on hub.foruns, hub.foruns_mensagens from public, anon, authenticated;

-- 'inativo' | 'aguardando' | 'aberto' | 'encerrado'
create or replace function hub.forum_livre_estado(f hub.foruns) returns text
language sql stable set search_path = '' as $$
  select case when not f.ativo then 'inativo'
    else case hub.situacao_periodo(f.data_inicio, f.data_fim)
           when 'aberta' then 'aberto' when 'encerrada' then 'encerrado' else 'aguardando' end end;
$$;

create or replace function hub.forum_livre_visivel(p_forum uuid, p_usuario uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from hub.foruns f join hub.perfis p on p.id = p_usuario
                  where f.id = p_forum and f.ativo and p.perfil = any (f.perfis_visiveis));
$$;

create or replace function hub.forum_livre_json(f hub.foruns) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', f.id, 'titulo', f.titulo, 'descricao', f.descricao,
    'perfis_visiveis', f.perfis_visiveis, 'data_inicio', f.data_inicio, 'data_fim', f.data_fim,
    'ativo', f.ativo, 'estado', hub.forum_livre_estado(f),
    'mensagens', (select count(*) from hub.foruns_mensagens m where m.forum_id = f.id and not m.oculto),
    'ultima', (select max(criado_em) from hub.foruns_mensagens m where m.forum_id = f.id and not m.oculto));
$$;

-- lista de fóruns que a pessoa vê (gestão: todos)
create or replace function hub.foruns_listar() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare eu uuid := auth.uid(); gestao boolean := hub.eh_gestao();
begin
  if eu is null then raise exception 'Entre com seu e-mail e senha.'; end if;
  return (select coalesce(jsonb_agg(hub.forum_livre_json(f)
            order by (hub.forum_livre_estado(f) = 'aberto') desc, f.data_fim nulls last, f.criado_em desc), '[]')
            from hub.foruns f where gestao or hub.forum_livre_visivel(f.id, eu));
end $$;

create or replace function hub.forum_livre_ler(p_forum uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare eu uuid := auth.uid(); f hub.foruns; gestao boolean := hub.eh_gestao(); v_estado text;
begin
  select * into f from hub.foruns where id = p_forum;
  if f.id is null or (not gestao and not hub.forum_livre_visivel(f.id, eu)) then raise exception 'Fórum não encontrado.'; end if;
  v_estado := hub.forum_livre_estado(f);
  return jsonb_build_object('ok', true, 'titulo', f.titulo, 'descricao', f.descricao, 'estado', v_estado,
    'data_inicio', f.data_inicio, 'data_fim', f.data_fim,
    'pode_escrever', v_estado = 'aberto', 'pode_moderar', gestao,
    'mensagens', case when v_estado = 'aguardando' and not gestao then '[]'::jsonb else
      (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'nome', m.nome, 'texto', m.texto,
              'quando', m.criado_em, 'oculto', m.oculto) order by m.criado_em), '[]')
         from hub.foruns_mensagens m where m.forum_id = f.id and (gestao or not m.oculto)) end);
end $$;

create or replace function hub.forum_livre_postar(p_forum uuid, p_texto text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare eu uuid := auth.uid(); f hub.foruns; v_nome text; v_texto text := trim(coalesce(p_texto,''));
begin
  select * into f from hub.foruns where id = p_forum;
  if f.id is null or (not hub.eh_gestao() and not hub.forum_livre_visivel(f.id, eu)) then raise exception 'Fórum não encontrado.'; end if;
  if hub.forum_livre_estado(f) <> 'aberto' then raise exception 'Este fórum não está aberto.'; end if;
  if v_texto = '' then raise exception 'Escreva a mensagem.'; end if;
  if length(v_texto) > 4000 then raise exception 'Mensagem longa demais (máximo de 4.000 caracteres).'; end if;
  select coalesce(nullif(p.nome,''), u.email) into v_nome from auth.users u left join hub.perfis p on p.id = u.id where u.id = eu;
  insert into hub.foruns_mensagens (forum_id, usuario_id, nome, texto) values (f.id, eu, v_nome, v_texto);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- gestão
create or replace function hub.forum_livre_salvar(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid := nullif(p->>'id','')::uuid;
begin
  perform hub.colegiado_exigir_gestao();
  if trim(coalesce(p->>'titulo','')) = '' then raise exception 'Dê um título ao fórum.'; end if;
  if nullif(p->>'data_fim','') < nullif(p->>'data_inicio','') then
    raise exception 'A data de fim não pode ser anterior à de início.'; end if;
  if v_id is null then
    insert into hub.foruns (titulo, criado_por) values (trim(p->>'titulo'), auth.uid()) returning id into v_id;
  end if;
  update hub.foruns set
    titulo = trim(p->>'titulo'), descricao = nullif(trim(coalesce(p->>'descricao','')), ''),
    perfis_visiveis = coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(p->'perfis_visiveis','[]')) x), '{}'),
    data_inicio = nullif(p->>'data_inicio','')::date, data_fim = nullif(p->>'data_fim','')::date,
    ativo = coalesce((p->>'ativo')::boolean, true), atualizado_em = now()
  where id = v_id;
  if not found then raise exception 'Fórum não encontrado.'; end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function hub.forum_livre_excluir(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform hub.colegiado_exigir_gestao();
  if exists (select 1 from hub.foruns_mensagens where forum_id = p_id) then
    raise exception 'Este fórum já tem mensagens. Em vez de excluir, desmarque "ativo".';
  end if;
  delete from hub.foruns where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function hub.forum_livre_ocultar(p_mensagem uuid, p_oculto boolean) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform hub.colegiado_exigir_gestao();
  update hub.foruns_mensagens set oculto = coalesce(p_oculto, false) where id = p_mensagem;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- permissões
revoke execute on function hub.forum_livre_estado(hub.foruns), hub.forum_livre_visivel(uuid, uuid),
  hub.forum_livre_json(hub.foruns) from public, anon, authenticated;
revoke execute on function hub.foruns_listar(), hub.forum_livre_ler(uuid), hub.forum_livre_postar(uuid, text),
  hub.forum_livre_salvar(jsonb), hub.forum_livre_excluir(uuid), hub.forum_livre_ocultar(uuid, boolean) from public, anon;
grant execute on function hub.foruns_listar(), hub.forum_livre_ler(uuid), hub.forum_livre_postar(uuid, text),
  hub.forum_livre_salvar(jsonb), hub.forum_livre_excluir(uuid), hub.forum_livre_ocultar(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
