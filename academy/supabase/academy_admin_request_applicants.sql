create function academy_private.request_applicants(p_request_ids uuid[])
returns table (request_id uuid, full_name text, email text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not public.academy_is_admin() then
    raise exception 'Acesso restrito ao painel administrativo.' using errcode = '42501';
  end if;
  if cardinality(p_request_ids) > 500 then
    raise exception 'Consulte até 500 protocolos por vez.' using errcode = '22023';
  end if;
  return query
    select r.id,
      coalesce(nullif(btrim(p.full_name), ''),
               nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
               nullif(btrim(u.raw_user_meta_data->>'name'), '')),
      u.email::text
    from public.academy_requests r
    join auth.users u on u.id = r.user_id
    left join public.academy_profiles p on p.user_id = u.id
    where r.id = any(p_request_ids);
end;
$$;

revoke all on function academy_private.request_applicants(uuid[]) from public, anon, authenticated;
grant execute on function academy_private.request_applicants(uuid[]) to authenticated;

create function public.academy_admin_request_applicants(p_request_ids uuid[])
returns table (request_id uuid, full_name text, email text)
language sql stable security invoker set search_path = ''
as $$
  select * from academy_private.request_applicants(p_request_ids);
$$;

revoke all on function public.academy_admin_request_applicants(uuid[]) from public, anon, authenticated;
grant execute on function public.academy_admin_request_applicants(uuid[]) to authenticated;
