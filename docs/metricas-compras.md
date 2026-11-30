# Métricas de compras de la ruta

Preparado el 30/11/2026. Datos ficticios académicos, sin validez comercial.

## Consulta

`GET /metrics/purchases?month=2026-11&sort=amount` requiere JWT. `sort=quantity` ordena por cantidad; ambos devuelven las dos medidas. Sin mes se consulta el actual en Honduras. Los meses futuros se rechazan y el actual termina en el día de consulta.

La ruta se resuelve desde la cuenta en cada petición. Pasar `route=S02` no concede acceso. Una cuenta sin ruta recibe 403, incluso si tiene rol administrador. El ranking corresponde a las compras del período de los clientes actualmente asignados a la ruta, no a una atribución histórica de comisiones a vendedores.

Monto = cantidad × precio unitario + impuesto − descuento normal − descuento especial. Cada registro se expresa con dos decimales y las sumas se calculan en SQL. Cantidad es la cantidad registrada en Ventas; no se convierte a cajas, litros o botellas. El conteo de registros no se presenta como cantidad de facturas, porque el esquema no tiene una cabecera de factura para esas ventas.

Se muestran hasta 50 pulperías, con orden estable por código en empates. Los totales abarcan todas las coincidencias. Sin compras devuelve una lista vacía; los errores de conexión son 503 y no un monto cero.

## Datos disponibles y publicación

El fixture actual concentra ventas en la pulpería CLI-038 de S08. Las demás rutas pueden no tener compras registradas. Esta implementación no inventa ventas para rellenar el ranking.

1. En Azure SQL, seleccionar **DW_ISTMA** académica y ejecutar completo `database/academic/015_metricas_compras.sql`.
2. La migración crea `dbo.VWchatbot_METRICAS_COMPRAS`, registra la versión 15 y concede SELECT a los usuarios de aplicación académicos que existan. No cambia ni inserta registros de ventas. Es repetible sin reemplazar una vista ajena.
3. Commit/push del backend y esperar a Render Live.
4. Publicar el frontend mediante PR hacia main. Su cabecera abre `/metrics`; Visitas sigue en `/visits` y en la opción 8 del chat.
5. Actualizar después el SHA real de backend de referencia de CI. No modificar releases históricos.

## Validación local

217 casos Jest del backend aprobados (11 nuevos para período, filtros, permisos, resultados vacíos y fallos). La integración `test/metrics-http.integration.cjs` usa JWT y las bases CHATBOT_WEEK7_CI / DW_ISTMA_WEEK7_CI: verifica 401 anónimo, 403 de ruta ajena/revocada, meses inválidos/futuros, orden por ambas medidas y totales contra las ventas base.

```powershell
npm test -- --runInBand
npm run build
# Variables CI_SQL_USER / CI_SQL_PASSWORD / CI_SQL_PORT del fixture aislado.
node --test test/metrics-http.integration.cjs
```

La integración aplica la vista solo al fixture marcado. Solo admite loopback y puertos 14330/14339; restaura S01 a la cuenta ci.vendedor y cierra sus sesiones. Sin contraseña CI informa prueba omitida, lo cual no certifica SQL.

La prueba automatizada no aplica la migración en Azure ni acredita el despliegue público. Ambos están pendientes del propietario.
