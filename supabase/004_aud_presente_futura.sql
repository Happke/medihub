-- Hub de Mediação: tabela de audiências presentes e futuras (aprovado por Alexandre em 07/12/2026)
-- Rodado pelo usuário no editor SQL do Supabase em 07/12/2026 (conferido depois).
begin;
create or replace function hub.gerar_codigo() returns text
language sql volatile set search_path = '' as $$
  select string_agg(substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + floor(random() * 31)::int, 1), '')
    from generate_series(1, 7);
$$;
revoke execute on function hub.gerar_codigo() from public, anon;

alter table hub.audiencias rename to aud_presente_futura;
alter table hub.aud_presente_futura add column data date, add column hora_inicio time, add column hora_fim time;
update hub.aud_presente_futura set data = (data_hora at time zone 'America/Sao_Paulo')::date,
                                   hora_inicio = (data_hora at time zone 'America/Sao_Paulo')::time;
alter table hub.aud_presente_futura alter column data set not null;
alter table hub.aud_presente_futura drop column data_hora;

alter table hub.aud_presente_futura
  add column classe text, add column assunto text, add column processos_conexos text[],
  add column valor_causa numeric(15,2), add column ajg boolean,
  add column orgao_julgador text, add column vara_origem text, add column gab_origem text,
  add column distribuicao text, add column localizadores text,
  add column programa text,
  add column modalidade text check (modalidade in ('presencial','virtual','hibrida')),
  add column sala text, add column link text, add column temas text,
  add column mediador_id uuid references auth.users(id), add column mediador_nome text,
  add column presenca text, add column resultado text, add column resultado_eproc text,
  add column estado_audiencia_no_eproc text, add column final text,
  add column valor_acordo numeric(15,2),
  add column acordo_valor_nao_mensuravel boolean not null default false,
  add column ult_evento text, add column data_ult_evento date,
  add column responsavel text, add column supervisor_aud text, add column superv_estagio text,
  add column coordenador_snc text,
  add column rem_prevista numeric(15,2), add column rem_recebida numeric(15,2), add column rem_quem_pendente text,
  add column certidao_em timestamptz, add column certidao_tipo text, add column certidao_por text,
  add column sessao_pr_a text, add column sessao_pr_b text,
  add column atualizado_em timestamptz not null default now(),
  add column atualizado_por uuid references auth.users(id);
comment on column hub.aud_presente_futura.sessao_pr_a is 'Observação interna (por enquanto), como na PAUTA2';
comment on column hub.aud_presente_futura.sessao_pr_b is 'Observação interna (por enquanto), como na PAUTA2';
create index if not exists aud_pf_chave_data on hub.aud_presente_futura (processo_chave, data);
create index if not exists aud_pf_mediador on hub.aud_presente_futura (mediador_id, data);

alter table hub.audiencia_participantes
  add column tipo text, add column polo text check (polo in ('ativo','passivo')),
  add column documento text, add column oab text,
  add column representa_id uuid references hub.audiencia_participantes(id) on delete set null,
  add column ordem smallint;
update hub.audiencia_participantes set tipo = 'autor' where tipo is null;
alter table hub.audiencia_participantes
  alter column tipo set not null,
  add constraint participante_tipo check (tipo in
    ('autor','reu','advogado','procurador','defensor','ministerio_publico','observador','comediador','outro')),
  alter column codigo set default hub.gerar_codigo();
alter table hub.audiencia_participantes drop column papel;
create index if not exists participantes_audiencia on hub.audiencia_participantes (audiencia_id);

create or replace function hub.acesso_verificar_processo(p_processo text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  v_chave text := regexp_replace(coalesce(p_processo,''), '\D', '', 'g');
  v_origem text := hub._origem();
  v_existe boolean;
begin
  if length(v_chave) <> 20 then return json_build_object('ok', false, 'motivo', 'formato'); end if;
  if (select count(*) from hub.acesso_tentativas
       where origem = v_origem and tipo = 'processo' and criado_em > now() - interval '10 minutes') >= 30 then
    return json_build_object('ok', false, 'motivo', 'muitas_tentativas');
  end if;
  select exists (select 1 from hub.aud_presente_futura
     where processo_chave = v_chave and situacao = 'agendada'
       and data >= (now() at time zone 'America/Sao_Paulo')::date) into v_existe;
  insert into hub.acesso_tentativas (tipo, origem, processo_chave, acertou) values ('processo', v_origem, v_chave, v_existe);
  if not v_existe then return json_build_object('ok', false, 'motivo', 'sem_audiencia'); end if;
  return json_build_object('ok', true);
end $$;

create or replace function hub.acesso_entrar_sala_espera(p_processo text, p_codigo text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  v_chave text := regexp_replace(coalesce(p_processo,''), '\D', '', 'g');
  v_codigo text := upper(regexp_replace(coalesce(p_codigo,''), '[^A-Za-z0-9]', '', 'g'));
  v_origem text := hub._origem();
  v_part record;
  v_token uuid;
  v_inicio timestamptz;
begin
  if length(v_chave) <> 20 or v_codigo !~ '^[A-Z0-9]{7}$' then
    return json_build_object('ok', false, 'motivo', 'formato');
  end if;
  if (select count(*) from hub.acesso_tentativas
       where tipo = 'codigo' and not acertou and criado_em > now() - interval '15 minutes'
         and processo_chave = v_chave) >= 5
     or (select count(*) from hub.acesso_tentativas
       where tipo = 'codigo' and not acertou and criado_em > now() - interval '15 minutes'
         and origem = v_origem) >= 10 then
    return json_build_object('ok', false, 'motivo', 'muitas_tentativas');
  end if;
  select p.id, p.nome, p.tipo, a.data, a.hora_inicio, a.processo into v_part
    from hub.audiencia_participantes p join hub.aud_presente_futura a on a.id = p.audiencia_id
   where a.processo_chave = v_chave and p.codigo = v_codigo and a.situacao = 'agendada'
     and a.data >= (now() at time zone 'America/Sao_Paulo')::date
   order by a.data, a.hora_inicio limit 1;
  insert into hub.acesso_tentativas (tipo, origem, processo_chave, acertou) values ('codigo', v_origem, v_chave, v_part.id is not null);
  if v_part.id is null then return json_build_object('ok', false, 'motivo', 'codigo_errado'); end if;
  v_inicio := (v_part.data + coalesce(v_part.hora_inicio, '00:00'::time)) at time zone 'America/Sao_Paulo';
  insert into hub.sala_espera_bilhetes (participante_id, expira_em)
  values (v_part.id, greatest(v_inicio + interval '6 hours', now() + interval '6 hours'))
  returning token into v_token;
  return json_build_object('ok', true, 'token', v_token, 'processo', v_part.processo,
                           'data_hora', v_inicio, 'nome', v_part.nome, 'tipo', v_part.tipo);
end $$;

revoke execute on function hub.acesso_verificar_processo(text) from public;
revoke execute on function hub.acesso_entrar_sala_espera(text, text) from public;
grant execute on function hub.acesso_verificar_processo(text) to anon, authenticated;
grant execute on function hub.acesso_entrar_sala_espera(text, text) to anon, authenticated;
commit;
notify pgrst, 'reload schema';
