# Queeni PetShop

Sistema de caja y administración de la tienda. Node + Express, PostgreSQL y Bootstrap.

## Puesta en marcha

```
npm install
node seed.js     # crea los usuarios iniciales si no existen (ver seed.js)
node server.js   # por defecto en http://localhost:3000
```

El archivo `.env` debe tener `DATABASE_URL` y `SESSION_SECRET` (y `PORT` si quieres otro puerto).

## Base de datos

PostgreSQL, Base de datos:

- `Usuarios`: empleados (`Nombre`, `Correo`, `Pass` con bcrypt, `RolAdmin`).
- `clientes`: `DNI` como clave primaria, `Nombres`, `Apellidos`, `Teléfono`, `Dirección`, `FechaRegistro`.
- `Inventario`: catálogo de productos (`Nombre`, `Precio_Individual`).
- `Lote`: stock por producto (`Producto` → `Inventario.id`), `Cantidad` y `FechaVencimiento` opcional.
- `Factura`: cada venta (`Fecha`, `Monto`, `Metodo de Pago`, `Referencia`, `Cliente` → `clientes.DNI`, `UsuarioResponsable` → `Usuarios.id`).
- `ItemFactura`: líneas de la factura (`id_factura` → `Factura.id`, `id_Item` → `Inventario.id`, `Cantidad`, `PrecioUnitario`, `NombreProducto`).

## Roles

- **Admin** (`/admin`, `/admin/producto`, `/admin/gestion`): inventario, lotes, clientes, reportes y borrado de registros.
- **Cajero** (`/caja`): ventas y alta/edición de clientes. No puede borrar ni modificar inventario.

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
- No se pueden eliminar productos ni clientes que tengan facturas (los bloquea la llave foránea); se editan o se da de alta el stock correspondiente.

## Reportes y logs

- `/admin/gestion` muestra el total del día y el desglose por método de pago en hora de Venezuela (`America/Caracas`), además de estadísticas por mes, por día y por hora. También incluye el historial de las últimas 100 facturas con cliente, cajero, referencia e ítems.
- `Log.txt` guarda accesos, errores y acciones con usuario e IP, incluido el detalle de lo creado, editado o borrado (productos, lotes, clientes y ventas con sus ítems).
