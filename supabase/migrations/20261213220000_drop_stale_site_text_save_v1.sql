-- v1 save RPC predates the (key,status) primary key and can no longer satisfy ON CONFLICT.
-- v2 (arcade_save_site_text_v2) fully replaces it and is what arcade-editor.js calls.
drop function if exists public.arcade_save_site_text(jsonb);

-- history is always read newest-first (UI) so give it an index that matches.
create index if not exists arcade_site_text_history_created_idx
  on public.arcade_site_text_history (created_at desc);
