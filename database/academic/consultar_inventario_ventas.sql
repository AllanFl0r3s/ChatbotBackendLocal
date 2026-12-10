-- Solo lectura. Ejecutar en DW_ISTMA académica después de aplicar 024.
SELECT ProductCode AS Codigo, ProductName AS Producto,
       Available AS UnidadesDisponibles, Minimum AS Minimo
FROM dbo.VWchatbot_VENTA_INVENTARIO
ORDER BY ProductName;

-- Últimas salidas registradas por la plataforma. Antes/Después son del momento de la venta.
SELECT TOP (20) m.VentaId, p.ProductCode AS Codigo, b.Codigo AS Bodega,
       m.Cantidad AS UnidadesVendidas, m.Antes, m.Despues, m.CreadoEn
FROM academico.VentaInventario m
JOIN academico.Existencias e ON e.Id=m.ExistenciaId
JOIN academico.Bodegas b ON b.Id=e.BodegaId
JOIN dbo.VWchatbot_VENTA_PRODUCTOS p ON p.ProductId=e.ProductoId
ORDER BY m.VentaId DESC;
