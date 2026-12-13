-- Notify the admins by email the moment a stranger signs up, so nobody has to refresh the
-- ผู้ดูแล page to notice a new account waiting for approval.
--
-- The relay URL/token and the admin address live in a private settings table (service_role only)
-- instead of being hardcoded, so rotating them is a one-row update:
--   update public.arcade_private_settings set value = '<new>' where key = 'mail_relay_token';
-- The HTTP call is queued with pg_net and never blocks or fails the signup.
--
-- Two gotchas this file encodes, both hit while building it:
--   * pg_net lives in the `extensions` schema; `extensions.net.http_post(...)` is a cross-database
--     style reference inside a function, so the call runs under `set local search_path` instead.
--   * The trigger must not be able to fail the insert in auth.users, so every path is guarded and
--     the attempt is recorded in arcade_signup_alert_log for later inspection.
create extension if not exists pg_net with schema extensions;

create table if not exists public.arcade_private_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
alter table public.arcade_private_settings enable row level security;
revoke all on public.arcade_private_settings from anon, authenticated;
grant select, insert, update on public.arcade_private_settings to service_role;

insert into public.arcade_private_settings (key, value) values
  ('mail_relay_url', ''),
  ('mail_relay_token', ''),
  ('admin_alert_emails', 'sankroong.emchai@gmail.com')
on conflict (key) do nothing;

create table if not exists public.arcade_signup_alert_log (
  id bigserial primary key,
  email text,
  status text,
  detail text,
  created_at timestamptz not null default now()
);
alter table public.arcade_signup_alert_log enable row level security;
revoke all on public.arcade_signup_alert_log from anon, authenticated;
grant select, insert on public.arcade_signup_alert_log to service_role;

create or replace function public.arcade_setting(p_key text)
returns text
language sql
security definer
set search_path to 'public', 'pg_temp'
as $$
  select value from public.arcade_private_settings where key = p_key;
$$;
revoke all on function public.arcade_setting(text) from anon, authenticated;
grant execute on function public.arcade_setting(text) to service_role;

create or replace function public.arcade_notify_new_signup()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_url text := coalesce(public.arcade_setting('mail_relay_url'), '');
  v_token text := coalesce(public.arcade_setting('mail_relay_token'), '');
  v_admins text := coalesce(public.arcade_setting('admin_alert_emails'), '');
  v_to text[];
  v_id bigint;
begin
  insert into public.arcade_signup_alert_log(email, status, detail)
  values (new.email, 'triggered', format('url=%s tok=%s admins=%s', length(v_url), length(v_token), v_admins));
  if v_url = '' or v_token = '' or v_admins = '' or new.email is null then
    update public.arcade_signup_alert_log set status = 'skipped', detail = 'missing config or email'
      where id = (select max(id) from public.arcade_signup_alert_log);
    return new;
  end if;
  v_to := array(select trim(a) from unnest(string_to_array(v_admins, ',')) as a where position('@' in a) > 0);
  begin
    execute 'set local search_path = public, extensions, pg_temp';
    select net.http_post(
      url := v_url,
      headers := jsonb_build_object('Content-Type', 'application/json'),
      body := jsonb_build_object(
        'token', v_token,
        'to', to_jsonb(v_to),
        'subject', 'บัญชีใหม่รออนุมัติ: ' || new.email,
        'html', format(
          '<p><strong>%s</strong> สมัครเมื่อ %s</p><p><a href="%s">ไปที่หน้าอนุมัติ</a></p>',
          new.email,
          to_char(new.created_at at time zone 'Asia/Bangkok', 'DD/MM/YYYY HH24:MI'),
          'https://arcade.sankroong-emchai-github.workers.dev/arcade#staff'
        )
      ),
      timeout_milliseconds := 5000
    ) into v_id;
    update public.arcade_signup_alert_log set status = 'queued', detail = 'request ' || v_id
      where id = (select max(id) from public.arcade_signup_alert_log);
  exception when others then
    update public.arcade_signup_alert_log set status = 'error', detail = sqlerrm
      where id = (select max(id) from public.arcade_signup_alert_log);
  end;
  return new;
end;
$$;
revoke all on function public.arcade_notify_new_signup() from anon, authenticated;

drop trigger if exists arcade_on_new_signup on auth.users;
create trigger arcade_on_new_signup
after insert on auth.users
for each row execute function public.arcade_notify_new_signup();
