/* 024: ventas descontadas de DEMO-CENTRAL. Ejecutar completo en DW_ISTMA académica.
   No cambia cantidades existentes ni descuenta ventas anteriores. Requiere 019. */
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
BEGIN TRY
 BEGIN TRANSACTION;
 DECLARE @lock int;
 EXEC @lock=sys.sp_getapplock @Resource=N'chatbot-academico-migrations',@LockMode=N'Exclusive',@LockOwner=N'Transaction',@LockTimeout=10000;
 IF @lock<0 THROW 53400,N'Otra migración está en curso.',1;
 IF NOT EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=24)
 BEGIN
  IF OBJECT_ID(N'academico.VentaInventario') IS NOT NULL OR OBJECT_ID(N'academico.ConfiguracionInventarioVenta') IS NOT NULL
   THROW 53400,N'Existen objetos de inventario sin versión registrada. No se reemplazaron.',1;
  DECLARE @Central int=(SELECT Id FROM academico.Bodegas WHERE Codigo=N'DEMO-CENTRAL' AND Activa=1);
  IF @Central IS NULL THROW 53400,N'Falta la bodega central académica activa.',1;
  CREATE TABLE academico.ConfiguracionInventarioVenta(
   Id tinyint NOT NULL PRIMARY KEY CHECK(Id=1),BodegaId int NOT NULL REFERENCES academico.Bodegas(Id));
  INSERT academico.ConfiguracionInventarioVenta(Id,BodegaId) VALUES(1,@Central);
  CREATE TABLE academico.VentaInventario(
   VentaId int NOT NULL PRIMARY KEY REFERENCES academico.Ventas(Id),
   ExistenciaId int NOT NULL REFERENCES academico.Existencias(Id),
   Cantidad int NOT NULL CHECK(Cantidad>0),Antes decimal(18,3) NOT NULL,
   Despues decimal(18,3) NOT NULL,Minimo decimal(18,3) NOT NULL CHECK(Minimo>=0),
   CreadoEn datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
   CONSTRAINT CK_VentaInventario_Saldo CHECK(Antes>=0 AND Despues>=0 AND Antes-Despues=Cantidad));
  CREATE INDEX IX_VentaInventario_Existencia ON academico.VentaInventario(ExistenciaId,VentaId);
  EXEC(N'CREATE VIEW dbo.VWchatbot_VENTA_BODEGA AS
   SELECT b.Id AS WarehouseId,b.Codigo AS WarehouseCode,b.Nombre AS WarehouseName
   FROM academico.ConfiguracionInventarioVenta cfg JOIN academico.Bodegas b ON b.Id=cfg.BodegaId
   WHERE cfg.Id=1 AND b.Activa=1');
  EXEC(N'CREATE VIEW dbo.VWchatbot_VENTA_INVENTARIO AS
   SELECT p.ProductCode,p.ProductName,p.UnitPrice,e.Cantidad AS Available,e.Minimo AS Minimum
   FROM dbo.VWchatbot_VENTA_PRODUCTOS p CROSS JOIN dbo.VWchatbot_VENTA_BODEGA b
   LEFT JOIN academico.Existencias e ON e.ProductoId=p.ProductId AND e.BodegaId=b.WarehouseId');
  EXEC(N'CREATE OR ALTER PROCEDURE academico.RegistrarVenta
   @UsuarioId int,@Ruta nvarchar(20),@Cliente nvarchar(20),@Producto nvarchar(50),
   @Cantidad int,@Precio decimal(18,2),@Fecha date,@Solicitud uniqueidentifier
  AS
  BEGIN
   SET NOCOUNT ON; SET XACT_ABORT ON;
   IF @UsuarioId IS NULL OR @UsuarioId<=0 OR @Solicitud IS NULL OR @Cantidad IS NULL OR @Cantidad NOT BETWEEN 1 AND 100000
    OR @Precio IS NULL OR @Precio<=0 OR @Precio>9999999.99
    OR @Fecha IS NULL OR @Fecha<CONVERT(date,''20000101'',112) OR @Fecha>CONVERT(date,DATEADD(hour,-6,SYSUTCDATETIME()))
    THROW 53213,N''Datos de venta inválidos.'',1;
   BEGIN TRY
    BEGIN TRANSACTION;
    DECLARE @lock int,@Resource nvarchar(255)=N''chatbot-venta-''+CONVERT(nvarchar(36),@Solicitud);
    EXEC @lock=sys.sp_getapplock @Resource=@Resource,@LockMode=N''Exclusive'',@LockOwner=N''Transaction'',@LockTimeout=10000;
    IF @lock<0 THROW 53213,N''No se pudo reservar la solicitud.'',1;
    DECLARE @VentaId int,@RutaId int,@VendedorId int,@ClienteId int,@ProductoId int,@Coincidencias int;
    SELECT @RutaId=r.Id,@VendedorId=v.Id FROM academico.Rutas r WITH(UPDLOCK,HOLDLOCK)
     JOIN academico.Vendedores v ON v.Codigo=r.Codigo WHERE r.Codigo=@Ruta AND r.Activa=1;
    IF @RutaId IS NULL THROW 53210,N''Ruta no disponible.'',1;
    SELECT @VentaId=VentaId FROM academico.VentaRegistro WHERE Solicitud=@Solicitud;
    IF @VentaId IS NOT NULL
    BEGIN
     -- Un reintento devuelve la venta original, incluso si cambió el precio del catálogo.
     IF NOT EXISTS(SELECT 1 FROM academico.VentaRegistro a JOIN academico.Ventas s ON s.Id=a.VentaId
      JOIN academico.Clientes c ON c.Id=s.ClienteId JOIN academico.Productos p ON p.Id=s.ProductoId
      LEFT JOIN academico.ChatProductos cp ON cp.Id=p.Id
      WHERE a.VentaId=@VentaId AND a.UsuarioId=@UsuarioId AND a.RutaId=@RutaId AND c.Codigo=@Cliente
       AND COALESCE(cp.CodigoS4,p.SKU)=@Producto AND s.Cantidad=@Cantidad AND s.PrecioUnitario=@Precio)
      THROW 53212,N''Solicitud usada con otros datos.'',1;
    END
    ELSE
    BEGIN
     SELECT @ClienteId=c.Id FROM academico.Clientes c WITH(UPDLOCK,HOLDLOCK)
      JOIN academico.VendedorClientes vc WITH(UPDLOCK,HOLDLOCK) ON vc.ClienteId=c.Id
      WHERE c.Codigo=@Cliente AND c.Activo=1 AND vc.RutaId=@RutaId AND vc.VendedorId=@VendedorId AND vc.Desde<=@Fecha
       AND EXISTS(SELECT 1 FROM academico.ClienteRuta cr WITH(UPDLOCK,HOLDLOCK)
        WHERE cr.ClienteId=c.Id AND cr.RutaId=@RutaId AND cr.Desde<=@Fecha AND (cr.Hasta IS NULL OR cr.Hasta>=@Fecha));
     IF @ClienteId IS NULL THROW 53210,N''La pulpería no pertenece a esta ruta.'',1;
     SELECT @ProductoId=MIN(p.Id),@Coincidencias=COUNT(*) FROM academico.Productos p WITH(UPDLOCK,HOLDLOCK)
      LEFT JOIN academico.ChatProductos cp ON cp.Id=p.Id WHERE COALESCE(cp.CodigoS4,p.SKU)=@Producto AND p.Activo=1;
     IF @Coincidencias<>1 THROW 53211,N''Producto no disponible o código ambiguo.'',1;
     -- La existencia se bloquea hasta confirmar venta, auditoría y movimiento.
     DECLARE @BodegaId int,@ExistenciaId int,@Antes decimal(18,3),@Minimo decimal(18,3);
     SELECT @BodegaId=b.Id FROM academico.ConfiguracionInventarioVenta cfg WITH(HOLDLOCK)
      JOIN academico.Bodegas b WITH(HOLDLOCK) ON b.Id=cfg.BodegaId WHERE cfg.Id=1 AND b.Activa=1;
     IF @BodegaId IS NULL THROW 53411,N''No hay bodega activa configurada para ventas.'',1;
     SELECT @ExistenciaId=Id,@Antes=Cantidad,@Minimo=Minimo FROM academico.Existencias WITH(UPDLOCK,HOLDLOCK)
      WHERE ProductoId=@ProductoId AND BodegaId=@BodegaId;
     IF @ExistenciaId IS NULL THROW 53411,N''El producto no tiene inventario configurado en la bodega.'',1;
     IF @Antes<@Cantidad THROW 53410,N''Inventario insuficiente para las unidades solicitadas.'',1;
     UPDATE academico.Existencias SET Cantidad=Cantidad-@Cantidad,ActualizadoEn=SYSUTCDATETIME()
      WHERE Id=@ExistenciaId AND Cantidad>=@Cantidad;
     IF @@ROWCOUNT<>1 THROW 53410,N''Inventario insuficiente para las unidades solicitadas.'',1;
     -- Precio final por unidad: este formulario no agrega impuestos ni descuentos.
     INSERT academico.Ventas(ProductoId,VendedorId,ClienteId,Fecha,Cantidad,PrecioUnitario,Impuesto,DescuentoNormal,DescuentoEspecial)
      VALUES(@ProductoId,@VendedorId,@ClienteId,@Fecha,@Cantidad,@Precio,0,0,0);
     SET @VentaId=CONVERT(int,SCOPE_IDENTITY());
     INSERT academico.VentaRegistro(VentaId,RutaId,UsuarioId,Solicitud) VALUES(@VentaId,@RutaId,@UsuarioId,@Solicitud);
     INSERT academico.VentaInventario(VentaId,ExistenciaId,Cantidad,Antes,Despues,Minimo)
      VALUES(@VentaId,@ExistenciaId,@Cantidad,@Antes,@Antes-@Cantidad,@Minimo);
    END;
    COMMIT;
    SELECT s.Id AS id,@Ruta AS route,c.Codigo AS clientCode,c.Nombre AS clientName,
     COALESCE(cp.CodigoS4,p.SKU) AS productCode,p.Nombre AS productName,CONVERT(int,s.Cantidad) AS quantity,
     CONVERT(varchar(30),s.PrecioUnitario) AS unitPrice,
     CONVERT(varchar(30),CAST(s.Cantidad*s.PrecioUnitario AS decimal(18,2))) AS total,
     CONVERT(varchar(10),s.Fecha,23) AS date,
     m.Antes AS stockBefore,m.Despues AS stockRemaining,m.Minimo AS stockMinimum,b.Codigo AS stockWarehouse
    FROM academico.Ventas s JOIN academico.Clientes c ON c.Id=s.ClienteId
     JOIN academico.Productos p ON p.Id=s.ProductoId LEFT JOIN academico.ChatProductos cp ON cp.Id=p.Id
     LEFT JOIN academico.VentaInventario m ON m.VentaId=s.Id
     LEFT JOIN academico.Existencias e ON e.Id=m.ExistenciaId
     LEFT JOIN academico.Bodegas b ON b.Id=e.BodegaId WHERE s.Id=@VentaId;
   END TRY
   BEGIN CATCH
    IF XACT_STATE()<>0 ROLLBACK;
    THROW;
   END CATCH;
  END;');

  INSERT dbo.__AcademicMigrations(Version,Nombre) VALUES(24,N'024_ventas_inventario');
 END;
 IF OBJECT_ID(N'academico.ConfiguracionInventarioVenta',N'U') IS NULL OR OBJECT_ID(N'academico.VentaInventario',N'U') IS NULL
  OR NOT EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=24 AND Nombre=N'024_ventas_inventario')
  THROW 53400,N'Migración 024 incompleta o con otra definición.',1;
 IF USER_ID(N'chatbot_web') IS NOT NULL
 BEGIN
  GRANT EXECUTE ON OBJECT::academico.RegistrarVenta TO chatbot_web;
  GRANT SELECT ON OBJECT::dbo.VWchatbot_VENTA_BODEGA TO chatbot_web;
  GRANT SELECT ON OBJECT::dbo.VWchatbot_VENTA_INVENTARIO TO chatbot_web;
 END;
 IF USER_ID(N'chatbot_demo') IS NOT NULL
 BEGIN
  GRANT EXECUTE ON OBJECT::academico.RegistrarVenta TO chatbot_demo;
  GRANT SELECT ON OBJECT::dbo.VWchatbot_VENTA_BODEGA TO chatbot_demo;
  GRANT SELECT ON OBJECT::dbo.VWchatbot_VENTA_INVENTARIO TO chatbot_demo;
 END;
 COMMIT;
 PRINT N'Ventas con inventario central preparadas. No se modificaron existencias ni ventas anteriores.';
END TRY
BEGIN CATCH
 IF XACT_STATE()<>0 ROLLBACK;
 THROW;
END CATCH;
