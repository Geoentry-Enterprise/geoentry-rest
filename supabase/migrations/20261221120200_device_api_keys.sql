-- Autenticación real de dispositivos IoT.
-- La clave en claro NUNCA se guarda: solo su hash SHA-256 (ver DeviceService.issueApiKey).

alter table public.devices
  add column if not exists api_key_hash text;

comment on column public.devices.api_key_hash is
  'SHA-256 (hex) de la API key del dispositivo. NULL = dispositivo sin clave (el edge lo rechaza).';

create index if not exists idx_devices_api_key_hash
  on public.devices (api_key_hash)
  where api_key_hash is not null;

-- Con RLS activo y sin políticas sobre devices, anon/authenticated no pueden leer esta columna;
-- solo el REST y el edge (service_role) la usan.
