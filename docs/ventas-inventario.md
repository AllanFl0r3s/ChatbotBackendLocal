# Ventas y existencias de la bodega central

10/12/2026. Por decisión del propietario las ventas web descuentan de
DEMO-CENTRAL, compartida entre las rutas. No se descuentan de DEMO-RUTA ni se
crean existencias independientes por vendedor. El chatbot conserva su desglose
por centros y su total de ambas bodegas.

## Preparación

Ejecutar completo `database/academic/024_ventas_inventario.sql` en la réplica
DW_ISTMA marcada. Requiere el esquema académico y 019. Registra la configuración
de bodega y VentaInventario, crea dos vistas de lectura y actualiza RegistrarVenta.
No cambia cantidades iniciales ni aplica descuentos a ventas anteriores. Repetir
la migración no repone productos ni descuenta otra vez. Las cuentas de aplicación
reciben SELECT en vistas y EXECUTE en el procedimiento, sin UPDATE libre de stock.

La configuración está en SQL; no se acepta una bodega enviada por el formulario.
El mínimo procede de Existencias.Minimo de cada producto en la central. Estar en
el mínimo o por debajo produce advertencia, sin bloquear una venta que cabe.
Sin existencias, sin fila de inventario o por encima del saldo se rechaza.

## Guardado atómico

La transacción de RegistrarVenta toma bloqueos UPDLOCK/HOLDLOCK de la existencia,
comprueba y descuenta las unidades, crea venta y auditoría y guarda el movimiento
con saldo anterior, posterior y mínimo. Si algo falla, se revierte todo. El saldo
no puede quedar negativo. La solicitud única continúa comprobándose antes de
descontar: un reintento devuelve el registro original, incluso con saldo cero.
El saldo devuelto con la venta es una fotografía de ese momento.

`GET /sales/options` devuelve bodega, available y minimum de cada producto con
Cache-Control: no-store. `POST /sales` devuelve 409 con INSUFFICIENT_STOCK si
faltan unidades, o INVENTORY_UNAVAILABLE si no hay inventario configurado.
Los permisos por ruta y la identidad JWT se conservan. No hay nuevas funciones
de entrada, traslado, anulación o ajuste manual de inventario en la interfaz.

## Verificación y publicación

`test/inventory-http.integration.cjs` prueba SQL/HTTP, dos solicitudes simultáneas,
saldo exacto/cero, reintento, fallo de auditoría, lectura del chatbot y permisos.
Las limpiezas restauran únicamente el descuento de sus ventas en las bases CI.
La capacidad de 100000 unidades es una semilla identificada exclusiva de CI
para los recorridos anteriores de métricas; no se lleva a Azure.

Consulta manual: `database/academic/consultar_inventario_ventas.sql`.
Aplicar SQL, publicar backend y actualizar el SHA fijado por el frontend antes
de publicar sus pruebas/interfaz. El export se regenera después del commit del
backend para que identifique código existente y un esquema verificable.
