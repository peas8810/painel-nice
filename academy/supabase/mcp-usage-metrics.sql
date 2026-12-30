create table if not exists academy_private.mcp_daily_metrics (
 day date not null, channel text not null check(channel in ('public_mcp','chatgpt_oauth','portal_mcp','unverified_mcp')),
 operation text not null check(operation in ('initialize','tools_list','academy_help','academy_verify_certificate','academy_my_protocols','academy_my_certificates')),
 outcome text not null check(outcome in ('ok','rejected','error')),
 calls bigint not null default 1 check(calls>0),
 primary key(day,channel,operation,outcome)
);
alter table academy_private.mcp_daily_metrics enable row level security;
revoke all on academy_private.mcp_daily_metrics from public,anon,authenticated;
grant select,insert,update on academy_private.mcp_daily_metrics to service_role;
create or replace function public.academy_mcp_metric(p_channel text,p_operation text,p_outcome text) returns void language sql security invoker set search_path='' as $$
 insert into academy_private.mcp_daily_metrics(day,channel,operation,outcome,calls)
 values ((now() at time zone 'America/Sao_Paulo')::date,p_channel,p_operation,p_outcome,1)
 on conflict(day,channel,operation,outcome) do update set calls=academy_private.mcp_daily_metrics.calls+1;
$$;
revoke all on function public.academy_mcp_metric(text,text,text) from public,anon,authenticated;
grant execute on function public.academy_mcp_metric(text,text,text) to service_role;