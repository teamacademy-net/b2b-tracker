-- B2B Tracker update (20 Dec 2026): run once in Supabase > SQL Editor. Safe to run more than once.
-- Quotation letter fields (needed if you have not run the earlier update)
alter table public.documents add column if not exists extra jsonb not null default '{}'::jsonb;
insert into public.settings (key, value) values
  ('qfc_number', '01103'), ('quote_signature', 'Team Academy'),
  ('quote_footer_line', 'Team Solutions LLC |  +974 6623 0468  | Doha - Qatar'), ('quote_footer_website', 'teamacademy.net')
on conflict (key) do nothing;
-- Invoices editable again: remove the sent-invoice lock
drop trigger if exists protect_sent_invoice on public.documents;
drop trigger if exists protect_sent_invoice_items on public.document_items;
drop function if exists public.protect_sent_invoice();
drop function if exists public.protect_sent_invoice_items();
