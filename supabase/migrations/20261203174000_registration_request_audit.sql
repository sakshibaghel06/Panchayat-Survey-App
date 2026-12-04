do $preflight$
begin
  if to_regclass('public.registration_requests') is null
    or to_regclass('public.admin_audit_logs') is null
  then
    raise exception 'Registration request and administrative audit tables are required; inspect the local migration order and live schema';
  end if;

  if to_regprocedure('public.audit_registration_request_finalization()') is not null
    or exists (
      select 1
      from pg_catalog.pg_trigger as existing_trigger
      where existing_trigger.tgrelid = 'public.registration_requests'::regclass
        and existing_trigger.tgname = 'registration_request_audit_after_review'
        and not existing_trigger.tgisinternal
    )
  then
    raise exception 'Registration request audit trigger already exists; inspect it before applying this migration';
  end if;
end;
$preflight$;

create function public.audit_registration_request_finalization()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  if old.status = 'pending' and new.status in ('approved', 'rejected') then
    insert into public.admin_audit_logs (
      actor_id,
      action,
      entity_type,
      entity_id,
      metadata
    ) values (
      new.reviewed_by,
      case new.status
        when 'approved' then 'approve_registration_request'
        else 'reject_registration_request'
      end,
      'registration_request',
      new.id::text,
      jsonb_build_object(
        'role', new.assigned_role,
        'panchayat_id', new.assigned_panchayat_id
      )
    );
  end if;

  return new;
end;
$function$;

alter function public.audit_registration_request_finalization() owner to postgres;
revoke all on function public.audit_registration_request_finalization() from public, anon, authenticated, service_role;

create trigger registration_request_audit_after_review
after update of status on public.registration_requests
for each row
execute function public.audit_registration_request_finalization();

do $postflight$
begin
  if not exists (
    select 1
    from pg_catalog.pg_proc as audit_function
    where audit_function.oid = to_regprocedure('public.audit_registration_request_finalization()')
      and audit_function.prosecdef
      and audit_function.proowner = (select role.oid from pg_catalog.pg_roles as role where role.rolname = 'postgres')
      and coalesce(audit_function.proconfig, array[]::text[]) @> array['search_path=pg_catalog, public']
  ) or not exists (
    select 1
    from pg_catalog.pg_trigger as audit_trigger
    where audit_trigger.tgrelid = 'public.registration_requests'::regclass
      and audit_trigger.tgname = 'registration_request_audit_after_review'
      and not audit_trigger.tgisinternal
      and audit_trigger.tgfoid = to_regprocedure('public.audit_registration_request_finalization()')
  ) then
    raise exception 'Registration request decisions are not transactionally audited';
  end if;
end;
$postflight$;
