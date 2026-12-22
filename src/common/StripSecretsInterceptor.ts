import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

/** Campos que jamás deben salir en una respuesta HTTP. */
export const SECRET_FIELDS = new Set(['api_key_hash']);

export function stripSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripSecrets);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (!SECRET_FIELDS.has(k)) out[k] = stripSecrets(v);
    }
    return out;
  }
  return value;
}

/**
 * Red de seguridad global: aunque una consulta use select('*') y el esquema
 * añada columnas sensibles, nunca llegan al cliente.
 */
@Injectable()
export class StripSecretsInterceptor implements NestInterceptor {
  intercept(
    _context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    return next.handle().pipe(map(stripSecrets));
  }
}
