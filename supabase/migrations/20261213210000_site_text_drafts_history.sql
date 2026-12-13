-- Editing upgrade 2: drafts, version history with rollback, and attribute editing.
--
--   1. arcade_site_text gets `status` ('draft' | 'live'). Only 'live' rows are served to visitors,
--      so an admin can prepare wording and publish it separately. Both paths live in the same table
--      so a draft never shadows a live value by accident.
--   2. arcade_site_text_history gains `status` + `batch` so the editor can roll back to any earlier
--      version and group one save into one entry.
--   3. Editable *attributes* (placeholder / title / aria-label) are stored under a namespaced key:
--      "attr:<element key>:<attribute>" — no schema change needed.
--
-- The old single-value functions stay for backwards compatibility and keep writing live rows.

alter table public.arcade_site_text
  add column if not exists status text not null default 'live';
alter table public.arcade_site_text
  drop constraint if exists arcade_site_text_status_check;
alter table public.arcade_site_text
  add constraint arcade_site_text_status_check check (status in ('draft', 'live'));

-- The key alone is no longer unique: a draft and a live row may coexist.
alter table public.arcade_site_text drop constraint if exists arcade_site_text_pkey;
alter table public.arcade_site_text add primary key (key, status);

alter table public.arcade_site_text_history
  add column if not exists status text not null default 'live';
alter table public.arcade_site_text_history
  add column if not exists batch uuid;
alter table public.arcade_site_text_history
  add column if not exists action text not null default 'save';

-- Public read must now only expose what is published.
drop policy if exists arcade_site_text_read on public.arcade_site_text;
create policy arcade_site_text_read on public.arcade_site_text
  for select to anon, authenticated using (status = 'live');

drop policy if exists arcade_site_text_admin_read on public.arcade_site_text;
create policy arcade_site_text_admin_read on public.arcade_site_text
  for select to authenticated using (public.arcade_is_admin());

/* ---- save / publish ---------------------------------------------------------------- */
-- p_status 'draft'   -> keep it for later, visitors do not see it
-- p_status 'live'    -> publish immediately (what the toolbar's บันทึก does)
-- value ''           -> delete that row so the HTML default applies again
create or replace function public.arcade_save_site_text_v2(p_changes jsonb, p_status text default 'live')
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
  v_batch uuid := gen_random_uuid();
begin
  if v_uid is null or not public.arcade_is_admin() then
    raise exception 'เฉพาะผู้ดูแลระบบเท่านั้น' using errcode = '42501';
  end if;
  if p_status not in ('draft', 'live') then
    raise exception 'สถานะไม่ถูกต้อง' using errcode = '22023';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' then
    raise exception 'รูปแบบข้อมูลไม่ถูกต้อง' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_object_keys(p_changes)) > 200 then
    raise exception 'แก้ไขได้ครั้งละไม่เกิน 200 ข้อความ' using errcode = '22023';
  end if;

  for v_key, v_value in select key, value from jsonb_each_text(p_changes) loop
    if length(v_key) < 3 or length(v_key) > 140 then
      raise exception 'คีย์ข้อความไม่ถูกต้อง: %', v_key using errcode = '22023';
    end if;
    if v_value is null or length(v_value) > 2000 then
      raise exception 'ข้อความยาวเกินไป (สูงสุด 2000 ตัวอักษร): %', v_key using errcode = '22023';
    end if;

    select value into v_old from public.arcade_site_text where key = v_key and status = p_status;

    if v_value = '' then
      if v_old is not null then
        delete from public.arcade_site_text where key = v_key and status = p_status;
        insert into public.arcade_site_text_history (key, old_value, new_value, actor_id, status, batch, action)
        values (v_key, v_old, null, v_uid, p_status, v_batch, 'reset');
        v_saved := v_saved + 1;
      end if;
      continue;
    end if;

    if v_old is distinct from v_value then
      insert into public.arcade_site_text (key, value, status, updated_at, updated_by)
      values (v_key, v_value, p_status, now(), v_uid)
      on conflict (key, status) do update
        set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by;
      insert into public.arcade_site_text_history (key, old_value, new_value, actor_id, status, batch, action)
      values (v_key, v_old, v_value, v_uid, p_status, v_batch, 'save');
      v_saved := v_saved + 1;
    end if;
  end loop;

  insert into public.admin_audit_logs (actor_id, action, entity_type, entity_id, details)
  values (v_uid, 'site_text_saved', 'site_text', p_status,
          jsonb_build_object('changed', v_saved, 'batch', v_batch,
                             'keys', (select jsonb_agg(k) from jsonb_object_keys(p_changes) k)));
  return jsonb_build_object('ok', true, 'saved', v_saved, 'status', p_status, 'batch', v_batch);
end;
$$;
revoke all on function public.arcade_save_site_text_v2(jsonb, text) from anon;
grant execute on function public.arcade_save_site_text_v2(jsonb, text) to authenticated, service_role;

-- Publish everything that is currently a draft. One button in the editor.
create or replace function public.arcade_publish_site_text()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_uid uuid := auth.uid();
  v_count int := 0;
  v_key text;
  v_old_live text;
  v_new text;
  v_batch uuid := gen_random_uuid();
begin
  if v_uid is null or not public.arcade_is_admin() then
    raise exception 'เฉพาะผู้ดูแลระบบเท่านั้น' using errcode = '42501';
  end if;

  for v_key, v_new in select key, value from public.arcade_site_text where status = 'draft' loop
    select value into v_old_live from public.arcade_site_text where key = v_key and status = 'live';
    insert into public.arcade_site_text (key, value, status, updated_at, updated_by)
    values (v_key, v_new, 'live', now(), v_uid)
    on conflict (key, status) do update
      set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by;
    insert into public.arcade_site_text_history (key, old_value, new_value, actor_id, status, batch, action)
    values (v_key, v_old_live, v_new, v_uid, 'live', v_batch, 'publish');
    v_count := v_count + 1;
  end loop;

  delete from public.arcade_site_text where status = 'draft';

  insert into public.admin_audit_logs (actor_id, action, entity_type, entity_id, details)
  values (v_uid, 'site_text_published', 'site_text', 'draft', jsonb_build_object('published', v_count, 'batch', v_batch));
  return jsonb_build_object('ok', true, 'published', v_count);
end;
$$;
revoke all on function public.arcade_publish_site_text() from anon;
grant execute on function public.arcade_publish_site_text() to authenticated, service_role;

/* ---- history + rollback ------------------------------------------------------------- */
create or replace function public.arcade_site_text_history(p_limit int default 50)
returns table (id bigint, key text, old_value text, new_value text, actor text, status text, action text, batch uuid, created_at timestamptz)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if auth.uid() is null or not public.arcade_is_admin() then
    raise exception 'เฉพาะผู้ดูแลระบบเท่านั้น' using errcode = '42501';
  end if;
  return query
    select h.id, h.key, h.old_value, h.new_value,
           coalesce(p.nickname, 'ผู้ดูแล') as actor,
           h.status, h.action, h.batch, h.created_at
    from public.arcade_site_text_history h
    left join public.profiles p on p.user_id = h.actor_id
    order by h.id desc
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;
revoke all on function public.arcade_site_text_history(int) from anon;
grant execute on function public.arcade_site_text_history(int) to authenticated, service_role;

-- Put one history row's earlier value back. NULL means "the HTML default", which deletes the row.
create or replace function public.arcade_restore_site_text(p_history_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_uid uuid := auth.uid();
  v_key text;
  v_status text;
  v_old_value text;
  v_current text;
begin
  if v_uid is null or not public.arcade_is_admin() then
    raise exception 'เฉพาะผู้ดูแลระบบเท่านั้น' using errcode = '42501';
  end if;

  select key, status, old_value into v_key, v_status, v_old_value
  from public.arcade_site_text_history where id = p_history_id;
  if v_key is null then
    raise exception 'ไม่พบประวัตินี้' using errcode = 'P0002';
  end if;

  select value into v_current from public.arcade_site_text where key = v_key and status = v_status;

  if v_old_value is null then
    delete from public.arcade_site_text where key = v_key and status = v_status;
  else
    insert into public.arcade_site_text (key, value, status, updated_at, updated_by)
    values (v_key, v_old_value, v_status, now(), v_uid)
    on conflict (key, status) do update
      set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by;
  end if;

  insert into public.arcade_site_text_history (key, old_value, new_value, actor_id, status, batch, action)
  values (v_key, v_current, v_old_value, v_uid, v_status, gen_random_uuid(), 'restore');

  return jsonb_build_object('ok', true, 'key', v_key, 'status', v_status, 'value', v_old_value);
end;
$$;
revoke all on function public.arcade_restore_site_text(bigint) from anon;
grant execute on function public.arcade_restore_site_text(bigint) to authenticated, service_role;

-- One round trip for the editor: live overrides, drafts, and the publish switch.
create or replace function public.arcade_site_text_state()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_is_admin boolean := coalesce(public.arcade_is_admin(), false);
begin
  return jsonb_build_object(
    'live', coalesce((select jsonb_object_agg(key, value) from public.arcade_site_text where status = 'live'), '{}'::jsonb),
    'draft', case when v_is_admin
                  then coalesce((select jsonb_object_agg(key, value) from public.arcade_site_text where status = 'draft'), '{}'::jsonb)
                  else '{}'::jsonb end,
    'isAdmin', v_is_admin,
    'editingEnabled', coalesce((select value = 'true' from public.arcade_admin_settings where key = 'editing_enabled'), false)
  );
end;
$$;
revoke all on function public.arcade_site_text_state() from anon;
grant execute on function public.arcade_site_text_state() to anon, authenticated, service_role;
