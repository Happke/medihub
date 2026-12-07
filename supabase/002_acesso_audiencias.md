# 002 — Acesso Sem Cadastro e perfis (aplicado em 07/12/2026)

Migração `hub_acesso_audiencias` no projeto NupemecGestao. Resumo do que criou:

- `hub.perfis.perfil`: advogado, entidade, cidadao (→ Sala de espera) e gestor, equipe,
  mediador, estudante, professor (→ Área interna). O próprio usuário só muda o nome;
  o perfil é definido pela gestão.
- `hub.audiencias` (processo CNJ, `processo_chave` só dígitos, data_hora, situacao).
- `hub.audiencia_participantes` (código individual de 7 letras/números da intimação).
- `hub.acesso_tentativas` (registro de tentativas, para o freio contra adivinhação).
- `hub.sala_espera_bilhetes` (entrada liberada para quem acertou número + código).
- Funções abertas ao público (e só elas): `hub.acesso_verificar_processo(p_processo)` e
  `hub.acesso_entrar_sala_espera(p_processo, p_codigo)`. As tabelas ficam fechadas;
  ninguém de fora consegue listar processos.
- Freios: 30 consultas de número a cada 10 min por origem; 5 códigos errados por
  processo (ou 10 por origem) a cada 15 min.
- "Presente ou futura" = data da audiência (horário de Brasília) de hoje em diante,
  situação `agendada`.

O texto completo do comando está no histórico de migrações do Supabase
(`list_migrations`), nome `hub_acesso_audiencias`.
