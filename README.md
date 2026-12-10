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

## Plenário Virtual (colegiados e votações)

Portado do Colegiado de Mediadores do Nupemec (`plenario.js` + `supabase/005_plenario_virtual.sql`).

- **Colegiado com login:** vota quem tem um dos perfis marcados **ou** foi escolhido
  individualmente (dá para montar colegiado com só parte das pessoas).
- **Colegiado aberto, sem login:** endereço `?votar=CODIGO`; quem vota informa nome e CPF.
  Um voto por CPF em cada matéria, garantido pelo próprio banco (índice único). Opcional:
  só os CPFs de uma lista. O CPF **não é guardado**: só uma impressão digital (HMAC-SHA256
  com chave secreta em `hub.segredos`), e nunca aparece em tela.
- **Quem pode ver** (sem votar): cada colegiado tem a lista de perfis que o acompanham no
  Plenário, nas Deliberadas e na apuração (`perfis_visiveis`, `006_...sql`). Quem vota sempre vê.
- **Fórum de discussão por matéria** (`007_...sql`): abre numa data própria ou junto com a votação,
  fecha com a votação e depois fica só para consulta de quem votou. Escreve quem vota; lê também
  quem pode ver. No colegiado aberto, escreve e consulta com nome e CPF.
- Resultado por alternativa só circula depois que a gestão marca "encerrada" e registra o
  resultado (a gestão vê a apuração o tempo todo).
- Tudo passa por funções do banco (`hub.colegiado_*`, `hub.plenario_*`, `hub.publico_*`);
  as tabelas ficam fechadas.

## Fóruns de discussão independentes

`008_foruns_independentes.sql`: fóruns sem ligação com matéria. A gestão escolhe os perfis que
veem (e escrevem, enquanto aberto) e o período (abre em / fecha em). Antes do período: ainda não
abriu; depois: só consulta; "ativo" desmarcado: só a gestão vê. Só com login.
