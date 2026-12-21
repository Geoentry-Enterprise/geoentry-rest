-- =====================================================================
-- GeoEntry - Row Level Security
-- EJECUTAR SOLO DESPUES de:
--   1) REST desplegado con el cliente service_role (ver commit del REST)
--   2) Edge con SUPABASE_KEY = service_role key en Railway
--
-- Quien accede directamente a Supabase con sesion de usuario (anon key):
--   - Frontend web : household_members, alerts (select/update), ai_inference_logs (select),
--                    + realtime sobre alerts
--   - App movil    : profiles (select / insert / update de su propia fila)
-- Todo lo demas pasa por REST/Edge con service_role (ignora RLS).
-- =====================================================================

-- Funcion auxiliar: hogares a los que pertenece el usuario logueado.
-- SECURITY DEFINER evita la recursion infinita al usarla dentro de una politica
-- de la misma tabla household_members.
create or replace function public.user_household_ids()
returns setof uuid
language sql stable security definer
set search_path = public
as $$
  select household_id from public.household_members where profile_id = auth.uid()
$$;

-- ---------------------------------------------------------------------
-- 1) Activar RLS en todas las tablas
--    (sin politicas = nadie con anon/authenticated puede acceder)
-- ---------------------------------------------------------------------
alter table public.profiles            enable row level security;
alter table public.locations           enable row level security;
alter table public.devices             enable row level security;
alter table public.proximity_events    enable row level security;
alter table public.sensors             enable row level security;
alter table public.households          enable row level security;
alter table public.household_members   enable row level security;
alter table public.alerts              enable row level security;
alter table public.ai_inference_logs   enable row level security;
alter table public.user_feedback_loops enable row level security;

-- ---------------------------------------------------------------------
-- 2) Politicas
-- ---------------------------------------------------------------------

-- profiles: cada usuario solo ve/crea/edita SU fila (app movil)
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated using (id = auth.uid());

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check (id = auth.uid());

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- household_members: ver miembros de MIS hogares (frontend web)
drop policy if exists "hm_select_my_households" on public.household_members;
create policy "hm_select_my_households" on public.household_members
  for select to authenticated
  using (profile_id = auth.uid() or household_id in (select public.user_household_ids()));

-- alerts: ver y marcar como leidas las alertas de MIS hogares (frontend web)
drop policy if exists "alerts_select_my_households" on public.alerts;
create policy "alerts_select_my_households" on public.alerts
  for select to authenticated
  using (household_id in (select public.user_household_ids()));

drop policy if exists "alerts_update_my_households" on public.alerts;
create policy "alerts_update_my_households" on public.alerts
  for update to authenticated
  using (household_id in (select public.user_household_ids()))
  with check (household_id in (select public.user_household_ids()));

-- ai_inference_logs: ver solo MIS registros (frontend web)
drop policy if exists "ai_logs_select_own" on public.ai_inference_logs;
create policy "ai_logs_select_own" on public.ai_inference_logs
  for select to authenticated using (user_id = auth.uid());

-- locations, devices, sensors, proximity_events, households, user_feedback_loops:
-- SIN politicas a proposito -> solo accesibles via REST/Edge (service_role).

-- ---------------------------------------------------------------------
-- 3) Realtime para alertas (el frontend se suscribe a INSERT en alerts)
-- ---------------------------------------------------------------------
do $$ begin
  alter publication supabase_realtime add table public.alerts;
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- ROLLBACK de emergencia (si algo deja de funcionar), ejecutar:
--   alter table public.<tabla> disable row level security;
-- ---------------------------------------------------------------------
