-- MiSK Україна: pełna struktura bazy misk-ua (tylko schemat, bez danych) – JEDEN plik do wklejenia.
-- Uruchom raz na pustej bazie Supabase „misk-ua” (SQL Editor → wklej całość → Run). Całość w jednej transakcji:
-- jeśli coś się nie uda, nic się nie zmienia.
-- Zawiera po kolei:
--   1. strukturę z MiSK PL (jak sql/sk/001-schemat.sql w misk-sk: tabele, indeksy, funkcje, triggery, widoki, RLS, polityki,
--      prywatny bucket invoice-attachments),
--   2. dostęp aplikacji przez Data API (jak sk/004),
--   3. domyślną walutę UAH i kraj UA,
--   4. kolumny documents.bundle_* (dzielenie pliku zbiorczego; są w bazie PL, używa ich lista dokumentów),
--   5. migracje z misk-ua/scripts: 150–163, 168–171, 173–177 (w tym 177 – zberigannia shyn), 182, 195 (szkice zdjęć opon).
-- Sprawdzone 7.12.2026 na czystym PostgreSQL 16 z atrapami Supabase. Cofnięcie: 000-schemat-calosc-ROLLBACK.sql.

begin;
-- ===== 1. Struktura z MiSK PL =====
-- (z misk-sk 001) pełna struktura bazy (tylko schemat, bez danych).
-- Wygenerowane 3.12.2026 z katalogu bazy MiSK PL: 188 tabel, ograniczenia, indeksy, funkcje,
-- triggery, widoki, RLS i polityki. Pominięte: kopie zapasowe (backup_*, _kopia*, _bak*, tmp_*) i dane.
-- Uruchom raz na NOWEJ, pustej bazie Supabase (SQL Editor). Całość w jednej transakcji.
-- Cofnięcie: 001-schemat-ROLLBACK.sql. Kolejne pliki w sql/sk/ uruchamiaj po kolei (002, 003…).


-- Rozszerzenia (w Supabase zwykle już są w schemacie extensions)
create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;

-- Sekwencje
create sequence if not exists public.user_activity_daily_id_seq;
create sequence if not exists public.user_action_daily_id_seq;
create sequence if not exists public.push_subscriptions_id_seq;

-- Tabele
create table if not exists public.absences (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  employee_id uuid not null,
  start_date date not null,
  end_date date not null,
  days_count numeric(5,1) default 0 not null,
  absence_type text default 'vacation'::text not null,
  status text default 'pending'::text not null,
  reason text,
  notes text,
  approved_by text,
  approved_at timestamp with time zone,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  zla_number text,
  zla_letter text,
  sick_cause text,
  rsa_code text,
  pay_rate numeric(5,2),
  benefit_base numeric(12,2),
  amount numeric(12,2),
  paid_by text,
  paid_on date
);

create table if not exists public.accountant_referral_codes (
  id uuid default gen_random_uuid() not null,
  accountant_user_id text not null,
  code text not null,
  name text,
  is_active boolean default true,
  uses_count integer default 0,
  created_at timestamp with time zone default now(),
  expires_at timestamp with time zone
);

create table if not exists public.accounting_profiles (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  taxation_form character varying(50) default 'not_set'::character varying,
  vat_status character varying(50) default 'no_vat'::character varying,
  business_type character varying(50) default 'services'::character varying,
  has_leasing boolean default false,
  has_car boolean default false,
  has_company_phone boolean default false,
  has_foreign_subscriptions boolean default false,
  has_insurance_policies boolean default false,
  accountant_notes text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table if not exists public.activity_tab_catalog (
  path text not null,
  tab text not null,
  first_seen timestamp with time zone default now() not null,
  last_seen timestamp with time zone default now() not null
);

create table if not exists public.ai_assistant_answers (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  user_id text,
  role text,
  question text not null,
  answer text,
  model text,
  flagged boolean default false not null,
  flag_reason text,
  flag_detail text,
  rating smallint,
  comment text,
  rated_at timestamp with time zone,
  reviewed_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  channel text,
  phone text,
  escalated_at timestamp with time zone,
  admin_reply text,
  admin_replied_at timestamp with time zone,
  admin_replied_by text,
  reply_delivery jsonb,
  topic text,
  proposal text,
  forwarded_at timestamp with time zone,
  accountant_reply text,
  accountant_replied_at timestamp with time zone,
  accountant_replied_by text,
  proposal_verdict text,
  accountant_delivery jsonb,
  ai_notice boolean default false not null,
  rating_source text
);

create table if not exists public.ai_assistant_usage (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  user_id text not null,
  role text,
  model text,
  input_tokens integer,
  output_tokens integer,
  created_at timestamp with time zone default now() not null,
  channel text
);

create table if not exists public.ai_document_analysis (
  id uuid default gen_random_uuid() not null,
  whatsapp_message_id uuid,
  document_id uuid,
  analysis_type text,
  document_class text,
  confidence numeric(5,4),
  extracted_data jsonb,
  ocr_text text,
  processing_status text default 'pending'::text,
  error_message text,
  created_at timestamp with time zone default now(),
  completed_at timestamp with time zone
);

create table if not exists public.ai_intent_patterns (
  id uuid default gen_random_uuid() not null,
  intent_key text not null,
  name text not null,
  description text,
  keywords jsonb default '[]'::jsonb,
  example_phrases jsonb default '[]'::jsonb,
  action_key text,
  answer_template text,
  min_confidence integer default 60,
  requires_accountant_approval boolean default false,
  priority integer default 0,
  is_active boolean default true,
  usage_count integer default 0,
  avg_confidence numeric(5,2) default 0,
  success_rate numeric(5,2) default 0,
  wrong_classification_count integer default 0,
  last_used_at timestamp with time zone,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table if not exists public.ai_interactions (
  id uuid default gen_random_uuid() not null,
  company_id text,
  customer_user_id text,
  accountant_user_id text,
  conversation_id uuid,
  message_id uuid,
  customer_message text not null,
  detected_intent text,
  confidence numeric(5,2) default 0,
  ai_draft_answer text,
  final_answer_sent text,
  answer_source text,
  status text default 'draft_generated'::text not null,
  accountant_feedback text,
  accountant_feedback_note text,
  client_feedback text,
  response_time_ms integer,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table if not exists public.ai_phrase_stats (
  id uuid default gen_random_uuid() not null,
  phrase text not null,
  normalized_phrase text not null,
  count integer default 1,
  company_count integer default 1,
  user_count integer default 1,
  related_intents jsonb default '[]'::jsonb,
  trend text default 'stable'::text,
  last_used_at timestamp with time zone default now(),
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table if not exists public.ai_settings (
  id uuid default gen_random_uuid() not null,
  key text not null,
  value text not null,
  description text,
  updated_at timestamp with time zone default now(),
  updated_by text
);

create table if not exists public.ai_suggestions (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  user_id uuid,
  suggestion_type text not null,
  module text not null,
  description text not null,
  source_id text,
  status text default 'pending'::text not null,
  metadata jsonb default '{}'::jsonb,
  review_notes text,
  reviewed_by uuid,
  reviewed_at timestamp with time zone,
  applied_at timestamp with time zone,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table if not exists public.ai_token_usage (
  id uuid default gen_random_uuid() not null,
  company_id text,
  user_id text,
  source text not null,
  model text,
  input_tokens integer,
  output_tokens integer,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.approval_events (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  target_type text not null,
  target_id uuid not null,
  path_id uuid,
  step integer,
  action text not null,
  user_id text,
  user_name text,
  note text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.approval_paths (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  kind text not null,
  name text not null,
  min_amount numeric,
  max_amount numeric,
  category_id uuid,
  steps jsonb default '[]'::jsonb not null,
  active boolean default true not null,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.archived_invoices (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  kind text default 'sale'::text not null,
  invoice_type text default 'VAT'::text not null,
  number text not null,
  issue_date date not null,
  sale_date date,
  due_date date,
  counterparty_name text,
  counterparty_nip text,
  counterparty_address text,
  net_amount numeric(14,2) default 0 not null,
  vat_amount numeric(14,2) default 0 not null,
  gross_amount numeric(14,2) default 0 not null,
  currency text default 'PLN'::text not null,
  corrected_number text,
  items jsonb default '[]'::jsonb not null,
  source_format text not null,
  file_name text,
  batch_id uuid,
  created_by text,
  created_at timestamp with time zone default now() not null,
  ksef_number text,
  notes text,
  payment_status text,
  paid_amount numeric(14,2) default 0 not null,
  paid_at date,
  retention_amount numeric(14,2) default 0 not null,
  retention_due_date date,
  retention_released_at date
);

create table if not exists public.attendance_months (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  period text not null,
  issue_date date,
  place text,
  employer_name text,
  employer_address text,
  first_number integer default 1 not null,
  rows jsonb default '[]'::jsonb not null,
  source_text text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.attendance_worker_documents (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  worker_id uuid not null,
  name text not null,
  kind text default 'other'::text not null,
  storage_path text not null,
  mime_type text,
  size_bytes bigint,
  created_by text,
  created_at timestamp with time zone default now() not null,
  signed boolean default false not null,
  ai_summary text,
  ai_actions jsonb,
  ai_deadline date,
  important boolean default false not null,
  handled_at timestamp with time zone,
  handled_by uuid,
  e_signatures smallint,
  signed_from_id uuid,
  share_token text,
  share_expires_at timestamp with time zone,
  title text,
  doc_number text,
  issued_on date,
  valid_until date,
  expiry_reminder_month_sent_at timestamp with time zone,
  expiry_reminder_week_sent_at timestamp with time zone,
  replaced_by uuid
);

create table if not exists public.attendance_workers (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  first_name text not null,
  last_name text not null,
  pesel text,
  birth_date date,
  birth_place text,
  father_name text,
  mother_name text,
  address text,
  "position" text,
  contract_number text,
  contract_date date,
  contract_start date,
  contract_end date,
  hourly_rate numeric(10,2) default 31.40 not null,
  pit2 boolean default true not null,
  sickness_insurance boolean default false not null,
  student boolean default false not null,
  default_hours numeric(6,2),
  active boolean default true not null,
  notes text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  contract_reminder_month_sent_at timestamp with time zone,
  contract_reminder_week_sent_at timestamp with time zone,
  contract_type text default 'civil_law'::text not null,
  medical_exam_date date,
  medical_exam_valid_until date,
  medical_reminder_month_sent_at timestamp with time zone,
  medical_reminder_week_sent_at timestamp with time zone,
  contract_sign_status text,
  contract_sign_since timestamp with time zone,
  contract_sign_reminder_sent_at timestamp with time zone,
  citizenship text,
  stay_basis text,
  stay_valid_until date,
  work_basis text,
  work_valid_until date,
  legal_reminder_month_sent_at timestamp with time zone,
  legal_reminder_week_sent_at timestamp with time zone,
  phone text,
  archived_at timestamp with time zone,
  zus_pension_right text,
  zus_disability text,
  fp_relief text,
  fp_relief_until date,
  other_title boolean default false not null,
  id_doc_type text,
  id_doc_number text
);

create table if not exists public.bank_imports (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  bank_account_id uuid,
  file_name text,
  format text not null,
  date_from date,
  date_to date,
  total_count integer default 0 not null,
  new_count integer default 0 not null,
  matched_count integer default 0 not null,
  created_by text,
  created_at timestamp with time zone default now() not null,
  file_hash text,
  account_number text
);

create table if not exists public.bank_transactions (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  import_id uuid,
  bank_account_id uuid,
  booking_date date not null,
  amount numeric(15,2) not null,
  currency text default 'PLN'::text not null,
  counterparty_name text,
  counterparty_account text,
  title text,
  bank_ref text,
  dedupe_key text not null,
  status text default 'new'::text not null,
  matched_amount numeric(15,2) default 0 not null,
  created_at timestamp with time zone default now() not null,
  dedupe_key_v1 text,
  transfer_kind text,
  transfer_manual boolean default false not null,
  counter_account_id uuid,
  paired_tx_id uuid
);

create table if not exists public.cash_register_reports (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  report_type text default 'monthly'::text not null,
  period_month text not null,
  date_from date not null,
  date_to date not null,
  report_number text,
  register_number text,
  receipts_count integer,
  net_total numeric(15,2) default 0 not null,
  vat_total numeric(15,2) default 0 not null,
  gross_total numeric(15,2) default 0 not null,
  vat_breakdown jsonb default '[]'::jsonb not null,
  cancelled_count integer,
  cancelled_total numeric(15,2),
  document_id uuid,
  status text default 'ok'::text not null,
  verification_note text,
  source text default 'manual'::text not null,
  notes text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.checklist_items (
  id uuid default gen_random_uuid() not null,
  checklist_id uuid not null,
  category character varying(100) not null,
  name character varying(255) not null,
  status character varying(50) default 'expected'::character varying,
  auto_generated boolean default false,
  document_id text,
  notes text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table if not exists public.cit_adjustments (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  year integer not null,
  month integer not null,
  kind text not null,
  amount numeric(15,2) not null,
  description text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.cit_settings (
  company_id text not null,
  year integer not null,
  rate numeric(5,2) default 19 not null,
  method text default 'monthly'::text not null,
  simplified_tax numeric(15,2),
  loss_deduction numeric(15,2) default 0 not null,
  estonian boolean default false not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.client_notifications (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  user_id text,
  title text not null,
  body text not null,
  type text default 'missing_documents'::text,
  status text default 'unread'::text,
  metadata jsonb,
  notification_history_id uuid,
  created_at timestamp with time zone default now(),
  read_at timestamp with time zone,
  assigned_to text,
  forwarded_to text,
  forwarded_by text,
  forwarded_at timestamp with time zone
);

create table if not exists public.companies (
  id text not null,
  name text not null,
  nip text,
  address text,
  city text,
  postal_code text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  regon text,
  krs text,
  street text,
  voivodeship text,
  tax_form text default 'not_set'::text,
  vat_payer boolean default true,
  status text default 'active'::text,
  invoicing_mode text default 'external'::text not null,
  invoicing_mode_changed_at timestamp with time zone,
  deleted_at timestamp with time zone,
  deleted_by text,
  deleted_reason text,
  retain_until timestamp with time zone,
  invoice_categories_seeded boolean default false not null,
  legal_form text,
  ryczalt_rate numeric(4,2),
  accounting_records text,
  tax_form_legacy text,
  disabled_modules text[] default '{site_workers,cash_register}'::text[] not null,
  pkd_main text,
  ip_box boolean default false not null,
  pkd_codes jsonb default '[]'::jsonb not null,
  pkd_source text,
  pkd_updated_at timestamp with time zone,
  is_demo boolean default false not null,
  demo_kind text,
  demo_last_used_at timestamp with time zone,
  brand_color text,
  demo_wishlist jsonb,
  category_template text,
  ai_categorize boolean default false not null,
  invoice_inbox_token text,
  purchase_month_rule text,
  ksef_send_own_token_only boolean default false not null
);

create table if not exists public.company_admin_events (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  company_name text,
  company_nip text,
  action text not null,
  actor_id text,
  actor_name text,
  details jsonb default '{}'::jsonb not null,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.company_bank_accounts (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  name text,
  account_number text not null,
  bank_name text,
  swift text,
  currency text default 'PLN'::text not null,
  is_default boolean default false not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  online_banking_url text,
  kind text default 'additional'::text not null,
  source text default 'manual'::text not null,
  status text default 'active'::text not null
);

create table if not exists public.company_contracts (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  category text default 'other'::text not null,
  utility text,
  title text not null,
  counterparty_name text,
  counterparty_nip text,
  contract_number text,
  contract_date date,
  valid_from date,
  valid_to date,
  amount numeric(14,2),
  amount_period text,
  project_id uuid,
  notes text,
  file_name text,
  storage_path text,
  mime_type text,
  size_bytes bigint,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.company_invitations (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  kind text not null,
  email text,
  user_id text,
  role text default 'viewer'::text not null,
  permissions text[] default '{}'::text[] not null,
  message text,
  token text,
  status text default 'pending'::text not null,
  created_by text,
  decided_by text,
  decided_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  expires_at timestamp with time zone,
  requester_name text,
  requester_phone text,
  requester_position text
);

create table if not exists public.company_phones (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  phone_number text not null,
  contact_name text,
  is_primary boolean default false,
  receives_whatsapp boolean default true,
  can_send_documents boolean default true,
  notes text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table if not exists public.company_users (
  id text not null,
  user_id text not null,
  company_id text not null,
  role text not null,
  created_at timestamp with time zone default now(),
  roles text[] default ARRAY['viewer'::text],
  receives_whatsapp_notifications boolean default false,
  receives_panel_notifications boolean default true,
  is_primary_contact boolean default false,
  whatsapp_number text,
  notification_email text,
  can_send_missing_notifications boolean default false,
  can_receive_missing_notifications boolean default false,
  permissions text[]
);

create table if not exists public.conversations (
  id uuid default gen_random_uuid() not null,
  company_id text,
  contact_phone text not null,
  contact_name text,
  last_message_at timestamp with time zone default now(),
  last_message_preview text,
  unread_count integer default 0,
  status text default 'active'::text,
  assigned_to_user_id text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table if not exists public.costing_kit_items (
  id uuid default gen_random_uuid() not null,
  kit_id uuid not null,
  material_id uuid not null,
  consumption numeric(12,4) default 0 not null,
  reserve_pct numeric(7,2) default 10 not null,
  role text default 'aux'::text not null,
  source text default 'user'::text not null,
  proposal boolean default false not null,
  note text,
  sort integer default 0 not null
);

create table if not exists public.costing_kits (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  name text not null,
  unit text default 'm²'::text not null,
  category text,
  note text,
  source_url text,
  sort integer default 0 not null,
  updated_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.costing_material_purchases (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  ksef_invoice_id uuid not null,
  line_no integer not null,
  invoice_number text,
  seller_name text,
  issue_date date,
  line_name text not null,
  purchase_key text not null,
  unit text,
  quantity numeric(14,4),
  unit_net numeric(14,4) not null,
  package_qty numeric(12,4) default 1 not null,
  package_unit text default 'szt.'::text not null,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.costing_materials (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  name text not null,
  brand text,
  package_qty numeric(12,4) default 1 not null,
  unit text default 'kg'::text not null,
  price_net numeric(12,2) default 0 not null,
  category text,
  source text default 'user'::text not null,
  proposal boolean default false not null,
  note text,
  sort integer default 0 not null,
  updated_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  purchase_key text,
  pending_price numeric(12,2),
  pending_ref text,
  pending_note text,
  pending_at timestamp with time zone,
  pending_invoice_id uuid,
  last_purchase_ref text
);

create table if not exists public.costing_purchase_links (
  company_id text not null,
  purchase_key text not null,
  material_id uuid not null,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.costing_purchase_scans (
  ksef_invoice_id uuid not null,
  company_id text not null,
  material_lines integer default 0 not null,
  scanned_at timestamp with time zone default now() not null
);

create table if not exists public.demo_leads (
  id uuid default gen_random_uuid() not null,
  user_id text,
  name text not null,
  email text not null,
  phone text,
  company_name text,
  demo_kind text not null,
  consent_contact boolean default false not null,
  ip_hash text,
  user_agent text,
  status text default 'new'::text not null,
  note text,
  visits integer default 1 not null,
  last_seen_at timestamp with time zone default now() not null,
  created_at timestamp with time zone default now() not null,
  personalization jsonb
);

create table if not exists public.documents (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  document_type text default 'other'::text not null,
  status text default 'received'::text not null,
  file_name text not null,
  original_file_name text,
  description text,
  file_path text,
  file_url text,
  mime_type text,
  file_size bigint,
  source text default 'upload'::text,
  category text,
  month text,
  related_invoice_id text,
  ai_invoice_number text,
  ai_issue_date date,
  ai_sale_date date,
  ai_contractor_nip text,
  ai_contractor_name text,
  ai_net_amount numeric(14,2),
  ai_vat_amount numeric(14,2),
  ai_gross_amount numeric(14,2),
  ai_currency text,
  ai_category text,
  ai_confidence numeric(5,2),
  uploaded_by text,
  approved_by text,
  approved_at timestamp with time zone,
  is_test_data boolean default false not null,
  test_batch_id text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  project_id uuid,
  amount numeric(15,2),
  currency text,
  doc_date date,
  counterparty text,
  bank_transaction_id uuid,
  insurance_policy_id uuid,
  verification_status text,
  verification_note text,
  tax_authority text,
  vehicle_id uuid,
  payment_method text,
  paid_at date,
  refund_status text,
  sales_invoice_id uuid,
  ksef_invoice_id uuid,
  duplicate_of uuid,
  superseded_at timestamp with time zone,
  lease_id uuid,
  lease_doc_type text,
  purchase_ai_at timestamp with time zone,
  purchase_ai_error text,
  photo_draft_at timestamp with time zone,
  photo_draft_error text,
  photo_reviewed_at timestamp with time zone,
  photo_reviewed_by text,
  photo_doubts jsonb
);

create table if not exists public.email_inbound_blocked (
  company_id text not null,
  sender text not null,
  created_at timestamp with time zone default now() not null,
  created_by text
);

create table if not exists public.email_inbound_log (
  id uuid default gen_random_uuid() not null,
  provider_id text not null,
  company_id text not null,
  from_email text,
  subject text,
  attachments integer default 0 not null,
  saved integer default 0 not null,
  status text default 'processing'::text not null,
  note text,
  created_at timestamp with time zone default now() not null,
  message_id text,
  replied_at timestamp with time zone,
  replied_by text,
  reply_text text,
  body_text text,
  attachment_list jsonb,
  handled_at timestamp with time zone,
  handled_by text,
  handled_action text,
  opened_at timestamp with time zone
);

create table if not exists public.email_signatures (
  company_id text not null,
  user_id text not null,
  enabled boolean default true not null,
  full_name text,
  phone text,
  company_lines text,
  logo_data text,
  show_logo boolean default true not null,
  theme text default 'dark'::text not null,
  logo_token uuid default gen_random_uuid() not null,
  updated_by text,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.employees (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  first_name text not null,
  last_name text not null,
  email text,
  phone text,
  pesel text,
  "position" text,
  department text,
  hire_date date,
  birth_date date,
  street_address text,
  city text,
  postal_code text,
  status text default 'active'::text not null,
  contract_type text default 'employment_contract'::text not null,
  notes text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  zus_pension_right text,
  zus_disability text,
  fp_relief text,
  fp_relief_until date,
  id_doc_type text,
  id_doc_number text,
  waiting_exempt text,
  pit2 boolean default true not null,
  ppk boolean default false not null,
  elevated_costs boolean default false not null,
  youth_relief boolean default true not null,
  student boolean default false not null,
  education text
);

create table if not exists public.employment_contracts (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  employee_id uuid not null,
  contract_number text,
  contract_type text default 'employment_contract'::text not null,
  start_date date not null,
  end_date date,
  is_permanent boolean default false not null,
  salary_gross numeric(12,2) default 0 not null,
  salary_currency text default 'PLN'::text not null,
  salary_type text default 'monthly'::text not null,
  hours_per_week numeric(5,2) default 40 not null,
  work_location text,
  document_url text,
  is_active boolean default true not null,
  termination_date date,
  termination_reason text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.expense_refund_payees (
  company_id text not null,
  person_key text not null,
  name text not null,
  bank_account text,
  email text,
  phone text,
  updated_by text,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.faq_patterns (
  id uuid default gen_random_uuid() not null,
  intent_key character varying(100) not null,
  display_name character varying(255) not null,
  sample_questions jsonb default '[]'::jsonb,
  answer_template text,
  requires_accountant_approval boolean default true,
  category character varying(100) default 'general'::character varying,
  is_active boolean default true,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table if not exists public.fixed_asset_changes (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  asset_id uuid not null,
  change_date date not null,
  amount numeric(15,2) not null,
  document_number text,
  note text,
  created_by text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.fixed_asset_skips (
  company_id text not null,
  ksef_invoice_id uuid not null,
  line_no text default ''::text not null,
  skipped_by text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.fixed_assets (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  kind text default 'st'::text not null,
  name text not null,
  inventory_number text,
  kst text,
  acquisition_date date,
  commissioning_date date not null,
  document_number text,
  ksef_invoice_id uuid,
  initial_value numeric(15,2) not null,
  method text default 'linear'::text not null,
  rate numeric(6,2) default 20 not null,
  degressive_factor numeric(3,1),
  opening_depreciation numeric(15,2) default 0 not null,
  opening_month text,
  cost_limit numeric(15,2),
  liquidation_date date,
  liquidation_reason text,
  location text,
  person_responsible text,
  notes text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  ksef_line_no text
);

create table if not exists public.gl_accounts (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  number text not null,
  name text not null,
  type text default 'aktywno-pasywne'::text not null,
  bs_position text,
  bs_position_credit text,
  pl_position text,
  settlement boolean default false not null,
  is_active boolean default true not null,
  created_at timestamp with time zone default now() not null,
  tax_flag text,
  jpk_marker text,
  jpk_marker2 text,
  jpk_pd text
);

create table if not exists public.gl_entries (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  year integer not null,
  journal text default 'PK'::text not null,
  entry_no integer,
  doc_number text not null,
  doc_date date not null,
  operation_date date,
  booking_date date not null,
  description text not null,
  counterparty_nip text,
  counterparty_name text,
  status text default 'buffer'::text not null,
  source_key text,
  created_by text,
  posted_by text,
  posted_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.gl_fiscal_years (
  company_id text not null,
  year integer not null,
  start_date date not null,
  end_date date not null,
  status text default 'open'::text not null,
  closed_at timestamp with time zone,
  closed_by text
);

create table if not exists public.gl_jpk_settings (
  company_id text not null,
  tax_office_code text,
  voivodeship text,
  county text,
  commune text,
  street text,
  house_no text,
  flat_no text,
  city text,
  postal_code text,
  updated_by text,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.gl_lines (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  entry_id uuid not null,
  account_number text not null,
  side text not null,
  amount numeric(15,2) not null,
  description text,
  counterparty_nip text,
  counterparty_name text,
  settlement_doc text,
  due_date date,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.hr_alerts (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  alert_type text default 'other'::text not null,
  title text not null,
  description text,
  employee_id uuid,
  contract_id uuid,
  alert_date date default CURRENT_DATE not null,
  due_date date,
  status text default 'active'::text not null,
  priority text default 'normal'::text not null,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.hr_contract_templates (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  name text not null,
  kind text not null,
  body text not null,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.hr_documents (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  employee_id uuid,
  document_type text default 'other'::text not null,
  document_name text not null,
  document_url text,
  upload_date timestamp with time zone default now() not null,
  expiry_date date,
  status text default 'active'::text not null,
  notes text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.insurance_history_requests (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  employee_id uuid not null,
  token text not null,
  expires_at timestamp with time zone not null,
  completed_at timestamp with time zone,
  created_by text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.insurance_periods (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  employee_id uuid not null,
  date_from date not null,
  date_to date,
  payer text,
  source text default 'manual'::text not null,
  created_by text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.insurance_policies (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  policy_number text not null,
  policy_type text not null,
  status text default 'active'::text not null,
  insurer_name text not null,
  insured_object text,
  start_date date not null,
  end_date date not null,
  premium_amount numeric(10,2) default 0 not null,
  premium_frequency text default 'annual'::text not null,
  next_payment_date date,
  next_payment_amount numeric(10,2),
  agent_name text,
  agent_phone text,
  agent_email text,
  document_url text,
  notes text,
  source text default 'manual'::text not null,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  reminders_enabled boolean default true not null,
  reminder_month_sent_at timestamp with time zone,
  reminder_week_sent_at timestamp with time zone,
  document_name text,
  payment_confirmation_url text,
  payment_confirmation_name text,
  payment_confirmed_at timestamp with time zone,
  payment_due_date date,
  payment_reminder_sent_on date,
  vehicle_id uuid
);

create table if not exists public.integration_requests (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  user_id uuid not null,
  system_name text not null,
  description text not null,
  priority text default 'medium'::text not null,
  contact_email text not null,
  status text default 'new'::text not null,
  notes text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table if not exists public.intent_patterns (
  id uuid default gen_random_uuid() not null,
  intent_type text not null,
  pattern text not null,
  pattern_type text default 'contains'::text,
  priority integer default 10,
  is_active boolean default true,
  description text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  created_by text
);

create table if not exists public.intent_responses (
  id uuid default gen_random_uuid() not null,
  intent_type text not null,
  response_template text not null,
  is_default boolean default false,
  is_active boolean default true,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table if not exists public.intent_usage_logs (
  id uuid default gen_random_uuid() not null,
  intent_type text not null,
  pattern_matched text,
  phone_number text,
  message_preview text,
  created_at timestamp with time zone default now()
);

create table if not exists public.invoice_categories (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  name text not null,
  color text default 'slate'::text not null,
  sort_order integer default 0 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  archived_at timestamp with time zone,
  cost_spread text,
  spread_months smallint
);

create table if not exists public.invoice_contractors (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  name text not null,
  nip text,
  tax_id text,
  address text,
  postal_code text,
  city text,
  country text default 'PL'::text not null,
  email text,
  phone text,
  source text default 'import'::text not null,
  batch_id uuid,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.invoice_counters (
  company_id text not null,
  series text not null,
  period text not null,
  last_number integer default 0 not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.invoice_deductions (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  invoice_id uuid,
  ksef_invoice_id uuid,
  contract_id uuid,
  kind text not null,
  label text not null,
  amount numeric(15,2) not null,
  due_date date,
  payment_id uuid,
  created_by text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.invoice_emails (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  invoice_id uuid,
  kind text default 'invoice'::text not null,
  to_email text not null,
  cc text,
  subject text not null,
  body text,
  status text default 'sent'::text not null,
  provider_id text,
  error text,
  created_by text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.invoice_line_allocations (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  invoice_id uuid not null,
  line_no integer not null,
  name text default ''::text not null,
  quantity text,
  unit text,
  vat_rate text,
  net_amount numeric(15,2) default 0 not null,
  gross_amount numeric(15,2) default 0 not null,
  project_id uuid,
  category_id uuid,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  scope_id uuid
);

create table if not exists public.invoice_products (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  name text not null,
  kind text default 'service'::text not null,
  unit text default 'szt.'::text not null,
  net_price numeric(18,4) default 0 not null,
  vat_rate text default '23'::text not null,
  currency text default 'PLN'::text not null,
  pkwiu text,
  gtu text,
  active boolean default true not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  category text,
  description text,
  cost_base_material numeric(15,4),
  cost_aux_material numeric(15,4),
  cost_labor numeric(15,4),
  kit_id uuid,
  cost_labor_proposal boolean default false not null,
  cost_labor_note text,
  department_id uuid,
  department_ai boolean default false not null
);

create table if not exists public.invoice_scopes (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  name text not null,
  color text default 'slate'::text not null,
  sort_order integer default 0 not null,
  archived_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.invoice_settings (
  company_id text not null,
  number_pattern text default '{NR}/{MM}/{RRRR}'::text not null,
  number_reset text default 'monthly'::text not null,
  correction_pattern text default 'KOR/{NR}/{MM}/{RRRR}'::text not null,
  default_payment_days integer default 14 not null,
  default_payment_method text default 'transfer'::text not null,
  default_place_of_issue text,
  default_calc_from text default 'net'::text not null,
  default_notes text,
  seller_email text,
  seller_phone text,
  seller_country text default 'PL'::text not null,
  updated_at timestamp with time zone default now() not null,
  logo_data text,
  email_subject text,
  email_body text,
  email_reply_to text,
  email_copy_to_self boolean default false not null,
  reminders_enabled boolean default false not null,
  reminder_before_days integer default 3 not null,
  reminder_after_days integer[] default '{1,7,14}'::integer[] not null,
  reminder_subject text,
  reminder_body text,
  jpk_period text default 'M'::text not null,
  jpk_tax_office text,
  jpk_taxpayer_kind text default 'company'::text not null,
  jpk_first_name text,
  jpk_last_name text,
  jpk_birth_date date,
  jpk_email text,
  jpk_phone text,
  jpk_tax_basis text default 'sale'::text not null,
  bdo_number text,
  invoice_language text default 'pl'::text not null,
  only_this_app boolean default false not null,
  only_this_app_since date,
  eori_number text
);

create table if not exists public.invoice_stores (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  name text not null,
  color text default 'slate'::text not null,
  sort_order integer default 0 not null,
  archived_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.jpk_files (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  variant text not null,
  year integer not null,
  month integer not null,
  purpose integer default 1 not null,
  has_declaration boolean default false not null,
  tax_due numeric(14,2) default 0 not null,
  tax_deductible numeric(14,2) default 0 not null,
  to_pay integer default 0 not null,
  excess integer default 0 not null,
  carry_over integer default 0 not null,
  refund boolean default false not null,
  sales_count integer default 0 not null,
  purchase_count integer default 0 not null,
  xml text not null,
  created_by text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.kpir_entries (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  entry_date date not null,
  doc_number text not null,
  ksef_number text,
  counterparty_nip text,
  counterparty_country text,
  counterparty_name text,
  counterparty_address text,
  description text not null,
  k7 numeric(15,2) default 0 not null,
  k8 numeric(15,2) default 0 not null,
  k10 numeric(15,2) default 0 not null,
  k11 numeric(15,2) default 0 not null,
  k12 numeric(15,2) default 0 not null,
  k13 numeric(15,2) default 0 not null,
  k15 numeric(15,2) default 0 not null,
  k16 numeric(15,2) default 0 not null,
  k16_desc text,
  notes text,
  ryczalt_rate numeric(5,2),
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.kpir_inventories (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  inventory_date date not null,
  amount numeric(15,2) default 0 not null,
  note text,
  created_by text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.kpir_overrides (
  company_id text not null,
  source_key text not null,
  excluded boolean default false not null,
  ryczalt_rate numeric(5,2),
  updated_by text,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.ksef_auth_sessions (
  id uuid default gen_random_uuid() not null,
  session_id text not null,
  company_id text not null,
  nip text not null,
  status text default 'pending'::text,
  challenge_data jsonb,
  ksef_session_token text,
  created_at timestamp with time zone default now(),
  expires_at timestamp with time zone default (now() + '24:00:00'::interval),
  completed_at timestamp with time zone,
  error_message text
);

create table if not exists public.ksef_credentials (
  id uuid default gen_random_uuid() not null,
  kind text not null,
  company_id text,
  user_id text,
  user_name text,
  nip text,
  encrypted text not null,
  can_read boolean default false not null,
  can_write boolean default false not null,
  valid_until timestamp with time zone,
  consent_at timestamp with time zone,
  last_used_at timestamp with time zone,
  last_error text,
  created_at timestamp with time zone default now() not null,
  revoked_at timestamp with time zone,
  permissions text[],
  company_checks jsonb default '{}'::jsonb not null
);

create table if not exists public.ksef_error_logs (
  id uuid default gen_random_uuid() not null,
  user_id uuid,
  organization_id uuid,
  nip text not null,
  endpoint text not null,
  http_status_code integer,
  ksef_error_code text,
  ksef_error_description text,
  ksef_error_details jsonb,
  retry_after integer,
  request_body text,
  response_body jsonb,
  environment text default 'production'::text,
  created_at timestamp with time zone default now(),
  resolved_at timestamp with time zone,
  is_resolved boolean default false
);

create table if not exists public.ksef_imported_invoices (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  ksef_number text not null,
  invoice_number text not null,
  issue_date date,
  invoicing_date timestamp with time zone,
  acquisition_date timestamp with time zone,
  permanent_storage_date timestamp with time zone,
  seller_nip text,
  seller_name text,
  buyer_identifier_type text,
  buyer_identifier_value text,
  buyer_nip text,
  buyer_name text,
  net_amount numeric(15,2) default 0 not null,
  vat_amount numeric(15,2) default 0 not null,
  gross_amount numeric(15,2) default 0 not null,
  currency text default 'PLN'::text,
  invoicing_mode text,
  invoice_type text,
  form_code text,
  is_self_invoicing boolean default false,
  has_attachment boolean default false,
  invoice_hash text,
  subject_type text not null,
  status text default 'imported'::text not null,
  notes text,
  tags text[],
  imported_at timestamp with time zone default now() not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  review_status text default 'new'::text not null,
  payment_status text default 'unpaid'::text not null,
  paid_amount numeric(15,2),
  paid_at date,
  booking_type text default 'none'::text not null,
  kpir_category text,
  booking_date date,
  booked_at timestamp with time zone,
  booked_by text,
  vat_deduction text,
  xml_content text,
  xml_downloaded_at timestamp with time zone,
  source text default 'manual'::text not null,
  reviewed_by text,
  reviewed_at timestamp with time zone,
  project_id uuid,
  retention_amount numeric(15,2) default 0 not null,
  retention_due_date date,
  retention_released_at date,
  category_id uuid,
  due_date date,
  due_date_checked_at timestamp with time zone,
  cost_split boolean default false not null,
  cost_spread text,
  spread_months smallint,
  spread_start date,
  scope_id uuid,
  vehicle_id uuid,
  store_id uuid,
  import_batch_id uuid,
  category_ai boolean default false not null,
  category_ai_checked_at timestamp with time zone,
  payment_method text,
  refund_status text,
  xml_error text,
  xml_error_at timestamp with time zone,
  xml_attempts smallint default 0 not null,
  lease_id uuid,
  exchange_rate numeric(12,6),
  exchange_rate_date date,
  exchange_rate_table text,
  exchange_rate_source text,
  vat_in_pln boolean default false not null,
  net_pln numeric generated always as (
CASE
    WHEN (COALESCE(currency, 'PLN'::text) = 'PLN'::text) THEN net_amount
    ELSE round((COALESCE(net_amount, (0)::numeric) * COALESCE(exchange_rate, (1)::numeric)), 2)
END) stored,
  vat_pln numeric generated always as (
CASE
    WHEN ((COALESCE(currency, 'PLN'::text) = 'PLN'::text) OR vat_in_pln) THEN vat_amount
    ELSE round((COALESCE(vat_amount, (0)::numeric) * COALESCE(exchange_rate, (1)::numeric)), 2)
END) stored,
  gross_pln numeric generated always as (
CASE
    WHEN (COALESCE(currency, 'PLN'::text) = 'PLN'::text) THEN gross_amount
    WHEN vat_in_pln THEN (round((COALESCE(net_amount, (0)::numeric) * COALESCE(exchange_rate, (1)::numeric)), 2) + COALESCE(vat_amount, (0)::numeric))
    ELSE round((COALESCE(gross_amount, (0)::numeric) * COALESCE(exchange_rate, (1)::numeric)), 2)
END) stored,
  origin text default 'ksef'::text not null,
  document_id uuid,
  project_ai boolean default false not null,
  ai_description text,
  description_status text,
  suggested_project_id uuid,
  submitted_by text,
  described_by text,
  described_at timestamp with time zone,
  ksef_role text,
  approval_path_id uuid,
  approval_step integer,
  approval_status text,
  refund_to text,
  refunded_at date,
  photo_review_status text,
  photo_reviewed_at timestamp with time zone,
  photo_reviewed_by text
);

create table if not exists public.ksef_integrations (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  nip text not null,
  enabled boolean default false,
  environment text default 'production'::text,
  auth_method text default 'token'::text,
  encrypted_token text,
  encrypted_certificate_reference text,
  can_receive_invoices boolean default true,
  can_send_invoices boolean default false,
  connection_status text default 'not_connected'::text,
  last_verified_at timestamp with time zone,
  last_sync_at timestamp with time zone,
  last_error text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  certificate_status text default 'brak'::text,
  certificate_requested_at timestamp with time zone,
  certificate_valid_from timestamp with time zone,
  certificate_valid_to timestamp with time zone,
  encrypted_private_key_reference text,
  last_connection_test_at timestamp with time zone,
  last_connection_test_status text,
  last_status_check_at timestamp with time zone,
  last_permission_check_details jsonb,
  ksef_session_reference text,
  ksef_response_at timestamp with time zone,
  ksef_account_id text,
  authorization_id text,
  permissions_saved_at timestamp with time zone,
  read_permission_reference text,
  write_permission_reference text,
  last_status_message text,
  access_token text,
  refresh_token text,
  token_valid_until timestamp with time zone,
  auto_sync_enabled boolean default true not null,
  auto_sync_days_back integer default 7 not null,
  last_auto_sync_at timestamp with time zone,
  last_auto_sync_status text,
  last_auto_sync_message text,
  sync_subject_types text[],
  sync_start_date date
);

create table if not exists public.ksef_send_passes (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  user_id text not null,
  user_name text,
  granted_by text,
  granted_by_name text,
  reason text,
  valid_until timestamp with time zone not null,
  created_at timestamp with time zone default now() not null,
  revoked_at timestamp with time zone,
  revoked_by_name text,
  used_count integer default 0 not null,
  last_used_at timestamp with time zone
);

create table if not exists public.ksef_sync_runs (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  trigger text default 'cron'::text not null,
  triggered_by text,
  started_at timestamp with time zone default now() not null,
  finished_at timestamp with time zone,
  status text default 'running'::text not null,
  date_from timestamp with time zone,
  date_to timestamp with time zone,
  fetched_count integer default 0 not null,
  created_count integer default 0 not null,
  message text
);

create table if not exists public.ksef_xml_runs (
  id uuid default gen_random_uuid() not null,
  trigger text default 'manual'::text not null,
  status text default 'running'::text not null,
  started_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  finished_at timestamp with time zone,
  hop integer default 0 not null,
  total_at_start integer default 0 not null,
  downloaded integer default 0 not null,
  failed integer default 0 not null,
  current_company_id uuid,
  message text,
  companies jsonb default '{}'::jsonb not null
);

create table if not exists public.late_document_alerts (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  document_id uuid,
  kind text not null,
  invoice_id uuid,
  doc_label text not null,
  month text not null,
  reasons jsonb default '[]'::jsonb not null,
  vat_delta numeric(14,2) default 0 not null,
  revenue_delta numeric(14,2) default 0 not null,
  cost_delta numeric(14,2) default 0 not null,
  tax_delta numeric(14,2) default 0 not null,
  tax_label text,
  options jsonb default '[]'::jsonb not null,
  status text default 'open'::text not null,
  decision text,
  decision_note text,
  decided_by text,
  decided_at timestamp with time zone,
  created_by text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.leases (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  subject_kind text default 'vehicle'::text not null,
  subject_name text,
  vehicle_id uuid,
  fixed_asset_id uuid,
  lessor_name text not null,
  lessor_nip text,
  contract_number text,
  lease_type text default 'operating'::text not null,
  start_date date,
  end_date date,
  installments_count integer,
  installment_net numeric(12,2),
  initial_payment_net numeric(12,2),
  buyout_net numeric(12,2),
  subject_value_net numeric(12,2),
  currency text default 'PLN'::text not null,
  vat_deduction text default '100'::text not null,
  car_category text,
  emission text,
  document_id uuid,
  bought_out_at date,
  notes text,
  end_reminder_sent_at timestamp with time zone,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.legal_params (
  kind text not null,
  year integer not null,
  "values" jsonb default '{}'::jsonb not null,
  updated_by text,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.message_attachments (
  id uuid default gen_random_uuid() not null,
  message_id uuid not null,
  thread_id uuid not null,
  company_id text not null,
  uploaded_by text,
  file_name text not null,
  file_path text not null,
  mime_type text,
  file_size bigint,
  needs_signature boolean default false not null,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.message_signatures (
  id uuid default gen_random_uuid() not null,
  attachment_id uuid not null,
  thread_id uuid not null,
  user_id text not null,
  status text not null,
  note text,
  signed_file_name text,
  signed_file_path text,
  ip_address text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.message_templates (
  id uuid default gen_random_uuid() not null,
  name text not null,
  body text not null,
  category text,
  variables text[],
  is_active boolean default true,
  created_by_user_id text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table if not exists public.message_thread_members (
  thread_id uuid not null,
  user_id text not null,
  last_read_at timestamp with time zone,
  added_at timestamp with time zone default now() not null
);

create table if not exists public.message_threads (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  subject text not null,
  created_by text,
  last_message_at timestamp with time zone default now() not null,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.messages (
  id uuid default gen_random_uuid() not null,
  thread_id uuid not null,
  company_id text not null,
  sender_id text,
  body text default ''::text not null,
  created_at timestamp with time zone default now() not null,
  reply_to_id uuid
);

create table if not exists public.mf_submissions (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  source text not null,
  source_id text not null,
  label text,
  env text default 'prod'::text not null,
  method text not null,
  status text default 'prepared'::text not null,
  file_name text not null,
  init_upload text not null,
  parts jsonb,
  reference_number text,
  status_code integer,
  status_text text,
  upo text,
  error text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.miska_chat_history (
  user_id text not null,
  company_id text not null,
  messages jsonb default '[]'::jsonb not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.miska_conversations (
  id uuid default gen_random_uuid() not null,
  created_at timestamp with time zone default now() not null,
  channel text not null,
  company_id text,
  company_name text,
  user_id text,
  user_name text,
  phone text,
  question text default ''::text not null,
  answer text,
  route text,
  intent text,
  confidence integer,
  status text default 'ok'::text not null,
  error text,
  response_ms integer,
  answered_at timestamp with time zone,
  has_media boolean default false not null,
  whatsapp_message_id text,
  invoice_id text,
  model text,
  input_tokens integer,
  output_tokens integer
);

create table if not exists public.miska_knowledge (
  id uuid default gen_random_uuid() not null,
  question text not null,
  answer text not null,
  company_id text,
  source_answer_id uuid,
  active boolean default true not null,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.month_closing_changes (
  id uuid default gen_random_uuid() not null,
  closing_id uuid not null,
  company_id text not null,
  month text not null,
  item_key text not null,
  source text not null,
  kind text not null,
  label text not null,
  vat_delta numeric(14,2) default 0 not null,
  income_delta numeric(14,2) default 0 not null,
  tax_delta numeric(14,2) default 0 not null,
  acknowledged_at timestamp with time zone,
  acknowledged_by text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.month_closings (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  month text not null,
  status text default 'closed'::text not null,
  closed_at timestamp with time zone default now() not null,
  closed_by text,
  reopened_at timestamp with time zone,
  reopened_by text,
  snapshot jsonb default '{}'::jsonb not null,
  current_totals jsonb default '{}'::jsonb not null,
  items jsonb default '{}'::jsonb not null,
  last_check_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.monthly_checklists (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  month character varying(7) not null,
  month_status character varying(50) default 'dokumenty_niekompletne'::character varying,
  client_confirmed_complete boolean default false,
  client_confirmed_at timestamp with time zone,
  client_confirmed_by text,
  detected_missing_items jsonb default '[]'::jsonb,
  accountant_notes text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table if not exists public.notification_history (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  sent_by_user_id text not null,
  sent_to_user_id text,
  month text not null,
  missing_documents jsonb not null,
  channel text not null,
  whatsapp_message_sid text,
  status text default 'sent'::text,
  created_at timestamp with time zone default now(),
  read_at timestamp with time zone,
  resolved_at timestamp with time zone
);

create table if not exists public.offer_costing_settings (
  company_id text not null,
  enabled boolean default true not null,
  waste_pct numeric(7,2) default 10 not null,
  overhead_pct numeric(7,2) default 32 not null,
  profit_pct numeric(7,2) default 15 not null,
  updated_by text,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.offer_item_synonyms (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  product_id uuid not null,
  phrase text not null,
  phrase_norm text not null,
  uses integer default 1 not null,
  created_by text,
  created_at timestamp with time zone default now() not null,
  last_used_at timestamp with time zone default now() not null
);

create table if not exists public.office_client_settings (
  company_id text not null,
  accountant_user_id text,
  hr_user_id text,
  tax_reminder_days integer,
  documents_reminder_day integer,
  documents_reminder_sent_month text,
  updated_by text,
  updated_at timestamp with time zone default now() not null,
  monthly_fee numeric(12,2)
);

create table if not exists public.office_saved_views (
  id uuid default gen_random_uuid() not null,
  user_id text not null,
  name text not null,
  config jsonb default '{}'::jsonb not null,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.office_staff_rates (
  user_id text not null,
  hourly_cost numeric(10,2) not null,
  updated_by text,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.office_status_marks (
  company_id text not null,
  period text not null,
  kind text not null,
  status text not null,
  updated_by text,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.office_time_auto (
  user_id text not null,
  company_id text not null,
  work_date date not null,
  seconds integer default 0 not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.office_time_entries (
  id uuid default gen_random_uuid() not null,
  user_id text not null,
  company_id text not null,
  work_date date not null,
  started_at timestamp with time zone,
  ended_at timestamp with time zone,
  minutes integer default 0 not null,
  note text,
  source text default 'manual'::text not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.office_time_settings (
  user_id text not null,
  min_hourly_rate numeric(10,2) default 100 not null,
  updated_at timestamp with time zone default now() not null,
  hidden_counters text[] default '{}'::text[] not null
);

create table if not exists public.payroll_ai_validations (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  payroll_list_id uuid,
  validation_type text,
  severity text,
  message text,
  suggested_action text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.payroll_audit_log (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  payroll_list_id uuid,
  action text not null,
  entity_type text not null,
  changes jsonb,
  changed_by text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.payroll_entries (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  payroll_list_id uuid not null,
  employee_id uuid not null,
  contract_id uuid,
  contract_type text default 'employment_contract'::text not null,
  civil_law_type text,
  gross_salary numeric(12,2) default 0 not null,
  bonuses numeric(12,2) default 0 not null,
  other_earnings numeric(12,2) default 0 not null,
  zus_employee numeric(12,2) default 0 not null,
  zus_employer numeric(12,2) default 0 not null,
  zus_ppk numeric(12,2) default 0 not null,
  pit_tax numeric(12,2) default 0 not null,
  pit_tax_advanced numeric(12,2) default 0 not null,
  pfron_contribution numeric(12,2) default 0 not null,
  health_insurance numeric(12,2) default 0 not null,
  social_security numeric(12,2) default 0 not null,
  other_deductions numeric(12,2) default 0 not null,
  net_salary numeric(12,2) default 0 not null,
  costs_amount numeric(12,2),
  status text default 'draft'::text not null,
  notes text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  details jsonb
);

create table if not exists public.payroll_lists (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  name text not null,
  pay_period_start date not null,
  pay_period_end date not null,
  payment_date date,
  status text default 'draft'::text not null,
  total_gross numeric(14,2) default 0 not null,
  total_net numeric(14,2) default 0 not null,
  total_company_contributions numeric(14,2) default 0 not null,
  notes text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.personal_access_grants (
  id uuid default gen_random_uuid() not null,
  owner_user_id text not null,
  advisor_email text not null,
  advisor_id uuid,
  advisor_name text,
  status text default 'active'::text not null,
  created_at timestamp with time zone default now() not null,
  revoked_at timestamp with time zone
);

create table if not exists public.personal_accounts (
  user_id text not null,
  first_name text,
  last_name text,
  tax_office text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.personal_ai_usage (
  id uuid default gen_random_uuid() not null,
  user_id text not null,
  question text not null,
  question_norm text not null,
  answer text,
  repeated boolean default false not null,
  model text,
  input_tokens integer,
  output_tokens integer,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.personal_plans (
  user_id text not null,
  plan text default 'free'::text not null,
  valid_until date,
  extra_questions integer default 0 not null,
  requested_plan text,
  requested_at timestamp with time zone,
  note text,
  updated_by text,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.personal_tax_documents (
  id uuid default gen_random_uuid() not null,
  user_id text not null,
  year integer,
  kind text default 'INNE'::text not null,
  payer_name text,
  file_name text,
  file_path text,
  mime text,
  extracted jsonb default '{}'::jsonb not null,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.pit_declarations (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  payroll_list_id uuid,
  declaration_type text not null,
  status text default 'draft'::text not null,
  tax_year integer not null,
  employee_id uuid,
  gross_income numeric(14,2) default 0 not null,
  tax_withheld numeric(14,2) default 0 not null,
  document_url text,
  notes text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.pit_settings (
  company_id text not null,
  year integer not null,
  zus_variant text default 'duzy'::text not null,
  zus_sickness boolean default false not null,
  zus_base_override numeric(12,2),
  zus_accident_rate numeric(5,2),
  zus_deduct boolean default true not null,
  settlement_period text default 'monthly'::text not null,
  income_share numeric(5,2) default 100 not null,
  loss_deduction numeric(15,2) default 0 not null,
  ryczalt_default_rate numeric(5,2),
  kasowy_pit boolean default false not null,
  inventory_start numeric(15,2),
  inventory_end numeric(15,2),
  owner_first_name text,
  owner_last_name text,
  owner_birth_date date,
  tax_office_code text,
  updated_by text,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.pkd_checks (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  checked_at timestamp with time zone default now() not null,
  trigger text default 'manual'::text not null,
  checked_by text,
  period_from date,
  period_to date,
  services_count integer default 0 not null,
  issues_count integer default 0 not null,
  result jsonb default '{}'::jsonb not null
);

create table if not exists public.privacy_consents (
  id uuid default gen_random_uuid() not null,
  user_id text not null,
  policy_version text not null,
  accepted_at timestamp with time zone default now() not null,
  ip text,
  user_agent text
);

create table if not exists public.product_departments (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  name text not null,
  sort integer default 0 not null,
  is_fallback boolean default false not null,
  created_by text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.project_contracts (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  project_id uuid not null,
  counterparty_name text,
  counterparty_nip text,
  contract_number text,
  contract_date date,
  subject text,
  contract_value numeric(15,2),
  file_name text,
  storage_path text,
  mime_type text,
  size_bytes bigint,
  ai_status text default 'none'::text not null,
  ai_note text,
  ai_read_at timestamp with time zone,
  retention_base text default 'gross'::text not null,
  retention_short_percent numeric(5,2),
  retention_short_days integer,
  retention_short_text text,
  retention_short_due_date date,
  short_reminder_sent_at timestamp with time zone,
  retention_long_percent numeric(5,2),
  retention_long_months integer,
  retention_long_text text,
  deductions jsonb default '[]'::jsonb not null,
  payment_days integer,
  other_terms text,
  status text default 'draft'::text not null,
  confirmed_at timestamp with time zone,
  confirmed_by text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.project_expenses (
  id uuid default gen_random_uuid() not null,
  project_id uuid not null,
  company_id text not null,
  expense_date date default CURRENT_DATE not null,
  title text not null,
  contractor text,
  payment_method text,
  amount numeric(14,2) not null,
  notes text,
  created_by text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.projects (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  name text not null,
  buyer_name text,
  buyer_nip text,
  contract_number text,
  start_date date,
  end_date date,
  retention_percent numeric(5,2),
  reminder_years integer default 0 not null,
  reminder_months integer default 0 not null,
  retention_due_date date,
  reminder_sent_at timestamp with time zone,
  status text default 'active'::text not null,
  notes text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  off_books boolean default false not null
);

create table if not exists public.protocol_project_requests (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  writer_id uuid not null,
  project_name text not null,
  note text,
  status text default 'pending'::text not null,
  project_id uuid,
  created_at timestamp with time zone default now() not null,
  decided_at timestamp with time zone,
  decided_by text
);

create table if not exists public.protocol_writer_projects (
  writer_id uuid not null,
  project_id uuid not null,
  company_id text not null,
  created_by text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.protocol_writers (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  user_id text,
  name text not null,
  email text,
  defaults jsonb default '{}'::jsonb not null,
  token text,
  status text default 'invited'::text not null,
  created_by text,
  created_at timestamp with time zone default now() not null,
  accepted_at timestamp with time zone
);

create table if not exists public.public_tender_marks (
  company_id text not null,
  tender_id uuid not null,
  status text not null,
  created_by text,
  updated_at timestamp with time zone default now() not null,
  offer_id uuid,
  files jsonb default '[]'::jsonb not null,
  outcome text,
  our_price numeric(14,2)
);

create table if not exists public.public_tender_sync (
  source text not null,
  cursor_at timestamp with time zone,
  last_run_at timestamp with time zone,
  last_result jsonb
);

create table if not exists public.public_tenders (
  id uuid default gen_random_uuid() not null,
  source text not null,
  source_id text not null,
  kind text default 'notice'::text not null,
  tender_id text,
  title text not null,
  description text,
  buyer_name text,
  buyer_city text,
  buyer_province text,
  buyer_nip text,
  order_type text,
  cpv_main text,
  cpv_codes text[] default '{}'::text[] not null,
  category text,
  published_at timestamp with time zone not null,
  deadline_at timestamp with time zone,
  value_amount numeric(16,2),
  value_currency text,
  wadium_amount numeric(16,2),
  below_eu boolean,
  notice_url text,
  notice_pdf_url text,
  procedure_url text,
  submission_url text,
  documents jsonb default '[]'::jsonb not null,
  result_status text,
  result_winner text,
  result_price numeric(16,2),
  result_offers integer,
  result_min_price numeric(16,2),
  result_max_price numeric(16,2),
  result_published_at timestamp with time zone,
  result_notice_url text,
  dedupe_key text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.purchase_invoice_payments (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  ksef_invoice_id uuid not null,
  bank_transaction_id uuid,
  amount numeric(15,2) not null,
  payment_date date default CURRENT_DATE not null,
  split_payment boolean default false not null,
  vat_amount numeric(15,2),
  source text default 'bank_file'::text not null,
  note text,
  created_by text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.push_subscriptions (
  id bigint default nextval('push_subscriptions_id_seq'::regclass) not null,
  user_id text not null,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamp with time zone default now() not null,
  last_used_at timestamp with time zone
);

create table if not exists public.record_comments (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  target_type text not null,
  target_id uuid not null,
  visibility text default 'client'::text not null,
  body text not null,
  author_id text,
  author_name text,
  created_at timestamp with time zone default now() not null,
  deleted_at timestamp with time zone
);

create table if not exists public.recurring_invoices (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  template_invoice_id uuid,
  name text not null,
  frequency text default 'monthly'::text not null,
  interval_count integer default 1 not null,
  next_run date not null,
  anchor_day integer,
  end_date date,
  max_count integer,
  generated_count integer default 0 not null,
  sale_date_mode text default 'issue'::text not null,
  payment_days integer default 14 not null,
  auto_issue boolean default true not null,
  auto_ksef boolean default false not null,
  auto_email boolean default false not null,
  active boolean default true not null,
  last_run_at timestamp with time zone,
  last_invoice_id uuid,
  last_error text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  usage_company_id text,
  usage_items text[] default '{}'::text[] not null,
  buyer_company_id text,
  service_items jsonb,
  buyer_email text,
  service_exemption_basis text
);

create table if not exists public.sales_invoice_attachments (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  invoice_id uuid,
  ksef_invoice_id uuid,
  kind text default 'work_protocol'::text not null,
  file_name text not null,
  storage_path text not null,
  mime_type text,
  size_bytes bigint,
  uploaded_by text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.sales_invoice_items (
  id uuid default gen_random_uuid() not null,
  invoice_id uuid not null,
  "position" integer default 1 not null,
  is_before boolean default false not null,
  product_id uuid,
  name text not null,
  pkwiu text,
  gtu text,
  unit text default 'szt.'::text not null,
  quantity numeric(18,6) default 1 not null,
  unit_price numeric(18,4) default 0 not null,
  discount_pct numeric(7,4) default 0 not null,
  vat_rate text default '23'::text not null,
  net numeric(15,2) default 0 not null,
  vat numeric(15,2) default 0 not null,
  gross numeric(15,2) default 0 not null,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.sales_invoice_payments (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  invoice_id uuid,
  ksef_invoice_id uuid,
  amount numeric(15,2) not null,
  payment_date date default CURRENT_DATE not null,
  method text default 'transfer'::text not null,
  kind text default 'payment'::text not null,
  note text,
  source text default 'manual'::text not null,
  bank_transaction_id uuid,
  created_by text,
  created_at timestamp with time zone default now() not null,
  archived_invoice_id uuid,
  import_batch_id uuid
);

create table if not exists public.sales_invoices (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  kind text default 'VAT'::text not null,
  status text default 'draft'::text not null,
  number text,
  number_seq integer,
  number_period text,
  issue_date date default CURRENT_DATE not null,
  sale_date date,
  place_of_issue text,
  due_date date,
  payment_method text default 'transfer'::text not null,
  payment_status text default 'unpaid'::text not null,
  paid_amount numeric(15,2) default 0 not null,
  bank_account_id uuid,
  bank_account text,
  currency text default 'PLN'::text not null,
  exchange_rate numeric(12,6),
  exchange_rate_date date,
  exchange_rate_table text,
  calc_from text default 'net'::text not null,
  seller jsonb default '{}'::jsonb not null,
  buyer_id_type text default 'NIP'::text not null,
  buyer_nip text,
  buyer_eu_code text,
  buyer_tax_id text,
  buyer_name text,
  buyer_address text,
  buyer_postal_code text,
  buyer_city text,
  buyer_country text default 'PL'::text not null,
  buyer_email text,
  net_total numeric(15,2) default 0 not null,
  vat_total numeric(15,2) default 0 not null,
  gross_total numeric(15,2) default 0 not null,
  vat_total_pln numeric(15,2),
  vat_breakdown jsonb default '[]'::jsonb not null,
  exemption_type text,
  exemption_basis text,
  split_payment boolean default false not null,
  reverse_charge boolean default false not null,
  cash_method boolean default false not null,
  notes text,
  corrected_invoice_id uuid,
  corrected_number text,
  corrected_issue_date date,
  corrected_ksef_number text,
  correction_type text,
  correction_reason text,
  ksef_status text default 'not_sent'::text not null,
  ksef_number text,
  ksef_session_ref text,
  ksef_invoice_ref text,
  ksef_sent_at timestamp with time zone,
  ksef_accepted_at timestamp with time zone,
  ksef_error text,
  ksef_upo text,
  xml_content text,
  xml_hash text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  order_total numeric(15,2),
  advance_amount numeric(15,2),
  advance_invoices jsonb default '[]'::jsonb not null,
  project_id uuid,
  retention_amount numeric(15,2) default 0 not null,
  retention_due_date date,
  retention_released_at date,
  paid_at date,
  share_token text,
  last_emailed_at timestamp with time zone,
  last_reminder_at timestamp with time zone,
  reminders_sent integer default 0 not null,
  reminders_disabled boolean default false not null,
  recurring_id uuid,
  proforma_id uuid,
  converted_invoice_id uuid,
  self_billing boolean default false not null,
  margin_procedure text,
  source_protocol jsonb,
  issuing_at timestamp with time zone,
  number_pattern text,
  number_series text,
  doc_language text default 'pl'::text not null,
  issued_by text,
  created_via text,
  net_pln numeric generated always as (
CASE
    WHEN (COALESCE(currency, 'PLN'::text) = 'PLN'::text) THEN net_total
    ELSE round((COALESCE(net_total, (0)::numeric) * COALESCE(exchange_rate, (1)::numeric)), 2)
END) stored,
  vat_pln numeric generated always as (
CASE
    WHEN (COALESCE(currency, 'PLN'::text) = 'PLN'::text) THEN vat_total
    ELSE COALESCE(vat_total_pln, round((COALESCE(vat_total, (0)::numeric) * COALESCE(exchange_rate, (1)::numeric)), 2))
END) stored,
  gross_pln numeric generated always as (
CASE
    WHEN (COALESCE(currency, 'PLN'::text) = 'PLN'::text) THEN gross_total
    ELSE (round((COALESCE(net_total, (0)::numeric) * COALESCE(exchange_rate, (1)::numeric)), 2) + COALESCE(vat_total_pln, round((COALESCE(vat_total, (0)::numeric) * COALESCE(exchange_rate, (1)::numeric)), 2)))
END) stored,
  approval_path_id uuid,
  approval_step integer,
  approval_status text,
  contract_number text,
  contract_date date,
  order_number text,
  order_date date,
  buyer_eori text,
  oss_country text,
  third_parties jsonb default '[]'::jsonb not null,
  oss_supply text,
  payment_link boolean default false not null
);

create table if not exists public.sales_offers (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  number text not null,
  number_seq integer not null,
  number_year integer not null,
  title text,
  status text default 'draft'::text not null,
  issue_date date default CURRENT_DATE not null,
  valid_until date,
  buyer_name text,
  buyer_nip text,
  buyer_address text,
  buyer_postal_code text,
  buyer_city text,
  buyer_email text,
  buyer_phone text,
  project_id uuid,
  currency text default 'PLN'::text not null,
  items jsonb default '[]'::jsonb not null,
  net_total numeric(15,2) default 0 not null,
  vat_total numeric(15,2) default 0 not null,
  gross_total numeric(15,2) default 0 not null,
  notes text,
  invoice_id uuid,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  vehicle jsonb,
  costing jsonb
);

create table if not exists public.site_protocols (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  writer_id uuid,
  created_by text,
  number text not null,
  number_seq integer not null,
  number_year integer not null,
  status text default 'draft'::text not null,
  protocol_date date default CURRENT_DATE not null,
  site text,
  contract_number text,
  period_from date,
  period_to date,
  client_name text,
  client_nip text,
  client_address text,
  client_representative text,
  contractor_name text,
  contractor_nip text,
  contractor_representative text,
  items jsonb default '[]'::jsonb not null,
  net_total numeric(14,2) default 0 not null,
  notes text,
  signed_file jsonb,
  reject_reason text,
  submitted_at timestamp with time zone,
  approved_at timestamp with time zone,
  approved_by text,
  invoice_id uuid,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  project_id uuid
);

create table if not exists public.site_work_entries (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  worker_id uuid not null,
  project_id uuid,
  work_date date default CURRENT_DATE not null,
  kind text not null,
  hours numeric(5,2),
  description text,
  files jsonb default '[]'::jsonb not null,
  amount numeric(12,2),
  counterparty text,
  status text default 'new'::text not null,
  cost_amount numeric(12,2),
  document_id uuid,
  moved_at timestamp with time zone,
  moved_by text,
  whatsapp_message_id uuid,
  raw_text text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.site_worker_assignments (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  worker_id uuid not null,
  project_id uuid not null,
  date_from date default CURRENT_DATE not null,
  date_to date,
  created_by text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.site_workers (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  name text not null,
  phone text not null,
  kind text default 'employee'::text not null,
  hourly_rate numeric(10,2),
  employee_id uuid,
  note text,
  active boolean default true not null,
  welcomed_at timestamp with time zone,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.system_settings (
  id uuid default gen_random_uuid() not null,
  key text not null,
  value text,
  description text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create table if not exists public.tax_advisors (
  id uuid default gen_random_uuid() not null,
  user_id text,
  name text not null,
  email text not null,
  city text,
  online boolean default true not null,
  bio text,
  active boolean default true not null,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.tax_obligation_payments (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  obligation_id uuid not null,
  bank_transaction_id uuid not null,
  amount numeric(15,2) not null,
  payment_date date default CURRENT_DATE not null,
  source text default 'auto'::text not null,
  created_by text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.tax_obligation_templates (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  tax_type text not null,
  cycle text default 'monthly'::text not null,
  due_day integer default 20 not null,
  account_number text,
  default_amount numeric(15,2),
  active boolean default true not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.tax_obligations (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  month text not null,
  tax_type text not null,
  amount numeric(12,2) default 0 not null,
  due_date date not null,
  status text default 'pending'::text,
  paid_amount numeric(12,2) default 0,
  paid_at timestamp with time zone,
  notes text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  created_by_user_id text,
  approved boolean default false not null,
  approved_by text,
  approved_at timestamp with time zone,
  sent_at timestamp with time zone,
  sent_by text,
  account_number text,
  reminder_sent_at timestamp with time zone,
  client_paid_at timestamp with time zone,
  client_paid_by text
);

create table if not exists public.tax_obligations_summary (
  id uuid default gen_random_uuid() not null,
  user_id text not null,
  month text not null,
  tax_type text not null,
  total_amount numeric(12,2) default 0 not null,
  total_paid numeric(12,2) default 0 not null,
  companies_count integer default 0,
  companies_paid_count integer default 0,
  generated_at timestamp with time zone default now()
);

create table if not exists public.tax_returns (
  id uuid default gen_random_uuid() not null,
  company_id text,
  year integer not null,
  form text not null,
  taxpayer_name text,
  input jsonb default '{}'::jsonb not null,
  result jsonb default '{}'::jsonb not null,
  status text default 'draft'::text not null,
  upo_number text,
  sent_at timestamp with time zone,
  notes text,
  created_by text,
  updated_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  user_id text
);

create table if not exists public.timesheets (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  employee_id uuid not null,
  work_date date not null,
  hours_worked numeric(5,2) default 0 not null,
  break_minutes integer default 0 not null,
  work_type text default 'normal'::text not null,
  status text default 'draft'::text not null,
  notes text,
  approved_by text,
  approved_at timestamp with time zone,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.ui_translations (
  lang text not null,
  source text not null,
  text text not null,
  origin text default 'ai'::text not null,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.usage_pricing (
  company_id text not null,
  sales_invoice_price numeric(12,4) default 0 not null,
  cost_invoice_price numeric(12,4) default 0 not null,
  whatsapp_in_price numeric(12,4) default 0 not null,
  whatsapp_out_price numeric(12,4) default 0 not null,
  ai_1k_tokens_price numeric(12,4) default 0 not null,
  updated_by text,
  updated_at timestamp with time zone default now() not null,
  ksef_invoice_price numeric(12,4) default 0 not null,
  whatsapp_notification_price numeric(12,4) default 0 not null,
  whatsapp_marketing_price numeric(12,4) default 0 not null,
  storage_gb_price numeric(12,4) default 0 not null,
  subscription_price numeric(12,4) default 0 not null
);

create table if not exists public.user_accountants (
  id uuid default gen_random_uuid() not null,
  user_id text not null,
  accountant_user_id text not null,
  is_primary boolean default false,
  is_locked boolean default false,
  referral_code_id uuid,
  created_at timestamp with time zone default now()
);

create table if not exists public.user_action_daily (
  id bigint default nextval('user_action_daily_id_seq'::regclass) not null,
  day date not null,
  user_id text not null,
  company_id text,
  path text not null,
  action text not null,
  clicks integer default 0 not null,
  last_at timestamp with time zone default now() not null
);

create table if not exists public.user_activity_daily (
  id bigint default nextval('user_activity_daily_id_seq'::regclass) not null,
  day date not null,
  user_id text not null,
  company_id text,
  path text not null,
  tab text default ''::text not null,
  visits integer default 0 not null,
  seconds integer default 0 not null,
  last_at timestamp with time zone default now() not null
);

create table if not exists public.user_notices (
  user_id text not null,
  notice text not null,
  choice text,
  seen_at timestamp with time zone default now() not null
);

create table if not exists public.users (
  id text not null,
  email text not null,
  name text not null,
  phone text,
  avatar_url text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  referred_by_code text,
  role text default 'company_owner'::text,
  password_hash text,
  theme_preference character varying(10) default 'light'::character varying,
  last_login_at timestamp with time zone,
  role_before_superadmin text,
  is_demo boolean default false not null,
  nav_shortcuts jsonb
);

create table if not exists public.vehicle_events (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  vehicle_id uuid,
  kind text default 'fuel'::text not null,
  status text default 'done'::text not null,
  event_date date default CURRENT_DATE not null,
  odometer integer,
  liters numeric(10,2),
  amount numeric(12,2),
  currency text default 'PLN'::text not null,
  full_tank boolean default true not null,
  station text,
  seller_nip text,
  invoice_number text,
  notes text,
  odometer_photo_url text,
  receipt_url text,
  receipt_name text,
  document_id uuid,
  ksef_invoice_id uuid,
  source text default 'manual'::text not null,
  whatsapp_phone text,
  ai_note text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.vehicle_mileage_months (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  vehicle_id uuid not null,
  month text not null,
  odometer_start integer,
  odometer_end integer,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.vehicle_routes (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  route_from text not null,
  route_to text not null,
  purpose text,
  distance_km numeric(8,1) not null,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.vehicle_trips (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  vehicle_id uuid not null,
  trip_date date default CURRENT_DATE not null,
  route_from text not null,
  route_to text not null,
  purpose text not null,
  distance_km numeric(8,1) not null,
  driver_name text,
  odometer_start integer,
  odometer_end integer,
  rate_per_km numeric(6,4),
  source text default 'manual'::text not null,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.vehicles (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  registration text not null,
  make text,
  model text,
  production_year integer,
  vin text,
  fuel_type text default 'diesel'::text not null,
  initial_odometer integer default 0 not null,
  inspection_due_date date,
  oil_interval_km integer default 15000 not null,
  oil_interval_months integer default 12 not null,
  last_oil_change_km integer,
  last_oil_change_date date,
  driver_name text,
  notes text,
  reminders_enabled boolean default true not null,
  inspection_reminder_month_sent_at timestamp with time zone,
  inspection_reminder_week_sent_at timestamp with time zone,
  oil_reminder_sent_at timestamp with time zone,
  archived_at timestamp with time zone,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  usage_kind text default 'company'::text not null,
  rate_class text default 'car_gt900'::text not null,
  rate_per_km numeric(6,4),
  vat26_date date,
  vat_class text default 'passenger'::text not null
);

create table if not exists public.visitor_chat_messages (
  id uuid default gen_random_uuid() not null,
  session_id text not null,
  ip_hash text not null,
  page text,
  question text not null,
  question_norm text default ''::text not null,
  answer text,
  sources text[] default '{}'::text[] not null,
  answered boolean default false not null,
  error text,
  model text,
  input_tokens integer,
  output_tokens integer,
  reviewed_at timestamp with time zone,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.visitor_leads (
  id uuid default gen_random_uuid() not null,
  session_id text,
  ip_hash text not null,
  name text,
  email text,
  phone text,
  message text,
  page text,
  after_hours boolean default false not null,
  status text default 'new'::text not null,
  note text,
  notified boolean default false not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.warehouse_categories (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  name text not null,
  sort integer default 0 not null,
  created_by text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.warehouse_item_aliases (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  item_key text not null,
  item_id uuid not null,
  name text,
  created_by text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.warehouse_items (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  item_key text not null,
  name text not null,
  unit text default 'szt.'::text not null,
  category text,
  hidden boolean default false not null,
  min_qty numeric(14,4),
  last_price numeric(14,4),
  last_purchase_at date,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.warehouse_moves (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  item_id uuid not null,
  kind text not null,
  qty numeric(14,4) not null,
  move_date date default CURRENT_DATE not null,
  unit_price numeric(14,4),
  ksef_invoice_id uuid,
  line_no integer,
  invoice_number text,
  seller_name text,
  target text,
  note text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  project_id uuid,
  auto boolean default false not null,
  stocktake_id uuid
);

create table if not exists public.warehouse_scans (
  ksef_invoice_id uuid not null,
  company_id text not null,
  lines integer default 0 not null,
  scanned_at timestamp with time zone default now() not null
);

create table if not exists public.warehouse_stocktake_lines (
  id uuid default gen_random_uuid() not null,
  stocktake_id uuid not null,
  item_id uuid not null,
  name text not null,
  unit text not null,
  category text,
  expected numeric(14,4) default 0 not null,
  counted numeric(14,4),
  unit_price numeric(14,4)
);

create table if not exists public.warehouse_stocktakes (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  stocktake_date date default CURRENT_DATE not null,
  title text,
  status text default 'open'::text not null,
  note text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  closed_at timestamp with time zone
);

create table if not exists public.whatsapp_messages (
  id uuid default gen_random_uuid() not null,
  message_sid text,
  account_sid text,
  from_number text not null,
  to_number text not null,
  body text,
  media_url text,
  media_content_type text,
  num_media integer default 0,
  direction text not null,
  status text default 'received'::text,
  company_id text,
  company_name text,
  user_phone text,
  user_name text,
  processed boolean default false,
  processed_at timestamp with time zone,
  document_type text,
  document_id uuid,
  raw_payload jsonb,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  original_twilio_media_url text,
  stored_file_url text,
  file_name text,
  conversation_id uuid,
  ai_analysis_status text,
  ai_document_class text,
  topic text
);

create table if not exists public.whatsapp_pending_invoices (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  invoice_id uuid not null,
  user_id text not null,
  phone text not null,
  status text default 'pending'::text not null,
  result text,
  created_at timestamp with time zone default now() not null,
  decided_at timestamp with time zone,
  kind text default 'protocol'::text not null
);

create table if not exists public.work_protocols (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  offer_id uuid,
  number text not null,
  number_seq integer not null,
  number_year integer not null,
  status text default 'draft'::text not null,
  work_date date default CURRENT_DATE not null,
  buyer_name text,
  buyer_phone text,
  buyer_email text,
  vehicle jsonb,
  works jsonb default '[]'::jsonb not null,
  photos jsonb default '[]'::jsonb not null,
  notes text,
  handed_over_to text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.zus_balances (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  as_of date not null,
  arrears numeric(14,2) default 0 not null,
  overpayment numeric(14,2) default 0 not null,
  source text default 'manual'::text not null,
  file_name text,
  note text,
  created_by text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.zus_client_settings (
  company_id text not null,
  pel_status text,
  pel_person text,
  pel_date date,
  updated_by text,
  updated_at timestamp with time zone default now() not null,
  owner_pesel text,
  title_code text,
  accident_rate numeric(4,2),
  nfz_code text,
  pays_benefits boolean default false not null
);

create table if not exists public.zus_declarations (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  payroll_list_id uuid,
  declaration_type text not null,
  status text default 'draft'::text not null,
  period_year integer not null,
  period_month integer not null,
  total_employees integer default 0 not null,
  total_contributions numeric(14,2) default 0 not null,
  document_url text,
  notes text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.zus_months (
  company_id text not null,
  month text not null,
  declared_at timestamp with time zone,
  declared_by text,
  kedu_generated_at timestamp with time zone
);

create table if not exists public.zus_registrations (
  id uuid default gen_random_uuid() not null,
  company_id text not null,
  person_key text not null,
  kind text not null,
  event_date date not null,
  generated_at timestamp with time zone default now() not null,
  generated_by uuid
);

alter sequence public.push_subscriptions_id_seq owned by public.push_subscriptions.id;
alter sequence public.user_action_daily_id_seq owned by public.user_action_daily.id;
alter sequence public.user_activity_daily_id_seq owned by public.user_activity_daily.id;

-- Klucze główne, unikalne i warunki CHECK
alter table public.absences add constraint absences_pkey PRIMARY KEY (id);
alter table public.absences add constraint absences_absence_type_check CHECK ((absence_type = ANY (ARRAY['vacation'::text, 'sick_leave'::text, 'unpaid'::text, 'parental'::text, 'sabbatical'::text, 'other'::text, 'unexcused'::text, 'excused_unpaid'::text, 'maternity'::text, 'paternity'::text, 'care'::text, 'childcare_leave'::text])));
alter table public.absences add constraint absences_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text])));
alter table public.accountant_referral_codes add constraint accountant_referral_codes_code_key UNIQUE (code);
alter table public.accountant_referral_codes add constraint accountant_referral_codes_pkey PRIMARY KEY (id);
alter table public.accounting_profiles add constraint accounting_profiles_company_id_key UNIQUE (company_id);
alter table public.accounting_profiles add constraint accounting_profiles_pkey PRIMARY KEY (id);
alter table public.accounting_profiles add constraint accounting_profiles_business_type_check CHECK (((business_type)::text = ANY ((ARRAY['services'::character varying, 'trade'::character varying, 'mixed'::character varying, 'other'::character varying])::text[])));
alter table public.accounting_profiles add constraint accounting_profiles_taxation_form_check CHECK (((taxation_form)::text = ANY (ARRAY['ryczalt'::text, 'kpir'::text, 'karta_podatkowa'::text, 'other'::text, 'not_set'::text, 'skala'::text, 'liniowy'::text, 'cit_19'::text, 'cit_9'::text, 'estonski_cit'::text])));
alter table public.accounting_profiles add constraint accounting_profiles_vat_status_check CHECK (((vat_status)::text = ANY ((ARRAY['no_vat'::character varying, 'vat_active'::character varying, 'vat_exempt'::character varying])::text[])));
alter table public.activity_tab_catalog add constraint activity_tab_catalog_pkey PRIMARY KEY (path, tab);
alter table public.ai_assistant_answers add constraint ai_assistant_answers_pkey PRIMARY KEY (id);
alter table public.ai_assistant_answers add constraint ai_assistant_answers_admin_reply_check CHECK (((admin_reply IS NULL) OR (char_length(admin_reply) <= 4000)));
alter table public.ai_assistant_answers add constraint ai_assistant_answers_answer_check CHECK (((answer IS NULL) OR (char_length(answer) <= 20000)));
alter table public.ai_assistant_answers add constraint ai_assistant_answers_comment_check CHECK (((comment IS NULL) OR (char_length(comment) <= 2000)));
alter table public.ai_assistant_answers add constraint ai_assistant_answers_flag_detail_check CHECK (((flag_detail IS NULL) OR (char_length(flag_detail) <= 1000)));
alter table public.ai_assistant_answers add constraint ai_assistant_answers_flag_reason_check CHECK (((flag_reason IS NULL) OR (flag_reason = ANY (ARRAY['no_data'::text, 'unknown'::text, 'error'::text]))));
alter table public.ai_assistant_answers add constraint ai_assistant_answers_proposal_verdict_check CHECK ((proposal_verdict = ANY (ARRAY['accepted'::text, 'edited'::text, 'rejected'::text])));
alter table public.ai_assistant_answers add constraint ai_assistant_answers_question_check CHECK ((char_length(question) <= 4000));
alter table public.ai_assistant_answers add constraint ai_assistant_answers_rating_check CHECK (((rating IS NULL) OR (rating = ANY (ARRAY['-1'::integer, 1]))));
alter table public.ai_assistant_usage add constraint ai_assistant_usage_pkey PRIMARY KEY (id);
alter table public.ai_document_analysis add constraint ai_document_analysis_pkey PRIMARY KEY (id);
alter table public.ai_document_analysis add constraint ai_document_analysis_analysis_type_check CHECK ((analysis_type = ANY (ARRAY['classification'::text, 'extraction'::text, 'ocr'::text])));
alter table public.ai_document_analysis add constraint ai_document_analysis_document_class_check CHECK ((document_class = ANY (ARRAY['invoice'::text, 'receipt'::text, 'contract'::text, 'bank_statement'::text, 'payroll'::text, 'other'::text])));
alter table public.ai_document_analysis add constraint ai_document_analysis_processing_status_check CHECK ((processing_status = ANY (ARRAY['pending'::text, 'processing'::text, 'completed'::text, 'failed'::text])));
alter table public.ai_intent_patterns add constraint ai_intent_patterns_intent_key_key UNIQUE (intent_key);
alter table public.ai_intent_patterns add constraint ai_intent_patterns_pkey PRIMARY KEY (id);
alter table public.ai_interactions add constraint ai_interactions_pkey PRIMARY KEY (id);
alter table public.ai_phrase_stats add constraint ai_phrase_stats_normalized_phrase_key UNIQUE (normalized_phrase);
alter table public.ai_phrase_stats add constraint ai_phrase_stats_pkey PRIMARY KEY (id);
alter table public.ai_settings add constraint ai_settings_key_key UNIQUE (key);
alter table public.ai_settings add constraint ai_settings_pkey PRIMARY KEY (id);
alter table public.ai_suggestions add constraint ai_suggestions_pkey PRIMARY KEY (id);
alter table public.ai_suggestions add constraint ai_suggestions_module_check CHECK ((module = ANY (ARRAY['invoices'::text, 'documents'::text, 'ocr'::text, 'ksef'::text, 'accounting'::text, 'payments'::text, 'ai_center'::text, 'quality'::text])));
alter table public.ai_suggestions add constraint ai_suggestions_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'applied'::text])));
alter table public.ai_suggestions add constraint ai_suggestions_suggestion_type_check CHECK ((suggestion_type = ANY (ARRAY['invoice'::text, 'document'::text, 'ocr'::text, 'ksef'::text, 'month_assignment'::text, 'cost_classification'::text, 'ai_response'::text, 'missing_detection'::text])));
alter table public.ai_token_usage add constraint ai_token_usage_pkey PRIMARY KEY (id);
alter table public.approval_events add constraint approval_events_pkey PRIMARY KEY (id);
alter table public.approval_events add constraint approval_events_action_check CHECK ((action = ANY (ARRAY['started'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text])));
alter table public.approval_events add constraint approval_events_target_type_check CHECK ((target_type = ANY (ARRAY['ksef'::text, 'sale'::text])));
alter table public.approval_paths add constraint approval_paths_pkey PRIMARY KEY (id);
alter table public.approval_paths add constraint approval_paths_kind_check CHECK ((kind = ANY (ARRAY['purchase'::text, 'sale'::text])));
alter table public.archived_invoices add constraint archived_invoices_pkey PRIMARY KEY (id);
alter table public.archived_invoices add constraint archived_invoices_kind_check CHECK ((kind = ANY (ARRAY['sale'::text, 'purchase'::text])));
alter table public.attendance_months add constraint attendance_months_company_id_period_key UNIQUE (company_id, period);
alter table public.attendance_months add constraint attendance_months_pkey PRIMARY KEY (id);
alter table public.attendance_months add constraint attendance_months_first_number_check CHECK ((first_number >= 1));
alter table public.attendance_months add constraint attendance_months_period_check CHECK ((period ~ '^\d{4}-(0[1-9]|1[0-2])$'::text));
alter table public.attendance_worker_documents add constraint attendance_worker_documents_pkey PRIMARY KEY (id);
alter table public.attendance_worker_documents add constraint attendance_worker_documents_e_signatures_check CHECK (((e_signatures IS NULL) OR ((e_signatures >= 1) AND (e_signatures <= 9))));
alter table public.attendance_worker_documents add constraint attendance_worker_documents_kind_check CHECK ((kind = ANY (ARRAY['contract'::text, 'annex'::text, 'pit2'::text, 'statement'::text, 'id'::text, 'medical'::text, 'garnishment'::text, 'sick_leave'::text, 'termination'::text, 'work_certificate'::text, 'training'::text, 'leave_request'::text, 'other'::text, 'height_work'::text, 'psychotech'::text, 'sanitary'::text, 'license'::text, 'certificate'::text, 'diploma'::text, 'residence_card'::text, 'work_permit'::text, 'passport'::text])));
alter table public.attendance_workers add constraint attendance_workers_pkey PRIMARY KEY (id);
alter table public.attendance_workers add constraint attendance_workers_contract_sign_status_check CHECK (((contract_sign_status IS NULL) OR (contract_sign_status = ANY (ARRAY['to_sign'::text, 'signed'::text, 'scanned'::text]))));
alter table public.attendance_workers add constraint attendance_workers_contract_type_check CHECK ((contract_type = ANY (ARRAY['employment_contract'::text, 'civil_law'::text, 'task_order'::text, 'b2b'::text])));
alter table public.attendance_workers add constraint attendance_workers_hourly_rate_check CHECK ((hourly_rate >= (0)::numeric));
alter table public.bank_imports add constraint bank_imports_pkey PRIMARY KEY (id);
alter table public.bank_transactions add constraint bank_transactions_pkey PRIMARY KEY (id);
alter table public.bank_transactions add constraint bank_transactions_status_check CHECK ((status = ANY (ARRAY['new'::text, 'matched'::text, 'ignored'::text])));
alter table public.bank_transactions add constraint bank_transactions_transfer_kind_chk CHECK ((transfer_kind = ANY (ARRAY['own'::text, 'vat'::text, 'none'::text])));
alter table public.cash_register_reports add constraint cash_register_reports_pkey PRIMARY KEY (id);
alter table public.cash_register_reports add constraint cash_register_reports_period_month_check CHECK ((period_month ~ '^\d{4}-(0[1-9]|1[0-2])$'::text));
alter table public.cash_register_reports add constraint cash_register_reports_report_type_check CHECK ((report_type = ANY (ARRAY['monthly'::text, 'daily'::text, 'periodic'::text, 'summary'::text])));
alter table public.cash_register_reports add constraint cash_register_reports_source_check CHECK ((source = ANY (ARRAY['ai'::text, 'manual'::text, 'demo'::text])));
alter table public.cash_register_reports add constraint cash_register_reports_status_check CHECK ((status = ANY (ARRAY['ok'::text, 'to_verify'::text])));
alter table public.checklist_items add constraint checklist_items_pkey PRIMARY KEY (id);
alter table public.checklist_items add constraint checklist_items_status_check CHECK (((status)::text = ANY ((ARRAY['expected'::character varying, 'added'::character varying, 'missing'::character varying, 'not_applicable'::character varying, 'to_clarify'::character varying, 'approved'::character varying])::text[])));
alter table public.cit_adjustments add constraint cit_adjustments_pkey PRIMARY KEY (id);
alter table public.cit_adjustments add constraint cit_adjustments_amount_check CHECK ((amount > (0)::numeric));
alter table public.cit_adjustments add constraint cit_adjustments_kind_check CHECK ((kind = ANY (ARRAY['nkup'::text, 'npnp'::text, 'kup'::text, 'przychod'::text, 'darowizna'::text])));
alter table public.cit_adjustments add constraint cit_adjustments_month_check CHECK (((month >= 1) AND (month <= 12)));
alter table public.cit_settings add constraint cit_settings_pkey PRIMARY KEY (company_id, year);
alter table public.cit_settings add constraint cit_settings_method_check CHECK ((method = ANY (ARRAY['monthly'::text, 'quarterly'::text, 'simplified'::text])));
alter table public.cit_settings add constraint cit_settings_rate_check CHECK ((rate = ANY (ARRAY[(9)::numeric, (19)::numeric])));
alter table public.client_notifications add constraint client_notifications_pkey PRIMARY KEY (id);
alter table public.client_notifications add constraint client_notifications_status_check CHECK ((status = ANY (ARRAY['unread'::text, 'read'::text, 'resolved'::text])));
alter table public.client_notifications add constraint client_notifications_type_check CHECK ((type = ANY (ARRAY['missing_documents'::text, 'document_received'::text, 'reminder'::text, 'system'::text, 'retention_reminder'::text, 'bank_uncovered'::text, 'tax_due'::text, 'tax_missing_info'::text, 'policy_reminder'::text, 'payment_due'::text, 'contract_reminder'::text, 'medical_reminder'::text, 'site_protocol_submitted'::text])));
alter table public.companies add constraint companies_pkey PRIMARY KEY (id);
alter table public.companies add constraint companies_accounting_records_check CHECK (((accounting_records IS NULL) OR (accounting_records = ANY (ARRAY['kpir'::text, 'ewidencja_przychodow'::text, 'pelna_ksiegowosc'::text, 'brak'::text]))));
alter table public.companies add constraint companies_invoicing_mode_check CHECK ((invoicing_mode = ANY (ARRAY['external'::text, 'in_app'::text])));
alter table public.companies add constraint companies_legal_form_check CHECK (((legal_form IS NULL) OR (legal_form = ANY (ARRAY['jdg'::text, 'spolka_cywilna'::text, 'spolka_jawna'::text, 'spolka_partnerska'::text, 'spolka_komandytowa'::text, 'spolka_komandytowo_akcyjna'::text, 'spolka_zoo'::text, 'spolka_akcyjna'::text, 'prosta_spolka_akcyjna'::text, 'inna'::text]))));
alter table public.companies add constraint companies_pkd_main_check CHECK (((pkd_main IS NULL) OR (pkd_main ~ '^[0-9]{2}\.[0-9]{2}\.[A-Z]$'::text)));
alter table public.companies add constraint companies_purchase_month_rule_check CHECK (((purchase_month_rule IS NULL) OR (purchase_month_rule = ANY (ARRAY['issue'::text, 'receipt'::text]))));
alter table public.companies add constraint companies_ryczalt_rate_check CHECK (((ryczalt_rate IS NULL) OR (ryczalt_rate = ANY (ARRAY[(2)::numeric, (3)::numeric, 5.5, 8.5, (10)::numeric, (12)::numeric, 12.5, (14)::numeric, (15)::numeric, (17)::numeric]))));
alter table public.companies add constraint companies_status_check CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text, 'suspended'::text, 'pending'::text])));
alter table public.companies add constraint companies_tax_form_check CHECK (((tax_form IS NULL) OR (tax_form = ANY (ARRAY['skala'::text, 'liniowy'::text, 'ryczalt'::text, 'karta_podatkowa'::text, 'cit_19'::text, 'cit_9'::text, 'estonski_cit'::text, 'not_set'::text, 'vat'::text, 'kpir'::text]))));
alter table public.company_admin_events add constraint company_admin_events_pkey PRIMARY KEY (id);
alter table public.company_admin_events add constraint company_admin_events_action_check CHECK ((action = ANY (ARRAY['deleted'::text, 'restored'::text, 'retention_set'::text, 'purged'::text, 'superadmin_access'::text, 'nip_attempt'::text])));
alter table public.company_bank_accounts add constraint company_bank_accounts_pkey PRIMARY KEY (id);
alter table public.company_bank_accounts add constraint company_bank_accounts_kind_chk CHECK ((kind = ANY (ARRAY['main'::text, 'additional'::text, 'vat'::text])));
alter table public.company_bank_accounts add constraint company_bank_accounts_source_chk CHECK ((source = ANY (ARRAY['manual'::text, 'statement'::text, 'detected'::text])));
alter table public.company_bank_accounts add constraint company_bank_accounts_status_chk CHECK ((status = ANY (ARRAY['active'::text, 'rejected'::text])));
alter table public.company_contracts add constraint company_contracts_pkey PRIMARY KEY (id);
alter table public.company_contracts add constraint company_contracts_amount_period_check CHECK (((amount_period IS NULL) OR (amount_period = ANY (ARRAY['once'::text, 'month'::text, 'quarter'::text, 'year'::text]))));
alter table public.company_contracts add constraint company_contracts_category_check CHECK ((category = ANY (ARRAY['lease'::text, 'client'::text, 'supplier'::text, 'own'::text, 'other'::text])));
alter table public.company_contracts add constraint company_contracts_title_check CHECK (((char_length(btrim(title)) >= 1) AND (char_length(btrim(title)) <= 200)));
alter table public.company_contracts add constraint company_contracts_utility_check CHECK (((utility IS NULL) OR (utility = ANY (ARRAY['power'::text, 'water'::text, 'gas'::text, 'heating'::text, 'waste'::text, 'phone'::text, 'internet'::text, 'insurance'::text, 'other'::text]))));
alter table public.company_invitations add constraint company_invitations_token_key UNIQUE (token);
alter table public.company_invitations add constraint company_invitations_pkey PRIMARY KEY (id);
alter table public.company_invitations add constraint company_invitations_kind_check CHECK ((kind = ANY (ARRAY['invite'::text, 'request'::text])));
alter table public.company_invitations add constraint company_invitations_role_check CHECK ((role = ANY (ARRAY['company_owner'::text, 'company_admin'::text, 'accountant'::text, 'hr'::text, 'invoicer'::text, 'viewer'::text, 'employee'::text])));
alter table public.company_invitations add constraint company_invitations_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'rejected'::text, 'revoked'::text])));
alter table public.company_phones add constraint company_phones_company_id_phone_number_key UNIQUE (company_id, phone_number);
alter table public.company_phones add constraint company_phones_pkey PRIMARY KEY (id);
alter table public.company_users add constraint company_users_user_company_role_unique UNIQUE (user_id, company_id, role);
alter table public.company_users add constraint company_users_pkey PRIMARY KEY (id);
alter table public.company_users add constraint company_users_role_check CHECK ((role = ANY (ARRAY['company_owner'::text, 'company_admin'::text, 'accountant'::text, 'hr'::text, 'invoicer'::text, 'viewer'::text, 'employee'::text])));
alter table public.conversations add constraint conversations_phone_company_key UNIQUE NULLS NOT DISTINCT (contact_phone, company_id);
alter table public.conversations add constraint conversations_pkey PRIMARY KEY (id);
alter table public.conversations add constraint conversations_status_check CHECK ((status = ANY (ARRAY['active'::text, 'archived'::text, 'resolved'::text])));
alter table public.costing_kit_items add constraint costing_kit_items_pkey PRIMARY KEY (id);
alter table public.costing_kits add constraint costing_kits_pkey PRIMARY KEY (id);
alter table public.costing_material_purchases add constraint costing_material_purchases_ksef_invoice_id_line_no_key UNIQUE (ksef_invoice_id, line_no);
alter table public.costing_material_purchases add constraint costing_material_purchases_pkey PRIMARY KEY (id);
alter table public.costing_materials add constraint costing_materials_pkey PRIMARY KEY (id);
alter table public.costing_purchase_links add constraint costing_purchase_links_pkey PRIMARY KEY (company_id, purchase_key);
alter table public.costing_purchase_scans add constraint costing_purchase_scans_pkey PRIMARY KEY (ksef_invoice_id);
alter table public.demo_leads add constraint demo_leads_pkey PRIMARY KEY (id);
alter table public.documents add constraint documents_pkey PRIMARY KEY (id);
alter table public.documents add constraint documents_lease_doc_type_check CHECK (((lease_doc_type IS NULL) OR (lease_doc_type = ANY (ARRAY['contract'::text, 'schedule'::text, 'annex'::text, 'other'::text]))));
alter table public.documents add constraint documents_tax_authority_check CHECK ((tax_authority = ANY (ARRAY['zus'::text, 'us'::text])));
alter table public.documents add constraint documents_verification_status_check CHECK ((verification_status = ANY (ARRAY['ok'::text, 'to_verify'::text])));
alter table public.email_inbound_blocked add constraint email_inbound_blocked_pkey PRIMARY KEY (company_id, sender);
alter table public.email_inbound_log add constraint email_inbound_log_provider_id_key UNIQUE (provider_id);
alter table public.email_inbound_log add constraint email_inbound_log_pkey PRIMARY KEY (id);
alter table public.email_signatures add constraint email_signatures_pkey PRIMARY KEY (company_id, user_id);
alter table public.email_signatures add constraint email_signatures_theme_check CHECK ((theme = ANY (ARRAY['dark'::text, 'light'::text])));
alter table public.employees add constraint employees_pkey PRIMARY KEY (id);
alter table public.employees add constraint employees_contract_type_check CHECK ((contract_type = ANY (ARRAY['employment_contract'::text, 'civil_law'::text, 'task_order'::text, 'b2b'::text, 'other'::text])));
alter table public.employees add constraint employees_status_check CHECK ((status = ANY (ARRAY['active'::text, 'on_leave'::text, 'terminated'::text, 'suspended'::text])));
alter table public.employment_contracts add constraint employment_contracts_pkey PRIMARY KEY (id);
alter table public.employment_contracts add constraint employment_contracts_contract_type_check CHECK ((contract_type = ANY (ARRAY['employment_contract'::text, 'civil_law'::text, 'task_order'::text, 'b2b'::text, 'other'::text])));
alter table public.employment_contracts add constraint employment_contracts_salary_type_check CHECK ((salary_type = ANY (ARRAY['monthly'::text, 'hourly'::text, 'project-based'::text])));
alter table public.expense_refund_payees add constraint expense_refund_payees_pkey PRIMARY KEY (company_id, person_key);
alter table public.expense_refund_payees add constraint expense_refund_payees_person_key_check CHECK ((person_key ~ '^[ue]:[A-Za-z0-9_-]{1,64}$'::text));
alter table public.faq_patterns add constraint faq_patterns_intent_key_key UNIQUE (intent_key);
alter table public.faq_patterns add constraint faq_patterns_pkey PRIMARY KEY (id);
alter table public.fixed_asset_changes add constraint fixed_asset_changes_pkey PRIMARY KEY (id);
alter table public.fixed_asset_skips add constraint fixed_asset_skips_pkey PRIMARY KEY (company_id, ksef_invoice_id, line_no);
alter table public.fixed_assets add constraint fixed_assets_pkey PRIMARY KEY (id);
alter table public.fixed_assets add constraint fixed_assets_initial_value_check CHECK ((initial_value >= (0)::numeric));
alter table public.fixed_assets add constraint fixed_assets_kind_check CHECK ((kind = ANY (ARRAY['st'::text, 'wnip'::text, 'wyp'::text])));
alter table public.fixed_assets add constraint fixed_assets_method_check CHECK ((method = ANY (ARRAY['linear'::text, 'degressive'::text, 'one_time'::text, 'none'::text])));
alter table public.fixed_assets add constraint fixed_assets_name_check CHECK ((length(btrim(name)) > 0));
alter table public.fixed_assets add constraint fixed_assets_opening_month_check CHECK (((opening_month IS NULL) OR (opening_month ~ '^\d{4}-\d{2}$'::text)));
alter table public.fixed_assets add constraint fixed_assets_rate_check CHECK (((rate >= (0)::numeric) AND (rate <= (100)::numeric)));
alter table public.gl_accounts add constraint gl_accounts_company_id_number_key UNIQUE (company_id, number);
alter table public.gl_accounts add constraint gl_accounts_pkey PRIMARY KEY (id);
alter table public.gl_accounts add constraint gl_accounts_number_check CHECK ((number ~ '^[0-9][0-9A-Za-z.-]*$'::text));
alter table public.gl_accounts add constraint gl_accounts_tax_flag_check CHECK (((tax_flag IS NULL) OR (tax_flag = ANY (ARRAY['nkup'::text, 'npnp'::text]))));
alter table public.gl_accounts add constraint gl_accounts_type_check CHECK ((type = ANY (ARRAY['aktywne'::text, 'pasywne'::text, 'aktywno-pasywne'::text, 'wynikowe'::text, 'pozabilansowe'::text])));
alter table public.gl_entries add constraint gl_entries_pkey PRIMARY KEY (id);
alter table public.gl_entries add constraint gl_entries_journal_check CHECK ((journal = ANY (ARRAY['BO'::text, 'SPR'::text, 'ZAK'::text, 'BANK'::text, 'KAS'::text, 'PLA'::text, 'AM'::text, 'PK'::text, 'ZAM'::text])));
alter table public.gl_entries add constraint gl_entries_status_check CHECK ((status = ANY (ARRAY['buffer'::text, 'posted'::text])));
alter table public.gl_fiscal_years add constraint gl_fiscal_years_pkey PRIMARY KEY (company_id, year);
alter table public.gl_fiscal_years add constraint gl_fiscal_years_status_check CHECK ((status = ANY (ARRAY['open'::text, 'closed'::text])));
alter table public.gl_jpk_settings add constraint gl_jpk_settings_pkey PRIMARY KEY (company_id);
alter table public.gl_jpk_settings add constraint gl_jpk_settings_tax_office_code_check CHECK (((tax_office_code IS NULL) OR (tax_office_code ~ '^\d{4}$'::text)));
alter table public.gl_lines add constraint gl_lines_pkey PRIMARY KEY (id);
alter table public.gl_lines add constraint gl_lines_amount_check CHECK ((amount <> (0)::numeric));
alter table public.gl_lines add constraint gl_lines_side_check CHECK ((side = ANY (ARRAY['Wn'::text, 'Ma'::text])));
alter table public.hr_alerts add constraint hr_alerts_pkey PRIMARY KEY (id);
alter table public.hr_alerts add constraint hr_alerts_alert_type_check CHECK ((alert_type = ANY (ARRAY['contract_ending'::text, 'license_expiring'::text, 'medical_exam_due'::text, 'training_due'::text, 'other'::text])));
alter table public.hr_alerts add constraint hr_alerts_priority_check CHECK ((priority = ANY (ARRAY['low'::text, 'normal'::text, 'high'::text, 'critical'::text])));
alter table public.hr_alerts add constraint hr_alerts_status_check CHECK ((status = ANY (ARRAY['active'::text, 'completed'::text, 'dismissed'::text])));
alter table public.hr_contract_templates add constraint hr_contract_templates_pkey PRIMARY KEY (id);
alter table public.hr_contract_templates add constraint hr_contract_templates_body_check CHECK (((char_length(body) >= 1) AND (char_length(body) <= 30000)));
alter table public.hr_contract_templates add constraint hr_contract_templates_kind_check CHECK ((kind = ANY (ARRAY['civil_law'::text, 'employment_contract'::text])));
alter table public.hr_contract_templates add constraint hr_contract_templates_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 120)));
alter table public.hr_documents add constraint hr_documents_pkey PRIMARY KEY (id);
alter table public.hr_documents add constraint hr_documents_status_check CHECK ((status = ANY (ARRAY['active'::text, 'archived'::text, 'expired'::text])));
alter table public.insurance_history_requests add constraint insurance_history_requests_token_key UNIQUE (token);
alter table public.insurance_history_requests add constraint insurance_history_requests_pkey PRIMARY KEY (id);
alter table public.insurance_periods add constraint insurance_periods_pkey PRIMARY KEY (id);
alter table public.insurance_policies add constraint insurance_policies_pkey PRIMARY KEY (id);
alter table public.insurance_policies add constraint insurance_policies_policy_type_check CHECK ((policy_type = ANY (ARRAY['oc_auto'::text, 'ac_auto'::text, 'oc_firm'::text, 'life'::text, 'property'::text, 'health'::text, 'other'::text])));
alter table public.insurance_policies add constraint insurance_policies_premium_frequency_check CHECK ((premium_frequency = ANY (ARRAY['monthly'::text, 'quarterly'::text, 'annual'::text, 'one_time'::text])));
alter table public.insurance_policies add constraint insurance_policies_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'whatsapp'::text, 'upload'::text, 'ai'::text])));
alter table public.insurance_policies add constraint insurance_policies_status_check CHECK ((status = ANY (ARRAY['active'::text, 'expiring_soon'::text, 'expired'::text, 'cancelled'::text])));
alter table public.integration_requests add constraint integration_requests_pkey PRIMARY KEY (id);
alter table public.integration_requests add constraint integration_requests_priority_check CHECK ((priority = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text])));
alter table public.integration_requests add constraint integration_requests_status_check CHECK ((status = ANY (ARRAY['new'::text, 'in_analysis'::text, 'planned'::text, 'rejected'::text, 'completed'::text])));
alter table public.intent_patterns add constraint intent_patterns_pkey PRIMARY KEY (id);
alter table public.intent_patterns add constraint intent_patterns_intent_type_check CHECK ((intent_type = ANY (ARRAY['ask_zus_due'::text, 'ask_vat_due'::text, 'ask_pit_due'::text, 'ask_cit_due'::text, 'ask_ppe_due'::text, 'ask_pfron_due'::text, 'ask_all_taxes_due'::text, 'greeting'::text, 'help'::text, 'upload_document'::text])));
alter table public.intent_patterns add constraint intent_patterns_pattern_type_check CHECK ((pattern_type = ANY (ARRAY['exact'::text, 'contains'::text, 'starts_with'::text, 'ends_with'::text, 'regex'::text])));
alter table public.intent_responses add constraint intent_responses_pkey PRIMARY KEY (id);
alter table public.intent_usage_logs add constraint intent_usage_logs_pkey PRIMARY KEY (id);
alter table public.invoice_categories add constraint invoice_categories_pkey PRIMARY KEY (id);
alter table public.invoice_categories add constraint invoice_categories_cost_spread_check CHECK (((cost_spread IS NULL) OR (cost_spread = ANY (ARRAY['one_time'::text, 'monthly'::text, 'spread'::text]))));
alter table public.invoice_categories add constraint invoice_categories_name_check CHECK ((length(btrim(name)) > 0));
alter table public.invoice_categories add constraint invoice_categories_spread_months_check CHECK (((spread_months IS NULL) OR ((spread_months >= 1) AND (spread_months <= 60))));
alter table public.invoice_contractors add constraint invoice_contractors_pkey PRIMARY KEY (id);
alter table public.invoice_counters add constraint invoice_counters_pkey PRIMARY KEY (company_id, series, period);
alter table public.invoice_deductions add constraint invoice_deductions_pkey PRIMARY KEY (id);
alter table public.invoice_deductions add constraint invoice_deductions_amount_check CHECK ((amount > (0)::numeric));
alter table public.invoice_deductions add constraint invoice_deductions_kind_check CHECK ((kind = ANY (ARRAY['retention_short'::text, 'retention_long'::text, 'cost'::text, 'other'::text])));
alter table public.invoice_deductions add constraint invoice_deductions_one_invoice CHECK ((num_nonnulls(invoice_id, ksef_invoice_id) = 1));
alter table public.invoice_emails add constraint invoice_emails_pkey PRIMARY KEY (id);
alter table public.invoice_emails add constraint invoice_emails_kind_check CHECK ((kind = ANY (ARRAY['invoice'::text, 'reminder'::text, 'demand'::text])));
alter table public.invoice_emails add constraint invoice_emails_status_check CHECK ((status = ANY (ARRAY['sent'::text, 'failed'::text])));
alter table public.invoice_line_allocations add constraint invoice_line_allocations_invoice_id_line_no_key UNIQUE (invoice_id, line_no);
alter table public.invoice_line_allocations add constraint invoice_line_allocations_pkey PRIMARY KEY (id);
alter table public.invoice_products add constraint invoice_products_pkey PRIMARY KEY (id);
alter table public.invoice_products add constraint invoice_products_kind_check CHECK ((kind = ANY (ARRAY['product'::text, 'service'::text])));
alter table public.invoice_scopes add constraint invoice_scopes_pkey PRIMARY KEY (id);
alter table public.invoice_scopes add constraint invoice_scopes_name_check CHECK ((length(btrim(name)) > 0));
alter table public.invoice_settings add constraint invoice_settings_pkey PRIMARY KEY (company_id);
alter table public.invoice_settings add constraint invoice_settings_default_calc_from_check CHECK ((default_calc_from = ANY (ARRAY['net'::text, 'gross'::text])));
alter table public.invoice_settings add constraint invoice_settings_default_payment_days_check CHECK (((default_payment_days >= 0) AND (default_payment_days <= 365)));
alter table public.invoice_settings add constraint invoice_settings_logo_data_check CHECK (((logo_data IS NULL) OR ((length(logo_data) <= 700000) AND (logo_data ~ '^data:image/(png|jpeg|webp);base64,'::text))));
alter table public.invoice_settings add constraint invoice_settings_number_reset_check CHECK ((number_reset = ANY (ARRAY['monthly'::text, 'yearly'::text, 'never'::text])));
alter table public.invoice_stores add constraint invoice_stores_pkey PRIMARY KEY (id);
alter table public.invoice_stores add constraint invoice_stores_name_check CHECK ((length(btrim(name)) > 0));
alter table public.jpk_files add constraint jpk_files_pkey PRIMARY KEY (id);
alter table public.jpk_files add constraint jpk_files_month_check CHECK (((month >= 1) AND (month <= 12)));
alter table public.jpk_files add constraint jpk_files_variant_check CHECK ((variant = ANY (ARRAY['M'::text, 'K'::text])));
alter table public.kpir_entries add constraint kpir_entries_pkey PRIMARY KEY (id);
alter table public.kpir_entries add constraint kpir_entries_doc_number_check CHECK ((length(btrim(doc_number)) > 0));
alter table public.kpir_inventories add constraint kpir_inventories_pkey PRIMARY KEY (id);
alter table public.kpir_overrides add constraint kpir_overrides_pkey PRIMARY KEY (company_id, source_key);
alter table public.ksef_auth_sessions add constraint ksef_auth_sessions_session_id_key UNIQUE (session_id);
alter table public.ksef_auth_sessions add constraint ksef_auth_sessions_pkey PRIMARY KEY (id);
alter table public.ksef_auth_sessions add constraint ksef_auth_sessions_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'authorized'::text, 'failed'::text, 'expired'::text])));
alter table public.ksef_credentials add constraint ksef_credentials_pkey PRIMARY KEY (id);
alter table public.ksef_credentials add constraint ksef_credentials_kind_check CHECK ((kind = ANY (ARRAY['company_token'::text, 'accountant_cert'::text, 'user_token'::text])));
alter table public.ksef_error_logs add constraint ksef_error_logs_pkey PRIMARY KEY (id);
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_company_id_ksef_number_key UNIQUE (company_id, ksef_number);
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_pkey PRIMARY KEY (id);
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_booking_type_check CHECK ((booking_type = ANY (ARRAY['none'::text, 'cost'::text, 'revenue'::text])));
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_cost_spread_check CHECK (((cost_spread IS NULL) OR (cost_spread = ANY (ARRAY['one_time'::text, 'monthly'::text, 'spread'::text]))));
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_description_status_check CHECK (((description_status IS NULL) OR (description_status = ANY (ARRAY['to_describe'::text, 'described'::text]))));
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_ksef_role_check CHECK (((ksef_role IS NULL) OR (ksef_role = ANY (ARRAY['Subject3'::text, 'SubjectAuthorized'::text]))));
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_origin_check CHECK ((origin = ANY (ARRAY['ksef'::text, 'photo'::text])));
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_payment_status_check CHECK ((payment_status = ANY (ARRAY['unpaid'::text, 'partial'::text, 'paid'::text, 'transfer_ordered'::text])));
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_photo_review_status_check CHECK (((photo_review_status IS NULL) OR (photo_review_status = ANY (ARRAY['pending'::text, 'approved'::text]))));
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_refund_to_check CHECK (((refund_to IS NULL) OR (refund_to ~ '^[ue]:[A-Za-z0-9_-]{1,64}$'::text)));
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_review_status_check CHECK ((review_status = ANY (ARRAY['new'::text, 'accepted'::text, 'to_clarify'::text, 'rejected'::text, 'hidden'::text])));
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'auto'::text])));
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_spread_months_check CHECK (((spread_months IS NULL) OR ((spread_months >= 1) AND (spread_months <= 60))));
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_status_check CHECK ((status = ANY (ARRAY['imported'::text, 'processed'::text, 'exported'::text])));
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_subject_type_check CHECK ((subject_type = ANY (ARRAY['Subject1'::text, 'Subject2'::text, 'Subject3'::text, 'SubjectAuthorized'::text])));
alter table public.ksef_integrations add constraint ksef_integrations_company_id_key UNIQUE (company_id);
alter table public.ksef_integrations add constraint ksef_integrations_pkey PRIMARY KEY (id);
alter table public.ksef_integrations add constraint ksef_integrations_auth_method_check CHECK ((auth_method = ANY (ARRAY['token'::text, 'certificate'::text, 'accountant_authorization'::text])));
alter table public.ksef_integrations add constraint ksef_integrations_certificate_status_check CHECK ((certificate_status = ANY (ARRAY['brak'::text, 'wnioskowany'::text, 'aktywny'::text, 'wygasły'::text, 'unieważniony'::text, 'błąd'::text])));
alter table public.ksef_integrations add constraint ksef_integrations_connection_status_check CHECK ((connection_status = ANY (ARRAY['not_connected'::text, 'not_configured'::text, 'waiting_for_permissions'::text, 'backend_not_configured'::text, 'connected'::text, 'permissions_granted'::text, 'auth_error'::text, 'no_permission'::text, 'sync_error'::text, 'disconnected'::text, 'test_mode'::text])));
alter table public.ksef_integrations add constraint ksef_integrations_environment_check CHECK ((environment = ANY (ARRAY['test'::text, 'production'::text])));
alter table public.ksef_integrations add constraint ksef_integrations_last_connection_test_status_check CHECK (((last_connection_test_status IS NULL) OR (last_connection_test_status = ANY (ARRAY['success'::text, 'failed'::text, 'pending'::text]))));
alter table public.ksef_send_passes add constraint ksef_send_passes_pkey PRIMARY KEY (id);
alter table public.ksef_sync_runs add constraint ksef_sync_runs_pkey PRIMARY KEY (id);
alter table public.ksef_sync_runs add constraint ksef_sync_runs_status_check CHECK ((status = ANY (ARRAY['running'::text, 'ok'::text, 'partial'::text, 'error'::text])));
alter table public.ksef_sync_runs add constraint ksef_sync_runs_trigger_check CHECK ((trigger = ANY (ARRAY['cron'::text, 'manual'::text])));
alter table public.ksef_xml_runs add constraint ksef_xml_runs_pkey PRIMARY KEY (id);
alter table public.late_document_alerts add constraint late_document_alerts_pkey PRIMARY KEY (id);
alter table public.late_document_alerts add constraint late_document_alerts_kind_check CHECK ((kind = ANY (ARRAY['sale'::text, 'purchase'::text])));
alter table public.late_document_alerts add constraint late_document_alerts_status_check CHECK ((status = ANY (ARRAY['open'::text, 'resolved'::text])));
alter table public.leases add constraint leases_pkey PRIMARY KEY (id);
alter table public.leases add constraint leases_car_category_check CHECK (((car_category IS NULL) OR (car_category = ANY (ARRAY['passenger'::text, 'truck'::text]))));
alter table public.leases add constraint leases_emission_check CHECK (((emission IS NULL) OR (emission = ANY (ARRAY['electric'::text, 'low'::text, 'other'::text]))));
alter table public.leases add constraint leases_installments_count_check CHECK (((installments_count IS NULL) OR ((installments_count >= 1) AND (installments_count <= 240))));
alter table public.leases add constraint leases_lease_type_check CHECK ((lease_type = ANY (ARRAY['operating'::text, 'financial'::text])));
alter table public.leases add constraint leases_lessor_name_check CHECK ((length(btrim(lessor_name)) > 0));
alter table public.leases add constraint leases_subject_kind_check CHECK ((subject_kind = ANY (ARRAY['vehicle'::text, 'machine'::text, 'it'::text, 'other'::text])));
alter table public.leases add constraint leases_vat_deduction_check CHECK ((vat_deduction = ANY (ARRAY['100'::text, '50'::text])));
alter table public.legal_params add constraint legal_params_pkey PRIMARY KEY (kind, year);
alter table public.message_attachments add constraint message_attachments_pkey PRIMARY KEY (id);
alter table public.message_signatures add constraint message_signatures_attachment_id_user_id_key UNIQUE (attachment_id, user_id);
alter table public.message_signatures add constraint message_signatures_pkey PRIMARY KEY (id);
alter table public.message_signatures add constraint message_signatures_note_check CHECK (((note IS NULL) OR (char_length(note) <= 1000)));
alter table public.message_signatures add constraint message_signatures_status_check CHECK ((status = ANY (ARRAY['signed'::text, 'rejected'::text])));
alter table public.message_templates add constraint message_templates_pkey PRIMARY KEY (id);
alter table public.message_templates add constraint message_templates_category_check CHECK ((category = ANY (ARRAY['missing_docs'::text, 'reminder'::text, 'greeting'::text, 'thank_you'::text, 'custom'::text])));
alter table public.message_thread_members add constraint message_thread_members_pkey PRIMARY KEY (thread_id, user_id);
alter table public.message_threads add constraint message_threads_pkey PRIMARY KEY (id);
alter table public.message_threads add constraint message_threads_subject_check CHECK (((char_length(subject) >= 1) AND (char_length(subject) <= 200)));
alter table public.messages add constraint messages_pkey PRIMARY KEY (id);
alter table public.messages add constraint messages_body_check CHECK ((char_length(body) <= 10000));
alter table public.mf_submissions add constraint mf_submissions_pkey PRIMARY KEY (id);
alter table public.mf_submissions add constraint mf_submissions_env_check CHECK ((env = ANY (ARRAY['prod'::text, 'test'::text])));
alter table public.mf_submissions add constraint mf_submissions_method_check CHECK ((method = ANY (ARRAY['auth'::text, 'signature'::text])));
alter table public.mf_submissions add constraint mf_submissions_status_check CHECK ((status = ANY (ARRAY['prepared'::text, 'sent'::text, 'done'::text, 'rejected'::text, 'error'::text])));
alter table public.miska_chat_history add constraint miska_chat_history_pkey PRIMARY KEY (user_id, company_id);
alter table public.miska_conversations add constraint miska_conversations_pkey PRIMARY KEY (id);
alter table public.miska_conversations add constraint miska_conversations_channel_check CHECK ((channel = ANY (ARRAY['whatsapp'::text, 'app'::text])));
alter table public.miska_conversations add constraint miska_conversations_status_check CHECK ((status = ANY (ARRAY['ok'::text, 'pending'::text, 'error'::text])));
alter table public.miska_knowledge add constraint miska_knowledge_pkey PRIMARY KEY (id);
alter table public.miska_knowledge add constraint miska_knowledge_answer_check CHECK (((char_length(answer) >= 2) AND (char_length(answer) <= 4000)));
alter table public.miska_knowledge add constraint miska_knowledge_question_check CHECK (((char_length(question) >= 2) AND (char_length(question) <= 1000)));
alter table public.month_closing_changes add constraint month_closing_changes_pkey PRIMARY KEY (id);
alter table public.month_closing_changes add constraint month_closing_changes_kind_check CHECK ((kind = ANY (ARRAY['added'::text, 'changed'::text, 'removed'::text])));
alter table public.month_closings add constraint month_closings_company_id_month_key UNIQUE (company_id, month);
alter table public.month_closings add constraint month_closings_pkey PRIMARY KEY (id);
alter table public.month_closings add constraint month_closings_month_check CHECK ((month ~ '^\d{4}-\d{2}$'::text));
alter table public.month_closings add constraint month_closings_status_check CHECK ((status = ANY (ARRAY['closed'::text, 'reopened'::text])));
alter table public.monthly_checklists add constraint monthly_checklists_company_id_month_key UNIQUE (company_id, month);
alter table public.monthly_checklists add constraint monthly_checklists_pkey PRIMARY KEY (id);
alter table public.monthly_checklists add constraint monthly_checklists_month_status_check CHECK (((month_status)::text = ANY ((ARRAY['dokumenty_niekompletne'::character varying, 'oczekuje_na_klienta'::character varying, 'dokumenty_przyjete'::character varying, 'gotowe_do_ksiegowania'::character varying, 'w_trakcie_ksiegowania'::character varying, 'rozliczenie_gotowe'::character varying, 'podatki_do_zaplaty'::character varying, 'miesiac_zamkniety'::character varying])::text[])));
alter table public.notification_history add constraint notification_history_pkey PRIMARY KEY (id);
alter table public.notification_history add constraint notification_history_channel_check CHECK ((channel = ANY (ARRAY['whatsapp'::text, 'panel'::text, 'both'::text])));
alter table public.notification_history add constraint notification_history_status_check CHECK ((status = ANY (ARRAY['sent'::text, 'delivered'::text, 'read'::text, 'resolved'::text, 'failed'::text])));
alter table public.offer_costing_settings add constraint offer_costing_settings_pkey PRIMARY KEY (company_id);
alter table public.offer_item_synonyms add constraint offer_item_synonyms_company_id_phrase_norm_key UNIQUE (company_id, phrase_norm);
alter table public.offer_item_synonyms add constraint offer_item_synonyms_pkey PRIMARY KEY (id);
alter table public.office_client_settings add constraint office_client_settings_pkey PRIMARY KEY (company_id);
alter table public.office_client_settings add constraint office_client_settings_documents_reminder_day_check CHECK (((documents_reminder_day IS NULL) OR ((documents_reminder_day >= 1) AND (documents_reminder_day <= 28))));
alter table public.office_client_settings add constraint office_client_settings_monthly_fee_check CHECK (((monthly_fee IS NULL) OR (monthly_fee >= (0)::numeric)));
alter table public.office_client_settings add constraint office_client_settings_tax_reminder_days_check CHECK (((tax_reminder_days IS NULL) OR ((tax_reminder_days >= 1) AND (tax_reminder_days <= 60))));
alter table public.office_saved_views add constraint office_saved_views_pkey PRIMARY KEY (id);
alter table public.office_staff_rates add constraint office_staff_rates_pkey PRIMARY KEY (user_id);
alter table public.office_staff_rates add constraint office_staff_rates_hourly_cost_check CHECK ((hourly_cost >= (0)::numeric));
alter table public.office_status_marks add constraint office_status_marks_pkey PRIMARY KEY (company_id, period, kind);
alter table public.office_status_marks add constraint office_status_marks_kind_check CHECK ((kind = ANY (ARRAY['zus'::text, 'income'::text, 'vat'::text, 'upo'::text, 'annual'::text, 'docs'::text])));
alter table public.office_status_marks add constraint office_status_marks_status_check CHECK ((status = ANY (ARRAY['todo'::text, 'in_progress'::text, 'done'::text, 'na'::text])));
alter table public.office_time_auto add constraint office_time_auto_pkey PRIMARY KEY (user_id, company_id, work_date);
alter table public.office_time_auto add constraint office_time_auto_seconds_check CHECK (((seconds >= 0) AND (seconds <= 86400)));
alter table public.office_time_entries add constraint office_time_entries_pkey PRIMARY KEY (id);
alter table public.office_time_entries add constraint office_time_entries_minutes_check CHECK (((minutes >= 0) AND (minutes <= 1440)));
alter table public.office_time_entries add constraint office_time_entries_source_check CHECK ((source = ANY (ARRAY['timer'::text, 'manual'::text, 'activity'::text, 'meeting'::text, 'phone'::text])));
alter table public.office_time_settings add constraint office_time_settings_pkey PRIMARY KEY (user_id);
alter table public.office_time_settings add constraint office_time_settings_min_hourly_rate_check CHECK ((min_hourly_rate >= (0)::numeric));
alter table public.payroll_ai_validations add constraint payroll_ai_validations_pkey PRIMARY KEY (id);
alter table public.payroll_audit_log add constraint payroll_audit_log_pkey PRIMARY KEY (id);
alter table public.payroll_entries add constraint payroll_entries_pkey PRIMARY KEY (id);
alter table public.payroll_entries add constraint payroll_entries_civil_law_type_check CHECK (((civil_law_type IS NULL) OR (civil_law_type = ANY (ARRAY['full_zus'::text, 'healthcare_only'::text, 'no_contributions'::text, 'student'::text, 'pensioner'::text, 'self_employed'::text, 'foreign'::text]))));
alter table public.payroll_entries add constraint payroll_entries_contract_type_check CHECK ((contract_type = ANY (ARRAY['employment_contract'::text, 'civil_law'::text, 'task_order'::text, 'b2b'::text])));
alter table public.payroll_entries add constraint payroll_entries_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'calculated'::text, 'approved'::text, 'paid'::text, 'rejected'::text])));
alter table public.payroll_lists add constraint payroll_lists_pkey PRIMARY KEY (id);
alter table public.payroll_lists add constraint payroll_lists_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'calculated'::text, 'ai_reviewed'::text, 'sent_to_client'::text, 'client_approved'::text, 'approved_by_accountant'::text, 'paid'::text, 'booked'::text, 'archived'::text])));
alter table public.personal_access_grants add constraint personal_access_grants_pkey PRIMARY KEY (id);
alter table public.personal_access_grants add constraint personal_access_grants_status_check CHECK ((status = ANY (ARRAY['active'::text, 'revoked'::text])));
alter table public.personal_accounts add constraint personal_accounts_pkey PRIMARY KEY (user_id);
alter table public.personal_ai_usage add constraint personal_ai_usage_pkey PRIMARY KEY (id);
alter table public.personal_plans add constraint personal_plans_pkey PRIMARY KEY (user_id);
alter table public.personal_plans add constraint personal_plans_extra_questions_check CHECK ((extra_questions >= 0));
alter table public.personal_plans add constraint personal_plans_plan_check CHECK ((plan = ANY (ARRAY['free'::text, 'pit'::text, 'plus'::text, 'doradca'::text])));
alter table public.personal_plans add constraint personal_plans_requested_plan_check CHECK (((requested_plan IS NULL) OR (requested_plan = ANY (ARRAY['pit'::text, 'plus'::text, 'doradca'::text]))));
alter table public.personal_tax_documents add constraint personal_tax_documents_pkey PRIMARY KEY (id);
alter table public.personal_tax_documents add constraint personal_tax_documents_kind_check CHECK ((kind = ANY (ARRAY['PIT-11'::text, 'PIT-11A'::text, 'PIT-8C'::text, 'PIT-40A'::text, 'IFT-1'::text, 'UPO'::text, 'ZEZNANIE'::text, 'INNE'::text])));
alter table public.personal_tax_documents add constraint personal_tax_documents_year_check CHECK (((year IS NULL) OR ((year >= 2000) AND (year <= 2100))));
alter table public.pit_declarations add constraint pit_declarations_pkey PRIMARY KEY (id);
alter table public.pit_declarations add constraint pit_declarations_declaration_type_check CHECK ((declaration_type = ANY (ARRAY['pit_4r'::text, 'pit_11'::text, 'pit_8ar'::text])));
alter table public.pit_settings add constraint pit_settings_pkey PRIMARY KEY (company_id, year);
alter table public.pit_settings add constraint pit_settings_income_share_check CHECK (((income_share > (0)::numeric) AND (income_share <= (100)::numeric)));
alter table public.pit_settings add constraint pit_settings_loss_deduction_check CHECK ((loss_deduction >= (0)::numeric));
alter table public.pit_settings add constraint pit_settings_settlement_period_check CHECK ((settlement_period = ANY (ARRAY['monthly'::text, 'quarterly'::text])));
alter table public.pit_settings add constraint pit_settings_tax_office_code_check CHECK (((tax_office_code IS NULL) OR (tax_office_code ~ '^\d{4}$'::text)));
alter table public.pit_settings add constraint pit_settings_year_check CHECK (((year >= 2020) AND (year <= 2100)));
alter table public.pit_settings add constraint pit_settings_zus_variant_check CHECK ((zus_variant = ANY (ARRAY['duzy'::text, 'preferencyjny'::text, 'ulga_na_start'::text, 'brak'::text])));
alter table public.pkd_checks add constraint pkd_checks_pkey PRIMARY KEY (id);
alter table public.pkd_checks add constraint pkd_checks_trigger_check CHECK ((trigger = ANY (ARRAY['manual'::text, 'cron'::text])));
alter table public.privacy_consents add constraint privacy_consents_user_id_policy_version_key UNIQUE (user_id, policy_version);
alter table public.privacy_consents add constraint privacy_consents_pkey PRIMARY KEY (id);
alter table public.product_departments add constraint product_departments_pkey PRIMARY KEY (id);
alter table public.project_contracts add constraint project_contracts_pkey PRIMARY KEY (id);
alter table public.project_contracts add constraint project_contracts_ai_status_check CHECK ((ai_status = ANY (ARRAY['none'::text, 'ok'::text, 'to_verify'::text, 'failed'::text])));
alter table public.project_contracts add constraint project_contracts_payment_days_check CHECK (((payment_days IS NULL) OR (payment_days >= 0)));
alter table public.project_contracts add constraint project_contracts_retention_base_check CHECK ((retention_base = ANY (ARRAY['gross'::text, 'net'::text])));
alter table public.project_contracts add constraint project_contracts_retention_long_months_check CHECK (((retention_long_months IS NULL) OR (retention_long_months >= 0)));
alter table public.project_contracts add constraint project_contracts_retention_long_percent_check CHECK (((retention_long_percent IS NULL) OR ((retention_long_percent >= (0)::numeric) AND (retention_long_percent <= (100)::numeric))));
alter table public.project_contracts add constraint project_contracts_retention_short_days_check CHECK (((retention_short_days IS NULL) OR (retention_short_days >= 0)));
alter table public.project_contracts add constraint project_contracts_retention_short_percent_check CHECK (((retention_short_percent IS NULL) OR ((retention_short_percent >= (0)::numeric) AND (retention_short_percent <= (100)::numeric))));
alter table public.project_contracts add constraint project_contracts_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'confirmed'::text])));
alter table public.project_expenses add constraint project_expenses_pkey PRIMARY KEY (id);
alter table public.project_expenses add constraint project_expenses_amount_check CHECK ((amount >= (0)::numeric));
alter table public.project_expenses add constraint project_expenses_payment_method_check CHECK ((payment_method = ANY (ARRAY['cash'::text, 'transfer'::text, 'card'::text, 'other'::text])));
alter table public.projects add constraint projects_pkey PRIMARY KEY (id);
alter table public.projects add constraint projects_reminder_months_check CHECK ((reminder_months >= 0));
alter table public.projects add constraint projects_reminder_years_check CHECK ((reminder_years >= 0));
alter table public.projects add constraint projects_status_check CHECK ((status = ANY (ARRAY['active'::text, 'finished'::text, 'settled'::text])));
alter table public.protocol_project_requests add constraint protocol_project_requests_pkey PRIMARY KEY (id);
alter table public.protocol_project_requests add constraint protocol_project_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])));
alter table public.protocol_writer_projects add constraint protocol_writer_projects_pkey PRIMARY KEY (writer_id, project_id);
alter table public.protocol_writers add constraint protocol_writers_token_key UNIQUE (token);
alter table public.protocol_writers add constraint protocol_writers_pkey PRIMARY KEY (id);
alter table public.protocol_writers add constraint protocol_writers_status_check CHECK ((status = ANY (ARRAY['invited'::text, 'active'::text, 'revoked'::text])));
alter table public.public_tender_marks add constraint public_tender_marks_pkey PRIMARY KEY (company_id, tender_id);
alter table public.public_tender_marks add constraint public_tender_marks_outcome_check CHECK ((outcome = ANY (ARRAY['won'::text, 'lost'::text, 'cancelled'::text])));
alter table public.public_tender_marks add constraint public_tender_marks_status_check CHECK ((status = ANY (ARRAY['watch'::text, 'bid'::text, 'hidden'::text])));
alter table public.public_tender_sync add constraint public_tender_sync_pkey PRIMARY KEY (source);
alter table public.public_tenders add constraint public_tenders_source_source_id_key UNIQUE (source, source_id);
alter table public.public_tenders add constraint public_tenders_pkey PRIMARY KEY (id);
alter table public.public_tenders add constraint public_tenders_kind_check CHECK ((kind = ANY (ARRAY['notice'::text, 'result'::text])));
alter table public.public_tenders add constraint public_tenders_source_check CHECK ((source = ANY (ARRAY['bzp'::text, 'ted'::text])));
alter table public.purchase_invoice_payments add constraint purchase_invoice_payments_pkey PRIMARY KEY (id);
alter table public.purchase_invoice_payments add constraint purchase_invoice_payments_amount_check CHECK ((amount > (0)::numeric));
alter table public.purchase_invoice_payments add constraint purchase_invoice_payments_source_check CHECK ((source = ANY (ARRAY['bank_file'::text, 'bank_api'::text, 'manual'::text])));
alter table public.push_subscriptions add constraint push_subscriptions_endpoint_key UNIQUE (endpoint);
alter table public.push_subscriptions add constraint push_subscriptions_pkey PRIMARY KEY (id);
alter table public.record_comments add constraint record_comments_pkey PRIMARY KEY (id);
alter table public.record_comments add constraint record_comments_target_type_check CHECK ((target_type = ANY (ARRAY['ksef'::text, 'sale'::text, 'document'::text])));
alter table public.record_comments add constraint record_comments_visibility_check CHECK ((visibility = ANY (ARRAY['client'::text, 'internal'::text])));
alter table public.recurring_invoices add constraint recurring_invoices_pkey PRIMARY KEY (id);
alter table public.recurring_invoices add constraint recurring_invoices_frequency_check CHECK ((frequency = ANY (ARRAY['weekly'::text, 'monthly'::text, 'quarterly'::text, 'yearly'::text])));
alter table public.recurring_invoices add constraint recurring_invoices_interval_count_check CHECK (((interval_count >= 1) AND (interval_count <= 12)));
alter table public.recurring_invoices add constraint recurring_invoices_sale_date_mode_check CHECK ((sale_date_mode = ANY (ARRAY['issue'::text, 'prev_month_end'::text, 'month_end'::text])));
alter table public.sales_invoice_attachments add constraint sales_invoice_attachments_pkey PRIMARY KEY (id);
alter table public.sales_invoice_attachments add constraint sales_invoice_attachments_kind_check CHECK ((kind = ANY (ARRAY['work_protocol'::text, 'other'::text])));
alter table public.sales_invoice_attachments add constraint sales_invoice_attachments_one_invoice CHECK ((num_nonnulls(invoice_id, ksef_invoice_id) = 1));
alter table public.sales_invoice_items add constraint sales_invoice_items_pkey PRIMARY KEY (id);
alter table public.sales_invoice_payments add constraint sales_invoice_payments_pkey PRIMARY KEY (id);
alter table public.sales_invoice_payments add constraint sales_invoice_payments_amount_check CHECK ((amount <> (0)::numeric));
alter table public.sales_invoice_payments add constraint sales_invoice_payments_kind_check CHECK ((kind = ANY (ARRAY['payment'::text, 'retention_release'::text])));
alter table public.sales_invoice_payments add constraint sales_invoice_payments_method_check CHECK ((method = ANY (ARRAY['transfer'::text, 'cash'::text, 'card'::text, 'compensation'::text, 'other'::text])));
alter table public.sales_invoice_payments add constraint sales_invoice_payments_one_invoice CHECK ((num_nonnulls(invoice_id, ksef_invoice_id, archived_invoice_id) = 1));
alter table public.sales_invoice_payments add constraint sales_invoice_payments_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'bank_file'::text, 'bank_api'::text, 'import'::text])));
alter table public.sales_invoices add constraint sales_invoices_pkey PRIMARY KEY (id);
alter table public.sales_invoices add constraint sales_invoices_buyer_id_type_check CHECK ((buyer_id_type = ANY (ARRAY['NIP'::text, 'UE'::text, 'OTHER'::text, 'NONE'::text])));
alter table public.sales_invoices add constraint sales_invoices_calc_from_check CHECK ((calc_from = ANY (ARRAY['net'::text, 'gross'::text])));
alter table public.sales_invoices add constraint sales_invoices_correction_type_check CHECK (((correction_type IS NULL) OR (correction_type = ANY (ARRAY['amount'::text, 'non_amount'::text]))));
alter table public.sales_invoices add constraint sales_invoices_kind_check CHECK ((kind = ANY (ARRAY['VAT'::text, 'KOR'::text, 'ZAL'::text, 'ROZ'::text, 'UPR'::text, 'KOR_ZAL'::text, 'KOR_ROZ'::text, 'PRO'::text])));
alter table public.sales_invoices add constraint sales_invoices_ksef_status_check CHECK ((ksef_status = ANY (ARRAY['not_sent'::text, 'queued'::text, 'sending'::text, 'processing'::text, 'accepted'::text, 'rejected'::text, 'error'::text])));
alter table public.sales_invoices add constraint sales_invoices_margin_procedure_chk CHECK (((margin_procedure IS NULL) OR (margin_procedure = ANY (ARRAY['travel'::text, 'used'::text, 'art'::text, 'antiques'::text]))));
alter table public.sales_invoices add constraint sales_invoices_oss_supply_check CHECK (((oss_supply IS NULL) OR (oss_supply = ANY (ARRAY['goods'::text, 'services'::text]))));
alter table public.sales_invoices add constraint sales_invoices_payment_status_check CHECK ((payment_status = ANY (ARRAY['unpaid'::text, 'partial'::text, 'paid'::text])));
alter table public.sales_invoices add constraint sales_invoices_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'issued'::text, 'cancelled'::text])));
alter table public.sales_offers add constraint sales_offers_pkey PRIMARY KEY (id);
alter table public.sales_offers add constraint sales_offers_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'sent'::text, 'accepted'::text, 'rejected'::text])));
alter table public.site_protocols add constraint site_protocols_company_id_number_year_number_seq_key UNIQUE (company_id, number_year, number_seq);
alter table public.site_protocols add constraint site_protocols_pkey PRIMARY KEY (id);
alter table public.site_protocols add constraint site_protocols_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'submitted'::text, 'approved'::text, 'rejected'::text])));
alter table public.site_work_entries add constraint site_work_entries_pkey PRIMARY KEY (id);
alter table public.site_work_entries add constraint site_work_entries_hours_check CHECK (((hours IS NULL) OR ((hours > (0)::numeric) AND (hours <= (24)::numeric))));
alter table public.site_work_entries add constraint site_work_entries_kind_check CHECK ((kind = ANY (ARRAY['hours'::text, 'receipt'::text, 'problem'::text, 'progress'::text, 'note'::text])));
alter table public.site_work_entries add constraint site_work_entries_status_check CHECK ((status = ANY (ARRAY['new'::text, 'approved'::text, 'in_costs'::text, 'rejected'::text, 'resolved'::text])));
alter table public.site_worker_assignments add constraint site_worker_assignments_pkey PRIMARY KEY (id);
alter table public.site_workers add constraint site_workers_pkey PRIMARY KEY (id);
alter table public.site_workers add constraint site_workers_hourly_rate_check CHECK (((hourly_rate IS NULL) OR (hourly_rate >= (0)::numeric)));
alter table public.site_workers add constraint site_workers_kind_check CHECK ((kind = ANY (ARRAY['employee'::text, 'external'::text, 'subcontractor'::text])));
alter table public.site_workers add constraint site_workers_name_check CHECK ((length(btrim(name)) > 0));
alter table public.site_workers add constraint site_workers_phone_check CHECK ((phone ~ '^\+[0-9]{8,15}$'::text));
alter table public.system_settings add constraint system_settings_key_key UNIQUE (key);
alter table public.system_settings add constraint system_settings_pkey PRIMARY KEY (id);
alter table public.tax_advisors add constraint tax_advisors_pkey PRIMARY KEY (id);
alter table public.tax_obligation_payments add constraint tax_obligation_payments_bank_transaction_id_key UNIQUE (bank_transaction_id);
alter table public.tax_obligation_payments add constraint tax_obligation_payments_pkey PRIMARY KEY (id);
alter table public.tax_obligation_payments add constraint tax_obligation_payments_amount_check CHECK ((amount > (0)::numeric));
alter table public.tax_obligation_payments add constraint tax_obligation_payments_source_check CHECK ((source = ANY (ARRAY['auto'::text, 'manual'::text])));
alter table public.tax_obligation_templates add constraint tax_obligation_templates_company_id_tax_type_key UNIQUE (company_id, tax_type);
alter table public.tax_obligation_templates add constraint tax_obligation_templates_pkey PRIMARY KEY (id);
alter table public.tax_obligation_templates add constraint tax_obligation_templates_cycle_check CHECK ((cycle = ANY (ARRAY['monthly'::text, 'quarterly'::text])));
alter table public.tax_obligation_templates add constraint tax_obligation_templates_default_amount_check CHECK (((default_amount IS NULL) OR (default_amount >= (0)::numeric)));
alter table public.tax_obligation_templates add constraint tax_obligation_templates_due_day_check CHECK (((due_day >= 1) AND (due_day <= 31)));
alter table public.tax_obligations add constraint tax_obligations_company_id_month_tax_type_key UNIQUE (company_id, month, tax_type);
alter table public.tax_obligations add constraint tax_obligations_pkey PRIMARY KEY (id);
alter table public.tax_obligations add constraint tax_obligations_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'paid'::text, 'overdue'::text, 'partially_paid'::text])));
alter table public.tax_obligations add constraint tax_obligations_tax_type_check CHECK ((tax_type = ANY (ARRAY['VAT'::text, 'PIT'::text, 'PIT4'::text, 'CIT'::text, 'ZUS'::text, 'ZUS_SPOLKA'::text, 'PPK'::text, 'FEE'::text, 'OTHER'::text])));
alter table public.tax_obligations_summary add constraint tax_obligations_summary_pkey PRIMARY KEY (id);
alter table public.tax_returns add constraint tax_returns_pkey PRIMARY KEY (id);
alter table public.tax_returns add constraint tax_returns_form_check CHECK ((form = ANY (ARRAY['PIT-36'::text, 'PIT-36L'::text, 'PIT-28'::text, 'PIT-37'::text, 'PIT-38'::text])));
alter table public.tax_returns add constraint tax_returns_owner_chk CHECK (((company_id IS NOT NULL) OR (user_id IS NOT NULL)));
alter table public.tax_returns add constraint tax_returns_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'ready'::text, 'sent'::text, 'accepted'::text])));
alter table public.tax_returns add constraint tax_returns_year_check CHECK (((year >= 2020) AND (year <= 2100)));
alter table public.timesheets add constraint timesheets_pkey PRIMARY KEY (id);
alter table public.timesheets add constraint timesheets_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'submitted'::text, 'approved'::text, 'rejected'::text])));
alter table public.timesheets add constraint timesheets_work_type_check CHECK ((work_type = ANY (ARRAY['normal'::text, 'overtime'::text, 'night'::text, 'weekend'::text, 'holiday'::text])));
alter table public.ui_translations add constraint ui_translations_pkey PRIMARY KEY (lang, source);
alter table public.ui_translations add constraint ui_translations_lang_check CHECK ((lang = ANY (ARRAY['en'::text, 'de'::text, 'ru'::text, 'uk'::text])));
alter table public.ui_translations add constraint ui_translations_origin_check CHECK ((origin = ANY (ARRAY['ai'::text, 'manual'::text])));
alter table public.usage_pricing add constraint usage_pricing_pkey PRIMARY KEY (company_id);
alter table public.user_accountants add constraint user_accountants_user_id_accountant_user_id_key UNIQUE (user_id, accountant_user_id);
alter table public.user_accountants add constraint user_accountants_pkey PRIMARY KEY (id);
alter table public.user_action_daily add constraint user_action_daily_pkey PRIMARY KEY (id);
alter table public.user_activity_daily add constraint user_activity_daily_pkey PRIMARY KEY (id);
alter table public.user_notices add constraint user_notices_pkey PRIMARY KEY (user_id, notice);
alter table public.users add constraint users_email_key UNIQUE (email);
alter table public.users add constraint users_pkey PRIMARY KEY (id);
alter table public.users add constraint users_theme_preference_check CHECK (((theme_preference)::text = ANY ((ARRAY['light'::character varying, 'dark'::character varying, 'system'::character varying])::text[])));
alter table public.vehicle_events add constraint vehicle_events_pkey PRIMARY KEY (id);
alter table public.vehicle_events add constraint vehicle_events_kind_check CHECK ((kind = ANY (ARRAY['fuel'::text, 'oil'::text, 'inspection'::text, 'service'::text, 'tires'::text, 'other'::text])));
alter table public.vehicle_events add constraint vehicle_events_liters_check CHECK (((liters IS NULL) OR (liters >= (0)::numeric)));
alter table public.vehicle_events add constraint vehicle_events_odometer_check CHECK (((odometer IS NULL) OR (odometer >= 0)));
alter table public.vehicle_events add constraint vehicle_events_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'upload'::text, 'whatsapp'::text])));
alter table public.vehicle_events add constraint vehicle_events_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'done'::text])));
alter table public.vehicle_mileage_months add constraint vehicle_mileage_months_vehicle_id_month_key UNIQUE (vehicle_id, month);
alter table public.vehicle_mileage_months add constraint vehicle_mileage_months_pkey PRIMARY KEY (id);
alter table public.vehicle_mileage_months add constraint vehicle_mileage_months_month_check CHECK ((month ~ '^\d{4}-\d{2}$'::text));
alter table public.vehicle_mileage_months add constraint vehicle_mileage_months_odometer_end_check CHECK (((odometer_end IS NULL) OR (odometer_end >= 0)));
alter table public.vehicle_mileage_months add constraint vehicle_mileage_months_odometer_start_check CHECK (((odometer_start IS NULL) OR (odometer_start >= 0)));
alter table public.vehicle_routes add constraint vehicle_routes_pkey PRIMARY KEY (id);
alter table public.vehicle_routes add constraint vehicle_routes_distance_km_check CHECK ((distance_km > (0)::numeric));
alter table public.vehicle_trips add constraint vehicle_trips_pkey PRIMARY KEY (id);
alter table public.vehicle_trips add constraint vehicle_trips_distance_km_check CHECK ((distance_km > (0)::numeric));
alter table public.vehicle_trips add constraint vehicle_trips_odometer_end_check CHECK (((odometer_end IS NULL) OR (odometer_end >= 0)));
alter table public.vehicle_trips add constraint vehicle_trips_odometer_start_check CHECK (((odometer_start IS NULL) OR (odometer_start >= 0)));
alter table public.vehicle_trips add constraint vehicle_trips_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'whatsapp'::text])));
alter table public.vehicles add constraint vehicles_pkey PRIMARY KEY (id);
alter table public.vehicles add constraint vehicles_fuel_type_check CHECK ((fuel_type = ANY (ARRAY['diesel'::text, 'petrol'::text, 'lpg'::text, 'hybrid'::text, 'electric'::text, 'other'::text])));
alter table public.vehicles add constraint vehicles_initial_odometer_check CHECK ((initial_odometer >= 0));
alter table public.vehicles add constraint vehicles_oil_interval_km_check CHECK ((oil_interval_km > 0));
alter table public.vehicles add constraint vehicles_oil_interval_months_check CHECK ((oil_interval_months > 0));
alter table public.vehicles add constraint vehicles_rate_class_check CHECK ((rate_class = ANY (ARRAY['car_le900'::text, 'car_gt900'::text, 'motorcycle'::text, 'moped'::text])));
alter table public.vehicles add constraint vehicles_rate_per_km_check CHECK (((rate_per_km IS NULL) OR (rate_per_km >= (0)::numeric)));
alter table public.vehicles add constraint vehicles_registration_check CHECK ((length(btrim(registration)) > 0));
alter table public.vehicles add constraint vehicles_usage_kind_check CHECK ((usage_kind = ANY (ARRAY['company'::text, 'private'::text])));
alter table public.vehicles add constraint vehicles_vat_class_check CHECK ((vat_class = ANY (ARRAY['passenger'::text, 'truck'::text])));
alter table public.visitor_chat_messages add constraint visitor_chat_messages_pkey PRIMARY KEY (id);
alter table public.visitor_leads add constraint visitor_leads_pkey PRIMARY KEY (id);
alter table public.visitor_leads add constraint visitor_leads_check CHECK (((email IS NOT NULL) OR (phone IS NOT NULL)));
alter table public.visitor_leads add constraint visitor_leads_status_check CHECK ((status = ANY (ARRAY['new'::text, 'contacted'::text, 'closed'::text])));
alter table public.warehouse_categories add constraint warehouse_categories_company_id_name_key UNIQUE (company_id, name);
alter table public.warehouse_categories add constraint warehouse_categories_pkey PRIMARY KEY (id);
alter table public.warehouse_item_aliases add constraint warehouse_item_aliases_company_id_item_key_key UNIQUE (company_id, item_key);
alter table public.warehouse_item_aliases add constraint warehouse_item_aliases_pkey PRIMARY KEY (id);
alter table public.warehouse_items add constraint warehouse_items_company_id_item_key_key UNIQUE (company_id, item_key);
alter table public.warehouse_items add constraint warehouse_items_pkey PRIMARY KEY (id);
alter table public.warehouse_moves add constraint warehouse_moves_pkey PRIMARY KEY (id);
alter table public.warehouse_moves add constraint warehouse_moves_kind_check CHECK ((kind = ANY (ARRAY['in'::text, 'out'::text, 'inventory'::text])));
alter table public.warehouse_scans add constraint warehouse_scans_pkey PRIMARY KEY (ksef_invoice_id);
alter table public.warehouse_stocktake_lines add constraint warehouse_stocktake_lines_stocktake_id_item_id_key UNIQUE (stocktake_id, item_id);
alter table public.warehouse_stocktake_lines add constraint warehouse_stocktake_lines_pkey PRIMARY KEY (id);
alter table public.warehouse_stocktakes add constraint warehouse_stocktakes_pkey PRIMARY KEY (id);
alter table public.warehouse_stocktakes add constraint warehouse_stocktakes_status_check CHECK ((status = ANY (ARRAY['open'::text, 'closed'::text])));
alter table public.whatsapp_messages add constraint whatsapp_messages_message_sid_key UNIQUE (message_sid);
alter table public.whatsapp_messages add constraint whatsapp_messages_pkey PRIMARY KEY (id);
alter table public.whatsapp_messages add constraint whatsapp_messages_ai_analysis_status_check CHECK ((ai_analysis_status = ANY (ARRAY['pending'::text, 'processing'::text, 'completed'::text, 'failed'::text])));
alter table public.whatsapp_messages add constraint whatsapp_messages_direction_check CHECK ((direction = ANY (ARRAY['incoming'::text, 'outgoing'::text])));
alter table public.whatsapp_pending_invoices add constraint whatsapp_pending_invoices_pkey PRIMARY KEY (id);
alter table public.whatsapp_pending_invoices add constraint whatsapp_pending_invoices_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'issued'::text, 'cancelled'::text, 'expired'::text])));
alter table public.work_protocols add constraint work_protocols_company_id_number_year_number_seq_key UNIQUE (company_id, number_year, number_seq);
alter table public.work_protocols add constraint work_protocols_pkey PRIMARY KEY (id);
alter table public.zus_balances add constraint zus_balances_pkey PRIMARY KEY (id);
alter table public.zus_balances add constraint zus_balances_arrears_check CHECK ((arrears >= (0)::numeric));
alter table public.zus_balances add constraint zus_balances_overpayment_check CHECK ((overpayment >= (0)::numeric));
alter table public.zus_balances add constraint zus_balances_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'file'::text])));
alter table public.zus_client_settings add constraint zus_client_settings_pkey PRIMARY KEY (company_id);
alter table public.zus_client_settings add constraint zus_client_settings_accident_rate_check CHECK (((accident_rate IS NULL) OR ((accident_rate > (0)::numeric) AND (accident_rate < (10)::numeric))));
alter table public.zus_client_settings add constraint zus_client_settings_nfz_code_check CHECK (((nfz_code IS NULL) OR (nfz_code ~ '^(0[1-9]|1[0-6])R$'::text)));
alter table public.zus_client_settings add constraint zus_client_settings_owner_pesel_check CHECK (((owner_pesel IS NULL) OR (owner_pesel ~ '^\d{11}$'::text)));
alter table public.zus_client_settings add constraint zus_client_settings_pel_status_check CHECK (((pel_status IS NULL) OR (pel_status = ANY (ARRAY['yes'::text, 'no'::text, 'pending'::text]))));
alter table public.zus_client_settings add constraint zus_client_settings_title_code_check CHECK (((title_code IS NULL) OR (title_code = ANY (ARRAY['0510'::text, '0570'::text, '0590'::text, '0540'::text]))));
alter table public.zus_declarations add constraint zus_declarations_pkey PRIMARY KEY (id);
alter table public.zus_declarations add constraint zus_declarations_declaration_type_check CHECK ((declaration_type = ANY (ARRAY['rca'::text, 'rza'::text, 'rsa'::text, 'dra'::text])));
alter table public.zus_declarations add constraint zus_declarations_period_month_check CHECK (((period_month >= 1) AND (period_month <= 12)));
alter table public.zus_months add constraint zus_months_pkey PRIMARY KEY (company_id, month);
alter table public.zus_months add constraint zus_months_month_check CHECK ((month ~ '^\d{4}-(0[1-9]|1[0-2])$'::text));
alter table public.zus_registrations add constraint zus_registrations_company_id_person_key_kind_event_date_key UNIQUE (company_id, person_key, kind, event_date);
alter table public.zus_registrations add constraint zus_registrations_pkey PRIMARY KEY (id);
alter table public.zus_registrations add constraint zus_registrations_kind_check CHECK ((kind = ANY (ARRAY['zua'::text, 'zwua'::text, 'zza'::text])));

-- Klucze obce
alter table public.absences add constraint absences_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.absences add constraint absences_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE;
alter table public.accountant_referral_codes add constraint accountant_referral_codes_accountant_user_id_fkey FOREIGN KEY (accountant_user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.accounting_profiles add constraint accounting_profiles_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.ai_assistant_answers add constraint ai_assistant_answers_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.ai_assistant_answers add constraint ai_assistant_answers_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;
alter table public.ai_assistant_usage add constraint ai_assistant_usage_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.ai_assistant_usage add constraint ai_assistant_usage_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.attendance_months add constraint attendance_months_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.attendance_worker_documents add constraint attendance_worker_documents_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.attendance_worker_documents add constraint attendance_worker_documents_replaced_by_fkey FOREIGN KEY (replaced_by) REFERENCES attendance_worker_documents(id) ON DELETE SET NULL;
alter table public.attendance_worker_documents add constraint attendance_worker_documents_signed_from_id_fkey FOREIGN KEY (signed_from_id) REFERENCES attendance_worker_documents(id) ON DELETE SET NULL;
alter table public.attendance_worker_documents add constraint attendance_worker_documents_worker_id_fkey FOREIGN KEY (worker_id) REFERENCES attendance_workers(id) ON DELETE CASCADE;
alter table public.attendance_workers add constraint attendance_workers_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.bank_imports add constraint bank_imports_bank_account_id_fkey FOREIGN KEY (bank_account_id) REFERENCES company_bank_accounts(id) ON DELETE SET NULL;
alter table public.bank_imports add constraint bank_imports_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.bank_transactions add constraint bank_transactions_bank_account_id_fkey FOREIGN KEY (bank_account_id) REFERENCES company_bank_accounts(id) ON DELETE SET NULL;
alter table public.bank_transactions add constraint bank_transactions_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.bank_transactions add constraint bank_transactions_counter_account_fk FOREIGN KEY (counter_account_id) REFERENCES company_bank_accounts(id) ON DELETE SET NULL;
alter table public.bank_transactions add constraint bank_transactions_import_id_fkey FOREIGN KEY (import_id) REFERENCES bank_imports(id) ON DELETE SET NULL;
alter table public.bank_transactions add constraint bank_transactions_paired_tx_fk FOREIGN KEY (paired_tx_id) REFERENCES bank_transactions(id) ON DELETE SET NULL;
alter table public.cash_register_reports add constraint cash_register_reports_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.cash_register_reports add constraint cash_register_reports_document_id_fkey FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE SET NULL;
alter table public.checklist_items add constraint checklist_items_checklist_id_fkey FOREIGN KEY (checklist_id) REFERENCES monthly_checklists(id) ON DELETE CASCADE;
alter table public.cit_adjustments add constraint cit_adjustments_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.cit_settings add constraint cit_settings_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.client_notifications add constraint client_notifications_notification_history_id_fkey FOREIGN KEY (notification_history_id) REFERENCES notification_history(id);
alter table public.company_bank_accounts add constraint company_bank_accounts_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.company_contracts add constraint company_contracts_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.company_contracts add constraint company_contracts_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL;
alter table public.company_invitations add constraint company_invitations_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.company_invitations add constraint company_invitations_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.company_users add constraint company_users_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.company_users add constraint company_users_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.costing_kit_items add constraint costing_kit_items_kit_id_fkey FOREIGN KEY (kit_id) REFERENCES costing_kits(id) ON DELETE CASCADE;
alter table public.costing_kit_items add constraint costing_kit_items_material_id_fkey FOREIGN KEY (material_id) REFERENCES costing_materials(id) ON DELETE CASCADE;
alter table public.costing_kits add constraint costing_kits_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.costing_material_purchases add constraint costing_material_purchases_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.costing_materials add constraint costing_materials_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.costing_purchase_links add constraint costing_purchase_links_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.costing_purchase_links add constraint costing_purchase_links_material_id_fkey FOREIGN KEY (material_id) REFERENCES costing_materials(id) ON DELETE CASCADE;
alter table public.costing_purchase_scans add constraint costing_purchase_scans_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.demo_leads add constraint demo_leads_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;
alter table public.documents add constraint documents_bank_transaction_id_fkey FOREIGN KEY (bank_transaction_id) REFERENCES bank_transactions(id) ON DELETE SET NULL;
alter table public.documents add constraint documents_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.documents add constraint documents_duplicate_of_fkey FOREIGN KEY (duplicate_of) REFERENCES documents(id) ON DELETE SET NULL;
alter table public.documents add constraint documents_insurance_policy_id_fkey FOREIGN KEY (insurance_policy_id) REFERENCES insurance_policies(id) ON DELETE SET NULL;
alter table public.documents add constraint documents_ksef_invoice_id_fkey FOREIGN KEY (ksef_invoice_id) REFERENCES ksef_imported_invoices(id) ON DELETE SET NULL;
alter table public.documents add constraint documents_lease_id_fkey FOREIGN KEY (lease_id) REFERENCES leases(id) ON DELETE SET NULL;
alter table public.documents add constraint documents_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL;
alter table public.documents add constraint documents_sales_invoice_id_fkey FOREIGN KEY (sales_invoice_id) REFERENCES sales_invoices(id) ON DELETE SET NULL;
alter table public.documents add constraint documents_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE SET NULL;
alter table public.email_inbound_blocked add constraint email_inbound_blocked_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.email_signatures add constraint email_signatures_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.email_signatures add constraint email_signatures_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.employees add constraint employees_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.employment_contracts add constraint employment_contracts_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.employment_contracts add constraint employment_contracts_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE;
alter table public.expense_refund_payees add constraint expense_refund_payees_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.fixed_asset_changes add constraint fixed_asset_changes_asset_id_fkey FOREIGN KEY (asset_id) REFERENCES fixed_assets(id) ON DELETE CASCADE;
alter table public.fixed_asset_changes add constraint fixed_asset_changes_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.fixed_asset_skips add constraint fixed_asset_skips_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.fixed_asset_skips add constraint fixed_asset_skips_ksef_invoice_id_fkey FOREIGN KEY (ksef_invoice_id) REFERENCES ksef_imported_invoices(id) ON DELETE CASCADE;
alter table public.fixed_assets add constraint fixed_assets_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.fixed_assets add constraint fixed_assets_ksef_invoice_id_fkey FOREIGN KEY (ksef_invoice_id) REFERENCES ksef_imported_invoices(id) ON DELETE SET NULL;
alter table public.gl_accounts add constraint gl_accounts_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.gl_entries add constraint gl_entries_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.gl_fiscal_years add constraint gl_fiscal_years_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.gl_jpk_settings add constraint gl_jpk_settings_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.gl_lines add constraint gl_lines_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.gl_lines add constraint gl_lines_entry_id_fkey FOREIGN KEY (entry_id) REFERENCES gl_entries(id) ON DELETE CASCADE;
alter table public.hr_alerts add constraint hr_alerts_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.hr_alerts add constraint hr_alerts_contract_id_fkey FOREIGN KEY (contract_id) REFERENCES employment_contracts(id) ON DELETE CASCADE;
alter table public.hr_alerts add constraint hr_alerts_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE;
alter table public.hr_contract_templates add constraint hr_contract_templates_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.hr_documents add constraint hr_documents_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.hr_documents add constraint hr_documents_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE SET NULL;
alter table public.insurance_history_requests add constraint insurance_history_requests_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.insurance_history_requests add constraint insurance_history_requests_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE;
alter table public.insurance_periods add constraint insurance_periods_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.insurance_periods add constraint insurance_periods_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE;
alter table public.insurance_policies add constraint insurance_policies_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.insurance_policies add constraint insurance_policies_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE SET NULL;
alter table public.invoice_categories add constraint invoice_categories_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.invoice_counters add constraint invoice_counters_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.invoice_deductions add constraint invoice_deductions_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.invoice_deductions add constraint invoice_deductions_contract_id_fkey FOREIGN KEY (contract_id) REFERENCES project_contracts(id) ON DELETE SET NULL;
alter table public.invoice_deductions add constraint invoice_deductions_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES sales_invoices(id) ON DELETE CASCADE;
alter table public.invoice_deductions add constraint invoice_deductions_ksef_invoice_id_fkey FOREIGN KEY (ksef_invoice_id) REFERENCES ksef_imported_invoices(id) ON DELETE CASCADE;
alter table public.invoice_deductions add constraint invoice_deductions_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES sales_invoice_payments(id) ON DELETE SET NULL;
alter table public.invoice_emails add constraint invoice_emails_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.invoice_emails add constraint invoice_emails_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES sales_invoices(id) ON DELETE CASCADE;
alter table public.invoice_line_allocations add constraint invoice_line_allocations_category_id_fkey FOREIGN KEY (category_id) REFERENCES invoice_categories(id) ON DELETE SET NULL;
alter table public.invoice_line_allocations add constraint invoice_line_allocations_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES ksef_imported_invoices(id) ON DELETE CASCADE;
alter table public.invoice_line_allocations add constraint invoice_line_allocations_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL;
alter table public.invoice_line_allocations add constraint invoice_line_allocations_scope_id_fkey FOREIGN KEY (scope_id) REFERENCES invoice_scopes(id) ON DELETE SET NULL;
alter table public.invoice_products add constraint invoice_products_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.invoice_products add constraint invoice_products_department_id_fkey FOREIGN KEY (department_id) REFERENCES product_departments(id) ON DELETE SET NULL;
alter table public.invoice_products add constraint invoice_products_kit_id_fkey FOREIGN KEY (kit_id) REFERENCES costing_kits(id) ON DELETE SET NULL;
alter table public.invoice_scopes add constraint invoice_scopes_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.invoice_settings add constraint invoice_settings_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.invoice_stores add constraint invoice_stores_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.jpk_files add constraint jpk_files_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.kpir_entries add constraint kpir_entries_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.kpir_inventories add constraint kpir_inventories_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.kpir_overrides add constraint kpir_overrides_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.ksef_auth_sessions add constraint ksef_auth_sessions_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_category_id_fkey FOREIGN KEY (category_id) REFERENCES invoice_categories(id) ON DELETE SET NULL;
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_document_id_fkey FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE SET NULL;
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_lease_id_fkey FOREIGN KEY (lease_id) REFERENCES leases(id) ON DELETE SET NULL;
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL;
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_scope_id_fkey FOREIGN KEY (scope_id) REFERENCES invoice_scopes(id) ON DELETE SET NULL;
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_store_id_fkey FOREIGN KEY (store_id) REFERENCES invoice_stores(id) ON DELETE SET NULL;
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_suggested_project_id_fkey FOREIGN KEY (suggested_project_id) REFERENCES projects(id) ON DELETE SET NULL;
alter table public.ksef_imported_invoices add constraint ksef_imported_invoices_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE SET NULL;
alter table public.ksef_integrations add constraint ksef_integrations_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.ksef_send_passes add constraint ksef_send_passes_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.ksef_sync_runs add constraint ksef_sync_runs_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.late_document_alerts add constraint late_document_alerts_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.late_document_alerts add constraint late_document_alerts_document_id_fkey FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE SET NULL;
alter table public.leases add constraint leases_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.leases add constraint leases_document_id_fkey FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE SET NULL;
alter table public.leases add constraint leases_fixed_asset_id_fkey FOREIGN KEY (fixed_asset_id) REFERENCES fixed_assets(id) ON DELETE SET NULL;
alter table public.leases add constraint leases_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE SET NULL;
alter table public.message_attachments add constraint message_attachments_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.message_attachments add constraint message_attachments_message_id_fkey FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE;
alter table public.message_attachments add constraint message_attachments_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES message_threads(id) ON DELETE CASCADE;
alter table public.message_attachments add constraint message_attachments_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL;
alter table public.message_signatures add constraint message_signatures_attachment_id_fkey FOREIGN KEY (attachment_id) REFERENCES message_attachments(id) ON DELETE CASCADE;
alter table public.message_signatures add constraint message_signatures_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES message_threads(id) ON DELETE CASCADE;
alter table public.message_signatures add constraint message_signatures_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.message_thread_members add constraint message_thread_members_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES message_threads(id) ON DELETE CASCADE;
alter table public.message_thread_members add constraint message_thread_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.message_threads add constraint message_threads_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.message_threads add constraint message_threads_created_by_fkey FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;
alter table public.messages add constraint messages_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.messages add constraint messages_reply_to_id_fkey FOREIGN KEY (reply_to_id) REFERENCES messages(id) ON DELETE SET NULL;
alter table public.messages add constraint messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE SET NULL;
alter table public.messages add constraint messages_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES message_threads(id) ON DELETE CASCADE;
alter table public.mf_submissions add constraint mf_submissions_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.month_closing_changes add constraint month_closing_changes_closing_id_fkey FOREIGN KEY (closing_id) REFERENCES month_closings(id) ON DELETE CASCADE;
alter table public.month_closing_changes add constraint month_closing_changes_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.month_closings add constraint month_closings_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.monthly_checklists add constraint monthly_checklists_client_confirmed_by_fkey FOREIGN KEY (client_confirmed_by) REFERENCES users(id);
alter table public.monthly_checklists add constraint monthly_checklists_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.offer_costing_settings add constraint offer_costing_settings_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.offer_item_synonyms add constraint offer_item_synonyms_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.offer_item_synonyms add constraint offer_item_synonyms_product_id_fkey FOREIGN KEY (product_id) REFERENCES invoice_products(id) ON DELETE CASCADE;
alter table public.office_client_settings add constraint office_client_settings_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.office_staff_rates add constraint office_staff_rates_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.office_status_marks add constraint office_status_marks_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.office_time_auto add constraint office_time_auto_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.office_time_auto add constraint office_time_auto_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.office_time_entries add constraint office_time_entries_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.office_time_entries add constraint office_time_entries_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.office_time_settings add constraint office_time_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.payroll_ai_validations add constraint payroll_ai_validations_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.payroll_ai_validations add constraint payroll_ai_validations_payroll_list_id_fkey FOREIGN KEY (payroll_list_id) REFERENCES payroll_lists(id) ON DELETE CASCADE;
alter table public.payroll_audit_log add constraint payroll_audit_log_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.payroll_audit_log add constraint payroll_audit_log_payroll_list_id_fkey FOREIGN KEY (payroll_list_id) REFERENCES payroll_lists(id) ON DELETE CASCADE;
alter table public.payroll_entries add constraint payroll_entries_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.payroll_entries add constraint payroll_entries_contract_id_fkey FOREIGN KEY (contract_id) REFERENCES employment_contracts(id) ON DELETE SET NULL;
alter table public.payroll_entries add constraint payroll_entries_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE;
alter table public.payroll_entries add constraint payroll_entries_payroll_list_id_fkey FOREIGN KEY (payroll_list_id) REFERENCES payroll_lists(id) ON DELETE CASCADE;
alter table public.payroll_lists add constraint payroll_lists_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.personal_access_grants add constraint personal_access_grants_advisor_id_fkey FOREIGN KEY (advisor_id) REFERENCES tax_advisors(id) ON DELETE SET NULL;
alter table public.personal_access_grants add constraint personal_access_grants_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.personal_accounts add constraint personal_accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.personal_ai_usage add constraint personal_ai_usage_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.personal_plans add constraint personal_plans_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.personal_tax_documents add constraint personal_tax_documents_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.pit_declarations add constraint pit_declarations_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.pit_declarations add constraint pit_declarations_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE SET NULL;
alter table public.pit_declarations add constraint pit_declarations_payroll_list_id_fkey FOREIGN KEY (payroll_list_id) REFERENCES payroll_lists(id) ON DELETE SET NULL;
alter table public.pit_settings add constraint pit_settings_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.pkd_checks add constraint pkd_checks_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.privacy_consents add constraint privacy_consents_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.product_departments add constraint product_departments_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.project_contracts add constraint project_contracts_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.project_contracts add constraint project_contracts_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;
alter table public.project_expenses add constraint project_expenses_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;
alter table public.projects add constraint projects_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.protocol_project_requests add constraint protocol_project_requests_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.protocol_project_requests add constraint protocol_project_requests_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL;
alter table public.protocol_project_requests add constraint protocol_project_requests_writer_id_fkey FOREIGN KEY (writer_id) REFERENCES protocol_writers(id) ON DELETE CASCADE;
alter table public.protocol_writer_projects add constraint protocol_writer_projects_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.protocol_writer_projects add constraint protocol_writer_projects_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;
alter table public.protocol_writer_projects add constraint protocol_writer_projects_writer_id_fkey FOREIGN KEY (writer_id) REFERENCES protocol_writers(id) ON DELETE CASCADE;
alter table public.protocol_writers add constraint protocol_writers_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.protocol_writers add constraint protocol_writers_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.public_tender_marks add constraint public_tender_marks_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.public_tender_marks add constraint public_tender_marks_offer_id_fkey FOREIGN KEY (offer_id) REFERENCES sales_offers(id) ON DELETE SET NULL;
alter table public.public_tender_marks add constraint public_tender_marks_tender_id_fkey FOREIGN KEY (tender_id) REFERENCES public_tenders(id) ON DELETE CASCADE;
alter table public.purchase_invoice_payments add constraint purchase_invoice_payments_bank_transaction_id_fkey FOREIGN KEY (bank_transaction_id) REFERENCES bank_transactions(id) ON DELETE CASCADE;
alter table public.purchase_invoice_payments add constraint purchase_invoice_payments_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.purchase_invoice_payments add constraint purchase_invoice_payments_ksef_invoice_id_fkey FOREIGN KEY (ksef_invoice_id) REFERENCES ksef_imported_invoices(id) ON DELETE CASCADE;
alter table public.push_subscriptions add constraint push_subscriptions_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.recurring_invoices add constraint recurring_invoices_buyer_company_id_fkey FOREIGN KEY (buyer_company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.recurring_invoices add constraint recurring_invoices_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.recurring_invoices add constraint recurring_invoices_template_invoice_id_fkey FOREIGN KEY (template_invoice_id) REFERENCES sales_invoices(id) ON DELETE SET NULL;
alter table public.recurring_invoices add constraint recurring_invoices_usage_company_id_fkey FOREIGN KEY (usage_company_id) REFERENCES companies(id) ON DELETE SET NULL;
alter table public.sales_invoice_attachments add constraint sales_invoice_attachments_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.sales_invoice_attachments add constraint sales_invoice_attachments_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES sales_invoices(id) ON DELETE CASCADE;
alter table public.sales_invoice_attachments add constraint sales_invoice_attachments_ksef_invoice_id_fkey FOREIGN KEY (ksef_invoice_id) REFERENCES ksef_imported_invoices(id) ON DELETE CASCADE;
alter table public.sales_invoice_items add constraint sales_invoice_items_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES sales_invoices(id) ON DELETE CASCADE;
alter table public.sales_invoice_items add constraint sales_invoice_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES invoice_products(id) ON DELETE SET NULL;
alter table public.sales_invoice_payments add constraint sales_invoice_payments_archived_invoice_id_fkey FOREIGN KEY (archived_invoice_id) REFERENCES archived_invoices(id) ON DELETE CASCADE;
alter table public.sales_invoice_payments add constraint sales_invoice_payments_bank_tx_fk FOREIGN KEY (bank_transaction_id) REFERENCES bank_transactions(id) ON DELETE SET NULL;
alter table public.sales_invoice_payments add constraint sales_invoice_payments_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.sales_invoice_payments add constraint sales_invoice_payments_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES sales_invoices(id) ON DELETE CASCADE;
alter table public.sales_invoice_payments add constraint sales_invoice_payments_ksef_invoice_id_fkey FOREIGN KEY (ksef_invoice_id) REFERENCES ksef_imported_invoices(id) ON DELETE CASCADE;
alter table public.sales_invoices add constraint sales_invoices_bank_account_fk FOREIGN KEY (bank_account_id) REFERENCES company_bank_accounts(id) ON DELETE SET NULL;
alter table public.sales_invoices add constraint sales_invoices_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.sales_invoices add constraint sales_invoices_corrected_fk FOREIGN KEY (corrected_invoice_id) REFERENCES sales_invoices(id) ON DELETE SET NULL;
alter table public.sales_invoices add constraint sales_invoices_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL;
alter table public.sales_offers add constraint sales_offers_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.sales_offers add constraint sales_offers_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES sales_invoices(id) ON DELETE SET NULL;
alter table public.sales_offers add constraint sales_offers_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL;
alter table public.site_protocols add constraint site_protocols_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.site_protocols add constraint site_protocols_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES sales_invoices(id) ON DELETE SET NULL;
alter table public.site_protocols add constraint site_protocols_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL;
alter table public.site_protocols add constraint site_protocols_writer_id_fkey FOREIGN KEY (writer_id) REFERENCES protocol_writers(id) ON DELETE SET NULL;
alter table public.site_work_entries add constraint site_work_entries_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.site_work_entries add constraint site_work_entries_document_id_fkey FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE SET NULL;
alter table public.site_work_entries add constraint site_work_entries_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL;
alter table public.site_work_entries add constraint site_work_entries_worker_id_fkey FOREIGN KEY (worker_id) REFERENCES site_workers(id) ON DELETE CASCADE;
alter table public.site_worker_assignments add constraint site_worker_assignments_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.site_worker_assignments add constraint site_worker_assignments_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;
alter table public.site_worker_assignments add constraint site_worker_assignments_worker_id_fkey FOREIGN KEY (worker_id) REFERENCES site_workers(id) ON DELETE CASCADE;
alter table public.site_workers add constraint site_workers_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.tax_advisors add constraint tax_advisors_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;
alter table public.tax_obligation_payments add constraint tax_obligation_payments_bank_transaction_id_fkey FOREIGN KEY (bank_transaction_id) REFERENCES bank_transactions(id) ON DELETE CASCADE;
alter table public.tax_obligation_payments add constraint tax_obligation_payments_obligation_id_fkey FOREIGN KEY (obligation_id) REFERENCES tax_obligations(id) ON DELETE CASCADE;
alter table public.tax_obligation_templates add constraint tax_obligation_templates_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.tax_returns add constraint tax_returns_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.tax_returns add constraint tax_returns_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.timesheets add constraint timesheets_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.timesheets add constraint timesheets_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE;
alter table public.usage_pricing add constraint usage_pricing_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.user_accountants add constraint user_accountants_accountant_user_id_fkey FOREIGN KEY (accountant_user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.user_accountants add constraint user_accountants_referral_code_id_fkey FOREIGN KEY (referral_code_id) REFERENCES accountant_referral_codes(id) ON DELETE SET NULL;
alter table public.user_accountants add constraint user_accountants_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.user_action_daily add constraint user_action_daily_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.user_action_daily add constraint user_action_daily_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.user_activity_daily add constraint user_activity_daily_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.user_activity_daily add constraint user_activity_daily_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.user_notices add constraint user_notices_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.vehicle_events add constraint vehicle_events_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.vehicle_events add constraint vehicle_events_document_id_fkey FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE SET NULL;
alter table public.vehicle_events add constraint vehicle_events_ksef_invoice_id_fkey FOREIGN KEY (ksef_invoice_id) REFERENCES ksef_imported_invoices(id) ON DELETE SET NULL;
alter table public.vehicle_events add constraint vehicle_events_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE CASCADE;
alter table public.vehicle_mileage_months add constraint vehicle_mileage_months_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.vehicle_mileage_months add constraint vehicle_mileage_months_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE CASCADE;
alter table public.vehicle_routes add constraint vehicle_routes_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.vehicle_trips add constraint vehicle_trips_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.vehicle_trips add constraint vehicle_trips_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE CASCADE;
alter table public.vehicles add constraint vehicles_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.warehouse_categories add constraint warehouse_categories_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.warehouse_item_aliases add constraint warehouse_item_aliases_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.warehouse_item_aliases add constraint warehouse_item_aliases_item_id_fkey FOREIGN KEY (item_id) REFERENCES warehouse_items(id) ON DELETE CASCADE;
alter table public.warehouse_items add constraint warehouse_items_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.warehouse_moves add constraint warehouse_moves_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.warehouse_moves add constraint warehouse_moves_item_id_fkey FOREIGN KEY (item_id) REFERENCES warehouse_items(id) ON DELETE CASCADE;
alter table public.warehouse_moves add constraint warehouse_moves_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL;
alter table public.warehouse_scans add constraint warehouse_scans_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.warehouse_stocktake_lines add constraint warehouse_stocktake_lines_item_id_fkey FOREIGN KEY (item_id) REFERENCES warehouse_items(id) ON DELETE CASCADE;
alter table public.warehouse_stocktake_lines add constraint warehouse_stocktake_lines_stocktake_id_fkey FOREIGN KEY (stocktake_id) REFERENCES warehouse_stocktakes(id) ON DELETE CASCADE;
alter table public.warehouse_stocktakes add constraint warehouse_stocktakes_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.whatsapp_messages add constraint whatsapp_messages_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES conversations(id);
alter table public.whatsapp_pending_invoices add constraint whatsapp_pending_invoices_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.whatsapp_pending_invoices add constraint whatsapp_pending_invoices_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES sales_invoices(id) ON DELETE CASCADE;
alter table public.work_protocols add constraint work_protocols_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.work_protocols add constraint work_protocols_offer_id_fkey FOREIGN KEY (offer_id) REFERENCES sales_offers(id) ON DELETE SET NULL;
alter table public.zus_balances add constraint zus_balances_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.zus_client_settings add constraint zus_client_settings_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.zus_declarations add constraint zus_declarations_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.zus_declarations add constraint zus_declarations_payroll_list_id_fkey FOREIGN KEY (payroll_list_id) REFERENCES payroll_lists(id) ON DELETE SET NULL;
alter table public.zus_months add constraint zus_months_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.zus_registrations add constraint zus_registrations_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.ksef_error_logs add constraint ksef_error_logs_user_id_fkey foreign key (user_id) references auth.users(id) on delete set null;

-- Indeksy
CREATE INDEX IF NOT EXISTS idx_absences_company ON public.absences USING btree (company_id, start_date DESC);
CREATE INDEX IF NOT EXISTS idx_absences_employee ON public.absences USING btree (employee_id);
CREATE INDEX IF NOT EXISTS idx_referral_codes_accountant ON public.accountant_referral_codes USING btree (accountant_user_id);
CREATE INDEX IF NOT EXISTS idx_referral_codes_code ON public.accountant_referral_codes USING btree (code);
CREATE INDEX IF NOT EXISTS idx_accounting_profiles_company ON public.accounting_profiles USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_ai_assistant_answers_company ON public.ai_assistant_answers USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_assistant_answers_phone_idx ON public.ai_assistant_answers USING btree (phone, created_at DESC) WHERE (phone IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ai_answers_escalated_open ON public.ai_assistant_answers USING btree (escalated_at DESC) WHERE ((escalated_at IS NOT NULL) AND (admin_replied_at IS NULL) AND (reviewed_at IS NULL));
CREATE INDEX IF NOT EXISTS idx_ai_assistant_answers_rating ON public.ai_assistant_answers USING btree (rating, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_assistant_answers_created ON public.ai_assistant_answers USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS ai_assistant_answers_forwarded_idx ON public.ai_assistant_answers USING btree (company_id, forwarded_at) WHERE (forwarded_at IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ai_assistant_answers_flagged ON public.ai_assistant_answers USING btree (flagged, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_assistant_usage_company_created_idx ON public.ai_assistant_usage USING btree (company_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ai_assistant_usage_user ON public.ai_assistant_usage USING btree (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_assistant_usage_created_idx ON public.ai_assistant_usage USING btree (created_at);
CREATE INDEX IF NOT EXISTS idx_ai_assistant_usage_company ON public.ai_assistant_usage USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_analysis_message ON public.ai_document_analysis USING btree (whatsapp_message_id);
CREATE INDEX IF NOT EXISTS idx_ai_analysis_status ON public.ai_document_analysis USING btree (processing_status);
CREATE INDEX IF NOT EXISTS idx_ai_interactions_created_at ON public.ai_interactions USING btree (created_at);
CREATE INDEX IF NOT EXISTS idx_ai_interactions_company_id ON public.ai_interactions USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_ai_interactions_status ON public.ai_interactions USING btree (status);
CREATE INDEX IF NOT EXISTS idx_ai_suggestions_created_at ON public.ai_suggestions USING btree (created_at);
CREATE INDEX IF NOT EXISTS idx_ai_suggestions_user_id ON public.ai_suggestions USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_ai_suggestions_type ON public.ai_suggestions USING btree (suggestion_type);
CREATE INDEX IF NOT EXISTS idx_ai_suggestions_status ON public.ai_suggestions USING btree (status);
CREATE INDEX IF NOT EXISTS idx_ai_suggestions_company_id ON public.ai_suggestions USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_ai_suggestions_module ON public.ai_suggestions USING btree (module);
CREATE INDEX IF NOT EXISTS ai_token_usage_company_created_idx ON public.ai_token_usage USING btree (company_id, created_at);
CREATE INDEX IF NOT EXISTS approval_events_target_idx ON public.approval_events USING btree (target_type, target_id);
CREATE INDEX IF NOT EXISTS approval_paths_company_idx ON public.approval_paths USING btree (company_id, kind);
CREATE UNIQUE INDEX uq_archived_invoices_number ON public.archived_invoices USING btree (company_id, kind, number, issue_date);
CREATE INDEX IF NOT EXISTS idx_archived_invoices_company ON public.archived_invoices USING btree (company_id, kind, issue_date DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_worker_documents_worker ON public.attendance_worker_documents USING btree (worker_id);
CREATE INDEX IF NOT EXISTS attendance_worker_documents_open_idx ON public.attendance_worker_documents USING btree (company_id) WHERE (important AND (handled_at IS NULL));
CREATE INDEX IF NOT EXISTS attendance_worker_documents_valid_idx ON public.attendance_worker_documents USING btree (valid_until) WHERE ((valid_until IS NOT NULL) AND (replaced_by IS NULL));
CREATE UNIQUE INDEX idx_attendance_worker_documents_share_token ON public.attendance_worker_documents USING btree (share_token) WHERE (share_token IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_attendance_workers_company ON public.attendance_workers USING btree (company_id);
CREATE INDEX IF NOT EXISTS attendance_workers_sign_pending_idx ON public.attendance_workers USING btree (company_id) WHERE (contract_sign_status = ANY (ARRAY['to_sign'::text, 'signed'::text]));
CREATE INDEX IF NOT EXISTS idx_bank_imports_file_hash ON public.bank_imports USING btree (company_id, file_hash) WHERE (file_hash IS NOT NULL);
CREATE UNIQUE INDEX uq_bank_transactions_dedupe ON public.bank_transactions USING btree (company_id, dedupe_key);
CREATE INDEX IF NOT EXISTS idx_bank_transactions_account ON public.bank_transactions USING btree (company_id, bank_account_id, booking_date DESC);
CREATE INDEX IF NOT EXISTS idx_bank_transactions_transfer ON public.bank_transactions USING btree (company_id, transfer_kind) WHERE (transfer_kind IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_bank_transactions_company ON public.bank_transactions USING btree (company_id, status, booking_date DESC);
CREATE INDEX IF NOT EXISTS idx_bank_transactions_import ON public.bank_transactions USING btree (import_id);
CREATE INDEX IF NOT EXISTS idx_cash_register_reports_company ON public.cash_register_reports USING btree (company_id, period_month);
CREATE INDEX IF NOT EXISTS idx_cash_register_reports_document ON public.cash_register_reports USING btree (document_id);
CREATE INDEX IF NOT EXISTS idx_checklist_items_checklist ON public.checklist_items USING btree (checklist_id);
CREATE INDEX IF NOT EXISTS idx_cit_adjustments_company ON public.cit_adjustments USING btree (company_id, year);
CREATE INDEX IF NOT EXISTS idx_client_notifications_user ON public.client_notifications USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_client_notifications_status ON public.client_notifications USING btree (status);
CREATE INDEX IF NOT EXISTS idx_client_notifications_company ON public.client_notifications USING btree (company_id);
CREATE UNIQUE INDEX companies_nip_active_unique ON public.companies USING btree (nip) WHERE ((deleted_at IS NULL) AND (nip IS NOT NULL));
CREATE INDEX IF NOT EXISTS companies_deleted_at_idx ON public.companies USING btree (deleted_at) WHERE (deleted_at IS NOT NULL);
CREATE UNIQUE INDEX uq_companies_invoice_inbox_token ON public.companies USING btree (invoice_inbox_token) WHERE (invoice_inbox_token IS NOT NULL);
CREATE INDEX IF NOT EXISTS companies_demo_idx ON public.companies USING btree (demo_last_used_at) WHERE is_demo;
CREATE INDEX IF NOT EXISTS company_admin_events_company_idx ON public.company_admin_events USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_company_bank_accounts_company ON public.company_bank_accounts USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_company_contracts_company ON public.company_contracts USING btree (company_id, category);
CREATE INDEX IF NOT EXISTS idx_company_contracts_project ON public.company_contracts USING btree (project_id) WHERE (project_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS company_invitations_pending_request_email ON public.company_invitations USING btree (company_id, lower(email)) WHERE ((kind = 'request'::text) AND (status = 'pending'::text));
CREATE INDEX IF NOT EXISTS company_invitations_email_idx ON public.company_invitations USING btree (lower(email)) WHERE (status = 'pending'::text);
CREATE UNIQUE INDEX company_invitations_one_pending_request ON public.company_invitations USING btree (company_id, user_id) WHERE ((kind = 'request'::text) AND (status = 'pending'::text));
CREATE INDEX IF NOT EXISTS company_invitations_company_idx ON public.company_invitations USING btree (company_id, status);
CREATE INDEX IF NOT EXISTS idx_company_phones_phone ON public.company_phones USING btree (phone_number);
CREATE INDEX IF NOT EXISTS idx_company_phones_company ON public.company_phones USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_company_users_company_id ON public.company_users USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_company_users_user_id ON public.company_users USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_company_users_roles ON public.company_users USING gin (roles);
CREATE INDEX IF NOT EXISTS idx_conversations_company ON public.conversations USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_conversations_contact_phone ON public.conversations USING btree (contact_phone);
CREATE INDEX IF NOT EXISTS idx_conversations_last_message ON public.conversations USING btree (last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_status ON public.conversations USING btree (status);
CREATE INDEX IF NOT EXISTS costing_kit_items_kit_idx ON public.costing_kit_items USING btree (kit_id);
CREATE INDEX IF NOT EXISTS costing_kits_company_idx ON public.costing_kits USING btree (company_id);
CREATE INDEX IF NOT EXISTS costing_material_purchases_key_idx ON public.costing_material_purchases USING btree (company_id, purchase_key);
CREATE INDEX IF NOT EXISTS costing_materials_purchase_key_idx ON public.costing_materials USING btree (company_id, purchase_key);
CREATE INDEX IF NOT EXISTS costing_materials_company_idx ON public.costing_materials USING btree (company_id);
CREATE INDEX IF NOT EXISTS costing_purchase_links_material_idx ON public.costing_purchase_links USING btree (material_id);
CREATE INDEX IF NOT EXISTS costing_purchase_scans_company_idx ON public.costing_purchase_scans USING btree (company_id);
CREATE INDEX IF NOT EXISTS demo_leads_email_idx ON public.demo_leads USING btree (lower(email));
CREATE INDEX IF NOT EXISTS demo_leads_created_idx ON public.demo_leads USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_documents_tax_authority ON public.documents USING btree (company_id, tax_authority) WHERE (tax_authority IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_documents_company_created ON public.documents USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_documents_bank_transaction_id ON public.documents USING btree (bank_transaction_id) WHERE (bank_transaction_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS documents_photo_invoices_idx ON public.documents USING btree (company_id, document_type) WHERE ((duplicate_of IS NULL) AND (ksef_invoice_id IS NULL));
CREATE INDEX IF NOT EXISTS idx_documents_company_month ON public.documents USING btree (company_id, month);
CREATE INDEX IF NOT EXISTS documents_file_path_idx ON public.documents USING btree (file_path);
CREATE INDEX IF NOT EXISTS idx_documents_project_id ON public.documents USING btree (project_id) WHERE (project_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_documents_to_verify ON public.documents USING btree (company_id) WHERE (verification_status = 'to_verify'::text);
CREATE INDEX IF NOT EXISTS idx_documents_insurance_policy_id ON public.documents USING btree (insurance_policy_id) WHERE (insurance_policy_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS documents_company_created_idx ON public.documents USING btree (company_id, created_at);
CREATE INDEX IF NOT EXISTS idx_documents_vehicle ON public.documents USING btree (vehicle_id) WHERE (vehicle_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_documents_lease ON public.documents USING btree (lease_id) WHERE (lease_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_email_inbound_log_company ON public.email_inbound_log USING btree (company_id, created_at DESC);
CREATE UNIQUE INDEX idx_email_signatures_logo_token ON public.email_signatures USING btree (logo_token);
CREATE INDEX IF NOT EXISTS idx_employees_company ON public.employees USING btree (company_id, last_name);
CREATE INDEX IF NOT EXISTS idx_employment_contracts_company ON public.employment_contracts USING btree (company_id, start_date DESC);
CREATE INDEX IF NOT EXISTS idx_employment_contracts_employee ON public.employment_contracts USING btree (employee_id);
CREATE INDEX IF NOT EXISTS idx_faq_patterns_intent ON public.faq_patterns USING btree (intent_key);
CREATE INDEX IF NOT EXISTS idx_fixed_asset_changes_asset ON public.fixed_asset_changes USING btree (asset_id);
CREATE INDEX IF NOT EXISTS idx_fixed_assets_company ON public.fixed_assets USING btree (company_id);
CREATE UNIQUE INDEX uq_gl_entries_source ON public.gl_entries USING btree (company_id, source_key) WHERE (source_key IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_gl_entries_company_date ON public.gl_entries USING btree (company_id, booking_date);
CREATE UNIQUE INDEX uq_gl_entries_no ON public.gl_entries USING btree (company_id, year, entry_no) WHERE (entry_no IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_gl_lines_account ON public.gl_lines USING btree (company_id, account_number);
CREATE INDEX IF NOT EXISTS idx_gl_lines_entry ON public.gl_lines USING btree (entry_id);
CREATE INDEX IF NOT EXISTS idx_hr_alerts_company ON public.hr_alerts USING btree (company_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_hr_alerts_contract ON public.hr_alerts USING btree (contract_id);
CREATE INDEX IF NOT EXISTS idx_hr_alerts_employee ON public.hr_alerts USING btree (employee_id);
CREATE INDEX IF NOT EXISTS idx_hr_contract_templates_company ON public.hr_contract_templates USING btree (company_id, kind);
CREATE INDEX IF NOT EXISTS idx_hr_documents_company ON public.hr_documents USING btree (company_id, upload_date DESC);
CREATE INDEX IF NOT EXISTS idx_hr_documents_employee ON public.hr_documents USING btree (employee_id);
CREATE INDEX IF NOT EXISTS insurance_history_requests_employee_idx ON public.insurance_history_requests USING btree (employee_id);
CREATE INDEX IF NOT EXISTS insurance_periods_employee_idx ON public.insurance_periods USING btree (employee_id);
CREATE INDEX IF NOT EXISTS idx_insurance_policies_end_date ON public.insurance_policies USING btree (end_date);
CREATE INDEX IF NOT EXISTS idx_insurance_policies_vehicle ON public.insurance_policies USING btree (vehicle_id) WHERE (vehicle_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_insurance_policies_next_payment_date ON public.insurance_policies USING btree (next_payment_date);
CREATE INDEX IF NOT EXISTS idx_insurance_policies_company_id ON public.insurance_policies USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_integration_requests_status ON public.integration_requests USING btree (status);
CREATE INDEX IF NOT EXISTS idx_integration_requests_user_id ON public.integration_requests USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_integration_requests_company_id ON public.integration_requests USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_intent_patterns_active ON public.intent_patterns USING btree (is_active);
CREATE INDEX IF NOT EXISTS idx_intent_patterns_type ON public.intent_patterns USING btree (intent_type);
CREATE INDEX IF NOT EXISTS idx_intent_patterns_priority ON public.intent_patterns USING btree (priority DESC);
CREATE INDEX IF NOT EXISTS idx_intent_logs_type ON public.intent_usage_logs USING btree (intent_type);
CREATE INDEX IF NOT EXISTS idx_intent_logs_type_created ON public.intent_usage_logs USING btree (intent_type, created_at);
CREATE INDEX IF NOT EXISTS idx_intent_logs_created ON public.intent_usage_logs USING btree (created_at);
CREATE UNIQUE INDEX uq_invoice_categories_name ON public.invoice_categories USING btree (company_id, lower(btrim(name)));
CREATE INDEX IF NOT EXISTS idx_invoice_categories_company ON public.invoice_categories USING btree (company_id, sort_order);
CREATE UNIQUE INDEX uq_invoice_contractors_name ON public.invoice_contractors USING btree (company_id, lower(name)) WHERE (nip IS NULL);
CREATE UNIQUE INDEX uq_invoice_contractors_nip ON public.invoice_contractors USING btree (company_id, nip) WHERE (nip IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_invoice_deductions_invoice ON public.invoice_deductions USING btree (invoice_id) WHERE (invoice_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_invoice_deductions_ksef ON public.invoice_deductions USING btree (ksef_invoice_id) WHERE (ksef_invoice_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_invoice_deductions_contract ON public.invoice_deductions USING btree (contract_id) WHERE (contract_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_invoice_emails_company ON public.invoice_emails USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_invoice_emails_invoice ON public.invoice_emails USING btree (invoice_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ila_category ON public.invoice_line_allocations USING btree (category_id);
CREATE INDEX IF NOT EXISTS idx_ila_project ON public.invoice_line_allocations USING btree (project_id);
CREATE INDEX IF NOT EXISTS idx_ila_company ON public.invoice_line_allocations USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_ila_scope ON public.invoice_line_allocations USING btree (scope_id) WHERE (scope_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_invoice_products_department ON public.invoice_products USING btree (department_id);
CREATE INDEX IF NOT EXISTS idx_invoice_products_company ON public.invoice_products USING btree (company_id, active);
CREATE UNIQUE INDEX uq_invoice_scopes_name ON public.invoice_scopes USING btree (company_id, lower(btrim(name)));
CREATE INDEX IF NOT EXISTS idx_invoice_scopes_company ON public.invoice_scopes USING btree (company_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_invoice_stores_company ON public.invoice_stores USING btree (company_id, sort_order);
CREATE UNIQUE INDEX uq_invoice_stores_name ON public.invoice_stores USING btree (company_id, lower(btrim(name)));
CREATE INDEX IF NOT EXISTS idx_jpk_files_company ON public.jpk_files USING btree (company_id, year, month);
CREATE INDEX IF NOT EXISTS idx_kpir_entries_company_date ON public.kpir_entries USING btree (company_id, entry_date);
CREATE INDEX IF NOT EXISTS idx_kpir_inventories_company ON public.kpir_inventories USING btree (company_id, inventory_date);
CREATE INDEX IF NOT EXISTS idx_ksef_auth_sessions_nip ON public.ksef_auth_sessions USING btree (nip);
CREATE INDEX IF NOT EXISTS idx_ksef_auth_sessions_expires_at ON public.ksef_auth_sessions USING btree (expires_at);
CREATE INDEX IF NOT EXISTS idx_ksef_auth_sessions_company_id ON public.ksef_auth_sessions USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_ksef_auth_sessions_session_id ON public.ksef_auth_sessions USING btree (session_id);
CREATE INDEX IF NOT EXISTS ksef_credentials_company_idx ON public.ksef_credentials USING btree (company_id) WHERE (revoked_at IS NULL);
CREATE INDEX IF NOT EXISTS ksef_credentials_user_idx ON public.ksef_credentials USING btree (user_id) WHERE (revoked_at IS NULL);
CREATE INDEX IF NOT EXISTS idx_ksef_error_logs_user_created ON public.ksef_error_logs USING btree (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ksef_error_logs_ksef_error_code ON public.ksef_error_logs USING btree (ksef_error_code);
CREATE INDEX IF NOT EXISTS idx_ksef_error_logs_endpoint ON public.ksef_error_logs USING btree (endpoint);
CREATE INDEX IF NOT EXISTS idx_ksef_imported_store ON public.ksef_imported_invoices USING btree (store_id) WHERE (store_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ksef_imported_invoices_photo_review ON public.ksef_imported_invoices USING btree (company_id) WHERE (photo_review_status = 'pending'::text);
CREATE INDEX IF NOT EXISTS idx_ksef_imported_invoices_review ON public.ksef_imported_invoices USING btree (company_id, review_status);
CREATE INDEX IF NOT EXISTS idx_ksef_imported_due ON public.ksef_imported_invoices USING btree (company_id, due_date) WHERE (due_date IS NOT NULL);
CREATE INDEX IF NOT EXISTS ksef_imported_invoices_to_describe_idx ON public.ksef_imported_invoices USING btree (company_id) WHERE (description_status = 'to_describe'::text);
CREATE INDEX IF NOT EXISTS idx_ksef_imported_invoices_booking ON public.ksef_imported_invoices USING btree (company_id, booking_type);
CREATE INDEX IF NOT EXISTS idx_ksef_imported_lease ON public.ksef_imported_invoices USING btree (lease_id) WHERE (lease_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ksef_imported_invoices_company ON public.ksef_imported_invoices USING btree (company_id, subject_type, issue_date DESC);
CREATE INDEX IF NOT EXISTS idx_ksef_imported_category ON public.ksef_imported_invoices USING btree (category_id) WHERE (category_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ksef_imported_vehicle ON public.ksef_imported_invoices USING btree (vehicle_id) WHERE (vehicle_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ksef_imported_project ON public.ksef_imported_invoices USING btree (project_id) WHERE (project_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ksef_imported_scope ON public.ksef_imported_invoices USING btree (scope_id) WHERE (scope_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS ksef_imported_invoices_ai_category_queue_idx ON public.ksef_imported_invoices USING btree (company_id, issue_date DESC) WHERE ((subject_type = 'Subject2'::text) AND (category_id IS NULL) AND (category_ai_checked_at IS NULL));
CREATE INDEX IF NOT EXISTS idx_ksef_imported_company_nip ON public.ksef_imported_invoices USING btree (company_id, seller_nip) WHERE (store_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ksef_imported_invoices_refund ON public.ksef_imported_invoices USING btree (company_id, refund_status) WHERE (refund_status IS NOT NULL);
CREATE INDEX IF NOT EXISTS ksef_imported_invoices_photo_idx ON public.ksef_imported_invoices USING btree (company_id) WHERE (origin = 'photo'::text);
CREATE INDEX IF NOT EXISTS idx_ksef_integrations_company_id ON public.ksef_integrations USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_ksef_integrations_certificate_status ON public.ksef_integrations USING btree (certificate_status);
CREATE INDEX IF NOT EXISTS idx_ksef_integrations_nip ON public.ksef_integrations USING btree (nip);
CREATE INDEX IF NOT EXISTS ksef_send_passes_company_user_idx ON public.ksef_send_passes USING btree (company_id, user_id, valid_until);
CREATE INDEX IF NOT EXISTS idx_ksef_sync_runs_company ON public.ksef_sync_runs USING btree (company_id, started_at DESC);
CREATE INDEX IF NOT EXISTS ksef_xml_runs_started_idx ON public.ksef_xml_runs USING btree (started_at DESC);
CREATE INDEX IF NOT EXISTS idx_late_document_alerts_company ON public.late_document_alerts USING btree (company_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leases_vehicle ON public.leases USING btree (vehicle_id) WHERE (vehicle_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_leases_company ON public.leases USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_message_attachments_thread ON public.message_attachments USING btree (thread_id);
CREATE INDEX IF NOT EXISTS idx_message_attachments_path ON public.message_attachments USING btree (file_path);
CREATE INDEX IF NOT EXISTS idx_message_signatures_path ON public.message_signatures USING btree (signed_file_path);
CREATE INDEX IF NOT EXISTS idx_templates_category ON public.message_templates USING btree (category);
CREATE INDEX IF NOT EXISTS idx_message_thread_members_user ON public.message_thread_members USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_message_threads_company ON public.message_threads USING btree (company_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_reply_to ON public.messages USING btree (reply_to_id) WHERE (reply_to_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_messages_thread ON public.messages USING btree (thread_id, created_at);
CREATE INDEX IF NOT EXISTS idx_mf_submissions_source ON public.mf_submissions USING btree (company_id, source, source_id);
CREATE INDEX IF NOT EXISTS miska_chat_history_updated_idx ON public.miska_chat_history USING btree (updated_at);
CREATE INDEX IF NOT EXISTS miska_conversations_company_idx ON public.miska_conversations USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS miska_conversations_created_idx ON public.miska_conversations USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_miska_knowledge_active ON public.miska_knowledge USING btree (company_id, created_at DESC) WHERE active;
CREATE INDEX IF NOT EXISTS idx_month_closing_changes_closing ON public.month_closing_changes USING btree (closing_id);
CREATE INDEX IF NOT EXISTS idx_month_closing_changes_open ON public.month_closing_changes USING btree (company_id) WHERE (acknowledged_at IS NULL);
CREATE INDEX IF NOT EXISTS idx_month_closings_status ON public.month_closings USING btree (status);
CREATE INDEX IF NOT EXISTS idx_monthly_checklists_company_month ON public.monthly_checklists USING btree (company_id, month);
CREATE INDEX IF NOT EXISTS idx_notification_history_company ON public.notification_history USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_notification_history_month ON public.notification_history USING btree (month);
CREATE INDEX IF NOT EXISTS offer_item_synonyms_product_idx ON public.offer_item_synonyms USING btree (product_id);
CREATE INDEX IF NOT EXISTS idx_office_saved_views_user ON public.office_saved_views USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_office_time_auto_company_date ON public.office_time_auto USING btree (company_id, work_date);
CREATE INDEX IF NOT EXISTS idx_office_time_entries_company_date ON public.office_time_entries USING btree (company_id, work_date);
CREATE UNIQUE INDEX idx_office_time_entries_running ON public.office_time_entries USING btree (user_id) WHERE ((source = 'timer'::text) AND (ended_at IS NULL));
CREATE INDEX IF NOT EXISTS idx_office_time_entries_user_date ON public.office_time_entries USING btree (user_id, work_date);
CREATE INDEX IF NOT EXISTS idx_payroll_ai_validations_list ON public.payroll_ai_validations USING btree (payroll_list_id);
CREATE INDEX IF NOT EXISTS idx_payroll_ai_validations_company ON public.payroll_ai_validations USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_payroll_audit_log_company ON public.payroll_audit_log USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_payroll_audit_log_list ON public.payroll_audit_log USING btree (payroll_list_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payroll_entries_company ON public.payroll_entries USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_payroll_entries_list ON public.payroll_entries USING btree (payroll_list_id);
CREATE INDEX IF NOT EXISTS idx_payroll_entries_employee ON public.payroll_entries USING btree (employee_id);
CREATE INDEX IF NOT EXISTS idx_payroll_entries_contract ON public.payroll_entries USING btree (contract_id);
CREATE INDEX IF NOT EXISTS idx_payroll_lists_company ON public.payroll_lists USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_personal_access_owner ON public.personal_access_grants USING btree (owner_user_id);
CREATE UNIQUE INDEX uq_personal_access_active ON public.personal_access_grants USING btree (owner_user_id, lower(advisor_email)) WHERE (status = 'active'::text);
CREATE INDEX IF NOT EXISTS idx_personal_access_email ON public.personal_access_grants USING btree (lower(advisor_email)) WHERE (status = 'active'::text);
CREATE INDEX IF NOT EXISTS idx_personal_ai_usage_user_norm ON public.personal_ai_usage USING btree (user_id, question_norm);
CREATE INDEX IF NOT EXISTS idx_personal_ai_usage_user_time ON public.personal_ai_usage USING btree (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_personal_tax_documents_user_year ON public.personal_tax_documents USING btree (user_id, year);
CREATE INDEX IF NOT EXISTS idx_pit_declarations_employee ON public.pit_declarations USING btree (employee_id);
CREATE INDEX IF NOT EXISTS idx_pit_declarations_list ON public.pit_declarations USING btree (payroll_list_id);
CREATE INDEX IF NOT EXISTS idx_pit_declarations_company ON public.pit_declarations USING btree (company_id, tax_year);
CREATE INDEX IF NOT EXISTS pkd_checks_company_idx ON public.pkd_checks USING btree (company_id, checked_at DESC);
CREATE INDEX IF NOT EXISTS privacy_consents_user_idx ON public.privacy_consents USING btree (user_id);
CREATE UNIQUE INDEX uq_product_departments_name ON public.product_departments USING btree (company_id, lower(name));
CREATE INDEX IF NOT EXISTS idx_project_contracts_short_due ON public.project_contracts USING btree (retention_short_due_date) WHERE (short_reminder_sent_at IS NULL);
CREATE INDEX IF NOT EXISTS idx_project_contracts_project ON public.project_contracts USING btree (project_id);
CREATE INDEX IF NOT EXISTS idx_project_contracts_company ON public.project_contracts USING btree (company_id);
CREATE INDEX IF NOT EXISTS project_expenses_project_idx ON public.project_expenses USING btree (project_id, expense_date);
CREATE INDEX IF NOT EXISTS idx_projects_due ON public.projects USING btree (retention_due_date) WHERE (reminder_sent_at IS NULL);
CREATE INDEX IF NOT EXISTS idx_projects_company ON public.projects USING btree (company_id);
CREATE INDEX IF NOT EXISTS protocol_project_requests_writer_idx ON public.protocol_project_requests USING btree (writer_id);
CREATE INDEX IF NOT EXISTS protocol_project_requests_company_idx ON public.protocol_project_requests USING btree (company_id, status);
CREATE INDEX IF NOT EXISTS protocol_writer_projects_company_idx ON public.protocol_writer_projects USING btree (company_id);
CREATE INDEX IF NOT EXISTS protocol_writers_company_idx ON public.protocol_writers USING btree (company_id, status);
CREATE UNIQUE INDEX protocol_writers_one_per_user ON public.protocol_writers USING btree (company_id, user_id) WHERE ((user_id IS NOT NULL) AND (status <> 'revoked'::text));
CREATE INDEX IF NOT EXISTS protocol_writers_user_idx ON public.protocol_writers USING btree (user_id) WHERE (user_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_public_tenders_deadline ON public.public_tenders USING btree (deadline_at);
CREATE INDEX IF NOT EXISTS idx_public_tenders_published ON public.public_tenders USING btree (published_at DESC);
CREATE INDEX IF NOT EXISTS idx_public_tenders_tender_id ON public.public_tenders USING btree (tender_id);
CREATE INDEX IF NOT EXISTS idx_public_tenders_dedupe ON public.public_tenders USING btree (dedupe_key);
CREATE INDEX IF NOT EXISTS idx_pip_invoice ON public.purchase_invoice_payments USING btree (ksef_invoice_id);
CREATE INDEX IF NOT EXISTS idx_pip_company ON public.purchase_invoice_payments USING btree (company_id, payment_date);
CREATE INDEX IF NOT EXISTS idx_pip_bank_tx ON public.purchase_invoice_payments USING btree (bank_transaction_id) WHERE (bank_transaction_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS push_subscriptions_user ON public.push_subscriptions USING btree (user_id);
CREATE INDEX IF NOT EXISTS record_comments_target_idx ON public.record_comments USING btree (company_id, target_type, target_id) WHERE (deleted_at IS NULL);
CREATE INDEX IF NOT EXISTS idx_recurring_invoices_buyer_company ON public.recurring_invoices USING btree (buyer_company_id);
CREATE INDEX IF NOT EXISTS idx_recurring_invoices_due ON public.recurring_invoices USING btree (active, next_run);
CREATE INDEX IF NOT EXISTS idx_recurring_invoices_company ON public.recurring_invoices USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_sia_invoice ON public.sales_invoice_attachments USING btree (invoice_id) WHERE (invoice_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_sia_ksef ON public.sales_invoice_attachments USING btree (ksef_invoice_id) WHERE (ksef_invoice_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_sales_invoice_items_invoice ON public.sales_invoice_items USING btree (invoice_id, "position");
CREATE INDEX IF NOT EXISTS idx_sip_ksef ON public.sales_invoice_payments USING btree (ksef_invoice_id) WHERE (ksef_invoice_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_sip_bank_tx ON public.sales_invoice_payments USING btree (bank_transaction_id) WHERE (bank_transaction_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_sip_invoice ON public.sales_invoice_payments USING btree (invoice_id) WHERE (invoice_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_sip_company ON public.sales_invoice_payments USING btree (company_id, payment_date);
CREATE INDEX IF NOT EXISTS idx_sip_archived ON public.sales_invoice_payments USING btree (archived_invoice_id) WHERE (archived_invoice_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_sip_import_batch ON public.sales_invoice_payments USING btree (import_batch_id) WHERE (import_batch_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS sales_invoices_oss_idx ON public.sales_invoices USING btree (company_id, issue_date) WHERE (oss_country IS NOT NULL);
CREATE UNIQUE INDEX uq_sales_invoices_number ON public.sales_invoices USING btree (company_id, number) WHERE ((number IS NOT NULL) AND (status <> 'cancelled'::text));
CREATE INDEX IF NOT EXISTS idx_sales_invoices_company_kind ON public.sales_invoices USING btree (company_id, kind);
CREATE UNIQUE INDEX uq_sales_invoices_ksef_number ON public.sales_invoices USING btree (ksef_number) WHERE (ksef_number IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_sales_invoices_ksef_status ON public.sales_invoices USING btree (company_id, ksef_status);
CREATE INDEX IF NOT EXISTS idx_sales_invoices_company_date ON public.sales_invoices USING btree (company_id, issue_date DESC);
CREATE UNIQUE INDEX uq_sales_invoices_share_token ON public.sales_invoices USING btree (share_token) WHERE (share_token IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_sales_invoices_project ON public.sales_invoices USING btree (project_id) WHERE (project_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_sales_offers_company ON public.sales_offers USING btree (company_id, issue_date DESC);
CREATE UNIQUE INDEX uq_sales_offers_number ON public.sales_offers USING btree (company_id, number_year, number_seq);
CREATE INDEX IF NOT EXISTS site_protocols_project_idx ON public.site_protocols USING btree (project_id) WHERE (project_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS site_protocols_invoice_idx ON public.site_protocols USING btree (invoice_id) WHERE (invoice_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS site_protocols_company_idx ON public.site_protocols USING btree (company_id, protocol_date DESC);
CREATE INDEX IF NOT EXISTS site_protocols_writer_idx ON public.site_protocols USING btree (writer_id);
CREATE INDEX IF NOT EXISTS idx_site_entries_company ON public.site_work_entries USING btree (company_id, status);
CREATE INDEX IF NOT EXISTS idx_site_entries_worker ON public.site_work_entries USING btree (worker_id, work_date);
CREATE INDEX IF NOT EXISTS idx_site_entries_project ON public.site_work_entries USING btree (project_id, work_date);
CREATE INDEX IF NOT EXISTS idx_site_assign_project ON public.site_worker_assignments USING btree (project_id);
CREATE INDEX IF NOT EXISTS idx_site_assign_worker ON public.site_worker_assignments USING btree (worker_id, date_to);
CREATE UNIQUE INDEX uq_site_workers_company_phone ON public.site_workers USING btree (company_id, phone) WHERE active;
CREATE INDEX IF NOT EXISTS idx_site_workers_phone ON public.site_workers USING btree (phone) WHERE active;
CREATE INDEX IF NOT EXISTS idx_system_settings_key ON public.system_settings USING btree (key);
CREATE UNIQUE INDEX uq_tax_advisors_email ON public.tax_advisors USING btree (lower(email));
CREATE INDEX IF NOT EXISTS idx_top_company ON public.tax_obligation_payments USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_top_obligation ON public.tax_obligation_payments USING btree (obligation_id);
CREATE INDEX IF NOT EXISTS idx_tax_obligations_type ON public.tax_obligations USING btree (tax_type);
CREATE INDEX IF NOT EXISTS idx_tax_obligations_due_date ON public.tax_obligations USING btree (due_date);
CREATE INDEX IF NOT EXISTS idx_tax_obligations_month ON public.tax_obligations USING btree (month);
CREATE INDEX IF NOT EXISTS idx_tax_obligations_company_month ON public.tax_obligations USING btree (company_id, month);
CREATE INDEX IF NOT EXISTS idx_tax_obligations_status ON public.tax_obligations USING btree (status);
CREATE INDEX IF NOT EXISTS idx_tax_obligations_company ON public.tax_obligations USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_tax_summary_user ON public.tax_obligations_summary USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_tax_summary_month ON public.tax_obligations_summary USING btree (month);
CREATE INDEX IF NOT EXISTS idx_tax_returns_user_year ON public.tax_returns USING btree (user_id, year);
CREATE INDEX IF NOT EXISTS idx_tax_returns_company_year ON public.tax_returns USING btree (company_id, year);
CREATE INDEX IF NOT EXISTS idx_timesheets_company ON public.timesheets USING btree (company_id, work_date DESC);
CREATE INDEX IF NOT EXISTS idx_timesheets_employee ON public.timesheets USING btree (employee_id);
CREATE INDEX IF NOT EXISTS idx_user_accountants_user ON public.user_accountants USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_user_accountants_accountant ON public.user_accountants USING btree (accountant_user_id);
CREATE INDEX IF NOT EXISTS user_action_daily_day ON public.user_action_daily USING btree (day);
CREATE UNIQUE INDEX user_action_daily_key ON public.user_action_daily USING btree (day, user_id, COALESCE(company_id, ''::text), path, action);
CREATE INDEX IF NOT EXISTS user_activity_daily_company ON public.user_activity_daily USING btree (company_id, day);
CREATE UNIQUE INDEX user_activity_daily_key ON public.user_activity_daily USING btree (day, user_id, COALESCE(company_id, ''::text), path, tab);
CREATE INDEX IF NOT EXISTS user_activity_daily_day ON public.user_activity_daily USING btree (day);
CREATE UNIQUE INDEX users_single_super_admin ON public.users USING btree (role) WHERE (role = 'super_admin'::text);
CREATE INDEX IF NOT EXISTS idx_users_phone ON public.users USING btree (phone);
CREATE INDEX IF NOT EXISTS idx_vehicle_events_vehicle ON public.vehicle_events USING btree (vehicle_id, event_date);
CREATE INDEX IF NOT EXISTS idx_vehicle_events_company ON public.vehicle_events USING btree (company_id, created_at);
CREATE INDEX IF NOT EXISTS idx_vehicle_events_draft ON public.vehicle_events USING btree (company_id, whatsapp_phone, created_at) WHERE (status = 'draft'::text);
CREATE INDEX IF NOT EXISTS idx_vehicle_routes_company ON public.vehicle_routes USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_vehicle_trips_company ON public.vehicle_trips USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_vehicle_trips_vehicle ON public.vehicle_trips USING btree (vehicle_id, trip_date, created_at);
CREATE UNIQUE INDEX uq_vehicles_registration ON public.vehicles USING btree (company_id, upper(regexp_replace(registration, '[^A-Za-z0-9]'::text, ''::text, 'g'::text)));
CREATE INDEX IF NOT EXISTS idx_vehicles_company ON public.vehicles USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_visitor_chat_ip_time ON public.visitor_chat_messages USING btree (ip_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_visitor_chat_session ON public.visitor_chat_messages USING btree (session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_visitor_chat_time ON public.visitor_chat_messages USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_visitor_leads_ip_time ON public.visitor_leads USING btree (ip_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_visitor_leads_time ON public.visitor_leads USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS warehouse_item_aliases_item_idx ON public.warehouse_item_aliases USING btree (item_id);
CREATE INDEX IF NOT EXISTS warehouse_moves_company_idx ON public.warehouse_moves USING btree (company_id, move_date);
CREATE INDEX IF NOT EXISTS warehouse_moves_item_idx ON public.warehouse_moves USING btree (item_id);
CREATE UNIQUE INDEX warehouse_moves_invoice_line_kind_key ON public.warehouse_moves USING btree (ksef_invoice_id, line_no, kind, auto);
CREATE INDEX IF NOT EXISTS warehouse_moves_project_idx ON public.warehouse_moves USING btree (project_id);
CREATE INDEX IF NOT EXISTS warehouse_scans_company_idx ON public.warehouse_scans USING btree (company_id);
CREATE INDEX IF NOT EXISTS warehouse_stocktakes_company_idx ON public.warehouse_stocktakes USING btree (company_id, stocktake_date);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_from_number ON public.whatsapp_messages USING btree (from_number);
CREATE INDEX IF NOT EXISTS idx_whatsapp_conversation ON public.whatsapp_messages USING btree (conversation_id);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_company_id ON public.whatsapp_messages USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_created_at ON public.whatsapp_messages USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS whatsapp_messages_no_conv_idx ON public.whatsapp_messages USING btree (created_at) WHERE (conversation_id IS NULL);
CREATE INDEX IF NOT EXISTS whatsapp_messages_company_created_idx ON public.whatsapp_messages USING btree (company_id, created_at);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_direction ON public.whatsapp_messages USING btree (direction);
CREATE INDEX IF NOT EXISTS whatsapp_pending_invoices_open_idx ON public.whatsapp_pending_invoices USING btree (user_id, created_at DESC) WHERE (status = 'pending'::text);
CREATE INDEX IF NOT EXISTS work_protocols_company_idx ON public.work_protocols USING btree (company_id, work_date DESC);
CREATE INDEX IF NOT EXISTS work_protocols_offer_idx ON public.work_protocols USING btree (offer_id);
CREATE INDEX IF NOT EXISTS zus_balances_company_idx ON public.zus_balances USING btree (company_id, as_of DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_zus_declarations_company ON public.zus_declarations USING btree (company_id, period_year, period_month);
CREATE INDEX IF NOT EXISTS idx_zus_declarations_list ON public.zus_declarations USING btree (payroll_list_id);

-- Funkcje
CREATE OR REPLACE FUNCTION public.next_invoice_number(p_company_id text, p_series text, p_period text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE n integer;
BEGIN
  INSERT INTO public.invoice_counters AS c (company_id, series, period, last_number, updated_at)
  VALUES (p_company_id, p_series, p_period, 1, now())
  ON CONFLICT (company_id, series, period)
  DO UPDATE SET last_number = c.last_number + 1, updated_at = now()
  RETURNING last_number INTO n;
  RETURN n;
END
$function$
;

CREATE OR REPLACE FUNCTION public.user_activity_add(p_day date, p_user text, p_company text, p_path text, p_tab text, p_visits integer, p_seconds integer)
 RETURNS void
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$
  INSERT INTO public.user_activity_daily (day, user_id, company_id, path, tab, visits, seconds, last_at)
  VALUES (p_day, p_user, p_company, p_path, coalesce(p_tab, ''), greatest(p_visits, 0), greatest(p_seconds, 0), now())
  ON CONFLICT (day, user_id, (coalesce(company_id, '')), path, tab)
  DO UPDATE SET visits = public.user_activity_daily.visits + excluded.visits,
                seconds = public.user_activity_daily.seconds + excluded.seconds,
                last_at = now();
$function$
;

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.increment_referral_uses(code_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  UPDATE accountant_referral_codes
  SET uses_count = uses_count + 1
  WHERE id = code_id;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.update_system_settings_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  NEW.updated_at = timezone('utc'::text, now());
  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.company_storage_bytes(p_company text, p_until timestamp with time zone)
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'storage'
AS $function$
  select
    coalesce((select sum(octet_length(k.xml_content)) from public.ksef_imported_invoices k
              where k.company_id = p_company and k.xml_content is not null
                and coalesce(k.xml_downloaded_at, k.created_at) < p_until), 0)
  + coalesce((select sum(d.file_size) from public.documents d
              where d.company_id = p_company and d.created_at < p_until), 0)
  + coalesce((select sum((o.metadata->>'size')::bigint) from storage.objects o
              where left(o.name, length(p_company) + 1) = p_company || '/' and o.created_at < p_until), 0)
$function$
;

CREATE OR REPLACE FUNCTION public.ksef_invoice_default_store()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.store_id IS NULL AND NEW.subject_type = 'Subject2' THEN
    IF NEW.seller_nip IS NOT NULL AND btrim(NEW.seller_nip) <> '' THEN
      SELECT k.store_id INTO NEW.store_id
      FROM public.ksef_imported_invoices k
      WHERE k.company_id = NEW.company_id AND k.seller_nip = NEW.seller_nip AND k.store_id IS NOT NULL
      ORDER BY k.created_at DESC
      LIMIT 1;
    END IF;
    IF NEW.store_id IS NULL THEN
      SELECT s.id INTO NEW.store_id
      FROM public.invoice_stores s
      WHERE s.company_id = NEW.company_id AND lower(btrim(s.name)) = 'inny' AND s.archived_at IS NULL
      LIMIT 1;
    END IF;
  END IF;
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.user_action_add(p_day date, p_user text, p_company text, p_path text, p_action text, p_clicks integer)
 RETURNS void
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$
  INSERT INTO public.user_action_daily (day, user_id, company_id, path, action, clicks, last_at)
  VALUES (p_day, p_user, p_company, p_path, p_action, greatest(p_clicks, 0), now())
  ON CONFLICT (day, user_id, (coalesce(company_id, '')), path, action)
  DO UPDATE SET clicks = public.user_action_daily.clicks + excluded.clicks, last_at = now();
$function$
;

CREATE OR REPLACE FUNCTION public.office_time_auto_add(p_user text, p_company text, p_date date, p_seconds integer)
 RETURNS integer
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$
  INSERT INTO public.office_time_auto (user_id, company_id, work_date, seconds, updated_at)
  VALUES (p_user, p_company, p_date, least(greatest(p_seconds, 0), 86400), now())
  ON CONFLICT (user_id, company_id, work_date)
  DO UPDATE SET seconds = least(public.office_time_auto.seconds + greatest(excluded.seconds, 0), 86400), updated_at = now()
  RETURNING seconds;
$function$
;

CREATE OR REPLACE FUNCTION public.office_document_counters(company_ids text[], d_from date, d_to date)
 RETURNS TABLE(company_id text, counter text, n bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  WITH ym AS (
    SELECT to_char(d_from, 'YYYY-MM') AS m, extract(year FROM d_from)::int AS y, extract(month FROM d_from)::int AS mm
  ),
  own_sales AS (
    SELECT s.company_id, s.kind, s.ksef_number
    FROM sales_invoices s
    WHERE s.company_id = ANY(company_ids) AND s.issue_date BETWEEN d_from AND d_to
      AND coalesce(s.status, '') NOT IN ('draft', 'cancelled')
      AND upper(coalesce(s.kind, '')) NOT IN ('PROFORMA', 'PRO')
  ),
  ksef AS (
    SELECT k.company_id, k.subject_type, k.invoice_type, k.ksef_number
    FROM ksef_imported_invoices k
    WHERE k.company_id = ANY(company_ids) AND k.issue_date BETWEEN d_from AND d_to
  ),
  ksef_sales AS (
    SELECT k.* FROM ksef k
    WHERE k.subject_type = 'Subject1'
      AND NOT EXISTS (SELECT 1 FROM own_sales o WHERE o.company_id = k.company_id AND o.ksef_number IS NOT NULL AND o.ksef_number = k.ksef_number)
  ),
  paper_costs AS (
    SELECT d.company_id FROM documents d
    WHERE d.company_id = ANY(company_ids) AND d.document_type = 'cost_invoice' AND d.ksef_invoice_id IS NULL
      AND d.duplicate_of IS NULL AND d.superseded_at IS NULL
      AND coalesce(d.doc_date, d.ai_issue_date, d.created_at::date) BETWEEN d_from AND d_to
  )
  SELECT company_id, 'sales', count(*) FROM (
    SELECT company_id FROM own_sales UNION ALL SELECT company_id FROM ksef_sales
  ) x GROUP BY 1
  UNION ALL
  SELECT company_id, 'purchases', count(*) FROM (
    SELECT company_id FROM ksef WHERE subject_type <> 'Subject1' UNION ALL SELECT company_id FROM paper_costs
  ) x GROUP BY 1
  UNION ALL
  SELECT company_id, 'corrections', count(*) FROM (
    SELECT company_id FROM own_sales WHERE upper(kind) = 'KOR'
    UNION ALL SELECT company_id FROM ksef WHERE upper(coalesce(invoice_type, '')) LIKE 'KOR%'
      AND (subject_type <> 'Subject1' OR NOT EXISTS (SELECT 1 FROM own_sales o WHERE o.company_id = ksef.company_id AND o.ksef_number = ksef.ksef_number))
  ) x GROUP BY 1
  UNION ALL
  SELECT company_id, 'other_docs', count(*) FROM documents d
  WHERE d.company_id = ANY(company_ids) AND d.document_type NOT IN ('cost_invoice', 'sales_invoice')
    AND d.duplicate_of IS NULL AND d.superseded_at IS NULL
    AND coalesce(d.doc_date, d.created_at::date) BETWEEN d_from AND d_to
  GROUP BY 1
  UNION ALL
  SELECT company_id, 'book_entries', count(*) FROM (
    SELECT company_id FROM kpir_entries WHERE company_id = ANY(company_ids) AND entry_date BETWEEN d_from AND d_to
    UNION ALL
    SELECT company_id FROM gl_entries WHERE company_id = ANY(company_ids) AND coalesce(booking_date, doc_date) BETWEEN d_from AND d_to
  ) x GROUP BY 1
  UNION ALL
  SELECT company_id, 'bank', count(*) FROM bank_transactions
  WHERE company_id = ANY(company_ids) AND booking_date BETWEEN d_from AND d_to GROUP BY 1
  UNION ALL
  SELECT company_id, 'cash_reports', count(*) FROM cash_register_reports
  WHERE company_id = ANY(company_ids) AND coalesce(date_from, (period_month || '-01')::date) BETWEEN d_from AND d_to GROUP BY 1
  UNION ALL
  SELECT company_id, 'payroll_lists', count(*) FROM payroll_lists
  WHERE company_id = ANY(company_ids) AND coalesce(pay_period_start, payment_date) BETWEEN d_from AND d_to GROUP BY 1
  UNION ALL
  SELECT company_id, 'employees', count(*) FROM employees
  WHERE company_id = ANY(company_ids) AND coalesce(status, 'active') = 'active' AND (hire_date IS NULL OR hire_date <= d_to) GROUP BY 1
  UNION ALL
  SELECT company_id, 'contractors', count(*) FROM attendance_workers
  WHERE company_id = ANY(company_ids) AND archived_at IS NULL AND coalesce(active, true)
    AND (contract_start IS NULL OR contract_start <= d_to) AND (contract_end IS NULL OR contract_end >= d_from) GROUP BY 1
  UNION ALL
  SELECT company_id, 'zus_declarations', count(*) FROM (
    SELECT z.company_id FROM zus_declarations z, ym WHERE z.company_id = ANY(company_ids) AND z.period_year = ym.y AND z.period_month = ym.mm
    UNION ALL
    SELECT zm.company_id FROM zus_months zm, ym WHERE zm.company_id = ANY(company_ids) AND zm.month = ym.m AND zm.declared_at IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM zus_declarations z WHERE z.company_id = zm.company_id AND z.period_year = ym.y AND z.period_month = ym.mm)
  ) x GROUP BY 1
  UNION ALL
  SELECT company_id, 'zus_registrations', count(*) FROM zus_registrations
  WHERE company_id = ANY(company_ids) AND generated_at::date BETWEEN d_from AND d_to GROUP BY 1
  UNION ALL
  SELECT j.company_id, 'jpk', count(*) FROM jpk_files j, ym
  WHERE j.company_id = ANY(company_ids) AND j.year = ym.y AND j.month = ym.mm GROUP BY 1
  UNION ALL
  SELECT company_id, 'tax_declarations', count(*) FROM (
    SELECT company_id FROM pit_declarations WHERE company_id = ANY(company_ids) AND created_at::date BETWEEN d_from AND d_to
    UNION ALL
    SELECT company_id FROM tax_returns WHERE company_id = ANY(company_ids) AND coalesce(sent_at, created_at)::date BETWEEN d_from AND d_to
  ) x GROUP BY 1
  UNION ALL
  SELECT company_id, 'fixed_assets', count(*) FROM fixed_assets
  WHERE company_id = ANY(company_ids) AND (acquisition_date IS NULL OR acquisition_date <= d_to)
    AND (liquidation_date IS NULL OR liquidation_date >= d_from) GROUP BY 1
$function$
;

-- Triggery
CREATE TRIGGER trigger_system_settings_updated_at BEFORE UPDATE ON public.system_settings FOR EACH ROW EXECUTE FUNCTION update_system_settings_updated_at();
CREATE TRIGGER update_whatsapp_messages_updated_at BEFORE UPDATE ON public.whatsapp_messages FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_ksef_invoice_default_store BEFORE INSERT ON public.ksef_imported_invoices FOR EACH ROW EXECUTE FUNCTION ksef_invoice_default_store();

-- Widoki
create or replace view public.intent_usage_yearly as  SELECT intent_type,
    count(*) AS total_count,
    date_trunc('year'::text, created_at) AS year
   FROM intent_usage_logs
  WHERE (created_at >= date_trunc('year'::text, (CURRENT_DATE)::timestamp with time zone))
  GROUP BY intent_type, (date_trunc('year'::text, created_at));

create or replace view public.intent_usage_monthly as  SELECT intent_type,
    count(*) AS total_count,
    date_trunc('month'::text, created_at) AS month
   FROM intent_usage_logs
  WHERE (created_at >= date_trunc('month'::text, (CURRENT_DATE)::timestamp with time zone))
  GROUP BY intent_type, (date_trunc('month'::text, created_at));;

-- Row Level Security
alter table public.absences enable row level security;
alter table public.accountant_referral_codes enable row level security;
alter table public.accounting_profiles enable row level security;
alter table public.activity_tab_catalog enable row level security;
alter table public.ai_assistant_answers enable row level security;
alter table public.ai_assistant_usage enable row level security;
alter table public.ai_document_analysis enable row level security;
alter table public.ai_intent_patterns enable row level security;
alter table public.ai_interactions enable row level security;
alter table public.ai_phrase_stats enable row level security;
alter table public.ai_settings enable row level security;
alter table public.ai_suggestions enable row level security;
alter table public.ai_token_usage enable row level security;
alter table public.approval_events enable row level security;
alter table public.approval_paths enable row level security;
alter table public.archived_invoices enable row level security;
alter table public.attendance_months enable row level security;
alter table public.attendance_worker_documents enable row level security;
alter table public.attendance_workers enable row level security;
alter table public.bank_imports enable row level security;
alter table public.bank_transactions enable row level security;
alter table public.cash_register_reports enable row level security;
alter table public.checklist_items enable row level security;
alter table public.cit_adjustments enable row level security;
alter table public.cit_settings enable row level security;
alter table public.client_notifications enable row level security;
alter table public.companies enable row level security;
alter table public.company_admin_events enable row level security;
alter table public.company_bank_accounts enable row level security;
alter table public.company_contracts enable row level security;
alter table public.company_invitations enable row level security;
alter table public.company_phones enable row level security;
alter table public.company_users enable row level security;
alter table public.conversations enable row level security;
alter table public.costing_kit_items enable row level security;
alter table public.costing_kits enable row level security;
alter table public.costing_material_purchases enable row level security;
alter table public.costing_materials enable row level security;
alter table public.costing_purchase_links enable row level security;
alter table public.costing_purchase_scans enable row level security;
alter table public.demo_leads enable row level security;
alter table public.documents enable row level security;
alter table public.email_inbound_blocked enable row level security;
alter table public.email_inbound_log enable row level security;
alter table public.email_signatures enable row level security;
alter table public.employees enable row level security;
alter table public.employment_contracts enable row level security;
alter table public.expense_refund_payees enable row level security;
alter table public.faq_patterns enable row level security;
alter table public.fixed_asset_changes enable row level security;
alter table public.fixed_asset_skips enable row level security;
alter table public.fixed_assets enable row level security;
alter table public.gl_accounts enable row level security;
alter table public.gl_entries enable row level security;
alter table public.gl_fiscal_years enable row level security;
alter table public.gl_jpk_settings enable row level security;
alter table public.gl_lines enable row level security;
alter table public.hr_alerts enable row level security;
alter table public.hr_contract_templates enable row level security;
alter table public.hr_documents enable row level security;
alter table public.insurance_history_requests enable row level security;
alter table public.insurance_periods enable row level security;
alter table public.insurance_policies enable row level security;
alter table public.integration_requests enable row level security;
alter table public.intent_patterns enable row level security;
alter table public.intent_responses enable row level security;
alter table public.intent_usage_logs enable row level security;
alter table public.invoice_categories enable row level security;
alter table public.invoice_contractors enable row level security;
alter table public.invoice_counters enable row level security;
alter table public.invoice_deductions enable row level security;
alter table public.invoice_emails enable row level security;
alter table public.invoice_line_allocations enable row level security;
alter table public.invoice_products enable row level security;
alter table public.invoice_scopes enable row level security;
alter table public.invoice_settings enable row level security;
alter table public.invoice_stores enable row level security;
alter table public.jpk_files enable row level security;
alter table public.kpir_entries enable row level security;
alter table public.kpir_inventories enable row level security;
alter table public.kpir_overrides enable row level security;
alter table public.ksef_auth_sessions enable row level security;
alter table public.ksef_credentials enable row level security;
alter table public.ksef_error_logs enable row level security;
alter table public.ksef_imported_invoices enable row level security;
alter table public.ksef_integrations enable row level security;
alter table public.ksef_send_passes enable row level security;
alter table public.ksef_sync_runs enable row level security;
alter table public.ksef_xml_runs enable row level security;
alter table public.late_document_alerts enable row level security;
alter table public.leases enable row level security;
alter table public.legal_params enable row level security;
alter table public.message_attachments enable row level security;
alter table public.message_signatures enable row level security;
alter table public.message_templates enable row level security;
alter table public.message_thread_members enable row level security;
alter table public.message_threads enable row level security;
alter table public.messages enable row level security;
alter table public.mf_submissions enable row level security;
alter table public.miska_chat_history enable row level security;
alter table public.miska_conversations enable row level security;
alter table public.miska_knowledge enable row level security;
alter table public.month_closing_changes enable row level security;
alter table public.month_closings enable row level security;
alter table public.monthly_checklists enable row level security;
alter table public.notification_history enable row level security;
alter table public.offer_costing_settings enable row level security;
alter table public.offer_item_synonyms enable row level security;
alter table public.office_client_settings enable row level security;
alter table public.office_saved_views enable row level security;
alter table public.office_staff_rates enable row level security;
alter table public.office_status_marks enable row level security;
alter table public.office_time_auto enable row level security;
alter table public.office_time_entries enable row level security;
alter table public.office_time_settings enable row level security;
alter table public.payroll_ai_validations enable row level security;
alter table public.payroll_audit_log enable row level security;
alter table public.payroll_entries enable row level security;
alter table public.payroll_lists enable row level security;
alter table public.personal_access_grants enable row level security;
alter table public.personal_accounts enable row level security;
alter table public.personal_ai_usage enable row level security;
alter table public.personal_plans enable row level security;
alter table public.personal_tax_documents enable row level security;
alter table public.pit_declarations enable row level security;
alter table public.pit_settings enable row level security;
alter table public.pkd_checks enable row level security;
alter table public.privacy_consents enable row level security;
alter table public.product_departments enable row level security;
alter table public.project_contracts enable row level security;
alter table public.project_expenses enable row level security;
alter table public.projects enable row level security;
alter table public.protocol_project_requests enable row level security;
alter table public.protocol_writer_projects enable row level security;
alter table public.protocol_writers enable row level security;
alter table public.public_tender_marks enable row level security;
alter table public.public_tender_sync enable row level security;
alter table public.public_tenders enable row level security;
alter table public.purchase_invoice_payments enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.record_comments enable row level security;
alter table public.recurring_invoices enable row level security;
alter table public.sales_invoice_attachments enable row level security;
alter table public.sales_invoice_items enable row level security;
alter table public.sales_invoice_payments enable row level security;
alter table public.sales_invoices enable row level security;
alter table public.sales_offers enable row level security;
alter table public.site_protocols enable row level security;
alter table public.site_work_entries enable row level security;
alter table public.site_worker_assignments enable row level security;
alter table public.site_workers enable row level security;
alter table public.system_settings enable row level security;
alter table public.tax_advisors enable row level security;
alter table public.tax_obligation_payments enable row level security;
alter table public.tax_obligation_templates enable row level security;
alter table public.tax_obligations enable row level security;
alter table public.tax_obligations_summary enable row level security;
alter table public.tax_returns enable row level security;
alter table public.timesheets enable row level security;
alter table public.ui_translations enable row level security;
alter table public.usage_pricing enable row level security;
alter table public.user_accountants enable row level security;
alter table public.user_action_daily enable row level security;
alter table public.user_activity_daily enable row level security;
alter table public.user_notices enable row level security;
alter table public.users enable row level security;
alter table public.vehicle_events enable row level security;
alter table public.vehicle_mileage_months enable row level security;
alter table public.vehicle_routes enable row level security;
alter table public.vehicle_trips enable row level security;
alter table public.vehicles enable row level security;
alter table public.visitor_chat_messages enable row level security;
alter table public.visitor_leads enable row level security;
alter table public.warehouse_categories enable row level security;
alter table public.warehouse_item_aliases enable row level security;
alter table public.warehouse_items enable row level security;
alter table public.warehouse_moves enable row level security;
alter table public.warehouse_scans enable row level security;
alter table public.warehouse_stocktake_lines enable row level security;
alter table public.warehouse_stocktakes enable row level security;
alter table public.whatsapp_messages enable row level security;
alter table public.whatsapp_pending_invoices enable row level security;
alter table public.work_protocols enable row level security;
alter table public.zus_balances enable row level security;
alter table public.zus_client_settings enable row level security;
alter table public.zus_declarations enable row level security;
alter table public.zus_months enable row level security;
alter table public.zus_registrations enable row level security;

-- Polityki
create policy "Service role full access on accounting_profiles" on public.accounting_profiles as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on ai_document_analysis" on public.ai_document_analysis as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy ai_intent_patterns_all on public.ai_intent_patterns as PERMISSIVE for ALL to service_role using (true);
create policy "Service role full access on ai_interactions" on public.ai_interactions as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy ai_interactions_all on public.ai_interactions as PERMISSIVE for ALL to service_role using (true);
create policy "Service role full access on ai_phrase_stats" on public.ai_phrase_stats as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy ai_phrase_stats_all on public.ai_phrase_stats as PERMISSIVE for ALL to service_role using (true);
create policy "Service role full access on ai_settings" on public.ai_settings as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy ai_settings_all on public.ai_settings as PERMISSIVE for ALL to service_role using (true);
create policy "Service role full access on ai_suggestions" on public.ai_suggestions as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Users can create ai_suggestions for their company" on public.ai_suggestions as PERMISSIVE for INSERT to authenticated with check ((((user_id)::text = (auth.uid())::text) AND (company_id IN ( SELECT company_users.company_id
   FROM company_users
  WHERE (company_users.user_id = (auth.uid())::text)))));
create policy "Users can view ai_suggestions from their company" on public.ai_suggestions as PERMISSIVE for SELECT to authenticated using ((company_id IN ( SELECT company_users.company_id
   FROM company_users
  WHERE (company_users.user_id = (auth.uid())::text))));
create policy "Service role full access on bank_imports" on public.bank_imports as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on bank_transactions" on public.bank_transactions as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on cash_register_reports" on public.cash_register_reports as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on checklist_items" on public.checklist_items as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on cit_adjustments" on public.cit_adjustments as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on cit_settings" on public.cit_settings as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on client_notifications" on public.client_notifications as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on companies" on public.companies as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on company_bank_accounts" on public.company_bank_accounts as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on company_contracts" on public.company_contracts as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on company_phones" on public.company_phones as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on company_users" on public.company_users as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on conversations" on public.conversations as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on costing_kit_items" on public.costing_kit_items as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on costing_kits" on public.costing_kits as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on costing_material_purchases" on public.costing_material_purchases as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on costing_materials" on public.costing_materials as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on costing_purchase_links" on public.costing_purchase_links as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on costing_purchase_scans" on public.costing_purchase_scans as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on expense_refund_payees" on public.expense_refund_payees as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on faq_patterns" on public.faq_patterns as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on fixed_asset_changes" on public.fixed_asset_changes as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on fixed_asset_skips" on public.fixed_asset_skips as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on fixed_assets" on public.fixed_assets as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on gl_accounts" on public.gl_accounts as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on gl_entries" on public.gl_entries as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on gl_fiscal_years" on public.gl_fiscal_years as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on gl_jpk_settings" on public.gl_jpk_settings as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on gl_lines" on public.gl_lines as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on hr_contract_templates" on public.hr_contract_templates as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on integration_requests" on public.integration_requests as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Users can create integration requests for their company" on public.integration_requests as PERMISSIVE for INSERT to authenticated with check ((((user_id)::text = (auth.uid())::text) AND (company_id IN ( SELECT company_users.company_id
   FROM company_users
  WHERE (company_users.user_id = (auth.uid())::text)))));
create policy "Users can view integration requests from their company" on public.integration_requests as PERMISSIVE for SELECT to authenticated using ((company_id IN ( SELECT company_users.company_id
   FROM company_users
  WHERE (company_users.user_id = (auth.uid())::text))));
create policy "Service role full access on intent_patterns" on public.intent_patterns as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on intent_responses" on public.intent_responses as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on intent_usage_logs" on public.intent_usage_logs as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on invoice_counters" on public.invoice_counters as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on invoice_emails" on public.invoice_emails as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on invoice_line_allocations" on public.invoice_line_allocations as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on invoice_products" on public.invoice_products as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on invoice_scopes" on public.invoice_scopes as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on invoice_settings" on public.invoice_settings as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on invoice_stores" on public.invoice_stores as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on jpk_files" on public.jpk_files as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on kpir_entries" on public.kpir_entries as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on kpir_inventories" on public.kpir_inventories as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on kpir_overrides" on public.kpir_overrides as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy users_can_insert_own_ksef_errors on public.ksef_error_logs as PERMISSIVE for INSERT to public with check ((auth.uid() = user_id));
create policy users_can_update_own_ksef_errors on public.ksef_error_logs as PERMISSIVE for UPDATE to public using ((auth.uid() = user_id));
create policy users_can_view_own_ksef_errors on public.ksef_error_logs as PERMISSIVE for SELECT to public using ((auth.uid() = user_id));
create policy "Service role full access on ksef_imported_invoices" on public.ksef_imported_invoices as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on ksef_sync_runs" on public.ksef_sync_runs as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on leases" on public.leases as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on message_templates" on public.message_templates as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on mf_submissions" on public.mf_submissions as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on monthly_checklists" on public.monthly_checklists as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on notification_history" on public.notification_history as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on offer_costing_settings" on public.offer_costing_settings as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on offer_item_synonyms" on public.offer_item_synonyms as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on personal_access_grants" on public.personal_access_grants as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on personal_accounts" on public.personal_accounts as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on personal_ai_usage" on public.personal_ai_usage as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on personal_plans" on public.personal_plans as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on personal_tax_documents" on public.personal_tax_documents as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on pit_settings" on public.pit_settings as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on pkd_checks" on public.pkd_checks as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on product_departments" on public.product_departments as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on public_tender_marks" on public.public_tender_marks as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on public_tender_sync" on public.public_tender_sync as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on public_tenders" on public.public_tenders as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on purchase_invoice_payments" on public.purchase_invoice_payments as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on recurring_invoices" on public.recurring_invoices as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on sales_invoice_items" on public.sales_invoice_items as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on sales_invoices" on public.sales_invoices as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on sales_offers" on public.sales_offers as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on site_work_entries" on public.site_work_entries as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on site_worker_assignments" on public.site_worker_assignments as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on site_workers" on public.site_workers as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Allow full access for service role" on public.system_settings as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on tax_advisors" on public.tax_advisors as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on tax_obligation_payments" on public.tax_obligation_payments as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on tax_obligations" on public.tax_obligations as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on tax_obligations_summary" on public.tax_obligations_summary as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on tax_returns" on public.tax_returns as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on user_notices" on public.user_notices as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on users" on public.users as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on vehicle_events" on public.vehicle_events as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on vehicle_mileage_months" on public.vehicle_mileage_months as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on vehicle_routes" on public.vehicle_routes as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on vehicle_trips" on public.vehicle_trips as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on vehicles" on public.vehicles as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on visitor_chat_messages" on public.visitor_chat_messages as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on visitor_leads" on public.visitor_leads as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on warehouse_categories" on public.warehouse_categories as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on warehouse_item_aliases" on public.warehouse_item_aliases as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on warehouse_items" on public.warehouse_items as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on warehouse_moves" on public.warehouse_moves as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on warehouse_scans" on public.warehouse_scans as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on warehouse_stocktake_lines" on public.warehouse_stocktake_lines as PERMISSIVE for ALL to service_role using (true) with check (true);
create policy "Service role full access on warehouse_stocktakes" on public.warehouse_stocktakes as PERMISSIVE for ALL to service_role using (true) with check (true);

-- Uprawnienia: aplikacja łączy się kluczem service_role; anon i authenticated nie mają dostępu do tabel
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from anon, authenticated, public;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated, public;

-- Magazyn plików (prywatny)
insert into storage.buckets (id, name, public) values ('invoice-attachments', 'invoice-attachments', false)
on conflict (id) do nothing;


-- ===== 2. Dostęp przez Data API =====
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
grant execute on all functions in schema public to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant execute on functions to anon, authenticated, service_role;

-- ===== 3. Waluta UAH i kraj UA =====
alter table public.archived_invoices alter column currency set default 'UAH';
alter table public.bank_transactions alter column currency set default 'UAH';
alter table public.company_bank_accounts alter column currency set default 'UAH';
alter table public.employment_contracts alter column salary_currency set default 'UAH';
alter table public.invoice_contractors alter column country set default 'UA';
alter table public.invoice_products alter column currency set default 'UAH';
alter table public.invoice_settings alter column seller_country set default 'UA';
alter table public.ksef_imported_invoices alter column currency set default 'UAH';
alter table public.leases alter column currency set default 'UAH';
alter table public.sales_invoices alter column currency set default 'UAH';
alter table public.sales_invoices alter column buyer_country set default 'UA';
alter table public.sales_offers alter column currency set default 'UAH';
alter table public.vehicle_events alter column currency set default 'UAH';

-- ===== 4. Plik zbiorczy dokumentów =====
alter table public.documents add column if not exists bundle_id uuid;
alter table public.documents add column if not exists bundle_status text;
alter table public.documents add column if not exists bundle_pages text;
alter table public.documents add column if not exists bundle_error text;
alter table public.documents add column if not exists bundle_claimed_at timestamptz;

-- ===== 5. scripts/150-listy-plac-naliczanie.sql =====
-- 150: automatyczne listy płac i edytowalne parametry płacowe
--  * employees: pit2 (PIT-2 złożony), ppk, elevated_costs (koszty 300 zł), youth_relief (ulga dla młodych), student (zleceniobiorca do 26 lat)
--  * payroll_entries.details: rozpisanie naliczenia (linie, ostrzeżenia, podstawy narastające)
--  * legal_params: stawki i limity na rok (kind 'payroll'), zmiany względem przepisów zapisuje superadmin
-- Nie zmienia istniejących danych. Wycofanie: scripts/150-listy-plac-naliczanie-ROLLBACK.sql
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS pit2 boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS ppk boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS elevated_costs boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS youth_relief boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS student boolean NOT NULL DEFAULT false;
ALTER TABLE public.payroll_entries ADD COLUMN IF NOT EXISTS details jsonb;
CREATE TABLE IF NOT EXISTS public.legal_params (
  kind text NOT NULL,
  year int NOT NULL,
  values jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, year)
);
ALTER TABLE public.legal_params ENABLE ROW LEVEL SECURITY;

-- ===== 5. scripts/151-wyksztalcenie-urlopy.sql =====
-- 151: wykształcenie pracownika (staż do wymiaru urlopu: szkoła 3–8 lat)
-- Nie zmienia istniejących danych. Wycofanie: scripts/151-wyksztalcenie-urlopy-ROLLBACK.sql
ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS education text;

-- ===== 5. scripts/152-jpk-kr-pd.sql =====
-- 152: JPK_KR_PD (księgi rachunkowe do CIT-8)
--   gl_accounts.jpk_marker / jpk_marker2 / jpk_pd: znaczniki kont ustawione ręcznie (puste = domyślne z planu kont)
--   gl_jpk_settings: kod urzędu skarbowego i adres siedziby w układzie JPK (województwo, powiat, gmina)
-- Wymaga 044. Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 152-jpk-kr-pd-ROLLBACK.sql

ALTER TABLE public.gl_accounts ADD COLUMN IF NOT EXISTS jpk_marker text;
ALTER TABLE public.gl_accounts ADD COLUMN IF NOT EXISTS jpk_marker2 text;
ALTER TABLE public.gl_accounts ADD COLUMN IF NOT EXISTS jpk_pd text;

CREATE TABLE IF NOT EXISTS public.gl_jpk_settings (
  company_id text PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  tax_office_code text CHECK (tax_office_code IS NULL OR tax_office_code ~ '^\d{4}$'),
  voivodeship text,
  county text,
  commune text,
  street text,
  house_no text,
  flat_no text,
  city text,
  postal_code text,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.gl_jpk_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gl_jpk_settings FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on gl_jpk_settings" ON public.gl_jpk_settings;
CREATE POLICY "Service role full access on gl_jpk_settings" ON public.gl_jpk_settings FOR ALL TO service_role USING (true) WITH CHECK (true);


-- ===== 5. scripts/153-projekty-poza-ksiegami.sql =====
-- 153: projekty poza księgami (prywatne, np. remont własnego domu) i ich wydatki bez faktur
-- Nie zmienia istniejących danych. Wycofanie: scripts/153-projekty-poza-ksiegami-ROLLBACK.sql
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS off_books boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.project_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  company_id text NOT NULL,
  expense_date date NOT NULL DEFAULT CURRENT_DATE,
  title text NOT NULL,
  contractor text,
  payment_method text CHECK (payment_method IN ('cash', 'transfer', 'card', 'other')),
  amount numeric(14,2) NOT NULL CHECK (amount >= 0),
  notes text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_expenses_project_idx ON public.project_expenses (project_id, expense_date);
-- Dostęp tylko przez API (service role), jak w tabeli projects
ALTER TABLE public.project_expenses ENABLE ROW LEVEL SECURITY;

-- ===== 5. scripts/154-wysylka-mf.sql =====
-- 154: Wysyłka JPK do MF z programu (bramka e-dokumenty.mf.gov.pl) i odbiór UPO
--   mf_submissions: jedna wysyłka pliku (JPK_V7, JPK_KR_PD…), numer referencyjny, status i UPO.
--   Zaszyfrowane części pliku trzymamy tylko do wysłania (potem kasowane). Danych autoryzujących nie zapisujemy.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 154-wysylka-mf-ROLLBACK.sql

CREATE TABLE IF NOT EXISTS public.mf_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  source text NOT NULL,
  source_id text NOT NULL,
  label text,
  env text NOT NULL DEFAULT 'prod' CHECK (env IN ('prod', 'test')),
  method text NOT NULL CHECK (method IN ('auth', 'signature')),
  status text NOT NULL DEFAULT 'prepared' CHECK (status IN ('prepared', 'sent', 'done', 'rejected', 'error')),
  file_name text NOT NULL,
  init_upload text NOT NULL,
  parts jsonb,
  reference_number text,
  status_code int,
  status_text text,
  upo text,
  error text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_mf_submissions_source ON public.mf_submissions(company_id, source, source_id);

ALTER TABLE public.mf_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mf_submissions FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on mf_submissions" ON public.mf_submissions;
CREATE POLICY "Service role full access on mf_submissions" ON public.mf_submissions FOR ALL TO service_role USING (true) WITH CHECK (true);


-- ===== 5. scripts/158-limity-roczne.sql =====
-- 158: limity roczne klientów (zwolnienie z VAT 240 tys. zł, ryczałt 2 mln euro, pełne księgi 2,5 mln euro)
--  * office_year_revenue(company_ids, d_from, d_to): sprzedaż netto w PLN narastająco w okresie
--    (faktury wystawione w programie + sprzedaż pobrana z KSeF, której nie ma w programie + raporty kasy fiskalnej)
-- Funkcję woła tylko serwer (service role). Wycofanie: scripts/158-limity-roczne-ROLLBACK.sql
CREATE OR REPLACE FUNCTION public.office_year_revenue(company_ids text[], d_from date, d_to date)
RETURNS TABLE (company_id text, sales_net numeric, cash_net numeric)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  WITH own_sales AS (
    SELECT s.company_id, s.ksef_number, coalesce(s.net_pln, s.net_total, 0) AS net
    FROM sales_invoices s
    WHERE s.company_id = ANY(company_ids) AND s.issue_date BETWEEN d_from AND d_to
      AND coalesce(s.status, '') NOT IN ('draft', 'cancelled')
      AND upper(coalesce(s.kind, '')) NOT IN ('PROFORMA', 'PRO')
  ),
  ksef_sales AS (
    SELECT k.company_id, coalesce(k.net_pln, k.net_amount, 0) AS net
    FROM ksef_imported_invoices k
    WHERE k.company_id = ANY(company_ids) AND k.issue_date BETWEEN d_from AND d_to
      AND k.subject_type = 'Subject1'
      AND coalesce(k.review_status, '') <> 'hidden'
      AND NOT EXISTS (SELECT 1 FROM own_sales o WHERE o.company_id = k.company_id AND o.ksef_number IS NOT NULL AND o.ksef_number = k.ksef_number)
  ),
  sales AS (
    SELECT company_id, sum(net) AS net FROM (
      SELECT company_id, net FROM own_sales UNION ALL SELECT company_id, net FROM ksef_sales
    ) x GROUP BY 1
  ),
  cash AS (
    SELECT c.company_id, sum(coalesce(c.net_total, 0)) AS net
    FROM cash_register_reports c
    WHERE c.company_id = ANY(company_ids)
      AND c.period_month BETWEEN to_char(d_from, 'YYYY-MM') AND to_char(d_to, 'YYYY-MM')
    GROUP BY 1
  )
  SELECT id, coalesce(s.net, 0), coalesce(c.net, 0)
  FROM unnest(company_ids) AS id
  LEFT JOIN sales s ON s.company_id = id
  LEFT JOIN cash c ON c.company_id = id
$$;

REVOKE ALL ON FUNCTION public.office_year_revenue(text[], date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.office_year_revenue(text[], date, date) TO service_role;

-- ===== 5. scripts/160-noty-delegacje-protokoly-staz.sql =====
-- 160: Noty obciążeniowe/uznaniowe, delegacje, protokoły przekazania dokumentów, rodzaj okresu stażu, wartościowanie stanowisk
--   accounting_notes      – noty księgowe (poza KSeF i VAT): kary umowne, odszkodowania, refaktury bez VAT, uznania
--   business_trips        – delegacje (podróże służbowe) z rozliczeniem diet, noclegów, przejazdów
--   document_handovers    – protokoły przekazania dokumentów między klientem a biurem (początek/koniec współpracy)
--   insurance_periods.kind / document – rodzaj okresu do stażu pracy (od 2026 r. także zlecenia i JDG)
--   job_valuations        – wartościowanie stanowisk (jawność wynagrodzeń, dyrektywa 2023/970)
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 160-noty-delegacje-protokoly-staz-ROLLBACK.sql

CREATE TABLE IF NOT EXISTS public.accounting_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('debit', 'credit')),
  number text NOT NULL,
  issue_date date NOT NULL,
  due_date date,
  place text,
  counterparty_name text NOT NULL,
  counterparty_nip text,
  counterparty_address text,
  counterparty_email text,
  reason text NOT NULL DEFAULT 'other',
  title text NOT NULL,
  items jsonb NOT NULL DEFAULT '[]',
  total numeric(14,2) NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'PLN',
  related_document text,
  bank_account text,
  notes text,
  status text NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'paid', 'cancelled')),
  paid_at date,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, number)
);
CREATE INDEX IF NOT EXISTS idx_accounting_notes_company ON public.accounting_notes(company_id, issue_date DESC);

CREATE TABLE IF NOT EXISTS public.business_trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  person_name text NOT NULL,
  purpose text NOT NULL,
  destination text NOT NULL,
  country text NOT NULL DEFAULT 'PL',
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  transport text,
  meals jsonb NOT NULL DEFAULT '{}',
  costs jsonb NOT NULL DEFAULT '[]',
  advance numeric(14,2) NOT NULL DEFAULT 0,
  result jsonb NOT NULL DEFAULT '{}',
  total numeric(14,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'settled', 'paid')),
  paid_at date,
  notes text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_business_trips_company ON public.business_trips(company_id, start_at DESC);

CREATE TABLE IF NOT EXISTS public.document_handovers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('to_office', 'to_client')),
  number text NOT NULL,
  handover_date date NOT NULL,
  period_from text,
  period_to text,
  office_name text,
  office_person text,
  client_person text,
  items jsonb NOT NULL DEFAULT '[]',
  notes text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed')),
  confirmed_at timestamptz,
  confirmed_by text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_document_handovers_company ON public.document_handovers(company_id, handover_date DESC);

ALTER TABLE public.insurance_periods ADD COLUMN IF NOT EXISTS kind text;
ALTER TABLE public.insurance_periods ADD COLUMN IF NOT EXISTS document text;

CREATE TABLE IF NOT EXISTS public.job_valuations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  position text NOT NULL,
  skills smallint NOT NULL DEFAULT 1 CHECK (skills BETWEEN 1 AND 5),
  effort smallint NOT NULL DEFAULT 1 CHECK (effort BETWEEN 1 AND 5),
  responsibility smallint NOT NULL DEFAULT 1 CHECK (responsibility BETWEEN 1 AND 5),
  conditions smallint NOT NULL DEFAULT 1 CHECK (conditions BETWEEN 1 AND 5),
  pay_from numeric(14,2),
  pay_to numeric(14,2),
  notes text,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, position)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['accounting_notes', 'business_trips', 'document_handovers', 'job_valuations'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS "Service role full access on %s" ON public.%I', t, t);
    EXECUTE format('CREATE POLICY "Service role full access on %s" ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t, t);
  END LOOP;
END $$;


-- ===== 5. scripts/161-konta-przedplatowe.sql =====
-- 161 (MiSK Україна): передоплати постачальникам – konta przedpłatowe u dostawców (ОККО, WOG, karty paliwowe, operatorzy, reklamy)
--   supplier_prepaid_accounts           – dostawca, u którego firma trzyma przedpłatę (ЄДРПОУ / РНОКПП / ІПН w kolumnie seller_nip, nazwa, IBAN, słowa z tytułu)
--   bank_transactions.prepaid_account_id – wydatek z wyciągu to zasilenie tego konta przedpłatowego
--   purchase_invoice_payments.source     – dopuszcza 'prepaid' (faktura rozliczona z salda przedpłaty)
-- Rozliczenie faktury z przedpłaty to zwykłe powiązanie w purchase_invoice_payments z operacją zasilenia
-- (bank_transaction_id), więc saldo = suma zasileń − suma rozliczonych faktur.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 161-konta-przedplatowe-ROLLBACK.sql

CREATE TABLE IF NOT EXISTS public.supplier_prepaid_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  seller_nip text,
  seller_name text NOT NULL,
  counterparty_account text,
  title_hint text,
  auto_settle boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  note text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_supplier_prepaid_nip ON public.supplier_prepaid_accounts(company_id, seller_nip) WHERE seller_nip IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_supplier_prepaid_company ON public.supplier_prepaid_accounts(company_id);

ALTER TABLE public.bank_transactions ADD COLUMN IF NOT EXISTS prepaid_account_id uuid REFERENCES public.supplier_prepaid_accounts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_bank_transactions_prepaid ON public.bank_transactions(prepaid_account_id) WHERE prepaid_account_id IS NOT NULL;

ALTER TABLE public.purchase_invoice_payments DROP CONSTRAINT IF EXISTS purchase_invoice_payments_source_check;
ALTER TABLE public.purchase_invoice_payments ADD CONSTRAINT purchase_invoice_payments_source_check
  CHECK (source IN ('bank_file', 'bank_api', 'manual', 'prepaid'));

-- Dostęp tylko przez API aplikacji (service role); API sprawdza firmę i uprawnienie „bank”.
ALTER TABLE public.supplier_prepaid_accounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Service role full access on supplier_prepaid_accounts" ON public.supplier_prepaid_accounts;
CREATE POLICY "Service role full access on supplier_prepaid_accounts" ON public.supplier_prepaid_accounts
  FOR ALL TO service_role USING (true) WITH CHECK (true);


-- ===== 5. scripts/162-wz-od-dostawcow.sql =====
-- 162 (UA): Накладні від постачальників (WZ otrzymane od dostawców) z projektami na pozycjach → projekty na rachunku zakupowym
--   received_delivery_notes        – WZ od dostawcy (numer, data, dostawca, plik, powiązana faktura zakupowa)
--   received_delivery_note_lines   – pozycje WZ z projektem (pusto = nieopisana)
--   ksef_imported_invoices.wz_numbers   – klucze numerów WZ odczytane z faktury (KSeF Fa/WZ, uwagi, pozycje)
--   ksef_imported_invoices.wz_scanned_at – kiedy faktura była sprawdzona pod kątem numerów WZ
--   ksef_imported_invoices.wz_applied_at – kiedy projekty z WZ zostały przeniesione na fakturę
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 162-wz-od-dostawcow-ROLLBACK.sql

CREATE TABLE IF NOT EXISTS public.received_delivery_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  number text NOT NULL,
  number_key text NOT NULL,
  issue_date date,
  supplier_name text,
  supplier_nip text,
  notes text,
  file_path text,
  file_name text,
  mime_type text,
  invoice_id uuid REFERENCES public.ksef_imported_invoices(id) ON DELETE SET NULL,
  matched_at timestamptz,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_rdn_company_key ON public.received_delivery_notes(company_id, number_key);
CREATE INDEX IF NOT EXISTS idx_rdn_company_date ON public.received_delivery_notes(company_id, issue_date);
CREATE INDEX IF NOT EXISTS idx_rdn_invoice ON public.received_delivery_notes(invoice_id) WHERE invoice_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.received_delivery_note_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  note_id uuid NOT NULL REFERENCES public.received_delivery_notes(id) ON DELETE CASCADE,
  company_id text NOT NULL,
  line_no integer NOT NULL,
  name text NOT NULL DEFAULT '',
  quantity numeric(15,4),
  unit text,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (note_id, line_no)
);
CREATE INDEX IF NOT EXISTS idx_rdnl_company_project ON public.received_delivery_note_lines(company_id, project_id);

ALTER TABLE public.ksef_imported_invoices ADD COLUMN IF NOT EXISTS wz_numbers text[];
ALTER TABLE public.ksef_imported_invoices ADD COLUMN IF NOT EXISTS wz_scanned_at timestamptz;
ALTER TABLE public.ksef_imported_invoices ADD COLUMN IF NOT EXISTS wz_applied_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_kii_wz_numbers ON public.ksef_imported_invoices USING gin (wz_numbers) WHERE wz_numbers IS NOT NULL;

-- Dostęp tylko przez API aplikacji (service role); API sprawdza firmę, rolę i moduł Projekty.
ALTER TABLE public.received_delivery_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.received_delivery_note_lines ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.received_delivery_notes FROM anon, authenticated;
REVOKE ALL ON public.received_delivery_note_lines FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on received_delivery_notes" ON public.received_delivery_notes;
CREATE POLICY "Service role full access on received_delivery_notes" ON public.received_delivery_notes
  FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on received_delivery_note_lines" ON public.received_delivery_note_lines;
CREATE POLICY "Service role full access on received_delivery_note_lines" ON public.received_delivery_note_lines
  FOR ALL TO service_role USING (true) WITH CHECK (true);


-- ===== 5. scripts/163-wz-dokumenty-wydania.sql =====
-- 163 (MiSK Україна): видаткові накладні (doc_kind = delivery, numeracja ВН/n/rok) w tabeli ofert (sales_offers) – te same pozycje, odbiorca i wydruk co oferta.
--   doc_kind  – offer (oferta, OF/n/rok) | delivery (видаткова накладна, ВН/n/rok) | order (zamówienie; używa tylko wersja SK)
--   source_id – dokument, z którego powstała накладна (np. oferta)
--   invoice_id (już jest) – rachunek wystawiony z накладної; jeden rachunek może mieć wiele накладних
-- Numeracja osobno dla każdego rodzaju. Nic nie jest kasowane. Można uruchomić wielokrotnie.
-- Wycofanie: 163-wz-dokumenty-wydania-ROLLBACK.sql (kasuje видаткові накладні).
ALTER TABLE public.sales_offers ADD COLUMN IF NOT EXISTS doc_kind text NOT NULL DEFAULT 'offer';
ALTER TABLE public.sales_offers DROP CONSTRAINT IF EXISTS sales_offers_doc_kind_check;
ALTER TABLE public.sales_offers ADD CONSTRAINT sales_offers_doc_kind_check CHECK (doc_kind IN ('offer', 'order', 'delivery'));
ALTER TABLE public.sales_offers ADD COLUMN IF NOT EXISTS source_id uuid REFERENCES public.sales_offers(id) ON DELETE SET NULL;
DROP INDEX IF EXISTS public.uq_sales_offers_number;
CREATE UNIQUE INDEX uq_sales_offers_number ON public.sales_offers USING btree (company_id, doc_kind, number_year, number_seq);
CREATE INDEX IF NOT EXISTS idx_sales_offers_kind ON public.sales_offers USING btree (company_id, doc_kind, issue_date DESC);
CREATE INDEX IF NOT EXISTS idx_sales_offers_invoice ON public.sales_offers USING btree (invoice_id) WHERE invoice_id IS NOT NULL;
NOTIFY pgrst, 'reload schema';

-- ===== 5. scripts/168-duze-pliki-dokumentow.sql =====
-- 168 (UA): Duże pliki dokumentów (do 50 MB) – magazyn „upload-staging”
--   Przeglądarka wysyła plik ponad 4 MB prosto do tego magazynu (podpisany adres z /api/uploads/prepare),
--   a API dokumentów i polis pobiera go stamtąd, zapisuje tam gdzie dotąd i usuwa z magazynu.
--   Dzięki temu nie obowiązuje limit 4,5 MB treści żądania w funkcjach Vercel.
-- Prywatny magazyn (dostęp tylko przez API z kluczem serwisowym), limit jednego pliku 50 MB.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 168-duze-pliki-dokumentow-ROLLBACK.sql
-- Uwaga: aplikacja sama tworzy ten magazyn, jeśli go nie ma – skrypt ustawia go jawnie i poprawia limit.

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('upload-staging', 'upload-staging', false, 52428800)
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 52428800;


-- ===== 5. scripts/169-data-sprzedazy-ksef.sql =====
-- 169-data-sprzedazy-ksef.sql
-- Data sprzedaży (P_6) na fakturach pobranych z KSeF / ze zdjęć.
-- Zestawienia sprzedaży na pulpicie liczą miesiąc wg daty sprzedaży
-- (P_6, a dla faktur za okres P_6_Do); gdy na fakturze jej nie ma, data sprzedaży = data wystawienia (P_1).
-- VAT dalej wg daty wystawienia.

CREATE OR REPLACE FUNCTION public.fa_sale_date(xml text, fallback date)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE v text;
BEGIN
  IF xml IS NULL THEN RETURN fallback; END IF;
  v := coalesce(
    substring(xml from '<(?:[A-Za-z0-9_]+:)?P_6>\s*([0-9]{4}-[0-9]{2}-[0-9]{2})'),
    substring(xml from '<(?:[A-Za-z0-9_]+:)?P_6_Do>\s*([0-9]{4}-[0-9]{2}-[0-9]{2})')
  );
  IF v IS NULL THEN RETURN fallback; END IF;
  RETURN make_date(substr(v, 1, 4)::int, substr(v, 6, 2)::int, substr(v, 9, 2)::int);
EXCEPTION WHEN others THEN
  RETURN fallback;
END $$;

ALTER TABLE public.ksef_imported_invoices ADD COLUMN IF NOT EXISTS sale_date date;

CREATE OR REPLACE FUNCTION public.ksef_invoice_set_sale_date()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.sale_date := public.fa_sale_date(NEW.xml_content, NEW.issue_date);
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_ksef_invoice_sale_date ON public.ksef_imported_invoices;
CREATE TRIGGER trg_ksef_invoice_sale_date
  BEFORE INSERT OR UPDATE OF xml_content, issue_date ON public.ksef_imported_invoices
  FOR EACH ROW EXECUTE FUNCTION public.ksef_invoice_set_sale_date();

-- Uzupełnienie istniejących faktur
UPDATE public.ksef_imported_invoices
SET sale_date = public.fa_sale_date(xml_content, issue_date)
WHERE sale_date IS DISTINCT FROM public.fa_sale_date(xml_content, issue_date);

CREATE INDEX IF NOT EXISTS ksef_imported_invoices_company_sale_date_idx
  ON public.ksef_imported_invoices (company_id, subject_type, sale_date);

-- ===== 5. scripts/170-szablon-pdf-faktury.sql =====
-- 170 (UA): Szablon PDF zapisany przy fakturze (BUG-001: faktura z historii w uproszczonym układzie)
--   Przy wystawieniu aplikacja zapisuje przy fakturze szablon wyglądu (print_template)
--   i logo z tej chwili (print_logo_id → invoice_print_logos, jedna kopia logo na wersję).
--   Faktura otwarta później (lista, link dla klienta, PDF) wygląda jak w dniu wystawienia,
--   nawet gdy firma zmieni logo albo domyślny szablon.
-- Faktury wystawione wcześniej: szablon domyślny z chwili wdrożenia ('premium-1') i bieżące logo firmy.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 170-szablon-pdf-faktury-ROLLBACK.sql

DO $$
DECLARE id_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO id_type
  FROM pg_attribute a
  WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';

  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.invoice_print_logos (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      hash text NOT NULL,
      logo_data text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (company_id, hash)
    )$f$, id_type);
END $$;

-- Tylko serwer (klucz serwisowy) czyta i zapisuje wersje logo
ALTER TABLE public.invoice_print_logos ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sales_invoices
  ADD COLUMN IF NOT EXISTS print_template text,
  ADD COLUMN IF NOT EXISTS print_logo_id uuid REFERENCES public.invoice_print_logos(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.sales_invoices.print_template IS 'Szablon wyglądu faktury zapisany przy wystawieniu (lib/invoicing/print-template.ts)';
COMMENT ON COLUMN public.sales_invoices.print_logo_id IS 'Logo z dnia wystawienia (NULL przy zapisanym szablonie = faktura bez logo)';

-- Wcześniej wystawione faktury: bieżące logo firmy jako wersja z chwili wdrożenia
INSERT INTO public.invoice_print_logos (company_id, hash, logo_data)
SELECT s.company_id, md5(s.logo_data), s.logo_data
FROM public.invoice_settings s
WHERE s.logo_data IS NOT NULL AND s.logo_data <> ''
ON CONFLICT (company_id, hash) DO NOTHING;

UPDATE public.sales_invoices i
SET print_template = 'premium-1',
    print_logo_id = (
      SELECT l.id FROM public.invoice_print_logos l
      JOIN public.invoice_settings s ON s.company_id = l.company_id AND md5(s.logo_data) = l.hash
      WHERE l.company_id = i.company_id
      LIMIT 1
    )
WHERE i.print_template IS NULL AND i.status <> 'draft';


-- ===== 5. scripts/171-role-uprawnienia-rls.sql =====
-- UA · baza misk-ua · migracja 171 · BUG-003 ролі та доступи
-- Cel: baza jako druga linia obrony. Aplikacja czyta i zapisuje dane wyłącznie przez serwer
-- (klucz service_role, sprawdzanie firmy i roli w lib/auth/company-access.ts). Przeglądarka używa
-- klucza anon tylko do wysyłki plików przez podpisane linki Storage (schemat storage, nie public).
-- Dlatego role anon i authenticated nie potrzebują żadnych praw do tabel w schemacie public.
-- Skrypt jest idempotentny (można uruchomić kilka razy).


-- 1. RLS włączone na KAŻDEJ tabeli w public (także nowych / tymczasowych). Bez polityk dla anon/authenticated
--    = brak dostępu z kluczem anon; service_role omija RLS jak dotąd.
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' and not rowsecurity loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;

-- 2. Odebranie praw do tabel i sekwencji kluczom publicznym (anon) i zalogowanym przez Supabase Auth
--    (aplikacja nie używa Supabase Auth). Nawet przypadkowa polityka „using (true)” nie otworzy danych firm.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- 3. To samo dla tabel tworzonych w przyszłości (migracje uruchamiane jako postgres).
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;


-- Sprawdzenie (powinno zwrócić 0 i 0):
-- select (select count(*) from pg_tables where schemaname='public' and not rowsecurity) as tabele_bez_rls,
--        (select count(distinct table_name) from information_schema.role_table_grants
--          where table_schema='public' and grantee in ('anon','authenticated')) as tabele_z_prawami_anon;

-- ===== 5. scripts/173-przeplyw-dokumentow.sql =====
-- UA 173: Przepływ dokumentów klient → księgowa (BUG-004, MiSK Україна, baza misk-ua – po schemacie aplikacji)
--   Statusy dokumentu: received (Otrzymany), to_verify (Do weryfikacji), to_clarify (Wymaga wyjaśnienia),
--   approved (Zatwierdzony), booked (Zaksięgowany), rejected (Odrzucony) – w kolumnie documents.status (bez zmian typu).
--   Nowe kolumny: pytanie / odpowiedź przy statusie, kto i kiedy zmienił status.
--   Nowa tabela document_status_history: historia zmian statusu dokumentów i faktur z KSeF.
--   RLS włączone bez polityk – tabelę czyta i zapisuje tylko serwer (klucz serwisowy), jak inne tabele dokumentów.
--   Nie zmienia istniejących polityk RLS ani dostępu księgowych do firm.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 173-przeplyw-dokumentow-ROLLBACK.sql

ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS status_note TEXT,
  ADD COLUMN IF NOT EXISTS status_changed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS status_changed_by TEXT;

CREATE INDEX IF NOT EXISTS idx_documents_company_status ON public.documents(company_id, status);

CREATE TABLE IF NOT EXISTS public.document_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL,
  document_id UUID REFERENCES public.documents(id) ON DELETE CASCADE,
  ksef_invoice_id UUID REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('received', 'to_verify', 'to_clarify', 'approved', 'booked', 'rejected')),
  previous_status TEXT,
  note TEXT,
  changed_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (document_id IS NOT NULL OR ksef_invoice_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_document_status_history_document ON public.document_status_history(document_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_document_status_history_ksef ON public.document_status_history(ksef_invoice_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_document_status_history_company ON public.document_status_history(company_id, created_at DESC);

ALTER TABLE public.document_status_history ENABLE ROW LEVEL SECURITY;
-- Jak w 171 (BUG-003): brak praw dla kluczy anon / authenticated
REVOKE ALL ON public.document_status_history FROM anon, authenticated;


-- ===== 5. scripts/174-odcisk-pliku-dokumentu.sql =====
-- UA 174: Odcisk pliku dokumentu (SHA-256 zawartości) – BUG-005 (baza misk-ua)
--   Ten sam plik wysłany drugi raz (WhatsApp, e-mail na adres firmy, „Dodaj dokument”) nie tworzy drugiego
--   dokumentu w firmie: aplikacja liczy odcisk przy zapisie i szuka go w documents.file_sha256.
--   Bez tej kolumny aplikacja działa jak dotąd (sprawdza tylko nazwę i rozmiar przy „Dodaj dokument”).
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 174-odcisk-pliku-dokumentu-ROLLBACK.sql

ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS file_sha256 text;
COMMENT ON COLUMN public.documents.file_sha256 IS 'SHA-256 zawartości pliku (hex) – wykrywanie dubli przy WhatsApp / e-mail / Dodaj dokument';
CREATE INDEX IF NOT EXISTS documents_company_file_sha256_idx
  ON public.documents (company_id, file_sha256)
  WHERE file_sha256 IS NOT NULL;


-- ===== 5. scripts/175-ankieta-wartosci.sql =====
-- UA · baza misk-ua · migracja 175 · MISK-006 ankieta wartości produktu (анкета цінності продукту)
-- Licznik aktywnego czasu właściciela firmy (tylko konta demo i tryb testowy) i jedna ankieta na osobę
-- po 5 godzinach aktywnego korzystania. Czyta i pisze tylko serwer (service_role); RLS bez polityk.
-- Statystyki: panel superadmina /nimda/ankieta-wartosci. Wycofanie: scripts/175-ankieta-wartosci-ROLLBACK.sql
-- Skrypt jest idempotentny.
-- Wymaga schematu aplikacji (tabele users, companies). Baza misk-ua 7.12.2026 była jeszcze pusta – uruchomić po schemacie.


create table if not exists public.value_survey (
  user_id text primary key references public.users(id) on delete cascade,
  company_id text references public.companies(id) on delete set null,
  mode text not null default 'demo' check (mode in ('demo', 'test')),
  active_seconds integer not null default 0,
  next_show_seconds integer not null default 18000,   -- 5 h; „Później” przesuwa o 1 h aktywnego czasu
  last_ping_at timestamptz,
  first_shown_at timestamptz,
  dismiss_count integer not null default 0,
  completed_at timestamptz,                             -- wypełniona = nigdy więcej nie pokazujemy
  overall_score smallint check (overall_score between 1 and 10),
  module_scores jsonb not null default '{}'::jsonb,     -- {"invoices": 4, ...} skala 1–5
  valuable_features text[] not null default '{}',
  valuable_other text,
  price_app numeric(12,2) check (price_app is null or price_app >= 0),
  price_with_accounting numeric(12,2) check (price_with_accounting is null or price_with_accounting >= 0),
  currency text not null default 'UAH',
  missing text,
  dream_feature text,
  industry_key text,
  industry_source text check (industry_source is null or industry_source in ('pkd', 'answer')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists value_survey_completed on public.value_survey (completed_at);
alter table public.value_survey enable row level security;
revoke all on public.value_survey from anon, authenticated;

-- Grupy podobnych propozycji (AI) – ostatnie grupowanie widoczne w panelu superadmina
create table if not exists public.value_survey_ai_groups (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  answers_count integer not null default 0,
  groups jsonb not null default '[]'::jsonb,
  model text
);
alter table public.value_survey_ai_groups enable row level security;
revoke all on public.value_survey_ai_groups from anon, authenticated;
revoke all on sequence public.value_survey_ai_groups_id_seq from anon, authenticated;

-- Dodaje aktywne sekundy (atomowo). Nie dolicza po wypełnieniu ankiety.
create or replace function public.value_survey_add_seconds(p_user text, p_company text, p_mode text, p_seconds integer)
returns public.value_survey
language sql
security invoker
set search_path = public
as $$
  insert into public.value_survey (user_id, company_id, mode, active_seconds, last_ping_at)
  values (p_user, p_company, p_mode, greatest(p_seconds, 0), now())
  on conflict (user_id) do update
    set active_seconds = case when public.value_survey.completed_at is null
                              then public.value_survey.active_seconds + greatest(excluded.active_seconds, 0)
                              else public.value_survey.active_seconds end,
        company_id = coalesce(excluded.company_id, public.value_survey.company_id),
        mode = excluded.mode,
        last_ping_at = now(),
        updated_at = now()
  returning *;
$$;
revoke all on function public.value_survey_add_seconds(text, text, text, integer) from public, anon, authenticated;
grant execute on function public.value_survey_add_seconds(text, text, text, integer) to service_role;


-- Sprawdzenie:
-- select count(*) from public.value_survey;

-- ===== 5. scripts/176-wiadomosci-glosowe.sql =====
-- UA · baza misk-ua · migracja 176 · wiadomości głosowe (WhatsApp i panel) – uruchomić po wgraniu schematu aplikacji
-- Nagrania głosowe: wiersz w voice_messages (transkrypcja, rozpoznane polecenie, dane do potwierdzenia,
-- przekazanie księgowej) i plik w PRYWATNYM magazynie „voice-messages”.
-- Zasady: dostęp tylko przez serwer (RLS bez polityk, brak praw anon/authenticated), odsłuch przez
-- /api/voice/messages/<id>/audio z kontrolą dostępu, plik usuwany po 90 dniach (expires_at, cron dzienny).
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 176-wiadomosci-glosowe-ROLLBACK.sql

-- Typy id firm i osób jak w bazie (w PL: text)
DO $$
DECLARE company_type text; user_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO company_type FROM pg_attribute a
  WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';
  SELECT format_type(a.atttypid, a.atttypmod) INTO user_type FROM pg_attribute a
  WHERE a.attrelid = 'public.users'::regclass AND a.attname = 'id';

  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.voice_messages (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %1$s REFERENCES public.companies(id) ON DELETE CASCADE,
      user_id %2$s,
      source text NOT NULL CHECK (source IN ('whatsapp', 'panel')),
      phone text,
      whatsapp_message_id uuid,
      storage_path text,
      mime_type text NOT NULL DEFAULT 'audio/ogg',
      bytes integer NOT NULL DEFAULT 0,
      language text NOT NULL DEFAULT 'uk',
      transcript text,
      status text NOT NULL DEFAULT 'transcribed'
        CHECK (status IN ('transcribed', 'failed', 'awaiting_confirmation', 'confirmed', 'cancelled')),
      intent text,
      findings jsonb NOT NULL DEFAULT '[]'::jsonb,
      candidate_company_ids %1$s[],
      forwarded_at timestamptz,
      forwarded_by %2$s,
      forwarded_thread_id uuid,
      expires_at timestamptz NOT NULL DEFAULT now() + interval '90 days',
      audio_deleted_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    )$f$, company_type, coalesce(user_type, 'text'));
END $$;

COMMENT ON TABLE public.voice_messages IS 'Wiadomości głosowe (WhatsApp i panel): transkrypcja, polecenie, potwierdzenie, przekazanie księgowej. Plik w prywatnym magazynie voice-messages, usuwany po expires_at.';

CREATE INDEX IF NOT EXISTS voice_messages_company_created_idx ON public.voice_messages (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS voice_messages_user_created_idx ON public.voice_messages (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS voice_messages_phone_created_idx ON public.voice_messages (phone, created_at DESC);
CREATE INDEX IF NOT EXISTS voice_messages_expires_idx ON public.voice_messages (expires_at) WHERE storage_path IS NOT NULL;

ALTER TABLE public.voice_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.voice_messages FROM anon, authenticated;

-- Prywatny magazyn nagrań (bez publicznych adresów), limit pliku 16 MB
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('voice-messages', 'voice-messages', false, 16777216)
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 16777216;


-- ===== 5. scripts/177-przechowalnia-opon.sql =====
-- 177: Модуль „Зберігання шин” (port PL 183) – (warsztaty, serwisy oponiarskie, hotele opon)
--   tire_settings      – ustawienia firmy: cena za sezon, VAT, okres przechowywania, terminy przypomnień,
--                        minimalny bieżnik, godziny rezerwacji, numeracja kompletów
--   tire_customers     – kartoteka klientów przechowalni (osoba albo firma, telefon, e-mail, indywidualna cena,
--                        losowy token linku dla klienta do rezerwacji terminu)
--   tire_vehicles      – pojazdy klientów i numery rejestracyjne
--   tire_locations     – miejsca w magazynie: sektor, regał, półka (pojemność w kompletach)
--   tire_sets          – komplety opon / kół: sezon, producent, model, rozmiar, DOT, bieżnik, stan, felgi, TPMS
--   tire_stays         – sezony przechowywania (przyjęcie → wydanie, kto przyjął i wydał, bieżnik przy przyjęciu i wydaniu)
--   tire_set_photos    – zdjęcia kompletów (pliki w prywatnym magazynie „tire-photos”, dostęp tylko przez serwer)
--   tire_events        – historia kompletu: przyjęcia, wydania, przeniesienia, zmiany stanu, usługi, wiadomości
--   tire_charges       – opłaty za przechowywanie i usługi, płatności, powiązanie z fakturą sprzedaży
--   tire_appointments  – kalendarz wymian (także prośby klientów z linku rezerwacji)
--   tire_messages      – wiadomości do klientów (e-mail, SMS, WhatsApp) z ochroną przed dublami
--   Moduł włączany na życzenie: dopisujemy 'tire_storage' do wyłączonych modułów nowych i obecnych firm.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 177-przechowalnia-opon-ROLLBACK.sql

CREATE TABLE IF NOT EXISTS public.tire_settings (
  company_id text PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  price_season numeric(12,2) NOT NULL DEFAULT 0,
  vat_rate text NOT NULL DEFAULT '20',
  storage_months integer NOT NULL DEFAULT 6 CHECK (storage_months BETWEEN 1 AND 24),
  spring_reminder text NOT NULL DEFAULT '03-15',
  autumn_reminder text NOT NULL DEFAULT '10-15',
  min_tread_summer numeric(4,1) NOT NULL DEFAULT 3.0,
  min_tread_winter numeric(4,1) NOT NULL DEFAULT 4.0,
  storage_end_days integer NOT NULL DEFAULT 14,
  booking_enabled boolean NOT NULL DEFAULT true,
  booking_hours jsonb NOT NULL DEFAULT '{"from":"08:00","to":"17:00","days":[1,2,3,4,5],"slot":30}'::jsonb,
  auto_email boolean NOT NULL DEFAULT true,
  auto_sms boolean NOT NULL DEFAULT false,
  number_prefix text NOT NULL DEFAULT 'КШ',
  next_number integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.tire_customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'person' CHECK (kind IN ('person','company')),
  name text NOT NULL,
  tax_id text,
  phone text,
  email text,
  address text,
  postal_code text,
  city text,
  contractor_id uuid,
  price_season numeric(12,2),
  preferred_channel text NOT NULL DEFAULT 'sms' CHECK (preferred_channel IN ('sms','email','whatsapp')),
  consent_reminders boolean NOT NULL DEFAULT true,
  booking_token text NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', ''),
  notes text,
  archived boolean NOT NULL DEFAULT false,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tire_customers_company_idx ON public.tire_customers (company_id, name);
CREATE UNIQUE INDEX IF NOT EXISTS tire_customers_token_idx ON public.tire_customers (booking_token);

CREATE TABLE IF NOT EXISTS public.tire_vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.tire_customers(id) ON DELETE CASCADE,
  plate text NOT NULL,
  make text,
  model text,
  vin text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tire_vehicles_customer_idx ON public.tire_vehicles (customer_id);
CREATE INDEX IF NOT EXISTS tire_vehicles_plate_idx ON public.tire_vehicles (company_id, plate);

CREATE TABLE IF NOT EXISTS public.tire_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  sector text NOT NULL,
  rack text NOT NULL DEFAULT '',
  shelf text NOT NULL DEFAULT '',
  capacity integer NOT NULL DEFAULT 1 CHECK (capacity BETWEEN 1 AND 100),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS tire_locations_place_idx ON public.tire_locations (company_id, sector, rack, shelf);

CREATE TABLE IF NOT EXISTS public.tire_sets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  number text NOT NULL,
  customer_id uuid NOT NULL REFERENCES public.tire_customers(id) ON DELETE RESTRICT,
  vehicle_id uuid REFERENCES public.tire_vehicles(id) ON DELETE SET NULL,
  season text NOT NULL DEFAULT 'winter' CHECK (season IN ('summer','winter','all_season')),
  with_rims boolean NOT NULL DEFAULT false,
  quantity integer NOT NULL DEFAULT 4 CHECK (quantity BETWEEN 1 AND 12),
  brand text,
  model text,
  size text,
  dot text,
  tread_mm jsonb NOT NULL DEFAULT '[]'::jsonb,
  condition text NOT NULL DEFAULT 'good' CHECK (condition IN ('new','good','fair','worn','damaged')),
  damages text,
  rims text NOT NULL DEFAULT 'none' CHECK (rims IN ('none','steel','alloy')),
  rims_info text,
  tpms boolean NOT NULL DEFAULT false,
  tpms_info text,
  status text NOT NULL DEFAULT 'stored' CHECK (status IN ('stored','released','disposed')),
  location_id uuid REFERENCES public.tire_locations(id) ON DELETE SET NULL,
  stored_at timestamptz,
  storage_until date,
  price_season numeric(12,2),
  needs_replacement boolean NOT NULL DEFAULT false,
  replacement_notified_at timestamptz,
  end_notified_for date,
  notes text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS tire_sets_number_idx ON public.tire_sets (company_id, number);
CREATE INDEX IF NOT EXISTS tire_sets_customer_idx ON public.tire_sets (customer_id);
CREATE INDEX IF NOT EXISTS tire_sets_status_idx ON public.tire_sets (company_id, status);

CREATE TABLE IF NOT EXISTS public.tire_stays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  set_id uuid NOT NULL REFERENCES public.tire_sets(id) ON DELETE CASCADE,
  season_label text,
  received_at timestamptz NOT NULL DEFAULT now(),
  received_by text,
  received_by_name text,
  released_at timestamptz,
  released_by text,
  released_by_name text,
  location_id uuid REFERENCES public.tire_locations(id) ON DELETE SET NULL,
  tread_in jsonb NOT NULL DEFAULT '[]'::jsonb,
  tread_out jsonb,
  condition_in text,
  condition_out text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tire_stays_set_idx ON public.tire_stays (set_id, received_at DESC);

CREATE TABLE IF NOT EXISTS public.tire_set_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  set_id uuid NOT NULL REFERENCES public.tire_sets(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  mime_type text NOT NULL DEFAULT 'image/jpeg',
  bytes integer NOT NULL DEFAULT 0,
  caption text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tire_set_photos_set_idx ON public.tire_set_photos (set_id, created_at);

CREATE TABLE IF NOT EXISTS public.tire_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  set_id uuid REFERENCES public.tire_sets(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.tire_customers(id) ON DELETE CASCADE,
  kind text NOT NULL,
  label text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  user_id text,
  user_name text,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tire_events_set_idx ON public.tire_events (set_id, at DESC);
CREATE INDEX IF NOT EXISTS tire_events_customer_idx ON public.tire_events (customer_id, at DESC);

CREATE TABLE IF NOT EXISTS public.tire_charges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.tire_customers(id) ON DELETE CASCADE,
  set_id uuid REFERENCES public.tire_sets(id) ON DELETE SET NULL,
  stay_id uuid REFERENCES public.tire_stays(id) ON DELETE SET NULL,
  kind text NOT NULL DEFAULT 'storage' CHECK (kind IN ('storage','service','other')),
  description text NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  vat_rate text NOT NULL DEFAULT '20',
  due_date date,
  status text NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid','paid','cancelled')),
  paid_at timestamptz,
  payment_method text,
  invoice_id uuid REFERENCES public.sales_invoices(id) ON DELETE SET NULL,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tire_charges_company_idx ON public.tire_charges (company_id, status, due_date);
CREATE INDEX IF NOT EXISTS tire_charges_customer_idx ON public.tire_charges (customer_id);

CREATE TABLE IF NOT EXISTS public.tire_appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.tire_customers(id) ON DELETE CASCADE,
  set_id uuid REFERENCES public.tire_sets(id) ON DELETE SET NULL,
  plate text,
  contact_name text,
  contact_phone text,
  starts_at timestamptz NOT NULL,
  duration_min integer NOT NULL DEFAULT 30 CHECK (duration_min BETWEEN 5 AND 480),
  kind text NOT NULL DEFAULT 'swap' CHECK (kind IN ('swap','storage','release','other')),
  status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('requested','confirmed','done','cancelled')),
  source text NOT NULL DEFAULT 'app' CHECK (source IN ('app','client')),
  notes text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tire_appointments_company_idx ON public.tire_appointments (company_id, starts_at);

CREATE TABLE IF NOT EXISTS public.tire_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.tire_customers(id) ON DELETE CASCADE,
  set_id uuid REFERENCES public.tire_sets(id) ON DELETE SET NULL,
  kind text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('email','sms','whatsapp')),
  dedupe_key text,
  to_address text,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','skipped')),
  error text,
  sent_at timestamptz,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS tire_messages_dedupe_idx ON public.tire_messages (company_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS tire_messages_pending_idx ON public.tire_messages (company_id, status, created_at DESC);

-- Dostęp wyłącznie przez serwer aplikacji (service_role); przeglądarka nie czyta tych tabel bezpośrednio
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['tire_settings','tire_customers','tire_vehicles','tire_locations','tire_sets','tire_stays','tire_set_photos','tire_events','tire_charges','tire_appointments','tire_messages'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS "Service role full access on %s" ON public.%I', t, t);
    EXECUTE format('CREATE POLICY "Service role full access on %s" ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t, t);
  END LOOP;
END $$;

-- Moduł włączany na życzenie: nowe firmy mają go wyłączonego, obecne też (włącza właściciel albo onboarding)
DO $$
DECLARE d text;
BEGIN
  SELECT column_default INTO d FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'disabled_modules';
  IF d IS NOT NULL AND position('tire_storage' in d) = 0 THEN
    EXECUTE format('ALTER TABLE public.companies ALTER COLUMN disabled_modules SET DEFAULT array_append(%s, %L)', d, 'tire_storage');
  END IF;
END $$;
UPDATE public.companies
   SET disabled_modules = array_append(coalesce(disabled_modules, '{}'::text[]), 'tire_storage')
 WHERE NOT ('tire_storage' = ANY (coalesce(disabled_modules, '{}'::text[])));


-- ===== 5. scripts/182-onboarding-wywiad.sql =====
-- 182: Onboarding nowych firm z wywiadem MiSKI i raportem potrzeb klientów (port PL 175 + 182, wersja UA)
-- company_onboarding (opis działalności, rozmowa, tematy wywiadu, moduły „незабаром”, kod КВЕД w activity_code)
-- i onboarding_need_groups (grupy AI potrzeb dla /nimda/onboarding). Cofnięcie: 182-onboarding-wywiad-ROLLBACK.sql

create table if not exists public.company_onboarding (
  company_id text primary key references public.companies(id) on delete cascade,
  required boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'completed')),
  company_confirmed_at timestamptz,
  description text,
  conversation jsonb not null default '[]'::jsonb,
  analysis jsonb,
  suggested_modules jsonb,
  chosen_modules jsonb,
  shortcuts jsonb,
  suggestion_dismissed_at timestamptz,
  completed_at timestamptz,
  completed_by text,
  modules_changed_at timestamptz,
  modules_changed_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.company_onboarding add column if not exists interview jsonb;
alter table public.company_onboarding add column if not exists module_wishes jsonb;
alter table public.company_onboarding add column if not exists activity_code text;

create index if not exists company_onboarding_status_idx on public.company_onboarding (status, updated_at desc);

alter table public.company_onboarding enable row level security;
revoke all on public.company_onboarding from anon, authenticated;

create table if not exists public.onboarding_need_groups (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  items_count integer not null default 0,
  groups jsonb not null default '[]'::jsonb,
  model text
);
alter table public.onboarding_need_groups enable row level security;
revoke all on public.onboarding_need_groups from anon, authenticated;
revoke all on sequence public.onboarding_need_groups_id_seq from anon, authenticated;

comment on table public.company_onboarding is 'Onboarding firmy (MISK-005): opis działalności, wywiad AI, analiza, moduły proponowane i wybrane, moduły „wkrótce”';
comment on table public.onboarding_need_groups is 'Grupy AI potrzeb klientów z onboardingu i ankiety (raport superadmina)';

-- ===== 5. scripts/195-przechowalnia-szkice-zdjec.sql =====
-- 195: Przechowalnia opon – szkice przyjęcia ze zdjęć (WhatsApp i „Rozpoznaj ze zdjęcia”)
--   tire_intake_drafts – zdjęcia opon wysłane MiSCE na WhatsAppie: odczyt AI (producent, model, rozmiar, DOT,
--                        sezon, bieżnik, stan, felgi), podpis, numer telefonu, dopasowany klient. Pracownik kończy
--                        przyjęcie w panelu (Przechowalnia → Przyjmij komplet → szkic), zdjęcia przechodzą do kompletu.
--   Pliki w prywatnym magazynie „tire-photos” (folder drafts/), dostęp tylko przez serwer.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 195-przechowalnia-szkice-zdjec-ROLLBACK.sql

CREATE TABLE IF NOT EXISTS public.tire_intake_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  source text NOT NULL DEFAULT 'whatsapp' CHECK (source IN ('whatsapp','app')),
  phone text,
  user_id text,
  user_name text,
  customer_id uuid REFERENCES public.tire_customers(id) ON DELETE SET NULL,
  plate text,
  caption text,
  reading jsonb NOT NULL DEFAULT '{}'::jsonb,
  photos jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','used','dismissed')),
  set_id uuid REFERENCES public.tire_sets(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tire_intake_drafts_open_idx ON public.tire_intake_drafts (company_id, status, created_at DESC);

ALTER TABLE public.tire_intake_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tire_intake_drafts FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on tire_intake_drafts" ON public.tire_intake_drafts;
CREATE POLICY "Service role full access on tire_intake_drafts" ON public.tire_intake_drafts FOR ALL TO service_role USING (true) WITH CHECK (true);



-- Waluta po migracjach (business_trips, accounting_notes ze 160)
alter table public.accounting_notes alter column currency set default 'UAH';
alter table public.business_trips alter column country set default 'UA';

commit;
