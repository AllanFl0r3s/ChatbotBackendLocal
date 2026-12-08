import { BadRequestException, ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { clientInput, clientLocation, ClientsService } from './clients.service';

describe('Alta de clientes por ruta', () => {
  const input = { nombre: ' Pulpería Prueba ', zona: ' Colonia Prueba ', requestId: 'bce3f126-19d5-4447-8012-6f82ed4eb686' };
  const access = { resolve: jest.fn() }, db = { query: jest.fn() };
  let service: ClientsService;
  beforeEach(() => { jest.resetAllMocks(); access.resolve.mockResolvedValue('S01'); service = new ClientsService(access as any, db as any); });

  it('limpia espacios y rechaza códigos, rutas o identidades proporcionadas por el cliente', () => {
    expect(clientInput(input)).toEqual({ ...input, nombre: 'Pulpería Prueba', zona: 'Colonia Prueba' });
    for (const extra of [{ ruta: 'S02' }, { code: 'CLI-001' }, { userId: 1 }])
      expect(() => clientInput({ ...input, ...extra })).toThrow(BadRequestException);
  });
  it.each([null, [], {}, { ...input, nombre: '  ' }, { ...input, zona: 'ab' },
    { ...input, nombre: 'a'.repeat(151) }, { ...input, zona: 'a'.repeat(81) },
    { ...input, requestId: 'incorrecto' }, { ...input, nombre: 'a\nb' }])('rechaza datos inválidos sin escribir %p', async raw => {
    await expect(service.create(2, raw)).rejects.toBeInstanceOf(BadRequestException);
    expect(db.query).not.toHaveBeenCalled();
  });
  it('no escribe cuando se revoca la ruta', async () => {
    access.resolve.mockRejectedValue(new ForbiddenException());
    await expect(service.create(2, input)).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.query).not.toHaveBeenCalled();
  });
  it('usa parámetros SQL y la ruta actual del servidor', async () => {
    const created = { code: 'CLI-051', route: 'S01' };
    db.query.mockResolvedValue([created]);
    expect(await service.create(2, input)).toEqual({ ...created, location: null });
    expect(access.resolve).toHaveBeenCalledWith(2);
    expect(db.query.mock.calls[0][1]).toEqual([2, 'S01', 'Pulpería Prueba', 'Colonia Prueba', input.requestId, null, null, null]);
  });
  it.each([{latitude: 91, longitude: 0}, {latitude: 0, longitude: -181}, {latitude: '15', longitude: -88},
    {latitude: null, longitude: 0}, {latitude: NaN, longitude: 0}, {latitude: 0, longitude: Infinity},
    {latitude: 0}, [], 'texto', {latitude: 0, longitude: 0, accuracy: -1},
    {latitude: 0, longitude: 0, accuracy: 10000001}, {latitude: 0, longitude: 0, ruta: 'S02'}])(
    'rechaza ubicación manipulada antes de escribir %p', async location => {
      await expect(service.create(2, { ...input, location })).rejects.toBeInstanceOf(BadRequestException);
      expect(db.query).not.toHaveBeenCalled();
    });
  it('acepta coordenadas cero y normaliza la precisión que se guarda en SQL', async () => {
    expect(clientLocation({latitude: 0, longitude: 0})).toEqual({latitude: 0, longitude: 0});
    const location = {latitude: 15.50012345, longitude: -88.03012345, accuracy: 7.123};
    db.query.mockResolvedValue([{code: 'CLI-051', route: 'S01', latitude: 15.500123, longitude: -88.030123, accuracy: 7.12}]);
    const saved = await service.create(2, {...input, location});
    expect(saved.location).toMatchObject({latitude: 15.500123, longitude: -88.030123, accuracy: 7.12});
    expect(db.query.mock.calls[0][1].slice(-3)).toEqual([15.500123, -88.030123, 7.12]);
  });
  it('distingue duplicados de fallos SQL sin exponer detalles internos', async () => {
    db.query.mockRejectedValue({ driverError: { number: 53010 } });
    await expect(service.create(2, input)).rejects.toBeInstanceOf(ConflictException);
    db.query.mockRejectedValue(new Error('secret SQL details'));
    await expect(service.create(2, input)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
