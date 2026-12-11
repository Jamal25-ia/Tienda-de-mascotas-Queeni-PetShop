require('dotenv').config();

const express = require('express');
const session = require('express-session');
const bcrypt = require('bcrypt');
const path = require('path');
const { Pool } = require('pg');

const app = express();
const PORT = process.env.PORT || 3000;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

app.use(express.urlencoded({ extended: true }));
app.use(express.json());

app.use(
  session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
  })
);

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
  res.sendFile(path.join(__dirname, 'views', 'login.html'));
});

// Procesar login
app.post('/login', async (req, res) => {
  const { correo, pass } = req.body;

  try {
    const result = await pool.query(
      'SELECT id, "Nombre", "Correo", "Pass", "RolAdmin" FROM public."Usuarios" WHERE "Correo" = $1',
      [correo]
    );

    const user = result.rows[0];
    const claveValida = user ? await bcrypt.compare(pass, user.Pass) : false;

    if (!user || !claveValida) {
      return res.redirect('/login?error=1');
    }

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
    return res.status(500).send('Error en el servidor');
  }
});

// Ventanas según rol
app.get('/admin', exigirAdmin, (req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'admin.html'));
});

app.get('/caja', exigirLogin, (req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'cajero.html'));
});

// Cerrar sesión
app.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.redirect('/login');
  });
});

app.get('/', (req, res) => {
  res.redirect('/login');
});

app.listen(PORT, () => {
  console.log(`Servidor corriendo en http://localhost:${PORT}`);
});
