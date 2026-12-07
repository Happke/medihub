# 003 — Celular e e-mail opcionais na entrada Sem Cadastro (aplicado em 07/12/2026)

Migração `hub_contatos_participante`:

- `hub.audiencia_participantes`: colunas `celular` (só dígitos, 10 ou 11), `email`,
  `email_confirmado_em`, `contatos_atualizados_em`.
- `hub.acesso_salvar_contatos(p_token, p_celular, p_email)` — público; só funciona com
  um "bilhete" válido (quem acertou número + código). Trocar o e-mail zera a confirmação.
- `hub.acesso_confirmar_email()` — só para quem voltou pelo endereço do e-mail
  (sessão do Supabase com aquele e-mail); marca como confirmado o e-mail informado
  nos últimos 2 dias.
- `hub.acesso_situacao_bilhete(p_token)` — público; diz se o bilhete vale e se falta
  confirmar o e-mail (a tela usa para liberar a sala de espera).

O e-mail de confirmação é enviado pelo próprio login do Supabase (`signInWithOtp`),
com os modelos [MEDIHUB]. Efeito colateral aceito: quem confirma o e-mail passa a
existir em `auth.users` (sem perfil no Hub).

Celular: só guardado, SEM confirmação (não há jeito gratuito de mandar SMS/WhatsApp).
