# Top de productos más vendidos

El botón **Producto más vendido** de Métricas consulta `GET /metrics/products?month=YYYY-MM`.
Muestra hasta diez productos ordenados por cantidad registrada, luego monto y código
para resolver empates. Los resúmenes incluyen todos los productos, aunque solo se muestren diez.
Los importes incluyen impuestos y descuentos. Las cantidades son unidades del historial
académico; no se convierten a cajas ni litros y no representan el número de facturas.

## Datos y permisos

Usa la conexión existente `prodConnection`: en desarrollo puede apuntar a SQLEXPRESS
local; Render utiliza la base configurada en `PROD_DB_*`. La web publicada no accede
directamente al SQL de la computadora. Nunca se usan compras inventadas en el navegador.

El backend comprueba el JWT y la ruta vigente en cada consulta. Cuenta ventas del mes
a clientes actualmente asignados a esa ruta, con cantidad y precio positivos. No incluye
bonificaciones gratuitas. Los productos inactivos con ventas históricas sí se conservan
en el ranking. Si la cuenta no tiene ruta, responde 403; un fallo SQL responde 503.

## Preparación y publicación

1. Ejecutar completo `database/academic/018_metricas_productos.sql` en **DW_ISTMA**
   académica del entorno elegido. Solo crea una vista y concede SELECT a
   `chatbot_web` y `chatbot_demo`; no agrega ni modifica ventas. Repetir es seguro.
2. Publicar primero el backend y comprobar que Render está Live.
3. Actualizar `scripts/ci/backend-ref` del frontend al SHA publicado del backend.
   El backend de referencia debe incluir 018 y el endpoint antes de probar la nueva función en CI.
4. Publicar el frontend después de aprobar sus comprobaciones.
5. Seleccionar un mes con ventas de la ruta y pulsar **Producto más vendido**.

El catálogo académico actual tiene seis productos: el top mostrará solo los que
tengan ventas en ese mes. No se crean diez productos para llenar la tabla.

## Pruebas

Las pruebas unitarias cubren períodos, permisos, resultados y errores. Después de
compilar, `test/metrics-http.integration.cjs` comprueba HTTP/JWT/SQL real y
`test/products-sql.integration.cjs` verifica doce productos, desempates, límite de diez,
totales completos, mes y ruta. Solo admiten bases CI locales marcadas. Las ventas
adicionales de la prueba SQL se crean dentro de una transacción que se revierte.
