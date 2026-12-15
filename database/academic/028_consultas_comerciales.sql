/* 28: consultas de demostración. Ejecutar completo; sin datos empresariales. */
SET NOCOUNT ON; SET XACT_ABORT ON; SET ANSI_NULLS ON; SET QUOTED_IDENTIFIER ON;
DECLARE @ci bit=CASE WHEN DB_NAME()=N'DW_ISTMA_WEEK7_CI' AND EXISTS(
 SELECT 1 FROM sys.extended_properties WHERE class=0 AND name=N'Week7CIOwner'
 AND CONVERT(nvarchar(128),value)=N'Frontend-Chatbot semana-7') THEN 1 ELSE 0 END;
IF @ci=0 AND (DB_NAME()<>N'DW_ISTMA' OR NOT EXISTS(
 SELECT 1 FROM sys.extended_properties WHERE class=0 AND name=N'Entorno'
 AND CONVERT(nvarchar(128),value) IN(N'DEMOSTRACION AZURE - DATOS FICTICIOS',N'DEMOSTRACION LOCAL - DATOS FICTICIOS')))
 THROW 53800,N'Selecciona DW_ISTMA académica marcada como datos ficticios.',1;
IF SERVERPROPERTY('EngineEdition')=5 AND CONVERT(nvarchar(128),SERVERPROPERTY('ServerName')) NOT IN
 (N'sql-chatbot-allanflores-2026',N'sql-chatbot-allanflores-2026.database.windows.net')
 THROW 53800,N'Servidor Azure académico incorrecto.',1;
IF @@TRANCOUNT<>0 THROW 53800,N'Ejecuta sin transacción abierta.',1;
IF NOT EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=27)
 THROW 53800,N'Primero aplica la migración 027.',1;

BEGIN TRY
 BEGIN TRANSACTION;
 DECLARE @lock int;
 EXEC @lock=sys.sp_getapplock @Resource=N'chatbot-academico-migrations',@LockMode=N'Exclusive',@LockOwner=N'Transaction',@LockTimeout=10000;
 IF @lock<0 THROW 53800,N'Otra migración está en curso.',1;
 IF EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=28 AND Nombre<>N'028_consultas_comerciales')
  THROW 53800,N'Versión ocupada por otra migración.',1;
 IF NOT EXISTS(SELECT 1 FROM dbo.__AcademicMigrations WHERE Version=28)
 BEGIN
  EXEC(N'IF OBJECT_ID(N''academico.Cotizaciones'') IS NOT NULL OR OBJECT_ID(N''academico.AgendaVisitas'') IS NOT NULL THROW 53800,N''Objetos existentes: revisar antes de continuar.'',1;

CREATE TABLE academico.AgendaVisitas(
 Id int IDENTITY PRIMARY KEY,RutaId int NOT NULL REFERENCES academico.Rutas(Id),
 ClienteId int NOT NULL REFERENCES academico.Clientes(Id),Fecha date NOT NULL,
 ActualizadoEn datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),UNIQUE(RutaId,ClienteId,Fecha));
CREATE TABLE academico.ResultadosVisita(
 Id int IDENTITY PRIMARY KEY,AgendaId int NULL REFERENCES academico.AgendaVisitas(Id),
 RutaId int NOT NULL REFERENCES academico.Rutas(Id),ClienteId int NOT NULL REFERENCES academico.Clientes(Id),
 FechaHora datetime2 NOT NULL,VentaId int NULL REFERENCES academico.Ventas(Id),MotivoNoVenta nvarchar(200) NULL,
 ActualizadoEn datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
 CONSTRAINT CK_ResultadosVisita_VentaMotivo CHECK((VentaId IS NOT NULL AND MotivoNoVenta IS NULL) OR (VentaId IS NULL AND MotivoNoVenta IS NOT NULL AND LEN(LTRIM(RTRIM(MotivoNoVenta)))>0)));
CREATE UNIQUE INDEX UX_Resultado_Agenda ON academico.ResultadosVisita(AgendaId) WHERE AgendaId IS NOT NULL;
CREATE INDEX IX_Resultado_RutaFecha ON academico.ResultadosVisita(RutaId,FechaHora,ClienteId);
CREATE TABLE academico.ReglasDescuento(
 Id int IDENTITY PRIMARY KEY,ProductoId int NOT NULL REFERENCES academico.Productos(Id),
 CantidadMinima int NOT NULL CHECK(CantidadMinima>0),HistorialMinimo decimal(18,3) NOT NULL CHECK(HistorialMinimo>=0),
 PorcentajeMaximo decimal(5,2) NOT NULL CHECK(PorcentajeMaximo>0 AND PorcentajeMaximo<=100),
 PermitePromocion bit NOT NULL,Desde date NOT NULL,Hasta date NOT NULL,Descripcion nvarchar(200) NOT NULL,
 Activa bit NOT NULL DEFAULT 1,ActualizadoEn datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),CHECK(Hasta>=Desde),
 UNIQUE(ProductoId,CantidadMinima,Desde));
CREATE TABLE academico.Cotizaciones(
 Numero nvarchar(40) PRIMARY KEY,ClienteId int NOT NULL REFERENCES academico.Clientes(Id),
 RutaId int NOT NULL REFERENCES academico.Rutas(Id),VendedorId int NOT NULL REFERENCES academico.Vendedores(Id),
 Fecha date NOT NULL,VigenteHasta date NOT NULL,Estado nvarchar(20) NOT NULL CHECK(Estado IN(N''PENDIENTE'',N''APROBADA'',N''RECHAZADA'')),
 PedidoId int NULL REFERENCES academico.Pedidos(Id),AprobadoPor nvarchar(100) NULL,
 ActualizadoEn datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),CHECK(VigenteHasta>=Fecha),
 CHECK(PedidoId IS NULL OR Estado=N''APROBADA''));
CREATE INDEX IX_Cotizaciones_RutaCliente ON academico.Cotizaciones(RutaId,ClienteId,Fecha);
CREATE TABLE academico.CotizacionDetalle(
 Cotizacion nvarchar(40) NOT NULL REFERENCES academico.Cotizaciones(Numero),
 ProductoId int NOT NULL REFERENCES academico.Productos(Id),Cantidad int NOT NULL CHECK(Cantidad>0),
 Unidad nvarchar(20) NOT NULL DEFAULT N''UN'',PrecioUnitario decimal(18,2) NOT NULL CHECK(PrecioUnitario>0),
 DescuentoSolicitado decimal(5,2) NOT NULL CHECK(DescuentoSolicitado BETWEEN 0 AND 100),
 DescuentoAprobado decimal(5,2) NULL CHECK(DescuentoAprobado BETWEEN 0 AND 100),
 PromocionId int NULL REFERENCES academico.Promociones(Id),PRIMARY KEY(Cotizacion,ProductoId));
CREATE TABLE academico.Cobros(
 Numero nvarchar(40) PRIMARY KEY,ClienteId int NOT NULL REFERENCES academico.Clientes(Id),
 RutaId int NOT NULL REFERENCES academico.Rutas(Id),VendedorId int NOT NULL REFERENCES academico.Vendedores(Id),
 Fecha date NOT NULL,Monto decimal(18,2) NOT NULL CHECK(Monto>0),Metodo nvarchar(20) NOT NULL,
 Referencia nvarchar(100) NULL,ActualizadoEn datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
 CHECK(Metodo IN(N''EFECTIVO'',N''TRANSFERENCIA'')));
CREATE INDEX IX_Cobros_RutaFecha ON academico.Cobros(RutaId,Fecha,ClienteId);
CREATE TABLE academico.CobroAplicaciones(
 Recibo nvarchar(40) NOT NULL REFERENCES academico.Cobros(Numero),
 Factura nvarchar(40) NOT NULL REFERENCES academico.CarteraDocumentos(Numero),
 Monto decimal(18,2) NOT NULL CHECK(Monto>0),PRIMARY KEY(Recibo,Factura));
');
  INSERT dbo.__AcademicMigrations(Version,Nombre) VALUES(28,N'028_consultas_comerciales');
 END;
 IF NOT EXISTS(SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'academico.ResultadosVisita') AND name=N'CK_ResultadosVisita_VentaMotivo')
 EXEC(N'ALTER TABLE academico.ResultadosVisita WITH CHECK ADD CONSTRAINT CK_ResultadosVisita_VentaMotivo CHECK((VentaId IS NOT NULL AND MotivoNoVenta IS NULL) OR (VentaId IS NULL AND MotivoNoVenta IS NOT NULL AND LEN(LTRIM(RTRIM(MotivoNoVenta)))>0))');

IF USER_ID(N'chatbot_web') IS NOT NULL BEGIN
GRANT SELECT ON OBJECT::academico.AgendaVisitas TO chatbot_web;
GRANT SELECT ON OBJECT::academico.ResultadosVisita TO chatbot_web;
GRANT SELECT ON OBJECT::academico.ReglasDescuento TO chatbot_web;
GRANT SELECT ON OBJECT::academico.Cotizaciones TO chatbot_web;
GRANT SELECT ON OBJECT::academico.CotizacionDetalle TO chatbot_web;
GRANT SELECT ON OBJECT::academico.Cobros TO chatbot_web;
GRANT SELECT ON OBJECT::academico.CobroAplicaciones TO chatbot_web;
GRANT SELECT ON OBJECT::academico.Vendedores TO chatbot_web;
GRANT SELECT ON OBJECT::academico.Pedidos TO chatbot_web;
GRANT SELECT ON OBJECT::academico.ChatProductos TO chatbot_web;
END;

IF USER_ID(N'chatbot_demo') IS NOT NULL BEGIN
GRANT SELECT ON OBJECT::academico.AgendaVisitas TO chatbot_demo;
GRANT SELECT ON OBJECT::academico.ResultadosVisita TO chatbot_demo;
GRANT SELECT ON OBJECT::academico.ReglasDescuento TO chatbot_demo;
GRANT SELECT ON OBJECT::academico.Cotizaciones TO chatbot_demo;
GRANT SELECT ON OBJECT::academico.CotizacionDetalle TO chatbot_demo;
GRANT SELECT ON OBJECT::academico.Cobros TO chatbot_demo;
GRANT SELECT ON OBJECT::academico.CobroAplicaciones TO chatbot_demo;
GRANT SELECT ON OBJECT::academico.Vendedores TO chatbot_demo;
GRANT SELECT ON OBJECT::academico.Pedidos TO chatbot_demo;
GRANT SELECT ON OBJECT::academico.ChatProductos TO chatbot_demo;
END;

 COMMIT;
 PRINT N'028_consultas_comerciales preparada. Datos ficticios; no se cambiaron cuentas ni conexiones.';
END TRY
BEGIN CATCH
 IF XACT_STATE()<>0 ROLLBACK;
 THROW;
END CATCH;
