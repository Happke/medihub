# Hub de Mediação

Central para organizar o trabalho de mediação. Site simples (HTML, CSS e
JavaScript, sem etapa de montagem), publicado pelo GitHub Pages e instalável
como app no celular e no computador.

- **Dados:** Supabase, projeto NupemecGestao, **sempre no schema `hub`**.
  Nada do Hub nas tabelas do Nupemec/Cejusc/NEJUL.
- **Login:** Supabase Auth (e-mail e senha).
- **Chave no código:** só a pública (`config.js`). Quem protege os dados são
  as regras de acesso (RLS) de cada tabela do `hub`. Nunca colocar aqui a
  chave secreta.
- **Tabela nova no `hub`:** já nasce sem acesso para visitantes anônimos;
  ligar RLS e escrever as regras de quem lê/grava.
- **Ao mudar qualquer arquivo do site:** trocar `VERSAO` em `sw.js` (senão o
  app instalado pode continuar mostrando a versão guardada) e a data em
  `#versao` no `index.html`.
- **Banco:** os comandos já aplicados ficam em `supabase/`, numerados.
