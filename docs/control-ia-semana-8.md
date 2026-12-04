# Moderacion externa · cierre de semana 8

La clasificacion por OpenAI ya dependia de OPENAI_ENABLED, pero el fallback de
moderacion aun creaba un cliente externo. Ahora ModerationService consulta la
misma opcion: solo el valor exacto true habilita la llamada. En modo por reglas
no se crea ese cliente ni se envia el mensaje al proveedor.

La desactivacion no suprime permisos ni validacion: el router local conserva
sus respuestas de dominio y la autorizacion sigue en JWT, servicios y SQL.
Con la integracion activa, el servicio conserva el rechazo de contenido marcado.

Tres pruebas comprueban modo ausente/desactivado, ausencia de cliente y resultado
del proveedor activado. Resultado local: 301 pruebas Jest y build aprobados.
No requiere migracion ni cambiar cuentas o rutas.

Publicar esta rama por PR y esperar Live en Render. Despues copiar el SHA completo
del commit publicado a scripts/ci/backend-ref del frontend. La guia de entrega y
los cinco recorridos estan en docs/entrega-semana-8.md del frontend.
