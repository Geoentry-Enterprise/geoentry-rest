import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { InviteMemberDto } from './invite-member.dto';

const check = (o: object) => validate(plainToInstance(InviteMemberDto, o));

describe('InviteMemberDto', () => {
  it('acepta email válido con rol FAMILY o GUEST', async () => {
    expect(await check({ email: 'a@b.com', role: 'FAMILY' })).toHaveLength(0);
    expect(await check({ email: 'a@b.com' })).toHaveLength(0);
  });
  it('rechaza el rol OWNER y roles inventados', async () => {
    expect(await check({ email: 'a@b.com', role: 'OWNER' })).not.toHaveLength(
      0,
    );
    expect(await check({ email: 'a@b.com', role: 'X' })).not.toHaveLength(0);
  });
  it('rechaza emails inválidos', async () => {
    expect(await check({ email: 'no-es-email' })).not.toHaveLength(0);
    expect(await check({})).not.toHaveLength(0);
  });
});
