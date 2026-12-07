-- Aplicado em 07/12/2026 no projeto NupemecGestao (cfcglrpxkdfxhhlkczkt).
-- Hub de Mediação: área própria, separada do Nupemec/Cejusc/NEJUL
create schema if not exists hub;
grant usage on schema hub to authenticated;
revoke all on schema hub from anon;

create table hub.perfis (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
alter table hub.perfis enable row level security;
revoke all on hub.perfis from anon, public;
grant select, insert, update on hub.perfis to authenticated;

create policy perfis_le_o_proprio on hub.perfis for select to authenticated using (id = (select auth.uid()));
create policy perfis_cria_o_proprio on hub.perfis for insert to authenticated with check (id = (select auth.uid()));
create policy perfis_altera_o_proprio on hub.perfis for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

alter default privileges in schema hub revoke all on tables from anon, public;
alter default privileges in schema hub revoke execute on functions from anon, public;

-- expõe o schema hub na API (mantendo os já existentes)
alter role authenticator set pgrst.db_schemas = 'public, graphql_public, nejul, hub';
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
