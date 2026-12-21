import { ForbiddenException } from '@nestjs/common';
import { UserController } from './ProfileController';

jest.mock('../../supabase/supabase-client', () => ({
  supabase: {},
  supabaseAdmin: {},
}));

describe('UserController - escalada de privilegios', () => {
  const service = {
    createUser: jest.fn().mockResolvedValue({ id: 'u1' }),
    updateUser: jest.fn().mockResolvedValue({ id: 'u1' }),
  };
  const controller = new UserController(service as any);
  const asUser = { user: { id: 'u1', isAdmin: false } };
  const asAdmin = { user: { id: 'a1', isAdmin: true } };
  const anonymous = {};

  beforeEach(() => jest.clearAllMocks());

  describe('PUT /users/:id', () => {
    it('un usuario normal NO puede cambiarse el rol (ni a ADMIN ni a nada)', async () => {
      await expect(
        controller.updateUser('u1', { role: 'ADMIN' } as any, asUser),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        controller.updateUser('u1', { role: 'USER' } as any, asUser),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(service.updateUser).not.toHaveBeenCalled();
    });

    it('sin sesión tampoco puede asignar roles', async () => {
      await expect(
        controller.updateUser('u1', { role: 'ADMIN' } as any, anonymous),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('un usuario normal sí puede editar sus demás datos', async () => {
      await controller.updateUser('u1', { full_name: 'Nuevo' } as any, asUser);
      expect(service.updateUser).toHaveBeenCalledWith(
        'u1',
        expect.objectContaining({ full_name: 'Nuevo' }),
      );
      const sent = service.updateUser.mock.calls[0][1];
      expect(sent.role).toBeUndefined();
    });

    it('un administrador sí puede cambiar roles', async () => {
      await controller.updateUser('u1', { role: 'ADMIN' } as any, asAdmin);
      expect(service.updateUser).toHaveBeenCalledWith(
        'u1',
        expect.objectContaining({ role: 'ADMIN' }),
      );
    });
  });

  describe('POST /users', () => {
    const body = (role?: string) =>
      ({ id: 'u1', full_name: 'X', email: 'x@x.com', role }) as any;

    it('no permite crearse como ADMIN', async () => {
      await expect(
        controller.createUser(body('ADMIN'), asUser),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        controller.createUser(body('ADMIN'), anonymous),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(service.createUser).not.toHaveBeenCalled();
    });

    it('permite rol USER o sin rol', async () => {
      await controller.createUser(body('USER'), asUser);
      await controller.createUser(body(undefined), asUser);
      expect(service.createUser).toHaveBeenCalledTimes(2);
    });

    it('un administrador puede crear otros administradores', async () => {
      await controller.createUser(body('ADMIN'), asAdmin);
      expect(service.createUser).toHaveBeenCalledTimes(1);
    });
  });
});
