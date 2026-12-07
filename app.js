// Biblioteca do Supabase guardada no próprio site (lib/), carregada no index.html.
const { createClient } = window.supabase;
import { SUPABASE_URL, SUPABASE_CHAVE_PUBLICA, SCHEMA } from './config.js';

const sb = createClient(SUPABASE_URL, SUPABASE_CHAVE_PUBLICA, {
  db: { schema: SCHEMA },
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

const $ = (id) => document.getElementById(id);
const telas = ['tela-carregando', 'tela-login', 'tela-nova-senha', 'tela-inicio'];
function mostrar(tela) {
  telas.forEach((t) => { $(t).hidden = t !== tela; });
  $('btn-sair').hidden = tela !== 'tela-inicio';
}
function mensagem(el, texto, tipo) {
  el.textContent = texto || '';
  el.className = 'mensagem' + (tipo ? ' ' + tipo : '');
}

// Endereço desta página, sem "#..." nem "?...", para onde os e-mails
// de confirmação e de nova senha devem trazer a pessoa de volta.
const ENDERECO_VOLTA = location.origin + location.pathname;

// ---------- Login / criar conta / esqueci a senha ----------
let modo = 'entrar';
function trocarModo(novo) {
  modo = novo;
  const t = { entrar: 'Entrar', criar: 'Criar conta', esqueci: 'Recuperar senha' }[novo];
  $('login-titulo').textContent = t;
  $('btn-enviar').textContent = novo === 'esqueci' ? 'Enviar link por e-mail' : t;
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
  if (/Email not confirmed/i.test(m)) return 'Falta confirmar o e-mail: abra o link que enviamos.';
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
        mensagem(msg, 'Conta criada. Enviamos um e-mail: abra o link para confirmar e depois entre.', 'ok');
      }
    } else {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: ENDERECO_VOLTA });
      if (error) throw error;
      mensagem(msg, 'Se este e-mail tiver conta, enviamos um link para criar nova senha.', 'ok');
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

$('btn-sair').onclick = async () => { await sb.auth.signOut(); };

// ---------- Tela inicial ----------
async function carregarInicio(usuario) {
  $('email-usuario').textContent = usuario.email;
  $('saudacao-nome').textContent = '';
  mostrar('tela-inicio');
  // Garante o registro da pessoa em hub.perfis (só o dela; o banco barra o resto).
  try {
    const { data } = await sb.from('perfis').select('nome').eq('id', usuario.id).maybeSingle();
    if (!data) await sb.from('perfis').insert({ id: usuario.id });
    else if (data.nome) $('saudacao-nome').textContent = ', ' + data.nome;
  } catch (e) { console.warn('perfil', e); }
}

let emRecuperacao = false;
async function atualizarTela() {
  if (emRecuperacao) return mostrar('tela-nova-senha');
  const { data } = await sb.auth.getSession();
  const usuario = data.session && data.session.user;
  if (usuario) carregarInicio(usuario);
  else { trocarModo(modo); mostrar('tela-login'); }
}

sb.auth.onAuthStateChange((evento) => {
  if (evento === 'PASSWORD_RECOVERY') emRecuperacao = true;
  if (evento === 'USER_UPDATED') emRecuperacao = false;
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
