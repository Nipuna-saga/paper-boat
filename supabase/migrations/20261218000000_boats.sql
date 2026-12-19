-- Saved boats. The table is closed to the public: everything goes through the
-- three functions below, so nobody can list boats or change someone else's.
create table public.boats (
  id uuid primary key default gen_random_uuid(),
  secret uuid not null default gen_random_uuid(),
  state jsonb not null check (jsonb_typeof(state) = 'object' and pg_column_size(state) < 500000),
  updated_at timestamptz not null default now()
);
alter table public.boats enable row level security;
revoke all on public.boats from anon, authenticated;

-- Returns the new boat's id, for sharing, and its secret, which only its owner keeps.
create function public.create_boat(boat_state jsonb) returns json
language sql security definer set search_path = '' as $$
  insert into public.boats (state) values (boat_state)
  returning json_build_object('id', id, 'secret', secret);
$$;

create function public.update_boat(boat_id uuid, boat_secret uuid, boat_state jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.boats set state = boat_state, updated_at = now()
  where id = boat_id and secret = boat_secret;
  return found;
end;
$$;

create function public.get_boat(boat_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select state from public.boats where id = boat_id;
$$;

revoke all on function public.create_boat(jsonb), public.update_boat(uuid, uuid, jsonb), public.get_boat(uuid) from public;
grant execute on function public.create_boat(jsonb), public.update_boat(uuid, uuid, jsonb), public.get_boat(uuid) to anon;
