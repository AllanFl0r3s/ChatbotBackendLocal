import { BadRequestException, ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { saleInput, SalesService } from './sales.service';

describe('Registro de ventas de la ruta', () => {
  const input = { clientCode:'CLI-001',productCode:'PT990000006',quantity:3,unitPrice:'27.99',requestId:'6dd8d5cb-83ed-4e91-9d99-8b18931ff8e0' };
  const db={query:jest.fn()},access={resolve:jest.fn()}; let service:SalesService;
  beforeEach(()=>{jest.resetAllMocks();access.resolve.mockResolvedValue('S01'); service=new SalesService(access as any,db as any);});
  it('conserva centavos exactos y normaliza dos decimales',()=>{
    expect(saleInput({...input,unitPrice:'0.10'}).unitPrice).toBe('0.10');
    expect(saleInput({...input,unitPrice:12.5}).unitPrice).toBe('12.50');
  });
  it.each([{quantity:0},{quantity:-1},{quantity:1.5},{quantity:100001},{quantity:'3'},
    {unitPrice:'0'},{unitPrice:'-1'},{unitPrice:'0.001'},{unitPrice:'1e2'},{unitPrice:'10000000'},
    {unitPrice:'NaN'},{route:'S02'},{userId:1},{date:'2026-01-01'},{requestId:'invalid'}])('rechaza datos inválidos %p',async changes=>{
    await expect(service.create(2,{...input,...changes})).rejects.toBeInstanceOf(BadRequestException);expect(db.query).not.toHaveBeenCalled();
  });
  it('no escribe cuando la ruta no está autorizada',async()=>{
    access.resolve.mockRejectedValue(new ForbiddenException());
    await expect(service.create(2,input)).rejects.toBeInstanceOf(ForbiddenException);expect(db.query).not.toHaveBeenCalled();
  });
  it('envía identidad y ruta del servidor con parámetros SQL',async()=>{
    db.query.mockResolvedValue([{id:55,total:'83.97'}]);
    expect((await service.create(2,input)).total).toBe('83.97');
    expect(db.query.mock.calls[0][1].slice(0,6)).toEqual([2,'S01','CLI-001','PT990000006',3,'27.99']);
  });
  it('distingue duplicados, permisos y errores SQL',async()=>{
    db.query.mockRejectedValue({driverError:{number:53212}});await expect(service.create(2,input)).rejects.toBeInstanceOf(ConflictException);
    db.query.mockRejectedValue({driverError:{number:53210}});await expect(service.create(2,input)).rejects.toBeInstanceOf(ForbiddenException);
    db.query.mockRejectedValue(new Error('Detalles privados'));await expect(service.create(2,input)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
  it('distingue falta de existencias de un error de conexión', async () => {
    db.query.mockRejectedValue({driverError:{number:53410}});
    try { await service.create(2,input); fail('Debió rechazar la venta'); }
    catch (error) {
      expect(error).toBeInstanceOf(ConflictException);
      expect(error.getResponse()).toMatchObject({code:'INSUFFICIENT_STOCK'});
    }
    db.query.mockRejectedValue({driverError:{number:53411}});
    await expect(service.create(2,input)).rejects.toBeInstanceOf(ConflictException);
  });
  it('incluye saldo y mínimo solo de la bodega configurada para ventas', async () => {
    db.query.mockImplementation((query: string) => {
      if (query.includes('VWchatbot_VENTA_BODEGA')) return [{code:'DEMO-CENTRAL',name:'Central'}];
      if (query.includes('VWchatbot_VENTA_INVENTARIO')) return [{code:'PT990000006',available:'12.000',minimum:'10.000',unitPrice:'27.99'}];
      return [{code:'CLI-001',name:'Cliente'}];
    });
    const options=await service.options(2);
    expect(options.warehouse.code).toBe('DEMO-CENTRAL');
    expect(options.products[0]).toMatchObject({available:12,minimum:10});
  });
});
