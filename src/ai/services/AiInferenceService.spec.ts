import { of, throwError } from 'rxjs';
import { AiInferenceService } from './AiInferenceService';

const inserted: Array<Record<string, unknown>> = [];

jest.mock('../../supabase/supabase-client', () => {
  const builder = () => {
    const b: any = {
      select: () => b,
      eq: () => b,
      order: () => b,
      limit: () => b,
      insert: (row: Record<string, unknown>) => {
        inserted.push(row);
        return Promise.resolve({ error: null });
      },
      then: (resolve: (v: unknown) => void) =>
        resolve({ data: [], error: null }),
    };
    return b;
  };
  return { supabase: { from: () => builder() } };
});

const snapshot = {
  time: '19:30',
  isWeekend: false,
  userHabitsSummary: 'x',
  currentLocationName: 'Casa',
};

function make(env: Record<string, string>, post: jest.Mock) {
  const config = { get: (k: string) => env[k] } as any;
  return new AiInferenceService({ post } as any, config);
}

describe('AiInferenceService', () => {
  beforeEach(() => {
    inserted.length = 0;
  });

  it('proveedor openai: envía la clave, parsea la respuesta y guarda el registro', async () => {
    const post = jest.fn().mockReturnValue(
      of({
        data: {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  confidence: 0.92,
                  actions: [
                    { deviceId: 's1', targetState: true, reason: 'noche' },
                  ],
                }),
              },
            },
          ],
        },
      }),
    );
    const svc = make(
      {
        AI_PROVIDER: 'openai',
        AI_API_URL: 'https://api.test/v1/chat/completions',
        AI_API_KEY: 'sk-test',
        AI_MODEL_NAME: 'm1',
      },
      post,
    );

    const res = await svc.evaluateProximityEvent('u1', 'e1', snapshot, [
      { id: 's1', name: 'Luz', type: 'smart_light', isActive: false },
    ]);

    expect(res?.confidence).toBe(0.92);
    expect(res?.actions).toEqual([
      { deviceId: 's1', targetState: true, reason: 'noche' },
    ]);
    const [url, body, opts] = post.mock.calls[0];
    expect(url).toBe('https://api.test/v1/chat/completions');
    expect(body.model).toBe('m1');
    expect(opts.headers.Authorization).toBe('Bearer sk-test');
    expect(opts.timeout).toBe(30000);
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({
      user_id: 'u1',
      proximity_event_id: 'e1',
      ai_confidence: 0.92,
    });
  });

  it('proveedor ollama (por defecto): usa /api/generate', async () => {
    const post = jest
      .fn()
      .mockReturnValue(
        of({ data: { response: '{"confidence":0.8,"actions":[]}' } }),
      );
    const res = await make({}, post).evaluateProximityEvent(
      'u1',
      'e1',
      snapshot,
      [],
    );
    expect(res).toEqual({ confidence: 0.8, actions: [] });
    expect(post.mock.calls[0][0]).toContain('/api/generate');
    expect(post.mock.calls[0][1].prompt).toContain('Casa');
  });

  it('respuesta inválida del modelo: devuelve null y no guarda nada', async () => {
    const post = jest
      .fn()
      .mockReturnValue(of({ data: { response: 'lo siento, no puedo' } }));
    const res = await make({}, post).evaluateProximityEvent(
      'u1',
      'e1',
      snapshot,
      [],
    );
    expect(res).toBeNull();
    expect(inserted).toHaveLength(0);
  });

  it('error de red / timeout: devuelve null sin lanzar', async () => {
    const post = jest
      .fn()
      .mockReturnValue(
        throwError(() => new Error('timeout of 30000ms exceeded')),
      );
    await expect(
      make({}, post).evaluateProximityEvent('u1', 'e1', snapshot, []),
    ).resolves.toBeNull();
    expect(inserted).toHaveLength(0);
  });
});
