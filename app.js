// Biblioteca do Supabase guardada no próprio site (lib/), carregada no index.html.
const { createClient } = window.supabase;
import { SUPABASE_URL, SUPABASE_CHAVE_PUBLICA, SCHEMA } from './config.js';

const sb = createClient(SUPABASE_URL, SUPABASE_CHAVE_PUBLICA, {
  db: { schema: SCHEMA },
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

const $ = (id) => document.getElementById(id);
const TELAS = ['tela-carregando', 'tela-escolha', 'tela-sem-cadastro', 'tela-login', 'tela-nova-senha',
  'tela-sala-espera', 'tela-area-interna', 'tela-sem-perfil'];
const TELAS_DE_QUEM_ENTROU = ['tela-sala-espera', 'tela-area-interna', 'tela-sem-perfil'];
function mostrar(tela) {
  TELAS.forEach((t) => { $(t).hidden = t !== tela; });
  $('btn-sair').hidden = !TELAS_DE_QUEM_ENTROU.includes(tela);
  window.scrollTo(0, 0);
}
function mensagem(el, texto, tipo) {
  el.textContent = texto || '';
  el.className = 'mensagem' + (tipo ? ' ' + tipo : '');
}

// Endereço desta página, sem "#..." nem "?...", para onde os e-mails
// de confirmação e de nova senha devem trazer a pessoa de volta.
const ENDERECO_VOLTA = location.origin + location.pathname;

// Perfis e para onde cada um vai depois do login
const PERFIS = {
  advogado: 'Advogado', entidade: 'Entidade', cidadao: 'Cidadão',
  gestor: 'Gestor', equipe: 'Equipe', mediador: 'Mediador', estudante: 'Estudante', professor: 'Professor',
};
const VAI_PARA_SALA_DE_ESPERA = ['advogado', 'entidade', 'cidadao'];
const VAI_PARA_AREA_INTERNA = ['gestor', 'equipe', 'mediador', 'estudante', 'professor'];

// ---------- Escolha da forma de entrada ----------
$('btn-ir-autenticado').onclick = () => { trocarModo('entrar'); mostrar('tela-login'); };
$('btn-ir-sem-cadastro').onclick = () => { reiniciarSemCadastro(); mostrar('tela-sem-cadastro'); $('campo-processo').focus(); };
document.querySelectorAll('.btn-voltar').forEach((b) => { b.onclick = () => mostrar('tela-escolha'); });

// ---------- Sem Cadastro: número CNJ + código ----------
// Máscara CNJ: NNNNNNN-DD.AAAA.J.TR.OOOO (20 dígitos)
function mascaraCNJ(texto) {
  const d = String(texto).replace(/\D/g, '').slice(0, 20);
  const partes = [[0, 7, ''], [7, 9, '-'], [9, 13, '.'], [13, 14, '.'], [14, 16, '.'], [16, 20, '.']];
  let saida = '';
  for (const [ini, fim, sep] of partes) {
    if (d.length > ini) saida += sep + d.slice(ini, fim);
  }
  return saida;
}
// Confere os 2 dígitos verificadores do CNJ (conta "módulo 97" da Resolução CNJ 65/2008)
function cnjValido(digitos) {
  if (!/^\d{20}$/.test(digitos)) return false;
  const n = digitos.slice(0, 7), dd = digitos.slice(7, 9), resto = digitos.slice(9);
  const base = BigInt(n + resto + '00');
  return 98n - (base % 97n) === BigInt(dd);
}

const campoProcesso = $('campo-processo');
campoProcesso.addEventListener('input', () => {
  campoProcesso.value = mascaraCNJ(campoProcesso.value);
  mensagem($('msg-sem-cadastro'), '');
});
const campoCodigo = $('campo-codigo');
campoCodigo.addEventListener('input', () => {
  campoCodigo.value = campoCodigo.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7);
  mensagem($('msg-sem-cadastro'), '');
});

function reiniciarSemCadastro() {
  $('form-processo').hidden = false;
  $('form-codigo').hidden = true;
  campoCodigo.value = '';
  mensagem($('msg-sem-cadastro'), '');
}
$('btn-trocar-processo').onclick = () => { reiniciarSemCadastro(); campoProcesso.focus(); };

const MOTIVOS = {
  formato: 'Confira o número: ele precisa ter 20 dígitos.',
  sem_audiencia: 'Não encontramos audiência de hoje em diante para este processo. Confira o número.',
  codigo_errado: 'Código não confere. Confira na intimação e tente de novo.',
  muitas_tentativas: 'Muitas tentativas seguidas. Por segurança, aguarde 15 minutos e tente de novo.',
};

$('form-processo').onsubmit = async (ev) => {
  ev.preventDefault();
  const msg = $('msg-sem-cadastro');
  const digitos = campoProcesso.value.replace(/\D/g, '');
  if (digitos.length !== 20) return mensagem(msg, MOTIVOS.formato, 'erro');
  if (!cnjValido(digitos)) return mensagem(msg, 'Este número não é válido (os dígitos não conferem). Confira se não houve erro de digitação.', 'erro');
  $('btn-processo').disabled = true;
  mensagem(msg, 'Procurando…');
  try {
    const { data, error } = await sb.rpc('acesso_verificar_processo', { p_processo: campoProcesso.value });
    if (error) throw error;
    if (!data.ok) return mensagem(msg, MOTIVOS[data.motivo] || 'Não foi possível continuar.', 'erro');
    mensagem(msg, '');
    $('processo-confirmado').textContent = campoProcesso.value;
    $('form-processo').hidden = true;
    $('form-codigo').hidden = false;
    campoCodigo.focus();
  } catch (e) {
    mensagem(msg, traduzirErro(e), 'erro');
  } finally {
    $('btn-processo').disabled = false;
  }
};

$('form-codigo').onsubmit = async (ev) => {
  ev.preventDefault();
  const msg = $('msg-sem-cadastro');
  if (!/^[A-Z0-9]{7}$/.test(campoCodigo.value)) return mensagem(msg, 'O código tem 7 letras e números.', 'erro');
  $('btn-codigo').disabled = true;
  mensagem(msg, 'Conferindo…');
  try {
    const { data, error } = await sb.rpc('acesso_entrar_sala_espera', {
      p_processo: campoProcesso.value, p_codigo: campoCodigo.value,
    });
    if (error) throw error;
    if (!data.ok) return mensagem(msg, MOTIVOS[data.motivo] || 'Não foi possível entrar.', 'erro');
    // "bilhete" de entrada: vale só nesta aba/janela
    sessionStorage.setItem('hub_bilhete', JSON.stringify(data));
    mensagem(msg, '');
    abrirSalaEspera({ processo: data.processo, nome: data.nome, data_hora: data.data_hora });
  } catch (e) {
    mensagem(msg, traduzirErro(e), 'erro');
  } finally {
    $('btn-codigo').disabled = false;
  }
};

function dataHoraBR(iso) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(iso));
}
function abrirSalaEspera({ processo, nome, data_hora, email, perfil }) {
  $('sala-quem').textContent = email
    ? `Você entrou como ${email} (${PERFIS[perfil] || perfil}).`
    : (nome ? `Olá, ${nome}.` : 'Você entrou sem cadastro.');
  $('sala-processo').textContent = processo
    ? `Processo ${processo}` + (data_hora ? ` · audiência em ${dataHoraBR(data_hora)}` : '')
    : '';
  mostrar('tela-sala-espera');
}

// ---------- Acesso Autenticado: login / criar conta / esqueci a senha ----------
let modo = 'entrar';
function trocarModo(novo) {
  modo = novo;
  const t = { entrar: 'Acesso Autenticado', criar: 'Criar conta', esqueci: 'Recuperar senha' }[novo];
  $('login-titulo').textContent = t;
  $('btn-enviar').textContent = { entrar: 'Entrar', criar: 'Criar conta', esqueci: 'Enviar link por e-mail' }[novo];
  $('rotulo-senha').hidden = novo === 'esqueci';
  $('campo-senha').required = novo !== 'esqueci';
  $('campo-senha').autocomplete = novo === 'criar' ? 'new-password' : 'current-password';
  $('lnk-modo-entrar').hidden = novo === 'entrar';
  $('lnk-modo-criar').hidden = novo === 'criar';
  $('lnk-modo-esqueci').hidden = novo === 'esqueci';
  $('separador-texto').textContent = novo === 'entrar' ? 'Primeira vez aqui?' : 'Já tem conta?';
  mensagem($('msg-login'), '');
}
$('lnk-modo-entrar').onclick = () => trocarModo('entrar');
$('lnk-modo-criar').onclick = () => trocarModo('criar');
$('lnk-modo-esqueci').onclick = () => trocarModo('esqueci');

function traduzirErro(e) {
  const m = (e && e.message) || String(e);
  if (/Invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
  if (/Email not confirmed/i.test(m)) return 'Falta confirmar o e-mail: abra o endereço que enviamos.';
  if (/already registered/i.test(m)) return 'Este e-mail já tem conta. Use "Entrar".';
  if (/Password should be/i.test(m)) return 'A senha precisa ter pelo menos 6 caracteres.';
  if (/rate limit/i.test(m)) return 'Muitas tentativas. Aguarde alguns minutos e tente de novo.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Sem conexão com a internet.';
  return 'Não deu certo: ' + m;
}

$('form-login').onsubmit = async (ev) => {
  ev.preventDefault();
  const email = $('campo-email').value.trim();
  const senha = $('campo-senha').value;
  const msg = $('msg-login');
  $('btn-enviar').disabled = true;
  mensagem(msg, 'Aguarde…');
  try {
    if (modo === 'entrar') {
      const { error } = await sb.auth.signInWithPassword({ email, password: senha });
      if (error) throw error;
      mensagem(msg, '');
    } else if (modo === 'criar') {
      const { data, error } = await sb.auth.signUp({
        email, password: senha, options: { emailRedirectTo: ENDERECO_VOLTA },
      });
      if (error) throw error;
      if (!data.session) {
        mensagem(msg, 'Conta criada. Enviamos um e-mail: copie o endereço que está nele, cole no navegador, e depois entre.', 'ok');
      }
    } else {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: ENDERECO_VOLTA });
      if (error) throw error;
      mensagem(msg, 'Se este e-mail tiver conta, enviamos um endereço para criar nova senha.', 'ok');
    }
  } catch (e) {
    mensagem(msg, traduzirErro(e), 'erro');
  } finally {
    $('btn-enviar').disabled = false;
  }
};

$('form-nova-senha').onsubmit = async (ev) => {
  ev.preventDefault();
  const msg = $('msg-nova-senha');
  const { error } = await sb.auth.updateUser({ password: $('campo-nova-senha').value });
  if (error) return mensagem(msg, traduzirErro(error), 'erro');
  mensagem(msg, 'Senha alterada.', 'ok');
  history.replaceState(null, '', ENDERECO_VOLTA);
  setTimeout(atualizarTela, 800);
};

$('btn-sair').onclick = async () => {
  sessionStorage.removeItem('hub_bilhete');
  const { data } = await sb.auth.getSession();
  if (data.session) await sb.auth.signOut(); // o aviso de saída redesenha a tela
  else atualizarTela();
};

// ---------- Depois do login: cada perfil vai para o seu lugar ----------
async function encaminharUsuario(usuario) {
  document.querySelectorAll('.email-usuario').forEach((el) => { el.textContent = usuario.email; });
  let perfil = null;
  try {
    const { data } = await sb.from('perfis').select('perfil').eq('id', usuario.id).maybeSingle();
    if (!data) await sb.from('perfis').insert({ id: usuario.id });
    else perfil = data.perfil;
  } catch (e) { console.warn('perfil', e); }

  if (VAI_PARA_SALA_DE_ESPERA.includes(perfil)) {
    abrirSalaEspera({ email: usuario.email, perfil });
  } else if (VAI_PARA_AREA_INTERNA.includes(perfil)) {
    document.querySelectorAll('.perfil-usuario').forEach((el) => { el.textContent = PERFIS[perfil]; });
    mostrar('tela-area-interna');
  } else {
    mostrar('tela-sem-perfil');
  }
}

let emRecuperacao = false;
async function atualizarTela() {
  if (emRecuperacao) return mostrar('tela-nova-senha');
  const { data } = await sb.auth.getSession();
  const usuario = data.session && data.session.user;
  if (usuario) return encaminharUsuario(usuario);
  const bilhete = sessionStorage.getItem('hub_bilhete');
  if (bilhete) {
    try { return abrirSalaEspera(JSON.parse(bilhete)); } catch (e) { sessionStorage.removeItem('hub_bilhete'); }
  }
  mostrar('tela-escolha');
}

sb.auth.onAuthStateChange((evento) => {
  if (evento === 'PASSWORD_RECOVERY') emRecuperacao = true;
  if (evento === 'USER_UPDATED') emRecuperacao = false;
  if (evento === 'TOKEN_REFRESHED') return;
  // adiado: não chamar o banco de dentro deste aviso (recomendação do Supabase)
  setTimeout(atualizarTela, 0);
});

// ---------- App instalável ----------
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('sw', e));
}
let pedidoInstalar = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  pedidoInstalar = e;
  $('btn-instalar').hidden = false;
});
$('btn-instalar').onclick = async () => {
  if (!pedidoInstalar) return;
  pedidoInstalar.prompt();
  await pedidoInstalar.userChoice;
  pedidoInstalar = null;
  $('btn-instalar').hidden = true;
};
window.addEventListener('appinstalled', () => { $('btn-instalar').hidden = true; });
