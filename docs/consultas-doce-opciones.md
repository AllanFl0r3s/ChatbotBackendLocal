# Las doce consultas del chatbot

14/12/2026. Réplica académica con datos ficticios. El lector de códigos y el reconocimiento de documentos/fotos quedan fuera del alcance acordado. Adjuntar comprobantes se conserva sin OCR.

## Funciones

Las opciones 1–6 conservan stock, detalle de pedido, ventas, proyecciones SQL, notas de crédito y promociones. Las opciones 9 y 10 conservan promociones sugeridas e historial. Las proyecciones provienen de SQL; no se declaran predicciones generadas por IA.

`src/commercial/` completa las opciones 7, 8, 11 y 12:

| Menú | Consultas |
| --- | --- |
| 7 | Saldo por cliente, facturas vencidas por cliente, próximas por cliente, clientes con vencidas, atraso por factura, ranking de saldos, total de ruta y próximas de ruta. Plazos 7/15 días, esta semana y fecha límite ISO. |
| 8 | Agenda, visitas confirmadas, agenda pendiente, última visita, visitas sin venta, clientes sin visita durante un plazo, motivo de no venta y cumplimiento programadas/visitadas/pendientes. |
| 11 | Pendientes de la ruta, por cliente, detalle, pendientes de aprobación, sin pedido, productos candidatos a descuento, cantidad mínima, elegibilidad de líneas, ahorro solicitado, total proyectado/aprobado y compatibilidad con promociones. |
| 12 | Total cobrado por período, pagos por cliente, recibo, facturas y montos aplicados al recibo y cobros por vendedor. |

Son consultas de registros existentes, como pide la lista. No se agregan pantallas para crear/aprobar cotizaciones, registrar cobros o programar/completar visitas. El estado de aprobación y la conversión a pedido se leen de sus registros. Las altas actuales de clientes, ventas y comprobantes permanecen independientes.

Se respetan los números de los submenús solicitados. El resumen de cartera es ahora `7 → 7`. Los contextos antiguos pueden terminar o volver al menú. Las preguntas reconocidas aprovechan los datos incluidos; las ambiguas solicitan selección de cliente. Hay paginación con «más»/«siguientes» y regreso con «atrás»/«volver al menú principal». No se certifica cualquier redacción arbitraria fuera de los patrones reconocidos.

## Fuentes y reglas ficticias

028 agrega siete tablas: AgendaVisitas, ResultadosVisita, ReglasDescuento, Cotizaciones, CotizacionDetalle, Cobros y CobroAplicaciones. Tienen PK, FK sin cascada, restricciones e índices de ruta/fecha. El índice UNIQUE filtrado de AgendaId evita dos cumplimientos para la misma programación. Solo ResultadosVisita confirma una visita: los registros antiguos de Visitas no se convierten automáticamente en visitas completadas. Una visita sin venta requiere motivo; con venta referencia Ventas. Una agenda sin resultado queda pendiente.

029 añade casos nuevos F12/CT12/RC12 en las diez rutas con fecha **14/12/2026**. No reemplaza cartera anterior, ventas, existencias ni usuarios. En otra fecha se consulta ese día explícitamente; no se mueven los ejemplos para aparentar actividad actual.

Cada ruta recibe facturas por 500 con 100 pagados y 300 con 50 pagados; un cobro de 150 aplicado en 100 y 50 a ellas; y dos cotizaciones de 24 unidades a 25. CT12-S01-01 solicita 5% y está pendiente: base 600, ahorro 30, proyectado 570 y aprobado ausente. CT12-S01-02 tiene aprobado 3%: total aprobado 582. El monto solicitado no se trata como autorizado.

Las reglas de **demostración**, sin validez comercial, son 5% desde 24 unidades y 10% desde 60 con historial mínimo de 24, no acumulables con promociones, vigentes del 01/12/2026 al 31/03/2027. Se leen de ReglasDescuento y consideran historial, cantidad y vigencia. El resultado informa requisitos; no garantiza una aprobación. No transforma bonificaciones en rebajas ni descuenta inventario por cotizar. Estos precios no agregan impuestos adicionales.

Un comprobante o una venta no crea un cobro. Cobros y CobroAplicaciones son fuentes separadas. En los ejemplos, aplicaciones y recibo suman 150 y los pagos ya figuran en la cartera. La prueba con SQL verifica esa correspondencia.

## Permisos, fechas y errores

Cada turno vuelve a comprobar cuenta/rol/ruta con RouteAccessService. Vendedor y supervisor solo leen su ruta actual; administrador ALL o `ruta S02`. Se vuelve a comprobar la pertenencia del cliente y se filtra cada cabecera por ruta. Una reasignación o revocación se respeta en el siguiente turno. Ningún manejador crea o aprueba documentos por chat.

Los valores se parametrizan y las plantillas/órdenes son una lista cerrada: la IA no genera SQL ejecutable. Se añade SELECT sin nuevos permisos de escritura. Los días comerciales son de Honduras; ResultadosVisita conserva UTC. Los importes se calculan con decimales y redondeo por línea en SQL. Se distingue cero, ausencia de registros e indisponibilidad.

La fecha de consulta no es sincronización. Cotizaciones y cobros muestran la actualización registrada. Si una fuente heredada no tiene ese metadato no se inventa: pueden faltar documentos pendientes de sincronización.

## Publicación y pruebas

1. Ejecutar completas 028 y luego 029 en **DW_ISTMA académica**, nunca CHATBOT ni la base de trabajo. Son repetibles y verifican destino, marca y transacción.
2. Backend: commit `feat: completar consultas de cartera visitas cotizaciones y cobros`, push, PR, checks, merge y Render Live.
3. Frontend: fijar scripts/ci/backend-ref al SHA real que incluya estos archivos y regenerar export/inventario desde SQL CI. El pin anterior no contiene las migraciones nuevas. Hacerlo después del commit del backend; un export de código sin commit no acredita un release.
4. Frontend: commit `feat: agregar acceso a las doce consultas comerciales`, push, PR, checks, merge y Vercel Ready.
5. Probar en producción los menús y permisos con cuentas propias. Las pruebas siguientes son locales y no sustituyen esa comprobación.

Unitarias en `src/commercial/commercial.spec.ts`; SQL real con un lector sin escritura en `test/commercial-sql.integration.cjs`; HTTP/JWT, tres roles y revocación en `test/commercial-http.integration.cjs`. Solo admiten bases *_WEEK7_CI marcadas, sin OpenAI ni proveedores de avisos. CI aplica 028/029 y ejecuta esas integraciones. El frontend incluye `test/e2e/12-commercial.spec.ts` para atajos, contextos y adaptación a PC/móvil.

Validación local del 14/12/2026: build Nest y build cloud Angular correctos; 391 pruebas Jest del backend; 63 unitarias Angular en Node y 65 en navegador; las 32 consultas ejecutadas con SQL real y un lector sin escritura; integración HTTP/JWT de tres roles y revocación aprobada; 13 recorridos Playwright aprobados; pruebas del build público y PWA sin conexión aprobadas. Bootstrap repetido sin duplicar los ejemplos. Las dos migraciones coinciden con sus copias del frontend. Azure y la nueva publicación permanecen pendientes.
