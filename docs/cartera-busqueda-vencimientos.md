# Cartera: búsqueda y vencimientos

Actualizado el 30/11/2026. Alcance: demostración con datos ficticios.

## Comportamiento

- `menu` → `7` → `3`: buscar por código o nombre de pulpería. La búsqueda de nombres no distingue mayúsculas ni tildes.
- Una coincidencia muestra sus documentos pendientes; varias muestran códigos para elegir. `más` / `siguientes` pagina las coincidencias sin consultar saldos de un cliente elegido automáticamente.
- `menu` → `7` → `4`: elegir `7` o `15 días`. Incluye hoy y el último día del plazo; excluye documentos vencidos. El plazo se conserva al paginar.
- Cada documento muestra días calendario de atraso. Hoy y las fechas futuras muestran cero. El día se calcula en Honduras.
- `atrás` vuelve al submenú y limpia la selección; `5` vuelve al principal. El resumen de la opción 1 conserva su indicador a siete días.

Los clientes y documentos se filtran por ruta activa y asignación vigente. Cada mensaje vuelve a comprobar los permisos. Las búsquedas usan parámetros SQL y tratan los comodines como texto literal. No se requieren tablas ni migraciones nuevas.

## Organización del código

El servicio separa la ayuda, la búsqueda/selección, el plazo y el formato de clientes en funciones con comentarios breves. El repositorio conserva las consultas y los cálculos de fechas y dinero en SQL. Se reutiliza la búsqueda para códigos y nombres; no se duplican consultas por cada plazo ni se descarga todo el catálogo para filtrar en memoria. El formato prioriza lectura y mantenimiento sobre comprimir líneas.

## Validación local

- 206 pruebas Jest aprobadas, incluyendo diez casos nuevos de búsqueda, selección, paginación, plazos y revocación.
- Compilación Nest aprobada.
- Prueba de integración con SQL real en DW_ISTMA_WEEK7_CI: búsqueda sin tildes, aislamiento entre rutas, comodines literales, texto de inyección, saldo de L 800, siete días de atraso y límites 0/7/8/15/16 días.
- Las escrituras de esta integración se ejecutan en una transacción que siempre se revierte. Se comprueba la marca de propiedad del fixture antes de modificarlo.

```powershell
npm test -- --runInBand
npm run build
# Configurar CI_SQL_USER, CI_SQL_PASSWORD y CI_SQL_PORT del fixture local aislado.
# Solo admite 127.0.0.1, puertos 14330/14339 y DW_ISTMA_WEEK7_CI.
node --test test/wallet-sql.integration.cjs
```

Sin CI_SQL_PASSWORD, la prueba SQL se informa como omitida; eso no cuenta como validación de SQL.

## Publicación

Pendiente de commit y push del propietario en ChatbotBackendLocal y despliegue en Render. Los cambios se ven en el chat sin modificar el frontend. Después de publicar el backend, se debe actualizar scripts/ci/backend-ref del frontend al SHA real revisado para que su pipeline pruebe esta versión. No se modifica el release histórico semana-7.

Continúan fuera de este alcance las preguntas libres, los rankings de deuda y los plazos con fecha específica.
