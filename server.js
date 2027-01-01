require('dotenv').config();

const express = require('express');
const session = require('express-session');
const bcrypt = require('bcrypt');
const fs = require('fs');
const path = require('path');
const helmet = require('helmet');
const { Pool } = require('pg');

const app = express();
const isProduction = process.env.NODE_ENV === 'production';

app.disable('x-powered-by');

// Solo confiar en X-Forwarded-For si se configura explícitamente un proxy de confianza.
// TRUST_PROXY acepta: "true"/"1" (un salto), un número de saltos, o una IP/CIDR (lista por comas).
// Sin esta variable, Express ignora X-Forwarded-For y req.ip es la IP real de la conexión.
const trustProxy = String(process.env.TRUST_PROXY || '').trim();
if (trustProxy) {
  const lower = trustProxy.toLowerCase();
  if (lower === 'true') {
    app.set('trust proxy', 1);
  } else {
    const saltos = Number(trustProxy);
    app.set(
      'trust proxy',
      Number.isInteger(saltos) && saltos >= 0
        ? saltos
        : trustProxy.split(',').map((s) => s.trim()).filter(Boolean)
    );
  }
}

// Endurecimiento de cabeceras en producción (demo/host). CSP desactivado para no romper
// los CDNs (Bootstrap/Google Fonts) y scripts inline actuales.
if (isProduction) {
  app.use(helmet({ contentSecurityPolicy: false }));
}

const PORT = process.env.PORT || 3000;
const LOG_PATH = path.join(__dirname, 'Log.txt');
const MAX_INTENTOS_LOGIN = 3;
const MINUTOS_BLOQUEO_LOGIN = 5;
const intentosLoginPorIp = new Map();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

const MAX_TEXTO = {
  nombre: 100,
  apellido: 100,
  direccion: 250,
  referencia: 100,
  metodoPago: 50,
  dni: 20,
  telefono: 25,
  nombreProducto: 150,
};

const METODOS_PAGO_PERMITIDOS = ['Efectivo', 'Transferencia', 'Pago móvil', 'Tarjeta / Punto', 'Otro'];

function textoLimpio(valor, maxLen = 255) {
  if (valor === undefined || valor === null) return '';
  const str = String(valor).trim();
  if (str.length > maxLen) return null;
  return str;
}

function obtenerIp(req) {
  // req.ip respeta 'trust proxy': sin proxy configurado ignora X-Forwarded-For.
  const ipRaw = req.ip || req.socket?.remoteAddress || 'IP_DESCONOCIDA';
  return String(ipRaw).replace(/^::ffff:/, '');
}

function formatearFechaHora(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function registrarLog(ip, mensaje) {
  const linea = `[${formatearFechaHora()}] [IP: ${ip}] ${mensaje}\n`;
  // También a stdout para que Render Logs lo capture (el filesystem de Render es efímero).
  console.log(linea.trimEnd());
  try {
    fs.appendFileSync(LOG_PATH, linea, 'utf8');
  } catch (err) {
    console.error('Error al escribir en Log.txt:', err);
  }
}

function registrarAccion(req, accion, detalle = {}) {
  const ip = obtenerIp(req);
  const usuario = req.session?.usuario?.correo || 'No logeado';
  let detalleTexto = '';
  try {
    detalleTexto = Object.keys(detalle).length ? ` | detalle=${JSON.stringify(detalle)}` : '';
  } catch {
    detalleTexto = ' | detalle=[no serializable]';
  }
  registrarLog(ip, `${accion} | usuario=${usuario}${detalleTexto}`);
}

function obtenerEstadoLoginIp(ip) {
  const ahora = Date.now();
  const estado = intentosLoginPorIp.get(ip);
  if (!estado) return { bloqueado: false, intentos: 0, msRestantes: 0 };

  if (estado.bloqueadoHasta && estado.bloqueadoHasta > ahora) {
    return {
      bloqueado: true,
      intentos: estado.intentos,
      bloqueadoHasta: estado.bloqueadoHasta,
      msRestantes: estado.bloqueadoHasta - ahora,
    };
  }

  if (estado.bloqueadoHasta && estado.bloqueadoHasta <= ahora) {
    intentosLoginPorIp.delete(ip);
  }

  return { bloqueado: false, intentos: 0, msRestantes: 0 };
}

function registrarFalloLogin(ip) {
  const ahora = Date.now();
  const actual = intentosLoginPorIp.get(ip);
  const estado =
    actual && (!actual.bloqueadoHasta || actual.bloqueadoHasta > ahora)
      ? actual
      : { intentos: 0, bloqueadoHasta: null };

  estado.intentos += 1;

  if (estado.intentos >= MAX_INTENTOS_LOGIN) {
    estado.bloqueadoHasta = ahora + MINUTOS_BLOQUEO_LOGIN * 60 * 1000;
  }

  intentosLoginPorIp.set(ip, estado);
  return estado;
}

function limpiarIntentosLogin(ip) {
  intentosLoginPorIp.delete(ip);
}

app.use(express.urlencoded({ extended: true }));
app.use(express.json());

const cookieSecureEnv = String(process.env.COOKIE_SECURE || '').trim().toLowerCase();
const cookieSecure =
  cookieSecureEnv === 'true' || cookieSecureEnv === '1'
    ? true
    : cookieSecureEnv === 'false' || cookieSecureEnv === '0'
      ? false
      : process.env.NODE_ENV === 'production';

app.use(
  session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      // Por defecto: false en local, true si NODE_ENV=production.
      // Para forzarlo, define COOKIE_SECURE=true (HTTPS) o COOKIE_SECURE=false (HTTP local).
      secure: cookieSecure,
    },
  })
);

// Protección básica CSRF: bloquea cambios de estado desde otro origen.
app.use((req, res, next) => {
  const metodo = req.method.toUpperCase();
  if (!['POST', 'PUT', 'DELETE', 'PATCH'].includes(metodo)) return next();

  const origin = req.get('origin');
  if (!origin) return next(); // permite clientes no-navegador (curl, etc.)

  // Algunos navegadores/contextos envían Origin: "null" en formularios same-origin.
  if (origin === 'null') {
    const secFetchSite = (req.get('sec-fetch-site') || '').toLowerCase();
    if (secFetchSite === 'same-origin') return next();
  }

  let originHost = '';
  try {
    originHost = origin === 'null' ? new URL(req.get('referer') || '').host : new URL(origin).host;
  } catch {
    originHost = '';
  }

  const hostPermitido = req.get('host');
  const hostname = req.hostname; // respeta trust proxy (X-Forwarded-Host)
  const forwardedHost = req.get('x-forwarded-host') || '';
  const hostForwarded = forwardedHost.split(',')[0].trim();

  const publicUrl = String(process.env.PUBLIC_URL || process.env.APP_URL || '').trim();
  let publicHost = '';
  if (publicUrl) {
    try {
      publicHost = new URL(publicUrl).host;
    } catch {
      publicHost = publicUrl.replace(/^https?:\/\//i, '').split('/')[0].trim();
    }
  }

  const hostOk =
    !!originHost &&
    [hostPermitido, hostname, hostForwarded, publicHost].filter(Boolean).some((h) => h === originHost);

  if (!hostOk) {
    console.warn('[CSRF] Bloqueado por origen', {
      origin,
      originHost,
      host: hostPermitido,
      hostname,
      xForwardedHost: forwardedHost,
      publicHost,
      secFetchSite: req.get('sec-fetch-site'),
      url: req.originalUrl,
    });
    if ((req.originalUrl || '').startsWith('/api/')) {
      return res.status(403).json({ error: 'Solicitud bloqueada por validación de origen.' });
    }
    return res.status(403).send('Solicitud bloqueada por validación de origen.');
  }

  return next();
});

app.use((req, res, next) => {
  const inicio = Date.now();
  res.on('finish', () => {
    const ip = obtenerIp(req);
    const ruta = req.originalUrl || req.url;

    // Evita llenar el log con archivos estáticos
    if (/\.(css|js|png|jpg|jpeg|svg|ico|webp|map)(\?|$)/i.test(ruta)) return;

    const usuario = req.session?.usuario?.correo || 'No logeado';
    const ms = Date.now() - inicio;
    registrarLog(ip, `${req.method} ${ruta} -> ${res.statusCode} (${ms}ms) usuario=${usuario}`);
  });
  next();
});

// Middleware para proteger rutas según rol
function exigirLogin(req, res, next) {
  if (!req.session.usuario) {
    if ((req.originalUrl || '').startsWith('/api/')) return res.status(401).json({ error: 'No autenticado' });
    return res.redirect('/login');
  }
  next();
}

function exigirAdmin(req, res, next) {
  if (!req.session.usuario) {
    if ((req.originalUrl || '').startsWith('/api/')) return res.status(401).json({ error: 'No autenticado' });
    return res.redirect('/login');
  }
  if (Number(req.session.usuario.rolAdmin) !== 1) {
    if ((req.originalUrl || '').startsWith('/api/')) return res.status(403).json({ error: 'Solo el administrador puede realizar esta acción' });
    return res.redirect('/caja');
  }
  next();
}

// Mostrar login
app.get('/login', (req, res) => {
  const ip = obtenerIp(req);
  const estado = obtenerEstadoLoginIp(ip);

  if (estado.bloqueado) {
    const minutosRestantes = Math.max(1, Math.ceil(estado.msRestantes / 60000));
    registrarLog(ip, `Intento de acceso a /login bloqueado (${minutosRestantes} min restantes)`);
    return res
      .status(429)
      .send(`Demasiados intentos fallidos. IP bloqueada temporalmente. Intenta de nuevo en ${minutosRestantes} minuto(s).`);
  }

  registrarLog(ip, 'Acceso a pantalla de login');
  res.sendFile(path.join(__dirname, 'views', 'login.html'));
});

app.use(express.static(path.join(__dirname, 'public')));

// Procesar login
app.post('/login', async (req, res) => {
  const { correo, pass } = req.body;
  const ip = obtenerIp(req);
  const correoNormalizado = String(correo || '').trim().toLowerCase();
  const estadoInicial = obtenerEstadoLoginIp(ip);

  if (estadoInicial.bloqueado) {
    const minutosRestantes = Math.max(1, Math.ceil(estadoInicial.msRestantes / 60000));
    registrarLog(ip, `Login bloqueado por exceso de intentos (correo=${correoNormalizado || 'vacío'})`);
    return res
      .status(429)
      .send(`Demasiados intentos fallidos. IP bloqueada temporalmente. Intenta de nuevo en ${minutosRestantes} minuto(s).`);
  }

  try {
    const result = await pool.query(
      'SELECT id, "Nombre", "Correo", "Pass", "RolAdmin" FROM public."Usuarios" WHERE "Correo" = $1',
      [correoNormalizado]
    );

    const user = result.rows[0];
    const claveValida = user ? await bcrypt.compare(pass || '', user.Pass) : false;

    if (!user || !claveValida) {
      const estadoFallo = registrarFalloLogin(ip);
      const restantes = Math.max(0, MAX_INTENTOS_LOGIN - estadoFallo.intentos);

      if (estadoFallo.bloqueadoHasta && estadoFallo.bloqueadoHasta > Date.now()) {
        registrarLog(
          ip,
          `Login fallido (correo=${correoNormalizado || 'vacío'}). IP bloqueada por ${MINUTOS_BLOQUEO_LOGIN} minutos`
        );
        return res
          .status(429)
          .send(`Demasiados intentos fallidos. IP bloqueada por ${MINUTOS_BLOQUEO_LOGIN} minutos.`);
      }

      registrarLog(
        ip,
        `Login fallido (correo=${correoNormalizado || 'vacío'}). Intento ${estadoFallo.intentos}/${MAX_INTENTOS_LOGIN}`
      );
      return res.redirect(`/login?error=1&restantes=${restantes}`);
    }

    limpiarIntentosLogin(ip);
    registrarLog(ip, `Login exitoso (correo=${correoNormalizado}, rol=${Number(user.RolAdmin) === 1 ? 'admin' : 'cajero'})`);

    req.session.usuario = {
      id: user.id,
      nombre: user.Nombre,
      correo: user.Correo,
      rolAdmin: user.RolAdmin,
    };

    if (Number(user.RolAdmin) === 1) {
      return res.redirect('/admin');
    }
    return res.redirect('/caja');
  } catch (err) {
    console.error(err);
    registrarLog(ip, `Error en login (correo=${correoNormalizado || 'vacío'}): ${err.message}`);
    return res.status(500).send('Error en el servidor');
  }
});

// Ventanas según rol
//----------------------------------------ADMIN--------------------------------

app.get('/admin', exigirAdmin, (req, res) => {
  res.redirect('/admin/producto');
});

app.get('/admin/producto', exigirAdmin, (req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'admin/producto.html'));
});

app.get('/admin/gestion', exigirAdmin, (req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'admin/gestion.html'));
});

// Editar nombre y precio de un producto
app.put('/api/productos/:id', exigirAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const { nombre, precio } = req.body;
  const precioNum = Number(precio);

  if (!id || Number.isNaN(id)) {
    return res.status(400).json({ error: 'ID de producto no válido' });
  }

  if (!nombre?.trim() || Number.isNaN(precioNum) || precioNum <= 0) {
    return res.status(400).json({ error: 'Nombre y precio válido son obligatorios' });
  }

  try {
    const result = await pool.query(
      `UPDATE public."Inventario"
       SET "Nombre" = $1, "Precio_Individual" = $2
       WHERE id = $3
       RETURNING *`,
      [nombre.trim(), precioNum, id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Producto no encontrado' });
    }

    registrarAccion(req, 'PRODUCTO_EDITADO', { id, nombre: result.rows[0].Nombre, precio: Number(result.rows[0].Precio_Individual) });
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar el producto' });
  }
});

// Listar productos con su resumen y todos sus lotes
app.get('/api/inventario', exigirAdmin, async (req, res) => {
  try {
    const productosRes = await pool.query(`
      SELECT
        i.id,
        i."Nombre",
        i."Precio_Individual",
        COALESCE(SUM(CASE
          WHEN l."FechaVencimiento" IS NULL OR l."FechaVencimiento" > CURRENT_DATE
          THEN l."Cantidad" ELSE 0
        END), 0) AS stock_vigente,
        COALESCE(SUM(CASE
          WHEN l."FechaVencimiento" IS NOT NULL AND l."FechaVencimiento" <= CURRENT_DATE
          THEN l."Cantidad" ELSE 0
        END), 0) AS stock_vencido,
        MIN(CASE
          WHEN l."Cantidad" > 0 AND l."FechaVencimiento" IS NOT NULL AND l."FechaVencimiento" > CURRENT_DATE
          THEN l."FechaVencimiento"
        END) AS proximo_vencimiento
      FROM public."Inventario" i
      LEFT JOIN public."Lote" l ON l."Producto" = i.id
      GROUP BY i.id, i."Nombre", i."Precio_Individual"
      ORDER BY i."Nombre" ASC
    `);

    const lotesRes = await pool.query(`
      SELECT
        id,
        "Producto",
        "Cantidad",
        "FechaVencimiento",
        ("FechaVencimiento" IS NOT NULL AND "FechaVencimiento" <= CURRENT_DATE) AS vencido
      FROM public."Lote"
      ORDER BY "FechaVencimiento" ASC NULLS LAST, id ASC
    `);

    const lotesPorProducto = new Map();
    for (const lote of lotesRes.rows) {
      const prodId = Number(lote.Producto);
      if (!lotesPorProducto.has(prodId)) {
        lotesPorProducto.set(prodId, []);
      }
      lotesPorProducto.get(prodId).push(lote);
    }

    const data = productosRes.rows.map((p) => ({
      ...p,
      lotes: lotesPorProducto.get(Number(p.id)) || [],
    }));

    res.json(data);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener el inventario' });
  }
});

// Agregar lote (permite fechaVencimiento null si el producto no vence)
app.post('/api/lotes', exigirAdmin, async (req, res) => {
  const { productoId, cantidad, fechaVencimiento } = req.body;
  const cantNum = Number(cantidad);
  const fechaLimpia = fechaVencimiento ? String(fechaVencimiento).trim() : null;

  if (!productoId || !Number.isInteger(cantNum) || cantNum <= 0 || cantNum > 1000000) {
    return res.status(400).json({ error: 'Completa producto y una cantidad válida (número entero entre 1 y 1,000,000)' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO public."Lote" ("Producto", "Cantidad", "FechaVencimiento")
       VALUES ($1, $2, $3)
       RETURNING *`,
      [Number(productoId), cantNum, fechaLimpia]
    );

    registrarAccion(req, 'LOTE_CREADO', { id: result.rows[0].id, productoId: Number(productoId), cantidad: cantNum, fechaVencimiento: fechaLimpia });
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al registrar lote' });
  }
});

// Crear producto (id autoincremental en PostgreSQL)
app.post('/api/productos', exigirAdmin, async (req, res) => {
  const nombre = textoLimpio(req.body.nombre, MAX_TEXTO.nombreProducto);
  const precioNum = Number(req.body.precio);

  if (!nombre || !Number.isFinite(precioNum) || precioNum <= 0 || precioNum > 1e9) {
    return res.status(400).json({ error: 'Nombre y precio válido son obligatorios' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO public."Inventario" ("Nombre", "Precio_Individual")
       VALUES ($1, $2)
       RETURNING *`,
      [nombre, precioNum]
    );

    registrarAccion(req, 'PRODUCTO_CREADO', { id: result.rows[0].id, nombre: result.rows[0].Nombre, precio: Number(result.rows[0].Precio_Individual) });
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al crear producto' });
  }
});

// Borrar producto y sus lotes
app.delete('/api/productos/:id', exigirAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM public."Lote" WHERE "Producto" = $1', [id]);
    const del = await client.query(
      'DELETE FROM public."Inventario" WHERE id = $1 RETURNING id',
      [id]
    );
    await client.query('COMMIT');

    if (del.rowCount === 0) {
      return res.status(404).json({ error: 'Producto no encontrado' });
    }

    registrarAccion(req, 'PRODUCTO_BORRADO', { id });
    res.json({ ok: true });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23503') {
      return res.status(400).json({
        error: 'No se puede borrar el producto porque ya aparece en facturas registradas',
      });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al borrar producto' });
  } finally {
    client.release();
  }
});

// Cambiar número de stock (y opcionalmente fecha) de un lote
app.patch('/api/lotes/:id', exigirAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const cantidadNum = Number(req.body.cantidad);
  const { fechaVencimiento } = req.body;

  if (!Number.isInteger(cantidadNum) || cantidadNum < 0 || cantidadNum > 1000000) {
    return res.status(400).json({ error: 'La cantidad debe ser un número entero entre 0 y 1,000,000' });
  }

  try {
    const result = fechaVencimiento
      ? await pool.query(
          `UPDATE public."Lote"
           SET "Cantidad" = $1, "FechaVencimiento" = $2
           WHERE id = $3
           RETURNING *`,
          [cantidadNum, fechaVencimiento, id]
        )
      : await pool.query(
          `UPDATE public."Lote"
           SET "Cantidad" = $1
           WHERE id = $2
           RETURNING *`,
          [cantidadNum, id]
        );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Lote no encontrado' });
    }

    registrarAccion(req, 'LOTE_ACTUALIZADO', { id, cantidad: Number(result.rows[0].Cantidad), fechaVencimiento: result.rows[0].FechaVencimiento });
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar stock del lote' });
  }
});

// Borrar un lote
app.delete('/api/lotes/:id', exigirAdmin, async (req, res) => {
  const id = Number(req.params.id);

  try {
    const del = await pool.query('DELETE FROM public."Lote" WHERE id = $1 RETURNING id', [id]);
    if (del.rowCount === 0) {
      return res.status(404).json({ error: 'Lote no encontrado' });
    }
    registrarAccion(req, 'LOTE_BORRADO', { id });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al borrar lote' });
  }
});

// ==========================================
// CLIENTES (CONTROL TOTAL - SOLO ADMIN)
// ==========================================

// Listar clientes registrados
app.get('/api/clientes', exigirAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        c."DNI",
        c."Nombres",
        c."Apellidos",
        c."Teléfono",
        c."Dirección",
        c."FechaRegistro",
        COUNT(f.id) AS total_facturas
      FROM public.clientes c
      LEFT JOIN public."Factura" f ON f."Cliente" = c."DNI"
      GROUP BY c."DNI", c."Nombres", c."Apellidos", c."Teléfono", c."Dirección", c."FechaRegistro"
      ORDER BY c."FechaRegistro" DESC
    `);

    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener clientes' });
  }
});

// Eliminar cliente por DNI (único rol con permiso: Admin)
app.delete('/api/clientes/:dni', exigirAdmin, async (req, res) => {
  const dni = Number(req.params.dni);

  if (!dni || Number.isNaN(dni)) {
    return res.status(400).json({ error: 'DNI de cliente no válido' });
  }

  try {
    const del = await pool.query(
      'DELETE FROM public.clientes WHERE "DNI" = $1 RETURNING "DNI"',
      [dni]
    );

    if (del.rowCount === 0) {
      return res.status(404).json({ error: 'Cliente no encontrado' });
    }

    registrarAccion(req, 'CLIENTE_ELIMINADO', { dni });
    res.json({ ok: true, dni });
  } catch (err) {
    // Si tiene facturas asociadas en public."Factura"
    if (err.code === '23503') {
      return res.status(400).json({
        error: 'No se puede eliminar el cliente porque tiene facturas registradas.',
      });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar cliente' });
  }
});

// ==========================================
// REPORTES: HISTORIAL Y VENTAS DEL DÍA
// ==========================================

// Estadísticas agregadas (zona horaria negocio). Rango máximo controlado.
app.get('/api/reportes/estadisticas', exigirAdmin, async (req, res) => {
  try {
    const vista = String(req.query.vista || 'dias').trim(); // meses | dias | horas
    const tz = 'America/Caracas';
    let labels = [];
    let totales = [];
    let cantidades = [];
    let titulo = '';

    if (vista === 'meses') {
      const anio = String(req.query.anio || '').trim();
      const year = /^\d{4}$/.test(anio) ? anio : null;
      const params = year ? [year] : [];
      const whereYear = year ? `AND to_char(("Fecha" AT TIME ZONE '${tz}'), 'YYYY') = $1` : '';
      const r = await pool.query(`
        SELECT * FROM (
          SELECT
            to_char(date_trunc('month', "Fecha" AT TIME ZONE '${tz}'), 'YYYY-MM') AS periodo,
            COALESCE(SUM("Monto"), 0) AS total,
            COUNT(*) AS cantidad
          FROM public."Factura"
          WHERE 1=1 ${whereYear}
          GROUP BY 1
          ORDER BY 1 DESC
          LIMIT 24
        ) t
        ORDER BY periodo ASC
      `, params);
      labels = r.rows.map(x => x.periodo);
      totales = r.rows.map(x => Number(x.total));
      cantidades = r.rows.map(x => Number(x.cantidad));
      titulo = year ? `Ventas por mes (${year})` : 'Ventas por mes (últimos 24 meses)';
    } else if (vista === 'horas') {
      const dia = String(req.query.dia || '').trim();
      const day = /^\d{4}-\d{2}-\d{2}$/.test(dia) ? dia : new Date().toLocaleDateString('en-CA', { timeZone: 'America/Caracas' });
      const r = await pool.query(`
        SELECT
          EXTRACT(HOUR FROM ("Fecha" AT TIME ZONE '${tz}'))::int AS hora,
          COALESCE(SUM("Monto"), 0) AS total,
          COUNT(*) AS cantidad
        FROM public."Factura"
        WHERE ("Fecha" AT TIME ZONE '${tz}')::date = $1::date
        GROUP BY 1
        ORDER BY 1 ASC
      `, [day]);
      const porHora = new Map(r.rows.map(x => [Number(x.hora), x]));
      for (let h = 0; h < 24; h++) {
        const row = porHora.get(h);
        labels.push(String(h).padStart(2, '0') + ':00');
        totales.push(Number(row?.total || 0));
        cantidades.push(Number(row?.cantidad || 0));
      }
      titulo = `Ventas por hora (${day})`;
      return res.json({ vista, titulo, labels, totales, cantidades, dia: day });
    } else {
      // dias (por defecto): requiere mes YYYY-MM
      const mes = String(req.query.mes || '').trim();
      const month = /^\d{4}-\d{2}$/.test(mes) ? mes : new Date().toLocaleDateString('en-CA', { timeZone: 'America/Caracas' }).slice(0, 7);
      const [y, m] = month.split('-').map(Number);
      const daysInMonth = new Date(y, m, 0).getDate();
      const r = await pool.query(`
        SELECT
          EXTRACT(DAY FROM ("Fecha" AT TIME ZONE '${tz}'))::int AS dia,
          COALESCE(SUM("Monto"), 0) AS total,
          COUNT(*) AS cantidad
        FROM public."Factura"
        WHERE to_char(("Fecha" AT TIME ZONE '${tz}'), 'YYYY-MM') = $1
        GROUP BY 1
        ORDER BY 1 ASC
      `, [month]);
      const porDia = new Map(r.rows.map(x => [Number(x.dia), x]));
      for (let d = 1; d <= daysInMonth; d++) {
        const row = porDia.get(d);
        labels.push(String(d).padStart(2, '0'));
        totales.push(Number(row?.total || 0));
        cantidades.push(Number(row?.cantidad || 0));
      }
      titulo = `Ventas por día (${month})`;
      return res.json({ vista: 'dias', titulo, labels, totales, cantidades, mes: month });
    }

    res.json({ vista, titulo, labels, totales, cantidades });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al generar estadísticas' });
  }
});

app.get('/api/reportes/ventas', exigirAdmin, async (req, res) => {
  try {
    // 1. Resumen de ventas del día (ajustado a zona horaria local del negocio)
    const resumenHoyRes = await pool.query(`
      SELECT
        COALESCE(SUM("Monto"), 0) AS total_ventas_hoy,
        COUNT(*) AS cantidad_facturas_hoy
      FROM public."Factura"
      WHERE ("Fecha" AT TIME ZONE 'America/Caracas')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'America/Caracas')::date
    `);

    // Desglose por método de pago del día
    const metodosHoyRes = await pool.query(`
      SELECT
        COALESCE(NULLIF(TRIM("Metodo de Pago"), ''), 'No especificado') AS metodo,
        COUNT(*) AS facturas,
        COALESCE(SUM("Monto"), 0) AS total
      FROM public."Factura"
      WHERE ("Fecha" AT TIME ZONE 'America/Caracas')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'America/Caracas')::date
      GROUP BY 1
      ORDER BY total DESC
    `);

    // 2. Historial de facturas con cliente, responsable e ítems
    const facturasRes = await pool.query(`
      SELECT
        f.id,
        f."Fecha",
        f."Monto",
        f."Metodo de Pago" AS metodo_pago,
        f."Referencia" AS referencia,
        f."Cliente" AS cliente_dni,
        c."Nombres" AS cliente_nombres,
        c."Apellidos" AS cliente_apellidos,
        c."Teléfono" AS cliente_telefono,
        c."Dirección" AS cliente_direccion,
        u."Nombre" AS responsable_nombre
      FROM public."Factura" f
      LEFT JOIN public.clientes c ON c."DNI" = f."Cliente"
      LEFT JOIN public."Usuarios" u ON u.id = f."UsuarioResponsable"
      ORDER BY f."Fecha" DESC, f.id DESC
      LIMIT 100
    `);

    // Se usa el precio/nombre guardados al momento de la venta (snapshot),
    // con fallback al catálogo solo para facturas antiguas sin snapshot.
    const itemsRes = await pool.query(`
      SELECT
        it.id,
        it.id_factura,
        it."Cantidad",
        it."id_Item",
        COALESCE(it."NombreProducto", inv."Nombre") AS producto_nombre,
        COALESCE(it."PrecioUnitario", inv."Precio_Individual") AS precio_unitario
      FROM public."ItemFactura" it
      LEFT JOIN public."Inventario" inv ON inv.id = it."id_Item"
      ORDER BY it.id ASC
    `);

    const itemsPorFactura = new Map();
    for (const item of itemsRes.rows) {
      const fId = Number(item.id_factura);
      if (!itemsPorFactura.has(fId)) {
        itemsPorFactura.set(fId, []);
      }
      itemsPorFactura.get(fId).push(item);
    }

    const historial = facturasRes.rows.map((f) => ({
      ...f,
      items: itemsPorFactura.get(Number(f.id)) || [],
    }));

    res.json({
      hoy: {
        total_ventas: Number(resumenHoyRes.rows[0].total_ventas_hoy),
        cantidad_facturas: Number(resumenHoyRes.rows[0].cantidad_facturas_hoy),
        por_metodo: metodosHoyRes.rows,
      },
      historial,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al generar el reporte de ventas' });
  }
});

//----------------------------------------CAJERo
app.get('/caja', exigirLogin, (req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'cajero.html'));
});

// Sesión actual (para UI)
app.get('/api/sesion', exigirLogin, (req, res) => {
  res.json({
    nombre: req.session.usuario?.nombre || '',
    correo: req.session.usuario?.correo || '',
    rolAdmin: Number(req.session.usuario?.rolAdmin) === 1,
  });
});

// ==========================================
// API CAJA (Cajero/Admin) - Clientes y Ventas
// ==========================================

// Buscar productos para caja (por código exacto o nombre). Incluye estado de stock/vencimiento.
app.get('/api/caja/productos', exigirLogin, async (req, res) => {
  const q = String(req.query.buscar || '').trim();
  const verTodos = String(req.query.todos || '') === '1';
  if (!q && !verTodos) return res.json([]);

  const esNumero = /^\d+$/.test(q);
  try {
    const params = [];
    let where = '';
    let orderBy = verTodos ? 'ORDER BY i.id ASC' : 'ORDER BY i."Nombre" ASC';
    let limit = verTodos ? 200 : 20;

    if (q) {
      if (esNumero) {
        params.push(Number(q), `%${q}%`);
        where = 'WHERE i.id = $1 OR i."Nombre" ILIKE $2';
        orderBy = `ORDER BY
          CASE WHEN $1::text ~ '^\\d+$' AND i.id::text = $1::text THEN 0 ELSE 1 END,
          i."Nombre" ASC`;
      } else {
        params.push(`%${q}%`);
        where = 'WHERE i."Nombre" ILIKE $1';
      }
    }

    const result = await pool.query(`
      SELECT
        i.id,
        i."Nombre",
        i."Precio_Individual",
        COALESCE(SUM(CASE
          WHEN l."FechaVencimiento" IS NULL OR l."FechaVencimiento" > CURRENT_DATE
          THEN l."Cantidad" ELSE 0
        END), 0) AS stock_vigente,
        COALESCE(SUM(CASE
          WHEN l."FechaVencimiento" IS NOT NULL AND l."FechaVencimiento" <= CURRENT_DATE
          THEN l."Cantidad" ELSE 0
        END), 0) AS stock_vencido,
        MIN(CASE
          WHEN l."Cantidad" > 0 AND l."FechaVencimiento" IS NOT NULL AND l."FechaVencimiento" > CURRENT_DATE
          THEN l."FechaVencimiento"
        END) AS proximo_vencimiento,
        BOOL_OR(l.id IS NOT NULL) AS tiene_lotes,
        BOOL_OR(l."FechaVencimiento" IS NOT NULL AND l."FechaVencimiento" <= CURRENT_DATE AND l."Cantidad" > 0) AS tiene_vencidos
      FROM public."Inventario" i
      LEFT JOIN public."Lote" l ON l."Producto" = i.id
      ${where}
      GROUP BY i.id, i."Nombre", i."Precio_Individual"
      ${orderBy}
      LIMIT ${limit}
    `, params);

    // Normalizar tipos numéricos
    const data = result.rows.map((r) => ({
      ...r,
      stock_vigente: Number(r.stock_vigente || 0),
      stock_vencido: Number(r.stock_vencido || 0),
      Precio_Individual: Number(r.Precio_Individual || 0),
    }));
    res.json(data);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al buscar productos' });
  }
});

// Obtener cliente por DNI (para seleccionar en caja)
app.get('/api/caja/clientes/:dni', exigirLogin, async (req, res) => {
  const dni = String(req.params.dni || '').trim();
  if (!/^\d+$/.test(dni)) {
    return res.status(400).json({ error: 'La cédula/DNI debe contener solo números' });
  }
  try {
    const result = await pool.query(
      `SELECT "DNI", "Nombres", "Apellidos", "Teléfono", "Dirección", "FechaRegistro"
       FROM public.clientes WHERE "DNI" = $1`,
      [Number(dni)]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Cliente no encontrado' });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al buscar cliente' });
  }
});

// Registrar cliente (sin eliminar). DNI obligatorio.
app.post('/api/caja/clientes', exigirLogin, async (req, res) => {
  const dniRaw = String(req.body.dni ?? '').trim();
  const nombres = String(req.body.nombres ?? '').trim();
  const apellidos = String(req.body.apellidos ?? '').trim();
  const telefonoRaw = String(req.body.telefono ?? '').trim();
  const direccion = String(req.body.direccion ?? '').trim();

  if (!/^\d{1,20}$/.test(dniRaw)) {
    return res.status(400).json({ error: 'La cédula/DNI es obligatoria y debe ser numérica (máx. 20 dígitos)' });
  }
  if (!nombres || nombres.length > MAX_TEXTO.nombre) {
    return res.status(400).json({ error: 'Nombres son obligatorios y no deben superar los 100 caracteres' });
  }
  if (!apellidos || apellidos.length > MAX_TEXTO.apellido) {
    return res.status(400).json({ error: 'Apellidos son obligatorios y no deben superar los 100 caracteres' });
  }
  if (direccion && direccion.length > MAX_TEXTO.direccion) {
    return res.status(400).json({ error: 'La dirección no debe superar los 250 caracteres' });
  }
  const dni = Number(dniRaw);
  const telefono = telefonoRaw ? ( /^\d+$/.test(telefonoRaw) && telefonoRaw.length <= MAX_TEXTO.telefono ? Number(telefonoRaw) : null ) : null;
  if (telefonoRaw && telefono === null) {
    return res.status(400).json({ error: 'El teléfono debe contener solo números (máx. 25 dígitos)' });
  }

  try {
    const existe = await pool.query('SELECT "DNI" FROM public.clientes WHERE "DNI" = $1', [dni]);
    if (existe.rowCount > 0) {
      return res.status(409).json({ error: 'Ya existe un cliente con esa cédula/DNI' });
    }

    const result = await pool.query(
      `INSERT INTO public.clientes ("DNI", "Nombres", "Apellidos", "Teléfono", "Dirección")
       VALUES ($1, $2, $3, $4, $5)
       RETURNING "DNI", "Nombres", "Apellidos", "Teléfono", "Dirección", "FechaRegistro"`,
      [dni, nombres, apellidos, telefono, direccion || null]
    );
    registrarAccion(req, 'CLIENTE_CREADO', { dni, nombres, apellidos, telefono, direccion: direccion || null });
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al registrar cliente' });
  }
});

// Editar cliente (sin eliminar)
app.put('/api/caja/clientes/:dni', exigirLogin, async (req, res) => {
  const dniParam = String(req.params.dni || '').trim();
  if (!/^\d{1,20}$/.test(dniParam)) {
    return res.status(400).json({ error: 'DNI no válido' });
  }
  const dni = Number(dniParam);
  const nombres = String(req.body.nombres ?? '').trim();
  const apellidos = String(req.body.apellidos ?? '').trim();
  const telefonoRaw = String(req.body.telefono ?? '').trim();
  const direccion = String(req.body.direccion ?? '').trim();

  if (!nombres || nombres.length > MAX_TEXTO.nombre) {
    return res.status(400).json({ error: 'Nombres son obligatorios y no deben superar los 100 caracteres' });
  }
  if (!apellidos || apellidos.length > MAX_TEXTO.apellido) {
    return res.status(400).json({ error: 'Apellidos son obligatorios y no deben superar los 100 caracteres' });
  }
  if (direccion && direccion.length > MAX_TEXTO.direccion) {
    return res.status(400).json({ error: 'La dirección no debe superar los 250 caracteres' });
  }
  const telefono = telefonoRaw ? (/^\d+$/.test(telefonoRaw) && telefonoRaw.length <= MAX_TEXTO.telefono ? Number(telefonoRaw) : null) : null;
  if (telefonoRaw && telefono === null) {
    return res.status(400).json({ error: 'El teléfono debe contener solo números (máx. 25 dígitos)' });
  }

  try {
    const result = await pool.query(
      `UPDATE public.clientes
       SET "Nombres" = $1, "Apellidos" = $2, "Teléfono" = $3, "Dirección" = $4
       WHERE "DNI" = $5
       RETURNING "DNI", "Nombres", "Apellidos", "Teléfono", "Dirección", "FechaRegistro"`,
      [nombres, apellidos, telefono, direccion || null, dni]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Cliente no encontrado' });
    }
    registrarAccion(req, 'CLIENTE_EDITADO', { dni, nombres, apellidos, telefono, direccion: direccion || null });
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar cliente' });
  }
});

// Crear venta / factura. Valida stock vigente y bloquea productos vencidos sin stock vigente.
// Descuenta de lotes vigentes por fecha de vencimiento más próxima (FEFO) y luego sin vencimiento.
app.post('/api/caja/ventas', exigirLogin, async (req, res) => {
  const { clienteDni, metodoPago, referencia, items } = req.body;
  const metodo = String(metodoPago || '').trim();
  const dni = String(clienteDni ?? '').trim();
  const ref = String(referencia ?? '').trim();

  if (!METODOS_PAGO_PERMITIDOS.includes(metodo)) {
    return res.status(400).json({ error: 'Método de pago no válido.' });
  }
  if (!/^\d{1,20}$/.test(dni)) {
    return res.status(400).json({ error: 'Debes seleccionar un cliente registrado por cédula/DNI para poder cobrar.' });
  }
  if (metodo.toLowerCase() !== 'efectivo') {
    if (!ref) {
      return res.status(400).json({ error: 'La referencia/comprobante es obligatoria para pagos no efectivo.' });
    }
    if (ref.length > MAX_TEXTO.referencia) {
      return res.status(400).json({ error: 'La referencia no puede superar los 100 caracteres.' });
    }
    if (!/^[a-zA-Z0-9\-_#.\s\/]{1,100}$/.test(ref)) {
      return res.status(400).json({ error: 'La referencia contiene caracteres no válidos.' });
    }
  } else {
    if (ref && (ref.length > MAX_TEXTO.referencia || !/^[a-zA-Z0-9\-_#.\s\/]{1,100}$/.test(ref))) {
      return res.status(400).json({ error: 'La referencia no es válida.' });
    }
  }
  if (!Array.isArray(items) || items.length === 0 || items.length > 100) {
    return res.status(400).json({ error: 'El carrito está vacío o tiene demasiados items' });
  }

  // Normalizar y validar items
  const itemsNorm = [];
  for (const it of items) {
    const productoId = Number(it.productoId);
    const cantidad = Number(it.cantidad);
    if (!productoId || Number.isNaN(productoId) || !Number.isInteger(cantidad) || cantidad <= 0 || cantidad > 100000) {
      return res.status(400).json({ error: 'Hay items inválidos en el carrito (la cantidad debe ser un número entero válido)' });
    }
    itemsNorm.push({ productoId, cantidad });
  }
  // Consolidar productos repetidos
  const consolidado = new Map();
  for (const it of itemsNorm) {
    consolidado.set(it.productoId, (consolidado.get(it.productoId) || 0) + it.cantidad);
  }
  const itemsFinal = Array.from(consolidado.entries()).map(([productoId, cantidad]) => ({ productoId, cantidad }));

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const cRes = await client.query('SELECT "DNI" FROM public.clientes WHERE "DNI" = $1', [Number(dni)]);
    if (cRes.rowCount === 0) throw { status: 400, message: 'El cliente seleccionado no existe. Regístralo antes de facturar.' };
    const clienteId = Number(dni);

    let total = 0;
    const detalles = [];

    for (const item of itemsFinal) {
      const prodRes = await client.query(
        'SELECT id, "Nombre", "Precio_Individual" FROM public."Inventario" WHERE id = $1 FOR UPDATE',
        [item.productoId]
      );
      if (prodRes.rowCount === 0) throw { status: 400, message: `Producto #${item.productoId} no encontrado` };
      const prod = prodRes.rows[0];

      // Bloquear si hay lotes vencidos con cantidad y NO hay suficiente stock vigente (regla de seguridad).
      // También bloqueamos intento explícito de vender algo cuyo único stock disponible está vencido.
      const lotesRes = await client.query(
        `SELECT id, "Cantidad", "FechaVencimiento",
                ("FechaVencimiento" IS NOT NULL AND "FechaVencimiento" <= CURRENT_DATE) AS vencido
         FROM public."Lote"
         WHERE "Producto" = $1 AND "Cantidad" > 0
         ORDER BY
           CASE WHEN "FechaVencimiento" IS NULL THEN 1 ELSE 0 END,
           "FechaVencimiento" ASC,
           id ASC
         FOR UPDATE`,
        [item.productoId]
      );

      const lotesVigentes = lotesRes.rows.filter(l => !l.vencido);
      const lotesVencidos = lotesRes.rows.filter(l => l.vencido);
      const stockVigente = lotesVigentes.reduce((a, l) => a + Number(l.Cantidad), 0);
      const stockVencido = lotesVencidos.reduce((a, l) => a + Number(l.Cantidad), 0);

      // Si el producto tiene stock vencido y el usuario está intentando venderlo (cualquier caso donde no alcance vigente),
      // avisar claramente. Si no hay stock vigente pero sí vencido -> bloqueo por vencido.
      if (stockVigente < item.cantidad) {
        if (stockVencido > 0 && stockVigente === 0) {
          throw {
            status: 409,
            code: 'PRODUCTO_VENCIDO',
            message: `El producto "${prod.Nombre}" tiene lote(s) vencido(s) y no tiene stock vigente disponible.`,
            producto: { id: prod.id, nombre: prod.Nombre, stock_vigente: stockVigente, stock_vencido: stockVencido }
          };
        }
        throw {
          status: 400,
          message: `Stock insuficiente para "${prod.Nombre}". Disponible vigente: ${stockVigente}, solicitado: ${item.cantidad}.`
        };
      }

      // Si hay lotes vencidos presentes (aunque haya vigente), permitimos vender solo del vigente.
      // El bloqueo duro por "producto vencido" se usa cuando se intenta vender vencido/sin vigente.
      let restante = item.cantidad;
      for (const lote of lotesVigentes) {
        if (restante <= 0) break;
        const tomar = Math.min(restante, Number(lote.Cantidad));
        await client.query('UPDATE public."Lote" SET "Cantidad" = "Cantidad" - $1 WHERE id = $2', [tomar, lote.id]);
        restante -= tomar;
      }
      if (restante > 0) {
        throw { status: 400, message: `No se pudo descontar stock completo para "${prod.Nombre}".` };
      }

      const precio = Number(prod.Precio_Individual);
      const subtotal = precio * item.cantidad;
      total += subtotal;
      detalles.push({
        productoId: prod.id,
        nombre: prod.Nombre,
        cantidad: item.cantidad,
        precio_unitario: precio,
        subtotal,
      });
    }

    const facturaRes = await client.query(
      `INSERT INTO public."Factura" ("Monto", "Metodo de Pago", "UsuarioResponsable", "Cliente", "Referencia")
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, "Fecha", "Monto", "Metodo de Pago", "Cliente", "UsuarioResponsable", "Referencia"`,
      [total, metodo, req.session.usuario.id, clienteId, ref || null]
    );
    const factura = facturaRes.rows[0];

    for (const d of detalles) {
      await client.query(
        `INSERT INTO public."ItemFactura" (id_factura, "Cantidad", "id_Item", "PrecioUnitario", "NombreProducto")
         VALUES ($1, $2, $3, $4, $5)`,
        [factura.id, d.cantidad, d.productoId, d.precio_unitario, d.nombre]
      );
    }

    await client.query('COMMIT');

    registrarAccion(req, 'VENTA_REGISTRADA', {
      facturaId: factura.id,
      clienteDni: clienteId,
      metodo_pago: metodo,
      referencia: ref || null,
      total,
      items: detalles.map((d) => ({ productoId: d.productoId, nombre: d.nombre, cantidad: d.cantidad, precio_unitario: d.precio_unitario, subtotal: d.subtotal })),
    });

    res.status(201).json({
      ok: true,
      factura: {
        ...factura,
        metodo_pago: factura['Metodo de Pago'],
        cliente_dni: factura.Cliente,
        referencia: factura.Referencia,
        responsable_nombre: req.session.usuario.nombre || req.session.usuario.correo,
      },
      items: detalles,
      total,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err && err.status) {
      return res.status(err.status).json({ error: err.message, code: err.code, producto: err.producto });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al registrar la venta' });
  } finally {
    client.release();
  }
});


// Cerrar sesión
app.post('/logout', (req, res) => {
  const ip = obtenerIp(req);
  const correo = req.session?.usuario?.correo || 'No logeado';
  req.session.destroy(() => {
    registrarLog(ip, `Logout (correo=${correo})`);
    res.redirect('/login');
  });
});

app.get('/', (req, res) => {
  res.redirect('/login');
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Servidor corriendo en http://0.0.0.0:${PORT}`);
  registrarLog('SERVIDOR', `Servidor iniciado en http://0.0.0.0:${PORT}`);
});
