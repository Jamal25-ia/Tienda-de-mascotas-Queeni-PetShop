let facturasCache = [];
let clientesCache = [];
const getModalFactura = crearModalHelper('modalDetalleFactura');
let chartVentas = null;
let statsContexto = { vista: 'dias', mes: '', anio: '', dia: '' };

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
        ? `${clienteNombre ? `${escapeHtml(clienteNombre)} · ` : ''}DNI ${escapeHtml(String(f.cliente_dni))}`
        : '<span class="text-muted">Consumidor final</span>';
      return `
        <tr>
          <td class="fw-semibold">#${escapeHtml(String(f.id))}</td>
          <td>${escapeHtml(fechaStr)}</td>
          <td>${clienteLabel}</td>
          <td>${escapeHtml(f.responsable_nombre || '—')}</td>
          <td>
            <span class="badge bg-light text-dark border">${escapeHtml(f.metodo_pago || '—')}</span>
            ${f.referencia ? `<div class="small text-muted mt-1">Ref: ${escapeHtml(f.referencia)}</div>` : ''}
          </td>
          <td class="fw-bold text-success">${formatoDinero(f.Monto)}</td>
          <td class="text-end">
            <button class="btn btn-sm btn-outline-dark" onclick="verDetalleFactura(${Number(f.id)})">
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
  document.getElementById('modalFacturaTotal').textContent = `Total: ${formatoDinero(f.Monto)}`;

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
                  <div class="fw-semibold">${escapeHtml(nombre)}</div>
                  <small class="text-muted">${cant} × ${formatoDinero(precio)}</small>
                </div>
                <span class="fw-bold">${formatoDinero(cant * precio)}</span>
              </li>
            `;
          })
          .join('')}
      </ul>
    `;
  }

  getModalFactura()?.show();
}

async function cargarReportes() {
  const res = await fetchConPata('/api/reportes/ventas');
  const data = await res.json();
  if (!res.ok) return alerta(data.error || 'Error al cargar reportes', 'danger');

  document.getElementById('ventasHoyMonto').textContent = formatoDinero(data.hoy.total_ventas);
  document.getElementById('ventasHoyCantidad').textContent = data.hoy.cantidad_facturas;

  const metodosEl = document.getElementById('ventasHoyMetodos');
  if (!data.hoy.por_metodo || !data.hoy.por_metodo.length) {
    metodosEl.innerHTML = '<span class="text-muted">Sin ventas hoy</span>';
  } else {
    metodosEl.innerHTML = data.hoy.por_metodo
      .map((m) => `<span class="badge bg-light text-dark border me-1 mb-1">${escapeHtml(m.metodo)}: ${formatoDinero(m.total)} (${m.facturas})</span>`)
      .join('');
  }

  facturasCache = data.historial || [];
  filtrarFacturas();
}

function setStatsControlesPorVista(vista) {
  const mes = document.getElementById('statsMes');
  const anio = document.getElementById('statsAnio');
  const dia = document.getElementById('statsDia');
  const hint = document.getElementById('statsHint');
  mes.classList.toggle('d-none', vista !== 'dias');
  anio.classList.toggle('d-none', vista !== 'meses');
  dia.classList.toggle('d-none', vista !== 'horas');
  if (vista === 'dias') hint.textContent = 'Haz clic en una barra de un día para ver ese día por horas.';
  else if (vista === 'meses') hint.textContent = 'Puedes filtrar por año o dejarlo vacío para ver los últimos meses con ventas.';
  else hint.textContent = 'Selecciona un día para ver las ventas distribuidas por hora.';
}

function obtenerParametrosStats() {
  const vista = document.getElementById('statsVista').value;
  const params = new URLSearchParams({ vista });
  if (vista === 'meses') {
    const anio = document.getElementById('statsAnio').value.trim();
    if (anio) params.set('anio', anio);
  } else if (vista === 'horas') {
    const dia = document.getElementById('statsDia').value;
    if (dia) params.set('dia', dia);
  } else {
    const mes = document.getElementById('statsMes').value;
    if (mes) params.set('mes', mes);
  }
  return { vista, params };
}

function renderChartEstadisticas(data) {
  const canvas = document.getElementById('chartVentas');
  const ctx = canvas.getContext('2d');
  const totalPeriodo = (data.totales || []).reduce((a, b) => a + Number(b || 0), 0);
  const cantidadPeriodo = (data.cantidades || []).reduce((a, b) => a + Number(b || 0), 0);

  document.getElementById('statsTitulo').textContent = data.titulo || 'Estadísticas';
  document.getElementById('statsSubtitulo').textContent =
    `Total del periodo: ${formatoDinero(totalPeriodo)} · ${cantidadPeriodo} venta(s)`;

  statsContexto = {
    vista: data.vista,
    mes: data.mes || document.getElementById('statsMes').value || '',
    anio: document.getElementById('statsAnio').value || '',
    dia: data.dia || document.getElementById('statsDia').value || '',
  };

  if (chartVentas) chartVentas.destroy();

  chartVentas = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: data.labels || [],
      datasets: [
        {
          label: 'Ventas ($)',
          data: (data.totales || []).map((v) => Number(v || 0)),
          backgroundColor: 'rgba(255, 122, 61, 0.55)',
          borderColor: 'rgba(255, 122, 61, 1)',
          borderWidth: 1,
          borderRadius: 6,
          maxBarThickness: 48,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctxTip) => {
              const i = ctxTip.dataIndex;
              const total = Number((data.totales || [])[i] || 0);
              const cant = Number((data.cantidades || [])[i] || 0);
              return ` ${formatoDinero(total)} (${cant} venta${cant === 1 ? '' : 's'})`;
            },
          },
        },
      },
      scales: {
        y: {
          beginAtZero: true,
          ticks: {
            callback: (value) => '$' + Number(value).toFixed(0),
          },
        },
        x: {
          ticks: { maxRotation: 0, autoSkip: true },
        },
      },
      onClick: (_evt, elements) => {
        if (!elements.length) return;
        if (statsContexto.vista !== 'dias') return;
        const idx = elements[0].index;
        const diaNum = String((data.labels || [])[idx] || '').padStart(2, '0');
        const mes = statsContexto.mes || document.getElementById('statsMes').value;
        if (!mes || !/^\d{2}$/.test(diaNum)) return;
        const diaCompleto = `${mes}-${diaNum}`;
        document.getElementById('statsVista').value = 'horas';
        document.getElementById('statsDia').value = diaCompleto;
        setStatsControlesPorVista('horas');
        cargarEstadisticas();
      },
    },
  });
}

async function cargarEstadisticas() {
  const { params } = obtenerParametrosStats();
  const res = await fetchConPata(`/api/reportes/estadisticas?${params.toString()}`);
  const data = await res.json();
  if (!res.ok) return alerta(data.error || 'Error al cargar estadísticas', 'danger');

  // Sincronizar controles con lo que el servidor resolvió (defaults)
  if (data.mes) document.getElementById('statsMes').value = data.mes;
  if (data.dia) document.getElementById('statsDia').value = data.dia;
  if (data.vista) document.getElementById('statsVista').value = data.vista;
  setStatsControlesPorVista(data.vista || document.getElementById('statsVista').value);
  renderChartEstadisticas(data);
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
          <td class="fw-semibold">${escapeHtml(String(c.DNI))}</td>
          <td>${escapeHtml(nombre)}</td>
          <td>${escapeHtml(c.Teléfono ?? '—')}</td>
          <td>${escapeHtml(c.Dirección || '—')}</td>
          <td>${escapeHtml(fechaReg)}</td>
          <td><span class="badge bg-secondary">${escapeHtml(String(c.total_facturas))}</span></td>
          <td class="text-end">
            <button class="btn btn-sm btn-outline-danger" onclick="eliminarCliente(${Number(c.DNI)})">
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

function inicializarControlesEstadisticas() {
  const hoy = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const yyyy = hoy.getFullYear();
  const mm = pad(hoy.getMonth() + 1);
  const dd = pad(hoy.getDate());
  document.getElementById('statsMes').value = `${yyyy}-${mm}`;
  document.getElementById('statsAnio').value = String(yyyy);
  document.getElementById('statsDia').value = `${yyyy}-${mm}-${dd}`;
  document.getElementById('statsVista').value = 'dias';
  setStatsControlesPorVista('dias');

  document.getElementById('statsVista').addEventListener('change', () => {
    setStatsControlesPorVista(document.getElementById('statsVista').value);
    cargarEstadisticas();
  });
  document.getElementById('statsMes').addEventListener('change', cargarEstadisticas);
  document.getElementById('statsAnio').addEventListener('change', cargarEstadisticas);
  document.getElementById('statsDia').addEventListener('change', cargarEstadisticas);
  document.getElementById('btnCargarStats').addEventListener('click', cargarEstadisticas);
}

// Inicialización al cargar el DOM
document.addEventListener('DOMContentLoaded', () => {
  inicializarControlesEstadisticas();
  cargarReportes();
  cargarEstadisticas();
  cargarClientes();
});