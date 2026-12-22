import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller';
import { AppService } from './app.service';

const mockLimit = jest.fn();
jest.mock('./supabase/supabase-client', () => ({
  supabase: {
    from: () => ({
      select: () => ({ limit: (...a: unknown[]) => mockLimit(...a) }),
    }),
  },
}));

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService],
    }).compile();
    appController = app.get<AppController>(AppController);
    mockLimit.mockReset();
  });

  it('root responde con el saludo del servicio', () => {
    expect(appController.getHello()).toBe('Hello World!');
  });

  it('health: OK cuando la base de datos responde', async () => {
    mockLimit.mockResolvedValue({ error: null });
    const res = await appController.getHealth();
    expect(res.status).toBe('OK');
    expect(res.database).toBe('Supabase connected');
    expect(typeof res.dbLatencyMs).toBe('number');
  });

  it('health: DEGRADED cuando la base de datos falla', async () => {
    mockLimit.mockResolvedValue({ error: { message: 'boom' } });
    const res = await appController.getHealth();
    expect(res.status).toBe('DEGRADED');
    expect(res.database).toBe('Supabase unreachable');
  });
});
