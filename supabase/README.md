# Migraciones de base de datos (Supabase)

Las migraciones viven aquí, versionadas con el código. **Nunca** cambies el esquema a mano en el panel:
crea un archivo nuevo en `migrations/` con la hora actual (`AAAAMMDDHHMMSS_descripcion.sql`).

| Migración | Qué hace |
|---|---|
| `20261221120000_initial_schema` | Tablas, enums, índices, triggers y creación automática de perfil |
| `20261221120100_row_level_security` | RLS y políticas |
| `20261221120200_device_api_keys` | `devices.api_key_hash` para autenticar al ESP32 |
| `20261221120300_privacy_retention` | Borra eventos de ubicación de más de 90 días (pg_cron diario) |

## Proyecto que ya existe (el actual)
Las dos primeras ya están aplicadas. Pega en **SQL Editor** solo las nuevas (`device_api_keys` y `privacy_retention`).

## Proyecto nuevo, desde cero
Con la CLI de Supabase:

```bash
supabase link --project-ref <ref>
supabase db push
```

o pega los archivos en orden en el SQL Editor.

## Registrar las ya aplicadas en el proyecto actual (opcional, para usar `db push` después)
```bash
supabase migration repair --status applied 20261221120000 20261221120100
```
