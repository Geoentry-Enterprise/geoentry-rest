-- =====================================================================
-- GeoEntry - esquema de base de datos para Supabase
-- Migración baseline: ya aplicada en el proyecto actual (ver supabase/README.md)
-- Generado a partir de geoentry-rest/src/types/supabase.ts
-- =====================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------
-- ENUMS
-- ---------------------------------------------------------------------
do $$ begin
  create type public.user_role            as enum ('USER', 'ADMIN');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.household_role       as enum ('OWNER', 'FAMILY', 'GUEST');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.alert_severity       as enum ('INFO', 'WARNING', 'CRITICAL');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.device_type_enum     as enum ('led_tv', 'smart_light', 'air_conditioner', 'coffee_maker', 'smart_lock');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.feedback_action_enum as enum ('APPROVED', 'IGNORED', 'MANUAL_OVERRIDE');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- TABLAS
-- ---------------------------------------------------------------------

-- Perfiles: 1 a 1 con auth.users (el id es el mismo que el del usuario de Auth)
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text not null,
  full_name   text not null,
  avatar_url  text,
  role        public.user_role default 'USER',
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);

-- Ubicaciones (casas / zonas de proximidad)
create table if not exists public.locations (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid references public.profiles(id) on delete cascade,
  name        text not null default '',
  address     text not null default '',
  latitude    double precision not null,
  longitude   double precision not null,
  radius      double precision not null default 100,   -- metros
  is_active   boolean not null default true,
  created_at  timestamptz default now()
);

-- Dispositivos (celular, pulsera inteligente, ESP32, etc.)
create table if not exists public.devices (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null,
  name        text not null,
  type        text not null,
  created_at  timestamptz default now(),
  constraint devices_user_id_fkey
    foreign key (profile_id) references public.profiles(id) on delete cascade
);

-- Eventos de proximidad (ENTER / EXIT)
create table if not exists public.proximity_events (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid,
  device_id            uuid,
  home_location_id     uuid not null,
  home_location_name   text not null,
  type                 text not null,                 -- 'ENTER' | 'EXIT'
  distance             double precision not null,
  latitude             double precision not null,
  longitude            double precision not null,
  created_at           timestamptz default now(),
  constraint fk_proximity_events_user
    foreign key (user_id) references public.profiles(id) on delete cascade,
  constraint fk_proximity_events_device
    foreign key (device_id) references public.devices(id) on delete set null,
  constraint fk_proximity_events_location
    foreign key (home_location_id) references public.locations(id) on delete cascade
);

-- Sensores / dispositivos inteligentes del hogar (TV, luz, AC, cafetera, cerradura)
-- OJO: la columna se llama "isActive" (camelCase, entre comillas) porque asi la usa el codigo
create table if not exists public.sensors (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null,
  name         text not null,
  sensor_type  public.device_type_enum not null,
  "isActive"   boolean not null default false,
  created_at   timestamptz default now(),
  updated_at   timestamptz default now(),
  constraint sensors_user_id_fkey
    foreign key (user_id) references public.profiles(id) on delete cascade
);

-- Hogares familiares
create table if not exists public.households (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  created_at  timestamptz default now()
);

create table if not exists public.household_members (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid,
  profile_id    uuid,
  role          public.household_role default 'FAMILY',
  created_at    timestamptz default now(),
  constraint household_members_household_id_fkey
    foreign key (household_id) references public.households(id) on delete cascade,
  constraint household_members_profile_id_fkey
    foreign key (profile_id) references public.profiles(id) on delete cascade
);

-- Alertas del hogar
create table if not exists public.alerts (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid,
  title         text not null,
  message       text not null,
  severity      public.alert_severity default 'INFO',
  is_read       boolean default false,
  created_at    timestamptz default now(),
  constraint alerts_household_id_fkey
    foreign key (household_id) references public.households(id) on delete cascade
);

-- Registro de inferencias de la IA (Ollama)
create table if not exists public.ai_inference_logs (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null,
  proximity_event_id   uuid,
  raw_prompt           text not null,
  context_snapshot     jsonb not null,
  ai_response          jsonb not null,
  ai_confidence        double precision,
  created_at           timestamptz default now(),
  constraint ai_inference_logs_user_id_fkey
    foreign key (user_id) references public.profiles(id) on delete cascade,
  constraint ai_inference_logs_proximity_event_id_fkey
    foreign key (proximity_event_id) references public.proximity_events(id) on delete set null
);

-- Retroalimentacion del usuario sobre las decisiones de la IA
create table if not exists public.user_feedback_loops (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null,
  inference_log_id  uuid not null,
  feedback_action   public.feedback_action_enum not null,
  override_details  jsonb,
  created_at        timestamptz default now(),
  constraint user_feedback_loops_user_id_fkey
    foreign key (user_id) references public.profiles(id) on delete cascade,
  constraint user_feedback_loops_inference_log_id_fkey
    foreign key (inference_log_id) references public.ai_inference_logs(id) on delete cascade
);

-- ---------------------------------------------------------------------
-- INDICES
-- ---------------------------------------------------------------------
create index if not exists idx_locations_profile        on public.locations(profile_id);
create index if not exists idx_devices_profile          on public.devices(profile_id);
create index if not exists idx_sensors_user             on public.sensors(user_id);
create index if not exists idx_prox_user                on public.proximity_events(user_id);
create index if not exists idx_prox_device              on public.proximity_events(device_id);
create index if not exists idx_prox_location            on public.proximity_events(home_location_id);
create index if not exists idx_prox_created             on public.proximity_events(created_at desc);
create index if not exists idx_hm_profile               on public.household_members(profile_id);
create index if not exists idx_hm_household             on public.household_members(household_id);
create index if not exists idx_alerts_household         on public.alerts(household_id);
create index if not exists idx_ai_logs_user             on public.ai_inference_logs(user_id);
create index if not exists idx_feedback_user_created    on public.user_feedback_loops(user_id, created_at desc);

-- ---------------------------------------------------------------------
-- updated_at automatico
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists trg_profiles_updated on public.profiles;
create trigger trg_profiles_updated before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_sensors_updated on public.sensors;
create trigger trg_sensors_updated before update on public.sensors
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- (OPCIONAL) Crear el perfil automaticamente al registrarse
-- Leer la nota sobre la app movil antes de dejarlo activo.
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    'USER'
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
