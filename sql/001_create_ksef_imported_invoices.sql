-- Migration: Create ksef_imported_invoices table
-- Description: Stores invoices imported from KSeF with metadata, notes, and tracking

-- Enable UUID extension if not already enabled
create extension if not exists "uuid-ossp";

-- Create the ksef_imported_invoices table
create table if not exists public.ksef_imported_invoices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  
  -- KSeF identifiers (UNIQUE constraint on ksef_number per company)
  ksef_number text not null,
  invoice_number text not null,
  
  -- Dates from KSeF
  issue_date date,
  invoicing_date timestamptz,
  acquisition_date timestamptz,
  permanent_storage_date timestamptz,
  
  -- Seller/Buyer information
  seller_nip text not null,
  seller_name text not null,
  buyer_identifier_type text,
  buyer_identifier_value text,
  buyer_name text not null,
  
  -- Amounts
  net_amount numeric(15,2) not null,
  vat_amount numeric(15,2) not null,
  gross_amount numeric(15,2) not null,
  currency text default 'PLN',
  
  -- Invoice details
  invoicing_mode text,
  invoice_type text,
  form_code text,
  is_self_invoicing boolean default false,
  has_attachment boolean default false,
  invoice_hash text,
  
  -- Subject type (Subject1=sales/sprzedaż, Subject2=purchases/zakupy)
  subject_type text not null,
  
  -- Local tracking
  status text not null default 'imported' check (status in ('imported', 'processed', 'exported')),
  notes text,
  tags text[],
  
  -- Audit
  imported_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  
  -- Unique constraint: one ksef_number per company
  unique(company_id, ksef_number),
  
  -- Constraints
  constraint check_subject_type check (subject_type in ('Subject1', 'Subject2'))
);

-- Create indexes for performance
create index idx_ksef_imported_invoices_company_id on public.ksef_imported_invoices(company_id);
create index idx_ksef_imported_invoices_ksef_number on public.ksef_imported_invoices(ksef_number);
create index idx_ksef_imported_invoices_subject_type on public.ksef_imported_invoices(subject_type);
create index idx_ksef_imported_invoices_status on public.ksef_imported_invoices(status);
create index idx_ksef_imported_invoices_issue_date on public.ksef_imported_invoices(issue_date);

-- Enable RLS (Row Level Security)
alter table public.ksef_imported_invoices enable row level security;

-- RLS Policy: Users can only see invoices from their companies
create policy "Users can see ksef invoices from their companies"
  on public.ksef_imported_invoices
  for select
  using (
    company_id in (
      select company_id from public.company_users where user_id = auth.uid()
    )
  );

-- RLS Policy: Users can insert invoices for their companies
create policy "Users can insert ksef invoices for their companies"
  on public.ksef_imported_invoices
  for insert
  with check (
    company_id in (
      select company_id from public.company_users 
      where user_id = auth.uid()
        and role in ('company_owner', 'company_admin', 'accountant', 'invoicer', 'document_uploader')
    )
  );

-- RLS Policy: Users can update invoices for their companies
create policy "Users can update ksef invoices for their companies"
  on public.ksef_imported_invoices
  for update
  using (
    company_id in (
      select company_id from public.company_users 
      where user_id = auth.uid()
        and role in ('company_owner', 'company_admin', 'accountant', 'invoicer', 'document_uploader')
    )
  )
  with check (
    company_id in (
      select company_id from public.company_users 
      where user_id = auth.uid()
        and role in ('company_owner', 'company_admin', 'accountant', 'invoicer', 'document_uploader')
    )
  );

-- RLS Policy: Users can delete invoices for their companies
create policy "Users can delete ksef invoices for their companies"
  on public.ksef_imported_invoices
  for delete
  using (
    company_id in (
      select company_id from public.company_users 
      where user_id = auth.uid()
        and role in ('company_owner', 'company_admin', 'accountant')
    )
  );
