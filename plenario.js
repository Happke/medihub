// Plenário Virtual do Hub (colegiados, matérias, votos).
// Portado do Colegiado de Mediadores do Nupemec, com duas novidades:
//  - colegiado com PARTE dos membros (perfis inteiros e/ou pessoas escolhidas uma a uma);
//  - colegiado ABERTO, sem login: vota-se pelo endereço público (?votar=CODIGO),
//    com CPF garantindo um voto por pessoa. O CPF vai direto ao banco, que guarda só
//    uma "impressão digital" dele (nunca o número), e não aparece em tela nenhuma.
// Quem decide o que cada um pode fazer é o BANCO (funções hub.colegiado_*, hub.plenario_*,
// hub.publico_*). A tela só esconde botões; não é ela que protege.

let sb, $, mostrar, voltarInicio, enderecoBase;
let souGestao = false;

export const TELAS_PLENARIO = ['tela-plenario', 'tela-deliberadas', 'tela-painel', 'tela-forum', 'tela-foruns', 'tela-forum-livre-form', 'tela-colegiados',
  'tela-colegiado-form', 'tela-materia-form', 'tela-votacao-publica'];

export function iniciarPlenario(opcoes) {
  ({ sb, $, mostrar, voltarInicio, enderecoBase } = opcoes);
  $('btn-abrir-plenario').onclick = abrirPlenario;
  $('btn-abrir-deliberadas').onclick = abrirDeliberadas;
  $('btn-abrir-colegiados').onclick = abrirColegiados;
  document.querySelectorAll('.btn-voltar-inicio').forEach((b) => { b.onclick = voltarInicio; });
  $('btn-novo-colegiado').onclick = () => abrirFormColegiado(null);
  $('form-colegiado').onsubmit = salvarColegiado;
  $('form-materia').onsubmit = salvarMateria;
  $('btn-add-pergunta').onclick = () => adicionarPergunta();
  $('btn-cancelar-colegiado').onclick = abrirColegiados;
  $('btn-cancelar-materia').onclick = abrirColegiados;
  $('btn-excluir-colegiado').onclick = excluirColegiado;
  $('btn-excluir-materia').onclick = excluirMateria;
  document.querySelectorAll('input[name="col-modo"]').forEach((r) => { r.onchange = ajustarModoColegiado; });
  $('col-restringir').onchange = ajustarModoColegiado;
  $('col-busca-pessoa').oninput = filtrarPessoas;
  $('btn-copiar-link').onclick = copiarLink;
  $('mat-forum').onchange = () => { $('mat-forum-bloco').hidden = !$('mat-forum').checked; };
  $('form-forum').onsubmit = enviarForum;
  $('btn-forum-atualizar').onclick = () => abrirForum(forumAtual);
  $('btn-abrir-foruns').onclick = abrirForuns;
  $('btn-novo-forum').onclick = () => abrirFormForumLivre(null);
  $('form-forum-livre').onsubmit = salvarForumLivre;
  $('btn-cancelar-forum-livre').onclick = abrirForuns;
  $('btn-excluir-forum-livre').onclick = excluirForumLivre;
  const cpfPub = $('pub-cpf');
  cpfPub.addEventListener('input', () => { cpfPub.value = mascaraCPF(cpfPub.value); });
}

// ---------------------------------------------------------------- utilidades
function el(tag, attrs, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e[k] = v;
    else if (k === 'text') e.textContent = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const f of filhos.flat()) {
    if (f === null || f === undefined || f === false) continue;
    e.append(f instanceof Node ? f : document.createTextNode(String(f)));
  }
  return e;
}
function msg(alvo, texto, tipo) {
  alvo.textContent = texto || '';
  alvo.className = 'mensagem' + (tipo ? ' ' + tipo : '');
}
// '2026-12-10' -> '10/12/2026' (recorte do texto; nunca new Date, que mudaria o dia pelo fuso)
function dataBR(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}
function dataHoraBR(iso) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(iso));
}
function periodo(m) {
  const i = dataBR(m.data_inicial), f = dataBR(m.data_final);
  if (i && f) return `Votação de ${i} a ${f}`;
  if (f) return `Votação até ${f}`;
  if (i) return `Votação a partir de ${i}`;
  return 'Votação sem prazo definido';
}
function erroTexto(e) {
  const t = (e && (e.message || e.details)) || String(e);
  if (/Failed to fetch|NetworkError/i.test(t)) return 'Sem conexão com a internet.';
  if (/Could not find the function|schema cache/i.test(t)) return 'O Plenário ainda não foi ativado no banco. Avise a gestão do Hub.';
  return t;
}
async function rpc(nome, args) {
  const { data, error } = await sb.rpc(nome, args || {});
  if (error) throw error;
  return data;
}
const ETIQUETAS = {
  aberta: ['Votação aberta', 'verde'], aguardando: ['Ainda não abriu', 'amarela'], encerrada: ['Encerrada', 'cinza'],
};
function etiqueta(situacao) {
  const [t, c] = ETIQUETAS[situacao] || [situacao, 'cinza'];
  return el('span', { class: 'etiqueta ' + c, text: t });
}
const NOMES_VOTO = { normal: 'voto registrado', branco: 'voto em branco', nulo: 'voto nulo' };

// ---------------------------------------------------------------- CPF
export function mascaraCPF(t) {
  const d = String(t).replace(/\D/g, '').slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}
export function cpfValido(t) {
  const d = String(t).replace(/\D/g, '');
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const dv = (n) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
}

// ---------------------------------------------------------------- formulário de voto (com e sem login)
// Devolve o bloco do formulário. `enviar(tipo, respostas, comentario)` faz a gravação.
function formularioVoto(m, enviar) {
  const nome = 'v' + m.id.slice(0, 8);
  const blocoPerguntas = el('div', { class: 'perguntas' });
  m.perguntas.forEach((q, i) => {
    const multipla = q.tipo === 'multipla';
    const fs = el('fieldset', { class: 'pergunta' },
      el('legend', {}, `${i + 1}. ${q.enunciado}`),
      multipla ? el('p', { class: 'sutil dica-pergunta', text: 'Pode marcar mais de uma.' }) : null,
      q.alternativas.map((a) => el('label', { class: 'alternativa' },
        el('input', { type: multipla ? 'checkbox' : 'radio', name: `${nome}-${q.id}`, value: a.id, 'data-pergunta': q.id }),
        el('span', {}, a.texto))));
    blocoPerguntas.append(fs);
  });

  const tipos = el('div', { class: 'tipo-voto' },
    ['normal', 'branco', 'nulo'].map((t) => el('label', { class: 'alternativa' },
      el('input', { type: 'radio', name: `${nome}-tipo`, value: t, checked: t === 'normal' }),
      el('span', {}, { normal: 'Votar nas alternativas', branco: 'Votar em branco', nulo: 'Anular meu voto' }[t]))));
  tipos.addEventListener('change', () => {
    const t = tipos.querySelector('input:checked').value;
    blocoPerguntas.querySelectorAll('input').forEach((i) => { i.disabled = t !== 'normal'; });
    blocoPerguntas.classList.toggle('apagado', t !== 'normal');
  });

  const comentario = m.comentario_modo === 'nao' ? null : el('label', {},
    m.comentario_modo === 'obrigatorio' ? 'Comentário (obrigatório)' : 'Comentário (opcional)',
    el('textarea', { rows: 3, maxlength: 2000, class: 'campo-comentario' }));
  const aviso = el('p', { class: 'mensagem', role: 'status' });
  const botao = el('button', { type: 'submit', class: 'btn', text: 'Registrar voto' });
  let confirmando = false;

  const form = el('form', { class: 'form-voto', novalidate: true },
    m.perguntas.length ? tipos : null, blocoPerguntas, comentario, botao, aviso);
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const tipo = m.perguntas.length ? tipos.querySelector('input:checked').value : 'branco';
    const respostas = {};
    if (tipo === 'normal') {
      for (const q of m.perguntas) {
        const marcadas = [...blocoPerguntas.querySelectorAll(`input[data-pergunta="${q.id}"]:checked`)].map((i) => i.value);
        if (!marcadas.length) return msg(aviso, `Responda a pergunta: "${q.enunciado}".`, 'erro');
        respostas[q.id] = marcadas;
      }
    }
    const textoComentario = comentario ? comentario.querySelector('textarea').value.trim() : '';
    if (m.comentario_modo === 'obrigatorio' && !textoComentario) return msg(aviso, 'Esta matéria pede um comentário junto do voto.', 'erro');
    if (!confirmando) {
      confirmando = true;
      botao.textContent = 'Confirmar: o voto não pode ser mudado depois';
      botao.classList.add('confirmar');
      return msg(aviso, 'Confira suas escolhas e toque de novo para confirmar.');
    }
    botao.disabled = true;
    msg(aviso, 'Registrando…');
    try {
      await enviar(tipo, respostas, textoComentario);
    } catch (e) {
      confirmando = false;
      botao.textContent = 'Registrar voto';
      botao.classList.remove('confirmar');
      msg(aviso, erroTexto(e), 'erro');
      botao.disabled = false;
    }
  };
  // qualquer mudança desfaz o "confirmar"
  form.addEventListener('change', () => {
    if (!confirmando) return;
    confirmando = false;
    botao.textContent = 'Registrar voto';
    botao.classList.remove('confirmar');
    msg(aviso, '');
  });
  return form;
}

function cabecalhoMateria(m, extra) {
  return [
    el('div', { class: 'linha-etiquetas' }, etiqueta(m.situacao),
      m.numero_pauta ? el('span', { class: 'etiqueta azul', text: 'Pauta ' + m.numero_pauta }) : null,
      m.tipo ? el('span', { class: 'etiqueta azul', text: m.tipo }) : null, extra || null),
    el('h2', { class: 'ementa', text: m.ementa }),
    el('p', { class: 'sutil', text: periodo(m) }),
    m.justificativa ? el('details', {}, el('summary', { text: 'Justificativa' }), el('p', { class: 'texto-livre', text: m.justificativa })) : null,
  ];
}

// ---------------------------------------------------------------- apuração (gráfico de barras)
function blocoApuracao(apuracao, votaram, aptos, brancos, nulos) {
  const partes = [];
  const pct = aptos ? Math.round((votaram / aptos) * 1000) / 10 : null;
  partes.push(el('div', { class: 'placar' },
    el('div', {}, el('strong', { text: String(votaram) }), el('span', { text: votaram === 1 ? 'votou' : 'votaram' })),
    aptos !== null && aptos !== undefined
      ? el('div', {}, el('strong', { text: String(aptos) }), el('span', { text: 'podem votar' })) : null,
    pct !== null ? el('div', {}, el('strong', { text: pct.toLocaleString('pt-BR') + '%' }), el('span', { text: 'participação' })) : null));
  if (brancos || nulos) partes.push(el('p', { class: 'sutil', text: `Em branco: ${brancos || 0} · Nulos: ${nulos || 0}` }));
  (apuracao || []).forEach((q, i) => {
    partes.push(el('h3', { class: 'enunciado', text: `${i + 1}. ${q.enunciado}` }));
    if (q.tipo === 'multipla') partes.push(el('p', { class: 'sutil dica-pergunta', text: 'Cada pessoa podia marcar mais de uma; o percentual é sobre quem respondeu.' }));
    q.alternativas.forEach((a) => {
      const p = q.responderam ? Math.round((a.votos / q.responderam) * 1000) / 10 : 0;
      partes.push(el('div', { class: 'barra-linha' },
        el('div', { class: 'barra-rotulo' }, el('span', { text: a.texto }), el('span', { class: 'sutil', text: `${a.votos} (${p.toLocaleString('pt-BR')}%)` })),
        el('div', { class: 'barra-fundo' }, el('div', { class: 'barra', style: `width:${p}%` }))));
    });
  });
  return el('div', { class: 'apuracao' }, partes);
}

function blocoComentarios(lista, podeModerar) {
  if (!lista || !lista.length) return null;
  return el('div', { class: 'comentarios' }, el('h3', { text: 'Comentários' }),
    lista.map((c) => {
      const caixa = el('div', { class: 'comentario' + (c.oculto ? ' oculto' : '') },
        el('p', { class: 'sutil', text: `${c.nome || 'Sem nome'} · ${dataHoraBR(c.quando)}` + (c.oculto ? ' · oculto para os votantes' : '') }),
        el('p', { class: 'texto-livre', text: c.texto }));
      if (podeModerar && c.id) {
        caixa.append(el('button', {
          type: 'button', class: 'btn-link', text: c.oculto ? 'Mostrar aos votantes' : 'Ocultar dos votantes',
          onclick: async (ev) => {
            ev.target.disabled = true;
            try { await rpc('colegiado_comentario_ocultar', { p_voto: c.id, p_oculto: !c.oculto }); abrirPainel(painelAtual); }
            catch (e) { ev.target.textContent = erroTexto(e); }
          },
        }));
      }
      return caixa;
    }));
}

// ---------------------------------------------------------------- PLENÁRIO (com login)
export async function temPlenario() {
  try {
    souGestao = !!(await rpc('eh_gestao'));
    const lista = await rpc('plenario_listar');
    if (souGestao || lista.length > 0) return true;
    return (await rpc('foruns_listar')).length > 0;
  } catch (e) { return false; }
}
export function mostrarAtalhoGestao(eh) { souGestao = !!eh; $('btn-abrir-colegiados').hidden = !souGestao; }

async function carregarLista(alvo, vazio, filtro, desenhar) {
  alvo.replaceChildren(el('p', { class: 'sutil centro', text: 'Carregando…' }));
  vazio.hidden = true;
  try {
    const lista = (await rpc('plenario_listar')).filter(filtro);
    alvo.replaceChildren(...lista.map(desenhar));
    vazio.hidden = lista.length > 0;
  } catch (e) {
    alvo.replaceChildren(el('p', { class: 'mensagem erro', text: erroTexto(e) }));
  }
}

async function abrirPlenario() {
  mostrar('tela-plenario');
  await carregarLista($('plenario-lista'), $('plenario-vazio'), (m) => m.situacao !== 'encerrada', desenharMateriaPlenario);
}

function desenharMateriaPlenario(m) {
  const cartao = el('article', { class: 'cartao materia' }, cabecalhoMateria(m),
    el('p', { class: 'sutil colegiado-nome', text: '🏛️ ' + m.colegiado_nome }));
  if (!m.posso_votar) {
    // vê por causa do perfil, mas não vota por aqui
    if (m.modo === 'aberto' && m.codigo_publico && m.situacao === 'aberta') {
      cartao.append(el('a', { class: 'btn', href: `${enderecoBase}?votar=${m.codigo_publico}`, text: '🗳️ Votar com CPF (votação aberta)' }));
    } else {
      cartao.append(el('p', { class: 'sutil', text: '👁️ Você acompanha este colegiado, mas não vota nele.' }));
    }
  } else if (m.meu_voto) {
    cartao.append(el('p', { class: 'mensagem ok', text: `✅ Você já votou (${NOMES_VOTO[m.meu_voto]}).` }));
  } else if (m.situacao === 'aguardando') {
    cartao.append(el('p', { class: 'sutil', text: 'A votação ainda não abriu.' }));
  } else if (m.situacao === 'aberta') {
    cartao.append(formularioVoto(m, async (tipo, respostas, comentario) => {
      await rpc('plenario_votar', { p_materia: m.id, p_tipo: tipo, p_respostas: respostas, p_comentario: comentario || null });
      abrirPlenario();
    }));
  }
  cartao.append(el('button', { type: 'button', class: 'btn btn-secundario', text: `📊 Acompanhar votação (${m.votaram})`, onclick: () => abrirPainel({ id: m.id, volta: abrirPlenario }) }));
  const bf = botaoForum(m, abrirPlenario);
  if (bf) cartao.append(bf);
  return cartao;
}

async function abrirDeliberadas() {
  mostrar('tela-deliberadas');
  await carregarLista($('deliberadas-lista'), $('deliberadas-vazio'), (m) => m.situacao === 'encerrada', (m) => {
    const cartao = el('article', { class: 'cartao materia' }, cabecalhoMateria(m),
      el('p', { class: 'sutil colegiado-nome', text: '🏛️ ' + m.colegiado_nome }));
    if (m.deliberada) {
      cartao.append(el('div', { class: 'resultado' }, el('strong', { text: 'Resultado: ' }), el('span', { class: 'texto-livre', text: m.resultado })));
      cartao.append(el('button', { type: 'button', class: 'btn btn-secundario', text: '📊 Ver apuração', onclick: () => abrirPainel({ id: m.id, volta: abrirDeliberadas }) }));
    } else {
      cartao.append(el('p', { class: 'sutil', text: '⏳ Votação encerrada. Aguardando a gestão registrar o resultado.' }));
    }
    const bf = botaoForum(m, abrirDeliberadas);
    if (bf) cartao.append(bf);
    return cartao;
  });
}

let painelAtual = null;
async function abrirPainel(qual) {
  painelAtual = qual;
  mostrar('tela-painel');
  $('btn-painel-voltar').onclick = qual.volta;
  const alvo = $('painel-conteudo');
  alvo.replaceChildren(el('p', { class: 'sutil centro', text: 'Carregando…' }));
  try {
    const p = await rpc('plenario_painel', { p_materia: qual.id });
    const m = p.materia;
    // Até o resultado ser lavrado, só a gestão vê os números por alternativa (como no Nupemec:
    // nada de resultado extraoficial circulando). Os votantes veem a participação.
    const lavrado = m.votacao_encerrada && m.resultado;
    const mostraNumeros = p.pode_moderar || lavrado;
    alvo.replaceChildren(
      el('div', { class: 'cartao' }, cabecalhoMateria(m),
        lavrado ? el('div', { class: 'resultado' }, el('strong', { text: 'Resultado: ' }), el('span', { class: 'texto-livre', text: m.resultado })) : null),
      el('div', { class: 'cartao' }, el('h2', { text: 'Apuração' }),
        blocoApuracao(mostraNumeros ? p.apuracao : [], p.votaram, p.aptos, mostraNumeros ? p.brancos : 0, mostraNumeros ? p.nulos : 0),
        mostraNumeros ? null : el('p', { class: 'sutil', text: 'Os números por alternativa aparecem quando a gestão registrar o resultado.' })),
      p.comentarios.length ? el('div', { class: 'cartao' }, blocoComentarios(p.comentarios, p.pode_moderar)) : null);
  } catch (e) {
    alvo.replaceChildren(el('p', { class: 'mensagem erro', text: erroTexto(e) }));
  }
}

// ---------------------------------------------------------------- FÓRUM DE DISCUSSÃO (por matéria)
function textoEstadoForum(estado, m) {
  if (estado === 'aguardando') {
    const quando = dataBR(m.forum_inicio || m.data_inicial);
    return quando ? `Abre em ${quando}` : 'Ainda não abriu';
  }
  if (estado === 'aberto') return m.data_final ? `Aberto até ${dataBR(m.data_final)} (fecha com a votação)` : 'Aberto (fecha com a votação)';
  if (estado === 'encerrado') return 'Encerrado: só consulta, para quem votou';
  return '';
}
const ROTULO_FORUM = { aguardando: 'ainda não abriu', aberto: 'aberto', encerrado: 'encerrado' };
function botaoForum(m, volta) {
  if (!m.forum_ativo) return null;
  // depois de encerrado, só quem votou (ou a gestão) consulta: nem mostra o botão aos demais
  if (m.forum_estado === 'encerrado' && !m.meu_voto && !souGestao) return null;
  return el('button', { type: 'button', class: 'btn btn-secundario', text: `💬 Fórum de discussão (${ROTULO_FORUM[m.forum_estado] || ''})`,
    onclick: () => abrirForum({ id: m.id, volta }) });
}
function desenharMensagens(lista, podeModerar, recarregar, rpcOcultar) {
  if (!lista.length) return [el('div', { class: 'cartao vazio' }, el('p', { text: 'Nenhuma mensagem ainda.' }))];
  return [el('div', { class: 'cartao' }, lista.map((c) => {
    const caixa = el('div', { class: 'comentario' + (c.oculto ? ' oculto' : '') },
      el('p', { class: 'sutil', text: `${c.nome || 'Sem nome'} · ${dataHoraBR(c.quando)}` + (c.oculto ? ' · oculta para os participantes' : '') }),
      el('p', { class: 'texto-livre', text: c.texto }));
    if (podeModerar) {
      caixa.append(el('button', { type: 'button', class: 'btn-link', text: c.oculto ? 'Mostrar aos participantes' : 'Ocultar dos participantes',
        onclick: async (ev) => {
          ev.target.disabled = true;
          try { await rpc(rpcOcultar || 'forum_ocultar', { p_mensagem: c.id, p_oculto: !c.oculto }); recarregar(); }
          catch (e) { ev.target.textContent = erroTexto(e); }
        } }));
    }
    return caixa;
  }))];
}
let forumAtual = null;
async function abrirForum(qual) {
  forumAtual = qual;
  mostrar('tela-forum');
  $('btn-forum-voltar').onclick = qual.volta;
  $('form-forum').hidden = true;
  msg($('msg-forum'), '');
  const alvo = $('forum-mensagens');
  alvo.replaceChildren(el('p', { class: 'sutil centro', text: 'Carregando…' }));
  try {
    const f = qual.livre ? await rpc('forum_livre_ler', { p_forum: qual.id }) : await rpc('forum_ler', { p_materia: qual.id });
    $('forum-ementa').textContent = qual.livre ? f.titulo : f.ementa;
    $('forum-descricao').textContent = (qual.livre && f.descricao) || '';
    $('forum-descricao').hidden = !(qual.livre && f.descricao);
    $('forum-estado').textContent = qual.livre ? textoEstadoForumLivre(f) : textoEstadoForum(f.estado, f);
    alvo.replaceChildren(...desenharMensagens(f.mensagens, f.pode_moderar, () => abrirForum(qual), qual.livre ? 'forum_livre_ocultar' : 'forum_ocultar'));
    $('form-forum').hidden = !f.pode_escrever;
    if (f.estado === 'aberto' && !f.pode_escrever) alvo.append(el('p', { class: 'sutil centro', text: 'Você pode ler, mas só quem vota nesta matéria escreve.' }));
  } catch (e) {
    alvo.replaceChildren(el('p', { class: 'mensagem erro', text: erroTexto(e) }));
  }
}
async function enviarForum(ev) {
  ev.preventDefault();
  const texto = $('forum-texto').value.trim();
  if (!texto) return msg($('msg-forum'), 'Escreva a mensagem.', 'erro');
  $('btn-forum-enviar').disabled = true;
  try {
    if (forumAtual.livre) await rpc('forum_livre_postar', { p_forum: forumAtual.id, p_texto: texto });
    else await rpc('forum_postar', { p_materia: forumAtual.id, p_texto: texto });
    $('forum-texto').value = '';
    await abrirForum(forumAtual);
    window.scrollTo(0, document.body.scrollHeight);
  } catch (e) {
    msg($('msg-forum'), erroTexto(e), 'erro');
  } finally {
    $('btn-forum-enviar').disabled = false;
  }
}

// Fórum na votação aberta (sem login): lê e escreve com o nome e o CPF do quadro "Quem está votando"
function blocoForumPublico(m) {
  const lista = el('div', { class: 'forum-publico-lista' });
  const aviso = el('p', { class: 'mensagem', role: 'status' });
  const texto = el('textarea', { rows: 3, maxlength: 4000, 'aria-label': 'Sua mensagem' });
  const enviar = el('button', { type: 'submit', class: 'btn', text: 'Enviar mensagem' });
  const form = m.forum_estado === 'aberto' ? el('form', { class: 'form-forum-publico', novalidate: true },
    el('label', {}, 'Sua mensagem', texto), enviar) : null;
  const carregar = async () => {
    lista.replaceChildren(el('p', { class: 'sutil', text: 'Carregando…' }));
    msg(aviso, '');
    const r = await rpc('publico_forum_ler', { p_codigo: codigoPublico, p_materia: m.id, p_cpf: $('pub-cpf').value || null });
    if (!r.ok) {
      lista.replaceChildren();
      return msg(aviso, r.motivo === 'so_quem_votou'
        ? 'O fórum foi encerrado e fica disponível só para quem votou. Informe lá em cima o CPF com que você votou e toque em "Ver mensagens".'
        : (MOTIVOS_PUBLICO[r.motivo] || 'Não foi possível abrir o fórum.'), 'erro');
    }
    if (r.estado === 'aguardando') return lista.replaceChildren(el('p', { class: 'sutil', text: textoEstadoForum('aguardando', m) }));
    lista.replaceChildren(...(r.mensagens.length ? r.mensagens.map((c) => el('div', { class: 'comentario' },
      el('p', { class: 'sutil', text: `${c.nome} · ${dataHoraBR(c.quando)}` }), el('p', { class: 'texto-livre', text: c.texto })))
      : [el('p', { class: 'sutil', text: 'Nenhuma mensagem ainda.' })]));
  };
  if (form) {
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      const cpf = $('pub-cpf').value, nome = $('pub-nome').value.trim(), t = texto.value.trim();
      if (!cpfValido(cpf)) { $('pub-cpf').focus(); return msg(aviso, 'Preencha seu CPF lá em cima, em "Quem está votando".', 'erro'); }
      if (!nome && !listaRestrita) { $('pub-nome').focus(); return msg(aviso, 'Preencha seu nome lá em cima, em "Quem está votando".', 'erro'); }
      if (!t) return msg(aviso, 'Escreva a mensagem.', 'erro');
      enviar.disabled = true;
      try {
        const r = await rpc('publico_forum_postar', { p_codigo: codigoPublico, p_materia: m.id, p_cpf: cpf, p_nome: nome, p_texto: t });
        if (!r.ok) return msg(aviso, MOTIVOS_PUBLICO[r.motivo] || 'Não foi possível enviar.', 'erro');
        texto.value = '';
        await carregar();
      } catch (e) { msg(aviso, erroTexto(e), 'erro'); } finally { enviar.disabled = false; }
    };
  }
  const detalhes = el('details', { class: 'forum-publico' },
    el('summary', { text: `💬 Fórum de discussão (${ROTULO_FORUM[m.forum_estado] || ''})` }),
    el('p', { class: 'sutil', text: textoEstadoForum(m.forum_estado, m) }),
    lista, form,
    el('button', { type: 'button', class: 'btn-link', text: m.forum_estado === 'encerrado' ? 'Ver mensagens' : '🔄 Atualizar',
      onclick: () => carregar().catch((e) => msg(aviso, erroTexto(e), 'erro')) }),
    aviso);
  detalhes.addEventListener('toggle', () => {
    if (detalhes.open && !detalhes.dataset.carregou && m.forum_estado !== 'encerrado') {
      detalhes.dataset.carregou = '1';
      carregar().catch((e) => msg(aviso, erroTexto(e), 'erro'));
    }
  });
  return detalhes;
}

// ---------------------------------------------------------------- FÓRUNS INDEPENDENTES (sem matéria)
const ROTULO_FORUM_LIVRE = { aberto: ['Aberto', 'verde'], aguardando: ['Ainda não abriu', 'amarela'], encerrado: ['Encerrado: só consulta', 'cinza'], inativo: ['Inativo', 'cinza'] };
function textoEstadoForumLivre(f) {
  if (f.estado === 'aguardando') return f.data_inicio ? `Abre em ${dataBR(f.data_inicio)}` : 'Ainda não abriu';
  if (f.estado === 'aberto') return f.data_fim ? `Aberto até ${dataBR(f.data_fim)}` : 'Aberto, sem prazo para fechar';
  if (f.estado === 'encerrado') return `Encerrado${f.data_fim ? ' em ' + dataBR(f.data_fim) : ''}: só consulta`;
  return 'Inativo (só a gestão vê)';
}
let forunsLivres = [];
async function abrirForuns() {
  mostrar('tela-foruns');
  $('btn-novo-forum').hidden = !souGestao;
  const alvo = $('foruns-lista');
  alvo.replaceChildren(el('p', { class: 'sutil centro', text: 'Carregando…' }));
  try {
    forunsLivres = await rpc('foruns_listar');
    $('foruns-vazio').hidden = forunsLivres.length > 0;
    alvo.replaceChildren(...forunsLivres.map((f) => {
      const [rot, cor] = ROTULO_FORUM_LIVRE[f.estado] || [f.estado, 'cinza'];
      return el('article', { class: 'cartao' + (f.estado === 'inativo' ? ' inativo' : '') },
        el('div', { class: 'linha-titulo' }, el('div', { class: 'linha-etiquetas' }, el('span', { class: 'etiqueta ' + cor, text: rot })),
          souGestao ? el('button', { type: 'button', class: 'btn-link', text: 'Editar', onclick: () => abrirFormForumLivre(f) }) : null),
        el('h2', { class: 'ementa', text: f.titulo }),
        f.descricao ? el('p', { class: 'texto-livre sutil', text: f.descricao }) : null,
        el('p', { class: 'sutil', text: textoEstadoForumLivre(f) + ` · ${f.mensagens} mensagem(ns)` + (f.ultima ? ` · última em ${dataHoraBR(f.ultima)}` : '') }),
        souGestao ? el('p', { class: 'sutil', text: '👁️ Perfis: ' + (f.perfis_visiveis.length ? f.perfis_visiveis.map((v) => PERFIS[v] || v).join(', ') : 'nenhum (só a gestão)') }) : null,
        el('button', { type: 'button', class: 'btn btn-secundario', text: f.estado === 'aberto' ? '💬 Entrar no fórum' : '💬 Ver fórum',
          onclick: () => abrirForum({ id: f.id, livre: true, volta: abrirForuns }) }));
    }));
  } catch (e) {
    alvo.replaceChildren(el('p', { class: 'mensagem erro', text: erroTexto(e) }));
  }
}
let forumLivreEditando = null;
function abrirFormForumLivre(f) {
  forumLivreEditando = f;
  mostrar('tela-forum-livre-form');
  $('forum-livre-form-titulo').textContent = f ? 'Editar fórum' : 'Novo fórum';
  $('fl-titulo').value = f ? f.titulo : '';
  $('fl-descricao').value = f ? (f.descricao || '') : '';
  $('fl-inicio').value = f ? (f.data_inicio || '') : '';
  $('fl-fim').value = f ? (f.data_fim || '') : '';
  $('fl-ativo').checked = f ? f.ativo : true;
  $('btn-excluir-forum-livre').hidden = !f;
  const marcados = new Set(f ? f.perfis_visiveis : []);
  $('fl-perfis').replaceChildren(...Object.entries(PERFIS).map(([v, t]) => el('label', { class: 'alternativa' },
    el('input', { type: 'checkbox', value: v, checked: marcados.has(v) }), el('span', {}, t))));
  msg($('msg-forum-livre'), '');
}
async function salvarForumLivre(ev) {
  ev.preventDefault();
  const aviso = $('msg-forum-livre');
  const dados = {
    id: forumLivreEditando ? forumLivreEditando.id : null,
    titulo: $('fl-titulo').value.trim(), descricao: $('fl-descricao').value.trim(),
    perfis_visiveis: [...$('fl-perfis').querySelectorAll('input:checked')].map((i) => i.value),
    data_inicio: $('fl-inicio').value || null, data_fim: $('fl-fim').value || null, ativo: $('fl-ativo').checked,
  };
  if (!dados.titulo) return msg(aviso, 'Dê um título ao fórum.', 'erro');
  if (dados.data_inicio && dados.data_fim && dados.data_fim < dados.data_inicio) return msg(aviso, 'A data de fim não pode ser anterior à de início.', 'erro');
  if (!dados.perfis_visiveis.length) return msg(aviso, 'Marque pelo menos um perfil: sem isso, só a gestão verá o fórum.', 'erro');
  $('btn-salvar-forum-livre').disabled = true;
  msg(aviso, 'Gravando…');
  try { await rpc('forum_livre_salvar', { p: dados }); await abrirForuns(); }
  catch (e) { msg(aviso, erroTexto(e), 'erro'); }
  finally { $('btn-salvar-forum-livre').disabled = false; }
}
async function excluirForumLivre() {
  const b = $('btn-excluir-forum-livre');
  if (!b.dataset.confirmar) { b.dataset.confirmar = '1'; b.textContent = 'Toque de novo para excluir de vez'; return; }
  delete b.dataset.confirmar; b.textContent = 'Excluir fórum';
  try { await rpc('forum_livre_excluir', { p_id: forumLivreEditando.id }); abrirForuns(); }
  catch (e) { msg($('msg-forum-livre'), erroTexto(e), 'erro'); }
}

// ---------------------------------------------------------------- GESTÃO: colegiados e matérias
const PERFIS = {
  gestor: 'Gestor', equipe: 'Equipe', mediador: 'Mediador', estudante: 'Estudante', professor: 'Professor',
  advogado: 'Advogado', entidade: 'Entidade', cidadao: 'Cidadão',
};
let colegiados = [];
let pessoas = [];

async function abrirColegiados() {
  mostrar('tela-colegiados');
  const alvo = $('colegiados-lista');
  alvo.replaceChildren(el('p', { class: 'sutil centro', text: 'Carregando…' }));
  try {
    colegiados = await rpc('colegiado_listar_gestao');
    $('colegiados-vazio').hidden = colegiados.length > 0;
    alvo.replaceChildren(...colegiados.map(desenharColegiado));
  } catch (e) {
    alvo.replaceChildren(el('p', { class: 'mensagem erro', text: erroTexto(e) }));
  }
}

function linkPublico(c) { return `${enderecoBase}?votar=${c.codigo_publico}`; }

function desenharColegiado(c) {
  const quem = c.modo === 'aberto'
    ? (c.restringir_cpfs ? `Aberto, sem login · só ${c.qtd_cpfs} CPF(s) da lista` : 'Aberto, sem login · qualquer CPF válido')
    : `Com login · ${c.total_aptos} pessoa(s) podem votar`;
  const cartao = el('article', { class: 'cartao colegiado' + (c.ativo ? '' : ' inativo') },
    el('div', { class: 'linha-titulo' }, el('h2', { text: '🏛️ ' + c.nome }),
      el('button', { type: 'button', class: 'btn-link', text: 'Editar', onclick: () => abrirFormColegiado(c) })),
    c.ativo ? null : el('p', { class: 'etiqueta cinza', text: 'Desativado' }),
    el('p', { class: 'sutil', text: quem }),
    c.descricao ? el('p', { class: 'texto-livre', text: c.descricao }) : null,
    (c.perfis_visiveis || []).length
      ? el('p', { class: 'sutil', text: '👁️ Também podem ver: ' + c.perfis_visiveis.map((v) => PERFIS[v] || v).join(', ') }) : null,
    c.modo === 'aberto' && c.codigo_publico ? el('p', { class: 'link-publico' }, 'Endereço para votar: ', el('code', { text: linkPublico(c) })) : null);
  const lista = el('div', { class: 'lista-materias' });
  if (!c.materias.length) lista.append(el('p', { class: 'sutil', text: 'Nenhuma matéria ainda.' }));
  c.materias.forEach((m) => {
    lista.append(el('div', { class: 'materia-linha' + (m.ativa ? '' : ' inativo') },
      el('div', {}, el('div', { class: 'linha-etiquetas' }, etiqueta(m.situacao),
        m.votacao_encerrada && m.resultado ? el('span', { class: 'etiqueta azul', text: 'Resultado registrado' }) : null,
        m.ativa ? null : el('span', { class: 'etiqueta cinza', text: 'Inativa' }),
        m.forum_ativo ? el('span', { class: 'etiqueta azul', text: '💬 Fórum ' + (ROTULO_FORUM[m.forum_estado] || '') }) : null),
        el('strong', { text: m.ementa }),
        el('p', { class: 'sutil', text: `${periodo(m)} · ${m.votaram} voto(s)` })),
      el('div', { class: 'acoes' },
        el('button', { type: 'button', class: 'btn-link', text: '📊 Apuração', onclick: () => abrirPainel({ id: m.id, volta: abrirColegiados }) }),
        m.forum_ativo ? el('button', { type: 'button', class: 'btn-link', text: '💬 Fórum', onclick: () => abrirForum({ id: m.id, volta: abrirColegiados }) }) : null,
        el('button', { type: 'button', class: 'btn-link', text: 'Editar', onclick: () => abrirFormMateria(c, m) }))));
  });
  cartao.append(el('h3', { text: 'Matérias' }), lista,
    el('button', { type: 'button', class: 'btn btn-secundario', text: '➕ Nova matéria', onclick: () => abrirFormMateria(c, null) }));
  return cartao;
}

// --- formulário do colegiado
let colegiadoEditando = null;
async function abrirFormColegiado(c) {
  colegiadoEditando = c;
  mostrar('tela-colegiado-form');
  $('colegiado-form-titulo').textContent = c ? 'Editar colegiado' : 'Novo colegiado';
  $('col-nome').value = c ? c.nome : '';
  $('col-descricao').value = c ? (c.descricao || '') : '';
  document.querySelector(`input[name="col-modo"][value="${c ? c.modo : 'membros'}"]`).checked = true;
  $('col-ativo').checked = c ? c.ativo : true;
  $('col-restringir').checked = c ? c.restringir_cpfs : false;
  $('col-cpfs').value = '';
  $('col-cpfs-substituir').checked = false;
  $('col-qtd-cpfs').textContent = c && c.qtd_cpfs ? `Já há ${c.qtd_cpfs} CPF(s) na lista. Os que você colar abaixo serão acrescentados.` : 'A lista está vazia.';
  $('btn-excluir-colegiado').hidden = !c;
  $('col-link-bloco').hidden = !(c && c.codigo_publico);
  if (c && c.codigo_publico) $('col-link').textContent = linkPublico(c);
  msg($('msg-colegiado'), '');
  // perfis
  const perfisMarcados = new Set(c ? c.perfis_aptos : []);
  $('col-perfis').replaceChildren(...Object.entries(PERFIS).map(([v, t]) => el('label', { class: 'alternativa' },
    el('input', { type: 'checkbox', value: v, checked: perfisMarcados.has(v) }), el('span', {}, t))));
  const visiveis = new Set(c ? (c.perfis_visiveis || []) : []);
  $('col-perfis-visiveis').replaceChildren(...Object.entries(PERFIS).map(([v, t]) => el('label', { class: 'alternativa' },
    el('input', { type: 'checkbox', value: v, checked: visiveis.has(v) }), el('span', {}, t))));
  ajustarModoColegiado();
  // pessoas
  const alvo = $('col-pessoas');
  alvo.replaceChildren(el('p', { class: 'sutil', text: 'Carregando pessoas…' }));
  try {
    pessoas = await rpc('colegiado_pessoas');
    const marcadas = new Set(c ? c.membros : []);
    alvo.replaceChildren(...pessoas.map((p) => el('label', { class: 'alternativa pessoa', 'data-busca': `${p.nome || ''} ${p.email}`.toLowerCase() },
      el('input', { type: 'checkbox', value: p.id, checked: marcadas.has(p.id) }),
      el('span', {}, p.nome || p.email, el('small', { class: 'sutil', text: ` ${p.nome ? p.email + ' · ' : ''}${PERFIS[p.perfil] || 'sem perfil'}` })))));
    $('col-busca-pessoa').value = '';
  } catch (e) {
    alvo.replaceChildren(el('p', { class: 'mensagem erro', text: erroTexto(e) }));
  }
}
function ajustarModoColegiado() {
  const modo = document.querySelector('input[name="col-modo"]:checked').value;
  $('col-bloco-membros').hidden = modo !== 'membros';
  $('col-bloco-aberto').hidden = modo !== 'aberto';
  $('col-bloco-cpfs').hidden = !$('col-restringir').checked;
}
function filtrarPessoas() {
  const t = $('col-busca-pessoa').value.trim().toLowerCase();
  $('col-pessoas').querySelectorAll('.pessoa').forEach((l) => { l.hidden = t && !l.dataset.busca.includes(t); });
}
async function copiarLink() {
  try { await navigator.clipboard.writeText($('col-link').textContent); $('btn-copiar-link').textContent = 'Copiado ✓'; }
  catch (e) { $('btn-copiar-link').textContent = 'Selecione e copie à mão'; }
  setTimeout(() => { $('btn-copiar-link').textContent = 'Copiar endereço'; }, 2500);
}
// Cada linha: um CPF (com ou sem pontos) e, se quiser, o nome. Ex.: "529.982.247-25; Maria Souza"
function lerListaCPFs(texto) {
  const itens = [], invalidas = [];
  texto.split(/\r?\n/).forEach((linha, i) => {
    if (!linha.trim()) return;
    const achado = /(\d{3}\.?\d{3}\.?\d{3}-?\d{2})/.exec(linha);
    if (!achado || !cpfValido(achado[1])) { invalidas.push(i + 1); return; }
    const nome = linha.replace(achado[1], '').replace(/^[\s;,\t\-–]+|[\s;,\t\-–]+$/g, '');
    itens.push({ cpf: achado[1].replace(/\D/g, ''), nome });
  });
  return { itens, invalidas };
}
async function salvarColegiado(ev) {
  ev.preventDefault();
  const aviso = $('msg-colegiado');
  const modo = document.querySelector('input[name="col-modo"]:checked').value;
  const dados = {
    id: colegiadoEditando ? colegiadoEditando.id : null,
    nome: $('col-nome').value.trim(), descricao: $('col-descricao').value.trim(), modo,
    ativo: $('col-ativo').checked,
    perfis_aptos: [...$('col-perfis').querySelectorAll('input:checked')].map((i) => i.value),
    perfis_visiveis: [...$('col-perfis-visiveis').querySelectorAll('input:checked')].map((i) => i.value),
    membros: [...$('col-pessoas').querySelectorAll('input:checked')].map((i) => i.value),
    restringir_cpfs: modo === 'aberto' && $('col-restringir').checked,
    cpfs_substituir: $('col-cpfs-substituir').checked,
    cpfs_novos: [],
  };
  if (!dados.nome) return msg(aviso, 'Dê um nome ao colegiado.', 'erro');
  if (modo === 'membros' && !dados.perfis_aptos.length && !dados.membros.length) {
    return msg(aviso, 'Escolha pelo menos um perfil ou uma pessoa: sem isso ninguém poderá votar.', 'erro');
  }
  if (dados.restringir_cpfs) {
    const { itens, invalidas } = lerListaCPFs($('col-cpfs').value);
    if (invalidas.length) return msg(aviso, `CPF inválido ou ausente na(s) linha(s) ${invalidas.join(', ')} da lista. Corrija e grave de novo.`, 'erro');
    dados.cpfs_novos = itens;
    const jaTinha = colegiadoEditando && !dados.cpfs_substituir ? colegiadoEditando.qtd_cpfs : 0;
    if (!itens.length && !jaTinha) return msg(aviso, 'Cole a lista de CPFs que podem votar.', 'erro');
  }
  $('btn-salvar-colegiado').disabled = true;
  msg(aviso, 'Gravando…');
  try {
    await rpc('colegiado_salvar', { p: dados });
    $('col-cpfs').value = ''; // o CPF não fica na tela depois de gravado
    await abrirColegiados();
  } catch (e) {
    msg(aviso, erroTexto(e), 'erro');
  } finally {
    $('btn-salvar-colegiado').disabled = false;
  }
}
async function excluirColegiado() {
  const b = $('btn-excluir-colegiado');
  if (!b.dataset.confirmar) { b.dataset.confirmar = '1'; b.textContent = 'Toque de novo para excluir de vez'; return; }
  delete b.dataset.confirmar; b.textContent = 'Excluir colegiado';
  try { await rpc('colegiado_excluir', { p_id: colegiadoEditando.id }); abrirColegiados(); }
  catch (e) { msg($('msg-colegiado'), erroTexto(e), 'erro'); }
}

// --- formulário da matéria
let materiaEditando = null, colegiadoDaMateria = null;
function abrirFormMateria(c, m) {
  colegiadoDaMateria = c; materiaEditando = m;
  mostrar('tela-materia-form');
  $('materia-form-titulo').textContent = m ? 'Editar matéria' : 'Nova matéria';
  $('materia-colegiado').textContent = '🏛️ ' + c.nome;
  const v = (k, padrao = '') => (m && m[k] !== null && m[k] !== undefined ? m[k] : padrao);
  $('mat-ementa').value = v('ementa');
  $('mat-tipo').value = v('tipo');
  $('mat-numero').value = v('numero_pauta');
  $('mat-justificativa').value = v('justificativa');
  $('mat-ini').value = v('data_inicial');
  $('mat-fim').value = v('data_final');
  $('mat-comentario').value = v('comentario_modo', 'opcional');
  $('mat-visibilidade').value = v('comentarios_visibilidade', 'coordenacao');
  $('mat-encerrada').checked = !!v('votacao_encerrada', false);
  $('mat-resultado').value = v('resultado');
  $('mat-ativa').checked = m ? m.ativa : true;
  $('mat-forum').checked = !!v('forum_ativo', false);
  $('mat-forum-inicio').value = v('forum_inicio');
  $('mat-forum-bloco').hidden = !$('mat-forum').checked;
  $('btn-excluir-materia').hidden = !m;
  const comVotos = m && m.votaram > 0;
  $('mat-aviso-votos').hidden = !comVotos;
  $('mat-perguntas').replaceChildren();
  const perguntas = m ? m.perguntas : [];
  if (perguntas.length) perguntas.forEach(adicionarPergunta);
  else adicionarPergunta({ enunciado: '', tipo: 'unica', alternativas: [{ texto: 'Sim' }, { texto: 'Não' }] });
  msg($('msg-materia'), '');
}
function adicionarPergunta(q) {
  q = q || { enunciado: '', tipo: 'unica', alternativas: [{ texto: '' }, { texto: '' }] };
  const alts = el('div', { class: 'alts' });
  const novaAlt = (a) => alts.append(el('div', { class: 'alt-linha', 'data-id': a.id || '' },
    el('input', { type: 'text', value: a.texto || '', placeholder: 'Alternativa', 'aria-label': 'Alternativa' }),
    el('button', { type: 'button', class: 'btn-link', 'aria-label': 'Remover alternativa', text: '✕', onclick: (ev) => ev.target.parentElement.remove() })));
  q.alternativas.forEach(novaAlt);
  const caixa = el('fieldset', { class: 'pergunta-edicao', 'data-id': q.id || '' },
    el('legend', { text: 'Pergunta' }),
    el('textarea', { rows: 2, class: 'q-enunciado', placeholder: 'Ex.: Aprova a proposição?' }),
    el('label', {}, 'Como se responde',
      el('select', { class: 'q-tipo' },
        el('option', { value: 'unica', text: 'Escolhe uma só alternativa' }),
        el('option', { value: 'multipla', text: 'Pode escolher várias' }))),
    alts,
    el('div', { class: 'acoes' },
      el('button', { type: 'button', class: 'btn-link', text: '➕ Alternativa', onclick: () => novaAlt({ texto: '' }) }),
      el('button', { type: 'button', class: 'btn-link perigo', text: 'Remover pergunta', onclick: () => caixa.remove() })));
  caixa.querySelector('.q-enunciado').value = q.enunciado || '';
  caixa.querySelector('.q-tipo').value = q.tipo === 'multipla' ? 'multipla' : 'unica';
  $('mat-perguntas').append(caixa);
}
async function salvarMateria(ev) {
  ev.preventDefault();
  const aviso = $('msg-materia');
  const perguntas = [...$('mat-perguntas').querySelectorAll('.pergunta-edicao')].map((f) => ({
    id: f.dataset.id || null,
    enunciado: f.querySelector('.q-enunciado').value.trim(),
    tipo: f.querySelector('.q-tipo').value,
    alternativas: [...f.querySelectorAll('.alt-linha')].map((l) => ({ id: l.dataset.id || null, texto: l.querySelector('input').value.trim() })),
  })).filter((q) => q.enunciado);
  const dados = {
    id: materiaEditando ? materiaEditando.id : null,
    colegiado_id: colegiadoDaMateria.id,
    ementa: $('mat-ementa').value.trim(), tipo: $('mat-tipo').value.trim(), numero_pauta: $('mat-numero').value.trim(),
    justificativa: $('mat-justificativa').value.trim(),
    data_inicial: $('mat-ini').value || null, data_final: $('mat-fim').value || null,
    perguntas, comentario_modo: $('mat-comentario').value, comentarios_visibilidade: $('mat-visibilidade').value,
    forum_ativo: $('mat-forum').checked, forum_inicio: $('mat-forum').checked ? ($('mat-forum-inicio').value || null) : null,
    votacao_encerrada: $('mat-encerrada').checked, resultado: $('mat-resultado').value.trim(), ativa: $('mat-ativa').checked,
  };
  if (!dados.ementa) return msg(aviso, 'A Ementa é obrigatória.', 'erro');
  if (dados.data_inicial && dados.data_final && dados.data_final < dados.data_inicial) return msg(aviso, 'A Data Final não pode ser anterior à Data Inicial.', 'erro');
  if (dados.forum_inicio && dados.data_final && dados.forum_inicio > dados.data_final) return msg(aviso, 'O fórum não pode abrir depois do fim da votação.', 'erro');
  if (!perguntas.length) return msg(aviso, 'Cadastre pelo menos uma pergunta: sem ela não há o que votar.', 'erro');
  for (const q of perguntas) {
    if (q.alternativas.filter((a) => a.texto).length < 2) return msg(aviso, `A pergunta "${q.enunciado}" precisa de pelo menos 2 alternativas.`, 'erro');
  }
  $('btn-salvar-materia').disabled = true;
  msg(aviso, 'Gravando…');
  try {
    await rpc('colegiado_materia_salvar', { p: dados });
    await abrirColegiados();
  } catch (e) {
    msg(aviso, erroTexto(e), 'erro');
  } finally {
    $('btn-salvar-materia').disabled = false;
  }
}
async function excluirMateria() {
  const b = $('btn-excluir-materia');
  if (!b.dataset.confirmar) { b.dataset.confirmar = '1'; b.textContent = 'Toque de novo para excluir de vez'; return; }
  delete b.dataset.confirmar; b.textContent = 'Excluir matéria';
  try { await rpc('colegiado_materia_excluir', { p_id: materiaEditando.id }); abrirColegiados(); }
  catch (e) { msg($('msg-materia'), erroTexto(e), 'erro'); }
}

// ---------------------------------------------------------------- VOTAÇÃO ABERTA (sem login, por CPF)
const MOTIVOS_PUBLICO = {
  nao_encontrado: 'Esta votação não foi encontrada ou não está mais ativa.',
  encerrada: 'A votação desta matéria já foi encerrada.',
  aguardando: 'A votação desta matéria ainda não abriu.',
  cpf_invalido: 'CPF inválido: confira os números.',
  cpf_fora_da_lista: 'Este CPF não está na lista de quem pode votar neste colegiado.',
  sem_nome: 'Informe seu nome.',
  ja_votou: 'Este CPF já votou nesta matéria. Cada pessoa vota uma vez só.',
  falta_comentario: 'Esta matéria pede um comentário junto do voto.',
  muitas_tentativas: 'Muitas tentativas erradas seguidas. Por segurança, aguarde 10 minutos.',
  forum_fechado: 'O fórum desta matéria não está aberto.',
  texto_invalido: 'Escreva a mensagem (até 4.000 caracteres).',
  muitas_mensagens: 'Muitas mensagens seguidas. Aguarde um pouco antes de escrever de novo.',
};
let codigoPublico = null;
let listaRestrita = false; // com lista de CPFs, o nome pode vir da própria lista
// As matérias que este aparelho já votou (só para a tela; quem garante é o banco)
const votadasAqui = {
  ler() { try { return JSON.parse(sessionStorage.getItem('hub_votadas') || '[]'); } catch (e) { return []; } },
  marcar(id) { const l = this.ler(); l.push(id); sessionStorage.setItem('hub_votadas', JSON.stringify(l)); },
};

export function codigoDaVotacaoNoEndereco() {
  const c = new URLSearchParams(location.search).get('votar');
  return c ? c.toUpperCase().replace(/[^A-Z0-9]/g, '') : null;
}

export async function abrirVotacaoPublica(codigo) {
  codigoPublico = codigo;
  mostrar('tela-votacao-publica');
  const alvo = $('pub-lista');
  alvo.replaceChildren(el('p', { class: 'sutil centro', text: 'Carregando…' }));
  try {
    const r = await rpc('publico_colegiado', { p_codigo: codigo });
    if (!r.ok) {
      $('pub-titulo').textContent = 'Votação';
      $('pub-identificacao').hidden = true;
      return alvo.replaceChildren(el('div', { class: 'cartao vazio' }, el('p', { text: MOTIVOS_PUBLICO[r.motivo] || 'Não foi possível abrir.' })));
    }
    $('pub-titulo').textContent = '🏛️ ' + r.nome;
    $('pub-descricao').textContent = r.descricao || '';
    listaRestrita = !!r.restringir_cpfs;
    $('pub-dica-lista').hidden = !listaRestrita;
    const abertas = r.materias.filter((m) => m.situacao !== 'encerrada');
    $('pub-identificacao').hidden = !abertas.some((m) => m.situacao === 'aberta') && !r.materias.some((m) => m.forum_ativo);
    const ja = new Set(votadasAqui.ler());
    const cartoes = r.materias.map((m) => {
      const cartao = el('article', { class: 'cartao materia' }, cabecalhoMateria(m));
      if (m.situacao === 'encerrada') {
        if (m.deliberada) {
          cartao.append(el('div', { class: 'resultado' }, el('strong', { text: 'Resultado: ' }), el('span', { class: 'texto-livre', text: m.resultado })),
            el('details', {}, el('summary', { text: '📊 Ver apuração' }), blocoApuracao(m.apuracao, m.votaram, null, 0, 0)));
        } else {
          cartao.append(el('p', { class: 'sutil', text: '⏳ Votação encerrada. Aguardando o registro do resultado.' }));
        }
      } else if (ja.has(m.id)) {
        cartao.append(el('p', { class: 'mensagem ok', text: '✅ Voto registrado neste aparelho.' }));
      } else if (m.situacao === 'aberta') {
        cartao.append(formularioVoto(m, (tipo, respostas, comentario) => votarPublico(m, tipo, respostas, comentario, cartao)));
      } else {
        cartao.append(el('p', { class: 'sutil', text: 'A votação ainda não abriu.' }));
      }
      if (m.situacao !== 'encerrada') cartao.append(el('p', { class: 'sutil', text: `${m.votaram} voto(s) até agora.` }));
      if (m.forum_ativo) cartao.append(blocoForumPublico(m));
      const com = blocoComentarios(m.comentarios, false);
      if (com) cartao.append(el('details', {}, el('summary', { text: `💬 Comentários (${m.comentarios.length})` }), com));
      return cartao;
    });
    alvo.replaceChildren(...cartoes);
    if (!cartoes.length) alvo.replaceChildren(el('div', { class: 'cartao vazio' }, el('p', { text: 'Nenhuma matéria em votação agora.' })));
  } catch (e) {
    alvo.replaceChildren(el('p', { class: 'mensagem erro', text: erroTexto(e) }));
  }
}

async function votarPublico(m, tipo, respostas, comentario, cartao) {
  const cpf = $('pub-cpf').value;
  const nome = $('pub-nome').value.trim();
  const avisoId = $('msg-pub-identificacao');
  if (!cpfValido(cpf)) {
    msg(avisoId, MOTIVOS_PUBLICO.cpf_invalido, 'erro');
    $('pub-cpf').focus();
    throw new Error('Preencha seu CPF lá em cima, em "Quem está votando".');
  }
  if (!nome && !listaRestrita) {
    msg(avisoId, MOTIVOS_PUBLICO.sem_nome, 'erro');
    $('pub-nome').focus();
    throw new Error('Preencha seu nome lá em cima, em "Quem está votando".');
  }
  msg(avisoId, '');
  const r = await rpc('publico_votar', {
    p_codigo: codigoPublico, p_materia: m.id, p_cpf: cpf, p_nome: nome,
    p_tipo: tipo, p_respostas: respostas, p_comentario: comentario || null,
  });
  if (!r.ok) throw new Error(MOTIVOS_PUBLICO[r.motivo] || 'Não foi possível registrar o voto.');
  votadasAqui.marcar(m.id);
  const form = cartao.querySelector('.form-voto');
  form.replaceWith(el('p', { class: 'mensagem ok', text: `✅ ${tipo === 'normal' ? 'Voto registrado' : NOMES_VOTO[tipo][0].toUpperCase() + NOMES_VOTO[tipo].slice(1) + ' registrado'}. Obrigado!` }));
}
