# Crear clientes desde el chat

El botón **Crear cliente** abre un formulario con nombre y zona o colonia. La ruta y
el municipio provienen de la cuenta autenticada. El código se genera globalmente
en SQL (`CLI-051`, `CLI-052`, etc., según los códigos ya existentes).

## Preparación y publicación

1. En Azure, seleccionar **DW_ISTMA**, abrir `database/academic/017_crear_clientes.sql`
   y ejecutarlo completo con la cuenta administradora de la base. Repetirlo no
   agrega clientes ni borra datos. No depende de la muestra de compras 016.
2. Publicar este backend en Render. Las cuentas SQL `chatbot_web` y `chatbot_demo`
   reciben permiso para ejecutar el procedimiento, sin permiso de INSERT general.
   Si Render usa otro usuario SQL, concederle EXECUTE sobre
   `academico.CrearCliente` con la cuenta administradora.
3. Publicar el frontend con el formulario y el enlace `/clients/new`.
   Actualizar `scripts/ci/backend-ref` del frontend al SHA publicado del backend
   antes de incorporar la nueva integración a su workflow de SQL.
4. Entrar con una cuenta con ruta, crear una pulpería ficticia y anotar el código
   que muestre la confirmación. Una cuenta sin ruta no puede crear clientes.

## Consulta básica para practicar

Seleccionar **DW_ISTMA** y cambiar el código por el que mostró la pantalla:

```sql
SELECT Codigo, Nombre, Activo
FROM academico.Clientes
WHERE Codigo = 'CLI-051';
```

Para ver también zona, municipio y ruta, ejecutar
`database/academic/consultar_cliente.sql`, cambiando ese mismo código.

## Qué se guarda

- `academico.Clientes`: ID interno automático, código, nombre y estado activo.
- `academico.ClienteAlta`: zona, fecha UTC, usuario creador y solicitud única.
- `academico.ClienteRuta`: pertenencia a la ruta desde la fecha local de Honduras.
- `academico.VendedorClientes`: vínculo con el vendedor académico de esa ruta.

La creación es una sola transacción: si algo falla, no queda un cliente a medias.
Los códigos no se repiten entre rutas, incluso con altas simultáneas. Los reintentos
de la misma solicitud devuelven el cliente ya guardado. Otro registro con el mismo
nombre y zona dentro de la ruta se rechaza entre las altas realizadas por esta función.
Los datos existentes anteriores a 017 no tienen zona registrada automáticamente.

Crear un cliente no crea ventas, visitas, documentos de cartera ni deuda. Las métricas
mostrarán sus compras cuando existan registros de venta. Todo corresponde al entorno
académico de datos ficticios.

## Verificación

`npm test -- --runInBand` incluye validación y permisos del servicio.
Después de compilar, `node --test test/clients-http.integration.cjs`, con las
variables `CI_SQL_*` del fixture, comprueba HTTP, JWT, SQL real, concurrencia,
reintentos y revocación de rutas. Solo admite bases CI locales marcadas y elimina
las altas de la prueba al terminar. Nunca ejecuta altas en Azure.
