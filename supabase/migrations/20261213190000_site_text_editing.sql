-- "โหมดปรับปรุงแก้ไข": admins can rewrite the site's own copy from the page itself.
--
-- How it works: every editable string in the HTML gets a stable key via `data-edit="<key>"`. The
-- table below stores only the strings an admin actually changed, so a redeploy with new copy still
-- shows the new default unless that key was overridden. Publishing is a single flag, so an admin can
-- edit a pageful of text and have it go live only when they press เผยแพร่.
--
--   arcade_site_text            — the saved overrides (key -> value)
--   arcade_editing_enabled      — publish switch (in arcade_admin_settings)
--   arcade_site_text_history    — every save, so a bad edit can be read back and undone by hand
--
-- Reads are public (the page needs them before sign-in); writes only through arcade_save_site_text,
-- which re-checks the admin role inside Postgres instead of trusting the browser.

create table if not exists public.arcade_site_text (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(user_id) on delete set null
);

alter table public.arcade_site_text enable row level security;
revoke all on public.arcade_site_text from anon, authenticated;
grant select on public.arcade_site_text to anon, authenticated, service_role;

drop policy if exists arcade_site_text_read on public.arcade_site_text;
create policy arcade_site_text_read on public.arcade_site_text
  for select to anon, authenticated using (true);

create table if not exists public.arcade_site_text_history (
  id bigserial primary key,
  key text not null,
  old_value text,
  new_value text,
  actor_id uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.arcade_site_text_history enable row level security;
revoke all on public.arcade_site_text_history from anon, authenticated;
grant select, insert on public.arcade_site_text_history to service_role;
-- Table GRANT and RLS are separate switches: without this grant the admin-only policy below never
-- gets a chance to run (the query dies with 42501 before RLS is consulted).
grant select on public.arcade_site_text_history to authenticated;
drop policy if exists arcade_site_text_history_read on public.arcade_site_text_history;
create policy arcade_site_text_history_read on public.arcade_site_text_history
  for select to authenticated using (public.arcade_is_admin());

-- The publish switch lives with the other admin settings and starts OFF.
insert into public.arcade_admin_settings (key, value) values ('editing_enabled', 'false')
on conflict (key) do nothing;

create or replace function public.arcade_save_site_text(p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_uid uuid := auth.uid();
  v_key text;
  v_value text;
  v_saved int := 0;
  v_old text;
begin
  if v_uid is null or not public.arcade_is_admin() then
    raise exception 'เฉพาะผู้ดูแลระบบเท่านั้น' using errcode = '42501';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' then
    raise exception 'รูปแบบข้อมูลไม่ถูกต้อง' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_object_keys(p_changes)) > 200 then
    raise exception 'แก้ไขได้ครั้งละไม่เกิน 200 ข้อความ' using errcode = '22023';
  end if;

  for v_key, v_value in
    select key, value from jsonb_each_text(p_changes)
  loop
    if length(v_key) < 3 or length(v_key) > 120 then
      raise exception 'คีย์ข้อความไม่ถูกต้อง: %', v_key using errcode = '22023';
    end if;
    if v_value is null or length(v_value) > 2000 then
      raise exception 'ข้อความยาวเกินไป (สูงสุด 2000 ตัวอักษร): %', v_key using errcode = '22023';
    end if;

    select value into v_old from public.arcade_site_text where key = v_key;

    -- An empty value means "go back to what the HTML ships", so drop the override.
    if v_value = '' then
      if v_old is not null then
        delete from public.arcade_site_text where key = v_key;
        insert into public.arcade_site_text_history (key, old_value, new_value, actor_id)
        values (v_key, v_old, null, v_uid);
        v_saved := v_saved + 1;
      end if;
      continue;
    end if;

    if v_old is distinct from v_value then
      insert into public.arcade_site_text (key, value, updated_at, updated_by)
      values (v_key, v_value, now(), v_uid)
      on conflict (key) do update
        set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by;
      insert into public.arcade_site_text_history (key, old_value, new_value, actor_id)
      values (v_key, v_old, v_value, v_uid);
      v_saved := v_saved + 1;
    end if;
  end loop;

  insert into public.admin_audit_logs (actor_id, action, entity_type, entity_id, details)
  values (v_uid, 'site_text_saved', 'site_text', 'batch',
          jsonb_build_object('changed', v_saved, 'keys', (select jsonb_agg(k) from jsonb_object_keys(p_changes) k)));

  return jsonb_build_object('ok', true, 'saved', v_saved);
end;
$$;

revoke all on function public.arcade_save_site_text(jsonb) from anon;
grant execute on function public.arcade_save_site_text(jsonb) to authenticated, service_role;

-- Only an admin may flip the publish switch; the Edge Function path stays available too.
create or replace function public.arcade_set_editing(p_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.arcade_is_admin() then
    raise exception 'เฉพาะผู้ดูแลระบบเท่านั้น' using errcode = '42501';
  end if;
  insert into public.arcade_admin_settings (key, value, updated_at)
  values ('editing_enabled', case when p_enabled then 'true' else 'false' end, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  insert into public.admin_audit_logs (actor_id, action, entity_type, entity_id, details)
  values (v_uid, 'site_editing_toggled', 'settings', 'editing_enabled',
          jsonb_build_object('enabled', p_enabled));
  return p_enabled;
end;
$$;
revoke all on function public.arcade_set_editing(boolean) from anon;
grant execute on function public.arcade_set_editing(boolean) to authenticated, service_role;
