CREATE OR REPLACE FUNCTION academy_private.chatgpt_owner_records(p_session uuid, p_kind text, p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  owner_id uuid;
  review_demo boolean;
  records jsonb;
begin
  if current_setting('request.jwt.claims', true)::jsonb->>'role' is distinct from 'service_role' then
    return null;
  end if;

  select s.user_id, coalesce(u.raw_app_meta_data->>'academy_review_demo' = 'true', false)
    into owner_id, review_demo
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

  -- Demo fixtures are visible only to the dedicated account after real OAuth consent.
  -- They never enter the Academy's request, certificate, payment or notification tables.
  if review_demo then
    if p_kind = 'protocols' then
      return (
        select jsonb_agg(r.item order by r.sort_order)
        from (
          select *
          from (values
            (1, '{"id":"d3a01212-0000-4000-8000-000000000001","activity":"[DEMONSTRAÇÃO] Grupo de estudos em metodologia científica","status":"EM_ANALISE","hours_declared":12,"hours_verified":null,"created_at":"2026-12-10T12:00:00Z","environment":"test"}'::jsonb),
            (2, '{"id":"d3a01212-0000-4000-8000-000000000002","activity":"[DEMONSTRAÇÃO] Oficina de escrita acadêmica","status":"APROVADO","hours_declared":8,"hours_verified":8,"created_at":"2026-12-09T12:00:00Z","environment":"test"}'::jsonb)
          ) as samples(sort_order,item)
          order by sort_order
          limit greatest(1, least(coalesce(p_limit, 10), 30))
        ) r
      );
    elsif p_kind = 'certificates' then
      return '[{"request_id":"d3a01212-0000-4000-8000-000000000002","certificate_code":"ACA-D3A012120000000001","status":"REGISTRO_DE_TESTE","issued_at":"2026-12-11T12:00:00Z","environment":"test"}]'::jsonb;
    end if;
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
$function$;
