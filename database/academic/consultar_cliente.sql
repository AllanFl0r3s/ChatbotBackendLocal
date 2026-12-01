-- Consulta de práctica (no es una migración).
-- Selecciona DW_ISTMA. Cambia CLI-051 por el código que mostró la pantalla.
SELECT c.Codigo, c.Nombre, a.Zona, r.Codigo AS Ruta,
       t.Municipio, t.Departamento, a.CreadoEn
FROM academico.Clientes c
JOIN academico.ClienteAlta a ON a.ClienteId = c.Id
JOIN academico.Rutas r ON r.Id = a.RutaId
JOIN academico.RutaTerritorio t ON t.RutaId = r.Id
WHERE c.Codigo = 'CLI-051';
