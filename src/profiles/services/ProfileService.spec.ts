import { NotFoundException } from '@nestjs/common';
import { UserService } from './ProfileService';

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {};
const deletedRows: Array<{ table: string; col: string; val: unknown }> = [];
const queried: Array<{ table: string; col: string; val: unknown }> = [];
const adminDeleteUser = jest.fn();

jest.mock('../../supabase/supabase-client', () => {
  const builder = (table: string) => {
    let filter: { col: string; val: unknown } | null = null;
    let op: 'select' | 'delete' = 'select';
    const rows = () =>
      (tables[table] ?? []).filter(
        (r) => !filter || r[filter.col] === filter.val,
      );
    const b: any = {
      select: () => b,
      delete: () => {
        op = 'delete';
        return b;
      },
      eq: (col: string, val: unknown) => {
        filter = { col, val };
        return b;
      },
      maybeSingle: () =>
        Promise.resolve({ data: rows()[0] ?? null, error: null }),
      then: (resolve: (v: unknown) => void) => {
        if (op === 'delete' && filter) {
          deletedRows.push({ table, ...filter });
          resolve({ error: null });
        } else {
          if (filter) queried.push({ table, ...filter });
          resolve({ data: rows(), error: null });
        }
      },
    };
    return b;
  };
  return {
    supabase: { from: (t: string) => builder(t) },
    supabaseAdmin: {
      auth: { admin: { deleteUser: (id: string) => adminDeleteUser(id) } },
    },
  };
});

describe('UserService - privacidad', () => {
  const service = new UserService();

  beforeEach(() => {
    adminDeleteUser.mockReset();
    deletedRows.length = 0;
    queried.length = 0;
    for (const k of Object.keys(tables)) delete tables[k];
  });

  describe('deleteUser', () => {
    it('borra la cuenta de Supabase Auth (cascada a todos sus datos)', async () => {
      adminDeleteUser.mockResolvedValue({ error: null });
      await service.deleteUser('u1');
      expect(adminDeleteUser).toHaveBeenCalledWith('u1');
      expect(deletedRows).toHaveLength(0); // la cascada lo hace la base de datos
    });

    it('limpia un perfil huérfano si no existe cuenta de acceso', async () => {
      adminDeleteUser.mockResolvedValue({ error: { message: 'not found' } });
      tables.profiles = [{ id: 'u1' }];
      await service.deleteUser('u1');
      expect(deletedRows).toEqual([
        { table: 'profiles', col: 'id', val: 'u1' },
      ]);
    });

    it('404 si no existe ni la cuenta ni el perfil', async () => {
      adminDeleteUser.mockResolvedValue({ error: { message: 'not found' } });
      await expect(service.deleteUser('nope')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('exportUserData', () => {
    it('reúne los datos del usuario consultando cada tabla por SU columna', async () => {
      tables.profiles = [{ id: 'u1', email: 'a@a.com' }, { id: 'u2' }];
      tables.devices = [
        { id: 'd1', profile_id: 'u1' },
        { id: 'd2', profile_id: 'u2' },
      ];
      tables.proximity_events = [{ id: 'e1', user_id: 'u1' }];

      const out = (await service.exportUserData('u1')) as any;

      expect(out.profile).toEqual({ id: 'u1', email: 'a@a.com' });
      expect(out.devices).toEqual([{ id: 'd1', profile_id: 'u1' }]); // sin el de u2
      expect(out.proximity_events).toHaveLength(1);
      expect(out.locations).toEqual([]);
      expect(typeof out.exported_at).toBe('string');
      expect(queried).toEqual(
        expect.arrayContaining([
          { table: 'devices', col: 'profile_id', val: 'u1' },
          { table: 'locations', col: 'profile_id', val: 'u1' },
          { table: 'sensors', col: 'user_id', val: 'u1' },
          { table: 'ai_inference_logs', col: 'user_id', val: 'u1' },
          { table: 'user_feedback_loops', col: 'user_id', val: 'u1' },
          { table: 'household_members', col: 'profile_id', val: 'u1' },
        ]),
      );
    });

    it('404 si el usuario no existe', async () => {
      await expect(service.exportUserData('nope')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });
});
