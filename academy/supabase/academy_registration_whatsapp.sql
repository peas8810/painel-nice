-- The declared registration number is independent of verified WhatsApp links.
begin;

alter table public.academy_profiles
  add column whatsapp_phone text,
  add constraint academy_profiles_whatsapp_format
    check (
      whatsapp_phone is not null
      and whatsapp_phone ~ '^\+[1-9][0-9]{7,14}$'
      and (whatsapp_phone not like '+55%' or whatsapp_phone ~ '^\+55[1-9][0-9]{9,10}$')
    ) not valid;

grant update (full_name, whatsapp_phone) on public.academy_profiles to authenticated;
create policy academy_profiles_update_self on public.academy_profiles
  for update to authenticated
  using ((select auth.uid()) = user_id and whatsapp_phone is null)
  with check ((select auth.uid()) = user_id);

create schema if not exists academy_private;
grant usage on schema academy_private to authenticated;

create function academy_private.registration_contacts(p_offset integer)
returns table (
  full_name text,
  whatsapp_phone text,
  registered_at timestamptz,
  request_id uuid,
  request_status text
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not public.ujn_access(auth.uid(), 'academy') then
    raise exception 'Acesso restrito ao atendimento Academy.' using errcode = '42501';
  end if;

  return query
    with contacts as (
      select p.user_id, p.full_name, p.whatsapp_phone, p.created_at
      from public.academy_profiles p
      where p.whatsapp_phone is not null
      order by p.created_at desc, p.user_id desc
      limit 51 offset greatest(p_offset, 0)
    )
    select c.full_name, c.whatsapp_phone, c.created_at, r.id, r.status
    from contacts c
    left join lateral (
      select a.id, a.status
      from public.academy_requests a
      where a.user_id = c.user_id
      order by a.created_at desc, a.id desc
      limit 1
    ) r on true
    order by c.created_at desc, c.user_id desc;
end;
$$;

revoke all on function academy_private.registration_contacts(integer) from public, anon, authenticated;
grant execute on function academy_private.registration_contacts(integer) to authenticated;

create function public.ujn_academy_registration_contacts(p_offset integer default 0)
returns table (
  full_name text,
  whatsapp_phone text,
  registered_at timestamptz,
  request_id uuid,
  request_status text
)
language sql stable security invoker set search_path = ''
as $$
  select * from academy_private.registration_contacts(p_offset);
$$;

revoke all on function public.ujn_academy_registration_contacts(integer) from public, anon, authenticated;
grant execute on function public.ujn_academy_registration_contacts(integer) to authenticated;

commit;
