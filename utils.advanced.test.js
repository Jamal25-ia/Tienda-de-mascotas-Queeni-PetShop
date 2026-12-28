const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

// Configurar entorno simulado (DOM y Bootstrap mock) para pruebas avanzadas de utils.js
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

const { formatoDinero, escapeHtml, mostrarLoader, alerta, crearModalHelper, mostrarModal } = sandbox;

test('Suite Avanzada: formatoDinero - Casos normales y límites', () => {
  assert.strictEqual(formatoDinero(1000), '$1000.00');
  assert.strictEqual(formatoDinero(45.5), '$45.50');
  assert.strictEqual(formatoDinero(0), '$0.00');
  assert.strictEqual(formatoDinero('99.99'), '$99.99');
});

test('Suite Avanzada: formatoDinero - Casos de error / entradas no numéricas', () => {
  assert.strictEqual(formatoDinero(null), '$0.00');
  assert.strictEqual(formatoDinero(undefined), '$0.00');
});

test('Suite Avanzada: escapeHtml - Casos normales con caracteres especiales y XSS', () => {
  const input = '<script>alert("Hacker & Co")</script>';
  const expected = '&lt;script&gt;alert(&quot;Hacker &amp; Co&quot;)&lt;/script&gt;';
  assert.strictEqual(escapeHtml(input), expected);
});

test('Suite Avanzada: escapeHtml - Casos de error / entradas nulas o indefinidas', () => {
  assert.strictEqual(escapeHtml(null), '');
  assert.strictEqual(escapeHtml(undefined), '');
  assert.strictEqual(escapeHtml(123), '123');
});

test('Suite Avanzada: mostrarLoader - Gestión de contadores y clases CSS', () => {
  // Caso normal: activar loader
  mostrarLoader(true);
  const loader = sandbox.document.getElementById('loaderOverlay');
  assert.strictEqual(loader.classList.contains('d-none'), false);

  // Caso normal: desactivar loader
  mostrarLoader(false);
  assert.strictEqual(loader.classList.contains('d-none'), true);
});

test('Suite Avanzada: mostrarModal - Helper y caché de instancias', () => {
  const modalId = 'modalTest';
  const modalInstance1 = mostrarModal(modalId);
  const modalInstance2 = mostrarModal(modalId);

  // Debe retornar instancia válida y utilizar caché
  assert.notStrictEqual(modalInstance1, null);
  assert.strictEqual(modalInstance1, modalInstance2);
  assert.strictEqual(modalInstance1.shown, true);
});
