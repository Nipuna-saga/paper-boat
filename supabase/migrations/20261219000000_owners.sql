-- Saving a boat now needs a signed-in user, with limits. Only the user's id is
-- stored next to a boat: no email, name or picture.
drop function public.create_boat(jsonb);
drop function public.update_boat(uuid, uuid, jsonb);

alter table public.boats
  drop column secret,
  add column owner uuid references auth.users (id) on delete cascade,
  drop constraint boats_state_check,
  add constraint boats_state_check
    check (jsonb_typeof(state) = 'object' and pg_column_size(state) < 100000);
create index boats_owner on public.boats (owner);

-- 5 boats per user, 1000 in total.
create function public.create_boat(boat_state jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid;
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'sign_in_needed';
  end if;
  -- One at a time, so two requests can't both slip under a limit.
  perform pg_advisory_xact_lock(hashtext('create_boat'));
  if (select count(*) from public.boats where owner = auth.uid()) >= 5 then
    raise exception 'user_limit';
  end if;
  if (select count(*) from public.boats) >= 1000 then
    raise exception 'total_limit';
  end if;
  insert into public.boats (owner, state) values (auth.uid(), boat_state) returning id into new_id;
  return new_id;
end;
$$;

create function public.update_boat(boat_id uuid, boat_state jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.boats set state = boat_state, updated_at = now()
  where id = boat_id and owner = auth.uid();
  return found;
end;
$$;

create function public.my_boats() returns table (id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select b.id, left(b.state ->> 'name', 30) from public.boats b
  where b.owner = auth.uid() order by b.updated_at desc;
$$;

create function public.delete_boat(boat_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.boats where id = boat_id and owner = auth.uid();
  return found;
end;
$$;

revoke all on function public.create_boat(jsonb), public.update_boat(uuid, jsonb),
  public.my_boats(), public.delete_boat(uuid) from public, anon;
grant execute on function public.create_boat(jsonb), public.update_boat(uuid, jsonb),
  public.my_boats(), public.delete_boat(uuid) to authenticated;
grant execute on function public.get_boat(uuid) to authenticated;
