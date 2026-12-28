# Queeni PetShop

Sistema de caja y administración de la tienda. Node + Express, PostgreSQL y Bootstrap.

## Ejecucion:

```
npm install
node seed.js     # crea los usuarios iniciales si no existen (credenciales de ejemplo, no reales; ver seed.js)
node server.js   # por defecto en http://localhost:3000
```

El archivo `.env` debe tener `DATABASE_URL` y `SESSION_SECRET` (y `PORT` si quieres otro puerto).

## Base de datos:

PostgreSQL, Base de datos:

- `Usuarios`: empleados (`Nombre`, `Correo`, `Pass` con bcrypt, `RolAdmin`).
- `clientes`: `DNI` como clave primaria, `Nombres`, `Apellidos`, `Teléfono`, `Dirección`, `FechaRegistro`.
- `Inventario`: catálogo de productos (`Nombre`, `Precio_Individual`).
- `Lote`: stock por producto (`Producto` → `Inventario.id`), `Cantidad` y `FechaVencimiento` opcional.
- `Factura`: cada venta (`Fecha`, `Monto`, `Metodo de Pago`, `Referencia`, `Cliente` → `clientes.DNI`, `UsuarioResponsable` → `Usuarios.id`).
- `ItemFactura`: líneas de la factura (`id_factura` → `Factura.id`, `id_Item` → `Inventario.id`, `Cantidad`, `PrecioUnitario`, `NombreProducto`).

<details>
<summary><b>Spoiler: Ver esquema SQL de la base de datos</b></summary>

```sql
-- WARNING: This schema is for context only and is not meant to be run.
-- Table order and constraints may not be valid for execution.

CREATE TABLE public.Usuarios (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  Nombre text NOT NULL,
  Correo text UNIQUE,
  Pass text,
  RolAdmin smallint,
  CONSTRAINT Usuarios_pkey PRIMARY KEY (id)
);
CREATE TABLE public.clientes (
  FechaRegistro timestamp with time zone NOT NULL DEFAULT now(),
  DNI bigint NOT NULL,
  Teléfono bigint,
  Dirección text,
  Nombres text,
  Apellidos text,
  CONSTRAINT clientes_pkey PRIMARY KEY (DNI)
);
CREATE TABLE public.Factura (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  Fecha timestamp with time zone NOT NULL DEFAULT now(),
  Monto double precision,
  Metodo de Pago text,
  Cliente bigint,
  UsuarioResponsable bigint,
  Referencia text,
  CONSTRAINT Factura_pkey PRIMARY KEY (id),
  CONSTRAINT Factura_Cliente_fkey FOREIGN KEY (Cliente) REFERENCES public.clientes(DNI),
  CONSTRAINT Factura_UsuarioResponsable_fkey FOREIGN KEY (UsuarioResponsable) REFERENCES public.Usuarios(id)
);
CREATE TABLE public.ItemFactura (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  id_factura bigint,
  Cantidad bigint,
  id_Item bigint,
  PrecioUnitario double precision,
  NombreProducto text,
  CONSTRAINT ItemFactura_pkey PRIMARY KEY (id),
  CONSTRAINT ItemFactura_id_Item_fkey FOREIGN KEY (id_Item) REFERENCES public.Inventario(id),
  CONSTRAINT ItemFactura_id_factura_fkey FOREIGN KEY (id_factura) REFERENCES public.Factura(id)
);
CREATE TABLE public.Inventario (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  Nombre text NOT NULL,
  Precio_Individual double precision,
  CONSTRAINT Inventario_pkey PRIMARY KEY (id)
);
CREATE TABLE public.Lote (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  FechaVencimiento date,
  Cantidad bigint,
  Producto bigint,
  CONSTRAINT Lote_pkey PRIMARY KEY (id),
  CONSTRAINT Lote_Producto_fkey FOREIGN KEY (Producto) REFERENCES public.Inventario(id)
);
```

</details>

## Roles

- **Admin** (`/admin`, `/admin/producto`, `/admin/gestion`): inventario, lotes, clientes, reportes y borrado de registros.
- **Cajero** (`/caja`): ventas, registrar clientes nuevos y editar sus datos. No puede borrar ni modificar inventario.

## Caja

- Los productos se buscan por nombre o código y se agregan al carrito con clic en los resultados (Enter no agrega).
- El cliente es obligatorio para cobrar: se busca por cédula, se puede registrar si no existe y se edita desde el mismo panel. Al seleccionarlo se oculta el buscador y queda una tarjeta compacta con el botón «Quitar/Cambiar».
- Métodos de pago: Efectivo, Transferencia, Pago móvil, Tarjeta / Punto y Otro. Para todo método que no sea efectivo se pide el n° de referencia; se guarda en la factura y se muestra luego en el historial.
- La compra se revisa en un modal de confirmación y al registrarse se abre la factura.
- No hay módulo de devoluciones: la reposición de stock se hace manualmente desde «Agregar Lote de Stock».

## Stock y facturas

- Al cobrar se **rebaja el stock** de los **lotes vigentes con la fecha de vencimiento más próxima (FEFO, *first expired, first out*)**. Los lotes sin fecha de vencimiento se consumen al final y los vencidos nunca se tocan.
- Si un producto solo tiene stock vencido, la venta se bloquea (aviso en caja y HTTP 409 en la API).
- Un lote que llega a 0 se conserva como registro de recepción/vencimiento, no se borra.
- Cada ítem de factura guarda `PrecioUnitario` y `NombreProducto` del momento de la venta. Si después cambias el precio o el nombre del producto, las facturas ya emitidas no se alteran y sus subtotales siguen cuadrando con `Factura."Monto"`. Es una redundancia a propósito: el catálogo tiene el valor vigente y la factura el valor histórico.
- No se pueden eliminar productos ni clientes que tengan facturas (los bloquea la llave foránea); se editan o se agrega el stock correspondiente.

## Reportes y logs

- `/admin/gestion` muestra el total del día y el desglose por método de pago en hora de Venezuela (`America/Caracas`), además de estadísticas por mes, por día y por hora. También incluye el historial de las últimas 100 facturas con cliente, cajero, referencia e ítems.
- `Log.txt` guarda accesos, errores y acciones con usuario e IP, incluido el detalle de lo creado, editado o borrado (productos, lotes, clientes y ventas con sus ítems).

## Seguridad

- **Cookie de sesión:** la sesión usa `httpOnly: true` y `sameSite: 'lax'` para proteger la cookie. La opción `secure: true` está dejada comentada en `server.js` y se debe activar cuando la app se ejecute con HTTPS.
- **Validación de origen:** en peticiones que cambian datos (`POST`, `PUT`, `DELETE`, `PATCH`), el servidor revisa que el `Origin` coincida con el host de la aplicación; si no coincide, rechaza la solicitud con `403` (protección básica contra CSRF).
- **IP del login:** a los 3 fallos se bloquea la IP 5 min. Se usa la IP de la conexión directa y se ignora `X-Forwarded-For`, que cualquiera puede mandar con el valor que quiera. Con un proxy delante se debe utilizar `TRUST_PROXY=1` en `.env` (o la IP del proxy); nunca `true`.
