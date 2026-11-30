/* Seleccionar DW_ISTMA académica. Crea una vista y concede solo lectura.
   No modifica ventas, existencias, precios ni clientes. */
SET NOCOUNT ON;
SET XACT_ABORT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
DECLARE @ci bit=CASE WHEN DB_NAME()=N'DW_ISTMA_WEEK7_CI' AND
  EXISTS(SELECT 1 FROM sys.extended_properties WHERE class=0 AND name=N'Week7CIOwner'
    AND CONVERT(nvarchar(128),value)=N'Frontend-Chatbot semana-7') THEN 1 ELSE 0 END;
IF @ci=0 AND (DB_NAME()<>N'DW_ISTMA' OR NOT EXISTS(
  SELECT 1 FROM sys.extended_properties WHERE class=0 AND name=N'Entorno'
  AND CONVERT(nvarchar(128),value) IN(N'DEMOSTRACION AZURE - DATOS FICTICIOS',N'DEMOSTRACION LOCAL - DATOS FICTICIOS')))
  THROW 52900,N'Selecciona la base académica marcada como datos ficticios.',1;
IF SERVERPROPERTY('EngineEdition')=5 AND CONVERT(nvarchar(128),SERVERPROPERTY('ServerName')) NOT IN
  (N'sql-chatbot-allanflores-2026',N'sql-chatbot-allanflores-2026.database.windows.net')
  THROW 52901,N'Servidor Azure académico incorrecto.',1;
IF @@TRANCOUNT<>0 THROW 52902,N'Ejecuta sin transacción abierta.',1;
IF OBJECT_ID(N'academico.Ventas',N'U') IS NULL OR OBJECT_ID(N'dbo.VWchatbot_CLIENTES_RUTA',N'V') IS NULL
  THROW 52903,N'Primero aplica las migraciones académicas 004 y 006.',1;
BEGIN TRY
  BEGIN TRANSACTION;
  DECLARE @lock int;
  EXEC @lock=sys.sp_getapplock @Resource=N'chatbot-academico-migrations',@LockMode=N'Exclusive',@LockOwner=N'Transaction',@LockTimeout=10000;
  IF @lock<0 THROW 52904,N'Otra migración está en curso.',1;
  IF NOT EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=15)
  BEGIN
    IF OBJECT_ID(N'dbo.VWchatbot_METRICAS_COMPRAS') IS NOT NULL
      THROW 52905,N'Ya existe una vista de métricas no registrada; no se reemplazó.',1;
    EXEC(N'CREATE VIEW dbo.VWchatbot_METRICAS_COMPRAS AS
      SELECT s.Id AS PurchaseId,c.Codigo AS ClientCode,c.Nombre AS ClientName,s.Fecha AS PurchaseDate,
        s.Cantidad AS Quantity,
        CAST(s.Cantidad*s.PrecioUnitario+s.Impuesto-s.DescuentoNormal-s.DescuentoEspecial AS decimal(18,2)) AS Amount
      FROM academico.Ventas s JOIN academico.Clientes c ON c.Id=s.ClienteId
      WHERE c.Activo=1 AND s.Cantidad>0 AND s.PrecioUnitario>0');
    INSERT dbo.__AcademicMigrations(Version,Nombre) VALUES(15,N'015_metricas_compras');
  END;
  IF OBJECT_ID(N'dbo.VWchatbot_METRICAS_COMPRAS',N'V') IS NULL
    THROW 52906,N'Migración 015 registrada pero incompleta.',1;
  IF USER_ID(N'chatbot_web') IS NOT NULL GRANT SELECT ON OBJECT::dbo.VWchatbot_METRICAS_COMPRAS TO chatbot_web;
  IF USER_ID(N'chatbot_demo') IS NOT NULL GRANT SELECT ON OBJECT::dbo.VWchatbot_METRICAS_COMPRAS TO chatbot_demo;
  COMMIT;
  PRINT N'Métricas preparadas; solo lectura de datos ficticios.';
END TRY
BEGIN CATCH
  IF XACT_STATE()<>0 ROLLBACK;
  THROW;
END CATCH;
