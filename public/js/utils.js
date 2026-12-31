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

function esDispositivoMovil() {
  const ua = navigator.userAgent || '';
  const uaMovil = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua);
  const pantallaChica = window.matchMedia ? window.matchMedia('(max-width: 900px)').matches : window.innerWidth <= 900;
  const touch = (navigator.maxTouchPoints || 0) > 1;
  return uaMovil || (pantallaChica && touch);
}

function mostrarAvisoDemoMovil() {
  if (!esDispositivoMovil()) return;
  try {
    if (sessionStorage.getItem('avisoDemoMovilVisto') === '1') return;
  } catch {
    // si sessionStorage no está disponible, igual mostramos el aviso
  }

  const id = 'modalAvisoDemoMovil';
  if (document.getElementById(id)) return;

  const wrapper = document.createElement('div');
  wrapper.innerHTML = `
    <div class="modal fade" id="${id}" tabindex="-1" aria-labelledby="${id}Label" aria-hidden="true">
      <div class="modal-dialog modal-dialog-centered">
        <div class="modal-content border-0 shadow">
          <div class="modal-header border-0 pb-0">
            <h5 class="modal-title fw-bold d-flex align-items-center gap-2" id="${id}Label">
              <span class="badge rounded-3 p-2 bg-warning-subtle text-warning-emphasis">
                <i class="bi bi-display"></i>
              </span>
              Demo en vivo
            </h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button>
          </div>
          <div class="modal-body pt-3">
            <p class="mb-2">Estás viendo esta página desde un <strong>teléfono o pantalla pequeña</strong>.</p>
            <p class="mb-0 text-muted small">Esta es una <strong>demo en vivo</strong>. Como el sistema está pensado para el uso diario de una tienda, la experiencia está optimizada para <strong>PC / escritorio</strong>. Algunas pantallas pueden verse mejor en una computadora.</p>
          </div>
          <div class="modal-footer border-0 pt-0">
            <button type="button" class="btn btn-pet-primary rounded-pill px-4" data-bs-dismiss="modal" id="${id}Btn">
              Entendido
            </button>
          </div>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(wrapper.firstElementChild);

  const marcarVisto = () => {
    try { sessionStorage.setItem('avisoDemoMovilVisto', '1'); } catch {}
  };

  const modalEl = document.getElementById(id);
  if (modalEl && window.bootstrap?.Modal) {
    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    modalEl.addEventListener('hidden.bs.modal', marcarVisto, { once: true });
    modal.show();
  } else if (modalEl) {
    // Fallback sin Bootstrap JS: mostrar como overlay simple
    modalEl.style.display = 'block';
    modalEl.classList.add('show');
    modalEl.removeAttribute('aria-hidden');
    modalEl.style.background = 'rgba(0,0,0,.45)';
    const cerrar = () => { modalEl.remove(); marcarVisto(); };
    modalEl.querySelectorAll('[data-bs-dismiss="modal"], .btn-close').forEach((btn) => {
      btn.addEventListener('click', cerrar, { once: true });
    });
    modalEl.addEventListener('click', (e) => { if (e.target === modalEl) cerrar(); });
  }
}

function iniciarAvisoDemoMovil() {
  mostrarAvisoDemoMovil();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', iniciarAvisoDemoMovil);
} else {
  iniciarAvisoDemoMovil();
}