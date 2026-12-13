-- Admin signup alert — RECOVERED 2026-12-13.
--
-- This file was applied to the live project (function public.arcade_notify_new_signup + table
-- public.arcade_signup_alert_log + trigger on auth.users) but never committed to the repo; it was
-- found missing during the 2026-12-13 asset audit. The body below is verbatim from
-- pg_get_functiondef() on the live project, so applying this file to a fresh project reproduces
-- what production runs. It is idempotent: re-running against production changes nothing.
--
-- How it works: every new signup (1) drops a 'signup' card on the live rail and (2) POSTs to the
-- Apps Script mail relay (tools/apps-script/cafe-mail-relay.gs) through pg_net, so the admins get
-- an email. Config lives in public.arcade_setting(): mail_relay_url, mail_relay_token,
-- admin_alert_emails. Any failure is swallowed so a mail problem can never block a signup.

create table if not exists public.arcade_signup_alert_log (
  id bigint generated always as identity primary key,
  email text,
  status text,
  detail text,
  created_at timestamptz not null default now()
);

create or replace function public.arcade_notify_new_signup()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_url text := coalesce(public.arcade_setting('mail_relay_url'), '');
  v_token text := coalesce(public.arcade_setting('mail_relay_token'), '');
  v_admins text := coalesce(public.arcade_setting('admin_alert_emails'), '');
  v_to text[];
  v_id bigint;
begin
  -- live rail: a new face showed up (best effort, never blocks the signup)
  begin
    insert into public.arcade_live_feed (kind, message, meta)
    values ('signup', 'มีสมาชิกใหม่สมัครเข้ามา รออนุมัติ', jsonb_build_object('email', new.email));
  exception when others then null;
  end;

  insert into public.arcade_signup_alert_log(email, status, detail)
  values (new.email, 'triggered', format('url=%s tok=%s admins=%s', length(v_url), length(v_token), v_admins));
  if v_url = '' or v_token = '' or v_admins = '' or new.email is null then
    update public.arcade_signup_alert_log set status='skipped', detail='missing config or email'
      where id = (select max(id) from public.arcade_signup_alert_log);
    return new;
  end if;
  v_to := array(select trim(a) from unnest(string_to_array(v_admins, ',')) as a where position('@' in a) > 0);
  begin
    execute 'set local search_path = public, extensions, pg_temp';
    select net.http_post(
      url := v_url,
      headers := jsonb_build_object('Content-Type','application/json'),
      body := jsonb_build_object('token', v_token, 'to', to_jsonb(v_to),
        'subject', 'บัญชีใหม่รออนุมัติ: ' || new.email,
        'html', format('<p><strong>%s</strong> สมัครเมื่อ %s</p><p><a href="%s">ไปที่หน้าอนุมัติ</a></p>',
          new.email, to_char(new.created_at at time zone 'Asia/Bangkok','DD/MM/YYYY HH24:MI'),
          'https://arcade.sankroong-emchai-github.workers.dev/arcade#staff')),
      timeout_milliseconds := 5000) into v_id;
    update public.arcade_signup_alert_log set status='queued', detail='request ' || v_id
      where id = (select max(id) from public.arcade_signup_alert_log);
  exception when others then
    update public.arcade_signup_alert_log set status='error', detail=sqlerrm
      where id = (select max(id) from public.arcade_signup_alert_log);
  end;
  return new;
end; $function$;

-- The trigger lives on auth.users; recreate it only if it is absent so a re-run is harmless.
do $$
begin
  if not exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where t.tgname = 'arcade_notify_new_signup' and n.nspname = 'auth' and c.relname = 'users'
  ) then
    create trigger arcade_notify_new_signup
      after insert on auth.users
      for each row execute function public.arcade_notify_new_signup();
  end if;
end $$;
