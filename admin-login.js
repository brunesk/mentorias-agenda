// Login Google do admin. Nome e WhatsApp das alunas ficam em clientes/, que
// só abre logado; slots/ continua público porque o agendar.html precisa dele.
// Toda chamada ao banco leva o token em ?auth= quando há login.
const ADMIN_DB = 'https://mentorias-bruno-default-rtdb.firebaseio.com';
const adminAuth = firebase.initializeApp({
  apiKey:     'AIzaSyBxLkNQ6kjiyyApxmOdhdOoWDY1ju0ne1Q',
  authDomain: 'mentorias-bruno.firebaseapp.com',
  projectId:  'mentorias-bruno'
}).auth();

const _fetch = window.fetch.bind(window);
window.fetch = async (url, opts) => {
  if (typeof url === 'string' && url.startsWith(ADMIN_DB) && adminAuth.currentUser) {
    const token = await adminAuth.currentUser.getIdToken();
    url += (url.includes('?') ? '&' : '?') + 'auth=' + token;
  }
  return _fetch(url, opts);
};

// Junta clienteNome/clienteTel de clientes/ de volta em cada slot
async function juntarClientes(slots) {
  if (!adminAuth.currentUser) return slots;
  const r = await fetch(`${ADMIN_DB}/clientes.json`);
  const clientes = r.ok ? ((await r.json()) || {}) : {};
  for (const [id, c] of Object.entries(clientes)) if (slots[id]) Object.assign(slots[id], c);
  return slots;
}

async function salvarCliente(slotId, nome, tel) {
  await fetch(`${ADMIN_DB}/clientes/${slotId}.json`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clienteNome: nome, clienteTel: tel })
  });
}

async function adminLogin() {
  try {
    await adminAuth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
  } catch(e) {
    if (e.code !== 'auth/popup-closed-by-user') alert('Erro no login: ' + e.message);
  }
}

const adminLoginCard = document.createElement('div');
adminLoginCard.style.cssText = 'display:none;position:fixed;right:16px;bottom:16px;left:16px;max-width:320px;margin-left:auto;z-index:1000;padding:16px;background:#1c1c1c;color:#fff;border:1px solid #ff6b00;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.4);font-family:inherit';
adminLoginCard.innerHTML = '<div style="font-weight:700;margin-bottom:6px">Entre para ver nomes e WhatsApp</div>'
  + '<div style="font-size:13px;opacity:.75;margin-bottom:12px">Esses dados agora são protegidos por login.</div>'
  + '<button type="button" style="background:#ff6b00;color:#fff;border:0;border-radius:8px;padding:10px 16px;font-weight:700;cursor:pointer">Entrar com Google</button>';
adminLoginCard.querySelector('button').onclick = adminLogin;
document.addEventListener('DOMContentLoaded', () => document.body.appendChild(adminLoginCard));

adminAuth.onAuthStateChanged(user => {
  adminLoginCard.style.display = user ? 'none' : '';
  if (user && typeof carregarSlots === 'function') carregarSlots();
});
