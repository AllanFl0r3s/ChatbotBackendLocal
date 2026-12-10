/* Semana 9: ejecutar completo solo en DW_ISTMA académica. No envía correos ni crea avisos de ventas anteriores. */
SET NOCOUNT ON;
SET XACT_ABORT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
DECLARE @ci bit=CASE WHEN DB_NAME()=N'DW_ISTMA_WEEK7_CI' AND EXISTS(
 SELECT 1 FROM sys.extended_properties WHERE class=0 AND name=N'Week7CIOwner'
 AND CONVERT(nvarchar(128),value)=N'Frontend-Chatbot semana-7') THEN 1 ELSE 0 END;
IF @ci=0 AND (DB_NAME()<>N'DW_ISTMA' OR NOT EXISTS(
 SELECT 1 FROM sys.extended_properties WHERE class=0 AND name=N'Entorno'
 AND CONVERT(nvarchar(128),value) IN(N'DEMOSTRACION AZURE - DATOS FICTICIOS',N'DEMOSTRACION LOCAL - DATOS FICTICIOS')))
 THROW 53200,N'Selecciona DW_ISTMA académica marcada como datos ficticios.',1;
IF SERVERPROPERTY('EngineEdition')=5 AND CONVERT(nvarchar(128),SERVERPROPERTY('ServerName')) NOT IN
 (N'sql-chatbot-allanflores-2026',N'sql-chatbot-allanflores-2026.database.windows.net')
 THROW 53200,N'Servidor Azure académico incorrecto.',1;
IF @@TRANCOUNT<>0 THROW 53200,N'Ejecuta sin transacción abierta.',1;
IF OBJECT_ID(N'academico.Ventas',N'U') IS NULL OR OBJECT_ID(N'academico.VendedorClientes',N'U') IS NULL
 OR OBJECT_ID(N'academico.ChatProductos',N'V') IS NULL
 THROW 53200,N'Primero aplica las migraciones 004 y 013.',1;

IF OBJECT_ID(N'academico.Existencias',N'U') IS NULL OR OBJECT_ID(N'academico.VentaRegistro',N'U') IS NULL
 THROW 53400,N'Primero aplica el inventario académico y la migración 019.',1;

IF NOT EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=24)
 THROW 53600,N'Primero aplica la migración 024.',1;
BEGIN TRY
 BEGIN TRANSACTION;
 DECLARE @lock int;
 EXEC @lock=sys.sp_getapplock @Resource=N'chatbot-academico-migrations',@LockMode=N'Exclusive',@LockOwner=N'Transaction',@LockTimeout=10000;
 IF @lock<0 THROW 53600,N'Otra migración está en curso.',1;
 IF NOT EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=25)
 BEGIN
  IF OBJECT_ID(N'academico.NotificacionesVenta') IS NOT NULL OR OBJECT_ID(N'academico.ErroresOperacion') IS NOT NULL
   THROW 53600,N'Existen objetos de operación sin migración registrada.',1;
  CREATE TABLE academico.NotificacionesVenta(
   Id uniqueidentifier NOT NULL PRIMARY KEY DEFAULT NEWID(),VentaId int NOT NULL UNIQUE REFERENCES academico.Ventas(Id),
   UsuarioId int NOT NULL CHECK(UsuarioId>0),Mes char(7) NOT NULL,Estado varchar(12) NOT NULL DEFAULT 'PENDIENTE'
    CHECK(Estado IN('PENDIENTE','PROCESANDO','ENVIADA','FALLIDA','OMITIDA')),
   Intentos int NOT NULL DEFAULT 0 CHECK(Intentos BETWEEN 0 AND 5),
   SiguienteIntentoEn datetime2 NULL DEFAULT SYSUTCDATETIME(),LeaseToken uniqueidentifier NULL,LeaseHasta datetime2 NULL,
   UltimoCodigo varchar(40) NULL,CreadoEn datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),EnviadoEn datetime2 NULL);
  CREATE INDEX IX_NotificacionesVenta_Cola ON academico.NotificacionesVenta(Estado,SiguienteIntentoEn,LeaseHasta);
  CREATE TABLE academico.ErroresOperacion(
   Id bigint IDENTITY PRIMARY KEY,DiaUTC date NOT NULL,Origen varchar(8) NOT NULL CHECK(Origen IN('api','web')),
   Ruta varchar(20) NOT NULL CHECK(Ruta IN('auth','chat','sales','clients','metrics','users','audit','dashboard','other')),
   Cantidad bigint NOT NULL CHECK(Cantidad>0),PrimeroUTC datetime2 NOT NULL,UltimoUTC datetime2 NOT NULL,
   CONSTRAINT UQ_ErroresOperacion UNIQUE(DiaUTC,Origen,Ruta));
  EXEC(N'CREATE TRIGGER academico.EncolarAvisoVenta ON academico.VentaRegistro AFTER INSERT AS
   BEGIN SET NOCOUNT ON; INSERT academico.NotificacionesVenta(VentaId,UsuarioId,Mes)
    SELECT i.VentaId,i.UsuarioId,CONVERT(char(7),v.Fecha,126) FROM inserted i JOIN academico.Ventas v ON v.Id=i.VentaId; END');
  EXEC(N'CREATE VIEW dbo.VWchatbot_PANEL_EMBUDO AS
   SELECT c.Codigo AS ClientCode,cr.Route,cr.Since,cr.Until,vr.VentaId,s.Fecha AS SaleDate,
    cp.Id AS ReceiptId FROM academico.Clientes c JOIN dbo.VWchatbot_CLIENTES_RUTA cr ON cr.ClientCode=c.Codigo
   LEFT JOIN academico.Ventas s ON s.ClienteId=c.Id
   LEFT JOIN academico.VentaRegistro vr ON vr.VentaId=s.Id
   LEFT JOIN academico.ComprobantesVenta cp ON cp.VentaId=vr.VentaId WHERE c.Activo=1');
  EXEC(N'CREATE VIEW dbo.VWchatbot_NOTIFICACIONES_RESUMEN AS
   SELECT n.Estado,n.CreadoEn,r.Codigo AS Route FROM academico.NotificacionesVenta n
   JOIN academico.VentaRegistro vr ON vr.VentaId=n.VentaId JOIN academico.Rutas r ON r.Id=vr.RutaId');
  EXEC(N'CREATE PROCEDURE academico.TomarNotificacionesVenta @Lease uniqueidentifier AS
   BEGIN SET NOCOUNT ON; SET XACT_ABORT ON;
    UPDATE academico.NotificacionesVenta SET Estado=''FALLIDA'',LeaseToken=NULL,LeaseHasta=NULL,UltimoCodigo=''RETRIES_EXHAUSTED''
     WHERE Intentos>=5 AND Estado=''PROCESANDO'' AND LeaseHasta<SYSUTCDATETIME();
    ;WITH Cola AS(SELECT TOP(5) * FROM academico.NotificacionesVenta WITH(UPDLOCK,READPAST,ROWLOCK)
     WHERE Intentos<5 AND ((Estado=''PENDIENTE'' AND SiguienteIntentoEn<=SYSUTCDATETIME()) OR
      (Estado=''PROCESANDO'' AND LeaseHasta<SYSUTCDATETIME())) ORDER BY CreadoEn)
    UPDATE Cola SET Estado=''PROCESANDO'',Intentos=Intentos+1,LeaseToken=@Lease,LeaseHasta=DATEADD(minute,5,SYSUTCDATETIME())
     OUTPUT CONVERT(varchar(36),inserted.Id) AS id,inserted.VentaId AS saleId,inserted.UsuarioId AS userId,inserted.Intentos AS attempts,inserted.Mes AS month;
   END');
  EXEC(N'CREATE PROCEDURE academico.FinalizarNotificacionVenta @Id uniqueidentifier,@Lease uniqueidentifier,@Estado varchar(12),@Codigo varchar(40) AS
   BEGIN SET NOCOUNT ON;
    IF @Estado NOT IN(''ENVIADA'',''PENDIENTE'',''OMITIDA'',''FALLIDA'') OR @Codigo NOT IN(''ACCEPTED'',''PROVIDER_RETRY'',''RECIPIENT_UNAVAILABLE'',''CONFIGURATION'')
     THROW 53612,N''Estado de notificación inválido.'',1;
    UPDATE academico.NotificacionesVenta SET Estado=CASE WHEN Intentos>=5 AND @Estado=''PENDIENTE'' THEN ''FALLIDA'' ELSE @Estado END,
     UltimoCodigo=@Codigo,LeaseToken=NULL,LeaseHasta=NULL,
     SiguienteIntentoEn=CASE WHEN @Estado=''PENDIENTE'' THEN DATEADD(minute,15,SYSUTCDATETIME()) END,
     EnviadoEn=CASE WHEN @Estado=''ENVIADA'' THEN SYSUTCDATETIME() END
     WHERE Id=@Id AND LeaseToken=@Lease AND Estado=''PROCESANDO'';
    IF @@ROWCOUNT<>1 THROW 53611,N''La reserva de la notificación ya no es vigente.'',1;
   END');
  EXEC(N'CREATE PROCEDURE academico.RegistrarErrorOperacion @Origen varchar(8),@Ruta varchar(20) AS
   BEGIN SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @Origen NOT IN(''api'',''web'') OR @Ruta NOT IN(''auth'',''chat'',''sales'',''clients'',''metrics'',''users'',''audit'',''dashboard'',''other'')
     THROW 53613,N''Grupo de error inválido.'',1;
    BEGIN TRANSACTION;
    DECLARE @Ahora datetime2=SYSUTCDATETIME(),@Dia date=CONVERT(date,SYSUTCDATETIME());
    UPDATE academico.ErroresOperacion WITH(UPDLOCK,SERIALIZABLE) SET Cantidad=Cantidad+1,UltimoUTC=@Ahora WHERE DiaUTC=@Dia AND Origen=@Origen AND Ruta=@Ruta;
    IF @@ROWCOUNT=0 INSERT academico.ErroresOperacion(DiaUTC,Origen,Ruta,Cantidad,PrimeroUTC,UltimoUTC) VALUES(@Dia,@Origen,@Ruta,1,@Ahora,@Ahora);
    COMMIT;
   END');
  EXEC(N'CREATE VIEW dbo.VWchatbot_ERRORES_OPERACION AS SELECT Origen,Ruta,Cantidad,PrimeroUTC,UltimoUTC FROM academico.ErroresOperacion');
  INSERT dbo.__AcademicMigrations(Version,Nombre) VALUES(25,N'025_operacion_panel_avisos');
 END;
 DECLARE @Usuarios TABLE(Nombre sysname);INSERT @Usuarios VALUES(N'chatbot_web'),(N'chatbot_demo');
 DECLARE @U sysname,@Q nvarchar(258);DECLARE permisos CURSOR LOCAL FAST_FORWARD FOR SELECT Nombre FROM @Usuarios WHERE USER_ID(Nombre) IS NOT NULL;
 OPEN permisos;FETCH NEXT FROM permisos INTO @U;
 WHILE @@FETCH_STATUS=0 BEGIN
  SET @Q=QUOTENAME(@U);
  EXEC(N'GRANT EXECUTE ON OBJECT::academico.TomarNotificacionesVenta TO '+@Q);
  EXEC(N'GRANT EXECUTE ON OBJECT::academico.FinalizarNotificacionVenta TO '+@Q);
  EXEC(N'GRANT EXECUTE ON OBJECT::academico.RegistrarErrorOperacion TO '+@Q);
  EXEC(N'GRANT SELECT ON OBJECT::dbo.VWchatbot_PANEL_EMBUDO TO '+@Q);
  EXEC(N'GRANT SELECT ON OBJECT::dbo.VWchatbot_NOTIFICACIONES_RESUMEN TO '+@Q);
  EXEC(N'GRANT SELECT ON OBJECT::dbo.VWchatbot_ERRORES_OPERACION TO '+@Q);
  FETCH NEXT FROM permisos INTO @U;
 END;
 CLOSE permisos;DEALLOCATE permisos;
 COMMIT;PRINT N'Panel, cola de avisos y grupos de errores preparados.';
END TRY
BEGIN CATCH IF XACT_STATE()<>0 ROLLBACK;THROW;END CATCH;
