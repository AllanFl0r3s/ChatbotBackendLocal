import { BadRequestException, ConflictException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { RouteAccessService } from '../route-access/route-access.service';

export interface ClientLocation { latitude: number; longitude: number; accuracy?: number; }
export interface NewClient { nombre: string; zona: string; requestId: string; location?: ClientLocation; }

export function clientLocation(raw: unknown): ClientLocation | undefined {
  if (raw == null) return undefined;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new BadRequestException('Ubicación inválida.');
  const point = raw as Record<string, unknown>;
  if (Object.keys(point).some(key => !['latitude', 'longitude', 'accuracy'].includes(key)))
    throw new BadRequestException('Ubicación inválida.');
  const valid = (value: unknown, min: number, max: number): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
  if (!valid(point.latitude, -90, 90) || !valid(point.longitude, -180, 180) ||
    (point.accuracy !== undefined && !valid(point.accuracy, 0, 10000000)))
    throw new BadRequestException('Revisa las coordenadas y la precisión de la ubicación.');
  return { latitude: Number(point.latitude.toFixed(6)), longitude: Number(point.longitude.toFixed(6)),
    ...(point.accuracy !== undefined ? { accuracy: Number((point.accuracy as number).toFixed(2)) } : {}) };
}

/** Valida también aquí para no depender de cómo se invoque el servicio. */
export function clientInput(raw: unknown): NewClient {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new BadRequestException('Revisa el nombre y la zona.');
  const data = raw as Record<string, unknown>;
  if (Object.keys(data).some(key => !['nombre', 'zona', 'requestId', 'location'].includes(key)))
    throw new BadRequestException('El código y la ruta los determina el servidor.');
  const clean = (key: string, max: number) => {
    const value = typeof data[key] === 'string' ? data[key].trim() : '';
    if (value.length < 3 || value.length > max || /[\x00-\x1f\x7f]/.test(value))
      throw new BadRequestException(`${key === 'nombre' ? 'El nombre' : 'La zona'} debe tener entre 3 y ${max} caracteres.`);
    return value;
  };
  if (typeof data.requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(data.requestId))
    throw new BadRequestException('La solicitud no es válida. Recarga la página.');
  const location = clientLocation(data.location);
  return { nombre: clean('nombre', 150), zona: clean('zona', 80), requestId: data.requestId, ...(location ? { location } : {}) };
}

@Injectable()
export class ClientsService {
  constructor(private readonly access: RouteAccessService,
    @InjectDataSource('prodConnection') private readonly db: DataSource) {}

  /** Consulta la asignación vigente; nunca acepta una ruta enviada por el navegador. */
  async context(userId: number) {
    const route = await this.access.resolve(userId);
    try {
      const rows = await this.db.query(`SELECT r.Codigo AS route, t.Municipio AS municipality,
        t.Departamento AS department FROM academico.Rutas r
        JOIN academico.RutaTerritorio t ON t.RutaId=r.Id
        WHERE r.Codigo=@0 AND r.Activa=1 AND t.Zona=N'NORTE' AND t.Departamento=N'Cortés'`, [route]);
      if (!rows[0]) throw new Error('Ruta no disponible');
      return rows[0];
    } catch { throw new ServiceUnavailableException('No fue posible cargar la ruta. Intenta de nuevo.'); }
  }

  /** Guarda cliente, zona y relaciones en una transacción SQL con código único. */
  async create(userId: number, raw: unknown) {
    const input = clientInput(raw);
    const route = await this.access.resolve(userId);
    try {
      const rows = await this.db.query(`EXEC academico.CrearCliente
        @UsuarioId=@0, @Ruta=@1, @Nombre=@2, @Zona=@3, @Solicitud=@4,
        @Latitud=@5, @Longitud=@6, @PrecisionMetros=@7`,
      [userId, route, input.nombre, input.zona, input.requestId,
        input.location?.latitude ?? null, input.location?.longitude ?? null, input.location?.accuracy ?? null]);
      if (!rows[0]) throw new Error('No se recibió confirmación');
      const { latitude, longitude, accuracy, locationSavedAt, ...client } = rows[0];
      return { ...client, location: latitude == null || longitude == null ? null : {
        latitude: Number(latitude), longitude: Number(longitude),
        ...(accuracy != null ? { accuracy: Number(accuracy) } : {}), savedAt: locationSavedAt,
      } };
    } catch (error) {
      const number = Number(error?.driverError?.number ?? error?.number);
      if (number === 53010) throw new ConflictException('Ya existe un cliente con ese nombre y zona en tu ruta.');
      if (number === 53011) throw new ConflictException('Esta solicitud ya se usó con otros datos. Recarga la página.');
      if (number === 53012 || number === 53312) throw new BadRequestException('Revisa los datos y la ubicación del cliente.');
      throw new ServiceUnavailableException('No fue posible confirmar el guardado. Intenta de nuevo con los mismos datos.');
    }
  }
}
