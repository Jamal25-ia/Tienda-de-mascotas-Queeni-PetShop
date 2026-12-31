const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

// Capturador de rutas de Express para pruebas de integración de API en memoria (sin BD real)
const apiRoutes = { post: {}, put: {} };
const expressMock = () => ({
  use: () => {},
  get: () => {},
  post: (path, ...handlers) => { apiRoutes.post[path] = handlers[handlers.length - 1]; },
  put: (path, ...handlers) => { apiRoutes.put[path] = handlers[handlers.length - 1]; },
  delete: () => {},
  patch: () => {},
  set: () => {},
  disable: () => {}
});
expressMock.urlencoded = () => () => {};
expressMock.json = () => () => {};
expressMock.static = () => () => {};

// Mock de Pool de PostgreSQL para transacciones y consultas totalmente en memoria
class MockPool {
  constructor() {
    this.queriesLog = [];
  }
  async query(sql, params) {
    this.queriesLog.push({ sql, params });
    if (sql.includes('SELECT id, "Nombre", "Correo", "Pass", "RolAdmin" FROM public."Usuarios"')) {
      const correo = params[0];
      if (correo === 'admin@petshop.com') {
        return { rowCount: 1, rows: [{ id: 1, Nombre: 'Admin', Correo: 'admin@petshop.com', Pass: 'mock-hash', RolAdmin: 1 }] };
      }
      return { rowCount: 0, rows: [] };
    }
    if (sql.includes('SELECT "DNI" FROM public.clientes')) {
      return { rowCount: 1, rows: [{ DNI: 12345678 }] };
    }
    if (sql.includes('SELECT id, "Nombre", "Precio_Individual" FROM public."Inventario"')) {
      return { rowCount: 1, rows: [{ id: 1, Nombre: 'Croquetas Premium', Precio_Individual: 25.00 }] };
    }
    if (sql.includes('SELECT id, "Cantidad", "FechaVencimiento"')) {
      return { rowCount: 1, rows: [{ id: 10, Cantidad: 10, FechaVencimiento: '2028-01-01', vencido: false }] };
    }
    if (sql.includes('INSERT INTO public."Factura"')) {
      return { rowCount: 1, rows: [{ id: 99, Fecha: new Date(), Monto: 50.00, 'Metodo de Pago': 'Efectivo', Cliente: 12345678, UsuarioResponsable: 1, Referencia: null }] };
    }
    if (sql.includes('INSERT INTO public.clientes')) {
      return { rowCount: 1, rows: [{ DNI: 87654321, Nombres: 'María', Apellidos: 'Pérez', Teléfono: 999999, Dirección: 'Av. Principal' }] };
    }
    if (sql.includes('UPDATE public.clientes')) {
      return { rowCount: 1, rows: [{ DNI: 12345678, Nombres: 'Juan Actualizado', Apellidos: 'Pérez', Teléfono: 111111, Dirección: 'Nueva Dir' }] };
    }
    return { rowCount: 0, rows: [] };
  }
  async connect() {
    const poolInstance = this;
    return {
      query: async (sql, params) => poolInstance.query(sql, params),
      release: () => {}
    };
  }
}

const mockPoolInstance = new MockPool();

const serverCode = fs.readFileSync('./server.js', 'utf8');
const serverSandbox = {
  process: { env: {} },
  __dirname: __dirname,
  require: (mod) => {
    if (mod === 'express') return expressMock;
    if (mod === 'dotenv') return { config: () => {} };
    if (mod === 'pg') return { Pool: class { constructor() { return mockPoolInstance; } } };
    if (mod === 'bcrypt') return {
      compare: async (plain, hash) => plain === 'password123' && hash === 'mock-hash'
    };
    if (mod === 'fs') return fs;
    if (mod === 'path') return path;
    if (mod === 'express-session') return () => () => {};
    return {};
  },
  console: console,
  intentosLoginPorIp: new Map(),
  MAX_INTENTOS_LOGIN: 3,
  MINUTOS_BLOQUEO_LOGIN: 5,
  pool: mockPoolInstance
};

vm.createContext(serverSandbox);
vm.runInContext(serverCode.replace(/app\.listen[\s\S]*$/, ''), serverSandbox);

const { textoLimpio, obtenerEstadoLoginIp, registrarFalloLogin } = serverSandbox;

// 2. Cargar lógica real de producto.js y utils.js
const utilsCode = fs.readFileSync('./public/js/utils.js', 'utf8');
const productoCode = fs.readFileSync('./public/js/producto.js', 'utf8');
const clientSandbox = {
  window: { matchMedia: () => ({ matches: false }), innerWidth: 1200 },
  document: {
    readyState: 'loading',
    addEventListener: () => {},
    getElementById: () => ({ classList: { add: () => {}, remove: () => {} } })
  },
  navigator: { userAgent: 'node-test', maxTouchPoints: 0 },
  sessionStorage: { getItem: () => '1', setItem: () => {} }
};
vm.createContext(clientSandbox);
vm.runInContext(utilsCode, clientSandbox);
vm.runInContext(productoCode, clientSandbox);

const { formatoDinero, escapeHtml, badgeVencimiento } = clientSandbox;

// ==========================================
// SUITE DE PRUEBAS UNIFICADA Y COMPLETA
// ==========================================

test('Seguridad Servidor - obtenerEstadoLoginIp: Caso normal (IP sin bloqueos)', () => {
  const ip = '192.168.1.50';
  const estado = obtenerEstadoLoginIp(ip);
  assert.strictEqual(estado.bloqueado, false);
  assert.strictEqual(estado.intentos, 0);
});

test('Seguridad Servidor - registrarFalloLogin: Caso de error / bloqueo por intentos excesivos', () => {
  const ip = '192.168.1.100';
  serverSandbox.intentosLoginPorIp.clear();

  registrarFalloLogin(ip);
  registrarFalloLogin(ip);
  const estadoFinal = registrarFalloLogin(ip);

  assert.strictEqual(estadoFinal.intentos, 3);
  assert.notStrictEqual(estadoFinal.bloqueadoHasta, null);

  const estadoVerificacion = obtenerEstadoLoginIp(ip);
  assert.strictEqual(estadoVerificacion.bloqueado, true);
});

test('Validación Servidor - textoLimpio: Caso normal (limpia espacios)', () => {
  assert.strictEqual(textoLimpio('  Producto Test  ', 50), 'Producto Test');
});

test('Validación Servidor - textoLimpio: Caso de error (excede longitud máxima)', () => {
  assert.strictEqual(textoLimpio('Texto demasido largo', 5), null);
});

test('Inventario Real - badgeVencimiento: Caso normal (stock vigente, no vence)', () => {
  const item = { stock_vigente: 15, proximo_vencimiento: null };
  // Cuando no vence, la columna muestra "No vence" y no se agrega badge extra.
  assert.strictEqual(badgeVencimiento(item), '');
});

test('Inventario Real - badgeVencimiento: Caso de error / sin stock vigente', () => {
  const itemVencido = { stock_vigente: 0, proximo_vencimiento: '2025-01-01' };
  assert.strictEqual(badgeVencimiento(itemVencido), '<span class="badge bg-secondary">Sin stock vigente</span>');
});

// ==========================================
// PRUEBAS DE AUTENTICACIÓN / LOGIN
// ==========================================

test('API Auth - Login: Caso normal (credenciales válidas, sesión iniciada)', async () => {
  const handler = apiRoutes.post['/login'];
  assert.notStrictEqual(handler, undefined);

  const req = {
    body: { correo: 'admin@petshop.com', pass: 'password123' },
    ip: '127.0.0.1',
    socket: { remoteAddress: '127.0.0.1' },
    session: {}
  };

  let redirectedUrl = '';
  const res = {
    redirect: (url) => { redirectedUrl = url; return res; },
    status: () => res,
    send: () => {}
  };

  await handler(req, res);

  assert.notStrictEqual(req.session.usuario, undefined);
  assert.strictEqual(req.session.usuario.correo, 'admin@petshop.com');
  assert.strictEqual(redirectedUrl, '/admin');
});

test('API Auth - Login: Caso de error (credenciales incorrectas, redirección con error)', async () => {
  const handler = apiRoutes.post['/login'];
  const req = {
    body: { correo: 'admin@petshop.com', pass: 'clave-incorrecta' },
    ip: '127.0.0.1',
    socket: { remoteAddress: '127.0.0.1' },
    session: {}
  };

  let redirectedUrl = '';
  const res = {
    redirect: (url) => { redirectedUrl = url; return res; },
    status: () => res,
    send: () => {}
  };

  await handler(req, res);

  assert.strictEqual(req.session.usuario, undefined);
  assert.match(redirectedUrl, /\/login\?error=1/);
});

// ==========================================
// PRUEBAS DE API (Vender, Añadir, Modificar) EN MEMORIA
// ==========================================

test('API Ventas - Registrar Venta: Caso normal (transacción completada)', async () => {
  const handler = apiRoutes.post['/api/caja/ventas'];
  const req = {
    body: {
      clienteDni: '12345678',
      metodoPago: 'Efectivo',
      items: [{ productoId: 1, cantidad: 2 }]
    },
    session: { usuario: { id: 1, nombre: 'Cajero Test' } }
  };

  let responseStatus = 200;
  let responseData = null;
  const res = {
    status: (s) => { responseStatus = s; return res; },
    json: (d) => { responseData = d; return res; }
  };

  await handler(req, res);

  assert.strictEqual(responseStatus, 201);
  assert.strictEqual(responseData.ok, true);
  assert.strictEqual(responseData.total, 50.00);
});

test('API Ventas - Registrar Venta: Caso de error (método de pago no válido)', async () => {
  const handler = apiRoutes.post['/api/caja/ventas'];
  const req = {
    body: {
      clienteDni: '12345678',
      metodoPago: 'Invalido',
      items: [{ productoId: 1, cantidad: 1 }]
    },
    session: { usuario: { id: 1, nombre: 'Cajero Test' } }
  };

  let responseStatus = 200;
  let responseData = null;
  const res = {
    status: (s) => { responseStatus = s; return res; },
    json: (d) => { responseData = d; return res; }
  };

  await handler(req, res);

  assert.strictEqual(responseStatus, 400);
  assert.match(responseData.error, /método de pago/i);
});

test('API Clientes - Añadir Cliente: Caso normal', async () => {
  const handler = apiRoutes.post['/api/caja/clientes'];
  const req = {
    body: {
      dni: '87654321',
      nombres: 'María',
      apellidos: 'Pérez',
      telefono: '999999',
      direccion: 'Av. Principal'
    },
    session: { usuario: { id: 1, correo: 'admin@petshop.com', rolAdmin: 1 } }
  };

  let responseStatus = 200;
  let responseData = null;
  const res = {
    status: (s) => { responseStatus = s; return res; },
    json: (d) => { responseData = d; return res; }
  };

  const originalQuery = mockPoolInstance.query;
  mockPoolInstance.query = async (sql) => {
    if (sql.includes('SELECT "DNI" FROM public.clientes')) return { rowCount: 0, rows: [] };
    return originalQuery.call(mockPoolInstance, sql);
  };

  await handler(req, res);
  mockPoolInstance.query = originalQuery;

  assert.strictEqual(responseStatus, 201);
  assert.strictEqual(responseData.DNI, 87654321);
});

test('API Clientes - Modificar Cliente: Caso normal', async () => {
  const handler = apiRoutes.put['/api/caja/clientes/:dni'];
  const req = {
    params: { dni: '12345678' },
    body: {
      nombres: 'Juan Actualizado',
      apellidos: 'Pérez',
      telefono: '111111',
      direccion: 'Nueva Dir'
    },
    session: { usuario: { id: 1, correo: 'admin@petshop.com', rolAdmin: 1 } }
  };

  let responseStatus = 200;
  let responseData = null;
  const res = {
    status: (s) => { responseStatus = s; return res; },
    json: (d) => { responseData = d; return res; }
  };

  await handler(req, res);

  assert.strictEqual(responseStatus, 200);
  assert.strictEqual(responseData.Nombres, 'Juan Actualizado');
});

test('Utilidades Reales - formatoDinero y escapeHtml', () => {
  assert.strictEqual(formatoDinero(250.75), '$250.75');
  assert.strictEqual(escapeHtml('<script>alert("hacker")</script>'), '&lt;script&gt;alert(&quot;hacker&quot;)&lt;/script&gt;');
});
