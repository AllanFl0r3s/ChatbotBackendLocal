# PDF privado de ventas

En Métricas, **Descargar PDF** exporta el resultado consultado. Está disponible en
**Pulperías que más compran** y **Producto más vendido**. Incluye el logo de Istmania,
el nombre y usuario del vendedor, ruta, mes, resumen, tabla y fecha de generación.
Si se editan los filtros sin pulsar Consultar, exporta el resultado que sigue visible.

`GET /metrics/sales.pdf?month=2026-11&view=clients&sort=amount` usa el JWT normal.
`view=products` exporta el top de productos. El servidor consulta SQL y obtiene el
nombre de la cuenta desde CHATBOT; no acepta nombres, importes, usuario ni ruta del
navegador. Una cuenta sin ruta no puede exportar. Se verifica de nuevo la asignación
antes de entregar el archivo y la respuesta usa `Cache-Control: no-store`.

El resumen incluye todas las coincidencias. La tabla respeta los mismos límites de
la pantalla: hasta 50 pulperías o 10 productos. Un mes sin ventas genera un reporte
con totales en cero y un mensaje explícito. Si falla SQL, no se fabrica un PDF vacío.
Es un resumen académico de ventas registradas, no una factura.

## Publicación

No requiere una nueva migración SQL. Utiliza las consultas de métricas existentes;
el reporte de productos requiere la vista 018 ya utilizada por el top.

Publicar primero el backend, incluidas ambas lockfiles y el logo de
`src/metrics/assets/istmania-logo.png`. Nest copia el logo a `dist/metrics/assets`
durante el build, por lo que no depende del equipo del usuario ni de una URL externa.
Luego actualizar `scripts/ci/backend-ref` del frontend al SHA publicado del backend
y publicar el frontend tras aprobar las comprobaciones.

El PNG conserva el contenido del WebP original suministrado para el proyecto. Solo
se cambió el formato para que pueda incorporarse al PDF.

## Verificación

Las unitarias del servicio prueban identidad, asignación y selección del reporte.
`test/metrics-http.integration.cjs` prueba PDF binario, descarga, JWT, permisos y SQL
real en los fixtures CI. `PDF_SAMPLE_DIR` permite guardar ejemplos al ejecutar esa
prueba. Los PDFs de ejemplo usan cuentas de prueba, sin datos de usuarios reales.
