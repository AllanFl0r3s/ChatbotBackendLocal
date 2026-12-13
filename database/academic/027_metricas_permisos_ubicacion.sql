/* Corrige lectura de las métricas sin dar SELECT libre sobre tablas de clientes. */
SET NOCOUNT ON;SET XACT_ABORT ON;SET ANSI_NULLS ON;SET QUOTED_IDENTIFIER ON;
DECLARE @ci bit=CASE WHEN DB_NAME()=N'DW_ISTMA_WEEK7_CI' AND EXISTS(SELECT 1 FROM sys.extended_properties WHERE class=0 AND name=N'Week7CIOwner' AND CONVERT(nvarchar(128),value)=N'Frontend-Chatbot semana-7') THEN 1 ELSE 0 END;
IF @ci=0 AND (DB_NAME()<>N'DW_ISTMA' OR NOT EXISTS(SELECT 1 FROM sys.extended_properties WHERE class=0 AND name=N'Entorno' AND CONVERT(nvarchar(128),value) IN(N'DEMOSTRACION AZURE - DATOS FICTICIOS',N'DEMOSTRACION LOCAL - DATOS FICTICIOS'))) THROW 53720,N'Selecciona DW_ISTMA académica marcada como ficticia.',1;
IF SERVERPROPERTY('EngineEdition')=5 AND CONVERT(nvarchar(128),SERVERPROPERTY('ServerName')) NOT IN(N'sql-chatbot-allanflores-2026',N'sql-chatbot-allanflores-2026.database.windows.net') THROW 53720,N'Servidor académico incorrecto.',1;
IF @@TRANCOUNT<>0 THROW 53720,N'Ejecuta sin transacción abierta.',1;
IF NOT EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=23) THROW 53720,N'Primero aplica la migración 023.',1;
BEGIN TRY
 BEGIN TRANSACTION;
 DECLARE @lock int;EXEC @lock=sys.sp_getapplock @Resource=N'chatbot-academico-migrations',@LockMode=N'Exclusive',@LockOwner=N'Transaction',@LockTimeout=10000;
 IF @lock<0 THROW 53720,N'Otra migración está en curso.',1;
 EXEC(N'CREATE OR ALTER VIEW dbo.VWchatbot_METRICAS_COMPRAS AS
 SELECT s.Id AS PurchaseId,c.Codigo AS ClientCode,c.Nombre AS ClientName,s.Fecha AS PurchaseDate,s.Cantidad AS Quantity,
 CAST(s.Cantidad*s.PrecioUnitario+s.Impuesto-s.DescuentoNormal-s.DescuentoEspecial AS decimal(18,2)) AS Amount,
 a.Zona AS ClientZone,a.Latitud AS Latitude,a.Longitud AS Longitude,a.PrecisionMetros AS Accuracy
 FROM academico.Ventas s JOIN academico.Clientes c ON c.Id=s.ClienteId
 LEFT JOIN academico.ClienteAlta a ON a.ClienteId=c.Id
 WHERE c.Activo=1 AND s.Cantidad>0 AND s.PrecioUnitario>0');
 IF USER_ID(N'chatbot_web') IS NOT NULL GRANT SELECT ON OBJECT::dbo.VWchatbot_METRICAS_COMPRAS TO chatbot_web;
 IF USER_ID(N'chatbot_demo') IS NOT NULL GRANT SELECT ON OBJECT::dbo.VWchatbot_METRICAS_COMPRAS TO chatbot_demo;
 IF NOT EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=27) INSERT dbo.__AcademicMigrations(Version,Nombre) VALUES(27,N'027_metricas_permisos_ubicacion');
 COMMIT;PRINT N'Métricas de pulperías corregidas. No se modificaron ventas ni datos de clientes.';
END TRY BEGIN CATCH IF XACT_STATE()<>0 ROLLBACK;THROW;END CATCH;
