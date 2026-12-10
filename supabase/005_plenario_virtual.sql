-- Hub de Mediação: Plenário Virtual (colegiados, matérias e votos)
-- Portado do Colegiado de Mediadores do Nupemec (ColegiadoMediadores_Funcoes.gs),
-- com duas novidades pedidas por Alexandre em 10/12/2026:
--   1) colegiado com PARTE dos membros: escolhe-se perfis inteiros e/ou pessoas uma a uma;
--   2) colegiado ABERTO, sem login: quem vota se identifica pelo CPF, e o CPF garante
--      "um voto por pessoa". O CPF NUNCA é guardado como texto: fica só uma "impressão
--      digital" (HMAC-SHA256 com chave secreta guardada no banco), que permite saber se
--      o mesmo CPF já votou, mas não permite descobrir o CPF.
-- Nada aqui toca tabelas do Nupemec/Cejusc/NEJUL (tudo no schema hub).
-- Tabelas fechadas (RLS ligado, sem política): todo acesso passa pelas funções abaixo,
-- que conferem quem pode o quê.
begin;

-- ---------------------------------------------------------------- segredo do CPF
create table if not exists hub.segredos (nome text primary key, valor bytea not null);
alter table hub.segredos enable row level security;
revoke all on hub.segredos from public, anon, authenticated;
insert into hub.segredos (nome, valor) values ('cpf', extensions.gen_random_bytes(32))
  on conflict (nome) do nothing;

-- ---------------------------------------------------------------- tabelas
create table hub.colegiados (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(trim(nome)) > 0),
  descricao text,
  modo text not null default 'membros' check (modo in ('membros','aberto')),
  -- modo 'membros': aptos = quem tem um destes perfis OU está em hub.colegiado_membros
  perfis_aptos text[] not null default '{}',
  -- modo 'aberto': endereço público (?votar=CODIGO) e, se quiser, lista de CPFs autorizados
  codigo_publico text unique,
  restringir_cpfs boolean not null default false,
  ativo boolean not null default true,
  criado_por uuid references auth.users(id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table hub.colegiado_membros (
  colegiado_id uuid not null references hub.colegiados(id) on delete cascade,
  usuario_id uuid not null references auth.users(id) on delete cascade,
  primary key (colegiado_id, usuario_id)
);

-- CPFs autorizados (colegiado aberto com lista): só a impressão digital do CPF + o nome
create table hub.colegiado_cpfs (
  colegiado_id uuid not null references hub.colegiados(id) on delete cascade,
  cpf_hash text not null,
  nome text,
  primary key (colegiado_id, cpf_hash)
);

create table hub.colegiado_materias (
  id uuid primary key default gen_random_uuid(),
  colegiado_id uuid not null references hub.colegiados(id) on delete cascade,
  ementa text not null check (length(trim(ementa)) > 0),
  tipo text,
  justificativa text,
  numero_pauta text,
  data_inicial date,
  data_final date,
  -- [{id, enunciado, tipo: 'unica'|'multipla', alternativas: [{id, texto}]}]
  perguntas jsonb not null default '[]',
  comentario_modo text not null default 'opcional' check (comentario_modo in ('opcional','obrigatorio','nao')),
  comentarios_visibilidade text not null default 'coordenacao' check (comentarios_visibilidade in ('coordenacao','todos')),
  votacao_encerrada boolean not null default false,
  resultado text,
  ativa boolean not null default true,
  criado_por uuid references auth.users(id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  check (data_final is null or data_inicial is null or data_final >= data_inicial)
);
create index on hub.colegiado_materias (colegiado_id);

create table hub.colegiado_votos (
  id uuid primary key default gen_random_uuid(),
  materia_id uuid not null references hub.colegiado_materias(id) on delete cascade,
  usuario_id uuid references auth.users(id) on delete set null,  -- voto com login
  cpf_hash text,                                                  -- voto sem login
  nome_votante text,
  voto text not null default 'normal' check (voto in ('normal','branco','nulo')),
  respostas jsonb not null default '{}',   -- {"<idPergunta>": ["<idAlternativa>", ...]}
  comentario text,
  comentario_oculto boolean not null default false,
  criado_em timestamptz not null default now(),
  check ((usuario_id is not null) <> (cpf_hash is not null))
);
-- "um voto por pessoa" garantido pelo PRÓPRIO BANCO (não só pela tela):
create unique index colegiado_votos_um_por_usuario on hub.colegiado_votos (materia_id, usuario_id) where usuario_id is not null;
create unique index colegiado_votos_um_por_cpf on hub.colegiado_votos (materia_id, cpf_hash) where cpf_hash is not null;

alter table hub.colegiados enable row level security;
alter table hub.colegiado_membros enable row level security;
alter table hub.colegiado_cpfs enable row level security;
alter table hub.colegiado_materias enable row level security;
alter table hub.colegiado_votos enable row level security;
revoke all on hub.colegiados, hub.colegiado_membros, hub.colegiado_cpfs,
              hub.colegiado_materias, hub.colegiado_votos from public, anon, authenticated;

-- ---------------------------------------------------------------- funções internas
create or replace function hub.cpf_valido(p_cpf text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare d text := regexp_replace(coalesce(p_cpf,''), '\D', '', 'g'); s int; r int; i int;
begin
  if length(d) <> 11 or d ~ '^(\d)\1{10}$' then return false; end if;
  s := 0; for i in 1..9 loop s := s + substr(d,i,1)::int * (11 - i); end loop;
  r := (s * 10) % 11; if r = 10 then r := 0; end if;
  if r <> substr(d,10,1)::int then return false; end if;
  s := 0; for i in 1..10 loop s := s + substr(d,i,1)::int * (12 - i); end loop;
  r := (s * 10) % 11; if r = 10 then r := 0; end if;
  return r = substr(d,11,1)::int;
end $$;

create or replace function hub.cpf_hash(p_cpf text) returns text
language sql stable security definer set search_path = '' as $$
  select encode(extensions.hmac(convert_to(regexp_replace(coalesce(p_cpf,''), '\D', '', 'g'), 'UTF8'),
                                (select valor from hub.segredos where nome = 'cpf'), 'sha256'), 'hex');
$$;

-- 'aguardando' | 'aberta' | 'encerrada' (pelas datas, no horário de Brasília)
create or replace function hub.situacao_periodo(p_ini date, p_fim date) returns text
language sql stable set search_path = '' as $$
  select case
    when p_ini is not null and (now() at time zone 'America/Sao_Paulo')::date < p_ini then 'aguardando'
    when p_fim is not null and (now() at time zone 'America/Sao_Paulo')::date > p_fim then 'encerrada'
    else 'aberta' end;
$$;

create or replace function hub.colegiado_apto(p_colegiado uuid, p_usuario uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from hub.colegiados c
     where c.id = p_colegiado and c.ativo and c.modo = 'membros' and p_usuario is not null
       and (exists (select 1 from hub.colegiado_membros m where m.colegiado_id = c.id and m.usuario_id = p_usuario)
            or exists (select 1 from hub.perfis p where p.id = p_usuario and p.perfil = any (c.perfis_aptos))));
$$;

-- quantos podem votar (null = colegiado aberto sem lista: não dá para saber)
create or replace function hub.colegiado_total_aptos(p_colegiado uuid) returns int
language sql stable security definer set search_path = '' as $$
  select case
    when c.modo = 'aberto' and c.restringir_cpfs then (select count(*)::int from hub.colegiado_cpfs x where x.colegiado_id = c.id)
    when c.modo = 'aberto' then null
    else (select count(*)::int from hub.perfis p
           where p.perfil = any (c.perfis_aptos)
              or exists (select 1 from hub.colegiado_membros m where m.colegiado_id = c.id and m.usuario_id = p.id))
  end
  from hub.colegiados c where c.id = p_colegiado;
$$;

create or replace function hub.colegiado_codigo_publico() returns text
language sql volatile set search_path = '' as $$
  select string_agg(substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + floor(random() * 31)::int, 1), '')
    from generate_series(1, 10);
$$;

-- confere e normaliza as perguntas (cada uma com pelo menos 2 alternativas, sem repetidas)
create or replace function hub.colegiado_normalizar_perguntas(p jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare saida jsonb := '[]'; q jsonb; a jsonb; alts jsonb; vistos text[]; t text; enun text;
begin
  for q in select * from jsonb_array_elements(coalesce(p, '[]')) loop
    enun := trim(coalesce(q->>'enunciado', ''));
    continue when enun = '';
    alts := '[]'; vistos := '{}';
    for a in select * from jsonb_array_elements(coalesce(q->'alternativas', '[]')) loop
      t := trim(coalesce(a->>'texto', ''));
      continue when t = '' or lower(t) = any (vistos);
      vistos := vistos || lower(t);
      alts := alts || jsonb_build_object('id', coalesce(nullif(a->>'id',''), gen_random_uuid()::text), 'texto', t);
    end loop;
    if jsonb_array_length(alts) < 2 then
      raise exception 'A pergunta "%" precisa de pelo menos 2 alternativas de voto.', left(enun, 60);
    end if;
    saida := saida || jsonb_build_object('id', coalesce(nullif(q->>'id',''), gen_random_uuid()::text),
      'enunciado', enun, 'tipo', case when q->>'tipo' = 'multipla' then 'multipla' else 'unica' end,
      'alternativas', alts);
  end loop;
  return saida;
end $$;

-- confere as respostas de um voto 'normal' contra as perguntas da matéria
create or replace function hub.colegiado_conferir_respostas(p_perguntas jsonb, p_respostas jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare saida jsonb := '{}'; q jsonb; escolhidas jsonb; validas jsonb;
begin
  for q in select * from jsonb_array_elements(p_perguntas) loop
    escolhidas := coalesce(p_respostas->(q->>'id'), '[]');
    if jsonb_typeof(escolhidas) <> 'array' then escolhidas := jsonb_build_array(escolhidas); end if;
    select coalesce(jsonb_agg(distinct e), '[]') into validas
      from jsonb_array_elements_text(escolhidas) e
     where e in (select x->>'id' from jsonb_array_elements(q->'alternativas') x);
    if jsonb_array_length(validas) = 0 then
      raise exception 'Responda a pergunta: "%".', left(q->>'enunciado', 60);
    end if;
    if q->>'tipo' = 'unica' and jsonb_array_length(validas) > 1 then
      raise exception 'A pergunta "%" aceita uma única alternativa.', left(q->>'enunciado', 60);
    end if;
    saida := saida || jsonb_build_object(q->>'id', validas);
  end loop;
  return saida;
end $$;

-- apuração por pergunta: percentual sempre sobre quem respondeu AQUELA pergunta
create or replace function hub.colegiado_apuracao(p_materia uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', q->>'id', 'enunciado', q->>'enunciado', 'tipo', q->>'tipo',
    'responderam', (select count(*) from hub.colegiado_votos v
                     where v.materia_id = m.id and jsonb_array_length(coalesce(v.respostas->(q->>'id'), '[]')) > 0),
    'alternativas', (select jsonb_agg(jsonb_build_object('id', a->>'id', 'texto', a->>'texto',
                       'votos', (select count(*) from hub.colegiado_votos v
                                  where v.materia_id = m.id and coalesce(v.respostas->(q->>'id'), '[]') ? (a->>'id')))
                       order by ord)
                     from jsonb_array_elements(q->'alternativas') with ordinality as t(a, ord))
  ) order by qord), '[]')
  from hub.colegiado_materias m, jsonb_array_elements(m.perguntas) with ordinality as s(q, qord)
  where m.id = p_materia;
$$;

create or replace function hub.colegiado_materia_json(m hub.colegiado_materias) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'colegiado_id', m.colegiado_id, 'ementa', m.ementa, 'tipo', m.tipo,
    'justificativa', m.justificativa, 'numero_pauta', m.numero_pauta,
    'data_inicial', m.data_inicial, 'data_final', m.data_final, 'perguntas', m.perguntas,
    'comentario_modo', m.comentario_modo, 'comentarios_visibilidade', m.comentarios_visibilidade,
    'votacao_encerrada', m.votacao_encerrada, 'resultado', m.resultado, 'ativa', m.ativa,
    'situacao', case when m.votacao_encerrada then 'encerrada' else hub.situacao_periodo(m.data_inicial, m.data_final) end);
$$;

-- ---------------------------------------------------------------- GESTÃO (gestor/equipe)
create or replace function hub.colegiado_exigir_gestao() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not hub.eh_gestao() then raise exception 'Só a gestão do Hub pode fazer isto.'; end if;
end $$;

-- pessoas cadastradas no Hub (para escolher membros)
create or replace function hub.colegiado_pessoas() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform hub.colegiado_exigir_gestao();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'email', u.email, 'perfil', p.perfil)
                         order by coalesce(nullif(p.nome,''), u.email)), '[]')
            from hub.perfis p join auth.users u on u.id = p.id);
end $$;

create or replace function hub.colegiado_listar_gestao() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform hub.colegiado_exigir_gestao();
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'nome', c.nome, 'descricao', c.descricao, 'modo', c.modo, 'perfis_aptos', c.perfis_aptos,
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

-- p: {id?, nome, descricao, modo, perfis_aptos[], membros[uuid], restringir_cpfs, ativo,
--     cpfs_novos: [{cpf, nome}], cpfs_substituir: bool}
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

create or replace function hub.colegiado_excluir(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform hub.colegiado_exigir_gestao();
  if exists (select 1 from hub.colegiado_votos v join hub.colegiado_materias m on m.id = v.materia_id where m.colegiado_id = p_id) then
    raise exception 'Este colegiado já tem votos registrados. Em vez de excluir, desative-o.';
  end if;
  delete from hub.colegiados where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function hub.colegiado_materia_salvar(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid := nullif(p->>'id','')::uuid; v_perg jsonb;
begin
  perform hub.colegiado_exigir_gestao();
  if trim(coalesce(p->>'ementa','')) = '' then raise exception 'A Ementa é obrigatória.'; end if;
  if nullif(p->>'data_final','') < nullif(p->>'data_inicial','') then
    raise exception 'A Data Final não pode ser anterior à Data Inicial.';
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
    ativa = coalesce((p->>'ativa')::boolean, true), atualizado_em = now()
  where id = v_id;
  if not found then raise exception 'Matéria não encontrada.'; end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function hub.colegiado_materia_excluir(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform hub.colegiado_exigir_gestao();
  if exists (select 1 from hub.colegiado_votos where materia_id = p_id) then
    raise exception 'Esta matéria já recebeu votos e não pode ser excluída. Desmarque "ativa" para tirá-la de circulação.';
  end if;
  delete from hub.colegiado_materias where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function hub.colegiado_comentario_ocultar(p_voto uuid, p_oculto boolean) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform hub.colegiado_exigir_gestao();
  update hub.colegiado_votos set comentario_oculto = coalesce(p_oculto, false) where id = p_voto;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- QUEM VOTA COM LOGIN
-- Plenário (votação aberta ou aguardando) e Deliberadas, só dos colegiados em que é apto
create or replace function hub.plenario_listar() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare eu uuid := auth.uid();
begin
  if eu is null then raise exception 'Entre com seu e-mail e senha.'; end if;
  return (select coalesce(jsonb_agg(hub.colegiado_materia_json(m) || jsonb_build_object(
      'colegiado_nome', c.nome,
      'meu_voto', (select v.voto from hub.colegiado_votos v where v.materia_id = m.id and v.usuario_id = eu),
      'votaram', (select count(*) from hub.colegiado_votos v where v.materia_id = m.id),
      -- resultado só circula depois de lavrado (encerrada + texto do resultado)
      'resultado', case when m.votacao_encerrada and m.resultado is not null then m.resultado end,
      'deliberada', m.votacao_encerrada and m.resultado is not null)
    order by m.data_final nulls last, m.criado_em), '[]')
    from hub.colegiado_materias m join hub.colegiados c on c.id = m.colegiado_id
   where m.ativa and hub.colegiado_apto(c.id, eu));
end $$;

create or replace function hub.plenario_votar(p_materia uuid, p_tipo text, p_respostas jsonb, p_comentario text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare eu uuid := auth.uid(); m hub.colegiado_materias; v_tipo text; v_resp jsonb := '{}'; v_com text; v_nome text;
begin
  if eu is null then raise exception 'Entre com seu e-mail e senha.'; end if;
  select * into m from hub.colegiado_materias where id = p_materia;
  if m.id is null or not m.ativa then raise exception 'Matéria não encontrada.'; end if;
  if not hub.colegiado_apto(m.colegiado_id, eu) then raise exception 'Você não está apto a votar nesta matéria.'; end if;
  if m.votacao_encerrada or hub.situacao_periodo(m.data_inicial, m.data_final) = 'encerrada' then
    raise exception 'A votação desta matéria já foi encerrada.'; end if;
  if hub.situacao_periodo(m.data_inicial, m.data_final) = 'aguardando' then
    raise exception 'A votação ainda não foi aberta.'; end if;
  if exists (select 1 from hub.colegiado_votos where materia_id = m.id and usuario_id = eu) then
    raise exception 'Seu voto nesta matéria já foi registrado e não pode ser alterado.'; end if;
  v_tipo := case when p_tipo in ('branco','nulo') then p_tipo else 'normal' end;
  if v_tipo = 'normal' then v_resp := hub.colegiado_conferir_respostas(m.perguntas, p_respostas); end if;
  v_com := case when m.comentario_modo = 'nao' then null else nullif(trim(coalesce(p_comentario,'')), '') end;
  if m.comentario_modo = 'obrigatorio' and v_com is null then
    raise exception 'Esta matéria exige um comentário junto do voto.'; end if;
  select coalesce(nullif(p.nome,''), u.email) into v_nome from auth.users u left join hub.perfis p on p.id = u.id where u.id = eu;
  insert into hub.colegiado_votos (materia_id, usuario_id, nome_votante, voto, respostas, comentario)
  values (m.id, eu, v_nome, v_tipo, v_resp, v_com);
  return jsonb_build_object('ok', true, 'voto', v_tipo);
exception when unique_violation then
  raise exception 'Seu voto nesta matéria já foi registrado e não pode ser alterado.';
end $$;

-- Painel de apuração: aptos x votaram, gráfico por pergunta e comentários
create or replace function hub.plenario_painel(p_materia uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare eu uuid := auth.uid(); m hub.colegiado_materias; gestao boolean := hub.eh_gestao(); v_total int;
begin
  select * into m from hub.colegiado_materias where id = p_materia;
  if m.id is null then raise exception 'Matéria não encontrada.'; end if;
  if not gestao and not hub.colegiado_apto(m.colegiado_id, eu) then raise exception 'Sem acesso a esta matéria.'; end if;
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

-- ---------------------------------------------------------------- VOTAÇÃO ABERTA (sem login, por CPF)
-- Lista as matérias de um colegiado aberto, pelo código do endereço público
create or replace function hub.publico_colegiado(p_codigo text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c hub.colegiados;
begin
  select * into c from hub.colegiados where codigo_publico = upper(trim(coalesce(p_codigo,''))) and modo = 'aberto' and ativo;
  if c.id is null then return jsonb_build_object('ok', false, 'motivo', 'nao_encontrado'); end if;
  return jsonb_build_object('ok', true, 'nome', c.nome, 'descricao', c.descricao, 'restringir_cpfs', c.restringir_cpfs,
    'materias', (select coalesce(jsonb_agg(hub.colegiado_materia_json(m) - 'resultado' || jsonb_build_object(
        'resultado', case when m.votacao_encerrada and m.resultado is not null then m.resultado end,
        'deliberada', m.votacao_encerrada and m.resultado is not null,
        'votaram', (select count(*) from hub.colegiado_votos v where v.materia_id = m.id),
        'comentarios', case when m.comentarios_visibilidade = 'todos' then
            (select coalesce(jsonb_agg(jsonb_build_object('nome', v.nome_votante, 'texto', v.comentario, 'quando', v.criado_em)
                    order by v.criado_em desc), '[]')
               from hub.colegiado_votos v where v.materia_id = m.id and v.comentario is not null and not v.comentario_oculto)
          else '[]'::jsonb end,
        'apuracao', case when m.votacao_encerrada and m.resultado is not null then hub.colegiado_apuracao(m.id) end)
      order by m.data_final nulls last, m.criado_em), '[]')
      from hub.colegiado_materias m where m.colegiado_id = c.id and m.ativa));
end $$;

create or replace function hub.publico_votar_interno(p_codigo text, p_materia uuid, p_cpf text, p_nome text,
                                             p_tipo text, p_respostas jsonb, p_comentario text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c hub.colegiados; m hub.colegiado_materias; v_hash text;
        v_tipo text; v_resp jsonb := '{}'; v_com text; v_nome text := nullif(trim(coalesce(p_nome,'')), ''); v_nome_lista text;
begin
  select * into c from hub.colegiados where codigo_publico = upper(trim(coalesce(p_codigo,''))) and modo = 'aberto' and ativo;
  select * into m from hub.colegiado_materias where id = p_materia and colegiado_id = c.id and ativa;
  if c.id is null or m.id is null then return jsonb_build_object('ok', false, 'motivo', 'nao_encontrado'); end if;
  if m.votacao_encerrada or hub.situacao_periodo(m.data_inicial, m.data_final) = 'encerrada' then
    return jsonb_build_object('ok', false, 'motivo', 'encerrada'); end if;
  if hub.situacao_periodo(m.data_inicial, m.data_final) = 'aguardando' then
    return jsonb_build_object('ok', false, 'motivo', 'aguardando'); end if;
  if not hub.cpf_valido(p_cpf) then return jsonb_build_object('ok', false, 'motivo', 'cpf_invalido'); end if;
  v_hash := hub.cpf_hash(p_cpf);
  if c.restringir_cpfs then
    select nome into v_nome_lista from hub.colegiado_cpfs where colegiado_id = c.id and cpf_hash = v_hash;
    if not found then return jsonb_build_object('ok', false, 'motivo', 'cpf_fora_da_lista'); end if;
    v_nome := coalesce(v_nome, v_nome_lista);
  end if;
  if v_nome is null then return jsonb_build_object('ok', false, 'motivo', 'sem_nome'); end if;
  if exists (select 1 from hub.colegiado_votos where materia_id = m.id and cpf_hash = v_hash) then
    return jsonb_build_object('ok', false, 'motivo', 'ja_votou'); end if;
  v_tipo := case when p_tipo in ('branco','nulo') then p_tipo else 'normal' end;
  if v_tipo = 'normal' then v_resp := hub.colegiado_conferir_respostas(m.perguntas, p_respostas); end if;
  v_com := case when m.comentario_modo = 'nao' then null else nullif(trim(coalesce(p_comentario,'')), '') end;
  if m.comentario_modo = 'obrigatorio' and v_com is null then
    return jsonb_build_object('ok', false, 'motivo', 'falta_comentario'); end if;
  insert into hub.colegiado_votos (materia_id, cpf_hash, nome_votante, voto, respostas, comentario)
  values (m.id, v_hash, left(v_nome, 120), v_tipo, v_resp, v_com);
  return jsonb_build_object('ok', true, 'voto', v_tipo);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'motivo', 'ja_votou');
end $$;

-- Porta de entrada do voto sem login. Freio contra robôs: 20 tentativas ERRADAS
-- (CPF inválido, CPF que já votou, fora da lista...) por origem a cada 10 minutos.
-- Votos certos não contam, para não travar uma assembleia em que todos usam a
-- mesma rede (mesma origem).
create or replace function hub.publico_votar(p_codigo text, p_materia uuid, p_cpf text, p_nome text,
                                             p_tipo text, p_respostas jsonb, p_comentario text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_origem text := hub._origem(); r jsonb;
begin
  if (select count(*) from hub.acesso_tentativas where tipo = 'voto_cpf' and origem = v_origem and not acertou
        and criado_em > now() - interval '10 minutes') >= 20 then
    return jsonb_build_object('ok', false, 'motivo', 'muitas_tentativas');
  end if;
  r := hub.publico_votar_interno(p_codigo, p_materia, p_cpf, p_nome, p_tipo, p_respostas, p_comentario);
  insert into hub.acesso_tentativas (tipo, origem, processo_chave, acertou)
  values ('voto_cpf', v_origem, null, coalesce((r->>'ok')::boolean, false));
  return r;
end $$;

-- ---------------------------------------------------------------- permissões
revoke execute on all functions in schema hub from public;
-- internas: ninguém de fora chama
revoke execute on function hub.cpf_hash(text), hub.colegiado_apto(uuid, uuid), hub.colegiado_total_aptos(uuid),
  hub.colegiado_apuracao(uuid), hub.colegiado_exigir_gestao(), hub.colegiado_codigo_publico(),
  hub.colegiado_normalizar_perguntas(jsonb), hub.colegiado_conferir_respostas(jsonb, jsonb),
  hub.colegiado_materia_json(hub.colegiado_materias), hub.situacao_periodo(date, date), hub.cpf_valido(text),
  hub.publico_votar_interno(text, uuid, text, text, text, jsonb, text)
  from anon, authenticated;
-- com login
grant execute on function hub.colegiado_pessoas(), hub.colegiado_listar_gestao(), hub.colegiado_salvar(jsonb),
  hub.colegiado_excluir(uuid), hub.colegiado_materia_salvar(jsonb), hub.colegiado_materia_excluir(uuid),
  hub.colegiado_comentario_ocultar(uuid, boolean), hub.plenario_listar(), hub.plenario_votar(uuid, text, jsonb, text),
  hub.plenario_painel(uuid) to authenticated;
-- sem login (e também com login)
grant execute on function hub.publico_colegiado(text),
  hub.publico_votar(text, uuid, text, text, text, jsonb, text) to anon, authenticated;
-- as funções de acesso que já existiam continuam como estavam
grant execute on function hub.acesso_verificar_processo(text), hub.acesso_entrar_sala_espera(text, text),
  hub.acesso_situacao_bilhete(uuid), hub.acesso_salvar_contatos(uuid, text, text) to anon, authenticated;
grant execute on function hub.acesso_confirmar_email(), hub.eh_gestao() to authenticated;

notify pgrst, 'reload schema';
commit;
