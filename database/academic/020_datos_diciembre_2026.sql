/* Datos FICTICIOS para diciembre de 2026, rutas S01 a S10.
   Ejecutar TODO en DW_ISTMA de la replica, con permisos de administrador.
   Primero deja @Guardar=0 para revisar; cambia a 1 para conservar la carga.
   Conserva datos anteriores. La version 20 evita repetir la carga.
   No modifica stock ni precios, ni representa facturas o cobros reales. */
SET NOCOUNT ON;
SET XACT_ABORT ON;
DECLARE @Guardar bit = 0; -- 0 = probar y deshacer; 1 = guardar.
DECLARE @Fecha date = '20261201';
DECLARE @Hoy date = CONVERT(date, DATEADD(hour, -6, SYSUTCDATETIME()));
DECLARE @Entorno nvarchar(128) = (
    SELECT CONVERT(nvarchar(128), value) FROM sys.extended_properties
    WHERE class=0 AND name=N'Entorno'
);
IF DB_NAME()<>N'DW_ISTMA' OR @Entorno IS NULL OR @Entorno NOT IN
   (N'DEMOSTRACION LOCAL - DATOS FICTICIOS', N'DEMOSTRACION AZURE - DATOS FICTICIOS')
    THROW 54000, N'Usa solamente DW_ISTMA de la replica academica marcada como ficticia.', 1;
IF @@TRANCOUNT<>0 THROW 54001, N'Ejecuta sin una transaccion abierta.', 1;
IF @Hoy<@Fecha THROW 54002, N'Esta carga comienza el 1 de diciembre de 2026.', 1;
IF OBJECT_ID(N'dbo.__AcademicMigrations', N'U') IS NULL
    THROW 54003, N'Falta preparar la base academica.', 1;
IF NOT EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=13)
    THROW 54004, N'Primero aplica 013_cincuenta_pulperias.sql.', 1;

BEGIN TRY
    BEGIN TRANSACTION;
    DECLARE @Lock int;
    EXEC @Lock=sys.sp_getapplock @Resource=N'chatbot-academico-migrations',
        @LockMode=N'Exclusive', @LockOwner=N'Transaction', @LockTimeout=10000;
    IF @Lock<0 THROW 54005, N'Otra carga esta en curso.', 1;
    IF EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=20)
    BEGIN
        IF NOT EXISTS(SELECT 1 FROM dbo.__AcademicMigrations
                      WHERE Version=20 AND Nombre=N'020_datos_diciembre_2026')
            THROW 54006, N'La version 20 pertenece a otro cambio.', 1;
        COMMIT;
        SELECT N'Diciembre ya estaba cargado. No se duplicaron datos.' AS Resultado;
        RETURN;
    END;

    -- Usa las asignaciones existentes; nunca cambia de ruta a una pulperia.
    DECLARE @Clientes TABLE(
        ClienteId int PRIMARY KEY, Codigo nvarchar(20), RutaId int,
        VendedorId int, Posicion int, Numero int
    );
    INSERT @Clientes
    SELECT c.Id, c.Codigo, vc.RutaId, vc.VendedorId, pos.Numero,
           (ruta.Numero-1)*5+pos.Numero
    FROM (VALUES(1),(2),(3),(4),(5),(6),(7),(8),(9),(10)) ruta(Numero)
    CROSS JOIN (VALUES(1),(2),(3),(4),(5)) pos(Numero)
    JOIN academico.Clientes c ON c.Codigo=N'CLI-'+RIGHT(N'000'+
        CONVERT(nvarchar(3),(ruta.Numero-1)*5+pos.Numero),3)
    JOIN academico.VendedorClientes vc ON vc.ClienteId=c.Id
    JOIN academico.Vendedores v ON v.Id=vc.VendedorId
    JOIN academico.Rutas r ON r.Id=vc.RutaId
    WHERE c.Activo=1 AND r.Activa=1 AND v.Codigo=r.Codigo
      AND r.Codigo=N'S'+RIGHT(N'00'+CONVERT(nvarchar(2),ruta.Numero),2)
      AND vc.Desde<=@Fecha
      AND EXISTS(SELECT 1 FROM academico.ClienteRuta cr
                 WHERE cr.ClienteId=c.Id AND cr.RutaId=r.Id AND cr.Desde<=@Fecha
                   AND (cr.Hasta IS NULL OR cr.Hasta>=@Fecha));
    IF (SELECT COUNT(*) FROM @Clientes)<>50
        THROW 54007, N'Se requieren CLI-001 a CLI-050 activas, con sus rutas originales vigentes el 01/12.', 1;

    -- Una linea por producto y pulperia. El precio es el actual del catalogo.
    DECLARE @Ventas TABLE(
        ClienteId int, VendedorId int, ProductoId int,
        Cantidad decimal(18,3), Precio decimal(18,2), PRIMARY KEY(ClienteId,ProductoId)
    );
    INSERT @Ventas
    SELECT c.ClienteId, c.VendedorId, p.Id,
           CASE RIGHT(p.CodigoS4,1)
               WHEN N'6' THEN 18+c.Posicion*2+(c.Numero-1)/5+1
               WHEN N'1' THEN 12+c.Posicion*3
               ELSE CONVERT(int,RIGHT(p.CodigoS4,1))*2+c.Posicion+(c.Numero-1)/5+1
           END, p.PrecioBase
    FROM @Clientes c CROSS JOIN academico.ChatProductos p
    WHERE p.Activo=1 AND p.PrecioBase>0
      AND p.CodigoS4 IN(N'PT990000001',N'PT990000002',N'PT990000003',
                       N'PT990000004',N'PT990000005',N'PT990000006');
    IF (SELECT COUNT(*) FROM @Ventas)<>300
        THROW 54008, N'Se requieren los seis productos del catalogo, activos y con precio.', 1;
    IF EXISTS(SELECT 1 FROM academico.Pedidos WHERE Numero BETWEEN N'0012001' AND N'0012050')
       OR EXISTS(SELECT 1 FROM academico.CarteraDocumentos WHERE Numero LIKE N'DIC26-CLI-%')
       OR EXISTS(SELECT 1 FROM academico.NotasCredito WHERE Numero LIKE N'NC-DIC26-CLI-%')
       OR EXISTS(SELECT 1 FROM academico.Visitas WHERE CodigoRevision=N'DIC26-DEMO')
        THROW 54009, N'Ya hay datos con los identificadores reservados. No se agrego nada.', 1;

    INSERT academico.Ventas(ProductoId,VendedorId,ClienteId,Fecha,Cantidad,
                           PrecioUnitario,Impuesto,DescuentoNormal,DescuentoEspecial)
    SELECT ProductoId,VendedorId,ClienteId,@Fecha,Cantidad,Precio,0,0,0 FROM @Ventas;

    -- Cada pedido contiene las mismas unidades de su venta de demostracion.
    INSERT academico.Pedidos(Numero,ClienteId,Fecha)
    SELECT RIGHT(N'0000000'+CONVERT(nvarchar(7),12000+Numero),7),ClienteId,@Fecha FROM @Clientes;
    INSERT academico.PedidoDetalle(PedidoId,ProductoId,Cantidad)
    SELECT p.Id,v.ProductoId,v.Cantidad FROM @Ventas v
    JOIN @Clientes c ON c.ClienteId=v.ClienteId
    JOIN academico.Pedidos p ON p.Numero=RIGHT(N'0000000'+CONVERT(nvarchar(7),12000+c.Numero),7);

    -- Un documento por cliente, con monto igual al total de sus seis ventas.
    INSERT academico.CarteraDocumentos(Numero,ClienteId,Emision,Vencimiento,Monto,Pagado)
    SELECT N'DIC26-'+c.Codigo,c.ClienteId,@Fecha,
           DATEADD(day,CASE c.Posicion WHEN 1 THEN 2 WHEN 2 THEN 5 ELSE 14 END,@Fecha),
           t.Monto,CASE c.Posicion WHEN 5 THEN t.Monto
                                  WHEN 1 THEN CAST(ROUND(t.Monto/2,2) AS decimal(18,2)) ELSE 0 END
    FROM @Clientes c CROSS APPLY(
        SELECT CAST(SUM(v.Cantidad*v.Precio) AS decimal(18,2)) AS Monto
        FROM @Ventas v WHERE v.ClienteId=c.ClienteId
    ) t;

    -- Registra tres clientes visitados por ruta; quedan dos sin visita en esta muestra.
    -- La hora se guarda en UTC (08:00 Honduras = 14:00 UTC), nunca a futuro.
    INSERT academico.Visitas(ClienteId,RutaId,FechaHora,CodigoRevision,EnRuta,Comentario)
    SELECT ClienteId,RutaId,DATEADD(minute,Posicion*15,CONVERT(datetime2,'2026-12-01T14:00:00')),
           N'DIC26-DEMO',1,N'Registro ficticio de diciembre; no acredita una visita real.'
    FROM @Clientes WHERE Posicion<=3
      AND DATEADD(minute,Posicion*15,CONVERT(datetime2,'2026-12-01T14:00:00'))<=SYSUTCDATETIME();
    DECLARE @Visitas int=@@ROWCOUNT;

    -- Las proyecciones son estimaciones mensuales; conserva las que ya existan.
    INSERT academico.Proyecciones(ProductoId,VendedorId,Zona,Mes,Anio,Cajas)
    SELECT v.ProductoId,v.VendedorId,N'NORTE',12,2026,
           CAST(CEILING(SUM(v.Cantidad)/12.0)*4 AS decimal(18,3))
    FROM @Ventas v
    WHERE NOT EXISTS(SELECT 1 FROM academico.Proyecciones p
        WHERE p.ProductoId=v.ProductoId AND p.VendedorId=v.VendedorId
          AND p.Zona=N'NORTE' AND p.Mes=12 AND p.Anio=2026)
    GROUP BY v.ProductoId,v.VendedorId;
    DECLARE @Proyecciones int=@@ROWCOUNT;

    -- Notas independientes de ejemplo; no se descuentan de nuevo de las ventas.
    INSERT academico.NotasCredito(Numero,ClienteId,Fecha,Descripcion,Total)
    SELECT N'NC-DIC26-'+Codigo,ClienteId,@Fecha,
           N'Ajuste ficticio de diciembre, sin validez contable.',25.00
    FROM @Clientes WHERE Posicion=2;

    INSERT dbo.__AcademicMigrations(Version,Nombre) VALUES(20,N'020_datos_diciembre_2026');
    SELECT @Guardar AS Guardar,50 AS Pulperias,300 AS LineasVenta,
           50 AS Pedidos,300 AS LineasPedido,50 AS DocumentosCartera,
           @Visitas AS RegistrosVisita,@Proyecciones AS ProyeccionesNuevas,10 AS NotasCredito;
    SELECT r.Codigo AS Ruta,SUM(v.Cantidad) AS Unidades,
           CAST(SUM(v.Cantidad*v.Precio) AS decimal(18,2)) AS MontoVendido
    FROM @Ventas v JOIN @Clientes c ON c.ClienteId=v.ClienteId
    JOIN academico.Rutas r ON r.Id=c.RutaId GROUP BY r.Codigo ORDER BY r.Codigo;

    IF @Guardar=1
    BEGIN
        COMMIT;
        SELECT N'Datos de diciembre guardados correctamente.' AS Resultado;
    END
    ELSE
    BEGIN
        ROLLBACK;
        SELECT N'Prueba terminada. No se conservaron filas. Cambia @Guardar a 1 para guardar.' AS Resultado;
    END;
END TRY
BEGIN CATCH
    IF XACT_STATE()<>0 ROLLBACK;
    THROW;
END CATCH;
