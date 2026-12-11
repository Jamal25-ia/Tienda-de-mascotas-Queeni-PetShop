require('dotenv').config();
const bcrypt = require('bcrypt');
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false,
  },
});

async function crearUsuarioSiNoExiste({ nombre, correo, pass, rolAdmin }) {
  const existente = await pool.query(
    'SELECT id FROM public."Usuarios" WHERE "Correo" = $1',
    [correo]
  );

  if (existente.rows.length > 0) {
    console.log(`Ya existe el usuario: ${correo}`);
    return;
  }

  const hashPass = await bcrypt.hash(pass, 10);

  await pool.query(
    `INSERT INTO public."Usuarios" ("Nombre", "Correo", "Pass", "RolAdmin")
     VALUES ($1, $2, $3, $4)`,
    [nombre, correo, hashPass, rolAdmin]
  );

  console.log(`Usuario creado: ${correo} (rol: ${rolAdmin})`);
}

async function main() {
  try {
    await crearUsuarioSiNoExiste({
      nombre: 'Jamal',
      correo: 'admin@petshop.com',
      pass: 'Admin1234*',
      rolAdmin: 1,
    });

    await crearUsuarioSiNoExiste({
      nombre: 'Cajero Mostrador',
      correo: 'cajero@petshop.com',
      pass: 'Cajero1234*',
      rolAdmin: 0,
    });

    console.log('Seed terminado.');
  } catch (err) {
    console.error('Error en seed:', err);
  } finally {
    await pool.end();
  }
}

main();