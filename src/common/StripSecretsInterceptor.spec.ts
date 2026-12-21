import { stripSecrets } from './StripSecretsInterceptor';

describe('stripSecrets', () => {
  it('elimina api_key_hash de un objeto', () => {
    expect(stripSecrets({ id: 'd1', api_key_hash: 'abc', name: 'x' })).toEqual({
      id: 'd1',
      name: 'x',
    });
  });

  it('elimina el campo en arreglos y en relaciones anidadas', () => {
    const input = [
      {
        id: 'e1',
        device: { id: 'd1', api_key_hash: 'abc', profile: { id: 'u1' } },
      },
      { id: 'e2', device: null },
    ];
    expect(stripSecrets(input)).toEqual([
      { id: 'e1', device: { id: 'd1', profile: { id: 'u1' } } },
      { id: 'e2', device: null },
    ]);
  });

  it('no toca la clave en claro entregada una sola vez (api_key)', () => {
    expect(
      stripSecrets({ device_id: 'd1', api_key: 'secreto-en-claro' }),
    ).toEqual({ device_id: 'd1', api_key: 'secreto-en-claro' });
  });

  it('conserva primitivos, nulos y fechas', () => {
    const d = new Date('2026-01-01T00:00:00Z');
    expect(stripSecrets(null)).toBeNull();
    expect(stripSecrets('texto')).toBe('texto');
    expect(stripSecrets(42)).toBe(42);
    expect(stripSecrets({ at: d })).toEqual({ at: d });
  });
});
