/* Ejecutar completo en DW_ISTMA académica con una cuenta administradora.
   Agrega altas de clientes; no crea compras, saldos ni visitas. */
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
 THROW 53000,N'Selecciona DW_ISTMA académica marcada como datos ficticios.',1;
IF SERVERPROPERTY('EngineEdition')=5 AND CONVERT(nvarchar(128),SERVERPROPERTY('ServerName')) NOT IN
 (N'sql-chatbot-allanflores-2026',N'sql-chatbot-allanflores-2026.database.windows.net')
 THROW 53000,N'Servidor Azure académico incorrecto.',1;
IF @@TRANCOUNT<>0 THROW 53000,N'Ejecuta sin transacción abierta.',1;
IF OBJECT_ID(N'academico.VendedorClientes',N'U') IS NULL
 OR OBJECT_ID(N'academico.RutaTerritorio',N'U') IS NULL
 THROW 53000,N'Primero aplica las migraciones 011 y 013.',1;
BEGIN TRY
 BEGIN TRANSACTION;
 DECLARE @lock int;
 EXEC @lock=sys.sp_getapplock @Resource=N'chatbot-academico-migrations',@LockMode=N'Exclusive',@LockOwner=N'Transaction',@LockTimeout=10000;
 IF @lock<0 THROW 53000,N'Otra migración está en curso.',1;
 IF NOT EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=17)
 BEGIN
  IF OBJECT_ID(N'academico.ClienteAlta') IS NOT NULL OR OBJECT_ID(N'academico.CrearCliente') IS NOT NULL
   THROW 53000,N'Ya existen objetos de altas no registrados; no se reemplazaron.',1;
  CREATE TABLE academico.ClienteAlta(
   ClienteId int PRIMARY KEY REFERENCES academico.Clientes(Id),
   RutaId int NOT NULL REFERENCES academico.Rutas(Id),
   Zona nvarchar(80) NOT NULL CHECK(LEN(LTRIM(RTRIM(Zona))) BETWEEN 3 AND 80),
   UsuarioId int NOT NULL CHECK(UsuarioId>0),
   Solicitud uniqueidentifier NOT NULL UNIQUE,
   CreadoEn datetime2 NOT NULL DEFAULT SYSUTCDATETIME());
  EXEC(N'CREATE PROCEDURE academico.CrearCliente
   @UsuarioId int, @Ruta nvarchar(20), @Nombre nvarchar(150), @Zona nvarchar(80), @Solicitud uniqueidentifier
  AS
  BEGIN
   SET NOCOUNT ON;
   SET XACT_ABORT ON;
   SET @Nombre=LTRIM(RTRIM(@Nombre)); SET @Zona=LTRIM(RTRIM(@Zona));
   IF @UsuarioId IS NULL OR @UsuarioId<=0 OR @Solicitud IS NULL
    OR @Nombre IS NULL OR LEN(@Nombre)<3 OR @Zona IS NULL OR LEN(@Zona)<3
    THROW 53012,N''Datos de cliente inválidos.'',1;
   BEGIN TRY
    BEGIN TRANSACTION;
    -- Serializa el cálculo del código entre todos los vendedores.
    DECLARE @lock int;
    EXEC @lock=sys.sp_getapplock @Resource=N''chatbot-crear-cliente'',@LockMode=N''Exclusive'',@LockOwner=N''Transaction'',@LockTimeout=10000;
    IF @lock<0 THROW 53012,N''No se pudo reservar el código.'',1;
    DECLARE @RutaId int,@VendedorId int,@ClienteId int,@Municipio nvarchar(80);
    SELECT @RutaId=r.Id,@Municipio=t.Municipio FROM academico.Rutas r
     JOIN academico.RutaTerritorio t ON t.RutaId=r.Id
     WHERE r.Codigo=@Ruta AND r.Activa=1 AND t.Departamento=N''Cortés'' AND t.Zona=N''NORTE'';
    SELECT @VendedorId=Id FROM academico.Vendedores WHERE Codigo=@Ruta;
    IF @RutaId IS NULL OR @VendedorId IS NULL THROW 53012,N''Ruta no disponible.'',1;
    SELECT @ClienteId=ClienteId FROM academico.ClienteAlta WHERE Solicitud=@Solicitud;
    IF @ClienteId IS NOT NULL
    BEGIN
     -- Reintentar la misma solicitud devuelve el mismo cliente, sin duplicarlo.
     IF NOT EXISTS(SELECT 1 FROM academico.ClienteAlta a JOIN academico.Clientes c ON c.Id=a.ClienteId
      WHERE a.ClienteId=@ClienteId AND a.UsuarioId=@UsuarioId AND a.RutaId=@RutaId AND c.Nombre=@Nombre AND a.Zona=@Zona)
      THROW 53011,N''Solicitud usada con otros datos.'',1;
    END
    ELSE
    BEGIN
     IF EXISTS(SELECT 1 FROM academico.Clientes c JOIN academico.ClienteAlta a ON a.ClienteId=c.Id
      WHERE c.Activo=1 AND a.RutaId=@RutaId AND c.Nombre=@Nombre AND a.Zona=@Zona)
      THROW 53010,N''Cliente ya registrado en esta zona y ruta.'',1;
     DECLARE @Numero bigint,@Codigo nvarchar(20),@Desde date=CONVERT(date,DATEADD(hour,-6,SYSUTCDATETIME()));
     SELECT @Numero=COALESCE(MAX(TRY_CONVERT(bigint,SUBSTRING(Codigo,5,16))),0)+1
      FROM academico.Clientes WITH(UPDLOCK,HOLDLOCK)
      WHERE Codigo LIKE N''CLI-%'' AND SUBSTRING(Codigo,5,16) NOT LIKE N''%[^0-9]%'';
     IF @Numero>2147483647 THROW 53012,N''Se agotó el rango de códigos.'',1;
     SET @Codigo=N''CLI-''+CASE WHEN @Numero<1000 THEN RIGHT(N''000''+CONVERT(nvarchar(10),@Numero),3) ELSE CONVERT(nvarchar(10),@Numero) END;
     INSERT academico.Clientes(Codigo,Nombre,Activo) VALUES(@Codigo,@Nombre,1);
     SET @ClienteId=CONVERT(int,SCOPE_IDENTITY());
     INSERT academico.ClienteRuta(ClienteId,RutaId,Desde) VALUES(@ClienteId,@RutaId,@Desde);
     INSERT academico.VendedorClientes(ClienteId,VendedorId,RutaId,Desde) VALUES(@ClienteId,@VendedorId,@RutaId,@Desde);
     INSERT academico.ClienteAlta(ClienteId,RutaId,Zona,UsuarioId,Solicitud) VALUES(@ClienteId,@RutaId,@Zona,@UsuarioId,@Solicitud);
    END;
    COMMIT;
    SELECT c.Codigo AS code,c.Nombre AS name,a.Zona AS zone,@Ruta AS route,
     @Municipio AS municipality,N''Cortés'' AS department
     FROM academico.Clientes c JOIN academico.ClienteAlta a ON a.ClienteId=c.Id WHERE c.Id=@ClienteId;
   END TRY
   BEGIN CATCH
    IF XACT_STATE()<>0 ROLLBACK;
    THROW;
   END CATCH;
  END;');
  INSERT dbo.__AcademicMigrations(Version,Nombre) VALUES(17,N'017_crear_clientes');
 END;
 IF OBJECT_ID(N'academico.ClienteAlta',N'U') IS NULL OR OBJECT_ID(N'academico.CrearCliente',N'P') IS NULL
  THROW 53000,N'Migración 017 registrada pero incompleta.',1;
 -- La aplicación ejecuta el procedimiento; no recibe INSERT libre sobre las tablas.
 IF USER_ID(N'chatbot_web') IS NOT NULL GRANT EXECUTE ON OBJECT::academico.CrearCliente TO chatbot_web;
 IF USER_ID(N'chatbot_demo') IS NOT NULL GRANT EXECUTE ON OBJECT::academico.CrearCliente TO chatbot_demo;
 COMMIT;
 PRINT N'Creación de clientes preparada correctamente.';
END TRY
BEGIN CATCH
 IF XACT_STATE()<>0 ROLLBACK;
 THROW;
END CATCH;
