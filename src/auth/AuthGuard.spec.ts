import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from './AuthGuard';
import { IS_PUBLIC_KEY } from './Public';

const DEMO = 'user-demo';
const MARIA = 'user-maria';
const ADMIN = 'user-admin';

// Base de datos en memoria para los mocks de Supabase
const db: Record<string, Record<string, Record<string, unknown>>> = {};
const getUser = jest.fn();

jest.mock('../supabase/supabase-client', () => {
  const builder = (table: string) => {
    const filters: Record<string, unknown> = {};
    const b: any = {
      select: () => b,
      eq: (col: string, val: unknown) => {
        filters[col] = val;
        return b;
      },
      maybeSingle: () => {
        const rows = Object.values(db[table] ?? {});
        const row = rows.find((r) =>
          Object.entries(filters).every(([k, v]) => r[k] === v),
        );
        return Promise.resolve({ data: row ?? null, error: null });
      },
    };
    return b;
  };
  return {
    supabase: { from: (t: string) => builder(t) },
    supabaseAnon: { auth: { getUser: (t: string) => getUser(t) } },
  };
});

const tokens: Record<string, { id: string; email: string } | null> = {
  't-demo': { id: DEMO, email: 'demo@geoentry.app' },
  't-maria': { id: MARIA, email: 'maria@geoentry.app' },
  't-admin': { id: ADMIN, email: 'admin@geoentry.app' },
};

function ctx(req: Record<string, unknown>, isPublic = false): ExecutionContext {
  class Ctl {}
  const handler = function handler() {};
  if (isPublic) Reflect.defineMetadata(IS_PUBLIC_KEY, true, handler);
  return {
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => handler,
    getClass: () => Ctl,
  } as unknown as ExecutionContext;
}

function req(
  method: string,
  path: string,
  opts: { token?: string; params?: object; body?: object } = {},
) {
  return {
    method,
    path,
    originalUrl: path,
    headers: opts.token ? { authorization: `Bearer ${opts.token}` } : {},
    params: opts.params ?? {},
    body: opts.body ?? {},
  };
}

describe('AuthGuard', () => {
  let guard: AuthGuard;

  beforeEach(() => {
    process.env.AUTH_ENFORCED = 'true';
    guard = new AuthGuard(new Reflector());
    getUser.mockReset();
    getUser.mockImplementation((t: string) =>
      tokens[t]
        ? Promise.resolve({ data: { user: tokens[t] }, error: null })
        : Promise.resolve({ data: { user: null }, error: { message: 'bad' } }),
    );
    db.profiles = {
      [DEMO]: { id: DEMO, role: 'USER' },
      [MARIA]: { id: MARIA, role: 'USER' },
      [ADMIN]: { id: ADMIN, role: 'ADMIN' },
    };
    db.sensors = {
      s1: { id: 's1', user_id: DEMO },
      s2: { id: 's2', user_id: MARIA },
    };
    db.devices = { d1: { id: 'd1', profile_id: DEMO } };
    db.locations = { l1: { id: 'l1', profile_id: DEMO } };
    db.household_members = {
      m1: { household_id: 'h1', profile_id: DEMO, role: 'OWNER' },
      m2: { household_id: 'h1', profile_id: MARIA, role: 'GUEST' },
    };
  });

  afterAll(() => {
    delete process.env.AUTH_ENFORCED;
  });

  const run = (r: ReturnType<typeof req>, isPublic = false) =>
    guard.canActivate(ctx(r, isPublic));
  const sensorsOf = (userId: string, token?: string) =>
    req('GET', '/api/sensors/user/' + userId, { token, params: { userId } });

  describe('autenticación', () => {
    it('permite rutas @Public sin token', async () => {
      await expect(run(req('GET', '/api/health'), true)).resolves.toBe(true);
    });

    it('rechaza sin token (401)', async () => {
      await expect(run(sensorsOf(DEMO))).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('rechaza un token inválido (401)', async () => {
      await expect(run(sensorsOf(DEMO, 'basura'))).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('cachea el token: consulta a Supabase una sola vez', async () => {
      await run(sensorsOf(DEMO, 't-demo'));
      await run(sensorsOf(DEMO, 't-demo'));
      expect(getUser).toHaveBeenCalledTimes(1);
    });
  });

  describe('autorización (anti-IDOR)', () => {
    it('permite acceder a los recursos propios', async () => {
      await expect(run(sensorsOf(DEMO, 't-demo'))).resolves.toBe(true);
    });

    it('bloquea el userId de otra persona', async () => {
      await expect(run(sensorsOf(MARIA, 't-demo'))).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('bloquea los listados globales a usuarios normales', async () => {
      for (const p of [
        '/api/users',
        '/api/devices',
        '/api/locations',
        '/api/sensors',
        '/api/proximity-events',
      ]) {
        await expect(
          run(req('GET', p, { token: 't-demo' })),
        ).rejects.toBeInstanceOf(ForbiddenException);
      }
    });

    it('un administrador puede listar y accede a todo', async () => {
      await expect(
        run(req('GET', '/api/users', { token: 't-admin' })),
      ).resolves.toBe(true);
      await expect(
        run(
          req('DELETE', '/api/sensors/s1', {
            token: 't-admin',
            params: { id: 's1' },
          }),
        ),
      ).resolves.toBe(true);
    });

    it('sensor por :id: propio sí, ajeno no, inexistente pasa al 404 del controlador', async () => {
      const del = (id: string) =>
        req('DELETE', '/api/sensors/' + id, {
          token: 't-demo',
          params: { id },
        });
      await expect(run(del('s1'))).resolves.toBe(true);
      await expect(run(del('s2'))).rejects.toBeInstanceOf(ForbiddenException);
      await expect(run(del('nope'))).resolves.toBe(true);
    });

    it('perfil: solo el propio y solo el propio correo', async () => {
      const user = (id: string) =>
        req('GET', '/api/users/' + id, { token: 't-demo', params: { id } });
      const email = (e: string) =>
        req('GET', '/api/users/email/' + e, {
          token: 't-demo',
          params: { email: e },
        });
      await expect(run(user(DEMO))).resolves.toBe(true);
      await expect(run(user(MARIA))).rejects.toBeInstanceOf(ForbiddenException);
      await expect(run(email('maria@geoentry.app'))).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      await expect(run(email('DEMO@geoentry.app'))).resolves.toBe(true);
    });

    it('no deja crear recursos a nombre de otro (user_id / profile_id / id)', async () => {
      const post = (path: string, body: object) =>
        req('POST', path, { token: 't-maria', body });
      await expect(
        run(post('/api/locations', { profile_id: DEMO })),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        run(post('/api/sensors', { user_id: DEMO })),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        run(post('/api/users', { id: DEMO })),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('no deja falsificar eventos sobre dispositivos o ubicaciones ajenos', async () => {
      const ev = (token: string, body: object) =>
        req('POST', '/api/proximity-events', { token, body });
      await expect(
        run(ev('t-maria', { device_id: 'd1' })),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        run(ev('t-maria', { home_location_id: 'l1' })),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        run(ev('t-demo', { device_id: 'd1', home_location_id: 'l1' })),
      ).resolves.toBe(true);
    });

    it('consultas cruzadas por dispositivo/ubicación respetan al dueño', async () => {
      await expect(
        run(
          req('GET', '/api/proximity-events/device/d1', {
            token: 't-maria',
            params: { deviceId: 'd1' },
          }),
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        run(
          req('GET', '/api/proximity-events/location/l1', {
            token: 't-demo',
            params: { locationId: 'l1' },
          }),
        ),
      ).resolves.toBe(true);
    });

    it('API key de dispositivo: solo su dueño puede generarla', async () => {
      const issue = (token: string) =>
        req('POST', '/api/devices/d1/api-key', {
          token,
          params: { id: 'd1' },
        });
      await expect(run(issue('t-demo'))).resolves.toBe(true);
      await expect(run(issue('t-maria'))).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('hogares: solo el OWNER agrega miembros', async () => {
      const add = (token: string) =>
        req('POST', '/api/households/h1/members', {
          token,
          params: { id: 'h1' },
        });
      await expect(run(add('t-demo'))).resolves.toBe(true);
      await expect(run(add('t-maria'))).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });
  });

  describe('modo sombra (AUTH_ENFORCED != true)', () => {
    beforeEach(() => {
      delete process.env.AUTH_ENFORCED;
    });

    it('no bloquea, aunque falte el token o el recurso sea ajeno', async () => {
      await expect(run(sensorsOf(DEMO))).resolves.toBe(true);
      await expect(run(sensorsOf(MARIA, 't-demo'))).resolves.toBe(true);
    });
  });
});
