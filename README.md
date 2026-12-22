# GeoEntry REST API

Backend principal de GeoEntry (NestJS 11 + Supabase). Lo consumen el frontend web y la app móvil.
Gestiona usuarios, ubicaciones, dispositivos, sensores y eventos de proximidad, y decide con IA qué
sensores del hogar encender cuando alguien llega.

```
Frontend / App móvil ──► REST API (este repo) ──► Supabase (Postgres + Auth)
                              │
                              └──► IA (Ollama o API compatible con OpenAI)
ESP32 ──► Edge API (geoentry-edge) ──► Supabase
```

## Requisitos
Node 22, npm y un proyecto de Supabase con las migraciones de `supabase/migrations` aplicadas (ver `supabase/README.md`).

## Variables de entorno
Copia `.env.example` a `.env`. Las principales:

| Variable | Descripción |
|---|---|
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Proyecto de Supabase. **La `service_role` solo vive en el servidor.** |
| `AUTH_ENFORCED` | `true` exige token y comprueba propiedad (producción). Otro valor = *modo sombra*: no bloquea, solo registra `[SOMBRA]` en el log. |
| `ALLOWED_ORIGINS` | Orígenes de navegador permitidos por CORS, separados por comas. En producción, vacío = se bloquea todo origen de navegador. |
| `AI_PROVIDER` | `ollama` (por defecto) o `openai` (Groq, OpenRouter, Gemini…). Ver `.env.example`. |
| `PORT`, `NODE_ENV`, `PUBLIC_URL` | Servidor y logs de arranque. |

## Ejecutar
```bash
npm ci
npm run start:dev     # desarrollo con recarga
npm run build && npm run start:prod
```
Swagger: `/swagger-ui`. Salud: `GET /api/health` (comprueba la base de datos).

## Pruebas y calidad
```bash
npm test              # jest (61 tests: guard de autenticación, privacidad, IA, dispositivos…)
npm run lint:ci       # eslint sin auto-corregir (0 errores; los warnings son deuda de tipos)
npm run build
```
El CI (`.github/workflows/ci.yml`) ejecuta lint, build y tests en cada push y PR a `main`/`develop`.

## Modelo de seguridad
- **Autenticación:** cada petición lleva `Authorization: Bearer <access_token de Supabase>`. Solo `/api/health` y `/api` son públicas.
- **Autorización (anti-IDOR):** el guard global (`src/auth/AuthGuard.ts`) comprueba que `userId`, `profile_id`, `device_id`, `home_location_id` y los `:id` de cada recurso pertenezcan al usuario del token. Los listados globales son solo para administradores.
- **Roles:** solo un administrador puede asignar o cambiar `role`.
- **Secretos:** el interceptor `StripSecretsInterceptor` elimina `api_key_hash` de toda respuesta.
- **Dispositivos IoT:** `POST /api/devices/:id/api-key` (solo el dueño) emite la clave que usa el ESP32 contra el edge. Se muestra una vez; en la base solo se guarda su hash SHA-256.
- **Red:** `helmet`, límite de 120 peticiones/min (5/min en exportar/borrar cuenta) y CORS por lista.
- **IA:** nunca recibe ni acciona cerraduras, solo puede tocar sensores del propio usuario, y su salida se valida antes de aplicarse.

## Privacidad
- `DELETE /api/users/:id` elimina la cuenta de Supabase Auth y, en cascada, todos sus datos.
- `GET /api/users/:id/export` devuelve todos sus datos en JSON.
- El historial de eventos de ubicación se borra a los 90 días (`supabase/migrations/…privacy_retention.sql`).

## Despliegue (Railway)
Build `npm run build`, start `npm run start:prod`. Variables en el panel de Railway; nunca en el repositorio.
Antes de poner `AUTH_ENFORCED=true`, despliega frontend y app móvil con el envío de token y revisa en los
logs que no aparezcan líneas `[SOMBRA]` de usuarios legítimos.

## Flujo de ramas
`main` = producción · `develop` = integración · `feature/*` = cada cambio. Se fusiona con `--no-ff` y el CI debe pasar.
