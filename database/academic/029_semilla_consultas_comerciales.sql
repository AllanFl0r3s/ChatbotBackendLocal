/* 29: consultas de demostración. Ejecutar completo; sin datos empresariales. */
SET NOCOUNT ON; SET XACT_ABORT ON; SET ANSI_NULLS ON; SET QUOTED_IDENTIFIER ON;
DECLARE @ci bit=CASE WHEN DB_NAME()=N'DW_ISTMA_WEEK7_CI' AND EXISTS(
 SELECT 1 FROM sys.extended_properties WHERE class=0 AND name=N'Week7CIOwner'
 AND CONVERT(nvarchar(128),value)=N'Frontend-Chatbot semana-7') THEN 1 ELSE 0 END;
IF @ci=0 AND (DB_NAME()<>N'DW_ISTMA' OR NOT EXISTS(
 SELECT 1 FROM sys.extended_properties WHERE class=0 AND name=N'Entorno'
 AND CONVERT(nvarchar(128),value) IN(N'DEMOSTRACION AZURE - DATOS FICTICIOS',N'DEMOSTRACION LOCAL - DATOS FICTICIOS')))
 THROW 53800,N'Selecciona DW_ISTMA académica marcada como datos ficticios.',1;
IF SERVERPROPERTY('EngineEdition')=5 AND CONVERT(nvarchar(128),SERVERPROPERTY('ServerName')) NOT IN
 (N'sql-chatbot-allanflores-2026',N'sql-chatbot-allanflores-2026.database.windows.net')
 THROW 53800,N'Servidor Azure académico incorrecto.',1;
IF @@TRANCOUNT<>0 THROW 53800,N'Ejecuta sin transacción abierta.',1;
IF NOT EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=27)
 THROW 53800,N'Primero aplica la migración 027.',1;

BEGIN TRY
 BEGIN TRANSACTION;
 DECLARE @lock int;
 EXEC @lock=sys.sp_getapplock @Resource=N'chatbot-academico-migrations',@LockMode=N'Exclusive',@LockOwner=N'Transaction',@LockTimeout=10000;
 IF @lock<0 THROW 53800,N'Otra migración está en curso.',1;
 IF EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=29 AND Nombre<>N'029_semilla_consultas_comerciales')
  THROW 53800,N'Versión ocupada por otra migración.',1;
 IF NOT EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=29)
 BEGIN
  EXEC(N'
IF OBJECT_ID(N''academico.Cotizaciones'',N''U'') IS NULL THROW 53800,N''Primero aplica 028.'',1;
DECLARE @date date=CONVERT(date,''20261214'',112);
-- Solo añade casos nuevos identificados como F12. No reescribe ventas, inventario ni cartera anterior.
DECLARE @clients TABLE(RutaId int,ClienteId int,VendedorId int,Code nvarchar(20));
INSERT @clients SELECT r.Id,MIN(c.Id),v.Id,r.Codigo FROM academico.Rutas r
 JOIN academico.Vendedores v ON v.Codigo=r.Codigo
 JOIN academico.ClienteRuta cr ON cr.RutaId=r.Id AND cr.Desde<=@date AND (cr.Hasta IS NULL OR cr.Hasta>=@date)
 JOIN academico.Clientes c ON c.Id=cr.ClienteId AND c.Activo=1 WHERE r.Activa=1 GROUP BY r.Id,v.Id,r.Codigo;
DECLARE @product int=(SELECT MIN(Id) FROM academico.Productos WHERE Activo=1);
IF @product IS NULL OR (SELECT COUNT(*) FROM @clients)<>10 THROW 53800,N''Faltan productos o clientes en las diez rutas.'',1;
INSERT academico.ReglasDescuento(ProductoId,CantidadMinima,HistorialMinimo,PorcentajeMaximo,PermitePromocion,Desde,Hasta,Descripcion)
SELECT Id,24,0,5,0,''20261201'',''20270331'',N''Ficticia: 5% desde 24 unidades; no acumulable con promociones.'' FROM academico.Productos WHERE Activo=1;
INSERT academico.ReglasDescuento(ProductoId,CantidadMinima,HistorialMinimo,PorcentajeMaximo,PermitePromocion,Desde,Hasta,Descripcion)
SELECT Id,60,24,10,0,''20261201'',''20270331'',N''Ficticia: 10% desde 60 unidades e historial de 24; no acumulable.'' FROM academico.Productos WHERE Activo=1;
INSERT academico.CarteraDocumentos(Numero,ClienteId,Emision,Vencimiento,Monto,Pagado)
SELECT N''F12-''+Code+N''-01'',ClienteId,DATEADD(day,-13,@date),DATEADD(day,-2,@date),500,100 FROM @clients;
INSERT academico.CarteraDocumentos(Numero,ClienteId,Emision,Vencimiento,Monto,Pagado)
SELECT N''F12-''+Code+N''-02'',ClienteId,DATEADD(day,-10,@date),DATEADD(day,3,@date),300,50 FROM @clients;
INSERT academico.Cobros(Numero,ClienteId,RutaId,VendedorId,Fecha,Monto,Metodo)
SELECT N''RC12-''+Code+N''-01'',ClienteId,RutaId,VendedorId,@date,150,N''EFECTIVO'' FROM @clients;
INSERT academico.CobroAplicaciones(Recibo,Factura,Monto) SELECT N''RC12-''+Code+N''-01'',N''F12-''+Code+N''-01'',100 FROM @clients;
INSERT academico.CobroAplicaciones(Recibo,Factura,Monto) SELECT N''RC12-''+Code+N''-01'',N''F12-''+Code+N''-02'',50 FROM @clients;
INSERT academico.Cotizaciones(Numero,ClienteId,RutaId,VendedorId,Fecha,VigenteHasta,Estado,AprobadoPor)
SELECT N''CT12-''+Code+N''-''+n.Numero,ClienteId,RutaId,VendedorId,@date,DATEADD(day,15,@date),
 CASE WHEN n.Numero=N''02'' THEN N''APROBADA'' ELSE N''PENDIENTE'' END,
 CASE WHEN n.Numero=N''02'' THEN N''Administrador de demostración'' END
 FROM @clients CROSS JOIN (VALUES(N''01''),(N''02''))n(Numero);
INSERT academico.CotizacionDetalle(Cotizacion,ProductoId,Cantidad,PrecioUnitario,DescuentoSolicitado,DescuentoAprobado)
SELECT q.Numero,@product,24,25,5,CASE WHEN q.Estado=N''APROBADA'' THEN 3 ELSE NULL END
 FROM academico.Cotizaciones q WHERE q.Numero LIKE N''CT12-%'';
INSERT academico.AgendaVisitas(RutaId,ClienteId,Fecha)
SELECT RutaId,ClienteId,@date FROM @clients;
INSERT academico.ResultadosVisita(AgendaId,RutaId,ClienteId,FechaHora,MotivoNoVenta)
SELECT a.Id,a.RutaId,a.ClienteId,DATEADD(hour,15,CAST(@date AS datetime2)),N''Cliente solicitó visita posterior (caso ficticio).''
FROM academico.AgendaVisitas a JOIN @clients c ON c.RutaId=a.RutaId AND c.ClienteId=a.ClienteId
WHERE a.Fecha=@date AND c.Code IN(N''S01'',N''S03'',N''S05'',N''S07'',N''S09'');
');
  INSERT dbo.__AcademicMigrations(Version,Nombre) VALUES(29,N'029_semilla_consultas_comerciales');
 END;
 
 COMMIT;
 PRINT N'029_semilla_consultas_comerciales preparada. Datos ficticios; no se cambiaron cuentas ni conexiones.';
END TRY
BEGIN CATCH
 IF XACT_STATE()<>0 ROLLBACK;
 THROW;
END CATCH;
