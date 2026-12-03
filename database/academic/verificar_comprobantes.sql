-- Ejecutar en DW_ISTMA de la replica. Solo consulta; no muestra los bytes de las imagenes.
SELECT DB_NAME() AS BaseSeleccionada;

SELECT TOP(20)
    Id AS Comprobante,
    VentaId AS Venta,
    UsuarioId AS CuentaQueAdjunto,
    DATALENGTH(Contenido) AS TamanoBytes,
    FechaUTC AS FechaGuardadoUTC
FROM academico.ComprobantesVenta
ORDER BY FechaUTC DESC;

SELECT TOP(50)
    id AS Auditoria,
    createdAt AS FechaUTC,
    userId AS Cuenta,
    route AS Ruta,
    action AS Accion,
    record AS Registro,
    detail AS Detalle
FROM dbo.VWchatbot_AUDITORIA_COMERCIAL
ORDER BY CursorId DESC;
