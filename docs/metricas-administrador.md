# Reportes de administracion

El administrador puede consultar metricas sin tener una ruta personal: omitir
route o enviar ALL devuelve el conjunto de rutas S01-S10. Tambien puede escoger
una sola. Solo se amplian reportes de compras, productos vendidos y sus PDF.
Crear clientes, registrar ventas y acceder a comprobantes conservan sus reglas.

RouteAccessService.resolveReport consulta cuenta activa y rol vigentes. Vendedor
y supervisor siguen pasando por resolve y reciben 403 ante ALL u otra ruta.
SQL recibe el alcance como parametro; EXISTS evita multiplicar ventas si un
cliente tiene mas de una asignacion vigente. No se interpola la ruta en SQL.

PDF acepta el filtro route, consulta nuevamente SQL y revalida el alcance antes
de devolver el archivo. El encabezado identifica ADMINISTRADOR y Todas las rutas
cuando corresponde. No confia en identidad o filas enviadas desde Angular.

Pruebas: permisos unitarios, revocacion de rol/estado, cantidades reales del total
y por ruta, PDF de ambos reportes y 403 de vendedor/supervisor. Todos los datos
de prueba estan en las bases CI aisladas. No requiere SQL nuevo.

Resultado local: 305 pruebas Jest y build aprobados; cuatro integraciones reales
del pipeline aprobadas. Los nueve casos de interfaz del frontend tambien pasaron
contra este backend. Se inspeccionaron los dos PDF del administrador.

Publicar rama feat/metricas-administrador por PR y esperar Live. Luego copiar
el SHA completo del commit publicado a scripts/ci/backend-ref del frontend y
regenerar su export para actualizar la copia verificable del control de acceso.

Commit: feat: permitir al administrador consultar metricas de todas las rutas
