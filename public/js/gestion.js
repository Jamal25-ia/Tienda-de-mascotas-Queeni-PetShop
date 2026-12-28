let facturasCache = [];
let clientesCache = [];
let modalFacturaInstance = null;

function renderTablaFacturas(lista) {
  const tbody = document.getElementById('tbodyFacturas');
  if (!lista.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-4">No se encontraron facturas.</td></tr>';
    return;
  }

  tbody.innerHTML = lista
    .map((f) => {
      const fechaStr = new Date(f.Fecha).toLocaleString();
      const clienteNombre = [f.cliente_nombres, f.cliente_apellidos].filter(Boolean).join(' ').trim();
      const clienteLabel = f.cliente_dni
        ? `${clienteNombre ? `${clienteNombre} · ` : ''}DNI ${f.cliente_dni}`
        : '<span class="text-muted">Consumidor final</span>';
      return `
        <tr>
          <td class="fw-semibold">#${f.id}</td>
          <td>${fechaStr}</td>
          <td>${clienteLabel}</td>
          <td>${f.responsable_nombre || '—'}</td>
          <td>
            <span class="badge bg-light text-dark border">${f.metodo_pago || '—'}</span>
            ${f.referencia ? `<div class="small text-muted mt-1">Ref: ${f.referencia}</div>` : ''}
          </td>
          <td class="fw-bold text-success">$${Number(f.Monto || 0).toFixed(2)}</td>
          <td class="text-end">
            <button class="btn btn-sm btn-outline-dark" onclick="verDetalleFactura(${f.id})">
              Ver ítems (${f.items.length})
            </button>
          </td>
        </tr>
      `;
    })
    .join('');
}

function filtrarFacturas() {
  const q = document.getElementById('buscarFactura').value.trim().toLowerCase();
  if (!q) return renderTablaFacturas(facturasCache);

  const filtradas = facturasCache.filter((f) =>
    String(f.id).includes(q) ||
    String(f.cliente_dni || '').toLowerCase().includes(q) ||
    String(f.cliente_nombres || '').toLowerCase().includes(q) ||
    String(f.cliente_apellidos || '').toLowerCase().includes(q) ||
    String(f.metodo_pago || '').toLowerCase().includes(q) ||
    String(f.referencia || '').toLowerCase().includes(q) ||
    String(f.responsable_nombre || '').toLowerCase().includes(q)
  );
  renderTablaFacturas(filtradas);
}

function verDetalleFactura(facturaId) {
  const f = facturasCache.find((item) => Number(item.id) === Number(facturaId));
  if (!f) return;

  const clienteNombre = [f.cliente_nombres, f.cliente_apellidos].filter(Boolean).join(' ').trim();
  document.getElementById('modalFacturaTitulo').textContent = `Factura #${f.id}`;
  document.getElementById('modalFacturaSubtitulo').textContent =
    `${new Date(f.Fecha).toLocaleString()} · Cliente: ${f.cliente_dni ? `${clienteNombre ? clienteNombre + ' · ' : ''}DNI ${f.cliente_dni}` : 'Consumidor final'}${f.referencia ? ` · Ref: ${f.referencia}` : ''}`;
  document.getElementById('modalFacturaTotal').textContent = `Total: $${Number(f.Monto || 0).toFixed(2)}`;

  const body = document.getElementById('modalFacturaBody');
  if (!f.items.length) {
    body.innerHTML = '<div class="text-muted text-center py-3">Sin ítems registrados en esta factura.</div>';
  } else {
    body.innerHTML = `
      <ul class="list-group list-group-flush">
        ${f.items
          .map((it) => {
            const nombre = it.producto_nombre || `Producto #${it.id_Item}`;
            const cant = Number(it.Cantidad || 0);
            const precio = Number(it.precio_unitario || 0);
            return `
              <li class="list-group-item d-flex justify-content-between align-items-center px-0">
                <div>
                  <div class="fw-semibold">${nombre}</div>
                  <small class="text-muted">${cant} × $${precio.toFixed(2)}</small>
                </div>
                <span class="fw-bold">$${(cant * precio).toFixed(2)}</span>
              </li>
            `;
          })
          .join('')}
      </ul>
    `;
  }

  if (!modalFacturaInstance) {
    modalFacturaInstance = new bootstrap.Modal(document.getElementById('modalDetalleFactura'));
  }
  modalFacturaInstance.show();
}

async function cargarReportes() {
  const res = await fetchConPata('/api/reportes/ventas');
  const data = await res.json();
  if (!res.ok) return alerta(data.error || 'Error al cargar reportes', 'danger');

  document.getElementById('ventasHoyMonto').textContent = `$${Number(data.hoy.total_ventas).toFixed(2)}`;
  document.getElementById('ventasHoyCantidad').textContent = data.hoy.cantidad_facturas;

  const metodosEl = document.getElementById('ventasHoyMetodos');
  if (!data.hoy.por_metodo || !data.hoy.por_metodo.length) {
    metodosEl.innerHTML = '<span class="text-muted">Sin ventas hoy</span>';
  } else {
    metodosEl.innerHTML = data.hoy.por_metodo
      .map((m) => `<span class="badge bg-light text-dark border me-1 mb-1">${m.metodo}: $${Number(m.total).toFixed(2)} (${m.facturas})</span>`)
      .join('');
  }

  facturasCache = data.historial || [];
  filtrarFacturas();
}

function renderTablaClientes(lista) {
  const tbody = document.getElementById('tbodyClientes');
  if (!lista.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-4">No hay clientes registrados.</td></tr>';
    return;
  }

  tbody.innerHTML = lista
    .map((c) => {
      const fechaReg = c.FechaRegistro ? new Date(c.FechaRegistro).toLocaleDateString() : '—';
      const nombre = [c.Nombres, c.Apellidos].filter(Boolean).join(' ').trim() || '—';
      return `
        <tr>
          <td class="fw-semibold">${c.DNI}</td>
          <td>${nombre}</td>
          <td>${c.Teléfono ?? '—'}</td>
          <td>${c.Dirección || '—'}</td>
          <td>${fechaReg}</td>
          <td><span class="badge bg-secondary">${c.total_facturas}</span></td>
          <td class="text-end">
            <button class="btn btn-sm btn-outline-danger" onclick="eliminarCliente(${c.DNI})">
              Eliminar
            </button>
          </td>
        </tr>
      `;
    })
    .join('');
}

function filtrarClientes() {
  const q = document.getElementById('buscarCliente').value.trim().toLowerCase();
  if (!q) return renderTablaClientes(clientesCache);

  const filtrados = clientesCache.filter((c) =>
    String(c.DNI).includes(q) ||
    String(c.Nombres || '').toLowerCase().includes(q) ||
    String(c.Apellidos || '').toLowerCase().includes(q) ||
    String(c.Teléfono || '').includes(q) ||
    String(c.Dirección || '').toLowerCase().includes(q)
  );
  renderTablaClientes(filtrados);
}

async function cargarClientes() {
  const res = await fetchConPata('/api/clientes');
  const data = await res.json();
  if (!res.ok) return alerta(data.error || 'Error al cargar clientes', 'danger');

  clientesCache = data;
  filtrarClientes();
}

async function eliminarCliente(dni) {
  if (!confirm(`¿Eliminar permanentemente al cliente con DNI ${dni}?`)) return;
  const res = await fetchConPata(`/api/clientes/${dni}`, { method: 'DELETE' });
  const data = await res.json();
  if (!res.ok) return alerta(data.error || 'No se pudo eliminar el cliente', 'danger');

  alerta(`Cliente con DNI ${dni} eliminado.`);
  cargarClientes();
}

// Inicialización al cargar el DOM
document.addEventListener('DOMContentLoaded', () => {
  cargarReportes();
  cargarClientes();
});