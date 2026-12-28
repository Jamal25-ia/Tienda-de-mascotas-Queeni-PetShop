const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

// Cargar public/js/utils.js en un contexto sandbox para evaluar sus funciones
const code = fs.readFileSync('./public/js/utils.js', 'utf8');
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(code, sandbox);

const { formatoDinero, escapeHtml } = sandbox;

test('formatoDinero - caso normal', () => {
  const resultado = formatoDinero(150.5);
  assert.strictEqual(resultado, '$150.50');
});

test('formatoDinero - caso de error / valor no válido (undefined/null)', () => {
  const resultado = formatoDinero(undefined);
  assert.strictEqual(resultado, '$0.00');
});

test('escapeHtml - caso normal', () => {
  const resultado = escapeHtml('<b>Hola & Cía</b>');
  assert.strictEqual(resultado, '&lt;b&gt;Hola &amp; Cía&lt;/b&gt;');
});

test('escapeHtml - caso de error / valor nulo', () => {
  const resultado = escapeHtml(null);
  assert.strictEqual(resultado, '');
});
