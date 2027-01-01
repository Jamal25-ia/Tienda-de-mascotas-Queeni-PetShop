let carrito = [];
let clienteSeleccionado = null;
let ultimaFactura = null;
let dniPendienteRegistro = null;

const getModalCliente = crearModalHelper('modalCliente');
const getModalVencido = crearModalHelper('modalProductoVencido');
const getModalFactura = crearModalHelper('modalFactura');
const getModalConfirmar = crearModalHelper('modalConfirmarCompra');
const getModalClienteNoEncontrado = crearModalHelper('modalClienteNoEncontrado');

function actualizarFechaCaja() {
  const el = document.getElementById('fechaCaja');
  if (!el) return;
  el.textContent = new Date().toLocaleString('es-EC', { dateStyle: 'medium', timeStyle: 'short' });
}

function limpiarBusqueda() {
  document.getElementById('inputBusquedaProducto').value = '';
  ocultarResultadosBusqueda();
  setEstadoListaProductos('Mostrando resultados de búsqueda.');
  document.getElementById('inputBusquedaProducto').focus();
}

function ocultarResultadosBusqueda() {
  document.getElementById('resultadosBusqueda').classList.add('d-none');
  document.getElementById('listaResultadosBusqueda').innerHTML = '';
  document.getElementById('conteoResultadosBusqueda').textContent = '';
}

function setEstadoListaProductos(texto) {
  const el = document.getElementById('estadoListaProductos');
  if (el) el.textContent = texto;
}

function mostrarResultadosBusqueda(productos, opciones = {}) {
  const cont = document.getElementById('resultadosBusqueda');
  const lista = document.getElementById('listaResultadosBusqueda');
  const titulo = document.getElementById('tituloResultadosBusqueda');
  const conteo = document.getElementById('conteoResultadosBusqueda');
  const tituloTexto = opciones.titulo || 'Resultados';
  if (titulo) titulo.textContent = tituloTexto;
  if (conteo) conteo.textContent = `${productos.length} producto${productos.length === 1 ? '' : 's'}`;

  if (!productos.length) {
    lista.innerHTML = `<div class="list-group-item text-muted">No se encontraron productos.</div>`;
    cont.classList.remove('d-none');
    return;
  }

  lista.innerHTML = productos.map((p) => {
    const stock = Number(p.stock_vigente || 0);
    const vencidoSinStock = stock <= 0 && Number(p.stock_vencido || 0) > 0;
    const sinStock = stock <= 0 && !vencidoSinStock;
    const badge = vencidoSinStock
      ? '<span class="badge text-bg-danger badge-stock">Vencido / sin stock vigente</span>'
      : (sinStock
          ? '<span class="badge text-bg-secondary badge-stock">Sin stock</span>'
          : `<span class="badge text-bg-success badge-stock">Stock: ${stock}</span>`);
    const disabled = stock <= 0 ? 'disabled' : '';
    const btnClass = stock <= 0 ? 'btn-outline-secondary' : 'btn-outline-primary';
    const btnText = vencidoSinStock ? 'Bloqueado' : (sinStock ? 'Sin stock' : 'Agregar');
    return `
      <div class="list-group-item producto-result d-flex justify-content-between align-items-center gap-2">
        <div class="me-auto">
          <div class="fw-semibold">#${p.id} · ${escapeHtml(p.Nombre)}</div>
          <div class="small text-muted">${formatoDinero(p.Precio_Individual)} · ${badge}</div>
        </div>
        <button class="btn btn-sm ${btnClass}" ${disabled} onclick="agregarProductoAlCarrito(${p.id})">${btnText}</button>
      </div>
    `;
  }).join('');
  cont.classList.remove('d-none');
}


async function buscarProductos() {
  const q = document.getElementById('inputBusquedaProducto').value.trim();
  if (!q) {
    ocultarResultadosBusqueda();
    setEstadoListaProductos('Mostrando resultados de búsqueda.');
    return [];
  }
  const res = await fetchConPata(`/api/caja/productos?buscar=${encodeURIComponent(q)}`);
  const data = await res.json();
  if (!res.ok) {
    alerta(data.error || 'Error al buscar productos', 'danger');
    return [];
  }

  mostrarResultadosBusqueda(data, { titulo: 'Resultados de búsqueda' });
  setEstadoListaProductos(`Resultados para "${q}".`);
  return data;
}

async function verTodosProductos() {
  const res = await fetchConPata('/api/caja/productos?todos=1');
  const data = await res.json();
  if (!res.ok) {
    alerta(data.error || 'Error al cargar productos', 'danger');
    return [];
  }
  mostrarResultadosBusqueda(data, { titulo: 'Todos los productos' });
  setEstadoListaProductos('Mostrando todos los productos disponibles.');
  return data;
}

function intentarAgregarProducto(producto) {
  const stockVigente = Number(producto.stock_vigente || 0);
  const stockVencido = Number(producto.stock_vencido || 0);

  // Bloqueo por vencido/sin stock vigente (requisito)
  if (stockVigente <= 0) {
    mostrarModalVencido(producto, stockVencido > 0
      ? `Este producto tiene ${stockVencido} unidad(es) en lote(s) vencido(s) y 0 unidades vigentes. La venta está bloqueada.`
      : 'Este producto no tiene stock vigente disponible para la venta.');
    return;
  }

  const existente = carrito.find((i) => Number(i.productoId) === Number(producto.id));
  if (existente) {
    if (existente.cantidad + 1 > stockVigente) {
      alerta(`No hay más stock vigente para "${producto.Nombre}". Disponible: ${stockVigente}.`, 'warning');
      return;
    }
    existente.cantidad += 1;
  } else {
    carrito.push({
      productoId: Number(producto.id),
      nombre: producto.Nombre,
      precio: Number(producto.Precio_Individual),
      cantidad: 1,
      stock_vigente: stockVigente,
    });
  }

  renderCarrito();
  const input = document.getElementById('inputBusquedaProducto');
  const teniaBusqueda = input.value.trim().length > 0;
  input.value = '';
  // Si el usuario estaba buscando por texto, limpiamos resultados para volver a empezar.
  // Si estaba viendo "Todos los productos", dejamos la lista abierta para agregar varios.
  if (teniaBusqueda) {
    ocultarResultadosBusqueda();
    setEstadoListaProductos('Mostrando resultados de búsqueda.');
  }
  input.focus();
}

async function agregarProductoAlCarrito(productoId) {
  // Buscar el producto actual por id para validar stock al momento
  const res = await fetchConPata(`/api/caja/productos?buscar=${encodeURIComponent(String(productoId))}`);
  const data = await res.json();
  if (!res.ok) return alerta(data.error || 'No se pudo validar el producto', 'danger');
  const producto = data.find((p) => Number(p.id) === Number(productoId));
  if (!producto) return alerta('Producto no encontrado.', 'danger');
  intentarAgregarProducto(producto);
}

function mostrarModalVencido(producto, detalle) {
  document.getElementById('vencidoNombre').textContent = `#${producto.id} · ${producto.Nombre || producto.nombre || ''}`;
  document.getElementById('vencidoDetalle').textContent = detalle;
  getModalVencido().show();
}

function renderCarrito() {
  const tbody = document.getElementById('tbodyCarrito');
  if (!carrito.length) {
    tbody.innerHTML = `
      <tr id="filaCarritoVacio">
        <td colspan="6">
          <div class="cart-empty">
            <i class="bi bi-bag"></i>
            <div class="fw-semibold">El carrito está vacío</div>
            <div class="small">Escanea o busca un producto para agregarlo a la venta.</div>
          </div>
        </td>
      </tr>`;
  } else {
    tbody.innerHTML = carrito.map((item) => `
      <tr>
        <td class="fw-semibold">#${item.productoId}</td>
        <td>
          <div class="fw-semibold">${escapeHtml(item.nombre)}</div>
          <div class="small text-muted">Stock vigente: ${item.stock_vigente}</div>
        </td>
        <td>${formatoDinero(item.precio)}</td>
        <td>
          <div class="input-group input-group-sm" style="max-width: 130px;">
            <button class="btn btn-outline-secondary" type="button" onclick="cambiarCantidad(${item.productoId}, -1)">-</button>
            <input type="number" min="1" class="form-control text-center" value="${item.cantidad}" onchange="setCantidad(${item.productoId}, this.value)">
            <button class="btn btn-outline-secondary" type="button" onclick="cambiarCantidad(${item.productoId}, 1)">+</button>
          </div>
        </td>
        <td class="fw-bold text-success">${formatoDinero(item.precio * item.cantidad)}</td>
        <td class="text-end">
          <button class="btn btn-sm btn-outline-danger" type="button" onclick="quitarDelCarrito(${item.productoId})" title="Quitar">
            <i class="bi bi-x-lg"></i>
          </button>
        </td>
      </tr>
    `).join('');
  }

  const total = carrito.reduce((acc, it) => acc + (it.precio * it.cantidad), 0);
  const items = carrito.reduce((acc, it) => acc + it.cantidad, 0);
  document.getElementById('totalVenta').textContent = formatoDinero(total);
  document.getElementById('totalVentaMini').textContent = `${carrito.length} producto(s)`;
  document.getElementById('resumenCantidadProductos').textContent = String(carrito.length);
  document.getElementById('resumenCantidadItems').textContent = String(items);
  document.getElementById('badgeItemsCarrito').textContent = `${items} item${items === 1 ? '' : 's'}`;
}

function cambiarCantidad(productoId, delta) {
  const item = carrito.find((i) => Number(i.productoId) === Number(productoId));
  if (!item) return;
  const nueva = item.cantidad + delta;
  if (nueva <= 0) return quitarDelCarrito(productoId);
  if (nueva > item.stock_vigente) {
    alerta(`Stock vigente insuficiente para "${item.nombre}". Disponible: ${item.stock_vigente}.`, 'warning');
    return;
  }
  item.cantidad = nueva;
  renderCarrito();
}

function setCantidad(productoId, valor) {
  const item = carrito.find((i) => Number(i.productoId) === Number(productoId));
  if (!item) return;
  const nueva = Math.floor(Number(valor));
  if (!nueva || nueva <= 0) {
    quitarDelCarrito(productoId);
    return;
  }
  if (nueva > item.stock_vigente) {
    alerta(`Stock vigente insuficiente para "${item.nombre}". Disponible: ${item.stock_vigente}.`, 'warning');
    item.cantidad = item.stock_vigente;
    renderCarrito();
    return;
  }
  item.cantidad = nueva;
  renderCarrito();
}

function quitarDelCarrito(productoId) {
  carrito = carrito.filter((i) => Number(i.productoId) !== Number(productoId));
  renderCarrito();
}

function vaciarCarrito() {
  if (!carrito.length) return;
  carrito = [];
  renderCarrito();
}

function limpiarVenta() {
  carrito = [];
  clienteSeleccionado = null;
  ultimaFactura = null;
  document.getElementById('btnVerFactura').disabled = true;
  document.getElementById('metodoPago').value = 'Efectivo';
  document.getElementById('referenciaPago').value = '';
  actualizarCampoReferencia();
  document.getElementById('inputDniCliente').value = '';
  limpiarBusqueda();
  renderCliente();
  renderCarrito();
  ocultarAlerta();
}

function ocultarAlerta() {
  const el = document.getElementById('alerta');
  if (el) el.classList.add('d-none');
}

// ===================== CLIENTES =====================
function nombreCompletoCliente(cliente) {
  if (!cliente) return '';
  const nombres = String(cliente.Nombres || '').trim();
  const apellidos = String(cliente.Apellidos || '').trim();
  return [nombres, apellidos].filter(Boolean).join(' ').trim();
}

function resumenLineaCliente(cliente) {
  if (!cliente) return '';
  const tel = cliente['Teléfono'] ? `Tel: ${cliente['Teléfono']}` : 'Sin teléfono';
  const dir = cliente['Dirección'] ? ` · ${cliente['Dirección']}` : '';
  return tel + dir;
}

function renderCliente() {
  const boxSel = document.getElementById('clienteSeleccionadoBox');
  const boxBusqueda = document.getElementById('clienteBusquedaBox');
  const badge = document.getElementById('clienteEstadoBadge');

  if (clienteSeleccionado) {
    boxSel.classList.remove('d-none');
    boxBusqueda.classList.add('d-none');
    if (badge) {
      badge.className = 'badge text-bg-success';
      badge.textContent = `DNI ${clienteSeleccionado.DNI}`;
    }

    const nombre = nombreCompletoCliente(clienteSeleccionado);
    document.getElementById('clienteNombreResumen').textContent = nombre || `DNI ${clienteSeleccionado.DNI}`;
    document.getElementById('clienteDetalleResumen').textContent = `DNI ${clienteSeleccionado.DNI} · ${resumenLineaCliente(clienteSeleccionado)}`;
  } else {
    boxSel.classList.add('d-none');
    boxBusqueda.classList.remove('d-none');
    if (badge) {
      badge.className = 'badge text-bg-light border';
      badge.textContent = 'Sin cliente';
    }
  }

  const btnCobrar = document.getElementById('btnCobrar');
  if (btnCobrar) btnCobrar.disabled = !clienteSeleccionado;
}

function cambiarCliente() {
  // Muestra el buscador manteniendo la cédula actual para facilitar corrección/cambio
  const dniActual = clienteSeleccionado?.DNI ?? document.getElementById('inputDniCliente').value.trim();
  clienteSeleccionado = null;
  renderCliente();
  const input = document.getElementById('inputDniCliente');
  input.value = dniActual || '';
  input.focus();
  input.select();
}

async function buscarClientePorDni() {
  const dni = document.getElementById('inputDniCliente').value.trim();
  if (!dni) return alerta('Ingresa la cédula/DNI del cliente.', 'warning');
  if (!/^\d+$/.test(dni)) return alerta('La cédula/DNI debe contener solo números.', 'warning');

  const res = await fetchConPata(`/api/caja/clientes/${encodeURIComponent(dni)}`);
  const data = await res.json();
  if (res.status === 404) {
    clienteSeleccionado = null;
    renderCliente();
    dniPendienteRegistro = dni;
    document.getElementById('dniNoEncontrado').textContent = dni;
    getModalClienteNoEncontrado().show();
    return;
  }
  if (!res.ok) return alerta(data.error || 'Error al buscar cliente', 'danger');

  clienteSeleccionado = data;
  renderCliente();
  alerta(`Cliente DNI ${data.DNI} seleccionado.`, 'success');
}

function abrirModalCliente(modo, datos = {}) {
  document.getElementById('clienteModo').value = modo;
  const titulo = document.getElementById('modalClienteTitulo');
  const subtitulo = document.getElementById('modalClienteSubtitulo');
  const inputDni = document.getElementById('clienteDni');
  const inputNombres = document.getElementById('clienteNombres');
  const inputApellidos = document.getElementById('clienteApellidos');
  const inputTel = document.getElementById('clienteTelefono');
  const inputDir = document.getElementById('clienteDireccion');

  if (modo === 'editar' && clienteSeleccionado) {
    titulo.textContent = 'Editar cliente';
    subtitulo.textContent = 'Actualiza los datos del cliente. La cédula no se puede cambiar.';
    inputDni.value = clienteSeleccionado.DNI;
    inputDni.disabled = true;
    inputNombres.value = clienteSeleccionado.Nombres ?? '';
    inputApellidos.value = clienteSeleccionado.Apellidos ?? '';
    inputTel.value = clienteSeleccionado['Teléfono'] ?? '';
    inputDir.value = clienteSeleccionado['Dirección'] ?? '';
  } else {
    titulo.textContent = 'Registrar cliente';
    subtitulo.textContent = 'Completa los datos del cliente para poder seleccionarlo en la venta.';
    inputDni.value = datos.dni || document.getElementById('inputDniCliente').value.trim() || '';
    inputDni.disabled = false;
    inputNombres.value = datos.nombres || '';
    inputApellidos.value = datos.apellidos || '';
    inputTel.value = datos.telefono || '';
    inputDir.value = datos.direccion || '';
  }
  getModalCliente().show();
}

async function guardarCliente(e) {
  e.preventDefault();
  const modo = document.getElementById('clienteModo').value;
  const dni = document.getElementById('clienteDni').value.trim();
  const nombres = document.getElementById('clienteNombres').value.trim();
  const apellidos = document.getElementById('clienteApellidos').value.trim();
  const telefono = document.getElementById('clienteTelefono').value.trim();
  const direccion = document.getElementById('clienteDireccion').value.trim();

  if (!/^\d+$/.test(dni)) return alerta('La cédula/DNI debe ser numérica.', 'warning');
  if (!nombres || !apellidos) return alerta('Nombres y apellidos son obligatorios.', 'warning');
  if (telefono && !/^\d+$/.test(telefono)) return alerta('El teléfono debe ser numérico.', 'warning');

  const url = modo === 'editar' ? `/api/caja/clientes/${encodeURIComponent(dni)}` : '/api/caja/clientes';
  const method = modo === 'editar' ? 'PUT' : 'POST';
  const res = await fetchConPata(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dni, nombres, apellidos, telefono, direccion }),
  });
  const data = await res.json();
  if (!res.ok) return alerta(data.error || 'No se pudo guardar el cliente', 'danger');

  clienteSeleccionado = data;
  renderCliente();
  getModalCliente().hide();
  alerta(modo === 'editar' ? 'Cliente actualizado correctamente.' : 'Cliente registrado y seleccionado.');
}

function quitarCliente() {
  clienteSeleccionado = null;
  renderCliente();
  const input = document.getElementById('inputDniCliente');
  input.value = '';
  input.focus();
}

// ===================== COBRO / FACTURA =====================
function cobrar() {
  if (!clienteSeleccionado) return alerta('Selecciona o registra un cliente antes de cobrar.', 'warning');
  if (!carrito.length) return alerta('El carrito está vacío. Agrega productos antes de cobrar.', 'warning');

  const pago = obtenerReferenciaPago();
  if (pago.error) return alerta(pago.error, 'warning');

  const total = carrito.reduce((acc, it) => acc + (it.precio * it.cantidad), 0);
  const nombreCliente = nombreCompletoCliente(clienteSeleccionado) || `DNI ${clienteSeleccionado.DNI}`;
  const items = carrito.reduce((acc, it) => acc + it.cantidad, 0);

  document.getElementById('confirmarTotal').textContent = formatoDinero(total);
  document.getElementById('confirmarCliente').textContent = `${nombreCliente} (DNI ${clienteSeleccionado.DNI})`;
  document.getElementById('confirmarProductos').textContent = `${carrito.length} producto(s) · ${items} unidad(es)`;
  document.getElementById('confirmarMetodo').textContent = pago.metodo;
  const refWrap = document.getElementById('confirmarReferenciaWrap');
  refWrap.classList.toggle('d-none', !pago.referencia);
  document.getElementById('confirmarReferencia').textContent = pago.referencia || '—';

  getModalConfirmar().show();
}

async function registrarVenta() {
  const pago = obtenerReferenciaPago();
  if (pago.error) return alerta(pago.error, 'warning');

  const payload = {
    clienteDni: clienteSeleccionado.DNI,
    metodoPago: pago.metodo,
    referencia: pago.referencia,
    items: carrito.map((it) => ({ productoId: it.productoId, cantidad: it.cantidad })),
  };

  const res = await fetchConPata('/api/caja/ventas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();

  if (!res.ok) {
    // Si backend detecta producto vencido/sin stock vigente, mostrar modal de vencido
    if (data.code === 'PRODUCTO_VENCIDO' && data.producto) {
      mostrarModalVencido(
        { id: data.producto.id, Nombre: data.producto.nombre },
        data.error || 'Producto vencido. No se puede completar la venta.'
      );
    }
    return alerta(data.error || 'No se pudo registrar la venta', 'danger');
  }

  ultimaFactura = data;
  document.getElementById('btnVerFactura').disabled = false;
  mostrarFactura(data);
  alerta(`Venta registrada correctamente. Factura #${data.factura.id}.`, 'success');

  // Reset de carrito (mantener cliente seleccionado para agilizar compras consecutivas)
  carrito = [];
  renderCarrito();
}

function metodoRequiereReferencia(metodo) {
  return String(metodo || '').trim().toLowerCase() !== 'efectivo';
}

function actualizarCampoReferencia() {
  const metodo = document.getElementById('metodoPago').value;
  const bloque = document.getElementById('bloqueReferencia');
  const input = document.getElementById('referenciaPago');
  const requiere = metodoRequiereReferencia(metodo);
  bloque.classList.toggle('d-none', !requiere);
  input.required = requiere;
  if (!requiere) input.value = '';
}

function obtenerReferenciaPago() {
  const metodo = document.getElementById('metodoPago').value;
  const referencia = document.getElementById('referenciaPago').value.trim();
  if (metodoRequiereReferencia(metodo) && !referencia) {
    return { error: 'Ingresa el número de referencia/comprobante para este método de pago.' };
  }
  return { metodo, referencia: referencia || null };
}

function confirmarCompra() {
  const modalEl = document.getElementById('modalConfirmarCompra');
  modalEl.addEventListener('hidden.bs.modal', () => registrarVenta(), { once: true });
  getModalConfirmar().hide();
}

function mostrarFactura(data) {
  const factura = data.factura || {};
  const items = data.items || [];
  const fecha = factura.Fecha ? new Date(factura.Fecha).toLocaleString('es-EC') : new Date().toLocaleString('es-EC');
  const metodo = factura.metodo_pago || document.getElementById('metodoPago').value || '—';
  const referencia = factura.referencia || document.getElementById('referenciaPago').value.trim() || '';
  const clienteDni = factura.cliente_dni;

  document.getElementById('facturaTitulo').textContent = `Factura #${factura.id ?? '—'}`;
  document.getElementById('facturaSubtitulo').textContent = `Venta registrada en caja`;
  document.getElementById('facturaFecha').textContent = fecha;
  document.getElementById('facturaMetodo').textContent = metodo;
  const refWrap = document.getElementById('facturaReferenciaWrap');
  refWrap.classList.toggle('d-none', !referencia);
  document.getElementById('facturaReferencia').textContent = referencia || '—';

  const nombre = nombreCompletoCliente(clienteSeleccionado);
  const tel = clienteSeleccionado && clienteSeleccionado['Teléfono'] ? ` · Tel: ${clienteSeleccionado['Teléfono']}` : '';
  const dir = clienteSeleccionado && clienteSeleccionado['Dirección'] ? ` · ${clienteSeleccionado['Dirección']}` : '';
  document.getElementById('facturaCliente').textContent = `${nombre} (DNI ${clienteDni})`;
  document.getElementById('facturaClienteDetalle').textContent = `Cliente registrado${tel}${dir}`;

  const tbody = document.getElementById('facturaItems');
  tbody.innerHTML = items.map((it) => `
    <tr>
      <td>
        <div class="fw-semibold">${escapeHtml(it.nombre || ('Producto #' + it.productoId))}</div>
        <div class="small text-muted">Código: #${it.productoId}</div>
      </td>
      <td class="text-center">${Number(it.cantidad || 0)}</td>
      <td class="text-end">${formatoDinero(it.precio_unitario || 0)}</td>
      <td class="text-end fw-semibold">${formatoDinero(it.subtotal || 0)}</td>
    </tr>
  `).join('');

  document.getElementById('facturaTotal').textContent = formatoDinero(data.total ?? factura.Monto ?? 0);
  document.getElementById('facturaNota').textContent = `Atendido por: ${factura.responsable_nombre || 'Cajero'} · Gracias por su compra.`;
  getModalFactura().show();
}

function verUltimaFactura() {
  if (!ultimaFactura) return;
  mostrarFactura(ultimaFactura);
}

// ===================== EVENTOS =====================
document.addEventListener('DOMContentLoaded', () => {
  actualizarFechaCaja();
  renderCliente();
  renderCarrito();

  // Búsqueda / escáner
  const inputBusqueda = document.getElementById('inputBusquedaProducto');
  const btnLimpiar = document.getElementById('btnLimpiarBusqueda');
  const btnVerTodos = document.getElementById('btnVerTodosProductos');

  btnLimpiar.addEventListener('click', limpiarBusqueda);
  if (btnVerTodos) btnVerTodos.addEventListener('click', verTodosProductos);

  inputBusqueda.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      buscarProductos();
    }
    if (e.key === 'Escape') {
      ocultarResultadosBusqueda();
      setEstadoListaProductos('Mostrando resultados de búsqueda.');
    }
  });

  // Búsqueda en vivo (suave) para nombre/código mientras escribe
  let debounceTimer = null;
  inputBusqueda.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    const val = inputBusqueda.value.trim();
    if (!val) { ocultarResultadosBusqueda(); return; }
    debounceTimer = setTimeout(() => buscarProductos(), 250);
  });

  // Cliente
  document.getElementById('btnBuscarCliente').addEventListener('click', buscarClientePorDni);
  document.getElementById('inputDniCliente').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      buscarClientePorDni();
    }
  });
  document.getElementById('btnNuevoCliente').addEventListener('click', () => abrirModalCliente('crear'));
  document.getElementById('btnRegistrarClienteNoEncontrado').addEventListener('click', () => {
    const dni = dniPendienteRegistro;
    const modalEl = document.getElementById('modalClienteNoEncontrado');
    modalEl.addEventListener('hidden.bs.modal', () => {
      if (dni) abrirModalCliente('crear', { dni });
    }, { once: true });
    getModalClienteNoEncontrado().hide();
  });
  document.getElementById('btnEditarCliente').addEventListener('click', () => {
    if (!clienteSeleccionado) return alerta('Primero selecciona un cliente.', 'warning');
    abrirModalCliente('editar');
  });
  const btnCambiar = document.getElementById('btnCambiarCliente');
  if (btnCambiar) btnCambiar.addEventListener('click', cambiarCliente);
  document.getElementById('btnQuitarCliente').addEventListener('click', quitarCliente);
  document.getElementById('formCliente').addEventListener('submit', guardarCliente);

  // Cobro / factura
  document.getElementById('btnCobrar').addEventListener('click', cobrar);
  document.getElementById('btnConfirmarCompra').addEventListener('click', confirmarCompra);
  document.getElementById('btnVerFactura').addEventListener('click', verUltimaFactura);
  document.getElementById('metodoPago').addEventListener('change', actualizarCampoReferencia);
  actualizarCampoReferencia();

  // Exponer funciones usadas por onclick inline
  window.agregarProductoAlCarrito = agregarProductoAlCarrito;
  window.cambiarCantidad = cambiarCantidad;
  window.setCantidad = setCantidad;
  window.quitarDelCarrito = quitarDelCarrito;
  window.vaciarCarrito = vaciarCarrito;
  window.limpiarVenta = limpiarVenta;
  window.verUltimaFactura = verUltimaFactura;
});
