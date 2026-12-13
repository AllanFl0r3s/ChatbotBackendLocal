// Limpieza exclusiva de fixtures CI: @id debe ser la venta de esta prueba.
module.exports = `IF OBJECT_ID(N'academico.PushAvisos',N'U') IS NOT NULL DELETE academico.PushAvisos WHERE VentaId=@id;
IF OBJECT_ID(N'academico.NotificacionesVenta',N'U') IS NOT NULL DELETE academico.NotificacionesVenta WHERE VentaId=@id;
IF OBJECT_ID(N'academico.VentaInventario',N'U') IS NOT NULL BEGIN
  UPDATE e SET Cantidad=e.Cantidad+m.Cantidad,ActualizadoEn=SYSUTCDATETIME()
  FROM academico.Existencias e JOIN academico.VentaInventario m ON m.ExistenciaId=e.Id WHERE m.VentaId=@id;
  DELETE academico.VentaInventario WHERE VentaId=@id;
END;`;
