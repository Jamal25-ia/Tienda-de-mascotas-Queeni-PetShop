require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // Soporta tanto local como Supabase (como seed.js)
  ssl: process.env.DATABASE_URL && process.env.DATABASE_URL.includes('supabase')
    ? { rejectUnauthorized: false }
    : undefined,
});

// Artículos de mascotas (solo productos físicos, NO servicios)
// perecedero: true  -> el lote se crea con FechaVencimiento (puede vencer)
// perecedero: false -> el lote se crea SIN FechaVencimiento (nunca vence)
const ARTICULOS = [
  // Alimento perros
  { nombre: 'Alimento para perro adulto 2kg',              precio: 12.50, perecedero: true },
  { nombre: 'Alimento para perro adulto 10kg',             precio: 48.00, perecedero: true },
  { nombre: 'Alimento para cachorro 2kg',                  precio: 14.00, perecedero: true },
  { nombre: 'Alimento para cachorro 8kg',                  precio: 42.00, perecedero: true },
  { nombre: 'Alimento premium perro raza pequeña 3kg',     precio: 28.00, perecedero: true },
  { nombre: 'Alimento húmedo para perro (lata)',           precio:  2.50, perecedero: true },
  { nombre: 'Snacks dentales para perro',                  precio:  6.50, perecedero: true },
  { nombre: 'Galletas para perro 500g',                    precio:  5.00, perecedero: true },
  { nombre: 'Hueso de carnaza para perro',                 precio:  3.50, perecedero: true },

  // Alimento gatos
  { nombre: 'Alimento para gato adulto 1kg',               precio:  9.50, perecedero: true },
  { nombre: 'Alimento para gato adulto 7kg',               precio: 45.00, perecedero: true },
  { nombre: 'Alimento para gatito 1kg',                    precio: 10.50, perecedero: true },
  { nombre: 'Alimento húmedo para gato (sobre)',           precio:  1.75, perecedero: true },
  { nombre: 'Alimento húmedo para gato (lata)',            precio:  2.25, perecedero: true },
  { nombre: 'Snacks para gato 100g',                       precio:  4.00, perecedero: true },
  { nombre: 'Galletas crujientes para gato 200g',          precio:  3.75, perecedero: true },

  // Higiene y arena
  { nombre: 'Arena sanitaria para gato 5kg',               precio:  8.00, perecedero: false },
  { nombre: 'Arena sanitaria para gato 10kg',              precio: 14.50, perecedero: false },
  { nombre: 'Arena aglomerante para gato 10kg',            precio: 18.00, perecedero: false },
  { nombre: 'Piedras absorbentes para gato 4kg',           precio:  7.50, perecedero: false },
  { nombre: 'Pala recogedora de arena',                    precio:  3.00, perecedero: false },
  { nombre: 'Bandeja sanitaria para gato',                 precio: 15.00, perecedero: false },
  { nombre: 'Bandeja sanitaria cerrada para gato',         precio: 32.00, perecedero: false },
  { nombre: 'Tapete atrapaarena para gato',                precio:  9.00, perecedero: false },
  { nombre: 'Toallitas húmedas para mascotas (pack)',      precio:  4.50, perecedero: true },
  { nombre: 'Paños absorbentes para cachorro (20 und)',    precio: 11.00, perecedero: false },

  // Juguetes
  { nombre: 'Pelota de goma para perro',                   precio:  4.00, perecedero: false },
  { nombre: 'Pelota de tenis para perro (2 und)',          precio:  5.50, perecedero: false },
  { nombre: 'Juguete cuerda para perro',                   precio:  6.00, perecedero: false },
  { nombre: 'Juguete mordedor para perro',                 precio:  7.50, perecedero: false },
  { nombre: 'Hueso de goma para perro',                    precio:  5.00, perecedero: false },
  { nombre: 'Frisbee para perro',                          precio:  6.50, perecedero: false },
  { nombre: 'Ratón de juguete para gato',                  precio:  2.50, perecedero: false },
  { nombre: 'Varita con plumas para gato',                 precio:  4.50, perecedero: false },
  { nombre: 'Pelota con cascabel para gato',               precio:  2.00, perecedero: false },
  { nombre: 'Juguete interactivo para gato',               precio: 12.00, perecedero: false },
  { nombre: 'Túnel de juego para gato',                    precio: 18.00, perecedero: false },
  { nombre: 'Rascador de cartón para gato',                precio: 10.00, perecedero: false },
  { nombre: 'Rascador con poste para gato',                precio: 35.00, perecedero: false },

  // Paseo y accesorios
  { nombre: 'Collar ajustable para perro S',               precio:  6.00, perecedero: false },
  { nombre: 'Collar ajustable para perro M',               precio:  7.00, perecedero: false },
  { nombre: 'Collar ajustable para perro L',               precio:  8.00, perecedero: false },
  { nombre: 'Collar para gato con cascabel',               precio:  4.00, perecedero: false },
  { nombre: 'Correa para perro 1.5m',                      precio:  9.00, perecedero: false },
  { nombre: 'Correa retráctil para perro 5m',              precio: 18.00, perecedero: false },
  { nombre: 'Arnés para perro S',                          precio: 10.00, perecedero: false },
  { nombre: 'Arnés para perro M',                          precio: 12.00, perecedero: false },
  { nombre: 'Arnés para perro L',                          precio: 14.00, perecedero: false },
  { nombre: 'Arnés para gato',                             precio:  9.50, perecedero: false },
  { nombre: 'Bozal para perro M',                          precio:  7.50, perecedero: false },
  { nombre: 'Placa de identificación para mascota',        precio:  3.50, perecedero: false },

  // Comederos y bebederos
  { nombre: 'Plato de acero inoxidable para mascota',      precio:  5.00, perecedero: false },
  { nombre: 'Plato doble para mascota',                    precio:  9.00, perecedero: false },
  { nombre: 'Comedero antideslizante para perro',          precio:  7.00, perecedero: false },
  { nombre: 'Bebedero automático 2L',                      precio: 16.00, perecedero: false },
  { nombre: 'Comedero automático 2L',                      precio: 18.00, perecedero: false },
  { nombre: 'Fuente de agua para gato 2L',                 precio: 28.00, perecedero: false },

  // Descanso y transporte
  { nombre: 'Cama para perro pequeña',                     precio: 22.00, perecedero: false },
  { nombre: 'Cama para perro mediana',                     precio: 35.00, perecedero: false },
  { nombre: 'Cama para perro grande',                      precio: 48.00, perecedero: false },
  { nombre: 'Cama para gato tipo dona',                    precio: 20.00, perecedero: false },
  { nombre: 'Manta suave para mascota',                    precio: 10.00, perecedero: false },
  { nombre: 'Casa plástica para perro',                    precio: 65.00, perecedero: false },
  { nombre: 'Transportadora para gato',                    precio: 30.00, perecedero: false },
  { nombre: 'Transportadora para perro pequeño',           precio: 38.00, perecedero: false },
  { nombre: 'Bolso transportador para mascota',            precio: 25.00, perecedero: false },

  // Cuidado e higiene (productos, no servicios)
  { nombre: 'Shampoo para perro 500ml',                    precio:  8.50, perecedero: true },
  { nombre: 'Shampoo para gato 500ml',                     precio:  9.00, perecedero: true },
  { nombre: 'Shampoo antipulgas para perro 500ml',         precio: 11.00, perecedero: true },
  { nombre: 'Colonia para mascota 120ml',                  precio:  6.00, perecedero: true },
  { nombre: 'Cepillo para perro',                          precio:  7.00, perecedero: false },
  { nombre: 'Cepillo para gato',                           precio:  6.50, perecedero: false },
  { nombre: 'Peine quitapulgas para mascota',              precio:  4.50, perecedero: false },
  { nombre: 'Cortaúñas para mascota',                      precio:  6.00, perecedero: false },
  { nombre: 'Kit cepillo dental para mascota',             precio:  7.50, perecedero: false },

  // Otros
  { nombre: 'Pechera reflectiva para perro',               precio: 13.00, perecedero: false },
  { nombre: 'Impermeable para perro M',                    precio: 16.00, perecedero: false },
  { nombre: 'Ropa para perro talla S',                     precio: 12.00, perecedero: false },
  { nombre: 'Ropa para perro talla M',                     precio: 14.00, perecedero: false },
  { nombre: 'Bolsas para desechos (rollo x4)',             precio:  3.00, perecedero: false },
  { nombre: 'Dispensador de bolsas para desechos',         precio:  4.00, perecedero: false },
  { nombre: 'Jaula para hámster',                          precio: 28.00, perecedero: false },
  { nombre: 'Rueda para hámster',                          precio:  9.00, perecedero: false },
  { nombre: 'Comida para hámster 500g',                    precio:  6.50, perecedero: true },
  { nombre: 'Acuario pequeño 10L',                         precio: 25.00, perecedero: false },
  { nombre: 'Alimento para peces 100g',                    precio:  4.50, perecedero: true },
  { nombre: 'Red para acuario',                            precio:  2.50, perecedero: false },
];

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function choice(arr) {
  return arr[randInt(0, arr.length - 1)];
}

function randomDateBetween(startDaysFromNow, endDaysFromNow) {
  const now = new Date();
  const start = new Date(now);
  start.setDate(start.getDate() + startDaysFromNow);
  const end = new Date(now);
  end.setDate(end.getDate() + endDaysFromNow);
  const t = start.getTime() + Math.random() * (end.getTime() - start.getTime());
  const d = new Date(t);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

async function obtenerOCrearProducto(client, { nombre, precio }) {
  const existente = await client.query(
    'SELECT id FROM public."Inventario" WHERE LOWER("Nombre") = LOWER($1) LIMIT 1',
    [nombre]
  );
  if (existente.rows.length > 0) {
    return { id: existente.rows[0].id, creado: false };
  }
  const ins = await client.query(
    `INSERT INTO public."Inventario" ("Nombre", "Precio_Individual")
     VALUES ($1, $2)
     RETURNING id`,
    [nombre, precio]
  );
  return { id: ins.rows[0].id, creado: true };
}

async function insertarLote(client, productoId, cantidad, fechaVencimiento) {
  await client.query(
    `INSERT INTO public."Lote" ("Producto", "Cantidad", "FechaVencimiento")
     VALUES ($1, $2, $3)`,
    [productoId, cantidad, fechaVencimiento]
  );
}

function generarLotesParaArticulo(articulo) {
  const numLotes = randInt(1, 3);
  const lotes = [];

  for (let i = 0; i < numLotes; i++) {
    const cantidad = choice([5, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60]);

    let fechaVencimiento = null;
    if (articulo.perecedero) {
      // Mezcla: algunos vencidos, algunos por vencer pronto, la mayoría vigentes
      const r = Math.random();
      if (r < 0.10) {
        // vencido recientemente (para probar lógica FEFO/vencidos)
        fechaVencimiento = randomDateBetween(-60, -1);
      } else if (r < 0.30) {
        // por vencer pronto
        fechaVencimiento = randomDateBetween(5, 45);
      } else {
        // vigente a largo plazo
        fechaVencimiento = randomDateBetween(60, 540);
      }
    } else {
      // No perecedero: NUNCA vence
      fechaVencimiento = null;
    }

    lotes.push({ cantidad, fechaVencimiento });
  }

  return lotes;
}

async function main() {
  const client = await pool.connect();
  try {
    console.log('Iniciando seed de artículos y lotes...');
    await client.query('BEGIN');

    let productosCreados = 0;
    let productosExistentes = 0;
    let lotesCreados = 0;

    for (const articulo of ARTICULOS) {
      const { id, creado } = await obtenerOCrearProducto(client, articulo);
      if (creado) {
        productosCreados++;
        console.log(`+ Producto creado: ${articulo.nombre} (id=${id}) [perecedero=${articulo.perecedero}]`);
      } else {
        productosExistentes++;
        console.log(`= Producto ya existe: ${articulo.nombre} (id=${id})`);
      }

      // Agregar lotes aleatorios solo cuando el producto fue creado en esta corrida,
      // para evitar duplicar lotes si se ejecuta varias veces.
      if (creado) {
        const lotes = generarLotesParaArticulo(articulo);
        for (const lote of lotes) {
          await insertarLote(client, id, lote.cantidad, lote.fechaVencimiento);
          lotesCreados++;
          console.log(`  -> lote: cant=${lote.cantidad}, vence=${lote.fechaVencimiento || 'N/A'}`);
        }
      }
    }

    await client.query('COMMIT');
    console.log('-----------------------------------');
    console.log('Seed terminado.');
    console.log(`Productos creados:    ${productosCreados}`);
    console.log(`Productos existentes: ${productosExistentes}`);
    console.log(`Lotes creados:        ${lotesCreados}`);
    console.log(`Total en catálogo:    ${ARTICULOS.length}`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error en seed de artículos:', err);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

main();
