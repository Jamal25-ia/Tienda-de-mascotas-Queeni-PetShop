const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

// ==========================================
// 1. CONFIGURACIÓN DEL ENTORNO SANDBOX PARA UI (utils.js)
// ==========================================
const sandbox = {
  document: {
    getElementById: (id) => {
      sandbox.mockElements = sandbox.mockElements || {};
      if (!sandbox.mockElements[id]) {
        sandbox.mockElements[id] = {
          className: '',
          textContent: '',
          classList: {
            classes: new Set(['d-none']),
            add(c) { this.classes.add(c); },
            remove(c) { this.classes.delete(c); },
            contains(c) { return this.classes.has(c); }
          }
        };
      }
      return sandbox.mockElements[id];
    }
  },
  bootstrap: {
    Modal: class {
      constructor(el, options) {
        this.el = el;
        this.options = options;
        this.shown = false;
      }
      show() { this.shown = true; }
    }
  }
};

vm.createContext(sandbox);
const code = fs.readFileSync('./public/js/utils.js', 'utf8');
vm.runInContext(code, sandbox);

const { formatoDinero, escapeHtml, mostrarLoader, crearModalHelper, mostrarModal } = sandbox;

// ==========================================
// 2. FUNCIONES DE CÁLCULO AVANZADO (Facturas y Gráficas/Reportes)
// ==========================================
function calcularSubtotalItem(item) {
  const precio = Number(item.precio || 0);
  const cantidad = Number(item.cantidad || 0);
  return precio * cantidad;
}

function calcularTotalCarrito(carrito) {
  if (!Array.isArray(carrito) || carrito.length === 0) return 0;
  return carrito.reduce((acc, item) => acc + calcularSubtotalItem(item), 0);
}

function procesarDatosGraficaVentas(data) {
  const totales = (data?.totales || []).map((v) => Number(v || 0));
  const totalPeriodo = totales.reduce((a, b) => a + b, 0);
  const cantidadPeriodo = totales.length > 0 ? totales.filter(v => v > 0).length : 0;
  const promedioVenta = totales.length > 0 ? totalPeriodo / totales.length : 0;

  return {
    totales,
    totalPeriodo,
    promedioVenta: Number(promedioVenta.toFixed(2))
  };
}

// ==========================================
// 3. SUITE DE PRUEBAS UNIFICADA Y AVANZADA
// ==========================================

test('Utilidades - formatoDinero: Casos normales y límites', () => {
  assert.strictEqual(formatoDinero(1000), '$1000.00');
  assert.strictEqual(formatoDinero(45.5), '$45.50');
  assert.strictEqual(formatoDinero(0), '$0.00');
  assert.strictEqual(formatoDinero('99.99'), '$99.99');
});

test('Utilidades - formatoDinero: Casos de error / entradas no numéricas', () => {
  assert.strictEqual(formatoDinero(null), '$0.00');
  assert.strictEqual(formatoDinero(undefined), '$0.00');
});

test('Utilidades - escapeHtml: Casos normales con caracteres especiales y XSS', () => {
  const input = '<script>alert("Hacker & Co")</script>';
  const expected = '&lt;script&gt;alert(&quot;Hacker &amp; Co&quot;)&lt;/script&gt;';
  assert.strictEqual(escapeHtml(input), expected);
});

test('Utilidades - escapeHtml: Casos de error / entradas nulas o indefinidas', () => {
  assert.strictEqual(escapeHtml(null), '');
  assert.strictEqual(escapeHtml(undefined), '');
  assert.strictEqual(escapeHtml(123), '123');
});

test('UI y DOM - mostrarLoader: Gestión de contadores y clases CSS', () => {
  mostrarLoader(true);
  const loader = sandbox.document.getElementById('loaderOverlay');
  assert.strictEqual(loader.classList.contains('d-none'), false);

  mostrarLoader(false);
  assert.strictEqual(loader.classList.contains('d-none'), true);
});

test('UI y DOM - mostrarModal: Helper y caché de instancias', () => {
  const modalId = 'modalTestUnificado';
  const modalInstance1 = mostrarModal(modalId);
  const modalInstance2 = mostrarModal(modalId);

  assert.notStrictEqual(modalInstance1, null);
  assert.strictEqual(modalInstance1, modalInstance2);
  assert.strictEqual(modalInstance1.shown, true);
});

test('Facturación y Cálculos - Carrito: Subtotales y total general', () => {
  const carrito = [
    { productoId: 1, nombre: 'Comida Perro 10kg', precio: 30.00, cantidad: 2 },
    { productoId: 2, nombre: 'Shampoo Antipulgas', precio: 12.50, cantidad: 1 },
    { productoId: 3, nombre: 'Juguete Hueso', precio: 5.75, cantidad: 3 }
  ];

  assert.strictEqual(calcularSubtotalItem(carrito[0]), 60.00);
  assert.strictEqual(calcularSubtotalItem(carrito[1]), 12.50);
  assert.strictEqual(calcularSubtotalItem(carrito[2]), 17.25);

  const total = calcularTotalCarrito(carrito);
  assert.strictEqual(total, 89.75);
  assert.strictEqual(formatoDinero(total), '$89.75');
});

test('Facturación y Cálculos - Carrito: Caso de error / carrito vacío o nulo', () => {
  assert.strictEqual(calcularTotalCarrito([]), 0);
  assert.strictEqual(calcularTotalCarrito(null), 0);
  assert.strictEqual(formatoDinero(calcularTotalCarrito(undefined)), '$0.00');
});

test('Gráficas y Reportes - Ventas: Procesamiento de estadísticas por periodo', () => {
  const dataReporte = {
    totales: [150.50, 200.00, 0, 350.25, 100.00]
  };

  const resultado = procesarDatosGraficaVentas(dataReporte);

  assert.deepStrictEqual(resultado.totales, [150.50, 200.00, 0, 350.25, 100.00]);
  assert.strictEqual(resultado.totalPeriodo, 800.75);
  assert.strictEqual(resultado.promedioVenta, 160.15);
});

test('Gráficas y Reportes - Ventas: Caso de error / datos vacíos o nulos', () => {
  const resultadoVacio = procesarDatosGraficaVentas(null);

  assert.deepStrictEqual(resultadoVacio.totales, []);
  assert.strictEqual(resultadoVacio.totalPeriodo, 0);
  assert.strictEqual(resultadoVacio.promedioVenta, 0);
});
