create or replace function academy_private.academy_chatgpt_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  claims jsonb := event->'claims';
begin
  if claims->>'client_id' is distinct from 'd3047ff7-0195-4640-8d7d-7787ef4e2ce5' then
    return event;
  end if;

  -- The external token is only an MCP credential. The real owner is resolved
  -- from the live OAuth session by a server-only reader.
  claims := (claims - 'user_metadata' - 'app_metadata' - 'amr') || jsonb_build_object(
    'aud', 'https://jufnkfyvqgkrxsbctqqk.supabase.co/functions/v1/academy-mcp',
    'sub', '00000000-0000-0000-0000-000000000000',
    'role', 'academy_chatgpt_readonly',
    'email', '',
    'phone', ''
  );
  return jsonb_set(event, '{claims}', claims);
end;
$$;

revoke all on function academy_private.academy_chatgpt_token_hook(jsonb)
  from public, anon, authenticated;
grant usage on schema academy_private to supabase_auth_admin;
grant execute on function academy_private.academy_chatgpt_token_hook(jsonb)
  to supabase_auth_admin;

create or replace function academy_private.chatgpt_owner_records(
  p_session uuid, p_kind text, p_limit integer
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  owner_id uuid;
  records jsonb;
begin
  if current_setting('request.jwt.claims', true)::jsonb->>'role' is distinct from 'service_role' then
    return null;
  end if;

  select s.user_id into owner_id
  from auth.sessions s
  join auth.users u on u.id = s.user_id
  join auth.oauth_clients c on c.id = s.oauth_client_id
  where s.id = p_session
    and c.id = 'd3047ff7-0195-4640-8d7d-7787ef4e2ce5'::uuid
    and c.deleted_at is null
    and (s.not_after is null or s.not_after > now())
    and (u.banned_until is null or u.banned_until < now())
    and u.deleted_at is null
    and exists (
      select 1 from auth.oauth_consents consent
      where consent.user_id = s.user_id and consent.client_id = c.id
        and consent.revoked_at is null
    );

  if owner_id is null then
    return null;
  end if;

  if p_kind = 'protocols' then
    select jsonb_agg(to_jsonb(r) order by r.created_at desc, r.id)
    into records
    from (
      select id, activity, status, hours_declared, hours_verified, created_at
      from public.academy_requests
      where user_id = owner_id
      order by created_at desc, id
      limit greatest(1, least(coalesce(p_limit, 10), 30))
    ) r;
  elsif p_kind = 'certificates' then
    select jsonb_agg(to_jsonb(c) order by c.issued_at desc nulls last, c.request_id, c.certificate_code)
    into records
    from (
      select c.request_id, c.certificate_code, c.status, c.issued_at
      from public.academy_certificates c
      join public.academy_requests r on r.id = c.request_id
      where r.user_id = owner_id and c.status = 'EMITIDO' and c.revoked_at is null
      order by c.issued_at desc nulls last, c.request_id, c.certificate_code
      limit 100
    ) c;
  else
    return null;
  end if;

  return coalesce(records, '[]'::jsonb);
end;
$$;

revoke all on function academy_private.chatgpt_owner_records(uuid,text,integer)
  from public, anon, authenticated;
grant usage on schema academy_private to service_role;
grant execute on function academy_private.chatgpt_owner_records(uuid,text,integer)
  to service_role;

create or replace function public.academy_chatgpt_read(p_session uuid, p_kind text, p_limit integer)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select academy_private.chatgpt_owner_records(p_session, p_kind, p_limit);
$$;

revoke all on function public.academy_chatgpt_read(uuid,text,integer)
  from public, anon, authenticated;
grant execute on function public.academy_chatgpt_read(uuid,text,integer) to service_role;
