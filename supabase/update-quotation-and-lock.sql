-- B2B Tracker update (Dec 2026): run once in Supabase > SQL Editor. Safe to run more than once.
-- 1) Extra quotation fields (subject, training details, closing line)
alter table public.documents add column if not exists extra jsonb not null default '{}'::jsonb;
-- 2) Quotation PDF settings
insert into public.settings (key, value) values
  ('qfc_number', '01103'),
  ('quote_signature', 'Team Academy'),
  ('quote_footer_line', 'Team Solutions LLC |  +974 6623 0468  | Doha - Qatar'),
  ('quote_footer_website', 'teamacademy.net')
on conflict (key) do nothing;
-- 3) Lock sent invoices (same as lock-sent-invoices.sql)

-- ---------- lock sent invoices ---------------------------------------------
-- Once an invoice is Sent it cannot be edited, deleted or set back to Draft.
-- Only its status may change to Cancelled. Payments can still be recorded.
alter table public.documents drop constraint if exists documents_invoice_status_check;
alter table public.documents add constraint documents_invoice_status_check check (invoice_status in ('Draft','Sent','Cancelled'));

create or replace function public.protect_sent_invoice() returns trigger language plpgsql as $f$
begin
  if tg_op = 'DELETE' then
    if old.doc_type = 'invoice' and old.invoice_status <> 'Draft' then raise exception 'Sent invoices are locked and cannot be deleted. Cancel it instead.'; end if;
    return old;
  end if;
  if old.doc_type = 'invoice' and old.invoice_status <> 'Draft' then
    if old.invoice_status = 'Cancelled' and new.invoice_status <> 'Cancelled' then raise exception 'A cancelled invoice cannot be reopened.'; end if;
    if new.invoice_status = 'Draft' then raise exception 'A sent invoice cannot go back to Draft.'; end if;
    if (new.number, new.customer_id, new.doc_date, new.due_date, new.subtotal, new.discount_type, new.discount_value, new.discount_amount, new.total, coalesce(new.notes,''), new.doc_type)
       is distinct from (old.number, old.customer_id, old.doc_date, old.due_date, old.subtotal, old.discount_type, old.discount_value, old.discount_amount, old.total, coalesce(old.notes,''), old.doc_type)
    then raise exception 'Sent invoices are locked and cannot be edited. Cancel it and issue a new invoice.'; end if;
  end if;
  return new;
end $f$;
drop trigger if exists protect_sent_invoice on public.documents;
create trigger protect_sent_invoice before update or delete on public.documents for each row execute function public.protect_sent_invoice();

create or replace function public.protect_sent_invoice_items() returns trigger language plpgsql as $f$
declare v_locked boolean;
begin
  select (d.doc_type = 'invoice' and d.invoice_status <> 'Draft') into v_locked from public.documents d
   where d.id = coalesce(new.document_id, old.document_id);
  if coalesce(v_locked, false) then raise exception 'Sent invoices are locked and their lines cannot be changed.'; end if;
  return coalesce(new, old);
end $f$;
drop trigger if exists protect_sent_invoice_items on public.document_items;
create trigger protect_sent_invoice_items before insert or update or delete on public.document_items for each row execute function public.protect_sent_invoice_items();
