/* Seleccionar DW_ISTMA académica. Agrega una vista de lectura para el top de productos.
   No inserta ventas ni modifica clientes, productos o existencias. */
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
 THROW 53100,N'Selecciona DW_ISTMA académica marcada como datos ficticios.',1;
IF SERVERPROPERTY('EngineEdition')=5 AND CONVERT(nvarchar(128),SERVERPROPERTY('ServerName')) NOT IN
 (N'sql-chatbot-allanflores-2026',N'sql-chatbot-allanflores-2026.database.windows.net')
 THROW 53100,N'Servidor Azure académico incorrecto.',1;
IF @@TRANCOUNT<>0 THROW 53100,N'Ejecuta sin transacción abierta.',1;
IF OBJECT_ID(N'academico.Ventas',N'U') IS NULL OR OBJECT_ID(N'academico.ChatProductos',N'V') IS NULL
 OR OBJECT_ID(N'dbo.VWchatbot_CLIENTES_RUTA',N'V') IS NULL
 THROW 53100,N'Primero aplica las migraciones 004 y 006.',1;
BEGIN TRY
 BEGIN TRANSACTION;
 DECLARE @lock int;
 EXEC @lock=sys.sp_getapplock @Resource=N'chatbot-academico-migrations',@LockMode=N'Exclusive',@LockOwner=N'Transaction',@LockTimeout=10000;
 IF @lock<0 THROW 53100,N'Otra migración está en curso.',1;
 IF NOT EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=18)
 BEGIN
  IF OBJECT_ID(N'dbo.VWchatbot_METRICAS_PRODUCTOS') IS NOT NULL
   THROW 53100,N'Ya existe una vista de productos no registrada; no se reemplazó.',1;
  EXEC(N'CREATE VIEW dbo.VWchatbot_METRICAS_PRODUCTOS AS
    SELECT s.Id AS SaleId,c.Codigo AS ClientCode,COALESCE(cp.CodigoS4,p.SKU) AS ProductCode,
      p.Nombre AS ProductName,s.Fecha AS SaleDate,s.Cantidad AS Quantity,
      CAST(s.Cantidad*s.PrecioUnitario+s.Impuesto-s.DescuentoNormal-s.DescuentoEspecial AS decimal(18,2)) AS Amount
    FROM academico.Ventas s JOIN academico.Clientes c ON c.Id=s.ClienteId
    JOIN academico.Productos p ON p.Id=s.ProductoId
    LEFT JOIN academico.ChatProductos cp ON cp.Id=p.Id
    WHERE c.Activo=1 AND s.Cantidad>0 AND s.PrecioUnitario>0');
  INSERT dbo.__AcademicMigrations(Version,Nombre) VALUES(18,N'018_metricas_productos');
 END;
 IF NOT EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=18 AND Nombre=N'018_metricas_productos')
  OR OBJECT_ID(N'dbo.VWchatbot_METRICAS_PRODUCTOS',N'V') IS NULL
  THROW 53100,N'Migración 018 registrada con otra definición o incompleta.',1;
 IF USER_ID(N'chatbot_web') IS NOT NULL GRANT SELECT ON OBJECT::dbo.VWchatbot_METRICAS_PRODUCTOS TO chatbot_web;
 IF USER_ID(N'chatbot_demo') IS NOT NULL GRANT SELECT ON OBJECT::dbo.VWchatbot_METRICAS_PRODUCTOS TO chatbot_demo;
 COMMIT;
 PRINT N'Top de productos preparado; solo lectura de ventas académicas.';
END TRY
BEGIN CATCH
 IF XACT_STATE()<>0 ROLLBACK;
 THROW;
END CATCH;
