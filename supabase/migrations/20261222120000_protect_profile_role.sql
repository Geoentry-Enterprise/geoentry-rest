-- Seguridad: impedir la auto-promoción a ADMIN.
-- La política RLS profiles_update_own / profiles_insert_own permite que un usuario
-- (con la clave anon + su sesión) escriba cualquier columna de SU fila, incluido `role`.
-- El AuthGuard del REST confía en profiles.role, así que esto era una escalada de privilegios.
--
-- Regla: los clientes (anon / authenticated) NUNCA pueden fijar ni cambiar `role`.
-- Solo service_role (REST) o el SQL Editor (postgres) pueden hacerlo.

create or replace function public.protect_profile_role()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  caller text := coalesce(auth.role(), current_user);
begin
  -- Cliente de la app: bloquear
  if caller in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.role := 'USER';
    elsif new.role is distinct from old.role then
      new.role := old.role;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_profile_role on public.profiles;
create trigger trg_protect_profile_role
  before insert or update on public.profiles
  for each row execute function public.protect_profile_role();

-- Defensa en profundidad: las alertas solo pueden marcarse como leídas;
-- un usuario no debe poder reescribir título, mensaje u hogar.
revoke update on public.alerts from authenticated, anon;
grant update (is_read) on public.alerts to authenticated;
