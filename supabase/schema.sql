-- =====================================================================
-- B2B Tracker (Team Academy) - Supabase database setup
-- Paste this whole file into Supabase > SQL Editor > New query > Run.
-- Safe to run once on a new project.
-- =====================================================================

-- ---------- tables -----------------------------------------------------
create table if not exists public.settings (
  key   text primary key,
  value text
);

create table if not exists public.customers (
  id              bigint generated always as identity primary key,
  company_name    text not null,
  contact_person  text,
  email           text,
  phone           text,
  gstin           text,
  billing_address text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.programmes (
  id          bigint generated always as identity primary key,
  name        text not null,
  category    text not null default 'Other',
  description text,
  active      boolean not null default true,
  is_custom   boolean not null default false,
  created_at  timestamptz not null default now()
);
create unique index if not exists programmes_name_key on public.programmes (lower(name));

create table if not exists public.documents (
  id                 bigint generated always as identity primary key,
  doc_type           text not null check (doc_type in ('proposal', 'quotation', 'invoice')),
  number             text not null unique,
  seq                integer not null,
  customer_id        bigint not null references public.customers(id) on delete restrict,
  source_document_id bigint references public.documents(id) on delete set null,
  doc_date           date not null default current_date,
  due_date           date,
  cust_company       text,
  cust_contact       text,
  cust_email         text,
  cust_phone         text,
  cust_gstin         text,
  cust_address       text,
  subtotal           numeric(14,2) not null default 0,
  discount_type      text not null default 'none' check (discount_type in ('none','percent','amount')),
  discount_value     numeric(14,2) not null default 0,
  discount_amount    numeric(14,2) not null default 0,
  total              numeric(14,2) not null default 0,
  notes              text,
  invoice_status     text not null default 'Draft' check (invoice_status in ('Draft','Sent','Cancelled')),
  offer_status       text not null default 'Draft' check (offer_status in ('Draft','Sent','Accepted','Lost')),
  pdf_path           text,
  extra              jsonb not null default '{}'::jsonb,
  created_by         uuid default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists documents_customer_idx on public.documents (customer_id);

create table if not exists public.document_items (
  id           bigint generated always as identity primary key,
  document_id  bigint not null references public.documents(id) on delete cascade,
  programme_id bigint references public.programmes(id) on delete set null,
  description  text not null,
  sub_note     text,
  quantity     numeric(12,2) not null default 1,
  unit_price   numeric(14,2) not null default 0,
  amount       numeric(14,2) not null default 0,
  position     integer not null default 0
);
create index if not exists document_items_doc_idx on public.document_items (document_id);

create table if not exists public.payments (
  id           bigint generated always as identity primary key,
  document_id  bigint not null references public.documents(id) on delete cascade,
  amount       numeric(14,2) not null check (amount > 0),
  payment_date date not null default current_date,
  reference    text,
  note         text,
  created_at   timestamptz not null default now()
);
create index if not exists payments_doc_idx on public.payments (document_id);

-- ---------- helper functions ------------------------------------------
-- Allocates the next number, e.g. PRO/26-27/0112, QT/26-27/0001, INV/26-27/0113.
-- Separate sequences per document type; safe when two people save at once.
create or replace function public.next_document_number(p_doc_type text, p_doc_date date)
returns table (number text, seq integer)
language plpgsql security definer set search_path = public as $$
declare
  k_next   text := 'next_' || p_doc_type || '_number';
  k_prefix text := p_doc_type || '_prefix';
  v_prefix text;
  v_seq    integer;
  v_max    integer;
  v_month  integer;
  v_start  integer;
  v_fy     text;
begin
  if p_doc_type not in ('proposal', 'quotation', 'invoice') then raise exception 'bad document type'; end if;
  select value::integer into v_seq from public.settings where key = k_next for update;
  select value into v_prefix from public.settings where key = k_prefix;
  select coalesce(nullif(value, '')::integer, 4) into v_month from public.settings where key = 'fy_start_month';
  select coalesce(max(d.seq), 0) into v_max from public.documents d where d.doc_type = p_doc_type;
  v_seq := greatest(coalesce(v_seq, 1), v_max + 1);
  v_start := case when extract(month from p_doc_date) >= v_month
                  then extract(year from p_doc_date)::integer
                  else extract(year from p_doc_date)::integer - 1 end;
  v_fy := case when v_month = 1 then lpad((v_start % 100)::text, 2, '0')
               else lpad((v_start % 100)::text, 2, '0') || '-' || lpad(((v_start + 1) % 100)::text, 2, '0') end;
  loop
    number := coalesce(v_prefix, case p_doc_type when 'quotation' then 'QT' else upper(left(p_doc_type, 3)) end) || '/' || v_fy || '/' || lpad(v_seq::text, 4, '0');
    exit when not exists (select 1 from public.documents d where d.number = next_document_number.number);
    v_seq := v_seq + 1;
  end loop;
  seq := v_seq;
  insert into public.settings (key, value) values (k_next, (v_seq + 1)::text)
    on conflict (key) do update set value = excluded.value;
  return next;
end;
$$;

alter table public.documents add column if not exists extra jsonb not null default '{}'::jsonb;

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

-- ---------- row level security ------------------------------------------
-- OPEN PORTAL (chosen by Team Academy): there is no login. Anyone who has the app link can read,
-- change and delete all data. To lock it down later, change "to anon, authenticated" back to "to authenticated".
do $$
declare t text;
begin
  foreach t in array array['settings','customers','programmes','documents','document_items','payments'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "open access" on public.%I', t);
    execute format('create policy "open access" on public.%I for all to anon, authenticated using (true) with check (true)', t);
  end loop;
end $$;

grant select, insert, update, delete on public.settings, public.customers, public.programmes, public.documents, public.document_items, public.payments to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
grant execute on function public.next_document_number(text, date) to anon, authenticated;

-- ---------- storage for saved PDFs ----------------------------------------
insert into storage.buckets (id, name, public) values ('documents', 'documents', false)
  on conflict (id) do nothing;
drop policy if exists "open reads pdfs" on storage.objects;
create policy "open reads pdfs" on storage.objects for select to anon, authenticated using (bucket_id = 'documents');
drop policy if exists "open uploads pdfs" on storage.objects;
create policy "open uploads pdfs" on storage.objects for insert to anon, authenticated with check (bucket_id = 'documents');
drop policy if exists "open updates pdfs" on storage.objects;
create policy "open updates pdfs" on storage.objects for update to anon, authenticated using (bucket_id = 'documents');
drop policy if exists "open deletes pdfs" on storage.objects;
create policy "open deletes pdfs" on storage.objects for delete to anon, authenticated using (bucket_id = 'documents');

-- ---------- default settings (taken from the reference PDFs) ----------------
insert into public.settings (key, value) values
  ('company_name', 'Team Solutions LLC'),
  ('company_address', E'Office # 236,\n1st Floor Building No : 67 - Regus\nDoha D ring Doha 32522 Qatar.'),
  ('company_phone', '+974 66230468'),
  ('company_email', 'admin@teamacademy.net'),
  ('company_website', 'https://teamacademy.qa/'),
  ('company_tax_id', ''),
  ('qfc_number', '01103'),
  ('quote_signature', 'Team Academy'),
  ('quote_footer_line', 'Team Solutions LLC |  +974 6623 0468  | Doha - Qatar'),
  ('quote_footer_website', 'teamacademy.net'),
  ('footer_email', 'info@teamacademy.net'),
  ('currency_code', 'QAR'),
  ('currency_suffix', 'QR'),
  ('currency_words', 'Qatar Riyals'),
  ('currency_subunit_words', 'Dirhams'),
  ('proposal_prefix', 'PRO'),
  ('quotation_prefix', 'QT'),
  ('invoice_prefix', 'INV'),
  ('next_proposal_number', '112'),
  ('next_quotation_number', '1'),
  ('next_invoice_number', '113'),
  ('fy_start_month', '4'),
  ('payment_terms_days', '30'),
  ('default_proposal_note', 'If the quantity is above 6 people, then the training program fee will be discounted by up to 20%.'),
  ('default_invoice_note', ''),
  ('bank_details', '')
on conflict (key) do nothing;

-- ---------- training programme catalogue -------------------------------------
-- Consolidated on 16 Dec 2026 from bh/ae.teamacademy.net, teamacademy.qa, teamacademysaudi.com,
-- kw.teamacademy.net and teamacademyoman.com. Excludes Master Programmes, standalone certifications,
-- exam simulators and professional services. No pricing is stored.
insert into public.programmes (category, name, description) values
  ('Artificial Intelligence', 'Microsoft Copilot - AI Business Practitioner Certified Training Program', 'Microsoft Copilot - AI Business Practitioner Certified Training Program'),
  ('Artificial Intelligence', 'Claude - AI Training Bootcamp', 'Claude - AI Training Bootcamp'),
  ('Artificial Intelligence', 'Agentic AI - Practical Business Applications', 'Agentic AI - Practical Business Applications Training Program'),
  ('Artificial Intelligence', 'Agentic AI for Financial Process Automation', 'Agentic AI for Financial Process Automation Training Program'),
  ('Artificial Intelligence', 'AI For Finance Professionals', 'AI For Finance Professionals Training Program'),
  ('Artificial Intelligence', 'Generative AI for CXOs & Business Leaders', 'Generative AI for CXOs & Business Leaders Training Program'),
  ('Artificial Intelligence', 'Generative AI for Risk Management Professionals', 'Generative AI for Risk Management Professionals Training Program'),
  ('Artificial Intelligence', 'Gen AI for Project Management Professionals', 'Gen AI for Project Management Professionals Training Program'),
  ('Artificial Intelligence', 'Certified AI Project Manager', 'Certified AI Project Manager Training Program'),
  ('Artificial Intelligence', 'Certified Data Scientist - Machine Learning with NumPy, Pandas, Scikit & SQL', 'Certified Data Scientist - Machine Learning with NumPy, Pandas, Scikit & SQL Training Program'),
  ('Business Intelligence & Data Analytics', 'Microsoft Power BI - Data & Business Analytics Training Program', 'Microsoft Power BI Data & Business Analyst Training Program'),
  ('Business Intelligence & Data Analytics', 'Power BI For Finance Professionals', 'Power BI For Finance Professionals Training Program'),
  ('Business Intelligence & Data Analytics', 'Power BI For CXOs & Business Leaders', 'Power BI For CXOs & Business Leaders Training Program'),
  ('Business Intelligence & Data Analytics', 'Power BI for Project Controls', 'Power BI for Project Controls Training Program'),
  ('Business Intelligence & Data Analytics', 'Power BI for Risk Management', 'Power BI for Risk Management Training Program'),
  ('Business Intelligence & Data Analytics', 'Data Analytics for Risk Management', 'Data Analytics for Risk Management Training Program'),
  ('Business Intelligence & Data Analytics', 'Enterprise Financial Analytics with Power BI & Copilot', 'Enterprise Financial Analytics with Power BI & Copilot Training Program'),
  ('Business Intelligence & Data Analytics', 'Microsoft Fabric - Data Engineering & Analytics Professionals', 'Microsoft Fabric - Data Engineering & Analytics Training Program'),
  ('Business Intelligence & Data Analytics', 'Certified Data Analyst', 'Certified Data Analyst Training Program'),
  ('Project Management', 'PMP Certification - Project Management Professional Exam Training', 'PMP Certification - Project Management Professional Exam Training Program'),
  ('Project Management', 'PMI - Program Management Professional (PgMP)', 'PMI - Program Management Professional (PgMP) Training Program'),
  ('Project Management', 'PMI RMP Certification - Risk Management Professional', 'PMI RMP Certification - Risk Management Professional Training Program'),
  ('Project Management', 'Primavera P6 - Project Planning & Controls', 'Primavera P6 - Project Planning & Controls Training Program'),
  ('Project Management', 'Microsoft Project', 'Microsoft Project Training Program'),
  ('Project Management', 'Microsoft Project Server - EPPM', 'Microsoft Project Server - EPPM Training Program'),
  ('Healthcare', 'Certified Professional in Healthcare Quality (CPHQ)', 'Certified Professional in Healthcare Quality (CPHQ) Training Program'),
  ('Healthcare', 'Certified Professional in Patient Safety Exam Preparation', 'Certified Professional in Patient Safety (CPPS) Exam Preparation Training Program'),
  ('Healthcare', 'Healthcare Data Analytics', 'Healthcare Data Analytics Training Program'),
  ('Programming', 'Certified Python Specialist', 'Certified Python Specialist Training Program'),
  ('Programming', 'Certified Professionals in Python Programming & MySQL', 'Certified Professionals in Python Programming & MySQL Training Program'),
  ('Programming', 'Database Administrator with MySQL', 'Database Administrator with MySQL Training Program'),
  ('Programming', 'Java Programming for Beginners', 'Java Programming for Beginners Training Program'),
  ('Programming', 'Programming for Beginners - C & C++', 'Programming for Beginners - C & C++ Training Program'),
  ('Microsoft 365', 'Microsoft Office Specialist: Word, Excel & PowerPoint', 'Microsoft Office Specialist: Word, Excel & PowerPoint Training Program'),
  ('Microsoft 365', 'MO-101 Word Expert', 'MO-101 Microsoft Word Expert Training Program'),
  ('Microsoft 365', 'Microsoft Advanced Excel', 'Microsoft Advanced Excel Training Program'),
  ('Microsoft 365', 'Microsoft Copilot with Excel for Applied Data Analysis', 'Microsoft Copilot with Excel for Applied Data Analysis Training Program'),
  ('Microsoft 365', 'Microsoft Power Apps & Power Automate', 'Microsoft Power Apps & Power Automate Training Program'),
  ('Microsoft 365', 'Microsoft SharePoint Administration', 'Microsoft SharePoint Administration Training Program'),
  ('IT Service & Risk Management', 'ITIL V4 Foundation - Information Technology Infrastructure Library', 'ITIL V4 Foundation - Information Technology Infrastructure Library Training Program'),
  ('IT Service & Risk Management', 'ISO 31000 Enterprise Risk Management', 'ISO 31000 Enterprise Risk Management Training Program')
on conflict do nothing;
