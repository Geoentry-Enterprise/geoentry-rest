import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** Marca una ruta como pública (sin token). Úsalo solo para health checks. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
