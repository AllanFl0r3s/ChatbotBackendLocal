-- Consulta de práctica, sin modificar datos. Ejecutar en DW_ISTMA académica
-- después de aplicar 023. Cambia el código por el mostrado al crear el cliente.
SELECT c.Codigo, c.Nombre, a.Zona, r.Codigo AS Ruta,
       a.Latitud, a.Longitud, a.PrecisionMetros, a.UbicacionGuardadaEn
FROM academico.Clientes c
JOIN academico.ClienteAlta a ON a.ClienteId = c.Id
JOIN academico.Rutas r ON r.Id = a.RutaId
WHERE c.Codigo = 'CLI-051';
