/* Ejecutar completo solo en DW_ISTMA de la réplica académica. No envía notificaciones por sí solo. */
SET NOCOUNT ON;SET XACT_ABORT ON;SET ANSI_NULLS ON;SET QUOTED_IDENTIFIER ON;
DECLARE @ci bit=CASE WHEN DB_NAME()=N'DW_ISTMA_WEEK7_CI' AND EXISTS(SELECT 1 FROM sys.extended_properties WHERE class=0 AND name=N'Week7CIOwner' AND CONVERT(nvarchar(128),value)=N'Frontend-Chatbot semana-7') THEN 1 ELSE 0 END;
IF @ci=0 AND (DB_NAME()<>N'DW_ISTMA' OR NOT EXISTS(SELECT 1 FROM sys.extended_properties WHERE class=0 AND name=N'Entorno' AND CONVERT(nvarchar(128),value) IN(N'DEMOSTRACION AZURE - DATOS FICTICIOS',N'DEMOSTRACION LOCAL - DATOS FICTICIOS'))) THROW 53700,N'Selecciona DW_ISTMA académica marcada como ficticia.',1;
IF SERVERPROPERTY('EngineEdition')=5 AND CONVERT(nvarchar(128),SERVERPROPERTY('ServerName')) NOT IN(N'sql-chatbot-allanflores-2026',N'sql-chatbot-allanflores-2026.database.windows.net') THROW 53700,N'Servidor académico incorrecto.',1;
IF @@TRANCOUNT<>0 THROW 53700,N'Ejecuta sin transacción abierta.',1;
IF NOT EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=25) THROW 53700,N'Primero aplica la migración 025.',1;
BEGIN TRY
 BEGIN TRANSACTION;
 DECLARE @lock int;EXEC @lock=sys.sp_getapplock @Resource=N'chatbot-academico-migrations',@LockMode=N'Exclusive',@LockOwner=N'Transaction',@LockTimeout=10000;
 IF @lock<0 THROW 53700,N'Otra migración está en curso.',1;
 IF NOT EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=26)
 BEGIN
  IF OBJECT_ID(N'academico.PushDispositivos') IS NOT NULL OR OBJECT_ID(N'academico.PushAvisos') IS NOT NULL THROW 53700,N'Existen objetos push sin registrar.',1;
  CREATE TABLE academico.PushDispositivos(
   Id uniqueidentifier NOT NULL PRIMARY KEY DEFAULT NEWID(),UsuarioId int NOT NULL CHECK(UsuarioId>0),
   Sesion uniqueidentifier NOT NULL,Expira bigint NOT NULL,Credencial char(64) NOT NULL,
   Endpoint varchar(2048) NOT NULL,EndpointHash binary(32) NOT NULL UNIQUE,
   P256dh varchar(100) NOT NULL,Auth varchar(32) NOT NULL,Activo bit NOT NULL DEFAULT 1,
   CreadoEn datetime2 NOT NULL DEFAULT SYSUTCDATETIME());
  CREATE INDEX IX_PushDispositivos_Usuario ON academico.PushDispositivos(UsuarioId,Activo);
  CREATE TABLE academico.PushAvisos(
   Id uniqueidentifier NOT NULL PRIMARY KEY DEFAULT NEWID(),DispositivoId uniqueidentifier NOT NULL REFERENCES academico.PushDispositivos(Id),
   UsuarioId int NOT NULL,VentaId int NULL REFERENCES academico.Ventas(Id),Mes char(7) NULL,
   Tipo varchar(8) NOT NULL CHECK(Tipo IN('VENTA','PRUEBA')),
   Estado varchar(12) NOT NULL DEFAULT 'PENDIENTE' CHECK(Estado IN('PENDIENTE','PROCESANDO','ENVIADA','FALLIDA','OMITIDA')),
   Intentos int NOT NULL DEFAULT 0 CHECK(Intentos BETWEEN 0 AND 5),SiguienteIntento datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
   Lease uniqueidentifier NULL,LeaseHasta datetime2 NULL,UltimoCodigo varchar(40) NULL,CreadoEn datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
   CHECK((Tipo='VENTA' AND VentaId IS NOT NULL AND Mes IS NOT NULL) OR (Tipo='PRUEBA' AND VentaId IS NULL)));
  CREATE UNIQUE INDEX UQ_PushAvisos_Venta ON academico.PushAvisos(VentaId,DispositivoId) WHERE VentaId IS NOT NULL;
  CREATE INDEX IX_PushAvisos_Cola ON academico.PushAvisos(Estado,SiguienteIntento,LeaseHasta);
  EXEC(N'CREATE TRIGGER academico.EncolarPushVenta ON academico.VentaRegistro AFTER INSERT AS BEGIN SET NOCOUNT ON;
   INSERT academico.PushAvisos(DispositivoId,UsuarioId,VentaId,Mes,Tipo)
   SELECT d.Id,i.UsuarioId,i.VentaId,CONVERT(char(7),v.Fecha,126),''VENTA'' FROM inserted i JOIN academico.Ventas v ON v.Id=i.VentaId
   JOIN academico.PushDispositivos d ON d.UsuarioId=i.UsuarioId AND d.Activo=1
   WHERE d.Expira>DATEDIFF_BIG(second,CONVERT(datetime2,''19700101''),SYSUTCDATETIME()); END');
  EXEC(N'CREATE PROCEDURE academico.GuardarDispositivoPush @Usuario int,@Sesion uniqueidentifier,@Expira bigint,@Credencial char(64),@Endpoint varchar(2048),@P256dh varchar(100),@Auth varchar(32) AS BEGIN
   SET NOCOUNT ON;SET XACT_ABORT ON;BEGIN TRANSACTION;
   DECLARE @Hash binary(32)=HASHBYTES(''SHA2_256'',@Endpoint),@Id uniqueidentifier,@Owner int,@P varchar(100),@A varchar(32);
   SELECT @Id=Id,@Owner=UsuarioId,@P=P256dh,@A=Auth FROM academico.PushDispositivos WITH(UPDLOCK,HOLDLOCK) WHERE EndpointHash=@Hash;
   IF (@Id IS NULL OR @Owner<>@Usuario OR EXISTS(SELECT 1 FROM academico.PushDispositivos WHERE Id=@Id AND Activo=0))
    AND (SELECT COUNT(*) FROM academico.PushDispositivos WITH(UPDLOCK,HOLDLOCK) WHERE UsuarioId=@Usuario AND Activo=1)>=3
    THROW 53702,N''Desactiva un dispositivo antes de agregar otro.'',1;
   IF @Id IS NOT NULL AND (@P<>@P256dh OR @A<>@Auth) THROW 53701,N''Suscripción no válida.'',1;
   IF @Id IS NOT NULL AND @Owner<>@Usuario BEGIN
    DELETE academico.PushAvisos WHERE DispositivoId=@Id;DELETE academico.PushDispositivos WHERE Id=@Id;SET @Id=NULL;
   END;
   IF @Id IS NULL BEGIN
    IF (SELECT COUNT(*) FROM academico.PushDispositivos WITH(UPDLOCK,HOLDLOCK) WHERE UsuarioId=@Usuario AND Activo=1)>=3 THROW 53702,N''Desactiva un dispositivo antes de agregar otro.'',1;
    SET @Id=NEWID();INSERT academico.PushDispositivos(Id,UsuarioId,Sesion,Expira,Credencial,Endpoint,EndpointHash,P256dh,Auth) VALUES(@Id,@Usuario,@Sesion,@Expira,@Credencial,@Endpoint,@Hash,@P256dh,@Auth);
   END ELSE UPDATE academico.PushDispositivos SET Sesion=@Sesion,Expira=@Expira,Credencial=@Credencial,Activo=1 WHERE Id=@Id;
   COMMIT;SELECT CONVERT(varchar(36),@Id) AS id;END');
  EXEC(N'CREATE PROCEDURE academico.DesactivarDispositivoPush @Usuario int,@Endpoint varchar(2048) AS BEGIN SET NOCOUNT ON;
   UPDATE academico.PushDispositivos SET Activo=0 WHERE UsuarioId=@Usuario AND EndpointHash=HASHBYTES(''SHA2_256'',@Endpoint);END');
  EXEC(N'CREATE PROCEDURE academico.EstadoPush @Usuario int,@Sesion uniqueidentifier,@Endpoint varchar(2048) AS BEGIN SET NOCOUNT ON;SELECT Activo AS active FROM academico.PushDispositivos WHERE UsuarioId=@Usuario AND Sesion=@Sesion AND EndpointHash=HASHBYTES(''SHA2_256'',@Endpoint);END');
  EXEC(N'CREATE PROCEDURE academico.ProbarPush @Usuario int,@Sesion uniqueidentifier,@Endpoint varchar(2048) AS BEGIN SET NOCOUNT ON;
   INSERT academico.PushAvisos(DispositivoId,UsuarioId,Tipo)
   SELECT Id,UsuarioId,''PRUEBA'' FROM academico.PushDispositivos WHERE UsuarioId=@Usuario AND Sesion=@Sesion AND Activo=1 AND EndpointHash=HASHBYTES(''SHA2_256'',@Endpoint);
   IF @@ROWCOUNT<>1 THROW 53703,N''Activa primero los avisos en este dispositivo.'',1;END');
  EXEC(N'CREATE PROCEDURE academico.TomarPush @Lease uniqueidentifier AS BEGIN SET NOCOUNT ON;SET XACT_ABORT ON;
   UPDATE academico.PushAvisos SET Estado=''FALLIDA'',Lease=NULL,LeaseHasta=NULL,UltimoCodigo=''RETRIES_EXHAUSTED'' WHERE Estado=''PROCESANDO'' AND Intentos>=5 AND LeaseHasta<SYSUTCDATETIME();
   DECLARE @Tomados TABLE(Id uniqueidentifier);
   ;WITH Cola AS(SELECT TOP(5) * FROM academico.PushAvisos WITH(UPDLOCK,READPAST,ROWLOCK) WHERE Intentos<5 AND ((Estado=''PENDIENTE'' AND SiguienteIntento<=SYSUTCDATETIME()) OR (Estado=''PROCESANDO'' AND LeaseHasta<SYSUTCDATETIME())) ORDER BY CreadoEn)
   UPDATE Cola SET Estado=''PROCESANDO'',Intentos=Intentos+1,Lease=@Lease,LeaseHasta=DATEADD(minute,5,SYSUTCDATETIME()) OUTPUT inserted.Id INTO @Tomados;
   SELECT a.Id AS id,a.VentaId AS saleId,a.Mes AS month,a.Tipo AS kind,a.UsuarioId AS userId,d.UsuarioId AS deviceUserId,d.Sesion AS sessionId,d.Expira AS expiresAt,d.Credencial AS credential,d.Activo AS active,d.Id AS deviceId,d.Endpoint AS endpoint,d.P256dh AS p256dh,d.Auth AS auth
   FROM @Tomados t JOIN academico.PushAvisos a ON a.Id=t.Id JOIN academico.PushDispositivos d ON d.Id=a.DispositivoId;END');
  EXEC(N'CREATE PROCEDURE academico.FinalizarPush @Id uniqueidentifier,@Lease uniqueidentifier,@Estado varchar(12),@Codigo varchar(40),@Invalido bit=0 AS BEGIN SET NOCOUNT ON;SET XACT_ABORT ON;
   IF @Estado NOT IN(''ENVIADA'',''PENDIENTE'',''OMITIDA'') OR @Codigo NOT IN(''ACCEPTED'',''PROVIDER_RETRY'',''SUBSCRIPTION_EXPIRED'',''SESSION_UNAVAILABLE'') THROW 53704,N''Resultado push inválido.'',1;
   BEGIN TRANSACTION;DECLARE @Device uniqueidentifier;
   SELECT @Device=DispositivoId FROM academico.PushAvisos WITH(UPDLOCK) WHERE Id=@Id AND Lease=@Lease AND Estado=''PROCESANDO'';
   IF @Device IS NULL THROW 53705,N''Reserva push no vigente.'',1;
   UPDATE academico.PushAvisos SET Estado=CASE WHEN @Estado=''PENDIENTE'' AND Intentos>=5 THEN ''FALLIDA'' ELSE @Estado END,UltimoCodigo=@Codigo,Lease=NULL,LeaseHasta=NULL,SiguienteIntento=DATEADD(minute,2,SYSUTCDATETIME()) WHERE Id=@Id;
   IF @Invalido=1 UPDATE academico.PushDispositivos SET Activo=0 WHERE Id=@Device;
   COMMIT;END');
  INSERT dbo.__AcademicMigrations(Version,Nombre) VALUES(26,N'026_avisos_push');
 END;
 DECLARE @U sysname,@Q nvarchar(258);DECLARE permisos CURSOR LOCAL FAST_FORWARD FOR SELECT name FROM sys.database_principals WHERE name IN(N'chatbot_demo',N'chatbot_web');OPEN permisos;FETCH NEXT FROM permisos INTO @U;
 WHILE @@FETCH_STATUS=0 BEGIN SET @Q=QUOTENAME(@U);
  EXEC(N'GRANT EXECUTE ON OBJECT::academico.GuardarDispositivoPush TO '+@Q);EXEC(N'GRANT EXECUTE ON OBJECT::academico.DesactivarDispositivoPush TO '+@Q);EXEC(N'GRANT EXECUTE ON OBJECT::academico.ProbarPush TO '+@Q);EXEC(N'GRANT EXECUTE ON OBJECT::academico.TomarPush TO '+@Q);EXEC(N'GRANT EXECUTE ON OBJECT::academico.FinalizarPush TO '+@Q);
  FETCH NEXT FROM permisos INTO @U;END;CLOSE permisos;DEALLOCATE permisos;
 COMMIT;PRINT N'Avisos push preparados. Configura las claves VAPID en Render para habilitar envíos.';
END TRY BEGIN CATCH IF XACT_STATE()<>0 ROLLBACK;THROW;END CATCH;

