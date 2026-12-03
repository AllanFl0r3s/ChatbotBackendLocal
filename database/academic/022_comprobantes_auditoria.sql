/* Ejecutar COMPLETO en DW_ISTMA de la replica academica, con administrador SQL.
   Requiere 017 y 019. Agrega comprobantes privados y auditoria comercial.
   No modifica ventas anteriores ni crea registros de auditoria historicos. */
SET NOCOUNT ON; SET XACT_ABORT ON; SET ANSI_NULLS ON; SET QUOTED_IDENTIFIER ON;
DECLARE @ci bit=CASE WHEN DB_NAME()=N'DW_ISTMA_WEEK7_CI' AND EXISTS(
 SELECT 1 FROM sys.extended_properties WHERE class=0 AND name=N'Week7CIOwner'
 AND CONVERT(nvarchar(128),value)=N'Frontend-Chatbot semana-7') THEN 1 ELSE 0 END;
IF @ci=0 AND (DB_NAME()<>N'DW_ISTMA' OR NOT EXISTS(
 SELECT 1 FROM sys.extended_properties WHERE class=0 AND name=N'Entorno'
 AND CONVERT(nvarchar(128),value) IN(N'DEMOSTRACION LOCAL - DATOS FICTICIOS',N'DEMOSTRACION AZURE - DATOS FICTICIOS')))
 THROW 53500,N'Selecciona DW_ISTMA de la replica academica.',1;
IF SERVERPROPERTY('EngineEdition')=5 AND CONVERT(nvarchar(128),SERVERPROPERTY('ServerName')) NOT IN
 (N'sql-chatbot-allanflores-2026',N'sql-chatbot-allanflores-2026.database.windows.net')
 THROW 53500,N'Servidor Azure academico incorrecto.',1;
IF @@TRANCOUNT<>0 THROW 53500,N'Ejecuta sin transaccion abierta.',1;
IF OBJECT_ID(N'academico.ClienteAlta',N'U') IS NULL OR OBJECT_ID(N'academico.VentaRegistro',N'U') IS NULL
 THROW 53500,N'Primero aplica las migraciones 017 y 019.',1;
BEGIN TRY
 BEGIN TRANSACTION;
 DECLARE @lock int;
 EXEC @lock=sys.sp_getapplock @Resource=N'chatbot-academico-migrations',@LockMode=N'Exclusive',@LockOwner=N'Transaction',@LockTimeout=10000;
 IF @lock<0 THROW 53500,N'Otra migracion esta en curso.',1;
 IF NOT EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=22)
 BEGIN
  IF OBJECT_ID(N'academico.ComprobantesVenta') IS NOT NULL OR OBJECT_ID(N'academico.AuditoriaComercial') IS NOT NULL
   OR OBJECT_ID(N'academico.AccesoVenta') IS NOT NULL
   THROW 53500,N'Ya existen objetos no registrados; no se reemplazaron.',1;
  CREATE TABLE academico.AuditoriaComercial(
   Id bigint IDENTITY PRIMARY KEY,UsuarioId int NOT NULL CHECK(UsuarioId>0),
   RutaId int NOT NULL REFERENCES academico.Rutas(Id),
   Accion nvarchar(30) NOT NULL CHECK(Accion IN(N'CLIENTE_CREADO',N'VENTA_REGISTRADA',N'COMPROBANTE_ADJUNTADO')),
   Registro nvarchar(64) NOT NULL,Detalle nvarchar(200) NOT NULL,
   FechaUTC datetime2 NOT NULL DEFAULT SYSUTCDATETIME());
  CREATE INDEX IX_AuditoriaComercial_Fecha ON academico.AuditoriaComercial(FechaUTC,Id);
  CREATE TABLE academico.ComprobantesVenta(
   Id uniqueidentifier PRIMARY KEY,VentaId int NOT NULL UNIQUE REFERENCES academico.Ventas(Id),
   RutaId int NOT NULL REFERENCES academico.Rutas(Id),UsuarioId int NOT NULL CHECK(UsuarioId>0),
   Contenido varbinary(max) NOT NULL CHECK(DATALENGTH(Contenido) BETWEEN 1 AND 2097152),
   Huella binary(32) NOT NULL,FechaUTC datetime2 NOT NULL DEFAULT SYSUTCDATETIME());
  EXEC(N'CREATE FUNCTION academico.AccesoVenta(@UsuarioId int,@Ruta nvarchar(20),@Admin bit)
RETURNS TABLE AS RETURN
 SELECT a.VentaId,a.RutaId FROM academico.VentaRegistro a
 JOIN academico.Ventas s ON s.Id=a.VentaId JOIN academico.Clientes c ON c.Id=s.ClienteId
 JOIN academico.Rutas r ON r.Id=a.RutaId
 JOIN academico.VendedorClientes vc ON vc.ClienteId=c.Id AND vc.RutaId=r.Id
 WHERE (@Admin=1 OR a.UsuarioId=@UsuarioId) AND @UsuarioId>0 AND r.Codigo=@Ruta AND r.Activa=1 AND c.Activo=1
 AND vc.Desde<=CONVERT(date,DATEADD(hour,-6,SYSUTCDATETIME()))
 AND EXISTS(SELECT 1 FROM academico.ClienteRuta cr WHERE cr.ClienteId=c.Id AND cr.RutaId=r.Id
  AND cr.Desde<=CONVERT(date,DATEADD(hour,-6,SYSUTCDATETIME()))
  AND (cr.Hasta IS NULL OR cr.Hasta>=CONVERT(date,DATEADD(hour,-6,SYSUTCDATETIME()))))');
  EXEC(N'CREATE PROCEDURE academico.ConsultarVentasRegistradas
 @UsuarioId int,@Ruta nvarchar(20),@Admin bit,@Desde date,@Hasta date AS
BEGIN
 SET NOCOUNT ON;
 SELECT TOP(50) s.Id AS id,CONVERT(varchar(10),s.Fecha,23) AS date,
 c.Codigo AS clientCode,c.Nombre AS clientName,p.Nombre AS productName,
 CONVERT(varchar(30),CAST(s.Cantidad*s.PrecioUnitario AS decimal(18,2))) AS total,
 CONVERT(varchar(36),f.Id) AS receiptId
 FROM academico.AccesoVenta(@UsuarioId,@Ruta,@Admin) a
 JOIN academico.Ventas s ON s.Id=a.VentaId JOIN academico.Clientes c ON c.Id=s.ClienteId
 JOIN academico.Productos p ON p.Id=s.ProductoId
 LEFT JOIN academico.ComprobantesVenta f ON f.VentaId=s.Id
 WHERE s.Fecha BETWEEN @Desde AND @Hasta ORDER BY s.Fecha DESC,s.Id DESC;
END');
  EXEC(N'CREATE PROCEDURE academico.ConsultarComprobante
 @UsuarioId int,@Ruta nvarchar(20),@Admin bit,@VentaId int,@IncluirContenido bit=0 AS
BEGIN
 SET NOCOUNT ON;
 IF NOT EXISTS(SELECT 1 FROM academico.AccesoVenta(@UsuarioId,@Ruta,@Admin) WHERE VentaId=@VentaId)
  THROW 53510,N''Venta no disponible.'',1;
 SELECT @VentaId AS saleId,CONVERT(varchar(36),f.Id) AS id,DATALENGTH(f.Contenido) AS size,
 CONVERT(varchar(33),f.FechaUTC,126)+''Z'' AS uploadedAt,
 CASE WHEN @IncluirContenido=1 THEN f.Contenido ELSE NULL END AS content
 FROM (SELECT @VentaId AS VentaId) s LEFT JOIN academico.ComprobantesVenta f ON f.VentaId=s.VentaId;
END');
  EXEC(N'CREATE PROCEDURE academico.GuardarComprobante
 @UsuarioId int,@Ruta nvarchar(20),@Admin bit,@VentaId int,@Id uniqueidentifier,@Contenido varbinary(max) AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 IF @Id IS NULL OR @Contenido IS NULL OR DATALENGTH(@Contenido) NOT BETWEEN 1 AND 2097152
  OR SUBSTRING(@Contenido,1,8)<>0x89504E470D0A1A0A THROW 53512,N''Comprobante invalido.'',1;
 BEGIN TRY
  BEGIN TRANSACTION;
  DECLARE @lock int,@Resource nvarchar(255)=N''chatbot-comprobante-''+CONVERT(nvarchar(20),@VentaId),@RutaId int;
  EXEC @lock=sys.sp_getapplock @Resource=@Resource,@LockMode=N''Exclusive'',@LockOwner=N''Transaction'',@LockTimeout=10000;
  IF @lock<0 THROW 53512,N''No se pudo reservar la venta.'',1;
  SELECT @RutaId=RutaId FROM academico.AccesoVenta(@UsuarioId,@Ruta,@Admin) WHERE VentaId=@VentaId;
  IF @RutaId IS NULL THROW 53510,N''Venta no disponible.'',1;
  IF EXISTS(SELECT 1 FROM academico.ComprobantesVenta WHERE VentaId=@VentaId)
  BEGIN
   IF NOT EXISTS(SELECT 1 FROM academico.ComprobantesVenta WHERE VentaId=@VentaId AND Huella=HASHBYTES(''SHA2_256'',@Contenido))
    THROW 53511,N''La venta ya tiene otro comprobante.'',1;
  END
  ELSE
   INSERT academico.ComprobantesVenta(Id,VentaId,RutaId,UsuarioId,Contenido,Huella)
   VALUES(@Id,@VentaId,@RutaId,@UsuarioId,@Contenido,HASHBYTES(''SHA2_256'',@Contenido));
  COMMIT;
  SELECT CONVERT(varchar(36),Id) AS id,VentaId AS saleId,DATALENGTH(Contenido) AS size,
   CONVERT(varchar(33),FechaUTC,126)+''Z'' AS uploadedAt FROM academico.ComprobantesVenta WHERE VentaId=@VentaId;
 END TRY
 BEGIN CATCH
  IF XACT_STATE()<>0 ROLLBACK;
  THROW;
 END CATCH;
END');
  EXEC(N'CREATE TRIGGER academico.AuditarVenta ON academico.VentaRegistro AFTER INSERT AS
BEGIN
 SET NOCOUNT ON;
 INSERT academico.AuditoriaComercial(UsuarioId,RutaId,Accion,Registro,Detalle)
 SELECT UsuarioId,RutaId,N''VENTA_REGISTRADA'',CONVERT(nvarchar(64),VentaId),N''Venta guardada desde la plataforma.'' FROM inserted;
END');
  EXEC(N'CREATE TRIGGER academico.AuditarCliente ON academico.ClienteAlta AFTER INSERT AS
BEGIN
 SET NOCOUNT ON;
 INSERT academico.AuditoriaComercial(UsuarioId,RutaId,Accion,Registro,Detalle)
 SELECT UsuarioId,RutaId,N''CLIENTE_CREADO'',CONVERT(nvarchar(64),ClienteId),N''Cliente creado desde la plataforma.'' FROM inserted;
END');
  EXEC(N'CREATE TRIGGER academico.AuditarComprobante ON academico.ComprobantesVenta AFTER INSERT AS
BEGIN
 SET NOCOUNT ON;
 INSERT academico.AuditoriaComercial(UsuarioId,RutaId,Accion,Registro,Detalle)
 SELECT UsuarioId,RutaId,N''COMPROBANTE_ADJUNTADO'',CONVERT(nvarchar(64),VentaId),N''Comprobante privado agregado a la venta.'' FROM inserted;
END');
  EXEC(N'CREATE VIEW dbo.VWchatbot_AUDITORIA_COMERCIAL AS
 SELECT CONVERT(varchar(20),a.Id) AS id,a.Id AS CursorId,a.FechaUTC,
 CONVERT(varchar(33),a.FechaUTC,126)+''Z'' AS createdAt,a.UsuarioId AS userId,
 r.Codigo AS route,a.Accion AS action,a.Registro AS record,a.Detalle AS detail
 FROM academico.AuditoriaComercial a JOIN academico.Rutas r ON r.Id=a.RutaId');
  INSERT dbo.__AcademicMigrations(Version,Nombre) VALUES(22,N'022_comprobantes_auditoria');
 END;
 IF NOT EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=22 AND Nombre=N'022_comprobantes_auditoria')
  OR OBJECT_ID(N'academico.GuardarComprobante',N'P') IS NULL OR OBJECT_ID(N'academico.AccesoVenta',N'IF') IS NULL
  OR OBJECT_ID(N'dbo.VWchatbot_AUDITORIA_COMERCIAL',N'V') IS NULL
  OR OBJECT_ID(N'academico.AuditarVenta',N'TR') IS NULL OR OBJECT_ID(N'academico.AuditarCliente',N'TR') IS NULL
  OR OBJECT_ID(N'academico.AuditarComprobante',N'TR') IS NULL OR OBJECT_ID(N'academico.ComprobantesVenta',N'U') IS NULL
  OR OBJECT_ID(N'academico.ConsultarComprobante',N'P') IS NULL OR OBJECT_ID(N'academico.ConsultarVentasRegistradas',N'P') IS NULL
  THROW 53500,N'Migracion 022 incompleta o registrada con otro nombre.',1;
 DECLARE @Usuarios TABLE(Nombre sysname);
 INSERT @Usuarios VALUES(N'chatbot_web'),(N'chatbot_demo');
 DECLARE @Usuario sysname,@Quoted nvarchar(258);
 DECLARE permisos CURSOR LOCAL FAST_FORWARD FOR SELECT Nombre FROM @Usuarios WHERE USER_ID(Nombre) IS NOT NULL;
 OPEN permisos; FETCH NEXT FROM permisos INTO @Usuario;
 WHILE @@FETCH_STATUS=0
 BEGIN
  SET @Quoted=QUOTENAME(@Usuario);
  EXEC(N'GRANT EXECUTE ON OBJECT::academico.ConsultarVentasRegistradas TO '+@Quoted);
  EXEC(N'GRANT EXECUTE ON OBJECT::academico.ConsultarComprobante TO '+@Quoted);
  EXEC(N'GRANT EXECUTE ON OBJECT::academico.GuardarComprobante TO '+@Quoted);
  EXEC(N'GRANT SELECT ON OBJECT::dbo.VWchatbot_AUDITORIA_COMERCIAL TO '+@Quoted);
  EXEC(N'DENY INSERT,UPDATE,DELETE ON OBJECT::academico.AuditoriaComercial TO '+@Quoted);
  FETCH NEXT FROM permisos INTO @Usuario;
 END;
 CLOSE permisos; DEALLOCATE permisos;
 COMMIT; PRINT N'Comprobantes privados y auditoria preparados en DW_ISTMA.';
END TRY
BEGIN CATCH
 IF XACT_STATE()<>0 ROLLBACK;
 THROW;
END CATCH;
