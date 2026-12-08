# Ubicación opcional al crear clientes

08/12/2026. `POST /clients` admite `location: {latitude, longitude, accuracy?}`.
La identidad y la ruta continúan saliendo del JWT y de la asignación vigente.
Solo los roles que ya pueden crear clientes acceden a la operación.

Aplicar `database/academic/023_ubicacion_clientes.sql` completo en la réplica
académica DW_ISTMA. La migración agrega columnas anulables a ClienteAlta, una
restricción CHECK y actualiza CrearCliente. Los clientes anteriores quedan sin
coordenadas. No cambia asignaciones ni inventa puntos. Es repetible y conserva
los permisos de ejecución y el registro transaccional de auditoría existente.

Se validan números finitos, latitud [-90,90], longitud [-180,180] y precisión
opcional entre 0 y 10 000 000 metros. Se normalizan coordenadas a seis decimales
y precisión a dos. SQL valida ambos campos juntos, rangos y fecha de guardado.
Repetir solicitud con otro punto produce 409; los clientes sin punto siguen
admitidos. No se ofrece edición posterior ni seguimiento de vendedores.

El ranking de compras incorpora colonia y ubicación, después de filtrar clientes
por las rutas autorizadas. Mantiene agregados, períodos y orden; una ubicación
ausente se devuelve como null. La respuesta lleva Cache-Control: no-store.
El top de productos no representa ubicaciones individuales.

Para comprobar el guardado: `database/academic/consultar_cliente_ubicacion.sql`.
Los ensayos locales usan únicamente las bases CI marcadas y coordenadas simuladas.
No se solicitan ubicaciones reales durante las pruebas automatizadas.

Publicación: aplicar 023, publicar backend y después frontend. El repositorio
del frontend fija un SHA del backend para CI; actualizarlo al commit que contenga
este cambio, antes de publicar su PR, y regenerar el export desde la base CI.
