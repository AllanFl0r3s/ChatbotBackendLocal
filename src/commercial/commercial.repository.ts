import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { CommercialContext } from './commercial.core';
import { addDays } from '../suggestions/suggestions.core';
@Injectable()
export class CommercialRepository {
  constructor(
    @InjectDataSource('prodConnection')
    private readonly db: DataSource,
  ) {}
  private async query(sql: string, params: unknown[]) {
    try {
      return await this.db.query(sql, params);
    } catch {
      throw new ServiceUnavailableException(
        'No fue posible consultar los datos. Revisa la conexión y las migraciones 028 y 029.',
      );
    }
  }
  private allowed = `Allowed AS (
    SELECT c.Id,c.Codigo,c.Nombre FROM academico.Clientes c WHERE c.Activo=1
    AND EXISTS(SELECT 1 FROM academico.ClienteRuta cr JOIN academico.Rutas r ON r.Id=cr.RutaId
      WHERE cr.ClienteId=c.Id AND r.Activa=1 AND (@0=N'ALL' OR r.Codigo=@0)
      AND cr.Desde<=CAST(@7 AS date) AND (cr.Hasta IS NULL OR cr.Hasta>=CAST(@7 AS date))))`;
  async clients(route: string, term: string, today: string, page: number) {
    return this.query(
      `WITH ${this.allowed}, Matches AS (
      SELECT Codigo AS code,Nombre AS name,COUNT(*) OVER() AS total,
      ROW_NUMBER() OVER(ORDER BY CASE WHEN Codigo=@1 THEN 0 ELSE 1 END,Nombre,Codigo) AS rn FROM Allowed
      WHERE @1=N'' OR Codigo=@1 OR CHARINDEX(@1,Nombre COLLATE Latin1_General_100_CI_AI)>0)
      SELECT code,name,total FROM Matches WHERE rn>@2 AND rn<=@3 ORDER BY rn`,
      [route, term, page * 5, page * 5 + 5, null, null, null, today],
    );
  }
  async results(ctx: CommercialContext, today: string) {
    const a = ctx.action!,
      from = ctx.from ?? today,
      to = ctx.to ?? today;
    const params = [
      ctx.route,
      ctx.client?.code ?? '',
      from,
      to,
      ctx.days ?? 30,
      ctx.document ?? '',
      ctx.module === 'quotes'
        ? (ctx.from ?? addDays(today, -180))
        : addDays(today, -180),
      today,
    ];
    let sql = '',
      order = '1';
    if (ctx.module === 'wallet') {
      const wallet = `FROM academico.CarteraDocumentos d JOIN Allowed c ON c.Id=d.ClienteId
        WHERE d.Emision<=CAST(@7 AS date)`;
      const docs = `SELECT d.Numero AS Factura,c.Codigo AS Codigo,c.Nombre AS Cliente,
        d.Monto AS Monto,d.Pagado AS Pagado,d.Monto-d.Pagado AS Saldo,
        CONVERT(varchar(10),d.Vencimiento,23) AS Vencimiento,
        CASE WHEN d.Vencimiento<CAST(@7 AS date) THEN N'Vencido' ELSE N'No vencido' END AS Estado,
        CASE WHEN d.Vencimiento<CAST(@7 AS date) THEN DATEDIFF(day,d.Vencimiento,CAST(@7 AS date)) ELSE 0 END AS [Días de atraso] `;
      if (a === 1) {
        sql = `SELECT c.Codigo AS Codigo,c.Nombre AS Cliente,COALESCE(SUM(d.Monto-d.Pagado),0) AS Saldo,
        COALESCE(SUM(CASE WHEN d.Vencimiento<CAST(@7 AS date) THEN d.Monto-d.Pagado ELSE 0 END),0) AS Vencido
        FROM Allowed c LEFT JOIN academico.CarteraDocumentos d ON d.ClienteId=c.Id AND d.Emision<=CAST(@7 AS date)
        WHERE c.Codigo=@1 GROUP BY c.Codigo,c.Nombre`;
        order = 'Codigo';
      }
      if ([2, 3, 5, 8].includes(a)) {
        sql =
          docs +
          wallet +
          (a === 5 ? ' AND d.Numero=@5' : ' AND d.Monto>d.Pagado') +
          ([2, 3].includes(a) ? ' AND c.Codigo=@1' : '') +
          (a === 2 ? ' AND d.Vencimiento<CAST(@7 AS date)' : '') +
          ([3, 8].includes(a)
            ? ' AND d.Vencimiento BETWEEN CAST(@2 AS date) AND CAST(@3 AS date)'
            : '');
        order = 'Vencimiento,Factura';
      }
      if ([4, 6].includes(a)) {
        sql = `SELECT c.Codigo AS Codigo,c.Nombre AS Cliente,SUM(d.Monto-d.Pagado) AS Vencido,
        COUNT(*) AS Facturas ${wallet} AND d.Monto>d.Pagado AND d.Vencimiento<CAST(@7 AS date)
        GROUP BY c.Codigo,c.Nombre`;
        order = a === 6 ? 'Vencido DESC,Codigo' : 'Codigo';
      }
      if (a === 7) {
        sql = `SELECT COALESCE(SUM(d.Monto-d.Pagado),0) AS [Saldo pendiente],
        COALESCE(SUM(CASE WHEN d.Vencimiento<CAST(@7 AS date) THEN d.Monto-d.Pagado ELSE 0 END),0) AS [Saldo vencido],
        COALESCE(SUM(CASE WHEN d.Vencimiento BETWEEN CAST(@7 AS date) AND DATEADD(day,7,CAST(@7 AS date)) THEN d.Monto-d.Pagado ELSE 0 END),0) AS [Vence de hoy a 7 días],
        COUNT(*) AS Facturas ${wallet} AND d.Monto>d.Pagado`;
        order = '[Saldo pendiente]';
      }
    }
    if (ctx.module === 'visits') {
      const agenda = `FROM academico.AgendaVisitas g JOIN Allowed c ON c.Id=g.ClienteId
        JOIN academico.Rutas r ON r.Id=g.RutaId WHERE (@0=N'ALL' OR r.Codigo=@0)
        AND g.Fecha BETWEEN CAST(@2 AS date) AND CAST(@3 AS date)`;
      const visits = `FROM academico.ResultadosVisita v JOIN Allowed c ON c.Id=v.ClienteId
        JOIN academico.Rutas r ON r.Id=v.RutaId WHERE (@0=N'ALL' OR r.Codigo=@0)
        AND CONVERT(date,DATEADD(hour,-6,v.FechaHora))<=CAST(@7 AS date)`;
      if ([1, 3].includes(a)) {
        sql =
          `SELECT c.Codigo AS Codigo,c.Nombre AS Cliente,r.Codigo AS Ruta,
        CONVERT(varchar(10),g.Fecha,23) AS Fecha,
        CASE WHEN EXISTS(SELECT 1 FROM academico.ResultadosVisita v WHERE v.AgendaId=g.Id) THEN N'Visitado' ELSE N'Pendiente' END AS Estado
        ${agenda}` +
          (a === 3
            ? ' AND NOT EXISTS(SELECT 1 FROM academico.ResultadosVisita v WHERE v.AgendaId=g.Id)'
            : '');
        order = 'Fecha,Ruta,Codigo';
      }
      if ([2, 5, 7].includes(a)) {
        sql =
          `SELECT c.Codigo AS Codigo,c.Nombre AS Cliente,r.Codigo AS Ruta,
        CONVERT(varchar(19),DATEADD(hour,-6,v.FechaHora),120) AS Fecha,
        CASE WHEN v.VentaId IS NULL THEN N'Sin venta' ELSE N'Con venta' END AS Resultado,v.MotivoNoVenta AS Motivo
        ${visits}` +
          ([2, 5].includes(a)
            ? ' AND CONVERT(date,DATEADD(hour,-6,v.FechaHora)) BETWEEN CAST(@2 AS date) AND CAST(@3 AS date)'
            : ' AND c.Codigo=@1') +
          ([5, 7].includes(a) ? ' AND v.VentaId IS NULL' : '');
        order = 'Fecha DESC,Ruta,Codigo';
      }
      if ([4, 6].includes(a)) {
        sql =
          `SELECT c.Codigo AS Codigo,c.Nombre AS Cliente,
        CONVERT(varchar(19),DATEADD(hour,-6,MAX(v.FechaHora)),120) AS [Última visita confirmada],
        CASE WHEN MAX(v.FechaHora) IS NULL THEN NULL ELSE DATEDIFF(day,CONVERT(date,DATEADD(hour,-6,MAX(v.FechaHora))),CAST(@7 AS date)) END AS [Días sin visita]
        FROM Allowed c LEFT JOIN academico.ResultadosVisita v ON v.ClienteId=c.Id AND v.RutaId IN
        (SELECT Id FROM academico.Rutas WHERE @0=N'ALL' OR Codigo=@0)
        AND CONVERT(date,DATEADD(hour,-6,v.FechaHora))<=CAST(@7 AS date)
        WHERE (@1=N'' OR c.Codigo=@1) GROUP BY c.Codigo,c.Nombre` +
          (a === 6
            ? ' HAVING MAX(v.FechaHora) IS NULL OR CONVERT(date,DATEADD(hour,-6,MAX(v.FechaHora)))<DATEADD(day,-@4,CAST(@7 AS date))'
            : '');
        order = 'Codigo';
      }
      if (a === 8) {
        sql = `SELECT COUNT(*) AS Programadas,
        COALESCE(SUM(CASE WHEN v.Id IS NOT NULL THEN 1 ELSE 0 END),0) AS Visitadas,
        COUNT(*)-COUNT(v.Id) AS Pendientes
        FROM academico.AgendaVisitas g JOIN Allowed c ON c.Id=g.ClienteId JOIN academico.Rutas r ON r.Id=g.RutaId
        LEFT JOIN academico.ResultadosVisita v ON v.AgendaId=g.Id
        WHERE (@0=N'ALL' OR r.Codigo=@0) AND g.Fecha BETWEEN CAST(@2 AS date) AND CAST(@3 AS date)`;
        order = 'Programadas';
      }
    }
    const quotes = `FROM academico.Cotizaciones q JOIN Allowed c ON c.Id=q.ClienteId
      JOIN academico.Rutas r ON r.Id=q.RutaId WHERE (@0=N'ALL' OR r.Codigo=@0) AND q.Fecha<=CAST(@7 AS date)`;
    if (ctx.module === 'quotes') {
      if ([1, 2, 4, 5].includes(a)) {
        sql =
          `SELECT q.Numero AS Cotizacion,c.Codigo AS Codigo,c.Nombre AS Cliente,r.Codigo AS Ruta,
        CONVERT(varchar(10),q.Fecha,23) AS Fecha,q.Estado,
        CONVERT(varchar(10),q.VigenteHasta,23) AS Vigencia,q.PedidoId AS Pedido,
        CONVERT(varchar(19),q.ActualizadoEn,126)+N'Z' AS [Actualización del registro] ${quotes}` +
          ([1, 4].includes(a) ? " AND q.Estado=N'PENDIENTE'" : '') +
          (a === 2 ? ' AND c.Codigo=@1' : '') +
          (a === 5 ? " AND q.PedidoId IS NULL AND q.Estado<>N'RECHAZADA'" : '');
        order = 'Fecha DESC,Cotizacion';
      }
      if ([6, 7].includes(a)) {
        sql = `SELECT p.CodigoS4 AS Producto,p.Nombre AS Descripcion,
        rd.CantidadMinima AS [Cantidad mínima UN],rd.HistorialMinimo AS [Historial mínimo UN],
        COALESCE(h.Unidades,0) AS [Compras del período UN],rd.PorcentajeMaximo AS [Descuento máximo %],
        CASE WHEN COALESCE(h.Unidades,0)>=rd.HistorialMinimo THEN N'Cumple historial; requiere cantidad mínima y aprobación' ELSE N'No cumple historial' END AS Elegibilidad,
        CASE WHEN rd.PermitePromocion=1 THEN N'Sí, sujeto a condiciones de la promoción' ELSE N'No acumulable' END AS [Con promoción],
        rd.Descripcion AS Regla
        FROM academico.ReglasDescuento rd JOIN academico.ChatProductos p ON p.Id=rd.ProductoId
        LEFT JOIN (SELECT sku,SUM(Quantity) AS Unidades FROM History WHERE ClientCode=@1 GROUP BY sku) h ON h.sku=p.CodigoS4
        WHERE rd.Activa=1 AND rd.Desde<=CAST(@7 AS date) AND rd.Hasta>=CAST(@7 AS date) AND p.Activo=1`;
        order = 'Producto,[Cantidad mínima UN]';
      }
      if ([3, 8, 11].includes(a)) {
        sql = `SELECT q.Numero AS Cotizacion,c.Nombre AS Cliente,p.CodigoS4 AS Producto,p.Nombre AS Descripcion,
        d.Cantidad,d.Unidad,d.PrecioUnitario AS Precio,d.DescuentoSolicitado AS [Descuento solicitado %],d.DescuentoAprobado AS [Descuento aprobado %],
        rd.PorcentajeMaximo AS [Descuento máximo permitido %],
        CASE WHEN rd.Id IS NULL THEN N'No cumple cantidad/historial o no hay regla vigente'
          WHEN d.DescuentoSolicitado>rd.PorcentajeMaximo THEN N'Descuento solicitado supera la regla'
          WHEN d.PromocionId IS NOT NULL AND rd.PermitePromocion=0 THEN N'No acumulable con promoción'
          ELSE N'Puede solicitarse; requiere aprobación' END AS Elegibilidad,
        CASE WHEN rd.Id IS NULL THEN N'Sin regla aplicable' WHEN rd.PermitePromocion=0 THEN N'No acumulable con promociones' ELSE N'Combinable si la promoción vigente lo permite' END AS Compatibilidad,
        q.Estado,CONVERT(varchar(19),q.ActualizadoEn,126)+N'Z' AS [Actualización del registro]
        FROM academico.Cotizaciones q JOIN Allowed c ON c.Id=q.ClienteId JOIN academico.Rutas r ON r.Id=q.RutaId
        JOIN academico.CotizacionDetalle d ON d.Cotizacion=q.Numero JOIN academico.ChatProductos p ON p.Id=d.ProductoId
        OUTER APPLY(SELECT TOP(1) policy.* FROM academico.ReglasDescuento policy
          WHERE policy.ProductoId=d.ProductoId AND policy.Activa=1 AND policy.Desde<=CAST(@7 AS date) AND policy.Hasta>=CAST(@7 AS date)
          AND d.Cantidad>=policy.CantidadMinima AND policy.HistorialMinimo<=COALESCE((SELECT SUM(h.Quantity) FROM History h WHERE h.ClientCode=c.Codigo AND h.sku=p.CodigoS4),0)
          ORDER BY policy.PorcentajeMaximo DESC,policy.Id) rd
        WHERE (@0=N'ALL' OR r.Codigo=@0) AND q.Numero=@5 AND q.Fecha<=CAST(@7 AS date)`;
        order = 'Cotizacion,Producto';
      }
      if ([9, 10].includes(a)) {
        sql = `SELECT q.Numero AS Cotizacion,c.Nombre AS Cliente,q.Estado,
        SUM(CAST(d.Cantidad*d.PrecioUnitario AS decimal(18,2))) AS [Total sin descuento],
        SUM(CAST(ROUND(d.Cantidad*d.PrecioUnitario*d.DescuentoSolicitado/100,2) AS decimal(18,2))) AS [Ahorro solicitado],
        SUM(CAST(d.Cantidad*d.PrecioUnitario-ROUND(d.Cantidad*d.PrecioUnitario*d.DescuentoSolicitado/100,2) AS decimal(18,2))) AS [Total proyectado],
        CASE WHEN q.Estado=N'APROBADA' AND COUNT(d.DescuentoAprobado)=COUNT(*) THEN
          SUM(CAST(d.Cantidad*d.PrecioUnitario-ROUND(d.Cantidad*d.PrecioUnitario*d.DescuentoAprobado/100,2) AS decimal(18,2))) END AS [Total aprobado]
        FROM academico.Cotizaciones q JOIN Allowed c ON c.Id=q.ClienteId JOIN academico.Rutas r ON r.Id=q.RutaId
        JOIN academico.CotizacionDetalle d ON d.Cotizacion=q.Numero
        WHERE (@0=N'ALL' OR r.Codigo=@0) AND q.Numero=@5 AND q.Fecha<=CAST(@7 AS date)
        GROUP BY q.Numero,c.Nombre,q.Estado`;
        order = 'Cotizacion';
      }
    }
    if (ctx.module === 'collections') {
      const cobros = `FROM academico.Cobros b JOIN Allowed c ON c.Id=b.ClienteId JOIN academico.Rutas r ON r.Id=b.RutaId
        JOIN academico.Vendedores v ON v.Id=b.VendedorId WHERE (@0=N'ALL' OR r.Codigo=@0) AND b.Fecha<=CAST(@7 AS date)`;
      if ([1, 5].includes(a)) {
        sql =
          `SELECT ${a === 5 ? 'v.Codigo AS Vendedor,v.Nombre AS Nombre,' : ''}COUNT(*) AS Recibos,COALESCE(SUM(b.Monto),0) AS [Total cobrado]
        ${cobros} AND b.Fecha BETWEEN CAST(@2 AS date) AND CAST(@3 AS date)` +
          (a === 5 ? ' GROUP BY v.Codigo,v.Nombre' : '');
        order = a === 5 ? '[Total cobrado] DESC,Vendedor' : '[Total cobrado]';
      }
      if ([2, 3].includes(a)) {
        sql =
          `SELECT b.Numero AS Recibo,c.Nombre AS Cliente,v.Codigo AS Vendedor,
        CONVERT(varchar(10),b.Fecha,23) AS Fecha,b.Monto,b.Metodo,b.Referencia,CONVERT(varchar(19),b.ActualizadoEn,126)+N'Z' AS [Actualización del registro]
        ${cobros}` +
          (a === 2
            ? ' AND c.Codigo=@1 AND b.Fecha BETWEEN CAST(@2 AS date) AND CAST(@3 AS date)'
            : ' AND b.Numero=@5');
        order = 'Fecha DESC,Recibo';
      }
      if (a === 4) {
        sql = `SELECT b.Numero AS Recibo,c.Nombre AS Cliente,x.Factura,x.Monto AS [Monto aplicado],
        f.Monto-f.Pagado AS [Saldo actual de factura]
        FROM academico.Cobros b JOIN Allowed c ON c.Id=b.ClienteId JOIN academico.Rutas r ON r.Id=b.RutaId
        JOIN academico.CobroAplicaciones x ON x.Recibo=b.Numero JOIN academico.CarteraDocumentos f ON f.Numero=x.Factura AND f.ClienteId=b.ClienteId
        WHERE (@0=N'ALL' OR r.Codigo=@0) AND b.Numero=@5 AND b.Fecha<=CAST(@7 AS date)`;
        order = 'Factura';
      }
    }
    if (!sql) throw new Error('Consulta comercial no definida.');
    const history = `History AS (SELECT DISTINCT PurchaseId,ClientCode,sku,Quantity FROM dbo.VWchatbot_HISTORIAL_COMPRAS
      WHERE (@0=N'ALL' OR Route=@0) AND PurchaseDate BETWEEN CAST(@6 AS date) AND CAST(@10 AS date))`;
    const paged = `WITH ${this.allowed}, ${history}, Results AS (${sql}), Ranked AS (
      SELECT *,COUNT(*) OVER() AS _total,ROW_NUMBER() OVER(ORDER BY ${order}) AS _rn FROM Results)
      SELECT * FROM Ranked WHERE _rn>@8 AND _rn<=@9 ORDER BY _rn`;
    return this.query(paged, [
      ...params,
      (ctx.page ?? 0) * 5,
      (ctx.page ?? 0) * 5 + 5,
      ctx.module === 'quotes' ? (ctx.to ?? today) : today,
    ]);
  }
}
