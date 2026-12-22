import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsIn, IsOptional } from 'class-validator';

/** Roles que se pueden asignar al invitar. OWNER no se asigna por invitación. */
export const INVITABLE_ROLES = ['FAMILY', 'GUEST'] as const;
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

export class InviteMemberDto {
  @ApiProperty({ example: 'familiar@correo.com' })
  @IsEmail()
  email: string;

  @ApiProperty({ enum: INVITABLE_ROLES, required: false, default: 'GUEST' })
  @IsOptional()
  @IsIn(INVITABLE_ROLES)
  role?: InvitableRole;
}
