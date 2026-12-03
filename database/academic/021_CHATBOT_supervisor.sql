/* Ejecutar en CHATBOT de la replica academica, con permisos de administrador.
   Agrega SUPERVISOR (3). No crea cuentas ni cambia permisos de cuentas existentes. */
SET NOCOUNT ON;
SET XACT_ABORT ON;
IF DB_NAME()<>N'CHATBOT' OR NOT EXISTS(
    SELECT 1 FROM sys.extended_properties WHERE class=0 AND name=N'Entorno'
    AND CONVERT(nvarchar(128),value) IN
        (N'DEMOSTRACION LOCAL - DATOS FICTICIOS',N'DEMOSTRACION AZURE - DATOS FICTICIOS'))
    THROW 54100,N'Selecciona CHATBOT de la replica academica marcada como ficticia.',1;
IF @@TRANCOUNT<>0 THROW 54101,N'Ejecuta sin una transaccion abierta.',1;
DECLARE @IdentityOn bit=0;
BEGIN TRY
    BEGIN TRANSACTION;
    DECLARE @Lock int;
    EXEC @Lock=sys.sp_getapplock @Resource=N'chatbot-supervisor-role',
        @LockMode=N'Exclusive',@LockOwner=N'Transaction',@LockTimeout=10000;
    IF @Lock<0 THROW 54102,N'Otra operacion de roles esta en curso.',1;
    IF EXISTS(SELECT 1 FROM dbo.TBL_ROLES WHERE ID_ROL=3 AND Nombre<>N'SUPERVISOR')
       OR EXISTS(SELECT 1 FROM dbo.TBL_ROLES WHERE Nombre=N'SUPERVISOR' AND ID_ROL<>3)
        THROW 54103,N'El ID o nombre del supervisor ya esta ocupado. No se modificaron roles.',1;
    IF NOT EXISTS(SELECT 1 FROM dbo.TBL_ROLES WHERE ID_ROL=3)
    BEGIN
        SET IDENTITY_INSERT dbo.TBL_ROLES ON;
        SET @IdentityOn=1;
        INSERT dbo.TBL_ROLES(ID_ROL,Nombre,Descripcion,Estado_Rol)
        VALUES(3,N'SUPERVISOR',N'Consulta de reportes de su ruta; sin altas de clientes ni ventas.',1);
        SET IDENTITY_INSERT dbo.TBL_ROLES OFF;
        SET @IdentityOn=0;
    END;
    COMMIT;
    SELECT ID_ROL,Nombre,Estado_Rol FROM dbo.TBL_ROLES WHERE ID_ROL IN(1,2,3) ORDER BY ID_ROL;
END TRY
BEGIN CATCH
    IF XACT_STATE()<>0 ROLLBACK;
    IF @IdentityOn=1 SET IDENTITY_INSERT dbo.TBL_ROLES OFF;
    THROW;
END CATCH;
