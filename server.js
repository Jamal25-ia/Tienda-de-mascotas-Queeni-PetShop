require('dotenv').config();

const express = require('express');
const session = require('express-session');
const bcrypt = require('bcrypt');
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const app = express();
const PORT = process.env.PORT || 3000;
const LOG_PATH = path.join(__dirname, 'Log.txt');
const MAX_INTENTOS_LOGIN = 3;
const MINUTOS_BLOQUEO_LOGIN = 5;
const intentosLoginPorIp = new Map();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

function obtenerIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  const ipRaw =
    (typeof forwarded === 'string' && forwarded.split(',')[0].trim()) ||
    req.ip ||
    req.socket?.remoteAddress ||
    'IP_DESCONOCIDA';
  return String(ipRaw).replace('::ffff:', '');
}

function formatearFechaHora(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function registrarLog(ip, mensaje) {
  const linea = `[${formatearFechaHora()}] [IP: ${ip}] ${mensaje}\n`;
  try {
    fs.appendFileSync(LOG_PATH, linea, 'utf8');
  } catch (err) {
    console.error('Error al escribir en Log.txt:', err);
  }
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

app.use(
  session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
  })
);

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
    return res.redirect('/login');
  }
  next();
}

function exigirAdmin(req, res, next) {
  if (!req.session.usuario) {
    return res.redirect('/login');
  }
  if (Number(req.session.usuario.rolAdmin) !== 1) {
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

  if (!productoId || Number.isNaN(cantNum) || cantNum <= 0) {
    return res.status(400).json({ error: 'Completa producto y una cantidad válida' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO public."Lote" ("Producto", "Cantidad", "FechaVencimiento")
       VALUES ($1, $2, $3)
       RETURNING *`,
      [Number(productoId), cantNum, fechaLimpia]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al registrar lote' });
  }
});

// Crear producto (id autoincremental en PostgreSQL)
app.post('/api/productos', exigirAdmin, async (req, res) => {
  const { nombre, precio } = req.body;
  const precioNum = Number(precio);

  if (!nombre?.trim() || Number.isNaN(precioNum) || precioNum <= 0) {
    return res.status(400).json({ error: 'Nombre y precio válido son obligatorios' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO public."Inventario" ("Nombre", "Precio_Individual")
       VALUES ($1, $2)
       RETURNING *`,
      [nombre.trim(), precioNum]
    );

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

  if (Number.isNaN(cantidadNum) || cantidadNum < 0) {
    return res.status(400).json({ error: 'La cantidad debe ser 0 o mayor' });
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
        c."Teléfono",
        c."Dirección",
        c."FechaRegistro",
        COUNT(f.id) AS total_facturas
      FROM public.clientes c
      LEFT JOIN public."Factura" f ON f."Cliente" = c."DNI"
      GROUP BY c."DNI", c."Teléfono", c."Dirección", c."FechaRegistro"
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

app.get('/api/reportes/ventas', exigirAdmin, async (req, res) => {
  try {
    // 1. Resumen de ventas del día (zona horaria del servidor/BD; ajusta AT TIME ZONE si lo requieres)
    const resumenHoyRes = await pool.query(`
      SELECT
        COALESCE(SUM("Monto"), 0) AS total_ventas_hoy,
        COUNT(*) AS cantidad_facturas_hoy
      FROM public."Factura"
      WHERE "Fecha"::date = CURRENT_DATE
    `);

    // Desglose por método de pago del día
    const metodosHoyRes = await pool.query(`
      SELECT
        COALESCE(NULLIF(TRIM("Metodo de Pago"), ''), 'No especificado') AS metodo,
        COUNT(*) AS facturas,
        COALESCE(SUM("Monto"), 0) AS total
      FROM public."Factura"
      WHERE "Fecha"::date = CURRENT_DATE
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
        f."Cliente" AS cliente_dni,
        c."Teléfono" AS cliente_telefono,
        c."Dirección" AS cliente_direccion,
        u."Nombre" AS responsable_nombre
      FROM public."Factura" f
      LEFT JOIN public.clientes c ON c."DNI" = f."Cliente"
      LEFT JOIN public."Usuarios" u ON u.id = f."UsuarioResponsable"
      ORDER BY f."Fecha" DESC, f.id DESC
      LIMIT 100
    `);

    const itemsRes = await pool.query(`
      SELECT
        it.id,
        it.id_factura,
        it."Cantidad",
        it."id_Item",
        inv."Nombre" AS producto_nombre,
        inv."Precio_Individual" AS precio_unitario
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
