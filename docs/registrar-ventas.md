# Registrar venta

El chat ofrece **Registrar venta**. Cada vendedor elige una pulpería de su ruta,
producto activo, unidades enteras y precio unitario final en lempiras. El catálogo
sugiere un precio editable y se muestra el total antes de guardar.

## Qué hace

- Inserta una fila real en `academico.Ventas` y una referencia de auditoría en
  `academico.VentaRegistro`, en una sola transacción.
- Toma usuario y ruta de la sesión; el vendedor académico se resuelve por la ruta.
- Usa la fecha actual de Honduras. No admite fecha, ruta ni vendedor en el cuerpo HTTP.
- Permite de 1 a 100000 unidades y precio positivo con hasta dos decimales.
- Conserva una solicitud única en los reintentos para no duplicar la misma venta.
- El precio es final: este formulario no agrega impuestos ni descuentos. No modifica
  precios del catálogo, existencias ni documentos de cartera; no registra cobros.

Las vistas de historial y métricas ya leen `academico.Ventas`. Al consultar de nuevo,
la venta se incluye en las pulperías, el ranking de productos y los PDF. El enlace
**Ver productos vendidos** abre el mes de la venta y el top de productos. Si se vende
el 1 de diciembre, debe consultarse diciembre, no el mes anterior.

## Preparación

1. Ejecutar completo `database/academic/019_registrar_ventas.sql` en **DW_ISTMA**
   académica. Solo se preparan una vista, tabla de auditoría y procedimiento; la
   migración no registra ventas. Repetirla es seguro.
2. Publicar el backend en Render y esperar Live. Las cuentas SQL `chatbot_web` y
   `chatbot_demo` reciben SELECT sobre el catálogo y EXECUTE sobre el procedimiento,
   sin INSERT general en las tablas.
3. Actualizar `scripts/ci/backend-ref` del frontend al SHA publicado y publicar
   el frontend con sus comprobaciones aprobadas. No se hicieron commits automáticos.
4. Entrar con un vendedor con ruta y registrar una venta ficticia. Las migraciones
   015 y 018 deben estar aplicadas para consultar las métricas existentes.

## Consulta para practicar

Cambiar `123` por el número de registro que confirme la pantalla:

```sql
SELECT Id, Fecha, Cantidad, PrecioUnitario,
       Cantidad * PrecioUnitario AS Total
FROM academico.Ventas
WHERE Id = 123;
```

La ruta y el usuario creador se conservan en `academico.VentaRegistro`.

## Pruebas

Las unitarias validan cantidades, precios, permisos y reintentos. Después del build,
`node --test test/sales-http.integration.cjs`, con `CI_SQL_*`, prueba HTTP/JWT/SQL:
registra agua, registra 220 Energy hasta superar al líder, comprueba el cambio en
el top y genera el PDF. Verifica que dos reintentos simultáneos devuelven una sola
venta y bloquea clientes de otra ruta. Solo admite fixtures CI locales marcados;
elimina exclusivamente las ventas que creó al terminar.
