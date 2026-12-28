let peticionesActivas = 0;

function mostrarLoader(mostrar) {
  const overlay = document.getElementById('loaderOverlay');
  if (!overlay) return;
  
  if (mostrar) {
    peticionesActivas++;
    overlay.classList.remove('d-none');
  } else {
    peticionesActivas = Math.max(0, peticionesActivas - 1);
    if (peticionesActivas === 0) overlay.classList.add('d-none');
  }
}

async function fetchConPata(url, opciones = {}) {
  mostrarLoader(true);
  try {
    return await fetch(url, opciones);
  } finally {
    mostrarLoader(false);
  }
}

function alerta(msg, tipo = 'success') {
  const el = document.getElementById('alerta');
  if (!el) return;

  el.className = `alert alert-${tipo}`;
  el.textContent = msg;
  el.classList.remove('d-none');
  setTimeout(() => el.classList.add('d-none'), 4000);
}

function formatoDinero(valor) {
  return `$${Number(valor || 0).toFixed(2)}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function crearModalHelper(id, opciones = {}) {
  let instance = null;
  return function getModal() {
    const el = document.getElementById(id);
    if (!el) return null;
    if (!instance) instance = new bootstrap.Modal(el, opciones);
    return instance;
  };
}

function mostrarModal(id, opciones = {}) {
  const getModal = mostrarModal._cache || (mostrarModal._cache = new Map());
  if (!getModal.has(id)) getModal.set(id, crearModalHelper(id, opciones));
  const modal = getModal.get(id)();
  if (modal) modal.show();
  return modal;
}