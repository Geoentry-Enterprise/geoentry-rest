import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHash } from 'crypto';
import { supabase, supabaseAnon } from '../supabase/supabase-client';
import { IS_PUBLIC_KEY } from './Public';

export interface AuthUser {
  id: string;
  email: string | null;
  isAdmin: boolean;
}

/** Forma mínima de la petición Express que usa el guard. */
export interface GuardRequest {
  method: string;
  url: string;
  originalUrl?: string;
  path?: string;
  headers?: Record<string, string | string[] | undefined>;
  params?: Record<string, string | undefined>;
  body?: Record<string, unknown>;
  user?: AuthUser;
}

/** Recurso -> tabla y columna que identifica al dueño. */
type OwnedTable = 'devices' | 'locations' | 'sensors' | 'proximity_events';
const OWNERSHIP: Record<string, { table: OwnedTable; ownerColumn: string }> = {
  devices: { table: 'devices', ownerColumn: 'profile_id' },
  locations: { table: 'locations', ownerColumn: 'profile_id' },
  sensors: { table: 'sensors', ownerColumn: 'user_id' },
  'proximity-events': { table: 'proximity_events', ownerColumn: 'user_id' },
};

const CACHE_TTL_MS = 60_000;

/**
 * Guard global.
 *  1. Valida el JWT de Supabase (Authorization: Bearer <access_token>).
 *  2. Comprueba que el usuario solo toque SUS recursos (anti-IDOR).
 *
 * AUTH_ENFORCED=true  -> rechaza con 401/403.
 * AUTH_ENFORCED!=true -> "modo sombra": no bloquea, solo registra en logs lo
 *                        que habría bloqueado. Sirve para probar sin romper clientes.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  private readonly logger = new Logger(AuthGuard.name);
  private readonly cache = new Map<
    string,
    { user: AuthUser; expires: number }
  >();

  constructor(private readonly reflector: Reflector) {}

  private get enforced(): boolean {
    return process.env.AUTH_ENFORCED === 'true';
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<GuardRequest>();
    const where = `${req.method} ${req.originalUrl ?? req.url}`;

    try {
      const user = await this.authenticate(req);
      req.user = user;
      await this.authorize(req, user);
      return true;
    } catch (err) {
      if (this.enforced) throw err;
      this.logger.warn(
        `[SOMBRA] ${where} habría sido rechazada: ${(err as Error).message}`,
      );
      return true;
    }
  }

  // ---------------------------------------------------------------- autenticación
  private async authenticate(req: GuardRequest): Promise<AuthUser> {
    const rawHeader = req.headers?.authorization;
    const header = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    if (!header || !header.startsWith('Bearer ')) {
      throw new UnauthorizedException(
        'Falta el token (Authorization: Bearer ...)',
      );
    }
    const token = header.slice(7).trim();
    const key = createHash('sha256').update(token).digest('hex');

    const hit = this.cache.get(key);
    if (hit && hit.expires > Date.now()) return hit.user;

    const { data, error } = await supabaseAnon.auth.getUser(token);
    if (error || !data?.user) {
      throw new UnauthorizedException('Token inválido o expirado');
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', data.user.id)
      .maybeSingle();

    const user: AuthUser = {
      id: data.user.id,
      email: data.user.email ?? null,
      isAdmin: profile?.role === 'ADMIN',
    };

    if (this.cache.size > 500) this.cache.clear();
    this.cache.set(key, { user, expires: Date.now() + CACHE_TTL_MS });
    return user;
  }

  // ---------------------------------------------------------------- autorización
  private async authorize(req: GuardRequest, user: AuthUser): Promise<void> {
    if (user.isAdmin) return;

    const segments = String(req.path ?? req.url)
      .split('?')[0]
      .split('/')
      .filter(Boolean);
    const apiIdx = segments.indexOf('api');
    const resource = segments[apiIdx + 1];
    const params: Record<string, string | undefined> = req.params ?? {};
    const body = (req.body ?? {}) as Record<string, string | undefined>;
    const method = req.method;

    const deny = (msg: string): never => {
      throw new ForbiddenException(msg);
    };

    // Listados globales (GET /api/devices, /api/users, ...) -> solo administradores
    const isCollectionRoot = segments.length === apiIdx + 2;
    if (method === 'GET' && isCollectionRoot && resource !== undefined) {
      deny('Listado global reservado a administradores');
    }

    // /users
    if (resource === 'users') {
      if (params.id && params.id !== user.id)
        deny('Solo puedes acceder a tu propio perfil');
      if (
        params.email &&
        String(params.email).toLowerCase() !== (user.email ?? '').toLowerCase()
      ) {
        deny('Solo puedes consultar tu propio correo');
      }
      if (method === 'POST' && body.id && body.id !== user.id) {
        deny('Solo puedes crear tu propio perfil');
      }
    }

    // /.../user/:userId/...
    if (params.userId && params.userId !== user.id)
      deny('userId no coincide con el usuario autenticado');

    // Campos de propiedad en el cuerpo
    for (const field of ['user_id', 'profile_id']) {
      if (body[field] && body[field] !== user.id)
        deny(`${field} no coincide con el usuario autenticado`);
    }

    // Recursos por :id -> consultar al dueño en la base de datos
    if (params.id && OWNERSHIP[resource]) {
      await this.assertOwner(resource, params.id, user.id);
    }

    // Referencias cruzadas
    if (params.deviceId)
      await this.assertOwner('devices', params.deviceId, user.id);
    if (params.locationId)
      await this.assertOwner('locations', params.locationId, user.id);
    if (body.device_id)
      await this.assertOwner('devices', body.device_id, user.id);
    if (body.home_location_id)
      await this.assertOwner('locations', body.home_location_id, user.id);

    // Hogares: solo el OWNER puede agregar miembros
    if (resource === 'households' && params.id) {
      const { data } = await supabase
        .from('household_members')
        .select('role')
        .eq('household_id', params.id)
        .eq('profile_id', user.id)
        .maybeSingle();
      if (data?.role !== 'OWNER')
        deny('Solo el propietario del hogar puede gestionar miembros');
    }
  }

  private async assertOwner(
    resource: string,
    id: string,
    userId: string,
  ): Promise<void> {
    const rule = OWNERSHIP[resource];
    if (!rule) return;
    const { data } = (await supabase
      .from(rule.table)
      .select(rule.ownerColumn)
      .eq('id', id)
      .maybeSingle()) as { data: Record<string, unknown> | null };
    // Si no existe, dejamos que el controlador responda 404.
    if (!data) return;
    if (data[rule.ownerColumn] !== userId) {
      throw new ForbiddenException(
        `No eres el dueño de este recurso (${resource})`,
      );
    }
  }
}
