-- Deploy only to the Academy Supabase project. Secrets remain in Vault.
do $$begin
 if not exists(select 1 from vault.secrets where name='academy.notification.scheduler.v1') then
 perform vault.create_secret(gen_random_uuid()::text||gen_random_uuid()::text,'academy.notification.scheduler.v1','Academy notification scheduler; creation date is automatic-dispatch cutoff');
 end if;
end$$;
CREATE OR REPLACE FUNCTION public.academy_claim_notification_fresh()
 RETURNS TABLE(id bigint, event_id bigint, request_id uuid, user_id uuid, channel text, kind text, recipient text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 return query with chosen as (
 select n.id from public.academy_notification_outbox n
 where n.channel='EMAIL'
 and n.created_at >= (select created_at from vault.secrets where name='academy.notification.scheduler.v1')
 and (n.status='PENDENTE' or (n.status='FALHOU' and n.attempts<3))
 and (n.claimed_at is null or n.claimed_at<now()-interval '15 minutes')
 and (n.kind<>'PAYMENT_RELEASED' or exists(select 1 from public.academy_payment_releases p where p.request_id=n.request_id and p.payment_status in ('AGUARDANDO_PAGAMENTO','AGUARDANDO_CHECKOUT')))
 order by n.id for update skip locked limit 1
 ),updated as (
 update public.academy_notification_outbox n set status='PROCESSANDO',attempts=n.attempts+1,claimed_at=now() from chosen where n.id=chosen.id returning n.id,n.event_id,n.request_id,n.user_id,n.channel,n.kind,n.recipient
 ) select x.id,x.event_id,x.request_id,x.user_id,x.channel,x.kind,x.recipient from updated x;
end$function$
;

CREATE OR REPLACE FUNCTION public.academy_notification_scheduler_key()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select decrypted_secret from vault.decrypted_secrets where name='academy.notification.scheduler.v1'
$function$
;

CREATE OR REPLACE FUNCTION public.academy_partner_reserve(p_grant uuid, p_request uuid, p_quantity integer, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare g public.academy_partner_grants; ev public.academy_partner_events; reserved integer; event_count integer; existing_quantity integer; e uuid;
begin
 if p_quantity is null or p_quantity<1 then raise exception 'INVALID_CERTIFICATE_QUANTITY';end if;
 if not exists(select 1 from public.academy_admin_members a where a.user_id=p_actor and a.enabled and a.role='SUPER_ADMIN') then raise exception 'SUPER_ADMIN_REQUIRED';end if;
 select * into g from public.academy_partner_grants where id=p_grant for update;
 if not found or g.user_id is null or g.status<>'ACTIVE' or g.expires_at is null or g.expires_at<=now() or not exists(select 1 from public.academy_partner_campaigns c where c.id=g.campaign_id and c.active) then raise exception 'PARTNER_GRANT_NOT_ACTIVE';end if;
 if not exists(select 1 from public.academy_requests r where r.id=p_request and r.user_id=g.user_id and r.status='APROVADO') then raise exception 'APPROVED_OWNED_EVENT_REQUIRED';end if;
 if not exists(select 1 from public.academy_approvals a where a.request_id=p_request) then raise exception 'EVENT_APPROVAL_REQUIRED';end if;
 select * into ev from public.academy_partner_events where request_id=p_request;
 if found then
  select coalesce(sum(l.quantity),0)::integer into existing_quantity from public.academy_partner_credit_ledger l where l.event_id=ev.id and l.movement='RESERVE';
  if ev.grant_id<>g.id or existing_quantity<>p_quantity then raise exception 'EVENT_ALREADY_RESERVED';end if;
  return jsonb_build_object('event_id',ev.id,'quantity',existing_quantity,'existing',true);
 end if;
 select coalesce(sum(l.quantity),0)::integer into reserved from public.academy_partner_credit_ledger l where l.grant_id=g.id and l.movement='RESERVE';
 select count(*)::integer into event_count from public.academy_partner_events where grant_id=g.id;
 if event_count>=g.event_limit then raise exception 'EVENT_LIMIT_REACHED';end if;
 if p_quantity>g.certificate_limit-reserved then raise exception 'CERTIFICATE_LIMIT_REACHED';end if;
 insert into public.academy_partner_events(grant_id,request_id) values(g.id,p_request) returning id into e;
 insert into public.academy_partner_credit_ledger(grant_id,event_id,movement,quantity,idempotency_key,actor_id)
 values(g.id,e,'RESERVE',p_quantity,'reserve:'||e::text,p_actor);
 return jsonb_build_object('event_id',e,'quantity',p_quantity,'existing',false,'certificates_remaining',g.certificate_limit-reserved-p_quantity,'events_remaining',g.event_limit-event_count-1);
end$function$
;

revoke all on function public.academy_notification_scheduler_key() from public,anon,authenticated;
grant execute on function public.academy_notification_scheduler_key() to service_role;
revoke all on function public.academy_claim_notification_fresh() from public,anon,authenticated;
grant execute on function public.academy_claim_notification_fresh() to service_role;
revoke all on function public.academy_partner_reserve(uuid,uuid,integer,uuid) from public,anon,authenticated;
grant execute on function public.academy_partner_reserve(uuid,uuid,integer,uuid) to service_role;
select cron.schedule('academy-transactions-email-v1','*/5 * * * *',$cron$
select net.http_post(url:='https://jufnkfyvqgkrxsbctqqk.supabase.co/functions/v1/academy-dispatch-notifications',headers:=jsonb_build_object('Content-Type','application/json','x-academy-db-scheduler',(select decrypted_secret from vault.decrypted_secrets where name='academy.notification.scheduler.v1')),body:='{}'::jsonb,timeout_milliseconds:=30000)
where exists(select 1 from public.academy_notification_outbox n where n.channel='EMAIL' and n.created_at>= (select created_at from vault.secrets where name='academy.notification.scheduler.v1') and (n.status='PENDENTE' or (n.status='FALHOU' and n.attempts<3)) and (n.claimed_at is null or n.claimed_at<now()-interval '15 minutes'));
$cron$);
