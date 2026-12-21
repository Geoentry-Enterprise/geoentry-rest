import { createHash } from 'crypto';
import { NotFoundException } from '@nestjs/common';
import { DeviceService } from './DeviceService';

const updates: Array<{ payload: Record<string, unknown>; id: unknown }> = [];
let existing: Record<string, unknown> | null = { id: 'd1', profile_id: 'u1' };
let updateError: { message: string } | null = null;

jest.mock('../../supabase/supabase-client', () => ({
  supabase: {
    from: () => {
      const b: any = {
        select: () => b,
        eq: (_col: string, val: unknown) => {
          b._id = val;
          return b;
        },
        single: () =>
          Promise.resolve(
            existing
              ? { data: existing, error: null }
              : { data: null, error: { message: 'not found' } },
          ),
        update: (payload: Record<string, unknown>) => {
          b._payload = payload;
          return b;
        },
        // `await supabase.from().update().eq()` resuelve aquí
        then: (resolve: (v: unknown) => void) => {
          updates.push({ payload: b._payload, id: b._id });
          resolve({ error: updateError });
        },
      };
      return b;
    },
  },
}));

describe('DeviceService.issueApiKey', () => {
  const service = new DeviceService();

  beforeEach(() => {
    updates.length = 0;
    existing = { id: 'd1', profile_id: 'u1' };
    updateError = null;
  });

  it('devuelve una clave y guarda SOLO su hash SHA-256', async () => {
    const res = await service.issueApiKey('d1');

    expect(res.device_id).toBe('d1');
    expect(res.api_key.length).toBeGreaterThanOrEqual(40);
    expect(updates).toHaveLength(1);
    expect(updates[0].id).toBe('d1');
    const stored = updates[0].payload.api_key_hash as string;
    expect(stored).toBe(createHash('sha256').update(res.api_key).digest('hex'));
    expect(JSON.stringify(updates[0].payload)).not.toContain(res.api_key);
  });

  it('cada llamada rota la clave (la anterior deja de coincidir)', async () => {
    const a = await service.issueApiKey('d1');
    const b = await service.issueApiKey('d1');
    expect(a.api_key).not.toBe(b.api_key);
    expect(updates[0].payload.api_key_hash).not.toBe(
      updates[1].payload.api_key_hash,
    );
  });

  it('404 si el dispositivo no existe y no escribe nada', async () => {
    existing = null;
    await expect(service.issueApiKey('nope')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(updates).toHaveLength(0);
  });

  it('propaga el error si no se puede guardar el hash', async () => {
    updateError = { message: 'db down' };
    await expect(service.issueApiKey('d1')).rejects.toThrow(/db down/);
  });
});
