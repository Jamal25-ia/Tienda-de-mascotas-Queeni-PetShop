let inventarioCache = [];
let productoModalActualId = null;
const getModalLotes = crearModalHelper('modalLotes');
const getModalEditar = crearModalHelper('modalEditarProducto');

const DIAS_POR_VENCER = 15;

function diasHasta(fechaStr) {
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const s = String(fechaStr).slice(0, 10);
  const [y, m, d] = s.split('-').map(Number);
  const vence = new Date(y, (m || 1) - 1, d || 1);
  vence.setHours(0, 0, 0, 0);
  return Math.round((vence - hoy) / (1000 * 60 * 60 * 24));
}

function badgeVencimiento(item) {
  if (Number(item.stock_vigente) <= 0 && Number(item.stock_vencido) <= 0) {
    return '<span class="badge bg-secondary">Sin stock</span>';
  }
  if (Number(item.stock_vigente) <= 0) {
    return '<span class="badge bg-secondary">Sin stock vigente</span>';
  }
  if (!item.proximo_vencimiento) {
    return ''; // la columna ya muestra "No vence"
  }
  const dias = diasHasta(item.proximo_vencimiento);
  if (dias <= 0) return '<span class="badge bg-danger">Vencido</span>';
  if (dias <= DIAS_POR_VENCER) return `<span class="badge bg-warning text-dark">Vence en ${dias}d</span>`;
  return '<span class="badge bg-success">Vigente</span>';
}

function obtenerAlertasVencimiento() {
  const vencidos = [];
  const porVencer = [];

  for (const p of inventarioCache) {
    const stockVencido = Number(p.stock_vencido || 0);
    const stockVigente = Number(p.stock_vigente || 0);

    if (stockVencido > 0) {
      // buscar fecha de vencimiento más reciente entre lotes vencidos con cantidad
      const lotesVencidos = (p.lotes || []).filter(l => l.vencido && Number(l.Cantidad) > 0 && l.FechaVencimiento);
      const fechas = lotesVencidos.map(l => String(l.FechaVencimiento).slice(0, 10)).sort();
      vencidos.push({
        id: p.id,
        nombre: p.Nombre,
        cantidad: stockVencido,
        fecha: fechas[0] || null,
      });
    }

    if (stockVigente > 0 && p.proximo_vencimiento) {
      const dias = diasHasta(p.proximo_vencimiento);
      if (dias >= 0 && dias <= DIAS_POR_VENCER) {
        porVencer.push({
          id: p.id,
          nombre: p.Nombre,
          cantidad: stockVigente,
          fecha: String(p.proximo_vencimiento).slice(0, 10),
          dias,
        });
      }
    }
  }

  porVencer.sort((a, b) => a.dias - b.dias || a.nombre.localeCompare(b.nombre));
  vencidos.sort((a, b) => a.nombre.localeCompare(b.nombre));
  return { vencidos, porVencer };
}

function renderResumenAlertas() {
  const cont = document.getElementById('resumenAlertasVencimiento');
  if (!cont) return;
  const { vencidos, porVencer } = obtenerAlertasVencimiento();
  const total = vencidos.length + porVencer.length;

  const badgeVencidos = vencidos.length > 0
    ? `<span class="badge bg-danger rounded-pill">${vencidos.length} con stock vencido</span>`
    : `<span class="badge bg-light text-secondary border rounded-pill">0 vencidos</span>`;
  const badgePorVencer = porVencer.length > 0
    ? `<span class="badge bg-warning text-dark rounded-pill">${porVencer.length} por vencer (≤ ${DIAS_POR_VENCER} días)</span>`
    : `<span class="badge bg-light text-secondary border rounded-pill">0 por vencer</span>`;

  cont.innerHTML = `
    <div class="d-flex align-items-start align-items-md-center justify-content-between gap-3 flex-wrap">
      <div class="d-flex align-items-start gap-3">
        <div class="rounded-3 p-2 d-flex align-items-center justify-content-center ${total > 0 ? 'bg-warning-subtle text-warning-emphasis' : 'bg-success-subtle text-success-emphasis'}" style="width:42px;height:42px;">
          <i class="bi ${total > 0 ? 'bi-exclamation-triangle-fill' : 'bi-check-circle-fill'} fs-5"></i>
        </div>
        <div>
          <div class="fw-semibold text-dark">Alertas de vencimiento</div>
          <div class="small text-muted">Productos con lotes vencidos con stock o próximos a vencer.</div>
          <div class="d-flex gap-2 flex-wrap mt-2">
            ${badgeVencidos}
            ${badgePorVencer}
          </div>
        </div>
      </div>
      <button type="button" class="btn btn-sm ${total > 0 ? 'btn-outline-danger' : 'btn-outline-secondary'} rounded-pill px-3" onclick="abrirModalAlertasVencimiento()">
        <i class="bi bi-eye me-1"></i> Ver detalle
      </button>
    </div>
  `;
}

function irAProducto(productoId) {
  const id = Number(productoId);

  // Cerrar el modal de alertas
  const modalEl = document.getElementById('modalAlertasVencimiento');
  const modal = modalEl && window.bootstrap?.Modal ? bootstrap.Modal.getInstance(modalEl) : null;
  if (modal) modal.hide();

  // Limpiar filtro para asegurar que la fila exista en la tabla
  const buscador = document.getElementById('buscadorProductos');
  if (buscador && buscador.value.trim() !== '') {
    buscador.value = '';
    renderTablaProductos('');
  }

  const ir = () => {
    const row = document.getElementById(`producto-row-${id}`);
    if (!row) return;
    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    row.classList.add('table-warning');
    setTimeout(() => row.classList.remove('table-warning'), 1800);
  };

  // Esperar a que el modal termine de cerrarse para hacer scroll suave
  if (modalEl) {
    modalEl.addEventListener('hidden.bs.modal', ir, { once: true });
  } else {
    ir();
  }
}

function abrirModalAlertasVencimiento() {
  const { vencidos, porVencer } = obtenerAlertasVencimiento();
  const body = document.getElementById('modalAlertasBody');
  if (!body) return;

  const renderLista = (items, tipo) => {
    if (!items.length) {
      return `<div class="text-muted small py-2">Ninguno.</div>`;
    }
    return `
      <div class="list-group list-group-flush">
        ${items.map((it) => {
          const fecha = it.fecha ? escapeHtml(it.fecha) : '—';
          const meta = tipo === 'vencido'
            ? `<span class="badge bg-danger-subtle text-danger border border-danger-subtle">Venció: ${fecha}</span>`
            : `<span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle">Vence: ${fecha} (${it.dias}d)</span>`;
          return `
            <div class="list-group-item px-0 d-flex justify-content-between align-items-start gap-3">
              <div class="me-auto">
                <div class="fw-semibold text-dark">#${Number(it.id)} · ${escapeHtml(it.nombre)}</div>
                <div class="small text-muted mt-1">Stock: <strong>${escapeHtml(String(it.cantidad))}</strong></div>
              </div>
              <div class="d-flex align-items-center gap-2 flex-wrap justify-content-end">
                ${meta}
                <button type="button" class="btn btn-sm btn-outline-primary rounded-pill px-3" onclick="irAProducto(${Number(it.id)})">
                  <i class="bi bi-arrow-down-right-circle me-1"></i>Ir al producto
                </button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  };

  body.innerHTML = `
    <div class="mb-3">
      <div class="d-flex align-items-center gap-2 mb-2">
        <span class="badge bg-danger rounded-pill">${vencidos.length}</span>
        <h6 class="mb-0 fw-bold">Vencidos con stock</h6>
      </div>
      <div class="small text-muted mb-2">Lotes cuya fecha ya pasó pero aún tienen unidades.</div>
      ${renderLista(vencidos, 'vencido')}
    </div>
    <hr class="my-3" />
    <div>
      <div class="d-flex align-items-center gap-2 mb-2">
        <span class="badge bg-warning text-dark rounded-pill">${porVencer.length}</span>
        <h6 class="mb-0 fw-bold">Por vencer pronto (≤ ${DIAS_POR_VENCER} días)</h6>
      </div>
      <div class="small text-muted mb-2">Productos con stock vigente cuyo próximo vencimiento está cerca.</div>
      ${renderLista(porVencer, 'por-vencer')}
    </div>
  `;

  const modalEl = document.getElementById('modalAlertasVencimiento');
  if (modalEl && window.bootstrap?.Modal) {
    bootstrap.Modal.getOrCreateInstance(modalEl).show();
  }
}


function renderContenidoModalLotes(producto) {
  document.getElementById('modalLotesSubtitulo').textContent =
    `Código #${producto.id} · Precio: ${formatoDinero(producto.Precio_Individual)} · Stock vigente: ${producto.stock_vigente}`;

  if (!producto.lotes || producto.lotes.length === 0) {
    return '<div class="text-muted py-3 text-center">Este producto no tiene lotes registrados.</div>';
  }

  return producto.lotes
    .map((l) => {
      const fechaTexto = l.FechaVencimiento
        ? escapeHtml(String(l.FechaVencimiento).slice(0, 10))
        : 'No vence';
      const estadoBadge = l.vencido
        ? '<span class="badge bg-danger">Vencido</span>'
        : '<span class="badge bg-info text-dark">Vigente</span>';

      return `
        <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 py-2 border-bottom">
          <div class="d-flex align-items-center gap-2">
            <span class="fw-semibold">Lote #${l.id}</span>
            <span>Vence: <strong>${fechaTexto}</strong></span>
            ${estadoBadge}
          </div>
          <div class="d-flex align-items-center gap-2">
            <label class="small text-muted mb-0">Stock:</label>
            <input
              type="number"
              min="0"
              class="form-control form-control-sm"
              style="width: 90px;"
              id="stock-lote-${Number(l.id)}"
              value="${escapeHtml(String(l.Cantidad))}"
            />
            <button class="btn btn-sm btn-primary" onclick="guardarStockLote(${Number(l.id)})">Guardar stock</button>
            <button class="btn btn-sm btn-outline-danger" onclick="borrarLote(${Number(l.id)})">Borrar lote</button>
          </div>
        </div>
      `;
    })
    .join('');
}

function refrescarModalLotes() {
  if (!productoModalActualId) return;
  const producto = inventarioCache.find((p) => Number(p.id) === productoModalActualId);
  if (!producto) return;
  document.getElementById('modalLotesBody').innerHTML = renderContenidoModalLotes(producto);
}

function abrirModalLotes(productoId) {
  const producto = inventarioCache.find((p) => Number(p.id) === Number(productoId));
  if (!producto) return;

  productoModalActualId = Number(producto.id);
  document.getElementById('modalLotesLabel').textContent = `Lotes — ${producto.Nombre}`;
  document.getElementById('modalLotesBody').innerHTML = renderContenidoModalLotes(producto);
  getModalLotes().show();
}

function abrirModalEditar(productoId) {
  const producto = inventarioCache.find((p) => Number(p.id) === Number(productoId));
  if (!producto) return;

  document.getElementById('modalEditarTitulo').textContent = `Editar Producto #${producto.id}`;
  document.getElementById('editProductoId').value = producto.id;
  document.getElementById('editNombre').value = producto.Nombre;
  document.getElementById('editPrecio').value = Number(producto.Precio_Individual).toFixed(2);

  getModalEditar()?.show();
}


function filtrarProductosInventario(query) {
  const termino = String(query || '').trim().toLowerCase();
  if (!termino) return [];
  return inventarioCache.filter((p) => {
    const nombre = String(p.Nombre || '').toLowerCase();
    const id = String(p.id);
    return nombre.includes(termino) || id.includes(termino);
  }).slice(0, 20);
}

function ocultarResultadosBusquedaLote() {
  const cont = document.getElementById('resultadosBusquedaLote');
  const lista = document.getElementById('listaResultadosBusquedaLote');
  if (cont) cont.classList.add('d-none');
  if (lista) lista.innerHTML = '';
}

function renderResultadosBusquedaLote(query) {
  const cont = document.getElementById('resultadosBusquedaLote');
  const lista = document.getElementById('listaResultadosBusquedaLote');
  if (!cont || !lista) return;

  const termino = String(query || '').trim();
  if (!termino) {
    ocultarResultadosBusquedaLote();
    return;
  }

  const productos = filtrarProductosInventario(termino);
  if (!productos.length) {
    lista.innerHTML = `<div class="list-group-item text-muted">No se encontraron productos.</div>`;
    cont.classList.remove('d-none');
    return;
  }

  lista.innerHTML = productos.map((p) => {
    const stock = Number(p.stock_vigente || 0);
    const badge = stock > 0
      ? `<span class="badge text-bg-success">Stock: ${stock}</span>`
      : `<span class="badge text-bg-secondary">Sin stock vigente</span>`;
    return `
      <button type="button" class="list-group-item list-group-item-action d-flex justify-content-between align-items-center gap-2" onclick="seleccionarProductoLote(${p.id})">
        <div class="me-auto text-start">
          <div class="fw-semibold">#${p.id} · ${escapeHtml(p.Nombre)}</div>
          <div class="small text-muted">${formatoDinero(p.Precio_Individual)} · ${badge}</div>
        </div>
        <span class="btn btn-sm btn-outline-primary">Seleccionar</span>
      </button>
    `;
  }).join('');
  cont.classList.remove('d-none');
}

function renderProductoLoteSeleccionado() {
  const id = Number(document.getElementById('productoId')?.value);
  const producto = inventarioCache.find((p) => Number(p.id) === id);
  const boxBusqueda = document.getElementById('productoLoteBusquedaBox');
  const boxSel = document.getElementById('productoLoteSeleccionadoBox');

  if (!producto) {
    if (document.getElementById('productoId')) document.getElementById('productoId').value = '';
    boxBusqueda?.classList.remove('d-none');
    boxSel?.classList.add('d-none');
    return;
  }

  document.getElementById('productoLoteNombre').textContent = `#${producto.id} · ${producto.Nombre}`;
  document.getElementById('productoLoteDetalle').textContent = `Precio: ${formatoDinero(producto.Precio_Individual)} · Stock vigente: ${Number(producto.stock_vigente || 0)}`;
  boxBusqueda?.classList.add('d-none');
  boxSel?.classList.remove('d-none');
}

function seleccionarProductoLote(productoId) {
  const producto = inventarioCache.find((p) => Number(p.id) === Number(productoId));
  if (!producto) return;
  document.getElementById('productoId').value = String(producto.id);
  const input = document.getElementById('buscadorProductoLote');
  if (input) input.value = '';
  ocultarResultadosBusquedaLote();
  renderProductoLoteSeleccionado();
}

function cambiarProductoLote() {
  const actualId = document.getElementById('productoId')?.value || '';
  document.getElementById('productoId').value = '';
  renderProductoLoteSeleccionado();
  const input = document.getElementById('buscadorProductoLote');
  if (input) {
    // Si había uno seleccionado, dejamos el campo listo para buscar otro
    input.value = '';
    input.focus();
  }
  ocultarResultadosBusquedaLote();
  // actualId intentionally unused (we just clear selection)
  void actualId;
}

function limpiarBusquedaProductoLote() {
  const input = document.getElementById('buscadorProductoLote');
  if (input) input.value = '';
  ocultarResultadosBusquedaLote();
  if (input) input.focus();
}

function renderTablaProductos(filtro = '') {
  const tbody = document.getElementById('tbodyInventario');
  const termino = filtro.trim().toLowerCase();

  const productos = inventarioCache.filter((p) => {
    if (!termino) return true;
    const nombre = String(p.Nombre || '').toLowerCase();
    const id = String(p.id);
    return nombre.includes(termino) || id.includes(termino);
  });

  if (productos.length === 0) {
    const mensaje = inventarioCache.length === 0
      ? 'Sin productos.'
      : 'No se encontraron productos con ese criterio.';
    tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-3">${mensaje}</td></tr>`;
    return;
  }

  tbody.innerHTML = productos
    .map((p) => {
      const prox = p.proximo_vencimiento
        ? escapeHtml(String(p.proximo_vencimiento).slice(0, 10))
        : '<span class="text-muted">No vence</span>';
      const vencidos = Number(p.stock_vencido);
      const id = Number(p.id);

      return `
        <tr id="producto-row-${id}">
          <td class="fw-semibold ps-4">#${id}</td>
          <td>${escapeHtml(p.Nombre)}</td>
          <td>${formatoDinero(p.Precio_Individual)}</td>
          <td class="fw-bold text-primary">${escapeHtml(String(p.stock_vigente))}</td>
          <td>${vencidos > 0 ? `<span class="badge bg-danger">${vencidos}</span>` : '<span class="text-muted">0</span>'}</td>
          <td>${prox} ${badgeVencimiento(p)}</td>
          <td class="text-end pe-4">
            <button
              class="btn btn-sm btn-outline-primary me-1"
              type="button"
              onclick="abrirModalEditar(${id})"
            >Editar Producto</button>
            <button
              class="btn btn-sm btn-outline-dark me-1"
              type="button"
              onclick="abrirModalLotes(${id})"
            >Lotes (${p.lotes.length})</button>
            <button
              class="btn btn-sm btn-danger"
              type="button"
              onclick="borrarProducto(${id})"
            >Borrar</button>
          </td>
        </tr>
      `;
    })
    .join('');
}

async function cargarInventario() {
  const res = await fetchConPata('/api/inventario');
  const data = await res.json();
  inventarioCache = data;

  // Si el producto seleccionado ya no existe, limpiar selección
  const idSel = Number(document.getElementById('productoId')?.value);
  if (idSel && !inventarioCache.some((p) => Number(p.id) === idSel)) {
    document.getElementById('productoId').value = '';
  }
  renderProductoLoteSeleccionado();
  const buscadorProducto = document.getElementById('buscadorProductoLote');
  if (buscadorProducto && buscadorProducto.value.trim()) {
    renderResultadosBusquedaLote(buscadorProducto.value);
  } else {
    ocultarResultadosBusquedaLote();
  }

  const buscadorTabla = document.getElementById('buscadorProductos');
  renderTablaProductos(buscadorTabla ? buscadorTabla.value : '');
  renderResumenAlertas();
}

async function guardarStockLote(loteId) {
  const input = document.getElementById(`stock-lote-${loteId}`);
  const cantidad = Number(input.value);

  const res = await fetchConPata(`/api/lotes/${loteId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cantidad }),
  });

  const data = await res.json();
  if (!res.ok) return alerta(data.error || 'No se pudo actualizar el stock', 'danger');
  alerta(`Stock del lote #${loteId} actualizado a ${cantidad}.`);
  await cargarInventario();
  refrescarModalLotes();
}

async function borrarLote(loteId) {
  if (!confirm(`¿Borrar el lote #${loteId}?`)) return;
  const res = await fetchConPata(`/api/lotes/${loteId}`, { method: 'DELETE' });
  const data = await res.json();
  if (!res.ok) return alerta(data.error || 'No se pudo borrar el lote', 'danger');
  alerta(`Lote #${loteId} eliminado.`);
  await cargarInventario();
  refrescarModalLotes();
}

async function borrarProducto(productoId) {
  const producto = inventarioCache.find((p) => Number(p.id) === Number(productoId));
  const nombre = producto?.Nombre || `#${productoId}`;
  if (!confirm(`¿Borrar el producto "${nombre}" y sus lotes?`)) return;
  const res = await fetchConPata(`/api/productos/${productoId}`, { method: 'DELETE' });
  const data = await res.json();
  if (!res.ok) return alerta(data.error || 'No se pudo borrar el producto', 'danger');
  alerta(`Producto "${nombre}" eliminado.`);
  cargarInventario();
}

// ==========================================
// EVENTOS E INICIALIZACIÓN AL CARGAR EL DOM
// ==========================================
document.addEventListener('DOMContentLoaded', () => {
  // Crear producto
  document.getElementById('formProducto').addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await fetchConPata('/api/productos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nombre: document.getElementById('nombre').value,
        precio: document.getElementById('precio').value,
      }),
    });
    const data = await res.json();
    if (!res.ok) return alerta(data.error || 'Error al crear producto', 'danger');
    e.target.reset();
    alerta(`Producto creado con código #${data.id}.`);
    cargarInventario();
  });

  // Editar producto
  document.getElementById('formEditarProducto').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('editProductoId').value;

    const res = await fetchConPata(`/api/productos/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nombre: document.getElementById('editNombre').value,
        precio: document.getElementById('editPrecio').value,
      }),
    });

    const data = await res.json();
    if (!res.ok) return alerta(data.error || 'Error al actualizar producto', 'danger');

    getModalEditar()?.hide();
    alerta(`Producto #${id} actualizado correctamente.`);
    cargarInventario();
  });

  // Agregar lote
  document.getElementById('formLote').addEventListener('submit', async (e) => {
    e.preventDefault();
    const productoId = document.getElementById('productoId').value;
    if (!productoId) return alerta('Selecciona un producto antes de guardar el lote.', 'warning');

    const res = await fetchConPata('/api/lotes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productoId,
        cantidad: document.getElementById('cantidad').value,
        fechaVencimiento: document.getElementById('fechaVencimiento').value,
      }),
    });
    const data = await res.json();
    if (!res.ok) return alerta(data.error || 'Error al agregar lote', 'danger');
    e.target.reset();
    document.getElementById('productoId').value = '';
    document.getElementById('fechaVencimiento').disabled = false;
    document.getElementById('fechaVencimiento').required = true;
    ocultarResultadosBusquedaLote();
    renderProductoLoteSeleccionado();
    alerta('Lote agregado.');
    cargarInventario();
  });

  // Checkbox "No vence"
  const chkNoVence = document.getElementById('noVence');
  const inputFecha = document.getElementById('fechaVencimiento');
  chkNoVence.addEventListener('change', () => {
    inputFecha.disabled = chkNoVence.checked;
    inputFecha.required = !chkNoVence.checked;
    if (chkNoVence.checked) inputFecha.value = '';
  });

  // Buscador de producto para crear lote (mismo patrón visual que caja: escribir + resultados)
  const buscadorProductoLote = document.getElementById('buscadorProductoLote');
  let debounceLote = null;
  buscadorProductoLote.addEventListener('input', (e) => {
    clearTimeout(debounceLote);
    const val = e.target.value;
    if (!String(val || '').trim()) { ocultarResultadosBusquedaLote(); return; }
    debounceLote = setTimeout(() => renderResultadosBusquedaLote(val), 200);
  });
  buscadorProductoLote.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault(); // evita submit del form; solo refresca resultados
      renderResultadosBusquedaLote(buscadorProductoLote.value);
    }
    if (e.key === 'Escape') ocultarResultadosBusquedaLote();
  });

  document.getElementById('btnLimpiarBusquedaLote').addEventListener('click', limpiarBusquedaProductoLote);
  document.getElementById('btnCambiarProductoLote').addEventListener('click', cambiarProductoLote);

  // Buscador de la tabla de productos/lotes
  const buscadorProductos = document.getElementById('buscadorProductos');
  buscadorProductos.addEventListener('input', (e) => {
    renderTablaProductos(e.target.value);
  });

  // Carga inicial
  cargarInventario();
});
window.seleccionarProductoLote = seleccionarProductoLote;
