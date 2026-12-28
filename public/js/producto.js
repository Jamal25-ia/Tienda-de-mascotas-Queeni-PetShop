let inventarioCache = [];
let modalLotesInstance = null;
let productoModalActualId = null;
let modalEditarInstance = null;

function badgeVencimiento(item) {
  if (Number(item.stock_vigente) <= 0) {
    return '<span class="badge bg-secondary">Sin stock vigente</span>';
  }
  if (!item.proximo_vencimiento) return '<span class="badge bg-success">OK</span>';
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const vence = new Date(item.proximo_vencimiento);
  const dias = Math.ceil((vence - hoy) / (1000 * 60 * 60 * 24));
  if (dias <= 15) return `<span class="badge bg-warning text-dark">Vence en ${dias}d</span>`;
  return '<span class="badge bg-success">Vigente</span>';
}

function getModalLotes() {
  if (!modalLotesInstance) {
    modalLotesInstance = new bootstrap.Modal(document.getElementById('modalLotes'));
  }
  return modalLotesInstance;
}

function renderContenidoModalLotes(producto) {
  document.getElementById('modalLotesSubtitulo').textContent =
    `Código #${producto.id} · Precio: $${Number(producto.Precio_Individual).toFixed(2)} · Stock vigente: ${producto.stock_vigente}`;

  if (!producto.lotes || producto.lotes.length === 0) {
    return '<div class="text-muted py-3 text-center">Este producto no tiene lotes registrados.</div>';
  }

  return producto.lotes
    .map((l) => {
      const fechaTexto = l.FechaVencimiento
        ? String(l.FechaVencimiento).slice(0, 10)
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
              id="stock-lote-${l.id}"
              value="${l.Cantidad}"
            />
            <button class="btn btn-sm btn-primary" onclick="guardarStockLote(${l.id})">Guardar stock</button>
            <button class="btn btn-sm btn-outline-danger" onclick="borrarLote(${l.id})">Borrar lote</button>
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

  if (!modalEditarInstance) {
    modalEditarInstance = new bootstrap.Modal(document.getElementById('modalEditarProducto'));
  }
  modalEditarInstance.show();
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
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
          <div class="small text-muted">$${Number(p.Precio_Individual || 0).toFixed(2)} · ${badge}</div>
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
  document.getElementById('productoLoteDetalle').textContent = `Precio: $${Number(producto.Precio_Individual || 0).toFixed(2)} · Stock vigente: ${Number(producto.stock_vigente || 0)}`;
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
        ? String(p.proximo_vencimiento).slice(0, 10)
        : '—';
      const vencidos = Number(p.stock_vencido);

      return `
        <tr>
          <td class="fw-semibold">#${p.id}</td>
          <td>${p.Nombre}</td>
          <td>$${Number(p.Precio_Individual).toFixed(2)}</td>
          <td class="fw-bold text-primary">${p.stock_vigente}</td>
          <td>${vencidos > 0 ? `<span class="badge bg-danger">${vencidos}</span>` : '0'}</td>
          <td>${prox} ${badgeVencimiento(p)}</td>
          <td class="text-end">
            <button
              class="btn btn-sm btn-outline-primary me-1"
              type="button"
              onclick="abrirModalEditar(${p.id})"
            >Editar Producto</button>
            <button
              class="btn btn-sm btn-outline-dark me-1"
              type="button"
              onclick="abrirModalLotes(${p.id})"
            >Lotes (${p.lotes.length})</button>
            <button
              class="btn btn-sm btn-danger"
              type="button"
              onclick="borrarProducto(${p.id}, '${p.Nombre.replace(/'/g, "\\'")}')"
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

async function borrarProducto(productoId, nombre) {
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

    modalEditarInstance.hide();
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
