-- The café owner Edge Function reads the menu with the service role. RLS policies were added for
-- authenticated café managers, but the table-level GRANT never included SELECT for service_role, so
-- every owner GET failed with "อ่านเมนูไม่สำเร็จ" (permission denied) while the order read worked.
-- Symptom in the UI: the whole panel collapsed to the signed-out fallback copy and the email
-- status line with the "ส่งอีเมลทดสอบ" button never rendered.
GRANT SELECT ON TABLE public.arcade_menu_items TO service_role;

-- Public/authenticated surface unchanged: read-only, still filtered by RLS.
GRANT SELECT ON TABLE public.arcade_menu_items TO anon, authenticated;
