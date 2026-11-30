/* Compras FICTICIAS para CLI-001 a CLI-005, ruta S01.
   Seleccionar DW_ISTMA académica y ejecutar TODO el archivo una sola vez.
   Fechas: 28 y 29 de noviembre de 2026. No modifica stock, cartera ni cobros.
   La versión 16 evita duplicar ventas al repetir la ejecución. */
SET NOCOUNT ON;
SET XACT_ABORT ON;
DECLARE @azure bit=CASE WHEN SERVERPROPERTY('EngineEdition')=5 AND
  CONVERT(nvarchar(128),SERVERPROPERTY('ServerName')) IN
  (N'sql-chatbot-allanflores-2026',N'sql-chatbot-allanflores-2026.database.windows.net') THEN 1 ELSE 0 END;
DECLARE @local bit=CASE WHEN CONVERT(nvarchar(128),SERVERPROPERTY('InstanceName'))=N'SQLEXPRESS'
  AND UPPER(CONVERT(nvarchar(128),SERVERPROPERTY('MachineName')))=UPPER(HOST_NAME()) THEN 1 ELSE 0 END;
DECLARE @ci bit=CASE WHEN DB_NAME()=N'DW_ISTMA_WEEK7_CI' AND @local=1 AND EXISTS(
  SELECT 1 FROM sys.extended_properties WHERE class=0 AND name=N'Week7CIOwner'
  AND CONVERT(nvarchar(128),value)=N'Frontend-Chatbot semana-7') THEN 1 ELSE 0 END;
IF @ci=0 AND (DB_NAME()<>N'DW_ISTMA' OR (@azure=0 AND @local=0) OR NOT EXISTS(
  SELECT 1 FROM sys.extended_properties WHERE class=0 AND name=N'Entorno'
  AND CONVERT(nvarchar(128),value)=CASE WHEN @azure=1 THEN N'DEMOSTRACION AZURE - DATOS FICTICIOS'
  ELSE N'DEMOSTRACION LOCAL - DATOS FICTICIOS' END))
  THROW 53000,N'Selecciona DW_ISTMA académica marcada como datos ficticios.',1;
IF @@TRANCOUNT<>0 THROW 53001,N'Ejecuta sin una transacción abierta.',1;
IF OBJECT_ID(N'dbo.__AcademicMigrations',N'U') IS NULL
  OR OBJECT_ID(N'academico.VendedorClientes',N'U') IS NULL
  OR OBJECT_ID(N'dbo.VWchatbot_METRICAS_COMPRAS',N'V') IS NULL
  THROW 53002,N'Primero aplica las migraciones 013 y 015.',1;

BEGIN TRY
  BEGIN TRANSACTION;
  DECLARE @lock int;
  EXEC @lock=sys.sp_getapplock @Resource=N'chatbot-academico-migrations',@LockMode=N'Exclusive',@LockOwner=N'Transaction',@LockTimeout=10000;
  IF @lock<0 THROW 53003,N'Otra migración está en curso.',1;
  IF EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=16)
  BEGIN
    IF NOT EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=16 AND Nombre=N'016_compras_demo_S01')
      THROW 53004,N'La versión 16 ya pertenece a otro cambio.',1;
    COMMIT;
    PRINT N'Compras de demostración S01 ya cargadas. No se duplicaron ni restauraron ventas.';
    RETURN;
  END;

  -- Importes de demostración: impuesto fijo del 15%, sin descuentos ni efecto en inventario.
  DECLARE @Compras TABLE(Codigo nvarchar(20),SKU nvarchar(30),Fecha date,Cantidad decimal(18,3),Precio decimal(18,2));
  INSERT @Compras VALUES
    (N'CLI-001',N'PT990000001','20261128',120,12.50),
    (N'CLI-001',N'PT990000005','20261129',12,95.00),
    (N'CLI-002',N'PT990000001','20261128',200,12.50),
    (N'CLI-002',N'PT990000004','20261129',24,35.00),
    (N'CLI-003',N'PT990000003','20261128',24,140.00),
    (N'CLI-003',N'PT990000005','20261129',20,95.00),
    (N'CLI-004',N'PT990000001','20261128',300,12.50),
    (N'CLI-004',N'PT990000006','20261129',36,28.00),
    (N'CLI-005',N'PT990000001','20261128',72,12.50),
    (N'CLI-005',N'PT990000005','20261129',6,95.00);

  -- Rechaza destinos incompletos o reasignados en lugar de insertar parcialmente.
  IF EXISTS(SELECT x.Codigo FROM @Compras x LEFT JOIN academico.Clientes c ON c.Codigo=x.Codigo
    LEFT JOIN academico.VendedorClientes vc ON vc.ClienteId=c.Id
    LEFT JOIN academico.Vendedores v ON v.Id=vc.VendedorId
    LEFT JOIN academico.Rutas r ON r.Id=vc.RutaId
    WHERE c.Id IS NULL OR c.Activo<>1 OR v.Codigo<>N'S01' OR v.Id IS NULL OR r.Codigo<>N'S01' OR r.Activa<>1
    OR NOT EXISTS(SELECT 1 FROM academico.ClienteRuta cr WHERE cr.ClienteId=c.Id AND cr.RutaId=r.Id
      AND cr.Desde<=x.Fecha AND (cr.Hasta IS NULL OR cr.Hasta>=x.Fecha)))
    THROW 53005,N'Las cinco pulperías deben estar activas y asignadas a S01 en las fechas de la muestra.',1;
  IF EXISTS(SELECT x.SKU FROM @Compras x LEFT JOIN academico.ChatProductos p ON p.CodigoS4=x.SKU AND p.Activo=1
    GROUP BY x.SKU HAVING COUNT(p.Id)<>COUNT(*))
    THROW 53006,N'Faltan productos activos del catálogo ficticio.',1;

  INSERT academico.Ventas(ProductoId,VendedorId,ClienteId,Fecha,Cantidad,PrecioUnitario,Impuesto,DescuentoNormal,DescuentoEspecial)
  SELECT p.Id,vc.VendedorId,c.Id,x.Fecha,x.Cantidad,x.Precio,
    CAST(ROUND(x.Cantidad*x.Precio*0.15,2) AS decimal(18,2)),0,0
  FROM @Compras x JOIN academico.Clientes c ON c.Codigo=x.Codigo
  JOIN academico.VendedorClientes vc ON vc.ClienteId=c.Id
  JOIN academico.ChatProductos p ON p.CodigoS4=x.SKU AND p.Activo=1;
  IF @@ROWCOUNT<>10 THROW 53007,N'Se esperaban diez registros de venta. No se guardó la muestra.',1;
  INSERT dbo.__AcademicMigrations(Version,Nombre) VALUES(16,N'016_compras_demo_S01');
  COMMIT;
  PRINT N'Se agregaron 10 ventas ficticias para las cinco pulperías de S01. Consulta noviembre de 2026.';
END TRY
BEGIN CATCH
  IF XACT_STATE()<>0 ROLLBACK;
  THROW;
END CATCH;

-- Verificación: totales actuales del período. Incluye otras compras si ya existían.
SELECT v.ClientCode AS Codigo,MAX(v.ClientName) AS Pulperia,
  SUM(v.Amount) AS MontoComprado,SUM(v.Quantity) AS CantidadRegistrada,COUNT(*) AS Registros
FROM dbo.VWchatbot_METRICAS_COMPRAS v
WHERE v.ClientCode IN(N'CLI-001',N'CLI-002',N'CLI-003',N'CLI-004',N'CLI-005')
  AND v.PurchaseDate BETWEEN '20261101' AND '20261130'
GROUP BY v.ClientCode ORDER BY MontoComprado DESC,v.ClientCode;
