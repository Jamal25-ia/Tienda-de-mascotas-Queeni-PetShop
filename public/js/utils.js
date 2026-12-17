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