-- Privacidad: retención de datos de ubicación.
-- El historial de eventos de proximidad (dónde estuvo una persona y cuándo) es dato personal
-- sensible: se conserva 90 días y luego se elimina automáticamente.

create or replace function public.purge_old_proximity_events(retention_days integer default 90)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted_count integer;
begin
  delete from public.proximity_events
  where created_at < now() - make_interval(days => retention_days);
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

-- Solo el servidor (service_role) y el cron pueden ejecutarla; nunca los clientes.
revoke all on function public.purge_old_proximity_events(integer) from public, anon, authenticated;

-- Programar la limpieza diaria (03:17 UTC) si pg_cron está disponible en el proyecto.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule(
      'purge-proximity-events',
      '17 3 * * *',
      $job$select public.purge_old_proximity_events(90)$job$
    );
  else
    raise notice 'pg_cron no disponible: ejecuta public.purge_old_proximity_events() desde un cron externo.';
  end if;
end;
$$;
