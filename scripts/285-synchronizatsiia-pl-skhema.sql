-- Синхронізація UA з польською версією (стан misk-pl #768): структура бази для нових модулів.
-- Згенеровано з різниці схем PL і UA. Без модулів лише для Польщі (нотаріус, ZUS, UEPiK, перевезення, маркетплейс,
-- приватний облік, панель власника). Країна: UAH, ПДВ 20%, Europe/Kyiv. Ідемпотентна; ROLLBACK: окремий файл.
SET LOCAL check_function_bodies = off;
SET LOCAL lock_timeout = '15s';

-- ===== Tabele =====
CREATE TABLE IF NOT EXISTS public.policy_reminder_outbox (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    policy_id uuid NOT NULL,
    company_id text NOT NULL,
    kind text NOT NULL,
    period date NOT NULL,
    notified_at timestamp with time zone,
    email_status text DEFAULT 'pending'::text NOT NULL,
    email_attempts integer DEFAULT 0 NOT NULL,
    last_error text,
    lease_token uuid,
    lease_until timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT policy_reminder_outbox_email_status_check CHECK ((email_status = ANY (ARRAY['pending'::text, 'sent'::text, 'skipped'::text, 'failed'::text]))),
    CONSTRAINT policy_reminder_outbox_kind_check CHECK ((kind = ANY (ARRAY['month'::text, 'week'::text, 'payment_confirmation'::text])))
);
CREATE TABLE IF NOT EXISTS public.accounting_ai_instruction_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    instruction_id uuid NOT NULL,
    action text NOT NULL,
    actor text NOT NULL,
    eval_run_id uuid,
    justification text NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT accounting_ai_instruction_events_action_check CHECK ((action = ANY (ARRAY['aktywacja'::text, 'wycofanie'::text]))),
    CONSTRAINT accounting_ai_instruction_events_justification_check CHECK ((length(TRIM(BOTH FROM justification)) >= 5))
);
CREATE TABLE IF NOT EXISTS public.accounting_ai_instructions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    area text NOT NULL,
    version integer NOT NULL,
    text text NOT NULL,
    reason text NOT NULL,
    created_by text NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT accounting_ai_instructions_reason_check CHECK ((length(TRIM(BOTH FROM reason)) >= 5)),
    CONSTRAINT accounting_ai_instructions_text_check CHECK ((length(TRIM(BOTH FROM text)) >= 10))
);
CREATE TABLE IF NOT EXISTS public.accounting_conflict_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    conflict_key text NOT NULL,
    area text NOT NULL,
    action text NOT NULL,
    resolution text,
    chosen_decision text,
    condition text,
    note text,
    decision_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    actor text NOT NULL,
    actor_role text,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT accounting_conflict_events_action_check CHECK ((action = ANY (ARRAY['wykryty'::text, 'uwaga'::text, 'rozstrzygniety'::text, 'ponownie_otwarty'::text]))),
    CONSTRAINT accounting_conflict_events_chosen_decision_check CHECK (((chosen_decision IS NULL) OR (chosen_decision = ANY (ARRAY['zatwierdz'::text, 'popraw'::text, 'odrzuc'::text])))),
    CONSTRAINT accounting_conflict_events_resolution_check CHECK (((resolution IS NULL) OR (resolution = ANY (ARRAY['rozne_konteksty'::text, 'jedna_poprawna'::text, 'zmiana_prawa'::text]))))
);
CREATE TABLE IF NOT EXISTS public.accounting_decision_outcomes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    decision_id uuid NOT NULL,
    company_id text NOT NULL,
    kind text NOT NULL,
    source text NOT NULL,
    description text NOT NULL,
    legal_basis text,
    recorded_by text NOT NULL,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT accounting_decision_outcomes_description_check CHECK ((length(btrim(description)) >= 5)),
    CONSTRAINT accounting_decision_outcomes_kind_check CHECK ((kind = ANY (ARRAY['blad_po_zatwierdzeniu'::text, 'potwierdzona'::text, 'zakwestionowana'::text]))),
    CONSTRAINT accounting_decision_outcomes_source_check CHECK ((source = ANY (ARRAY['ksiegowa'::text, 'specjalista'::text, 'kontrola_urzedu'::text, 'audyt'::text, 'test_automatyczny'::text])))
);
CREATE TABLE IF NOT EXISTS public.accounting_decisions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    area text NOT NULL,
    year integer NOT NULL,
    proposal_key text NOT NULL,
    fingerprint text NOT NULL,
    proposal jsonb NOT NULL,
    decision text NOT NULL,
    correction jsonb,
    justification text,
    decided_by text NOT NULL,
    decided_at timestamp with time zone DEFAULT now() NOT NULL,
    case_id text,
    case_type text,
    document_type text,
    document_ref text,
    business_context jsonb,
    ai_proposal text,
    ai_argument text,
    legal_basis text,
    law_version text,
    ai_confidence_label text,
    ai_confidence numeric(4,3),
    ai_doubts text,
    scope text DEFAULT 'dokument'::text NOT NULL,
    exceptions text,
    model_version text,
    rule_code text,
    rule_version text,
    supersedes_id uuid,
    CONSTRAINT accounting_decisions_area_check CHECK ((area = ANY (ARRAY['vat'::text, 'cit'::text, 'pit'::text, 'ryczalt'::text, 'zus'::text, 'kadry_place'::text, 'pelna_ksiegowosc'::text, 'kpir'::text, 'srodki_trwale'::text, 'amortyzacja'::text, 'ksef'::text, 'jpk'::text, 'waluty'::text, 'miedzynarodowe'::text, 'terminy'::text]))),
    CONSTRAINT accounting_decisions_confidence_check CHECK ((((ai_confidence IS NULL) OR ((ai_confidence >= (0)::numeric) AND (ai_confidence <= (1)::numeric))) AND ((ai_confidence_label IS NULL) OR (ai_confidence_label = ANY (ARRAY['wysoki'::text, 'średni'::text, 'niski'::text]))))),
    CONSTRAINT accounting_decisions_decision_check CHECK ((decision = ANY (ARRAY['zatwierdz'::text, 'popraw'::text, 'odrzuc'::text, 'konsultacja'::text]))),
    CONSTRAINT accounting_decisions_justification_check CHECK (((decision = 'zatwierdz'::text) OR (length(btrim(COALESCE(justification, ''::text))) >= 5))),
    CONSTRAINT accounting_decisions_scope_check CHECK ((scope = ANY (ARRAY['dokument'::text, 'firma'::text]))),
    CONSTRAINT accounting_decisions_year_check CHECK (((year >= 2020) AND (year <= 2100)))
);
CREATE TABLE IF NOT EXISTS public.accounting_eval_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind text NOT NULL,
    program_version text,
    cases integer NOT NULL,
    passed integer DEFAULT 0 NOT NULL,
    failed integer DEFAULT 0 NOT NULL,
    skipped integer DEFAULT 0 NOT NULL,
    ece numeric(5,4),
    results jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_by text NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT accounting_eval_runs_cases_check CHECK ((cases >= 0)),
    CONSTRAINT accounting_eval_runs_failed_check CHECK ((failed >= 0)),
    CONSTRAINT accounting_eval_runs_kind_check CHECK ((kind = ANY (ARRAY['regresja'::text, 'kalibracja'::text]))),
    CONSTRAINT accounting_eval_runs_passed_check CHECK ((passed >= 0)),
    CONSTRAINT accounting_eval_runs_skipped_check CHECK ((skipped >= 0)),
    CONSTRAINT accounting_eval_runs_sum_check CHECK ((((passed + failed) + skipped) = cases))
);
CREATE TABLE IF NOT EXISTS public.accounting_intel_access_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    actor text NOT NULL,
    action text NOT NULL,
    target text,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.accounting_knowledge (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    area text NOT NULL,
    kind text NOT NULL,
    company_id text,
    title text NOT NULL,
    statement text NOT NULL,
    conditions jsonb,
    exceptions text,
    legal_basis text,
    source_ref text,
    law_version text,
    valid_from date,
    valid_to date,
    level text DEFAULT 'do_ustalenia'::text NOT NULL,
    created_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT accounting_knowledge_area_check CHECK ((area = ANY (ARRAY['vat'::text, 'cit'::text, 'pit'::text, 'ryczalt'::text, 'zus'::text, 'kadry_place'::text, 'pelna_ksiegowosc'::text, 'kpir'::text, 'srodki_trwale'::text, 'amortyzacja'::text, 'ksef'::text, 'jpk'::text, 'waluty'::text, 'miedzynarodowe'::text, 'terminy'::text]))),
    CONSTRAINT accounting_knowledge_company_kind_check CHECK (((company_id IS NOT NULL) OR (kind <> ALL (ARRAY['interpretacja_indywidualna'::text, 'polityka_rachunkowosci'::text, 'preferencja_klienta'::text])))),
    CONSTRAINT accounting_knowledge_dates_check CHECK (((valid_to IS NULL) OR (valid_from IS NULL) OR (valid_to >= valid_from))),
    CONSTRAINT accounting_knowledge_kind_check CHECK ((kind = ANY (ARRAY['przepis'::text, 'stanowisko_organu'::text, 'interpretacja_indywidualna'::text, 'orzeczenie'::text, 'robocza_interpretacja_ai'::text, 'decyzja_ksiegowej'::text, 'polityka_rachunkowosci'::text, 'preferencja_klienta'::text, 'do_weryfikacji'::text]))),
    CONSTRAINT accounting_knowledge_level_check CHECK ((level = ANY (ARRAY['do_ustalenia'::text, 'regula_firmy'::text, 'propozycja_ogolna'::text, 'zweryfikowana_niezaleznie'::text, 'zatwierdzona_specjalista'::text, 'wycofana'::text]))),
    CONSTRAINT accounting_knowledge_text_check CHECK (((length(btrim(title)) >= 3) AND (length(btrim(statement)) >= 5)))
);
CREATE TABLE IF NOT EXISTS public.accounting_knowledge_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    knowledge_id uuid NOT NULL,
    from_level text,
    to_level text NOT NULL,
    actor text NOT NULL,
    actor_role text NOT NULL,
    justification text NOT NULL,
    evidence_decision_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT accounting_knowledge_events_justification_check CHECK ((length(btrim(justification)) >= 5)),
    CONSTRAINT accounting_knowledge_events_role_check CHECK ((actor_role = ANY (ARRAY['ksiegowa'::text, 'administrator'::text, 'specjalista'::text, 'system'::text])))
);
CREATE TABLE IF NOT EXISTS public.accounting_knowledge_law_links (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    knowledge_id uuid,
    reference_case_id uuid,
    act_eli text NOT NULL,
    unit text,
    created_by text NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT accounting_knowledge_law_links_act_eli_check CHECK ((act_eli ~ '^(DU|MP)/[0-9]{4}/[0-9]{1,5}$'::text)),
    CONSTRAINT accounting_knowledge_law_links_target_check CHECK (((knowledge_id IS NULL) <> (reference_case_id IS NULL)))
);
CREATE TABLE IF NOT EXISTS public.accounting_law_reviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    law_change_id uuid NOT NULL,
    link_id uuid NOT NULL,
    status text DEFAULT 'do_przegladu'::text NOT NULL,
    note text,
    reviewed_by text,
    reviewed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT accounting_law_reviews_status_check CHECK ((status = ANY (ARRAY['do_przegladu'::text, 'aktualna'::text, 'wymaga_zmiany'::text])))
);
CREATE TABLE IF NOT EXISTS public.accounting_reference_cases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    area text NOT NULL,
    title text NOT NULL,
    description text,
    rule_code text,
    case_type text,
    input jsonb DEFAULT '{}'::jsonb NOT NULL,
    expected jsonb DEFAULT '{}'::jsonb NOT NULL,
    expected_decision text,
    legal_basis text,
    law_version text,
    valid_from date,
    valid_to date,
    knowledge_id uuid,
    created_by text NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    withdrawn_at timestamp with time zone,
    withdrawn_by text,
    withdraw_reason text,
    CONSTRAINT accounting_reference_cases_expected_decision_check CHECK (((expected_decision IS NULL) OR (expected_decision = ANY (ARRAY['zatwierdz'::text, 'popraw'::text, 'odrzuc'::text])))),
    CONSTRAINT accounting_reference_cases_title_check CHECK ((length(TRIM(BOTH FROM title)) >= 5))
);
CREATE TABLE IF NOT EXISTS public.agencies (
    project_id uuid NOT NULL,
    company_id text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.agency_candidates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    phone text,
    email text,
    contact_via text,
    citizenship text,
    stay_basis text,
    stay_valid_until date,
    job text,
    city text,
    available_from date,
    stage text DEFAULT 'new'::text NOT NULL,
    source text,
    consent_on date,
    order_id uuid,
    worker_id uuid,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    agency_id uuid,
    CONSTRAINT agency_candidates_citizenship_check CHECK ((citizenship ~ '^[A-Z]{2}$'::text)),
    CONSTRAINT agency_candidates_contact_via_check CHECK ((contact_via = ANY (ARRAY['phone'::text, 'whatsapp'::text, 'viber'::text, 'telegram'::text]))),
    CONSTRAINT agency_candidates_stage_check CHECK ((stage = ANY (ARRAY['new'::text, 'contact'::text, 'offered'::text, 'hired'::text, 'rejected'::text])))
);
CREATE TABLE IF NOT EXISTS public.agency_jobs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    order_id uuid,
    title text NOT NULL,
    city text,
    pay text,
    start_text text,
    description text,
    temp boolean DEFAULT true NOT NULL,
    published boolean DEFAULT true NOT NULL,
    expires_on date,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    agency_id uuid
);
CREATE TABLE IF NOT EXISTS public.agency_orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    client_name text NOT NULL,
    client_nip text,
    contact_name text,
    phone text,
    email text,
    service text DEFAULT 'temp'::text NOT NULL,
    job text NOT NULL,
    city text,
    headcount integer DEFAULT 1 NOT NULL,
    start_date date,
    end_date date,
    worker_rate numeric(10,2),
    client_rate numeric(10,2),
    terms_on date,
    status text DEFAULT 'new'::text NOT NULL,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    project_id uuid,
    employer_pct numeric(5,2),
    extra_cost numeric(10,2),
    agency_id uuid,
    CONSTRAINT agency_orders_client_rate_check CHECK ((client_rate >= (0)::numeric)),
    CONSTRAINT agency_orders_employer_pct_check CHECK (((employer_pct >= (0)::numeric) AND (employer_pct <= (100)::numeric))),
    CONSTRAINT agency_orders_extra_cost_check CHECK ((extra_cost >= (0)::numeric)),
    CONSTRAINT agency_orders_headcount_check CHECK (((headcount >= 1) AND (headcount <= 9999))),
    CONSTRAINT agency_orders_service_check CHECK ((service = ANY (ARRAY['temp'::text, 'recruitment'::text, 'own'::text]))),
    CONSTRAINT agency_orders_status_check CHECK ((status = ANY (ARRAY['new'::text, 'active'::text, 'closed'::text, 'lost'::text]))),
    CONSTRAINT agency_orders_worker_rate_check CHECK ((worker_rate >= (0)::numeric))
);
CREATE TABLE IF NOT EXISTS public.agency_placements (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    order_id uuid NOT NULL,
    worker_id uuid NOT NULL,
    start_date date NOT NULL,
    end_date date,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agency_placements_period_check CHECK (((end_date IS NULL) OR (end_date >= start_date)))
);
CREATE TABLE IF NOT EXISTS public.agency_project_terms (
    project_id uuid NOT NULL,
    company_id text NOT NULL,
    payment_days integer,
    notice text,
    hours text,
    lodging text,
    transport text,
    clothing text,
    requirements text,
    notes text,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agency_project_terms_clothing_check CHECK ((clothing = ANY (ARRAY['agency'::text, 'client'::text, 'worker'::text]))),
    CONSTRAINT agency_project_terms_lodging_check CHECK ((lodging = ANY (ARRAY['agency'::text, 'client'::text, 'worker'::text]))),
    CONSTRAINT agency_project_terms_payment_days_check CHECK (((payment_days >= 0) AND (payment_days <= 365))),
    CONSTRAINT agency_project_terms_transport_check CHECK ((transport = ANY (ARRAY['agency'::text, 'client'::text, 'worker'::text])))
);
CREATE TABLE IF NOT EXISTS public.agency_settings (
    company_id text NOT NULL,
    kraz_number text,
    kraz_date date,
    foreigners_from date,
    foreigners_mode text DEFAULT 'warn'::text NOT NULL,
    report_year integer,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    project_id uuid,
    CONSTRAINT agency_settings_foreigners_mode_check CHECK ((foreigners_mode = ANY (ARRAY['warn'::text, 'block'::text, 'off'::text])))
);
CREATE TABLE IF NOT EXISTS public.agency_sites (
    company_id text NOT NULL,
    slug text NOT NULL,
    published boolean DEFAULT false NOT NULL,
    name text NOT NULL,
    headline text,
    about text,
    phone text,
    whatsapp text,
    email text,
    address text,
    hours text,
    color text DEFAULT '#0f766e'::text NOT NULL,
    logo_data text,
    notify_email text,
    site_key text DEFAULT replace(((gen_random_uuid())::text || (gen_random_uuid())::text), '-'::text, ''::text) NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    embed boolean DEFAULT false NOT NULL,
    embed_config jsonb DEFAULT '{}'::jsonb NOT NULL,
    embed_host text,
    embed_seen_at timestamp with time zone,
    own_url text,
    own_code text DEFAULT ('misk-'::text || replace((gen_random_uuid())::text, '-'::text, ''::text)) NOT NULL,
    own_verified_at timestamp with time zone,
    own_edits jsonb DEFAULT '[]'::jsonb NOT NULL,
    agency_id uuid,
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    CONSTRAINT agency_sites_color_check CHECK ((color ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT agency_sites_slug_check CHECK ((slug ~ '^[a-z0-9]([a-z0-9-]{1,38})[a-z0-9]$'::text))
);
CREATE TABLE IF NOT EXISTS public.agency_timesheets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    order_id uuid NOT NULL,
    period text NOT NULL,
    rows jsonb DEFAULT '[]'::jsonb NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    approved_name text,
    approved_on date,
    rates jsonb,
    payroll_at timestamp with time zone,
    invoice_id uuid,
    created_by text,
    updated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    submitted_at timestamp with time zone,
    submitted_by text,
    submitted_name text,
    note text,
    checked jsonb DEFAULT '[]'::jsonb NOT NULL,
    CONSTRAINT agency_timesheets_period_check CHECK ((period ~ '^\d{4}-(0[1-9]|1[0-2])$'::text)),
    CONSTRAINT agency_timesheets_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'submitted'::text, 'approved'::text])))
);
CREATE TABLE IF NOT EXISTS public.ai_user_reservations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    source text NOT NULL,
    hold_usd numeric(12,6) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.aml_procedure_notices (
    office_key text NOT NULL,
    law_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.aml_procedures (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    office_key text NOT NULL,
    version integer NOT NULL,
    law_key text NOT NULL,
    content jsonb NOT NULL,
    adopted_at timestamp with time zone DEFAULT now() NOT NULL,
    adopted_by text
);
CREATE TABLE IF NOT EXISTS public.balance_confirmations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    direction text NOT NULL,
    number text NOT NULL,
    on_date date NOT NULL,
    party_key text NOT NULL,
    party_name text NOT NULL,
    party_nip text,
    party_address text,
    email text,
    receivable numeric(15,2) DEFAULT 0 NOT NULL,
    payable numeric(15,2) DEFAULT 0 NOT NULL,
    items jsonb DEFAULT '[]'::jsonb NOT NULL,
    source text NOT NULL,
    status text NOT NULL,
    their_net numeric(15,2),
    note text,
    stamp_id uuid,
    file_path text,
    sent_at timestamp with time zone,
    sent_count integer DEFAULT 0 NOT NULL,
    answered_at date,
    verified_by_name text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT balance_confirmations_direction_check CHECK ((direction = ANY (ARRAY['out'::text, 'in'::text]))),
    CONSTRAINT balance_confirmations_source_check CHECK ((source = ANY (ARRAY['ksiegi'::text, 'faktury'::text]))),
    CONSTRAINT balance_confirmations_status_check CHECK ((status = ANY (ARRAY['sent'::text, 'printed'::text, 'agreed'::text, 'disagreed'::text])))
);
CREATE TABLE IF NOT EXISTS public.bank_connection_accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    connection_id uuid NOT NULL,
    company_id text NOT NULL,
    bank_account_id uuid,
    eb_account_uid text NOT NULL,
    iban text,
    name text,
    currency text,
    sync_enabled boolean DEFAULT true NOT NULL,
    balance_amount numeric(15,2),
    balance_currency text,
    balance_type text,
    balance_at timestamp with time zone,
    last_sync_at timestamp with time zone,
    last_tx_date date,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    booked_amount numeric(16,2),
    pending_amount numeric(16,2)
);
CREATE TABLE IF NOT EXISTS public.bank_connection_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    connection_id uuid,
    user_id text,
    action text NOT NULL,
    details jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.bank_connections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    provider text DEFAULT 'enable_banking'::text NOT NULL,
    environment text DEFAULT 'sandbox'::text NOT NULL,
    aspsp_name text NOT NULL,
    aspsp_country text NOT NULL,
    psu_type text DEFAULT 'business'::text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    auth_state_hash text,
    auth_started_at timestamp with time zone,
    session_id_enc text,
    valid_until timestamp with time zone,
    reconnect_of uuid,
    created_by text,
    last_sync_at timestamp with time zone,
    last_sync_status text,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT bank_connections_environment_check CHECK ((environment = ANY (ARRAY['sandbox'::text, 'production'::text]))),
    CONSTRAINT bank_connections_psu_type_check CHECK ((psu_type = ANY (ARRAY['business'::text, 'personal'::text]))),
    CONSTRAINT bank_connections_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'active'::text, 'expired'::text, 'revoked'::text, 'error'::text])))
);
CREATE TABLE IF NOT EXISTS public.bank_statement_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    bank_account_id uuid NOT NULL,
    month text NOT NULL,
    document_id uuid NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT bank_statement_files_month_check CHECK ((month ~ '^\d{4}-(0[1-9]|1[0-2])$'::text))
);
CREATE TABLE IF NOT EXISTS public.bank_statement_reminders (
    company_id text NOT NULL,
    bank_account_id uuid NOT NULL,
    month text NOT NULL,
    sent_on date NOT NULL,
    source text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT bank_statement_reminders_month_check CHECK ((month ~ '^\d{4}-(0[1-9]|1[0-2])$'::text)),
    CONSTRAINT bank_statement_reminders_source_check CHECK ((source = ANY (ARRAY['auto'::text, 'manual'::text])))
);
CREATE TABLE IF NOT EXISTS public.bank_transactions_removed (
    id uuid NOT NULL,
    company_id text NOT NULL,
    removed_at timestamp with time zone DEFAULT now() NOT NULL,
    removed_by text,
    reason text,
    twin_id uuid,
    data jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS public.client_owner_invites (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    token text NOT NULL,
    owner_name text,
    email text,
    phone text,
    status text DEFAULT 'pending'::text NOT NULL,
    email_sent boolean DEFAULT false NOT NULL,
    sms_sent boolean DEFAULT false NOT NULL,
    claimed_by text,
    claimed_name text,
    claimed_email text,
    claimed_phone text,
    claimed_at timestamp with time zone,
    decided_by text,
    decided_at timestamp with time zone,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '30 days'::interval) NOT NULL,
    CONSTRAINT client_owner_invites_contact_check CHECK (((email IS NOT NULL) OR (phone IS NOT NULL))),
    CONSTRAINT client_owner_invites_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'claimed'::text, 'confirmed'::text, 'rejected'::text, 'revoked'::text])))
);
CREATE TABLE IF NOT EXISTS public.company_doc_folders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT company_doc_folders_name_check CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 80)))
);
CREATE TABLE IF NOT EXISTS public.company_duty_items (
    company_id text NOT NULL,
    item_key text NOT NULL,
    status text NOT NULL,
    valid_until date,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT company_duty_items_status_check CHECK ((status = ANY (ARRAY['have'::text, 'na'::text])))
);
CREATE TABLE IF NOT EXISTS public.company_duty_profile (
    company_id text NOT NULL,
    industry text NOT NULL,
    staff integer DEFAULT 0 NOT NULL,
    traits text[] DEFAULT '{}'::text[] NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT company_duty_profile_staff_check CHECK ((staff >= 0))
);
CREATE TABLE IF NOT EXISTS public.company_files (
    path text NOT NULL,
    company_id text NOT NULL,
    bytes bigint DEFAULT 0 NOT NULL,
    mime_type text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT company_files_bytes_check CHECK ((bytes >= 0))
);
CREATE TABLE IF NOT EXISTS public.company_krs_watch (
    company_id text NOT NULL,
    krs text NOT NULL,
    snapshot jsonb NOT NULL,
    last_entry_no integer,
    last_entry_date date,
    checked_at timestamp with time zone DEFAULT now() NOT NULL,
    changed_at timestamp with time zone,
    last_changes jsonb DEFAULT '[]'::jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS public.company_obligations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    rule_code text NOT NULL,
    rule_version integer DEFAULT 1 NOT NULL,
    period text DEFAULT ''::text NOT NULL,
    stage text,
    trigger_date date,
    due_date date,
    recommended_date date,
    status text DEFAULT 'todo'::text NOT NULL,
    evidence_document_id text,
    evidence_note text,
    evidence_source text,
    not_applicable_reason text,
    done_at timestamp with time zone,
    done_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    title text,
    CONSTRAINT company_obligations_status_check CHECK ((status = ANY (ARRAY['todo'::text, 'reported'::text, 'proof'::text, 'confirmed'::text, 'not_applicable'::text, 'needs_review'::text])))
);
CREATE TABLE IF NOT EXISTS public.company_registry_changes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    source text NOT NULL,
    changes jsonb NOT NULL,
    important boolean DEFAULT false NOT NULL,
    detected_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT company_registry_changes_source_check CHECK ((source = ANY (ARRAY['vat'::text, 'ceidg'::text, 'krs'::text])))
);
CREATE TABLE IF NOT EXISTS public.company_registry_state (
    company_id text NOT NULL,
    source text NOT NULL,
    nip text NOT NULL,
    snapshot jsonb NOT NULL,
    first_checked_at timestamp with time zone DEFAULT now() NOT NULL,
    checked_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT company_registry_state_source_check CHECK ((source = ANY (ARRAY['vat'::text, 'ceidg'::text])))
);
CREATE TABLE IF NOT EXISTS public.company_tax_form_years (
    company_id text NOT NULL,
    year integer NOT NULL,
    tax_form text NOT NULL,
    accounting_records text,
    ryczalt_rate numeric(5,2),
    note text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT company_tax_form_years_year_check CHECK (((year >= 2000) AND (year <= 2100)))
);
CREATE TABLE IF NOT EXISTS public.complaints (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    year integer NOT NULL,
    seq integer NOT NULL,
    number text NOT NULL,
    status text DEFAULT 'new'::text NOT NULL,
    basis text DEFAULT 'consumer'::text NOT NULL,
    product text NOT NULL,
    serial text,
    purchase_doc text,
    purchased_on date,
    guarantee_until date,
    description text,
    demand text,
    resolution text,
    amount numeric(12,2),
    decision_note text,
    notes text,
    supplier text,
    supplier_ref text,
    customer_name text,
    customer_phone text,
    customer_email text,
    customer_nip text,
    customer_address text,
    received_on date DEFAULT CURRENT_DATE NOT NULL,
    respond_by date,
    answered_on date,
    closed_on date,
    invoice_id uuid,
    service_order_id uuid,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT complaints_amount_check CHECK (((amount IS NULL) OR (amount >= (0)::numeric))),
    CONSTRAINT complaints_basis_check CHECK ((basis = ANY (ARRAY['consumer'::text, 'guarantee'::text, 'business'::text]))),
    CONSTRAINT complaints_demand_check CHECK (((demand IS NULL) OR (demand = ANY (ARRAY['repair'::text, 'replacement'::text, 'price_cut'::text, 'refund'::text])))),
    CONSTRAINT complaints_resolution_check CHECK (((resolution IS NULL) OR (resolution = ANY (ARRAY['repair'::text, 'replacement'::text, 'price_cut'::text, 'refund'::text])))),
    CONSTRAINT complaints_status_check CHECK ((status = ANY (ARRAY['new'::text, 'review'::text, 'supplier'::text, 'accepted'::text, 'rejected'::text, 'closed'::text])))
);
CREATE TABLE IF NOT EXISTS public.cron_heartbeats (
    job text NOT NULL,
    last_started_at timestamp with time zone,
    last_finished_at timestamp with time zone,
    last_duration_ms integer,
    last_status text,
    last_ok_at timestamp with time zone,
    last_error_at timestamp with time zone,
    last_error text,
    CONSTRAINT cron_heartbeats_error_check CHECK (((last_error IS NULL) OR (char_length(last_error) <= 1000))),
    CONSTRAINT cron_heartbeats_job_check CHECK (((char_length(job) >= 1) AND (char_length(job) <= 100))),
    CONSTRAINT cron_heartbeats_status_check CHECK (((last_status IS NULL) OR (last_status = ANY (ARRAY['ok'::text, 'error'::text]))))
);
CREATE TABLE IF NOT EXISTS public.czuwanie_dismissed (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    kind text NOT NULL,
    counterparty_key text NOT NULL,
    counterparty_name text,
    month text NOT NULL,
    reason text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT czuwanie_dismissed_kind_check CHECK ((kind = ANY (ARRAY['sale'::text, 'cost'::text]))),
    CONSTRAINT czuwanie_dismissed_month_check CHECK (((month = '*'::text) OR (month ~ '^\d{4}-(0[1-9]|1[0-2])$'::text)))
);
CREATE TABLE IF NOT EXISTS public.dashboard_layouts (
    user_id text NOT NULL,
    layout jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.data_migration_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    document_id uuid,
    file_name text NOT NULL,
    file_size bigint,
    kind_label text NOT NULL,
    item_key text,
    action_text text,
    source text DEFAULT 'rules'::text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT data_migration_files_source_check CHECK ((source = ANY (ARRAY['rules'::text, 'ai'::text, 'user'::text])))
);
CREATE TABLE IF NOT EXISTS public.data_migration_items (
    company_id text NOT NULL,
    item_key text NOT NULL,
    status text DEFAULT 'todo'::text NOT NULL,
    who text,
    note text,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT data_migration_items_status_check CHECK ((status = ANY (ARRAY['todo'::text, 'have'::text, 'asked'::text, 'na'::text]))),
    CONSTRAINT data_migration_items_who_check CHECK ((who = ANY (ARRAY['old_office'::text, 'us'::text])))
);
CREATE TABLE IF NOT EXISTS public.doc_reviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    source text NOT NULL,
    source_id text NOT NULL,
    label text NOT NULL,
    requested_by text NOT NULL,
    reviewer_id text NOT NULL,
    status text DEFAULT 'requested'::text NOT NULL,
    request_note text,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    decided_at timestamp with time zone,
    CONSTRAINT doc_reviews_status_check CHECK ((status = ANY (ARRAY['requested'::text, 'approved'::text, 'changes'::text, 'cancelled'::text])))
);
CREATE TABLE IF NOT EXISTS public.domain_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    type text NOT NULL,
    key text NOT NULL,
    company_id text,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    done_handlers text[] DEFAULT '{}'::text[] NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    processed_at timestamp with time zone,
    locked_until timestamp with time zone DEFAULT '1970-01-01 00:00:00+00'::timestamp with time zone NOT NULL
);
CREATE TABLE IF NOT EXISTS public.email_inbound_events (
    email_id text NOT NULL,
    payload jsonb,
    status text DEFAULT 'processing'::text NOT NULL,
    attempts integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT email_inbound_events_status_check CHECK ((status = ANY (ARRAY['processing'::text, 'done'::text, 'failed'::text])))
);
CREATE TABLE IF NOT EXISTS public.email_inbound_global_block (
    sender text NOT NULL,
    reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by text,
    expires_at timestamp with time zone,
    hits integer DEFAULT 0 NOT NULL
);
CREATE TABLE IF NOT EXISTS public.email_inbound_quarantine (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    email_id text NOT NULL,
    company_id text NOT NULL,
    token text,
    from_email text,
    subject text,
    message_id text,
    reasons text[] DEFAULT '{}'::text[] NOT NULL,
    auth text,
    body_text text,
    attachment_list jsonb,
    status text DEFAULT 'pending'::text NOT NULL,
    decided_at timestamp with time zone,
    decided_by text,
    CONSTRAINT email_inbound_quarantine_status_chk CHECK ((status = ANY (ARRAY['pending'::text, 'released'::text, 'rejected'::text])))
);
CREATE TABLE IF NOT EXISTS public.email_inbound_rejected (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    email_id text,
    from_email text,
    from_domain text,
    recipient text,
    reason text NOT NULL,
    subject text,
    company_id text,
    detail text
);
CREATE TABLE IF NOT EXISTS public.employee_sport_cards (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    employee_id uuid,
    worker_id uuid,
    person_name text NOT NULL,
    provider text DEFAULT 'Multisport'::text NOT NULL,
    variant text,
    holder text DEFAULT 'employee'::text NOT NULL,
    holder_name text,
    card_number text,
    valid_from date NOT NULL,
    valid_to date,
    monthly_price numeric(10,2) DEFAULT 0 NOT NULL,
    employee_share numeric(10,2) DEFAULT 0 NOT NULL,
    funding text DEFAULT 'company'::text NOT NULL,
    notes text,
    created_by text,
    updated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT employee_sport_cards_dates_check CHECK (((valid_to IS NULL) OR (valid_to >= valid_from))),
    CONSTRAINT employee_sport_cards_employee_share_check CHECK ((employee_share >= (0)::numeric)),
    CONSTRAINT employee_sport_cards_funding_check CHECK ((funding = ANY (ARRAY['company'::text, 'zfss'::text, 'employee'::text]))),
    CONSTRAINT employee_sport_cards_holder_check CHECK ((holder = ANY (ARRAY['employee'::text, 'companion'::text, 'child'::text, 'senior'::text]))),
    CONSTRAINT employee_sport_cards_monthly_price_check CHECK ((monthly_price >= (0)::numeric)),
    CONSTRAINT employee_sport_cards_share_check CHECK ((employee_share <= monthly_price))
);
CREATE TABLE IF NOT EXISTS public.equipment_rentals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    year integer NOT NULL,
    seq integer NOT NULL,
    number text NOT NULL,
    status text DEFAULT 'reserved'::text NOT NULL,
    date_from date NOT NULL,
    date_to date NOT NULL,
    issued_on date,
    returned_on date,
    day_count text DEFAULT 'each'::text NOT NULL,
    days integer,
    price_mode text DEFAULT 'net'::text NOT NULL,
    lines jsonb DEFAULT '[]'::jsonb NOT NULL,
    deposit numeric(12,2),
    deposit_returned numeric(12,2),
    condition_out text,
    condition_in text,
    terms text,
    notes text,
    customer_name text,
    customer_phone text,
    customer_email text,
    customer_nip text,
    customer_address text,
    customer_postal_code text,
    customer_city text,
    invoice_id uuid,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT equipment_rentals_dates CHECK ((date_to >= date_from)),
    CONSTRAINT equipment_rentals_day_count_check CHECK ((day_count = ANY (ARRAY['each'::text, 'night'::text]))),
    CONSTRAINT equipment_rentals_price_mode_check CHECK ((price_mode = ANY (ARRAY['net'::text, 'gross'::text]))),
    CONSTRAINT equipment_rentals_status_check CHECK ((status = ANY (ARRAY['reserved'::text, 'out'::text, 'returned'::text, 'cancelled'::text])))
);
CREATE TABLE IF NOT EXISTS public.fuel_card_transactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    card_id uuid,
    card_number text,
    tx_date date NOT NULL,
    tx_time text,
    registration text,
    driver text,
    product text,
    kind text DEFAULT 'fuel'::text NOT NULL,
    liters numeric(10,2),
    amount numeric(12,2),
    currency text DEFAULT 'UAH'::text NOT NULL,
    odometer integer,
    station text,
    receipt text,
    vehicle_id uuid,
    event_id uuid,
    event_own boolean DEFAULT false NOT NULL,
    import_id uuid NOT NULL,
    dedupe_key text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fuel_card_transactions_kind_check CHECK ((kind = ANY (ARRAY['fuel'::text, 'other'::text])))
);
CREATE TABLE IF NOT EXISTS public.fuel_cards (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    number text NOT NULL,
    provider text,
    vehicle_id uuid,
    driver text,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.gl_audit_log (
    id bigint NOT NULL,
    company_id text,
    table_name text NOT NULL,
    row_key text,
    parent_key text,
    op text NOT NULL,
    actor text NOT NULL,
    action text,
    old_data jsonb,
    new_data jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gl_audit_log_op_check CHECK ((op = ANY (ARRAY['INSERT'::text, 'UPDATE'::text, 'DELETE'::text])))
);
CREATE TABLE IF NOT EXISTS public.gl_jpk_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    kind text NOT NULL,
    year integer NOT NULL,
    purpose smallint DEFAULT 1 NOT NULL,
    file_name text NOT NULL,
    xml text NOT NULL,
    warnings jsonb,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gl_jpk_files_kind_check CHECK ((kind = ANY (ARRAY['kr_pd'::text, 'st_kr'::text]))),
    CONSTRAINT gl_jpk_files_purpose_check CHECK ((purpose = ANY (ARRAY[1, 2])))
);
CREATE TABLE IF NOT EXISTS public.gl_period_snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    period text NOT NULL,
    rows jsonb NOT NULL,
    totals jsonb,
    checks jsonb,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.gl_periods (
    company_id text NOT NULL,
    period text NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    closed_at timestamp with time zone,
    closed_by text,
    acknowledged jsonb,
    reopen_reason text,
    reopened_by text,
    reopened_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gl_periods_period_check CHECK ((period ~ '^\d{4}-(0[1-9]|1[0-2])$'::text)),
    CONSTRAINT gl_periods_status_check CHECK ((status = ANY (ARRAY['open'::text, 'closed'::text])))
);
CREATE TABLE IF NOT EXISTS public.gl_posting_rules (
    company_id text NOT NULL,
    kind text NOT NULL,
    match_key text NOT NULL,
    match_label text,
    account_number text NOT NULL,
    hits integer DEFAULT 1 NOT NULL,
    last_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gl_posting_rules_kind_check CHECK ((kind = ANY (ARRAY['purchase'::text, 'bank'::text])))
);
CREATE TABLE IF NOT EXISTS public.gl_prepayments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    doc_number text,
    cost_account text NOT NULL,
    rmk_account text DEFAULT '640'::text NOT NULL,
    amount numeric(15,2) NOT NULL,
    start_month text NOT NULL,
    months integer NOT NULL,
    transfer boolean DEFAULT true NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gl_prepayments_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT gl_prepayments_months_check CHECK (((months >= 1) AND (months <= 240))),
    CONSTRAINT gl_prepayments_start_month_check CHECK ((start_month ~ '^\d{4}-(0[1-9]|1[0-2])$'::text))
);
CREATE TABLE IF NOT EXISTS public.gl_statement_data (
    company_id text NOT NULL,
    year integer NOT NULL,
    statement jsonb,
    previous jsonb,
    krs jsonb,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gl_statement_data_year_check CHECK (((year >= 2000) AND (year <= 2100)))
);
CREATE TABLE IF NOT EXISTS public.infra_costs_daily (
    day date NOT NULL,
    provider text NOT NULL,
    service text NOT NULL,
    kind text DEFAULT 'run'::text NOT NULL,
    amount_usd numeric(14,6) DEFAULT 0 NOT NULL,
    quantity numeric,
    details jsonb,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT infra_costs_daily_kind_check CHECK ((kind = ANY (ARRAY['run'::text, 'fixed'::text, 'dev'::text])))
);
CREATE TABLE IF NOT EXISTS public.job_time_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    worker text NOT NULL,
    work_date date DEFAULT CURRENT_DATE NOT NULL,
    hours numeric(5,2) NOT NULL,
    description text,
    project_id uuid,
    service_order_id uuid,
    cost_rate numeric(10,2),
    bill_rate numeric(10,2),
    invoice_id uuid,
    service_line_id uuid,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT job_time_entries_bill_rate_check CHECK (((bill_rate IS NULL) OR (bill_rate >= (0)::numeric))),
    CONSTRAINT job_time_entries_cost_rate_check CHECK (((cost_rate IS NULL) OR (cost_rate >= (0)::numeric))),
    CONSTRAINT job_time_entries_hours_check CHECK (((hours > (0)::numeric) AND (hours <= (24)::numeric))),
    CONSTRAINT job_time_entries_worker_check CHECK ((length(btrim(worker)) > 0))
);
CREATE TABLE IF NOT EXISTS public.ksef_office_user_prefs (
    user_id text NOT NULL,
    prefs jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.ksef_permission_snapshots (
    company_id text NOT NULL,
    groups jsonb DEFAULT '[]'::jsonb NOT NULL,
    fetched_at timestamp with time zone,
    fetched_by text,
    source text DEFAULT 'token'::text NOT NULL,
    auto_error text,
    auto_checked_at timestamp with time zone,
    CONSTRAINT ksef_permission_snapshots_source_check CHECK ((source = ANY (ARRAY['token'::text, 'login'::text, 'auto'::text])))
);
CREATE TABLE IF NOT EXISTS public.mail_account_companies (
    account_id uuid NOT NULL,
    company_id text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.mail_contacts (
    user_id text NOT NULL,
    email text NOT NULL,
    name text,
    sent_count integer DEFAULT 0 NOT NULL,
    received_count integer DEFAULT 0 NOT NULL,
    last_sent_at timestamp with time zone,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.mail_invitation_accounts (
    invitation_id uuid NOT NULL,
    account_id uuid NOT NULL,
    read_only boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.mail_templates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    company_id text,
    name text NOT NULL,
    subject text DEFAULT ''::text NOT NULL,
    body text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mail_templates_body_check CHECK ((char_length(body) <= 20000)),
    CONSTRAINT mail_templates_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 80))),
    CONSTRAINT mail_templates_subject_check CHECK ((char_length(subject) <= 300))
);
CREATE TABLE IF NOT EXISTS public.mailing_contacts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    email text NOT NULL,
    name text,
    city text,
    source text,
    note text,
    status text DEFAULT 'new'::text NOT NULL,
    consent_at timestamp with time zone,
    consent_text text,
    reply_folder text,
    reply_ref text,
    last_sent_at timestamp with time zone,
    claimed_at timestamp with time zone,
    at_own_risk_by text,
    last_error text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mailing_contacts_email_check CHECK ((email = lower(email))),
    CONSTRAINT mailing_contacts_status_check CHECK ((status = ANY (ARRAY['new'::text, 'queued'::text, 'asking'::text, 'asked'::text, 'agreed'::text, 'offering'::text, 'offered'::text, 'replied'::text, 'refused'::text, 'bounced'::text, 'failed'::text])))
);
CREATE TABLE IF NOT EXISTS public.mailing_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    contact_id uuid,
    email text NOT NULL,
    direction text NOT NULL,
    kind text NOT NULL,
    subject text,
    body text,
    status text DEFAULT 'sent'::text NOT NULL,
    error text,
    ext_ref text,
    at_own_risk boolean DEFAULT false NOT NULL,
    user_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mailing_messages_direction_check CHECK ((direction = ANY (ARRAY['out'::text, 'in'::text]))),
    CONSTRAINT mailing_messages_kind_check CHECK ((kind = ANY (ARRAY['ask'::text, 'offer'::text, 'yes'::text, 'no'::text, 'other'::text, 'auto'::text, 'bounce'::text]))),
    CONSTRAINT mailing_messages_status_check CHECK ((status = ANY (ARRAY['sending'::text, 'sent'::text, 'failed'::text, 'received'::text])))
);
CREATE TABLE IF NOT EXISTS public.mailing_settings (
    company_id text NOT NULL,
    active boolean DEFAULT false NOT NULL,
    account_id uuid,
    user_id text,
    daily_limit integer DEFAULT 20 NOT NULL,
    ask_template_id uuid,
    offer_template_id uuid,
    inbox_checked_at timestamp with time zone,
    last_run_at timestamp with time zone,
    last_error text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mailing_settings_daily_limit_check CHECK (((daily_limit >= 1) AND (daily_limit <= 50)))
);
CREATE TABLE IF NOT EXISTS public.mailing_templates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    kind text NOT NULL,
    name text NOT NULL,
    subject text NOT NULL,
    body text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mailing_templates_body_check CHECK (((char_length(body) >= 1) AND (char_length(body) <= 10000))),
    CONSTRAINT mailing_templates_kind_check CHECK ((kind = ANY (ARRAY['ask'::text, 'offer'::text]))),
    CONSTRAINT mailing_templates_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 120))),
    CONSTRAINT mailing_templates_subject_check CHECK (((char_length(subject) >= 1) AND (char_length(subject) <= 200)))
);
CREATE TABLE IF NOT EXISTS public.misk_backup_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    source text NOT NULL,
    tier text NOT NULL,
    size_bytes bigint NOT NULL,
    duration_s integer NOT NULL,
    copies integer NOT NULL,
    last_migration text,
    finished_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.misk_company_addons (
    company_id text NOT NULL,
    module_key text NOT NULL,
    started_at date DEFAULT CURRENT_DATE NOT NULL,
    trial_until date NOT NULL,
    reminded_at date,
    accepted_at timestamp with time zone,
    accepted_by text,
    paid_from date,
    ended_at date,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT misk_company_addons_paid_check CHECK (((paid_from IS NULL) OR (accepted_at IS NOT NULL)))
);
CREATE TABLE IF NOT EXISTS public.misk_company_package_history (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    change jsonb NOT NULL,
    changed_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.misk_company_packages (
    company_id text NOT NULL,
    package_code text NOT NULL,
    price_override numeric(10,2),
    discount_pct numeric(5,2) DEFAULT 0 NOT NULL,
    billing_period text DEFAULT 'month'::text NOT NULL,
    office_pays boolean DEFAULT false NOT NULL,
    since date DEFAULT CURRENT_DATE NOT NULL,
    note text,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT misk_company_packages_pct_check CHECK (((discount_pct >= (0)::numeric) AND (discount_pct <= (100)::numeric))),
    CONSTRAINT misk_company_packages_period_check CHECK ((billing_period = ANY (ARRAY['month'::text, 'year'::text]))),
    CONSTRAINT misk_company_packages_price_check CHECK (((price_override IS NULL) OR (price_override >= (0)::numeric)))
);
CREATE TABLE IF NOT EXISTS public.misk_company_promotions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    code text NOT NULL,
    free_until date,
    discount_pct numeric(5,2) DEFAULT 0 NOT NULL,
    discount_until date,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT misk_company_promotions_pct_check CHECK (((discount_pct >= (0)::numeric) AND (discount_pct <= (100)::numeric)))
);
CREATE TABLE IF NOT EXISTS public.misk_infra_samples (
    id bigint NOT NULL,
    project text NOT NULL,
    measured_at timestamp with time zone DEFAULT now() NOT NULL,
    metrics_ok boolean DEFAULT false NOT NULL,
    error text,
    db_bytes bigint,
    disk_total_bytes bigint,
    disk_avail_bytes bigint,
    mem_total_bytes bigint,
    mem_avail_bytes bigint,
    cpu_count integer,
    cpu_busy_seconds double precision,
    cpu_total_seconds double precision,
    cpu_pct numeric(6,2),
    load1 numeric(8,2),
    load5 numeric(8,2),
    load15 numeric(8,2),
    connections integer,
    max_connections integer,
    ping_ms integer
);
CREATE TABLE IF NOT EXISTS public.misk_jobs (
    kind text NOT NULL,
    key text NOT NULL,
    company_id text,
    due_at timestamp with time zone DEFAULT now() NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    lease_token uuid,
    lease_until timestamp with time zone,
    done_at timestamp with time zone,
    dead boolean DEFAULT false NOT NULL,
    last_error text,
    last_ok_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.misk_office_promotions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    code text DEFAULT 'biuro-start-2027'::text NOT NULL,
    registered_at timestamp with time zone NOT NULL,
    promo_pct numeric(5,2) NOT NULL,
    promo_until date NOT NULL,
    target_pct numeric(5,2) NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT misk_office_promotions_pct_check CHECK (((promo_pct >= (0)::numeric) AND (promo_pct <= (100)::numeric) AND (target_pct >= (0)::numeric) AND (target_pct <= (100)::numeric)))
);
CREATE TABLE IF NOT EXISTS public.misk_outside_accounting_invoices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    purchase_id uuid NOT NULL,
    company_id text NOT NULL,
    seller_nip text,
    seller_name text,
    invoice_number text,
    issue_date date,
    net_pln numeric(15,2),
    matched text NOT NULL,
    seller_office_id text,
    status text DEFAULT 'new'::text NOT NULL,
    note text,
    detected_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT misk_outside_accounting_status_check CHECK ((status = ANY (ARRAY['new'::text, 'explained'::text, 'ignored'::text])))
);
CREATE TABLE IF NOT EXISTS public.misk_package_invoices (
    company_id text NOT NULL,
    month text NOT NULL,
    invoice_id uuid,
    amount_net numeric(10,2) DEFAULT 0 NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    package_code text,
    billing_period text,
    period_from date,
    period_to date,
    snapshot jsonb,
    CONSTRAINT misk_package_invoices_month_check CHECK ((month ~ '^\d{4}-\d{2}$'::text))
);
CREATE TABLE IF NOT EXISTS public.misk_package_prices (
    package_code text NOT NULL,
    valid_from date NOT NULL,
    name text NOT NULL,
    price_net numeric(10,2) NOT NULL,
    yearly_months numeric(4,1) DEFAULT 10 NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT misk_package_prices_price_net_check CHECK ((price_net >= (0)::numeric)),
    CONSTRAINT misk_package_prices_valid_from_check CHECK ((EXTRACT(day FROM valid_from) = (1)::numeric)),
    CONSTRAINT misk_package_prices_yearly_months_check CHECK (((yearly_months > (0)::numeric) AND (yearly_months <= (12)::numeric)))
);
CREATE TABLE IF NOT EXISTS public.misk_packages (
    code text NOT NULL,
    name text NOT NULL,
    price_net numeric(10,2) DEFAULT 0 NOT NULL,
    yearly_months numeric(4,1) DEFAULT 10 NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    description text,
    active boolean DEFAULT true NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    included_gb numeric(10,2) DEFAULT 1 NOT NULL,
    included_wa integer DEFAULT 10 NOT NULL,
    included_questions integer DEFAULT 5 NOT NULL,
    included_docs integer DEFAULT 20 NOT NULL,
    included_photos integer DEFAULT 50 NOT NULL,
    CONSTRAINT misk_packages_included_docs_check CHECK ((included_docs >= 0)),
    CONSTRAINT misk_packages_included_gb_check CHECK ((included_gb >= (0)::numeric)),
    CONSTRAINT misk_packages_included_photos_check CHECK ((included_photos >= 0)),
    CONSTRAINT misk_packages_included_questions_check CHECK ((included_questions >= 0)),
    CONSTRAINT misk_packages_included_wa_check CHECK ((included_wa >= 0)),
    CONSTRAINT misk_packages_price_check CHECK ((price_net >= (0)::numeric)),
    CONSTRAINT misk_packages_yearly_check CHECK (((yearly_months > (0)::numeric) AND (yearly_months <= (12)::numeric)))
);
CREATE TABLE IF NOT EXISTS public.misk_sent_mail (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    user_id text,
    to_emails text[] DEFAULT '{}'::text[] NOT NULL,
    subject text DEFAULT ''::text NOT NULL,
    body text DEFAULT ''::text NOT NULL,
    provider_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT misk_sent_mail_body_check CHECK ((char_length(body) <= 20000)),
    CONSTRAINT misk_sent_mail_subject_check CHECK ((char_length(subject) <= 300))
);
CREATE TABLE IF NOT EXISTS public.misk_service_operators (
    user_id text NOT NULL,
    added_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.misk_speed_samples (
    id bigint NOT NULL,
    kind text NOT NULL,
    ms integer NOT NULL,
    ok boolean DEFAULT true NOT NULL,
    detail jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.miska_pending_writes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    company_id text NOT NULL,
    channel text DEFAULT 'app'::text NOT NULL,
    tool text NOT NULL,
    args jsonb DEFAULT '{}'::jsonb NOT NULL,
    question text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    result text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '00:30:00'::interval) NOT NULL,
    decided_at timestamp with time zone,
    CONSTRAINT miska_pending_writes_channel_check CHECK ((channel = ANY (ARRAY['app'::text, 'whatsapp'::text]))),
    CONSTRAINT miska_pending_writes_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'running'::text, 'done'::text, 'failed'::text, 'cancelled'::text])))
);
CREATE TABLE IF NOT EXISTS public.missing_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    month text NOT NULL,
    kind text DEFAULT 'cost_invoice'::text NOT NULL,
    description text NOT NULL,
    amount numeric(15,2),
    op_date date,
    counterparty text,
    bank_tx_id uuid,
    status text DEFAULT 'open'::text NOT NULL,
    client_note text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    sent_at timestamp with time zone,
    resolved_by text,
    resolved_at timestamp with time zone,
    CONSTRAINT missing_requests_kind_check CHECK ((kind = ANY (ARRAY['cost_invoice'::text, 'sales_invoice'::text, 'bank_statement'::text, 'other'::text]))),
    CONSTRAINT missing_requests_month_check CHECK ((month ~ '^\d{4}-(0[1-9]|1[0-2])$'::text)),
    CONSTRAINT missing_requests_status_check CHECK ((status = ANY (ARRAY['open'::text, 'delivered'::text, 'not_needed'::text, 'cancelled'::text])))
);
CREATE TABLE IF NOT EXISTS public.module_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    user_id text NOT NULL,
    module_key text NOT NULL,
    note text,
    status text DEFAULT 'pending'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    decided_at timestamp with time zone,
    decided_by text,
    CONSTRAINT module_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'declined'::text, 'cancelled'::text])))
);
CREATE TABLE IF NOT EXISTS public.nonconformities (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    number text NOT NULL,
    number_seq integer NOT NULL,
    number_year integer NOT NULL,
    kind text DEFAULT 'internal'::text NOT NULL,
    title text NOT NULL,
    description text,
    party_name text,
    product_unit_id uuid,
    project_id uuid,
    purchase_order_id uuid,
    severity text DEFAULT 'medium'::text NOT NULL,
    detected_on date DEFAULT CURRENT_DATE NOT NULL,
    detected_by text,
    root_cause text,
    correction text,
    corrective_action text,
    responsible text,
    due_date date,
    cost numeric(14,2),
    status text DEFAULT 'open'::text NOT NULL,
    closed_at date,
    photos jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT nonconformities_kind_check CHECK ((kind = ANY (ARRAY['internal'::text, 'supplier'::text, 'customer'::text, 'transport'::text]))),
    CONSTRAINT nonconformities_severity_check CHECK ((severity = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text]))),
    CONSTRAINT nonconformities_status_check CHECK ((status = ANY (ARRAY['open'::text, 'in_progress'::text, 'to_verify'::text, 'closed'::text]))),
    CONSTRAINT nonconformities_title_check CHECK (((char_length(btrim(title)) >= 1) AND (char_length(btrim(title)) <= 200)))
);
CREATE TABLE IF NOT EXISTS public.obligation_alerts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    obligation_id uuid NOT NULL,
    company_id text NOT NULL,
    step text NOT NULL,
    due_date date,
    escalated boolean DEFAULT false NOT NULL,
    channels jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.office_broadcast_targets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    broadcast_id uuid NOT NULL,
    company_id text NOT NULL,
    subject_key text NOT NULL,
    thread_id uuid,
    recipient_count integer DEFAULT 0 NOT NULL,
    email_count integer DEFAULT 0 NOT NULL,
    status text NOT NULL,
    error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT office_broadcast_targets_status_check CHECK ((status = ANY (ARRAY['sent'::text, 'skipped_duplicate'::text, 'no_recipients'::text, 'failed'::text])))
);
CREATE TABLE IF NOT EXISTS public.office_broadcast_templates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_user_id text NOT NULL,
    name text NOT NULL,
    subject text NOT NULL,
    body text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT office_broadcast_templates_body_check CHECK (((char_length(body) >= 1) AND (char_length(body) <= 10000))),
    CONSTRAINT office_broadcast_templates_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 120))),
    CONSTRAINT office_broadcast_templates_subject_check CHECK (((char_length(subject) >= 1) AND (char_length(subject) <= 200)))
);
CREATE TABLE IF NOT EXISTS public.office_broadcasts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    sender_user_id text NOT NULL,
    subject text NOT NULL,
    subject_key text NOT NULL,
    body text NOT NULL,
    roles text[] DEFAULT '{}'::text[] NOT NULL,
    send_email boolean DEFAULT false NOT NULL,
    company_count integer DEFAULT 0 NOT NULL,
    recipient_count integer DEFAULT 0 NOT NULL,
    email_count integer DEFAULT 0 NOT NULL,
    skipped_count integer DEFAULT 0 NOT NULL,
    attachment_count integer DEFAULT 0 NOT NULL,
    status text DEFAULT 'sending'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    CONSTRAINT office_broadcasts_status_check CHECK ((status = ANY (ARRAY['sending'::text, 'sent'::text, 'partial'::text, 'failed'::text])))
);
CREATE TABLE IF NOT EXISTS public.office_invoice_specs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    recurring_id uuid,
    run_date date NOT NULL,
    company_id text NOT NULL,
    client_id text NOT NULL,
    months text[] NOT NULL,
    invoice_id uuid,
    hash text NOT NULL,
    net numeric(15,2) NOT NULL,
    vat numeric(15,2) NOT NULL,
    gross numeric(15,2) NOT NULL,
    snapshot jsonb NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.office_price_versions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    recurring_id uuid,
    company_id text NOT NULL,
    client_id text NOT NULL,
    version integer NOT NULL,
    price_mode text NOT NULL,
    items jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT office_price_versions_price_mode_check CHECK ((price_mode = ANY (ARRAY['net'::text, 'gross'::text]))),
    CONSTRAINT office_price_versions_version_check CHECK ((version > 0))
);
CREATE TABLE IF NOT EXISTS public.office_substitutions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    from_user_id text NOT NULL,
    to_user_id text NOT NULL,
    date_from date NOT NULL,
    date_to date NOT NULL,
    note text,
    created_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    cancelled_at timestamp with time zone,
    CONSTRAINT office_substitutions_dates_check CHECK ((date_to >= date_from)),
    CONSTRAINT office_substitutions_people_check CHECK ((from_user_id <> to_user_id))
);
CREATE TABLE IF NOT EXISTS public.office_tasks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text,
    title text NOT NULL,
    due_date date,
    assignee_id text,
    created_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    done_at timestamp with time zone,
    done_by text,
    CONSTRAINT office_tasks_title_check CHECK (((char_length(title) >= 1) AND (char_length(title) <= 300)))
);
CREATE TABLE IF NOT EXISTS public.office_time_approvals (
    office_id text NOT NULL,
    company_id text NOT NULL,
    month text NOT NULL,
    minutes integer NOT NULL,
    tracked_minutes integer NOT NULL,
    approved_by text,
    approved_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT office_time_approvals_check CHECK ((minutes <= tracked_minutes)),
    CONSTRAINT office_time_approvals_minutes_check CHECK ((minutes >= 0)),
    CONSTRAINT office_time_approvals_month_check CHECK ((month ~ '^\d{4}-(0[1-9]|1[0-2])$'::text))
);
CREATE TABLE IF NOT EXISTS public.office_time_segments (
    user_id text NOT NULL,
    id uuid NOT NULL,
    company_id text NOT NULL,
    office_key text DEFAULT ''::text NOT NULL,
    started_at timestamp with time zone NOT NULL,
    ended_at timestamp with time zone NOT NULL,
    seconds integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT office_time_segments_check CHECK (((ended_at > started_at) AND (ended_at <= (started_at + '01:00:00'::interval)))),
    CONSTRAINT office_time_segments_seconds_check CHECK ((seconds >= 0))
);
CREATE TABLE IF NOT EXISTS public.payu_reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    source text DEFAULT 'upload'::text NOT NULL,
    file_name text,
    payu_report_id text,
    rows_total integer DEFAULT 0 NOT NULL,
    rows_new integer DEFAULT 0 NOT NULL,
    matched_count integer DEFAULT 0 NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT payu_reports_source_check CHECK ((source = ANY (ARRAY['upload'::text, 'api'::text])))
);
CREATE TABLE IF NOT EXISTS public.payu_settings (
    company_id text NOT NULL,
    pos_id text,
    md5_key_enc text,
    notify_token text NOT NULL,
    last_report_at timestamp with time zone,
    last_error text,
    updated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.payu_transactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    report_id uuid,
    dedupe_key text NOT NULL,
    kind text NOT NULL,
    op_type text,
    op_date date NOT NULL,
    op_time text,
    amount numeric(15,2) NOT NULL,
    currency text DEFAULT 'UAH'::text NOT NULL,
    commission numeric(15,2),
    commission_currency text,
    trans_id text,
    order_id text,
    payu_order_id text,
    session_id text,
    description text,
    description2 text,
    payment_type text,
    buyer_name text,
    buyer_email text,
    buyer_phone text,
    buyer_address text,
    payout_id text,
    pos_id text,
    status text DEFAULT 'new'::text NOT NULL,
    invoice_source text,
    invoice_id uuid,
    invoice_number text,
    payment_id uuid,
    bank_transaction_id uuid,
    matched_by text,
    matched_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT payu_transactions_invoice_source_check CHECK ((invoice_source = ANY (ARRAY['app'::text, 'ksef'::text, 'archive'::text]))),
    CONSTRAINT payu_transactions_kind_check CHECK ((kind = ANY (ARRAY['payment'::text, 'refund'::text, 'payout'::text, 'commission'::text, 'other'::text]))),
    CONSTRAINT payu_transactions_status_check CHECK ((status = ANY (ARRAY['new'::text, 'matched'::text, 'ignored'::text])))
);
CREATE TABLE IF NOT EXISTS public.product_faq (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    base_id text,
    category text NOT NULL,
    question text NOT NULL,
    answer text NOT NULL,
    hidden boolean DEFAULT false NOT NULL,
    updated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT product_faq_answer_check CHECK (((char_length(answer) >= 5) AND (char_length(answer) <= 3000))),
    CONSTRAINT product_faq_base_id_check CHECK ((base_id ~ '^[a-z0-9-]{2,60}$'::text)),
    CONSTRAINT product_faq_category_check CHECK ((category ~ '^[a-z-]{2,30}$'::text)),
    CONSTRAINT product_faq_question_check CHECK (((char_length(question) >= 5) AND (char_length(question) <= 300)))
);
CREATE TABLE IF NOT EXISTS public.product_unit_materials (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    unit_id uuid NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    batch_number text,
    certificate text,
    supplier_name text,
    quantity text,
    purchase_invoice_id uuid,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT product_unit_materials_name_check CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 200)))
);
CREATE TABLE IF NOT EXISTS public.product_unit_steps (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    unit_id uuid NOT NULL,
    company_id text NOT NULL,
    kind text DEFAULT 'step'::text NOT NULL,
    name text NOT NULL,
    person text,
    done_on date,
    result text,
    document_ref text,
    notes text,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT product_unit_steps_kind_check CHECK ((kind = ANY (ARRAY['step'::text, 'check'::text]))),
    CONSTRAINT product_unit_steps_name_check CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 200))),
    CONSTRAINT product_unit_steps_result_check CHECK (((result IS NULL) OR (result = ANY (ARRAY['ok'::text, 'not_ok'::text]))))
);
CREATE TABLE IF NOT EXISTS public.product_units (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    serial_number text NOT NULL,
    product_name text NOT NULL,
    product_id uuid,
    project_id uuid,
    order_ref text,
    buyer_name text,
    status text DEFAULT 'in_production'::text NOT NULL,
    produced_at date,
    shipped_at date,
    warranty_months integer,
    parameters jsonb DEFAULT '[]'::jsonb NOT NULL,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT product_units_product_name_check CHECK (((char_length(btrim(product_name)) >= 1) AND (char_length(btrim(product_name)) <= 200))),
    CONSTRAINT product_units_serial_number_check CHECK (((char_length(btrim(serial_number)) >= 1) AND (char_length(btrim(serial_number)) <= 80))),
    CONSTRAINT product_units_status_check CHECK ((status = ANY (ARRAY['in_production'::text, 'quality_check'::text, 'ready'::text, 'shipped'::text, 'in_service'::text, 'scrapped'::text]))),
    CONSTRAINT product_units_warranty_months_check CHECK (((warranty_months IS NULL) OR ((warranty_months >= 0) AND (warranty_months <= 600))))
);
CREATE TABLE IF NOT EXISTS public.project_service_costs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    service_id uuid NOT NULL,
    month date NOT NULL,
    amount numeric(15,2) DEFAULT 0 NOT NULL,
    currency text DEFAULT 'UAH'::text NOT NULL,
    fx_rate numeric(15,6),
    usage_quantity numeric(20,2),
    usage_unit text,
    note text,
    source text DEFAULT 'manual'::text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_service_costs_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT project_service_costs_month_check CHECK ((EXTRACT(day FROM month) = (1)::numeric)),
    CONSTRAINT project_service_costs_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'fixed'::text, 'auto'::text])))
);
CREATE TABLE IF NOT EXISTS public.project_service_invoices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    service_id uuid NOT NULL,
    month date NOT NULL,
    invoice_id uuid NOT NULL,
    company_id text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_service_invoices_month_check CHECK ((EXTRACT(day FROM month) = (1)::numeric))
);
CREATE TABLE IF NOT EXISTS public.project_service_secrets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    service_id uuid NOT NULL,
    label text NOT NULL,
    value_enc text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_shown_at timestamp with time zone,
    last_shown_by text,
    CONSTRAINT project_service_secrets_label_check CHECK ((length(btrim(label)) > 0))
);
CREATE TABLE IF NOT EXISTS public.project_services (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    project_id uuid NOT NULL,
    provider text DEFAULT 'other'::text NOT NULL,
    name text NOT NULL,
    category text DEFAULT 'other'::text NOT NULL,
    panel_url text,
    account_login text,
    notes text,
    status text DEFAULT 'active'::text NOT NULL,
    cost_mode text DEFAULT 'manual'::text NOT NULL,
    fixed_amount numeric(15,2),
    fixed_period text DEFAULT 'month'::text NOT NULL,
    fixed_since date,
    currency text DEFAULT 'UAH'::text NOT NULL,
    renewal_date date,
    config jsonb DEFAULT '{}'::jsonb NOT NULL,
    api_key_enc text,
    api_key_hint text,
    last_sync_at timestamp with time zone,
    last_sync_error text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_services_category_check CHECK ((category = ANY (ARRAY['domain'::text, 'hosting'::text, 'database'::text, 'code'::text, 'ai'::text, 'messaging'::text, 'tools'::text, 'other'::text]))),
    CONSTRAINT project_services_cost_mode_check CHECK ((cost_mode = ANY (ARRAY['manual'::text, 'fixed'::text, 'auto'::text]))),
    CONSTRAINT project_services_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT project_services_fixed_amount_check CHECK (((fixed_amount IS NULL) OR (fixed_amount >= (0)::numeric))),
    CONSTRAINT project_services_fixed_period_check CHECK ((fixed_period = ANY (ARRAY['month'::text, 'year'::text]))),
    CONSTRAINT project_services_name_check CHECK ((length(btrim(name)) > 0)),
    CONSTRAINT project_services_status_check CHECK ((status = ANY (ARRAY['active'::text, 'ended'::text])))
);
CREATE TABLE IF NOT EXISTS public.purchase_order_settings (
    company_id text NOT NULL,
    levels jsonb DEFAULT '[]'::jsonb NOT NULL,
    cost_centers jsonb DEFAULT '[]'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.purchase_orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    number text NOT NULL,
    number_seq integer NOT NULL,
    number_year integer NOT NULL,
    supplier_name text NOT NULL,
    supplier_nip text,
    project_id uuid,
    cost_center text,
    lines jsonb DEFAULT '[]'::jsonb NOT NULL,
    net_total numeric(14,2) DEFAULT 0 NOT NULL,
    currency text DEFAULT 'UAH'::text NOT NULL,
    needed_by date,
    required_documents text,
    notes text,
    status text DEFAULT 'draft'::text NOT NULL,
    approval_level text,
    requested_by text,
    requested_by_name text,
    approved_by text,
    approved_by_name text,
    approved_at timestamp with time zone,
    reject_reason text,
    ordered_at date,
    delivered_at date,
    delivery_note_id uuid,
    delivery_note_number text,
    invoice_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT purchase_orders_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'to_approve'::text, 'approved'::text, 'rejected'::text, 'ordered'::text, 'delivered'::text, 'closed'::text, 'cancelled'::text]))),
    CONSTRAINT purchase_orders_supplier_name_check CHECK (((char_length(btrim(supplier_name)) >= 1) AND (char_length(btrim(supplier_name)) <= 200)))
);
CREATE TABLE IF NOT EXISTS public.recipe_sales (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    sale_date date NOT NULL,
    lines jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    request_key text
);
CREATE TABLE IF NOT EXISTS public.recipes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    category text,
    yield_qty numeric(12,4) DEFAULT 1 NOT NULL,
    yield_unit text DEFAULT 'porcja'::text NOT NULL,
    sale_price numeric(12,2),
    vat_rate text DEFAULT '20'::text NOT NULL,
    target numeric(5,2) DEFAULT 30 NOT NULL,
    ingredients jsonb DEFAULT '[]'::jsonb NOT NULL,
    notes text,
    active boolean DEFAULT true NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT recipes_yield_qty_check CHECK ((yield_qty > (0)::numeric))
);
CREATE TABLE IF NOT EXISTS public.recurring_invoice_periods (
    recurring_id uuid NOT NULL,
    run_date date NOT NULL,
    company_id text NOT NULL,
    status text NOT NULL,
    months text[] DEFAULT '{}'::text[] NOT NULL,
    invoice_id uuid,
    details jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT recurring_invoice_periods_status_check CHECK ((status = ANY (ARRAY['invoiced'::text, 'skipped_zero'::text, 'conflict'::text, 'separate'::text, 'covered'::text])))
);
CREATE TABLE IF NOT EXISTS public.related_party_alerts (
    id bigint NOT NULL,
    company_id text NOT NULL,
    key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.related_party_checks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    nip text NOT NULL,
    name text NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    source text DEFAULT 'start'::text NOT NULL,
    reasons jsonb DEFAULT '[]'::jsonb NOT NULL,
    turnover numeric(15,2),
    asked_at timestamp with time zone,
    ask_after date,
    answered_by text,
    answered_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT related_party_checks_nip_check CHECK ((nip ~ '^[0-9A-Z]{4,20}$'::text)),
    CONSTRAINT related_party_checks_source_check CHECK ((source = ANY (ARRAY['start'::text, 'volume'::text]))),
    CONSTRAINT related_party_checks_status_check CHECK ((status = ANY (ARRAY['checked'::text, 'open'::text, 'later'::text, 'related'::text, 'not_related'::text])))
);
CREATE TABLE IF NOT EXISTS public.related_party_state (
    company_id text NOT NULL,
    confirmed_at timestamp with time zone,
    confirmed_by text,
    snoozed_until date,
    scanned_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    id text GENERATED ALWAYS AS (company_id) STORED
);
CREATE TABLE IF NOT EXISTS public.rental_equipment (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    code text,
    qty integer DEFAULT 1 NOT NULL,
    daily_rate numeric(12,2),
    deposit numeric(12,2),
    replacement_value numeric(12,2),
    vat_rate text DEFAULT '20'::text NOT NULL,
    active boolean DEFAULT true NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT rental_equipment_qty_check CHECK ((qty > 0))
);
CREATE TABLE IF NOT EXISTS public.rental_months (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    tenancy_id uuid NOT NULL,
    month text NOT NULL,
    lines jsonb DEFAULT '[]'::jsonb NOT NULL,
    price_mode text DEFAULT 'net'::text NOT NULL,
    paid_on date,
    invoice_id uuid,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT rental_months_month_check CHECK ((month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'::text)),
    CONSTRAINT rental_months_price_mode_check CHECK ((price_mode = ANY (ARRAY['net'::text, 'gross'::text])))
);
CREATE TABLE IF NOT EXISTS public.rental_premises (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    address text,
    area numeric(10,2),
    notes text,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.rental_tenancies (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    premises_id uuid NOT NULL,
    tenant_name text NOT NULL,
    tenant_phone text,
    tenant_email text,
    tenant_nip text,
    tenant_address text,
    tenant_postal_code text,
    tenant_city text,
    date_from date NOT NULL,
    date_to date,
    rent numeric(12,2) NOT NULL,
    price_mode text DEFAULT 'net'::text NOT NULL,
    vat_rate text DEFAULT '20'::text NOT NULL,
    fees jsonb DEFAULT '[]'::jsonb NOT NULL,
    due_day integer DEFAULT 10 NOT NULL,
    deposit numeric(12,2),
    deposit_received_on date,
    deposit_returned numeric(12,2),
    deposit_returned_on date,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT rental_tenancies_dates CHECK (((date_to IS NULL) OR (date_to >= date_from))),
    CONSTRAINT rental_tenancies_due_day_check CHECK (((due_day >= 1) AND (due_day <= 31))),
    CONSTRAINT rental_tenancies_price_mode_check CHECK ((price_mode = ANY (ARRAY['net'::text, 'gross'::text])))
);
CREATE TABLE IF NOT EXISTS public.ryczalt_related_parties (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    counterparty_nip text,
    counterparty_name text NOT NULL,
    related boolean DEFAULT true NOT NULL,
    basis_code text NOT NULL,
    basis_note text,
    valid_from date NOT NULL,
    valid_to date,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    removed_at timestamp with time zone,
    removed_by text,
    tx_type text DEFAULT 'uslugi'::text NOT NULL,
    tax_haven boolean DEFAULT false NOT NULL,
    CONSTRAINT ryczalt_related_parties_basis_code_check CHECK ((basis_code = ANY (ARRAY['udzial_25'::text, 'kontrola_faktyczna'::text, 'malzonek_krewny'::text, 'wspolny_wplyw'::text, 'spolka_niebedaca_osoba_prawna'::text, 'zaklad_zagraniczny'::text, 'inne'::text]))),
    CONSTRAINT ryczalt_related_parties_dates_check CHECK (((valid_to IS NULL) OR (valid_to >= valid_from))),
    CONSTRAINT ryczalt_related_parties_nip_check CHECK (((counterparty_nip IS NULL) OR (counterparty_nip ~ '^[0-9A-Z]{4,20}$'::text))),
    CONSTRAINT ryczalt_related_parties_tx_type_check CHECK ((tx_type = ANY (ARRAY['uslugi'::text, 'towary'::text, 'inne'::text])))
);
CREATE TABLE IF NOT EXISTS public.ryczalt_related_party_history (
    id bigint NOT NULL,
    party_id uuid NOT NULL,
    company_id text NOT NULL,
    action text NOT NULL,
    before jsonb,
    after jsonb,
    changed_by text,
    changed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ryczalt_related_party_history_action_check CHECK ((action = ANY (ARRAY['dodano'::text, 'zmieniono'::text, 'usunieto'::text])))
);
CREATE TABLE IF NOT EXISTS public.service_order_lines (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    order_id uuid NOT NULL,
    kind text NOT NULL,
    name text NOT NULL,
    unit text DEFAULT 'szt.'::text NOT NULL,
    qty numeric(14,4) NOT NULL,
    unit_price numeric(12,2) DEFAULT 0 NOT NULL,
    vat_rate text DEFAULT '20'::text NOT NULL,
    item_id uuid,
    move_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT service_order_lines_kind_check CHECK ((kind = ANY (ARRAY['part'::text, 'labor'::text]))),
    CONSTRAINT service_order_lines_qty_check CHECK ((qty > (0)::numeric)),
    CONSTRAINT service_order_lines_unit_price_check CHECK ((unit_price >= (0)::numeric))
);
CREATE TABLE IF NOT EXISTS public.service_orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    year integer NOT NULL,
    seq integer NOT NULL,
    number text NOT NULL,
    status text DEFAULT 'received'::text NOT NULL,
    item_kind text DEFAULT 'vehicle'::text NOT NULL,
    item_name text NOT NULL,
    item_serial text,
    mileage integer,
    accessories text,
    problem text,
    diagnosis text,
    notes text,
    technician text,
    customer_name text,
    customer_phone text,
    customer_email text,
    customer_nip text,
    customer_address text,
    customer_postal_code text,
    customer_city text,
    received_on date DEFAULT CURRENT_DATE NOT NULL,
    due_on date,
    closed_on date,
    warranty_until date,
    price_mode text DEFAULT 'gross'::text NOT NULL,
    estimate numeric(12,2),
    approval text,
    approval_amount numeric(12,2),
    approval_at timestamp with time zone,
    public_token text NOT NULL,
    invoice_id uuid,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT service_orders_approval_check CHECK (((approval IS NULL) OR (approval = ANY (ARRAY['accepted'::text, 'rejected'::text])))),
    CONSTRAINT service_orders_estimate_check CHECK (((estimate IS NULL) OR (estimate >= (0)::numeric))),
    CONSTRAINT service_orders_item_kind_check CHECK ((item_kind = ANY (ARRAY['vehicle'::text, 'device'::text]))),
    CONSTRAINT service_orders_mileage_check CHECK (((mileage IS NULL) OR ((mileage >= 0) AND (mileage <= 5000000)))),
    CONSTRAINT service_orders_price_mode_check CHECK ((price_mode = ANY (ARRAY['net'::text, 'gross'::text]))),
    CONSTRAINT service_orders_status_check CHECK ((status = ANY (ARRAY['received'::text, 'diagnosis'::text, 'waiting_approval'::text, 'waiting_parts'::text, 'in_progress'::text, 'ready'::text, 'released'::text, 'cancelled'::text])))
);
CREATE TABLE IF NOT EXISTS public.service_pass_types (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    entries integer,
    valid_days integer,
    price numeric(12,2) DEFAULT 0 NOT NULL,
    vat_rate text DEFAULT '20'::text NOT NULL,
    active boolean DEFAULT true NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT service_pass_types_entries_check CHECK ((entries > 0)),
    CONSTRAINT service_pass_types_valid_days_check CHECK ((valid_days > 0))
);
CREATE TABLE IF NOT EXISTS public.service_passes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    year integer NOT NULL,
    seq integer NOT NULL,
    number text NOT NULL,
    type_id uuid,
    name text NOT NULL,
    entries integer,
    sold_on date NOT NULL,
    valid_from date NOT NULL,
    valid_to date,
    price numeric(12,2) DEFAULT 0 NOT NULL,
    vat_rate text DEFAULT '20'::text NOT NULL,
    paid_on date,
    cancelled boolean DEFAULT false NOT NULL,
    uses jsonb DEFAULT '[]'::jsonb NOT NULL,
    notes text,
    customer_name text NOT NULL,
    customer_phone text,
    customer_email text,
    customer_nip text,
    customer_address text,
    customer_postal_code text,
    customer_city text,
    invoice_id uuid,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT service_passes_entries_check CHECK ((entries > 0))
);
CREATE TABLE IF NOT EXISTS public.signup_sources (
    id bigint NOT NULL,
    user_id text NOT NULL,
    source text,
    details text,
    known_referrer_id text,
    program_code text,
    account_type text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT signup_sources_details_check CHECK (((details IS NULL) OR (char_length(details) <= 300)))
);
CREATE TABLE IF NOT EXISTS public.site_traffic_events (
    id bigint NOT NULL,
    day date NOT NULL,
    kind text NOT NULL,
    visitor text NOT NULL,
    path text,
    source text DEFAULT 'bezposrednie'::text NOT NULL,
    referrer_host text,
    campaign text,
    target text,
    device text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT site_traffic_events_campaign_check CHECK (((campaign IS NULL) OR (char_length(campaign) <= 100))),
    CONSTRAINT site_traffic_events_device_check CHECK (((device IS NULL) OR (device = ANY (ARRAY['telefon'::text, 'komputer'::text])))),
    CONSTRAINT site_traffic_events_kind_check CHECK ((kind = ANY (ARRAY['wejscie'::text, 'klik'::text, 'start'::text, 'rejestracja'::text]))),
    CONSTRAINT site_traffic_events_path_check CHECK (((path IS NULL) OR (char_length(path) <= 200))),
    CONSTRAINT site_traffic_events_referrer_host_check CHECK (((referrer_host IS NULL) OR (char_length(referrer_host) <= 100))),
    CONSTRAINT site_traffic_events_source_check CHECK ((char_length(source) <= 40)),
    CONSTRAINT site_traffic_events_target_check CHECK (((target IS NULL) OR (char_length(target) <= 100))),
    CONSTRAINT site_traffic_events_visitor_check CHECK ((char_length(visitor) <= 64))
);
CREATE TABLE IF NOT EXISTS public.superadmin_action_log (
    id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    actor_id text NOT NULL,
    preview_user_id text,
    company_id text,
    method text NOT NULL,
    path text NOT NULL,
    correlation_id text,
    CONSTRAINT superadmin_action_log_ids_check CHECK (((char_length(actor_id) <= 64) AND ((preview_user_id IS NULL) OR (char_length(preview_user_id) <= 64)) AND ((company_id IS NULL) OR (char_length(company_id) <= 64)) AND ((correlation_id IS NULL) OR (char_length(correlation_id) <= 64)))),
    CONSTRAINT superadmin_action_log_method_check CHECK ((method = ANY (ARRAY['POST'::text, 'PUT'::text, 'PATCH'::text, 'DELETE'::text]))),
    CONSTRAINT superadmin_action_log_path_check CHECK (((char_length(path) >= 1) AND (char_length(path) <= 300)))
);
CREATE TABLE IF NOT EXISTS public.tax_form_reviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    source text DEFAULT 'reczne'::text NOT NULL,
    year integer NOT NULL,
    current_form text NOT NULL,
    current_ryczalt_rate numeric(5,2),
    recommended_form text,
    recommended_label text,
    verdict text NOT NULL,
    current_total numeric(14,2),
    best_total numeric(14,2),
    savings numeric(14,2) DEFAULT 0 NOT NULL,
    revenue numeric(14,2),
    costs numeric(14,2),
    months_with_data integer,
    options jsonb DEFAULT '[]'::jsonb NOT NULL,
    ai_text text,
    status text DEFAULT 'nowa'::text NOT NULL,
    status_note text,
    status_by text,
    status_at timestamp with time zone,
    changed_to text,
    changed_at timestamp with time zone,
    outcome text,
    CONSTRAINT tax_form_reviews_outcome_check CHECK ((outcome = ANY (ARRAY['zgodnie'::text, 'inaczej'::text]))),
    CONSTRAINT tax_form_reviews_source_check CHECK ((source = ANY (ARRAY['reczne'::text, 'wszyscy'::text, 'miska'::text]))),
    CONSTRAINT tax_form_reviews_status_check CHECK ((status = ANY (ARRAY['nowa'::text, 'przekazana'::text, 'odrzucona'::text, 'zmieniona'::text, 'nieaktualna'::text]))),
    CONSTRAINT tax_form_reviews_verdict_check CHECK ((verdict = ANY (ARRAY['zmiana'::text, 'bez_zmian'::text, 'brak_formy'::text, 'brak_danych'::text]))),
    CONSTRAINT tax_form_reviews_year_check CHECK (((year >= 2000) AND (year <= 2100)))
);
CREATE TABLE IF NOT EXISTS public.tutorial_voice_clips (
    clip_id text NOT NULL,
    voice_key text,
    recorded_at timestamp with time zone,
    claimed_key text,
    claimed_at timestamp with time zone,
    lease_until timestamp with time zone
);
CREATE TABLE IF NOT EXISTS public.tutorial_voice_spend (
    day date NOT NULL,
    chars integer DEFAULT 0 NOT NULL,
    calls integer DEFAULT 0 NOT NULL
);
CREATE TABLE IF NOT EXISTS public.user_feature_prefs (
    user_id text NOT NULL,
    flag text NOT NULL,
    enabled boolean NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.user_nav_daily (
    id bigint NOT NULL,
    day date NOT NULL,
    user_id text NOT NULL,
    company_id text,
    from_path text NOT NULL,
    to_path text NOT NULL,
    via text DEFAULT 'inne'::text NOT NULL,
    device text DEFAULT 'komputer'::text NOT NULL,
    moves integer DEFAULT 0 NOT NULL,
    last_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.user_passkeys (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    credential_id text NOT NULL,
    public_key text NOT NULL,
    counter bigint DEFAULT 0 NOT NULL,
    transports text[],
    device_type text,
    backed_up boolean DEFAULT false NOT NULL,
    rp_id text NOT NULL,
    name text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_used_at timestamp with time zone
);
CREATE TABLE IF NOT EXISTS public.vat_bad_debts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    side text NOT NULL,
    source text NOT NULL,
    invoice_id uuid NOT NULL,
    stage text NOT NULL,
    period text NOT NULL,
    event_date date NOT NULL,
    net numeric(15,2) DEFAULT 0 NOT NULL,
    k jsonb NOT NULL,
    paid numeric(15,2) DEFAULT 0 NOT NULL,
    unpaid numeric(15,2) NOT NULL,
    currency text DEFAULT 'UAH'::text NOT NULL,
    doc jsonb NOT NULL,
    approved_by text,
    approved_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT vat_bad_debts_period_check CHECK ((period ~ '^\d{4}-(0[1-9]|1[0-2])$'::text)),
    CONSTRAINT vat_bad_debts_side_check CHECK ((side = ANY (ARRAY['sale'::text, 'purchase'::text]))),
    CONSTRAINT vat_bad_debts_source_check CHECK ((source = ANY (ARRAY['app'::text, 'ksef'::text]))),
    CONSTRAINT vat_bad_debts_stage_check CHECK ((stage = ANY (ARRAY['relief'::text, 'return'::text]))),
    CONSTRAINT vat_bad_debts_unpaid_check CHECK ((unpaid > (0)::numeric))
);
CREATE TABLE IF NOT EXISTS public.vehicle_history_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    vehicle_id uuid,
    kind text DEFAULT 'other'::text NOT NULL,
    performed_on date DEFAULT CURRENT_DATE NOT NULL,
    mileage integer,
    description text,
    products text,
    price numeric(12,2),
    invoice_number text,
    warranty_until date,
    next_visit_on date,
    current_stage text DEFAULT 'other'::text NOT NULL,
    source text DEFAULT 'app'::text NOT NULL,
    worker_id uuid,
    created_by text,
    created_by_name text,
    whatsapp_message_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT vehicle_history_entries_current_stage_check CHECK ((current_stage = ANY (ARRAY['before'::text, 'after'::text, 'damage'::text, 'document'::text, 'other'::text]))),
    CONSTRAINT vehicle_history_entries_kind_check CHECK ((kind = ANY (ARRAY['wash'::text, 'interior'::text, 'polish'::text, 'coating'::text, 'wrap'::text, 'tint'::text, 'underbody'::text, 'soundproof'::text, 'install'::text, 'repair'::text, 'inspection'::text, 'other'::text]))),
    CONSTRAINT vehicle_history_entries_mileage_check CHECK (((mileage IS NULL) OR ((mileage >= 0) AND (mileage <= 5000000)))),
    CONSTRAINT vehicle_history_entries_source_check CHECK ((source = ANY (ARRAY['app'::text, 'whatsapp'::text])))
);
CREATE TABLE IF NOT EXISTS public.vehicle_history_photos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    entry_id uuid NOT NULL,
    stage text DEFAULT 'other'::text NOT NULL,
    storage_path text NOT NULL,
    mime_type text NOT NULL,
    bytes integer,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT vehicle_history_photos_stage_check CHECK ((stage = ANY (ARRAY['before'::text, 'after'::text, 'damage'::text, 'document'::text, 'other'::text])))
);
CREATE TABLE IF NOT EXISTS public.vehicle_history_vehicles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    plate text NOT NULL,
    make text,
    model text,
    year integer,
    color text,
    vin text,
    customer_name text,
    customer_phone text,
    customer_email text,
    notes text,
    archived boolean DEFAULT false NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT vehicle_history_vehicles_year_check CHECK (((year IS NULL) OR ((year >= 1900) AND (year <= 2100))))
);
CREATE TABLE IF NOT EXISTS public.vehicle_history_workers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    phone text NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.whatsapp_webhook_claims (
    message_id text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    status text DEFAULT 'done'::text NOT NULL,
    payload jsonb,
    attempts integer DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- ===== Kolumny w istniejących tabelach =====
ALTER TABLE public.ai_assistant_usage
  ADD COLUMN IF NOT EXISTS cache_read_tokens integer,
  ADD COLUMN IF NOT EXISTS cache_write_tokens integer,
  ADD COLUMN IF NOT EXISTS cost_usd numeric(12,6);
ALTER TABLE public.ai_token_usage
  ADD COLUMN IF NOT EXISTS cost_usd numeric(12,6);
ALTER TABLE public.aml_persons
  ADD COLUMN IF NOT EXISTS office_key text NOT NULL;
ALTER TABLE public.aml_tx_reviews
  ADD COLUMN IF NOT EXISTS office_key text NOT NULL;
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS limit_settings jsonb DEFAULT '{}'::jsonb NOT NULL,
  ADD COLUMN IF NOT EXISTS tax_history_filled_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS is_platform boolean DEFAULT false NOT NULL,
  ADD COLUMN IF NOT EXISTS hidden_tabs text[] DEFAULT '{}'::text[] NOT NULL;
ALTER TABLE public.company_bank_accounts
  ADD COLUMN IF NOT EXISTS opening_balance numeric(14,2),
  ADD COLUMN IF NOT EXISTS opening_balance_date date,
  ADD COLUMN IF NOT EXISTS opening_balance_source text,
  ADD COLUMN IF NOT EXISTS statement_reminder boolean DEFAULT true NOT NULL;
ALTER TABLE public.company_cash_entries
  ADD COLUMN IF NOT EXISTS request_key text;
ALTER TABLE public.company_users
  ADD COLUMN IF NOT EXISTS hidden_modules text[] DEFAULT '{}'::text[] NOT NULL,
  ADD COLUMN IF NOT EXISTS hidden_tabs text[] DEFAULT '{}'::text[] NOT NULL,
  ADD COLUMN IF NOT EXISTS miska_proposals_off boolean DEFAULT false NOT NULL;
ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS folder_key text,
  ADD COLUMN IF NOT EXISTS company_contract_id uuid;
ALTER TABLE public.email_inbound_log
  ADD COLUMN IF NOT EXISTS resume_count integer DEFAULT 0 NOT NULL;
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS tax_office_code text,
  ADD COLUMN IF NOT EXISTS voluntary_sickness boolean DEFAULT true NOT NULL,
  ADD COLUMN IF NOT EXISTS request_key text;
ALTER TABLE public.employment_contracts
  ADD COLUMN IF NOT EXISTS employment_kind text,
  ADD COLUMN IF NOT EXISTS contract_date date,
  ADD COLUMN IF NOT EXISTS sign_place text,
  ADD COLUMN IF NOT EXISTS position text,
  ADD COLUMN IF NOT EXISTS work_time text,
  ADD COLUMN IF NOT EXISTS other_pay text,
  ADD COLUMN IF NOT EXISTS payment_method text DEFAULT 'transfer'::text NOT NULL,
  ADD COLUMN IF NOT EXISTS representative text,
  ADD COLUMN IF NOT EXISTS notes text;
ALTER TABLE public.fixed_assets
  ADD COLUMN IF NOT EXISTS book_method text,
  ADD COLUMN IF NOT EXISTS book_rate numeric(6,2),
  ADD COLUMN IF NOT EXISTS book_degressive_factor numeric(3,1),
  ADD COLUMN IF NOT EXISTS book_opening_depreciation numeric(15,2),
  ADD COLUMN IF NOT EXISTS acquisition_type text,
  ADD COLUMN IF NOT EXISTS disposal_type text,
  ADD COLUMN IF NOT EXISTS disposal_document text,
  ADD COLUMN IF NOT EXISTS disposal_ksef text;
ALTER TABLE public.gl_entries
  ADD COLUMN IF NOT EXISTS reversal_of uuid,
  ADD COLUMN IF NOT EXISTS hash text,
  ADD COLUMN IF NOT EXISTS prev_hash text,
  ADD COLUMN IF NOT EXISTS ai_confidence smallint,
  ADD COLUMN IF NOT EXISTS ai_reason text;
ALTER TABLE public.gl_fiscal_years
  ADD COLUMN IF NOT EXISTS reopen_reason text,
  ADD COLUMN IF NOT EXISTS reopened_by text,
  ADD COLUMN IF NOT EXISTS reopened_at timestamp with time zone;
ALTER TABLE public.kpir_overrides
  ADD COLUMN IF NOT EXISTS ryczalt_kind text,
  ADD COLUMN IF NOT EXISTS ryczalt_related boolean,
  ADD COLUMN IF NOT EXISTS ryczalt_subject text,
  ADD COLUMN IF NOT EXISTS ryczalt_revenue_date date;
ALTER TABLE public.ksef_imported_invoices
  ADD COLUMN IF NOT EXISTS wz_check jsonb,
  ADD COLUMN IF NOT EXISTS wz_status text,
  ADD COLUMN IF NOT EXISTS wz_approved_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS wz_approved_by text,
  ADD COLUMN IF NOT EXISTS pay_requested_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS pay_requested_by text,
  ADD COLUMN IF NOT EXISTS pay_requested_by_name text,
  ADD COLUMN IF NOT EXISTS pay_request_note text,
  ADD COLUMN IF NOT EXISTS gl_account text,
  ADD COLUMN IF NOT EXISTS client_question text,
  ADD COLUMN IF NOT EXISTS client_question_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS client_question_by text,
  ADD COLUMN IF NOT EXISTS client_answer text,
  ADD COLUMN IF NOT EXISTS client_answer_known boolean,
  ADD COLUMN IF NOT EXISTS client_answer_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS client_answer_by text,
  ADD COLUMN IF NOT EXISTS corrections_total numeric(15,2) DEFAULT 0 NOT NULL,
  ADD COLUMN IF NOT EXISTS not_mine_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS not_mine_by text,
  ADD COLUMN IF NOT EXISTS not_mine_by_name text,
  ADD COLUMN IF NOT EXISTS not_mine_reason text,
  ADD COLUMN IF NOT EXISTS not_mine_note text,
  ADD COLUMN IF NOT EXISTS not_mine_prev jsonb,
  ADD COLUMN IF NOT EXISTS not_mine_confirmed_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS not_mine_confirmed_by_name text,
  ADD COLUMN IF NOT EXISTS not_mine_seller_notified_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS not_mine_ksef_reported_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS own_check text,
  ADD COLUMN IF NOT EXISTS car_split jsonb;
ALTER TABLE public.mail_account_members
  ADD COLUMN IF NOT EXISTS read_only boolean DEFAULT false NOT NULL;
ALTER TABLE public.mf_submissions
  ADD COLUMN IF NOT EXISTS sent_xml text,
  ADD COLUMN IF NOT EXISTS user_id text;
ALTER TABLE public.miska_knowledge
  ADD COLUMN IF NOT EXISTS valid_from date,
  ADD COLUMN IF NOT EXISTS valid_to date,
  ADD COLUMN IF NOT EXISTS source text;
ALTER TABLE public.miska_reminders
  ADD COLUMN IF NOT EXISTS end_date date,
  ADD COLUMN IF NOT EXISTS all_day boolean DEFAULT false NOT NULL;
ALTER TABLE public.miska_user_prefs
  ADD COLUMN IF NOT EXISTS quiet_mode boolean DEFAULT false NOT NULL;
ALTER TABLE public.office_client_settings
  ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid() NOT NULL,
  ADD COLUMN IF NOT EXISTS office_key text DEFAULT ''::text NOT NULL;
ALTER TABLE public.office_commission_offices
  ADD COLUMN IF NOT EXISTS suspended_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS suspended_reason text,
  ADD COLUMN IF NOT EXISTS suspended_by text,
  ADD COLUMN IF NOT EXISTS status text DEFAULT 'pending'::text NOT NULL,
  ADD COLUMN IF NOT EXISTS verified_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS verified_by text,
  ADD COLUMN IF NOT EXISTS status_note text;
ALTER TABLE public.office_commissions
  ADD COLUMN IF NOT EXISTS planned_invoice_id uuid,
  ADD COLUMN IF NOT EXISTS vat_rate text,
  ADD COLUMN IF NOT EXISTS source_currency text,
  ADD COLUMN IF NOT EXISTS exchange_rate numeric(12,6),
  ADD COLUMN IF NOT EXISTS zero_reason text;
ALTER TABLE public.office_staff_rates
  ADD COLUMN IF NOT EXISTS office_key text NOT NULL;
ALTER TABLE public.office_status_marks
  ADD COLUMN IF NOT EXISTS office_key text DEFAULT ''::text NOT NULL;
ALTER TABLE public.office_time_auto
  ADD COLUMN IF NOT EXISTS office_key text DEFAULT ''::text NOT NULL;
ALTER TABLE public.office_time_entries
  ADD COLUMN IF NOT EXISTS office_key text DEFAULT ''::text NOT NULL,
  ADD COLUMN IF NOT EXISTS request_key text;
ALTER TABLE public.personal_accounts
  ADD COLUMN IF NOT EXISTS inbox_token text,
  ADD COLUMN IF NOT EXISTS pesel text,
  ADD COLUMN IF NOT EXISTS nip text;
ALTER TABLE public.pit_settings
  ADD COLUMN IF NOT EXISTS ryczalt_default_kind text,
  ADD COLUMN IF NOT EXISTS ryczalt_default_subject text;
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS kind text DEFAULT 'project'::text NOT NULL,
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS parent_id uuid;
ALTER TABLE public.received_delivery_note_lines
  ADD COLUMN IF NOT EXISTS unit_price numeric(14,4),
  ADD COLUMN IF NOT EXISTS net_amount numeric(14,2);
ALTER TABLE public.received_delivery_notes
  ADD COLUMN IF NOT EXISTS reminded_at timestamp with time zone;
ALTER TABLE public.recurring_invoices
  ADD COLUMN IF NOT EXISTS extra_items jsonb DEFAULT '[]'::jsonb NOT NULL,
  ADD COLUMN IF NOT EXISTS service_price_mode text DEFAULT 'net'::text NOT NULL;
ALTER TABLE public.sales_invoice_payments
  ADD COLUMN IF NOT EXISTS request_key text;
ALTER TABLE public.sales_invoices
  ADD COLUMN IF NOT EXISTS ksef_skipped_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS ksef_skipped_by uuid,
  ADD COLUMN IF NOT EXISTS recurring_run_date date,
  ADD COLUMN IF NOT EXISTS share_token_expires_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS ksef_skip_reason text,
  ADD COLUMN IF NOT EXISTS shop_order_id uuid,
  ADD COLUMN IF NOT EXISTS service_client_id text,
  ADD COLUMN IF NOT EXISTS service_months text[],
  ADD COLUMN IF NOT EXISTS service_separate boolean DEFAULT false NOT NULL,
  ADD COLUMN IF NOT EXISTS corrections_total numeric(15,2) DEFAULT 0 NOT NULL,
  ADD COLUMN IF NOT EXISTS request_key text,
  ADD COLUMN IF NOT EXISTS request_hash text;
ALTER TABLE public.shop_orders
  ADD COLUMN IF NOT EXISTS invoice_claimed_at timestamp with time zone;
ALTER TABLE public.site_protocols
  ADD COLUMN IF NOT EXISTS ksef_invoice_id uuid;
ALTER TABLE public.site_work_entries
  ADD COLUMN IF NOT EXISTS project_auto boolean DEFAULT false NOT NULL;
ALTER TABLE public.site_worker_assignments
  ADD COLUMN IF NOT EXISTS role_name text,
  ADD COLUMN IF NOT EXISTS custom_role_id uuid;
ALTER TABLE public.supplier_prepaid_accounts
  ADD COLUMN IF NOT EXISTS settling_at timestamp with time zone;
ALTER TABLE public.tax_obligations
  ADD COLUMN IF NOT EXISTS source text;
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS demo_verified_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS wa_default_company_id text,
  ADD COLUMN IF NOT EXISTS wa_default_asked_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS passkey_enabled_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS passkey_challenge text,
  ADD COLUMN IF NOT EXISTS passkey_challenge_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS brand_color text;
ALTER TABLE public.zus_client_settings
  ADD COLUMN IF NOT EXISTS business_start date,
  ADD COLUMN IF NOT EXISTS mzp_months_used integer,
  ADD COLUMN IF NOT EXISTS mzp_used_until text,
  ADD COLUMN IF NOT EXISTS mzp_verified_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS mzp_verified_by uuid;
ALTER TABLE public.zus_months
  ADD COLUMN IF NOT EXISTS title_code text;
ALTER TABLE public.companies ALTER COLUMN disabled_modules SET DEFAULT '{site_workers,cash_register,tire_storage,bookings,product_cards,purchase_orders,nonconformities,vehicle_history,service_orders,complaints,job_time,fuel_cards,equipment_rental,rentals,recipes,passes,work_agency}'::text[];
ALTER TABLE public.mf_submissions ALTER COLUMN company_id DROP NOT NULL;
ALTER TABLE public.company_financing ALTER COLUMN agreed_amount TYPE numeric(14,2), ALTER COLUMN interest_rate TYPE numeric(7,3);
ALTER TABLE public.ksef_xml_runs ALTER COLUMN current_company_id TYPE text USING current_company_id::text;
UPDATE public.aml_client_cards SET office_key = '' WHERE office_key IS NULL;
ALTER TABLE public.aml_client_cards ALTER COLUMN office_key SET NOT NULL;

-- ===== Sekwencje i wartości domyślne =====
CREATE SEQUENCE IF NOT EXISTS public.gl_audit_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE SEQUENCE IF NOT EXISTS public.misk_infra_samples_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE SEQUENCE IF NOT EXISTS public.misk_speed_samples_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.related_party_alerts'::regclass AND attname = 'id' AND attidentity <> '') THEN
    ALTER TABLE public.related_party_alerts ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.related_party_alerts_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.ryczalt_related_party_history'::regclass AND attname = 'id' AND attidentity <> '') THEN
    ALTER TABLE public.ryczalt_related_party_history ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.ryczalt_related_party_history_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.signup_sources'::regclass AND attname = 'id' AND attidentity <> '') THEN
    ALTER TABLE public.signup_sources ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.signup_sources_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.site_traffic_events'::regclass AND attname = 'id' AND attidentity <> '') THEN
    ALTER TABLE public.site_traffic_events ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.site_traffic_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.superadmin_action_log'::regclass AND attname = 'id' AND attidentity <> '') THEN
    ALTER TABLE public.superadmin_action_log ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.superadmin_action_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
  END IF;
END $c$;
CREATE SEQUENCE IF NOT EXISTS public.user_nav_daily_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
ALTER SEQUENCE public.gl_audit_log_id_seq OWNED BY public.gl_audit_log.id;
ALTER SEQUENCE public.misk_infra_samples_id_seq OWNED BY public.misk_infra_samples.id;
ALTER SEQUENCE public.misk_speed_samples_id_seq OWNED BY public.misk_speed_samples.id;
ALTER SEQUENCE public.user_nav_daily_id_seq OWNED BY public.user_nav_daily.id;
ALTER TABLE ONLY public.gl_audit_log ALTER COLUMN id SET DEFAULT nextval('public.gl_audit_log_id_seq'::regclass);
ALTER TABLE ONLY public.misk_infra_samples ALTER COLUMN id SET DEFAULT nextval('public.misk_infra_samples_id_seq'::regclass);
ALTER TABLE ONLY public.misk_speed_samples ALTER COLUMN id SET DEFAULT nextval('public.misk_speed_samples_id_seq'::regclass);
ALTER TABLE ONLY public.user_nav_daily ALTER COLUMN id SET DEFAULT nextval('public.user_nav_daily_id_seq'::regclass);

-- ===== Funkcje =====
CREATE OR REPLACE FUNCTION public.accounting_ai_instruction_events_check() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
DECLARE
  ins public.accounting_ai_instructions;
  run public.accounting_eval_runs;
  last_action text;
BEGIN
  SELECT * INTO ins FROM public.accounting_ai_instructions WHERE id = NEW.instruction_id;
  SELECT action INTO last_action FROM public.accounting_ai_instruction_events
   WHERE instruction_id = NEW.instruction_id ORDER BY created_at DESC, id DESC LIMIT 1;
  IF NEW.action = 'aktywacja' THEN
    IF last_action = 'aktywacja' THEN
      RAISE EXCEPTION 'accounting_ai_instruction_events: ta wersja jest już aktywna';
    END IF;
    IF last_action = 'wycofanie' THEN
      RAISE EXCEPTION 'accounting_ai_instruction_events: wycofanej wersji nie aktywuje się ponownie – dodaj nową';
    END IF;
    IF lower(trim(NEW.actor)) = lower(trim(ins.created_by)) THEN
      RAISE EXCEPTION 'accounting_ai_instruction_events: aktywuje inna osoba niż autor wersji';
    END IF;
    SELECT * INTO run FROM public.accounting_eval_runs WHERE id = NEW.eval_run_id;
    IF run.id IS NULL OR run.kind <> 'regresja' OR run.failed > 0 OR run.passed < 1 OR run.created_at < ins.created_at THEN
      RAISE EXCEPTION 'accounting_ai_instruction_events: aktywacja wymaga przebiegu regresji bez błędów po utworzeniu wersji';
    END IF;
  ELSIF NEW.action = 'wycofanie' THEN
    IF coalesce(last_action, '') <> 'aktywacja' THEN
      RAISE EXCEPTION 'accounting_ai_instruction_events: wersja nie jest aktywna';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE OR REPLACE FUNCTION public.accounting_ai_instructions_version() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('accounting_ai_instructions:' || NEW.area));
  SELECT coalesce(max(version), 0) + 1 INTO NEW.version FROM public.accounting_ai_instructions WHERE area = NEW.area;
  RETURN NEW;
END
$$;
CREATE OR REPLACE FUNCTION public.accounting_conflict_events_check() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
DECLARE
  last_action text;
BEGIN
  SELECT action INTO last_action FROM public.accounting_conflict_events
   WHERE conflict_key = NEW.conflict_key ORDER BY created_at DESC, id DESC LIMIT 1;
  IF NEW.action = 'wykryty' THEN
    IF last_action IS NOT NULL THEN
      RAISE EXCEPTION 'accounting_conflict_events: konflikt jest już zapisany';
    END IF;
    RETURN NEW;
  END IF;
  IF last_action IS NULL THEN
    RAISE EXCEPTION 'accounting_conflict_events: najpierw musi być zapisane wykrycie konfliktu';
  END IF;
  IF NEW.action = 'rozstrzygniety' THEN
    IF last_action = 'rozstrzygniety' THEN
      RAISE EXCEPTION 'accounting_conflict_events: konflikt jest już rozstrzygnięty';
    END IF;
    IF NEW.resolution IS NULL OR length(coalesce(trim(NEW.note), '')) < 10 THEN
      RAISE EXCEPTION 'accounting_conflict_events: rozstrzygnięcie wymaga rodzaju i uzasadnienia (min. 10 znaków)';
    END IF;
    IF NEW.resolution = 'jedna_poprawna' AND NEW.chosen_decision IS NULL THEN
      RAISE EXCEPTION 'accounting_conflict_events: wskaż, która decyzja jest poprawna';
    END IF;
    IF NEW.resolution = 'rozne_konteksty' AND length(coalesce(trim(NEW.condition), '')) < 5 THEN
      RAISE EXCEPTION 'accounting_conflict_events: opisz warunek, który rozróżnia przypadki';
    END IF;
    IF coalesce(NEW.actor_role, '') <> 'specjalista' THEN
      RAISE EXCEPTION 'accounting_conflict_events: konflikt rozstrzyga specjalista';
    END IF;
  ELSIF NEW.action = 'ponownie_otwarty' THEN
    IF last_action <> 'rozstrzygniety' THEN
      RAISE EXCEPTION 'accounting_conflict_events: konflikt nie jest rozstrzygnięty';
    END IF;
    IF length(coalesce(trim(NEW.note), '')) < 10 THEN
      RAISE EXCEPTION 'accounting_conflict_events: podaj powód ponownego otwarcia (min. 10 znaków)';
    END IF;
  ELSIF NEW.action = 'uwaga' THEN
    IF length(coalesce(trim(NEW.note), '')) < 5 THEN
      RAISE EXCEPTION 'accounting_conflict_events: uwaga jest pusta';
    END IF;
  END IF;
  IF NEW.action <> 'rozstrzygniety' AND (NEW.resolution IS NOT NULL OR NEW.chosen_decision IS NOT NULL) THEN
    RAISE EXCEPTION 'accounting_conflict_events: rodzaj rozstrzygnięcia tylko przy rozstrzygnięciu';
  END IF;
  RETURN NEW;
END
$$;
CREATE OR REPLACE FUNCTION public.accounting_decision_outcomes_before_insert() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.accounting_decisions WHERE id = NEW.decision_id AND company_id = NEW.company_id
  ) THEN
    RAISE EXCEPTION 'accounting_decision_outcomes: decyzja nie należy do tej firmy';
  END IF;
  RETURN NEW;
END
$$;
CREATE OR REPLACE FUNCTION public.accounting_decisions_append_only() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
BEGIN
  -- Trwałe usunięcie firmy (misk_purge_company): jedyny wyjątek od „tylko dopisywanie”
  IF TG_OP = 'DELETE' AND coalesce(current_setting('misk.allow_company_purge', true), '') = 'on' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'accounting_decisions: wpisy można tylko dopisywać';
END
$$;
CREATE OR REPLACE FUNCTION public.accounting_decisions_before_insert() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
DECLARE
  prev record;
BEGIN
  IF NEW.case_id IS NULL OR btrim(NEW.case_id) = '' THEN
    NEW.case_id := NEW.area || ':' || NEW.year || ':' || NEW.proposal_key;
  END IF;
  IF NEW.supersedes_id IS NOT NULL THEN
    SELECT company_id, case_id INTO prev FROM public.accounting_decisions WHERE id = NEW.supersedes_id;
    IF NOT FOUND OR prev.company_id IS DISTINCT FROM NEW.company_id OR prev.case_id IS DISTINCT FROM NEW.case_id THEN
      RAISE EXCEPTION 'accounting_decisions: korekta musi dotyczyć tego samego przypadku tej samej firmy';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE OR REPLACE FUNCTION public.accounting_knowledge_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
BEGIN
  -- Trwałe usunięcie firmy (misk_purge_company): jedyny wyjątek od „tylko dopisywanie”
  IF TG_OP = 'DELETE' AND coalesce(current_setting('misk.allow_company_purge', true), '') = 'on' THEN RETURN OLD; END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'accounting_knowledge: wiedzy nie usuwa się – wycofaj ją (poziom „wycofana”)';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.level <> 'do_ustalenia' THEN
      RAISE EXCEPTION 'accounting_knowledge: nowa pozycja zaczyna od poziomu do_ustalenia – poziom nadaje dziennik';
    END IF;
    RETURN NEW;
  END IF;
  IF coalesce(current_setting('misk.knowledge_transition', true), '') <> '1' THEN
    -- treść i zakres zmienia się nową pozycją (historia), a poziom – dziennikiem
    RAISE EXCEPTION 'accounting_knowledge: pozycji nie zmienia się – dodaj nową wersję albo zmień poziom w dzienniku';
  END IF;
  IF (to_jsonb(NEW) - 'level') IS DISTINCT FROM (to_jsonb(OLD) - 'level') THEN
    RAISE EXCEPTION 'accounting_knowledge: dziennik zmienia tylko poziom';
  END IF;
  RETURN NEW;
END
$$;
CREATE OR REPLACE FUNCTION public.accounting_knowledge_transition() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
DECLARE
  k public.accounting_knowledge%ROWTYPE;
  prev_actor text;
  n_companies integer;
  n_bad integer;
BEGIN
  SELECT * INTO k FROM public.accounting_knowledge WHERE id = NEW.knowledge_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'accounting_knowledge_events: nie ma takiej pozycji wiedzy';
  END IF;
  NEW.from_level := k.level;
  IF k.level = NEW.to_level THEN
    RAISE EXCEPTION 'accounting_knowledge_events: pozycja ma już ten poziom';
  END IF;
  IF k.level = 'wycofana' THEN
    RAISE EXCEPTION 'accounting_knowledge_events: wycofanej wiedzy nie przywraca się – dodaj nową propozycję';
  END IF;

  IF NEW.to_level = 'regula_firmy' THEN
    IF k.company_id IS NULL THEN
      RAISE EXCEPTION 'accounting_knowledge_events: reguła firmy wymaga firmy';
    END IF;
    IF k.level <> 'do_ustalenia' THEN
      RAISE EXCEPTION 'accounting_knowledge_events: niedozwolone przejście % → regula_firmy', k.level;
    END IF;
  ELSIF NEW.to_level = 'propozycja_ogolna' THEN
    IF k.company_id IS NOT NULL THEN
      RAISE EXCEPTION 'accounting_knowledge_events: wiedza jednej firmy (np. interpretacja indywidualna) nie staje się regułą ogólną – dodaj osobną pozycję bez firmy';
    END IF;
    IF k.level <> 'do_ustalenia' THEN
      RAISE EXCEPTION 'accounting_knowledge_events: niedozwolone przejście % → propozycja_ogolna', k.level;
    END IF;
    IF k.kind = 'decyzja_ksiegowej' THEN
      SELECT count(DISTINCT d.company_id) INTO n_companies
        FROM public.accounting_decisions d
       WHERE d.id = ANY (NEW.evidence_decision_ids) AND d.area = k.area AND d.decision IN ('zatwierdz', 'popraw');
      SELECT count(*) INTO n_bad
        FROM public.accounting_decision_outcomes o
       WHERE o.decision_id = ANY (NEW.evidence_decision_ids) AND o.kind IN ('blad_po_zatwierdzeniu', 'zakwestionowana');
      IF n_companies < 2 THEN
        RAISE EXCEPTION 'accounting_knowledge_events: reguła ogólna z decyzji księgowych wymaga zgodnych decyzji z co najmniej 2 firm';
      END IF;
      IF n_bad > 0 THEN
        RAISE EXCEPTION 'accounting_knowledge_events: wśród decyzji jest zgłoszony błąd albo zakwestionowanie';
      END IF;
    END IF;
  ELSIF NEW.to_level = 'zweryfikowana_niezaleznie' THEN
    IF k.level <> 'propozycja_ogolna' THEN
      RAISE EXCEPTION 'accounting_knowledge_events: weryfikować można tylko propozycję reguły ogólnej';
    END IF;
    SELECT actor INTO prev_actor FROM public.accounting_knowledge_events
     WHERE knowledge_id = k.id AND to_level = 'propozycja_ogolna' ORDER BY created_at DESC LIMIT 1;
    IF NEW.actor = prev_actor OR NEW.actor = k.created_by THEN
      RAISE EXCEPTION 'accounting_knowledge_events: weryfikacja niezależna – inna osoba niż autor propozycji';
    END IF;
  ELSIF NEW.to_level = 'zatwierdzona_specjalista' THEN
    IF k.level <> 'zweryfikowana_niezaleznie' THEN
      RAISE EXCEPTION 'accounting_knowledge_events: zatwierdza się tylko regułę zweryfikowaną niezależnie';
    END IF;
    IF NEW.actor_role <> 'specjalista' THEN
      RAISE EXCEPTION 'accounting_knowledge_events: regułę zatwierdza uprawniony specjalista';
    END IF;
    SELECT actor INTO prev_actor FROM public.accounting_knowledge_events
     WHERE knowledge_id = k.id AND to_level = 'zweryfikowana_niezaleznie' ORDER BY created_at DESC LIMIT 1;
    IF NEW.actor = prev_actor THEN
      RAISE EXCEPTION 'accounting_knowledge_events: zatwierdza inna osoba niż weryfikująca';
    END IF;
  ELSIF NEW.to_level = 'do_ustalenia' THEN
    RAISE EXCEPTION 'accounting_knowledge_events: nie można wrócić do poziomu do_ustalenia';
  END IF;
  -- 'wycofana': z każdego poziomu (uzasadnienie wymagane przez CHECK)

  PERFORM set_config('misk.knowledge_transition', '1', true);
  UPDATE public.accounting_knowledge SET level = NEW.to_level WHERE id = k.id;
  PERFORM set_config('misk.knowledge_transition', '', true);
  RETURN NEW;
END
$$;
CREATE OR REPLACE FUNCTION public.accounting_law_reviews_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'do_przegladu' OR NEW.reviewed_by IS NOT NULL THEN
      RAISE EXCEPTION 'accounting_law_reviews: nowy przegląd zaczyna się jako „do przeglądu”';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status <> 'do_przegladu' THEN
    RAISE EXCEPTION 'accounting_law_reviews: przegląd jest już zamknięty';
  END IF;
  IF NEW.status = 'do_przegladu' OR NEW.reviewed_by IS NULL OR length(coalesce(trim(NEW.note), '')) < 5 THEN
    RAISE EXCEPTION 'accounting_law_reviews: zamknięcie przeglądu wymaga wyniku, osoby i uzasadnienia';
  END IF;
  IF (NEW.law_change_id, NEW.link_id, NEW.created_at) IS DISTINCT FROM (OLD.law_change_id, OLD.link_id, OLD.created_at) THEN
    RAISE EXCEPTION 'accounting_law_reviews: zmienia się tylko wynik przeglądu';
  END IF;
  NEW.reviewed_at := coalesce(NEW.reviewed_at, clock_timestamp());
  RETURN NEW;
END
$$;
CREATE OR REPLACE FUNCTION public.accounting_reference_cases_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'accounting_reference_cases: przypadku wzorcowego nie usuwa się – wycofaj go';
  END IF;
  IF OLD.withdrawn_at IS NOT NULL THEN
    RAISE EXCEPTION 'accounting_reference_cases: przypadek jest już wycofany';
  END IF;
  IF NEW.withdrawn_at IS NULL OR NEW.withdrawn_by IS NULL OR length(coalesce(trim(NEW.withdraw_reason), '')) < 5 THEN
    RAISE EXCEPTION 'accounting_reference_cases: wycofanie wymaga osoby i powodu';
  END IF;
  IF (to_jsonb(NEW) - 'withdrawn_at' - 'withdrawn_by' - 'withdraw_reason')
     IS DISTINCT FROM (to_jsonb(OLD) - 'withdrawn_at' - 'withdrawn_by' - 'withdraw_reason') THEN
    RAISE EXCEPTION 'accounting_reference_cases: treści przypadku nie zmienia się – dodaj nowy';
  END IF;
  RETURN NEW;
END
$$;
CREATE OR REPLACE FUNCTION public.ai_account_cost_usd_since(p_company_id text, p_since timestamp with time zone) RETURNS numeric
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  WITH owners AS (
    SELECT cu.user_id
      FROM public.company_users cu
     WHERE cu.company_id = p_company_id
       AND cu.role = 'company_owner'
  ),
  firms AS (
    SELECT p_company_id AS company_id
    UNION
    SELECT cu.company_id
      FROM public.company_users cu
      JOIN owners o ON o.user_id = cu.user_id
     WHERE cu.role = 'company_owner'
  )
  SELECT COALESCE(SUM(u.cost_usd), 0)::numeric
    FROM public.ai_token_usage u
    JOIN firms f ON f.company_id = u.company_id
   WHERE u.created_at >= p_since
$$;
CREATE OR REPLACE FUNCTION public.ai_company_tokens_since(p_company_id text, p_since timestamp with time zone) RETURNS bigint
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  SELECT COALESCE(SUM(COALESCE(input_tokens, 0)::bigint + COALESCE(output_tokens, 0)::bigint), 0)::bigint
    FROM public.ai_token_usage
   WHERE company_id = p_company_id
     AND created_at >= p_since
$$;
CREATE OR REPLACE FUNCTION public.ai_global_cost_usd_since(p_since timestamp with time zone) RETURNS numeric
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT (
    COALESCE((SELECT SUM(cost_usd) FROM public.ai_token_usage WHERE created_at >= p_since), 0)
    + COALESCE((SELECT SUM(cost_usd) FROM public.ai_assistant_usage WHERE created_at >= p_since), 0)
  )::numeric
$$;
CREATE OR REPLACE FUNCTION public.communication_usage(p_from timestamp with time zone, p_to timestamp with time zone) RETURNS TABLE(company_id text, person text, person_name text, kind text, model text, quantity bigint, usd numeric, tokens_in bigint, tokens_out bigint, cache_read bigint, cache_write bigint, amount numeric, currency text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  WITH account AS (
    SELECT DISTINCT ON (misk_phone_key(u.phone)) misk_phone_key(u.phone) AS tel, u.id
    FROM users u
    WHERE misk_phone_key(u.phone) IS NOT NULL
    ORDER BY misk_phone_key(u.phone), u.id
  ),
  worker AS (
    SELECT DISTINCT ON (misk_phone_key(w.phone), w.company_id) misk_phone_key(w.phone) AS tel, w.company_id, w.id
    FROM site_workers w
    WHERE misk_phone_key(w.phone) IS NOT NULL
    ORDER BY misk_phone_key(w.phone), w.company_id, w.active DESC, w.id
  ),
  wa AS (
    SELECT m.company_id, misk_phone_key(m.user_phone) AS tel, m.user_name,
      CASE
        WHEN m.direction = 'outgoing' THEN CASE m.raw_payload->>'wa_category'
          WHEN 'marketing' THEN 'wa_marketing' WHEN 'utility' THEN 'wa_notice' ELSE 'wa_reply' END
        WHEN m.raw_payload->>'voice' = 'true' OR m.media_content_type LIKE 'audio/%' THEN 'wa_voice'
        WHEN m.media_content_type LIKE 'image/%' THEN 'wa_photo'
        WHEN coalesce(m.num_media, 0) > 0 THEN 'wa_file'
        ELSE 'wa_text'
      END AS kind,
      CASE WHEN m.direction = 'incoming' THEN greatest(coalesce(m.num_media, 1), 1) ELSE 1 END AS qty,
      CASE WHEN m.direction = 'incoming' AND jsonb_typeof(m.raw_payload->'voice_usage') = 'array'
        THEN m.raw_payload->'voice_usage' END AS voice_usage
    FROM whatsapp_messages m
    WHERE m.created_at >= p_from AND m.created_at < p_to
      AND (m.direction = 'incoming' OR coalesce(m.status, '') NOT IN ('failed', 'queued', 'sending'))
  ),
  wa_person AS (
    SELECT wa.company_id, coalesce(a.id, 'worker:' || w.id, 'tel:' || wa.tel) AS person, wa.user_name, wa.kind, wa.qty,
      v.model, v.tokens_in, v.tokens_out
    FROM wa
    LEFT JOIN account a ON a.tel = wa.tel
    LEFT JOIN worker w ON w.tel = wa.tel AND w.company_id = wa.company_id
    LEFT JOIN LATERAL (
      SELECT max(e->>'model') AS model, sum((e->>'input_tokens')::bigint) AS tokens_in,
        sum((e->>'output_tokens')::bigint) AS tokens_out
      FROM jsonb_array_elements(wa.voice_usage) e
    ) v ON true
  ),
  rows AS (
    SELECT p.company_id, p.person, max(p.user_name) AS name, p.kind, p.model, sum(p.qty)::bigint AS quantity,
      0::numeric AS usd, sum(p.tokens_in)::bigint AS tokens_in, sum(p.tokens_out)::bigint AS tokens_out,
      0::bigint AS cache_read, 0::bigint AS cache_write, 0::numeric AS amount, NULL::text AS currency
    FROM wa_person p
    GROUP BY 1, 2, 4, 5
    UNION ALL
    SELECT q.company_id, q.user_id, NULL, CASE WHEN q.channel = 'whatsapp' THEN 'ask_whatsapp' ELSE 'ask_app' END,
      q.model, count(*), sum(q.cost_usd),
      sum(q.input_tokens) FILTER (WHERE q.cost_usd IS NULL), sum(q.output_tokens) FILTER (WHERE q.cost_usd IS NULL),
      sum(q.cache_read_tokens) FILTER (WHERE q.cost_usd IS NULL),
      sum(q.cache_write_tokens) FILTER (WHERE q.cost_usd IS NULL), 0, NULL
    FROM ai_assistant_usage q
    WHERE q.created_at >= p_from AND q.created_at < p_to
    GROUP BY 1, 2, 4, 5
    UNION ALL
    -- Nagrania z WhatsAppa są już policzone przy wiadomościach (voice_usage)
    -- Pracownik z budowy, który ma też konto, to jedna osoba
    SELECT t.company_id, coalesce(a.id, t.user_id), NULL, 'ai:' || t.source, t.model, count(*), sum(t.cost_usd),
      sum(t.input_tokens) FILTER (WHERE t.cost_usd IS NULL), sum(t.output_tokens) FILTER (WHERE t.cost_usd IS NULL),
      0, 0, 0, NULL
    FROM ai_token_usage t
    LEFT JOIN site_workers sw ON t.user_id = 'worker:' || sw.id
    LEFT JOIN account a ON a.tel = misk_phone_key(sw.phone)
    WHERE t.created_at >= p_from AND t.created_at < p_to AND t.source <> 'whatsapp_voice'
    GROUP BY 1, 2, 4, 5
    UNION ALL
    SELECT c.company_id, c.sent_by, max(c.sent_by_name), 'client_' || c.channel, NULL, count(*), 0, 0, 0, 0, 0,
      sum(c.provider_cost) FILTER (WHERE c.provider_billable IS NOT FALSE), c.provider_cost_currency
    FROM customer_messages c
    WHERE c.direction = 'out' AND c.mode = 'api' AND c.status IN ('sent', 'delivered', 'read', 'confirmed')
      AND c.created_at >= p_from AND c.created_at < p_to
    GROUP BY 1, 2, 4, c.provider_cost_currency
  )
  SELECT r.company_id, r.person, coalesce(u.name, w.name, r.name), r.kind, r.model, r.quantity, coalesce(r.usd, 0),
    coalesce(r.tokens_in, 0), coalesce(r.tokens_out, 0), coalesce(r.cache_read, 0), coalesce(r.cache_write, 0),
    coalesce(r.amount, 0), r.currency
  FROM rows r
  LEFT JOIN users u ON u.id = r.person
  LEFT JOIN site_workers w ON r.person = 'worker:' || w.id
$$;
CREATE OR REPLACE FUNCTION public.company_activity_log_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF current_setting('misk.activity_clear', true) = 'on' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'Wpisów historii działań nie można usuwać (tylko „Wyczyść historię sprzed dnia”)' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.company_id IS DISTINCT FROM OLD.company_id
     OR NEW.actor IS DISTINCT FROM OLD.actor
     OR NEW.op_id IS DISTINCT FROM OLD.op_id
     OR NEW.table_name IS DISTINCT FROM OLD.table_name
     OR NEW.row_key IS DISTINCT FROM OLD.row_key
     OR NEW.parent_key IS DISTINCT FROM OLD.parent_key
     OR NEW.action IS DISTINCT FROM OLD.action
     OR NEW.record_label IS DISTINCT FROM OLD.record_label
     OR NEW.page IS DISTINCT FROM OLD.page
     OR NEW.old_data IS DISTINCT FROM OLD.old_data
     OR NEW.new_data IS DISTINCT FROM OLD.new_data
     OR NEW.undoable IS DISTINCT FROM OLD.undoable
     OR NEW.undo_block IS DISTINCT FROM OLD.undo_block
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Wpisów historii działań nie można zmieniać' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION public.company_activity_log_truncate_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  RAISE EXCEPTION 'Historii działań nie można wyczyścić w całości' USING ERRCODE = 'P0001';
END;
$$;
CREATE OR REPLACE FUNCTION public.company_admin_events_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF coalesce(current_setting('misk.admin_events_maintenance', true), '') = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  RAISE EXCEPTION 'Historii decyzji o firmach nie można zmieniać ani usuwać' USING ERRCODE = 'P0001';
END;
$$;
CREATE OR REPLACE FUNCTION public.company_file_counts(p_company text, p_from timestamp with time zone, p_until timestamp with time zone) RETURNS TABLE(docs bigint, photos bigint)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'storage'
    AS $$
  with d as (
    select coalesce(x.document_type = 'other' and x.mime_type like 'image/%', false) as photo
    from public.documents x
    where x.company_id = p_company and x.created_at >= p_from and x.created_at < p_until
      and coalesce(x.source, '') <> 'ksef'
  ), f as (
    select x.path ~ '^documents/[^/]+/(wz|polisy)/' as read_by_ai, coalesce(x.mime_type like 'image/%', false) as image
    from public.company_files x
    where x.company_id = p_company and x.created_at >= p_from and x.created_at < p_until
      and not exists (select from public.documents y where y.company_id = p_company and y.file_path = x.path)
  )
  select
    (select count(*) from d where not photo) + (select count(*) from f where read_by_ai),
    (select count(*) from d where photo) + (select count(*) from f where image and not read_by_ai)
    + (select count(*) from storage.objects o
       where o.bucket_id not in ('upload-staging', 'company-stamps', 'invoice-attachments')
         and o.metadata->>'mimetype' like 'image/%'
         and p_company in (split_part(o.name, '/', 1), split_part(o.name, '/', 2))
         and o.created_at >= p_from and o.created_at < p_until)
$$;
CREATE OR REPLACE FUNCTION public.email_inbound_block_hit(p_sender text) RETURNS void
    LANGUAGE sql
    SET search_path TO 'public'
    AS $$
  UPDATE public.email_inbound_global_block SET hits = hits + 1 WHERE sender = p_sender;
$$;
CREATE OR REPLACE FUNCTION public.fixed_assets_undo_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF coalesce(current_setting('app.undo_skip', true), '') = 'on'
     AND EXISTS (
       SELECT 1 FROM public.gl_entries e
       WHERE e.company_id = OLD.company_id AND e.status = 'posted' AND e.source_key LIKE 'dep:%' AND e.booking_date >= OLD.commissioning_date
     ) THEN
    RAISE EXCEPTION 'Tej zmiany nie da się cofnąć: od środka „%” jest już zaksięgowana amortyzacja. Zmień go przez ulepszenie albo likwidację.', OLD.name USING ERRCODE = 'P0001';
  END IF;
  IF tg_op = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION public.gl_audit_capture() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  h json;
  v_actor text;
  v_action text;
  o jsonb;
  n jsonb;
  d_old jsonb;
  d_new jsonb;
  r jsonb;
BEGIN
  BEGIN
    h := nullif(current_setting('request.headers', true), '')::json;
  EXCEPTION WHEN others THEN
    h := NULL;
  END;
  v_actor := left(coalesce(h ->> 'x-misk-user', h ->> 'x-undo-user', 'system:' || session_user), 80);
  v_action := left(coalesce(h ->> 'x-misk-action', h ->> 'x-undo-action', CASE WHEN current_setting('app.undo_skip', true) = 'on' THEN 'cofnij' END), 200);
 
  IF tg_op = 'UPDATE' THEN
    o := to_jsonb(OLD);
    n := to_jsonb(NEW);
    SELECT jsonb_object_agg(key, value) INTO d_old FROM jsonb_each(o) WHERE key <> 'updated_at' AND (n -> key) IS DISTINCT FROM value;
    IF d_old IS NULL THEN RETURN NULL; END IF;
    SELECT jsonb_object_agg(key, n -> key) INTO d_new FROM jsonb_each(d_old);
  ELSIF tg_op = 'DELETE' THEN
    o := to_jsonb(OLD);
    d_old := o;
  ELSE
    n := to_jsonb(NEW);
    d_new := n;
  END IF;
  r := coalesce(n, o);
 
  INSERT INTO public.gl_audit_log (company_id, table_name, row_key, parent_key, op, actor, action, old_data, new_data)
  VALUES (
    r ->> 'company_id',
    tg_table_name,
    coalesce(r ->> 'id', r ->> 'year', r ->> 'company_id'),
    coalesce(r ->> 'entry_id', r ->> 'asset_id'),
    tg_op,
    v_actor,
    v_action,
    d_old,
    d_new
  );
  RETURN NULL;
END;
$$;
CREATE OR REPLACE FUNCTION public.gl_audit_log_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  -- Trwałe usunięcie firmy (misk_purge_company): jedyny wyjątek od „tylko dopisywanie”
  IF TG_OP = 'DELETE' AND coalesce(current_setting('misk.allow_company_purge', true), '') = 'on' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Historii zmian ksiąg nie można zmieniać ani usuwać' USING ERRCODE = 'P0001';
END;
$$;
CREATE OR REPLACE FUNCTION public.gl_entries_balance_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  n integer;
  wn numeric;
  ma numeric;
BEGIN
  IF NEW.status IS DISTINCT FROM 'posted' OR (TG_OP = 'UPDATE' AND OLD.status = 'posted') THEN
    RETURN NEW;
  END IF;
  SELECT count(*), coalesce(sum(amount) FILTER (WHERE side = 'Wn'), 0), coalesce(sum(amount) FILTER (WHERE side = 'Ma'), 0)
    INTO n, wn, ma
    FROM public.gl_lines WHERE entry_id = NEW.id;
  IF n = 0 THEN
    RAISE EXCEPTION 'Dowodu % bez zapisów nie można zaksięgować', coalesce(NEW.doc_number, '') USING ERRCODE = 'P0001';
  END IF;
  IF wn <> ma THEN
    RAISE EXCEPTION 'Dowód % nie bilansuje się (Wn % ≠ Ma %) – nie można go zaksięgować', coalesce(NEW.doc_number, ''), wn, ma
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION public.gl_entries_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF tg_op = 'DELETE' THEN
    -- usunięcie całej firmy (kaskada) przechodzi
    IF OLD.status = 'posted' AND pg_trigger_depth() <= 1 THEN
      RAISE EXCEPTION 'Zaksięgowanego dowodu nie można usunąć. Zrób storno albo korektę PK.' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF tg_op = 'UPDATE' AND OLD.status = 'posted' THEN
    RAISE EXCEPTION 'Zaksięgowanego dowodu nie można zmienić. Zrób storno albo korektę PK.' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.gl_fiscal_years f WHERE f.company_id = NEW.company_id AND f.year = NEW.year AND f.status = 'closed') THEN
    RAISE EXCEPTION 'Rok % jest zamknięty', NEW.year USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.gl_periods p WHERE p.company_id = NEW.company_id AND p.period = to_char(NEW.booking_date, 'YYYY-MM') AND p.status = 'closed') THEN
    RAISE EXCEPTION 'Miesiąc % jest zamknięty', to_char(NEW.booking_date, 'YYYY-MM') USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION public.gl_fiscal_years_delete_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  -- kaskada z usunięcia firmy (wyzwalacz klucza obcego) – dozwolona
  IF pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
  IF OLD.status = 'closed' THEN
    RAISE EXCEPTION 'Zamkniętego roku % nie można usunąć – otwórz go ponownie z podaniem powodu', OLD.year
      USING ERRCODE = 'P0001';
  END IF;
  RETURN OLD;
END;
$$;
CREATE OR REPLACE FUNCTION public.gl_fiscal_years_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF OLD.status = 'closed' AND NEW.status <> 'closed' AND length(btrim(coalesce(NEW.reopen_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'Podaj powód ponownego otwarcia roku %', OLD.year USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION public.gl_lines_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  st text;
BEGIN
  IF pg_trigger_depth() > 1 AND tg_op = 'DELETE' THEN RETURN OLD; END IF;
  SELECT status INTO st FROM public.gl_entries WHERE id = coalesce(NEW.entry_id, OLD.entry_id);
  IF st = 'posted' THEN
    RAISE EXCEPTION 'Zapisów zaksięgowanego dowodu nie można zmienić. Zrób storno albo korektę PK.' USING ERRCODE = 'P0001';
  END IF;
  IF tg_op = 'UPDATE' AND OLD.entry_id IS DISTINCT FROM NEW.entry_id THEN
    SELECT status INTO st FROM public.gl_entries WHERE id = OLD.entry_id;
    IF st = 'posted' THEN
      RAISE EXCEPTION 'Zapisów zaksięgowanego dowodu nie można zmienić.' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF tg_op = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION public.gl_periods_delete_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  -- kaskada z usunięcia firmy (wyzwalacz klucza obcego) – dozwolona
  IF pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
  IF OLD.status = 'closed' THEN
    RAISE EXCEPTION 'Zamkniętego miesiąca % nie można usunąć – otwórz go ponownie z podaniem powodu', OLD.period
      USING ERRCODE = 'P0001';
  END IF;
  RETURN OLD;
END;
$$;
CREATE OR REPLACE FUNCTION public.gl_periods_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF OLD.status = 'closed' AND NEW.status <> 'closed' AND length(btrim(coalesce(NEW.reopen_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'Podaj powód ponownego otwarcia miesiąca %', OLD.period USING ERRCODE = 'P0001';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION public.gl_snapshot_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  -- Trwałe usunięcie firmy (misk_purge_company): jedyny wyjątek od „tylko dopisywanie”
  IF TG_OP = 'DELETE' AND coalesce(current_setting('misk.allow_company_purge', true), '') = 'on' THEN RETURN OLD; END IF;
  IF tg_op = 'DELETE' AND pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Zapisanego zestawienia zamkniętego miesiąca nie można zmieniać ani usuwać' USING ERRCODE = 'P0001';
END;
$$;
CREATE OR REPLACE FUNCTION public.misk_add_manual_payment(p_source text, p_id uuid, p_company text, p_currency text, p_row jsonb, p_confirm boolean DEFAULT false) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  i record;
  v_amount numeric := round((p_row->>'amount')::numeric, 2);
  v_left numeric;
  v_plain boolean := false;
BEGIN
  -- Pro forma i korekta na minus nie mają „reszty do zapłaty”: sama blokada, bez kontroli kwoty
  IF p_source = 'app' THEN
    PERFORM 1 FROM sales_invoices WHERE id = p_id AND company_id = p_company FOR NO KEY UPDATE;
    v_plain := EXISTS (SELECT 1 FROM sales_invoices WHERE id = p_id AND (kind = 'PRO' OR gross_total <= 0));
  ELSIF p_source = 'ksef' THEN
    PERFORM 1 FROM ksef_imported_invoices WHERE id = p_id AND company_id = p_company FOR NO KEY UPDATE;
    v_plain := EXISTS (SELECT 1 FROM ksef_imported_invoices WHERE id = p_id AND coalesce(gross_amount, 0) <= 0);
  END IF;
  IF NOT v_plain THEN SELECT * INTO i FROM misk_lock_sales_invoice(p_source, p_id, p_company, p_currency); END IF;
  IF p_row->>'request_key' IS NOT NULL AND EXISTS (
    SELECT 1 FROM sales_invoice_payments WHERE company_id = p_company AND request_key = p_row->>'request_key') THEN
    RETURN false;
  END IF;
  IF NOT v_plain THEN
    v_left := greatest(0, round(i.o_due - i.o_paid, 2));
    IF v_amount > v_left + 0.005 AND NOT coalesce(p_confirm, false) THEN
      RAISE EXCEPTION 'Faktura % ma do zapłaty %, a wpłata to % %', i.o_number, v_left, v_amount, p_currency
        USING ERRCODE = 'MSK01';
    END IF;
  END IF;
  INSERT INTO sales_invoice_payments (company_id, invoice_id, ksef_invoice_id, archived_invoice_id, amount, payment_date,
    method, kind, note, offset_doc, source, created_by, request_key)
  VALUES (p_company, CASE WHEN p_source = 'app' THEN p_id END, CASE WHEN p_source = 'ksef' THEN p_id END,
    CASE WHEN p_source NOT IN ('app', 'ksef') THEN p_id END, v_amount, (p_row->>'payment_date')::date,
    p_row->>'method', p_row->>'kind', p_row->>'note', p_row->>'offset_doc', 'manual', p_row->>'created_by',
    p_row->>'request_key');
  PERFORM misk_recalc_sales_payments(p_source, p_id);
  RETURN true;
END $$;
CREATE OR REPLACE FUNCTION public.misk_add_purchase_paid(p_id uuid, p_delta numeric, p_date date) RETURNS void
    LANGUAGE sql
    SET search_path TO 'public', 'pg_temp'
    AS $$
  UPDATE ksef_imported_invoices k
     SET paid_amount = nullif(n.paid, 0),
         payment_status = n.status,
         paid_at = CASE WHEN n.status <> 'paid' THEN NULL WHEN p_delta > 0 THEN p_date ELSE k.paid_at END,
         updated_at = now()
    FROM (
      SELECT x.id, x.paid,
             CASE WHEN x.gross > 0 AND x.paid >= x.gross - 0.005 THEN 'paid'
                  WHEN x.paid > 0.005 THEN 'partial' ELSE 'unpaid' END AS status
        FROM (SELECT id, coalesce(gross_amount, 0) AS gross,
                     round(greatest(0, coalesce(paid_amount, 0) + p_delta), 2) AS paid
                FROM ksef_imported_invoices WHERE id = p_id FOR NO KEY UPDATE) x
    ) n
   WHERE k.id = n.id
$$;
CREATE OR REPLACE FUNCTION public.misk_bank_account_sums(p_company text) RETURNS TABLE(bank_account_id uuid, total numeric, after_opening numeric, tx_count bigint, last_date date)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  -- Najpierw sumy dzienne (z samego indeksu), potem saldo otwarcia: jeden odczyt rachunku na dzień, nie na operację
  WITH days AS (
    SELECT t.bank_account_id, t.booking_date, SUM(t.amount) AS amount, COUNT(*) AS n
      FROM public.bank_transactions t
     WHERE t.company_id = p_company AND t.bank_account_id IS NOT NULL
     GROUP BY t.bank_account_id, t.booking_date
  )
  SELECT d.bank_account_id,
         COALESCE(SUM(d.amount), 0) AS total,
         COALESCE(SUM(d.amount) FILTER (
           WHERE a.opening_balance_date IS NULL OR d.booking_date > a.opening_balance_date
         ), 0) AS after_opening,
         SUM(d.n)::bigint AS tx_count,
         MAX(d.booking_date) AS last_date
    FROM days d
    LEFT JOIN public.company_bank_accounts a ON a.id = d.bank_account_id
   GROUP BY d.bank_account_id
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;
CREATE OR REPLACE FUNCTION public.misk_bank_claim(p_tx uuid, p_company text, p_expected numeric, p_total numeric) RETURNS public.bank_transactions
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  t bank_transactions;
BEGIN
  SELECT * INTO t FROM bank_transactions WHERE id = p_tx AND company_id = p_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono operacji'; END IF;
  IF t.matched_amount <> p_expected THEN
    RAISE EXCEPTION 'Ta operacja została właśnie rozliczona w innym oknie – odśwież listę';
  END IF;
  IF t.matched_amount = 0 AND (
    EXISTS (SELECT 1 FROM sales_invoice_payments WHERE bank_transaction_id = p_tx)
    OR EXISTS (SELECT 1 FROM purchase_invoice_payments WHERE bank_transaction_id = p_tx)) THEN
    RAISE EXCEPTION 'Ta operacja ma już zapisaną wpłatę na fakturze – najpierw cofnij dopasowanie';
  END IF;
  IF coalesce(p_total, 0) <= 0 THEN RAISE EXCEPTION 'Kwota dopasowania musi być większa od zera'; END IF;
  IF p_total > abs(t.amount) - t.matched_amount + 0.005 THEN
    RAISE EXCEPTION 'Do rozliczenia zostało % %', round(abs(t.amount) - t.matched_amount, 2), t.currency;
  END IF;
  UPDATE bank_transactions SET matched_amount = matched_amount + p_total, status = 'matched' WHERE id = p_tx
    RETURNING * INTO t;
  RETURN t;
END $$;
CREATE OR REPLACE FUNCTION public.misk_bank_match_mismatches() RETURNS TABLE(company_id text, bank_transaction_id uuid, booking_date date, amount numeric, currency text, matched_amount numeric, payments numeric)
    LANGUAGE sql STABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  WITH pay AS (
    SELECT s.bank_transaction_id AS tx, abs(sum(s.amount)) AS total, true AS same_currency
      FROM sales_invoice_payments s WHERE s.bank_transaction_id IS NOT NULL GROUP BY 1
    UNION ALL
    SELECT z.bank_transaction_id, sum(z.amount), bool_and(coalesce(k.currency, 'UAH') = b.currency)
      FROM purchase_invoice_payments z
      JOIN bank_transactions b ON b.id = z.bank_transaction_id
      JOIN ksef_imported_invoices k ON k.id = z.ksef_invoice_id
     GROUP BY 1
  )
  SELECT b.company_id, b.id, b.booking_date, b.amount, b.currency, b.matched_amount, pay.total
    FROM bank_transactions b JOIN pay ON pay.tx = b.id
   WHERE pay.same_currency AND abs(b.matched_amount - pay.total) > 0.005
     -- operację mogą pokrywać też dokumenty i wypłaty ze sklepu: wtedy suma samych wpłat jest mniejsza
     AND NOT EXISTS (SELECT 1 FROM documents x WHERE x.bank_transaction_id = b.id)
     AND NOT EXISTS (SELECT 1 FROM payu_transactions x WHERE x.bank_transaction_id = b.id)
     AND NOT EXISTS (SELECT 1 FROM shop_settlement_ops x WHERE x.bank_transaction_id = b.id)
  UNION ALL
  -- zajęta kwota bez żadnego powiązania (przerwane dopasowanie)
  SELECT b.company_id, b.id, b.booking_date, b.amount, b.currency, b.matched_amount, 0
    FROM bank_transactions b
   WHERE b.matched_amount > 0.005 AND b.financing_id IS NULL AND b.prepaid_account_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM sales_invoice_payments x WHERE x.bank_transaction_id = b.id)
     AND NOT EXISTS (SELECT 1 FROM purchase_invoice_payments x WHERE x.bank_transaction_id = b.id)
     AND NOT EXISTS (SELECT 1 FROM tax_obligation_payments x WHERE x.bank_transaction_id = b.id)
     AND NOT EXISTS (SELECT 1 FROM documents x WHERE x.bank_transaction_id = b.id)
     AND NOT EXISTS (SELECT 1 FROM payu_transactions x WHERE x.bank_transaction_id = b.id)
     AND NOT EXISTS (SELECT 1 FROM shop_settlement_ops x WHERE x.bank_transaction_id = b.id)
$$;
CREATE OR REPLACE FUNCTION public.misk_bank_match_purchase(p_tx uuid, p_company text, p_expected numeric, p_parts jsonb, p_user text) RETURNS numeric
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  t bank_transactions;
  p record;
  v_left numeric;
  v_number text;
BEGIN
  t := misk_bank_claim(p_tx, p_company, p_expected,
    (SELECT sum(round(coalesce((x->>'tx_amount')::numeric, (x->>'amount')::numeric), 2)) FROM jsonb_array_elements(p_parts) x));
  IF t.amount >= 0 THEN RAISE EXCEPTION 'Z fakturą zakupową można powiązać tylko wydatek'; END IF;
  FOR p IN SELECT (x->>'id')::uuid AS id, round((x->>'amount')::numeric, 2) AS amount,
                  coalesce((x->>'split_payment')::boolean, false) AS split, (x->>'vat_amount')::numeric AS vat, x->>'note' AS note
             FROM jsonb_array_elements(p_parts) x ORDER BY 1 LOOP
    SELECT round(coalesce(gross_amount, 0) - coalesce(paid_amount, 0), 2), coalesce(invoice_number, '')
      INTO v_left, v_number
      FROM ksef_imported_invoices WHERE id = p.id AND company_id = p_company FOR NO KEY UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono faktury zakupowej'; END IF;
    IF p.amount > v_left + 0.005 THEN
      RAISE EXCEPTION 'Faktura % ma do zapłaty tylko %', v_number, greatest(0, v_left);
    END IF;
    INSERT INTO purchase_invoice_payments (company_id, ksef_invoice_id, bank_transaction_id, amount, payment_date,
      split_payment, vat_amount, source, note, created_by)
    VALUES (p_company, p.id, p_tx, p.amount, t.booking_date, p.split, p.vat, 'bank_file', p.note, p_user);
    PERFORM misk_add_purchase_paid(p.id, p.amount, t.booking_date);
  END LOOP;
  RETURN t.matched_amount;
END $$;
CREATE OR REPLACE FUNCTION public.misk_bank_match_sales(p_tx uuid, p_company text, p_expected numeric, p_parts jsonb, p_note text, p_user text, p_confirm boolean DEFAULT false) RETURNS numeric
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  t bank_transactions;
  p record;
  i record;
  v_left numeric;
BEGIN
  t := misk_bank_claim(p_tx, p_company, p_expected,
    (SELECT sum(round((x->>'amount')::numeric, 2)) FROM jsonb_array_elements(p_parts) x));
  IF t.amount <= 0 THEN RAISE EXCEPTION 'Z fakturą sprzedaży można powiązać tylko wpływ'; END IF;
  FOR p IN SELECT x->>'source' AS source, (x->>'id')::uuid AS id, round((x->>'amount')::numeric, 2) AS amount
             FROM jsonb_array_elements(p_parts) x ORDER BY 2, 1 LOOP
    IF p.amount IS NULL OR p.amount <= 0 THEN RAISE EXCEPTION 'Kwota dopasowania musi być większa od zera'; END IF;
    SELECT * INTO i FROM misk_lock_sales_invoice(p.source, p.id, p_company, t.currency);
    v_left := greatest(0, round(i.o_due - i.o_paid, 2));
    IF p.amount > v_left + 0.005 AND NOT coalesce(p_confirm, false) THEN
      RAISE EXCEPTION 'Faktura % ma do zapłaty %, a wpłata to % %', i.o_number, v_left, p.amount, t.currency
        USING ERRCODE = 'MSK01';
    END IF;
    PERFORM misk_put_bank_payment(p.source, p.id, p_company, p_tx, p.amount, t.booking_date, p_note, p_user);
  END LOOP;
  RETURN t.matched_amount;
END $$;
CREATE OR REPLACE FUNCTION public.misk_bank_refund_sales(p_tx uuid, p_company text, p_expected numeric, p_parts jsonb, p_note text, p_user text, p_confirm boolean DEFAULT false) RETURNS numeric
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  t bank_transactions;
  p record;
  i record;
BEGIN
  t := misk_bank_claim(p_tx, p_company, p_expected,
    (SELECT sum(round((x->>'amount')::numeric, 2)) FROM jsonb_array_elements(p_parts) x));
  IF t.amount >= 0 THEN RAISE EXCEPTION 'Zwrotem dla klienta może być tylko wydatek'; END IF;
  FOR p IN SELECT x->>'source' AS source, (x->>'id')::uuid AS id, round((x->>'amount')::numeric, 2) AS amount
             FROM jsonb_array_elements(p_parts) x ORDER BY 2, 1 LOOP
    IF p.amount IS NULL OR p.amount <= 0 THEN RAISE EXCEPTION 'Kwota dopasowania musi być większa od zera'; END IF;
    SELECT * INTO i FROM misk_lock_sales_invoice(p.source, p.id, p_company, t.currency);
    IF p.amount > i.o_paid + 0.005 THEN
      RAISE EXCEPTION 'Klient zapłacił za fakturę % tylko %, więc nie można zwrócić %', i.o_number, round(i.o_paid, 2), p.amount;
    END IF;
    IF p.amount > i.o_paid - i.o_due + 0.005 AND NOT coalesce(p_confirm, false) THEN
      RAISE EXCEPTION 'Po tym zwrocie faktura % znów będzie miała do zapłaty % %', i.o_number,
        round(i.o_due - i.o_paid + p.amount, 2), t.currency USING ERRCODE = 'MSK01';
    END IF;
    PERFORM misk_put_bank_payment(p.source, p.id, p_company, p_tx, -p.amount, t.booking_date, p_note, p_user);
  END LOOP;
  RETURN t.matched_amount;
END $$;
CREATE OR REPLACE FUNCTION public.misk_bank_unmatch(p_tx uuid, p_company text, p_block boolean) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  p record;
  n integer := 0;
BEGIN
  PERFORM 1 FROM bank_transactions WHERE id = p_tx AND company_id = p_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono operacji'; END IF;
  FOR p IN SELECT id, invoice_id, ksef_invoice_id, archived_invoice_id FROM sales_invoice_payments
            WHERE bank_transaction_id = p_tx ORDER BY coalesce(invoice_id, ksef_invoice_id, archived_invoice_id) LOOP
    DELETE FROM sales_invoice_payments WHERE id = p.id;
    CONTINUE WHEN NOT FOUND;
    n := n + 1;
    PERFORM misk_recalc_sales_payments(
      CASE WHEN p.invoice_id IS NOT NULL THEN 'app' WHEN p.ksef_invoice_id IS NOT NULL THEN 'ksef' ELSE 'archive' END,
      coalesce(p.invoice_id, p.ksef_invoice_id, p.archived_invoice_id));
  END LOOP;
  FOR p IN SELECT id, ksef_invoice_id, amount FROM purchase_invoice_payments
            WHERE bank_transaction_id = p_tx ORDER BY ksef_invoice_id LOOP
    DELETE FROM purchase_invoice_payments WHERE id = p.id;
    CONTINUE WHEN NOT FOUND;
    n := n + 1;
    PERFORM misk_add_purchase_paid(p.ksef_invoice_id, -p.amount, NULL);
  END LOOP;
  IF p_block THEN
    UPDATE documents SET bank_transaction_id = NULL WHERE bank_transaction_id = p_tx;
    UPDATE bank_transactions SET matched_amount = 0, status = 'new', auto_matched_at = NULL, auto_match_blocked = true
     WHERE id = p_tx;
  ELSIF n > 0 THEN
    UPDATE bank_transactions SET matched_amount = 0,
      status = CASE WHEN prepaid_account_id IS NULL THEN 'new' ELSE status END
     WHERE id = p_tx;
  END IF;
  RETURN n;
END $$;
CREATE OR REPLACE FUNCTION public.misk_booking_accept_offer(p_offer uuid, p_company text, p_move uuid, p_row jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  o booking_offers;
  a booking_appointments;
BEGIN
  SELECT * INTO o FROM booking_offers WHERE id = p_offer AND company_id = p_company FOR UPDATE;
  IF NOT FOUND OR o.status <> 'open' THEN RETURN NULL; END IF;
  IF p_row->>'resource_id' IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM booking_resources WHERE id = (p_row->>'resource_id')::uuid AND company_id = p_company) THEN
    RAISE EXCEPTION 'Nie znaleziono stanowiska';
  END IF;
  IF p_move IS NULL THEN
    INSERT INTO booking_appointments (company_id, service_id, service_name, resource_id, contractor_key, customer_name,
      customer_phone, customer_email, channel, starts_at, ends_at, block_until, status, source, offer_id, notes, created_by)
    SELECT p_company, r.service_id, r.service_name, r.resource_id, r.contractor_key, r.customer_name,
      r.customer_phone, r.customer_email, r.channel, r.starts_at, r.ends_at, r.block_until, 'confirmed', r.source,
      p_offer, r.notes, r.created_by
      FROM jsonb_populate_record(NULL::booking_appointments, p_row) r
    RETURNING * INTO a;
  ELSE
    UPDATE booking_appointments x SET starts_at = r.starts_at, ends_at = r.ends_at, block_until = r.block_until,
      resource_id = r.resource_id, updated_at = now()
      FROM jsonb_populate_record(NULL::booking_appointments, p_row) r
     WHERE x.id = p_move AND x.company_id = p_company AND x.status = 'confirmed'
    RETURNING x.* INTO a;
    IF NOT FOUND THEN RAISE EXCEPTION 'Ta wizyta nie jest już aktywna'; END IF;
  END IF;
  UPDATE booking_offers SET status = 'accepted', appointment_id = a.id, updated_at = now() WHERE id = p_offer;
  UPDATE booking_waitlist SET status = 'booked' WHERE id = o.waitlist_id AND company_id = p_company;
  RETURN jsonb_build_object('id', a.id, 'token', a.token, 'starts_at', a.starts_at, 'resource_id', a.resource_id);
END $$;
CREATE OR REPLACE FUNCTION public.misk_car_split_follows_booking() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NEW.car_split IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.booking_type IS DISTINCT FROM 'cost' OR NEW.private_status IS NOT NULL THEN
    NEW.car_split := NULL;
  ELSIF TG_OP = 'UPDATE'
    AND NEW.car_split IS NOT DISTINCT FROM OLD.car_split
    AND (NEW.kpir_category IS DISTINCT FROM OLD.kpir_category OR NEW.vat_deduction IS DISTINCT FROM OLD.vat_deduction)
  THEN
    NEW.car_split := NULL;
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION public.misk_cash_count(p_company text, p_version text, p_kind text, p_date date, p_amount numeric, p_description text, p_user text, p_key text) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('misk-kasa:' || p_company, 0));
  SELECT id INTO v_id FROM company_cash_entries WHERE company_id = p_company AND request_key = p_key;
  IF FOUND THEN RETURN v_id; END IF;
  IF misk_cash_version(p_company) <> p_version THEN RETURN NULL; END IF;
  INSERT INTO company_cash_entries (company_id, kind, entry_date, amount, description, created_by, request_key)
  VALUES (p_company, p_kind, p_date, p_amount, p_description, p_user, p_key) RETURNING id INTO v_id;
  RETURN v_id;
END $$;
CREATE OR REPLACE FUNCTION public.misk_cash_version(p_company text) RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT count(*) || ':' || count(deleted_at) FROM company_cash_entries WHERE company_id = p_company
$$;
CREATE OR REPLACE FUNCTION public.misk_clear_activity_history(p_company text, p_before timestamp with time zone, p_actor text, p_label text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  n integer;
BEGIN
  IF p_company IS NULL OR p_before IS NULL OR coalesce(p_actor, '') = '' THEN
    RAISE EXCEPTION 'Brak firmy, daty albo osoby' USING ERRCODE = 'P0001';
  END IF;
  IF p_before > now() THEN
    RAISE EXCEPTION 'Data czyszczenia historii nie może być w przyszłości' USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('misk.activity_clear', 'on', true);
  DELETE FROM public.company_activity_log WHERE company_id = p_company AND created_at < p_before;
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM set_config('misk.activity_clear', 'off', true);
  INSERT INTO public.company_activity_log (company_id, actor, op_id, table_name, action, record_label, undoable, undo_block)
    VALUES (p_company, p_actor, 'clear:' || (extract(epoch FROM clock_timestamp()) * 1000)::bigint, 'company_activity_log',
            'DELETE', left(p_label, 500), false, left(p_label, 500));
  RETURN n;
END;
$$;
CREATE OR REPLACE FUNCTION public.misk_close_month(p_company text, p_month text, p_user text, p_snapshot jsonb, p_items jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
DECLARE
  v_now timestamptz := now();
  v_row public.month_closings;
BEGIN
  IF p_month !~ '^\d{4}-\d{2}$' THEN
    RAISE EXCEPTION 'invalid month' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('misk_month:' || p_company || ':' || p_month));

  INSERT INTO public.month_closings AS mc (
    company_id, month, status, closed_at, closed_by, reopened_at, reopened_by,
    snapshot, current_totals, items, last_check_at, updated_at
  ) VALUES (
    p_company, p_month, 'closed', v_now, p_user, NULL, NULL,
    coalesce(p_snapshot, '{}'::jsonb), coalesce(p_snapshot, '{}'::jsonb), coalesce(p_items, '{}'::jsonb), v_now, v_now
  )
  ON CONFLICT (company_id, month) DO UPDATE SET
    status = 'closed', closed_at = v_now, closed_by = p_user, reopened_at = NULL, reopened_by = NULL,
    snapshot = excluded.snapshot, current_totals = excluded.current_totals, items = excluded.items,
    last_check_at = v_now, updated_at = v_now
  RETURNING * INTO v_row;

  -- Stare, nieprzyjęte zmiany z poprzedniego zamknięcia są już ujęte w nowym wyniku
  UPDATE public.month_closing_changes
     SET acknowledged_at = v_now, acknowledged_by = p_user
   WHERE closing_id = v_row.id AND acknowledged_at IS NULL;

  UPDATE public.monthly_checklists
     SET month_status = 'miesiac_zamkniety', updated_at = v_now
   WHERE company_id = p_company AND month = p_month;

  RETURN to_jsonb(v_row);
END;
$_$;
CREATE OR REPLACE FUNCTION public.misk_companies_delete_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF coalesce(current_setting('misk.allow_company_purge', true), '') = 'on' THEN RETURN OLD; END IF;
  -- firmy demo (sprzątanie wersji demo)
  IF coalesce(OLD.is_demo, false) AND NOT coalesce(OLD.is_platform, false) THEN RETURN OLD; END IF;
  -- wycofanie zakładania: świeża firma, do której nikt nie został dopisany
  IF OLD.created_at > now() - interval '1 hour'
     AND NOT coalesce(OLD.is_platform, false)
     AND NOT EXISTS (SELECT 1 FROM public.company_users cu WHERE cu.company_id = OLD.id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Firmy % nie można usunąć bezpośrednio. Usuń ją w aplikacji (miękko), a trwale – funkcją misk_purge_company po terminie przechowywania.', OLD.id
    USING ERRCODE = 'P0001';
END;
$$;
CREATE OR REPLACE FUNCTION public.misk_companies_to_rematch(p_since date) RETURNS text[]
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  SELECT coalesce(array_agg(DISTINCT t.company_id::text), '{}')
    FROM bank_transactions t WHERE t.status = 'new' AND t.booking_date >= p_since
$$;
CREATE OR REPLACE FUNCTION public.misk_companies_truncate_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF coalesce(current_setting('misk.allow_company_purge', true), '') = 'on' THEN RETURN NULL; END IF;
  RAISE EXCEPTION 'Tabeli firm nie można wyczyścić (TRUNCATE)' USING ERRCODE = 'P0001';
END;
$$;
CREATE OR REPLACE FUNCTION public.misk_companies_with_bookings(p_from timestamp with time zone, p_to timestamp with time zone) RETURNS SETOF text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT company_id::text FROM public.booking_appointments
   WHERE status = 'confirmed' AND starts_at > p_from AND starts_at < p_to
  UNION
  SELECT company_id::text FROM public.booking_offers WHERE status = 'open'
$$;
CREATE OR REPLACE FUNCTION public.misk_companies_with_new_bank_tx(p_since date) RETURNS SETOF text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT DISTINCT company_id::text
    FROM public.bank_transactions
   WHERE status = 'new' AND booking_date >= p_since
$$;
CREATE OR REPLACE FUNCTION public.misk_company_legal_hold_until(p_company text) RETURNS date
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT CASE
           WHEN tax_y IS NULL AND pay_y IS NULL THEN NULL
           ELSE greatest(make_date(tax_y::int + 7, 1, 1), make_date(pay_y::int + 11, 1, 1))
         END
  FROM (
    SELECT
      greatest(
        -- faktury sprzedaży (bez szkiców), także anulowane – zostają w rejestrze
        (SELECT max(greatest(extract(year FROM issue_date), extract(year FROM sale_date)))
           FROM public.sales_invoices WHERE company_id = p_company AND status IS DISTINCT FROM 'draft'),
        -- księgi rachunkowe
        (SELECT max(extract(year FROM booking_date)) FROM public.gl_entries WHERE company_id = p_company AND status = 'posted'),
        -- faktury z KSeF (zakupy i sprzedaż): data wystawienia, księgowania, a gdy ich brak – wczytania
        (SELECT max(greatest(extract(year FROM coalesce(issue_date, created_at::date)), extract(year FROM booking_date)))
           FROM public.ksef_imported_invoices WHERE company_id = p_company),
        -- KPiR
        (SELECT max(extract(year FROM entry_date)) FROM public.kpir_entries WHERE company_id = p_company),
        -- dokumenty (zakupy spoza KSeF, paragony, umowy, zdjęcia faktur)
        (SELECT max(greatest(extract(year FROM coalesce(doc_date, ai_issue_date, created_at::date)),
                             extract(year FROM created_at)))
           FROM public.documents WHERE company_id = p_company),
        -- faktury archiwalne (przeniesione z innego programu)
        (SELECT max(extract(year FROM issue_date)) FROM public.archived_invoices WHERE company_id = p_company),
        -- kasa
        (SELECT max(extract(year FROM entry_date)) FROM public.company_cash_entries WHERE company_id = p_company),
        -- ewidencje VAT (JPK) i księgi w JPK
        (SELECT max(year) FROM public.jpk_files WHERE company_id = p_company),
        (SELECT max(year) FROM public.gl_jpk_files WHERE company_id = p_company),
        -- deklaracje podatkowe i ZUS
        (SELECT max(year) FROM public.tax_returns WHERE company_id = p_company),
        (SELECT max(tax_year) FROM public.pit_declarations WHERE company_id = p_company),
        (SELECT max(period_year) FROM public.zus_declarations WHERE company_id = p_company)
      ) AS tax_y,
      greatest(
        (SELECT max(greatest(extract(year FROM created_at), extract(year FROM pay_period_end), extract(year FROM payment_date)))
           FROM public.payroll_lists WHERE company_id = p_company),
        (SELECT max(extract(year FROM created_at)) FROM public.payroll_entries WHERE company_id = p_company)
      ) AS pay_y
  ) t
$$;
CREATE OR REPLACE FUNCTION public.misk_company_users_share_cascade() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF OLD.role = 'accountant' AND OLD.shared_by IS NULL THEN
    IF TG_OP = 'DELETE'
       OR NEW.role IS DISTINCT FROM 'accountant'
       OR NEW.shared_by IS NOT NULL
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.company_id IS DISTINCT FROM OLD.company_id THEN
      PERFORM public.misk_revoke_accountant_shares(OLD.company_id, OLD.user_id);
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION public.misk_correction_changed() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF TG_OP <> 'INSERT' AND OLD.kind LIKE 'KOR%' THEN
    PERFORM misk_refresh_corrected(OLD.company_id, OLD.corrected_invoice_id, OLD.corrected_ksef_number);
  END IF;
  IF TG_OP <> 'DELETE' AND NEW.kind LIKE 'KOR%' AND (TG_OP = 'INSERT'
     OR (NEW.corrected_invoice_id, NEW.corrected_ksef_number) IS DISTINCT FROM (OLD.corrected_invoice_id, OLD.corrected_ksef_number)
     OR OLD.kind NOT LIKE 'KOR%') THEN
    PERFORM misk_refresh_corrected(NEW.company_id, NEW.corrected_invoice_id, NEW.corrected_ksef_number);
  END IF;
  RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION public.misk_create_package_invoice(p_invoice jsonb, p_items jsonb, p_marker jsonb, p_lines jsonb DEFAULT '[]'::jsonb, p_replace uuid DEFAULT NULL::uuid) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $_$
DECLARE
  m misk_package_invoices := jsonb_populate_record(NULL::misk_package_invoices, p_marker);
  v_cols text;
  v_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('misk_package_invoice:' || m.company_id || ':' || m.month, 0));
  DELETE FROM misk_package_invoices
   WHERE company_id = m.company_id AND month = m.month AND (invoice_id IS NULL OR invoice_id = p_replace);
  IF EXISTS (SELECT 1 FROM misk_package_invoices WHERE company_id = m.company_id AND month = m.month) THEN
    RETURN NULL;
  END IF;
  -- Tylko podane kolumny: reszta dostaje wartości domyślne tabeli
  SELECT string_agg(format('%I', k), ', ') INTO v_cols FROM jsonb_object_keys(p_invoice) k;
  EXECUTE format('INSERT INTO sales_invoices (%s) SELECT %s FROM jsonb_populate_record(NULL::sales_invoices, $1) RETURNING id',
    v_cols, v_cols) INTO v_id USING p_invoice;
  PERFORM misk_replace_invoice_items(v_id, p_items);
  INSERT INTO misk_package_invoices
    (company_id, month, invoice_id, amount_net, created_by, package_code, billing_period, period_from, period_to, snapshot)
  VALUES (m.company_id, m.month, v_id, m.amount_net, m.created_by, m.package_code, m.billing_period, m.period_from,
    m.period_to, m.snapshot);
  INSERT INTO referral_invoice_lines (invoice_id, kind, code_id, amount_net, currency)
  SELECT v_id, l.kind, l.code_id, round(l.amount_net, 2), l.currency
    FROM jsonb_to_recordset(p_lines) AS l(kind text, code_id uuid, amount_net numeric, currency text)
   WHERE l.amount_net > 0;
  RETURN v_id;
END $_$;
CREATE OR REPLACE FUNCTION public.misk_delete_bank_payment(p_payment uuid, p_company text) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_tx uuid;
  p sales_invoice_payments;
BEGIN
  SELECT bank_transaction_id INTO v_tx FROM sales_invoice_payments WHERE id = p_payment AND company_id = p_company;
  IF v_tx IS NOT NULL THEN PERFORM 1 FROM bank_transactions WHERE id = v_tx FOR UPDATE; END IF;
  DELETE FROM sales_invoice_payments WHERE id = p_payment AND company_id = p_company RETURNING * INTO p;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM misk_recalc_sales_payments(
    CASE WHEN p.invoice_id IS NOT NULL THEN 'app' WHEN p.ksef_invoice_id IS NOT NULL THEN 'ksef' ELSE 'archive' END,
    coalesce(p.invoice_id, p.ksef_invoice_id, p.archived_invoice_id));
  IF v_tx IS NOT NULL THEN
    UPDATE bank_transactions SET matched_amount = greatest(0, matched_amount - abs(p.amount)),
      status = CASE WHEN status = 'matched' AND matched_amount - abs(p.amount) <= 0.005 THEN 'new' ELSE status END,
      auto_matched_at = NULL, auto_match_blocked = true
     WHERE id = v_tx;
  END IF;
  RETURN true;
END $$;
CREATE OR REPLACE FUNCTION public.misk_delete_recipe_sale(p_company text, p_id uuid) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_found boolean;
BEGIN
  DELETE FROM recipe_sales WHERE company_id = p_company AND id = p_id;
  v_found := FOUND;
  DELETE FROM warehouse_moves WHERE company_id = p_company AND sale_ref = 'danie:' || p_id;
  RETURN v_found;
END $$;
CREATE OR REPLACE FUNCTION public.misk_deleted_company_storage(p_company text, p_after text DEFAULT ''::text, p_limit integer DEFAULT 500) RETURNS TABLE(key text, bucket text, path text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF length(coalesce(p_company, '')) < 8 OR EXISTS (SELECT 1 FROM public.companies c WHERE c.id = p_company) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT o.id::text, o.bucket_id::text, o.name::text
      FROM storage.objects o
     WHERE p_company = ANY ((string_to_array(o.name, '/'))[1:array_length(string_to_array(o.name, '/'), 1) - 1])
       AND o.id::text > coalesce(p_after, '')
     ORDER BY o.id::text
     LIMIT least(greatest(coalesce(p_limit, 500), 1), 1000);
END;
$$;
CREATE OR REPLACE FUNCTION public.misk_financing_delete(p_company text, p_financing uuid) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  n integer;
BEGIN
  UPDATE company_financing SET deleted_at = now()
   WHERE id = p_financing AND company_id = p_company AND deleted_at IS NULL;
  IF NOT FOUND THEN RETURN 0; END IF;
  PERFORM 1 FROM bank_transactions WHERE financing_id = p_financing AND company_id = p_company ORDER BY id FOR UPDATE;
  UPDATE bank_transactions SET financing_id = NULL, status = 'new', matched_amount = 0
   WHERE financing_id = p_financing AND company_id = p_company;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
CREATE OR REPLACE FUNCTION public.misk_financing_pin(p_company text, p_financing uuid, p_txs uuid[]) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  n integer;
BEGIN
  PERFORM 1 FROM company_financing WHERE id = p_financing AND company_id = p_company AND deleted_at IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono wpisu'; END IF;
  PERFORM 1 FROM bank_transactions WHERE id = ANY (p_txs) AND company_id = p_company ORDER BY id FOR UPDATE;
  UPDATE bank_transactions SET financing_id = p_financing, status = 'matched', matched_amount = abs(amount)
   WHERE id = ANY (p_txs) AND company_id = p_company AND status = 'new' AND matched_amount <= 0.005;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
CREATE OR REPLACE FUNCTION public.misk_gl_replace_entry(p_company text, p_replace uuid, p_entries jsonb) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  e jsonb;
  v_id uuid;
BEGIN
  IF p_replace IS NOT NULL THEN
    DELETE FROM gl_entries WHERE id = p_replace AND company_id = p_company AND status = 'buffer';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Ten dowód właśnie się zmienił albo został zaksięgowany – odśwież stronę i spróbuj ponownie'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  FOR e IN SELECT x FROM jsonb_array_elements(p_entries) WITH ORDINALITY t(x, n) ORDER BY n LOOP
    INSERT INTO gl_entries (company_id, year, journal, doc_number, doc_date, operation_date, booking_date, description,
      counterparty_nip, counterparty_name, source_key, reversal_of, status, created_by)
    SELECT p_company, r.year, r.journal, r.doc_number, r.doc_date, r.operation_date, r.booking_date, r.description,
      r.counterparty_nip, r.counterparty_name, r.source_key, r.reversal_of, 'buffer', r.created_by
      FROM jsonb_populate_record(NULL::gl_entries, e->'entry') r
    RETURNING id INTO v_id;
    INSERT INTO gl_lines (company_id, entry_id, account_number, side, amount, description, counterparty_nip,
      counterparty_name, settlement_doc, due_date)
    SELECT p_company, v_id, r.account_number, r.side, r.amount, r.description, r.counterparty_nip,
      r.counterparty_name, r.settlement_doc, r.due_date
      FROM jsonb_populate_recordset(NULL::gl_lines, e->'lines') r;
  END LOOP;
  RETURN v_id;
END $$;
CREATE OR REPLACE FUNCTION public.misk_import_payroll_list(p_company text, p_list uuid, p_name text, p_head jsonb, p_rows jsonb, p_seen uuid[], p_drop uuid[], p_user text) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $_$
DECLARE
  v_list uuid := p_list;
  v_status text;
  v_cols text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('payroll_list:' || p_company || ':' || p_name, 0));
  IF v_list IS NULL THEN
    IF EXISTS (SELECT 1 FROM payroll_lists WHERE company_id = p_company AND name = p_name) THEN
      RAISE EXCEPTION 'Ta lista płac właśnie powstała – odśwież stronę i sprawdź ją' USING ERRCODE = 'MSK02';
    END IF;
    INSERT INTO payroll_lists (company_id, name, created_by, pay_period_start, pay_period_end)
    VALUES (p_company, p_name, p_user, (p_head->>'pay_period_start')::date, (p_head->>'pay_period_end')::date)
    RETURNING id INTO v_list;
  ELSE
    SELECT status INTO v_status FROM payroll_lists WHERE id = v_list AND company_id = p_company FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Nie ma listy płac %', v_list; END IF;
    IF v_status IN ('paid', 'booked', 'archived')
       OR (SELECT coalesce(array_agg(id ORDER BY id), '{}') FROM payroll_entries WHERE payroll_list_id = v_list)
          IS DISTINCT FROM (SELECT coalesce(array_agg(x ORDER BY x), '{}') FROM unnest(p_seen) x) THEN
      RAISE EXCEPTION 'Ta lista płac właśnie się zmieniła – odśwież stronę i wgraj PDF ponownie' USING ERRCODE = 'MSK02';
    END IF;
    DELETE FROM payroll_entries WHERE payroll_list_id = v_list AND id = ANY (p_drop);
  END IF;
  SELECT string_agg(quote_ident(c.column_name), ', ' ORDER BY c.ordinal_position) INTO v_cols
    FROM information_schema.columns c
   WHERE c.table_schema = 'public' AND c.table_name = 'payroll_entries'
     AND c.column_name NOT IN ('payroll_list_id', 'company_id')
     AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_rows) r WHERE r ? c.column_name);
  EXECUTE format('INSERT INTO payroll_entries (payroll_list_id, company_id, %1$s)
                  SELECT $1, $2, %1$s FROM jsonb_populate_recordset(NULL::payroll_entries, $3)', v_cols)
    USING v_list, p_company, p_rows;
  UPDATE payroll_lists l SET
      pay_period_start = (p_head->>'pay_period_start')::date, pay_period_end = (p_head->>'pay_period_end')::date,
      payment_date = (p_head->>'payment_date')::date, status = p_head->>'status', notes = p_head->>'notes',
      total_gross = s.gross, total_net = s.net, total_company_contributions = s.zus, updated_at = now()
    FROM (SELECT coalesce(sum(gross_salary + bonuses), 0) AS gross, coalesce(sum(net_salary), 0) AS net,
                 coalesce(sum(zus_employer), 0) AS zus FROM payroll_entries WHERE payroll_list_id = v_list) s
   WHERE l.id = v_list;
  RETURN v_list;
END $_$;
CREATE OR REPLACE FUNCTION public.misk_infra_db_stats() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT jsonb_build_object(
    'database', current_database(),
    'db_bytes', pg_database_size(current_database()),
    'pg_version', current_setting('server_version'),
    'max_connections', current_setting('max_connections')::int,
    'connections', (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()),
    'active_connections', (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'active'),
    'shared_buffers_bytes', (SELECT setting::bigint * 8192 FROM pg_settings WHERE name = 'shared_buffers'),
    'effective_cache_size_bytes', (SELECT setting::bigint * 8192 FROM pg_settings WHERE name = 'effective_cache_size'),
    'work_mem_bytes', (SELECT setting::bigint * 1024 FROM pg_settings WHERE name = 'work_mem'),
    'maintenance_work_mem_bytes', (SELECT setting::bigint * 1024 FROM pg_settings WHERE name = 'maintenance_work_mem'),
    'cache_hit_pct', (
      SELECT round(100.0 * sum(blks_hit) / nullif(sum(blks_hit) + sum(blks_read), 0), 2)
      FROM pg_stat_database WHERE datname = current_database()
    ),
    'tables', COALESCE((
      SELECT jsonb_agg(t ORDER BY (t->>'total_bytes')::bigint DESC)
      FROM (
        SELECT jsonb_build_object(
          'name', n.nspname || '.' || c.relname,
          'total_bytes', pg_total_relation_size(c.oid),
          'table_bytes', pg_relation_size(c.oid),
          'index_bytes', pg_indexes_size(c.oid),
          'rows', greatest(c.reltuples, 0)::bigint
        ) AS t
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind IN ('r', 'm', 'p')
          AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
        ORDER BY pg_total_relation_size(c.oid) DESC
        LIMIT 15
      ) s
    ), '[]'::jsonb),
    'indexes', COALESCE((
      SELECT jsonb_agg(i ORDER BY (i->>'bytes')::bigint DESC)
      FROM (
        SELECT jsonb_build_object(
          'name', n.nspname || '.' || c.relname,
          'table', t.relname,
          'method', am.amname,
          'bytes', pg_relation_size(c.oid)
        ) AS i
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_index x ON x.indexrelid = c.oid
        JOIN pg_class t ON t.oid = x.indrelid
        JOIN pg_am am ON am.oid = c.relam
        WHERE c.relkind = 'i' AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
        ORDER BY pg_relation_size(c.oid) DESC
        LIMIT 10
      ) s
    ), '[]'::jsonb)
  );
$$;
CREATE OR REPLACE FUNCTION public.misk_jobs_claim(p_kind text, p_limit integer, p_lease_seconds integer, p_max integer) RETURNS TABLE(key text, company_id text, attempts integer, token uuid)
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
#variable_conflict use_column
BEGIN
  -- Przerwane p_max razy (np. firma, przy której funkcja kończy się z braku pamięci): odpada, żeby nie wracać bez końca
  UPDATE misk_jobs j
     SET dead = true, lease_token = NULL, lease_until = NULL,
         last_error = coalesce(j.last_error, 'Zadanie przerwane w trakcie ' || j.attempts || ' razy')
   WHERE (j.kind, j.key) IN (
     SELECT x.kind, x.key FROM misk_jobs x
      WHERE x.kind = p_kind AND x.done_at IS NULL AND NOT x.dead AND x.attempts >= p_max
        AND (x.lease_until IS NULL OR x.lease_until < now())
      FOR UPDATE SKIP LOCKED);
  RETURN QUERY
  WITH picked AS (
    SELECT x.kind, x.key FROM misk_jobs x
     WHERE x.kind = p_kind AND x.done_at IS NULL AND NOT x.dead AND x.due_at <= now()
       AND (x.lease_until IS NULL OR x.lease_until < now())
     ORDER BY x.due_at, x.key
     LIMIT p_limit
     FOR UPDATE SKIP LOCKED
  )
  UPDATE misk_jobs j
     SET lease_token = gen_random_uuid(), lease_until = now() + make_interval(secs => p_lease_seconds),
         attempts = j.attempts + 1
    FROM picked p
   WHERE j.kind = p.kind AND j.key = p.key
  RETURNING j.key, j.company_id, j.attempts, j.lease_token;
END $$;
CREATE OR REPLACE FUNCTION public.misk_jobs_enqueue(p_kind text, p_items jsonb) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
DECLARE v_count integer;
BEGIN
  INSERT INTO misk_jobs (kind, key, company_id, due_at)
  SELECT DISTINCT ON (i.item->>'key') p_kind, i.item->>'key', c.id, now() + i.ord * interval '1 microsecond'
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS i(item, ord)
    LEFT JOIN companies c ON c.id = i.item->>'company_id'
   WHERE coalesce(i.item->>'key', '') <> ''
     AND (i.item->>'company_id' IS NULL OR c.id IS NOT NULL) -- firma skasowana między listą a zapisem
   ORDER BY i.item->>'key', i.ord
  ON CONFLICT (kind, key) DO UPDATE
     SET due_at = EXCLUDED.due_at, company_id = EXCLUDED.company_id, attempts = 0, done_at = NULL, dead = false,
         last_error = NULL, lease_token = NULL, lease_until = NULL
   WHERE misk_jobs.done_at IS NOT NULL OR misk_jobs.dead;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $$;
CREATE OR REPLACE FUNCTION public.misk_jobs_finish(p_kind text, p_key text, p_token uuid, p_error text, p_retry_seconds integer) RETURNS boolean
    LANGUAGE sql
    SET search_path TO 'public'
    AS $$
  UPDATE misk_jobs
     SET lease_token = NULL, lease_until = NULL, last_error = left(p_error, 500),
         done_at = CASE WHEN p_error IS NULL THEN now() END,
         last_ok_at = CASE WHEN p_error IS NULL THEN now() ELSE last_ok_at END,
         dead = p_error IS NOT NULL AND p_retry_seconds IS NULL,
         due_at = CASE WHEN p_error IS NOT NULL AND p_retry_seconds IS NOT NULL
                       THEN now() + make_interval(secs => p_retry_seconds) ELSE due_at END
   WHERE kind = p_kind AND key = p_key AND lease_token = p_token
  RETURNING true
$$;
CREATE OR REPLACE FUNCTION public.misk_jobs_stats(p_kind text) RETURNS TABLE(waiting bigint, running bigint, failed bigint)
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  SELECT count(*) FILTER (WHERE done_at IS NULL AND NOT dead AND due_at <= now() AND (lease_until IS NULL OR lease_until < now())),
         count(*) FILTER (WHERE done_at IS NULL AND NOT dead AND lease_until >= now()),
         count(*) FILTER (WHERE dead)
    FROM misk_jobs WHERE kind = p_kind
$$;
CREATE OR REPLACE FUNCTION public.misk_kopia_sejf_wlaczony() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT coalesce((SELECT rolcanlogin FROM pg_catalog.pg_roles WHERE rolname = 'misk_kopia_odczyt'), false)
$$;
CREATE OR REPLACE FUNCTION public.misk_kopia_zapisz_stan(p_source text, p_tier text, p_size bigint, p_duration integer, p_copies integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
BEGIN
  IF p_source !~ '^[a-z0-9-]{1,40}$' OR p_tier NOT IN ('6h', 'dzienna', 'tygodniowa')
     OR p_size IS NULL OR p_size <= 0 OR p_duration IS NULL OR p_duration < 0
     OR p_copies IS NULL OR p_copies NOT BETWEEN 1 AND 5 THEN
    RAISE EXCEPTION 'Nieprawidłowy stan kopii';
  END IF;
  INSERT INTO public.misk_backup_runs (source, tier, size_bytes, duration_s, copies, last_migration)
  VALUES (p_source, p_tier, p_size, p_duration, p_copies, (SELECT max(filename) FROM public.misk_applied_migrations));
  -- Historia na pół roku (4 kopie dziennie)
  DELETE FROM public.misk_backup_runs WHERE finished_at < now() - interval '180 days';
END $_$;
CREATE OR REPLACE FUNCTION public.misk_lock_sales_invoice(p_source text, p_id uuid, p_company text, p_currency text, OUT o_number text, OUT o_due numeric, OUT o_paid numeric) RETURNS record
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_gross numeric;
  v_ok boolean;
  v_currency text;
  v_status text;
  v_method text;
  v_date date;
  v_rows numeric;
BEGIN
  IF p_source = 'app' THEN
    SELECT coalesce(number, ''), gross_total, gross_total + corrections_total, coalesce(paid_amount, 0),
           status = 'issued' AND kind <> 'PRO', coalesce(currency, 'UAH'), payment_status, payment_method, coalesce(paid_at, issue_date)
      INTO o_number, v_gross, o_due, o_paid, v_ok, v_currency, v_status, v_method, v_date
      FROM sales_invoices WHERE id = p_id AND company_id = p_company FOR NO KEY UPDATE;
  ELSIF p_source = 'ksef' THEN
    SELECT coalesce(invoice_number, ''), coalesce(gross_amount, 0), coalesce(gross_amount, 0) + corrections_total, coalesce(paid_amount, 0),
           subject_type = 'Subject1' AND review_status NOT IN ('hidden', 'rejected'), coalesce(currency, 'UAH'),
           payment_status, payment_method, coalesce(paid_at, issue_date)
      INTO o_number, v_gross, o_due, o_paid, v_ok, v_currency, v_status, v_method, v_date
      FROM ksef_imported_invoices WHERE id = p_id AND company_id = p_company FOR NO KEY UPDATE;
  ELSE
    SELECT coalesce(number, ''), coalesce(gross_amount, 0), coalesce(gross_amount, 0), coalesce(paid_amount, 0),
           kind = 'sale', coalesce(currency, 'UAH'), payment_status, NULL, coalesce(paid_at, issue_date)
      INTO o_number, v_gross, o_due, o_paid, v_ok, v_currency, v_status, v_method, v_date
      FROM archived_invoices WHERE id = p_id AND company_id = p_company FOR NO KEY UPDATE;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono faktury'; END IF;
  IF NOT v_ok THEN
    RAISE EXCEPTION 'Wpłatę można połączyć tylko z wystawioną fakturą sprzedaży (% jest szkicem, pro formą albo jest anulowana)', o_number;
  END IF;
  IF v_gross <= 0 THEN
    RAISE EXCEPTION '% to korekta na minus. Połącz operację z fakturą, której dotyczy ta korekta', o_number;
  END IF;
  IF v_currency <> coalesce(p_currency, 'UAH') THEN
    RAISE EXCEPTION 'Faktura % jest w walucie %, a operacja w %', o_number, v_currency, coalesce(p_currency, 'UAH');
  END IF;
  o_due := greatest(0, o_due);
  IF v_status = 'paid' THEN o_paid := greatest(o_paid, o_due); END IF;
  SELECT coalesce(sum(amount), 0) INTO v_rows FROM sales_invoice_payments
   WHERE CASE p_source WHEN 'app' THEN invoice_id WHEN 'ksef' THEN ksef_invoice_id ELSE archived_invoice_id END = p_id;
  IF o_paid - v_rows > 0.005 THEN
    INSERT INTO sales_invoice_payments (company_id, invoice_id, ksef_invoice_id, archived_invoice_id, amount,
      payment_date, method, kind, source, note)
    VALUES (p_company, CASE WHEN p_source = 'app' THEN p_id END, CASE WHEN p_source = 'ksef' THEN p_id END,
      CASE WHEN p_source NOT IN ('app', 'ksef') THEN p_id END, o_paid - v_rows, v_date,
      CASE WHEN v_method IN ('cash', 'card') THEN v_method ELSE 'transfer' END, 'payment', 'manual', 'Zapłata zapisana na fakturze');
  END IF;
END $$;
CREATE OR REPLACE FUNCTION public.misk_payu_match(p_tx uuid, p_company text, p_source text, p_invoice uuid, p_number text, p_amount numeric, p_method text, p_note text, p_user text) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  t payu_transactions;
  v_payment uuid;
BEGIN
  SELECT * INTO t FROM payu_transactions WHERE id = p_tx AND company_id = p_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono wpłaty PayU'; END IF;
  IF t.kind <> 'payment' OR t.amount <= 0 THEN RAISE EXCEPTION 'Do faktury można przypisać tylko wpłatę'; END IF;
  IF t.status = 'matched' THEN RAISE EXCEPTION 'Ta wpłata jest już przypisana do faktury'; END IF;
  IF coalesce(round(p_amount, 2), 0) <= 0 OR round(p_amount, 2) > t.amount THEN
    RAISE EXCEPTION 'Kwota przypisania musi być większa od zera i nie większa niż wpłata PayU';
  END IF;

  IF p_source = 'app' THEN
    PERFORM 1 FROM sales_invoices WHERE id = p_invoice AND company_id = p_company FOR NO KEY UPDATE;
  ELSIF p_source = 'ksef' THEN
    PERFORM 1 FROM ksef_imported_invoices
      WHERE id = p_invoice AND company_id = p_company AND subject_type = 'Subject1' FOR NO KEY UPDATE;
  ELSIF p_source = 'archive' THEN
    PERFORM 1 FROM archived_invoices
      WHERE id = p_invoice AND company_id = p_company AND kind = 'sale' FOR NO KEY UPDATE;
  ELSE
    RAISE EXCEPTION 'Nieznany rodzaj faktury';
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie ma takiej faktury w tej firmie'; END IF;

  INSERT INTO sales_invoice_payments (company_id, invoice_id, ksef_invoice_id, archived_invoice_id, amount, payment_date,
    method, kind, source, note, created_by)
  VALUES (p_company, CASE WHEN p_source = 'app' THEN p_invoice END, CASE WHEN p_source = 'ksef' THEN p_invoice END,
    CASE WHEN p_source = 'archive' THEN p_invoice END, round(p_amount, 2), t.op_date, p_method, 'payment', 'payu',
    p_note, p_user)
  RETURNING id INTO v_payment;

  UPDATE payu_transactions SET status = 'matched', invoice_source = p_source, invoice_id = p_invoice,
    invoice_number = p_number, payment_id = v_payment, matched_by = p_user, matched_at = now() WHERE id = p_tx;
  PERFORM misk_recalc_sales_payments(p_source, p_invoice);
  RETURN v_payment;
END $$;
CREATE OR REPLACE FUNCTION public.misk_prepaid_restart(p_account uuid, p_company text, p_invoices uuid[], p_start date) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  p record;
  n integer := 0;
BEGIN
  PERFORM 1 FROM supplier_prepaid_accounts WHERE id = p_account AND company_id = p_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono konta przedpłatowego'; END IF;
  PERFORM 1 FROM bank_transactions b
    WHERE b.company_id = p_company AND (b.prepaid_account_id = p_account
       OR b.id IN (SELECT z.bank_transaction_id FROM purchase_invoice_payments z
                    WHERE z.ksef_invoice_id = ANY (p_invoices) AND z.source = 'prepaid'))
    ORDER BY b.id FOR UPDATE;
  FOR p IN SELECT id, ksef_invoice_id, bank_transaction_id, amount FROM purchase_invoice_payments
            WHERE ksef_invoice_id = ANY (p_invoices) AND company_id = p_company AND source = 'prepaid'
            ORDER BY ksef_invoice_id, id LOOP
    DELETE FROM purchase_invoice_payments WHERE id = p.id;
    CONTINUE WHEN NOT FOUND;
    n := n + 1;
    PERFORM misk_add_purchase_paid(p.ksef_invoice_id, -p.amount, NULL);
    -- zasilenie z innego konta tego samego dostawcy oddaje tylko swoją część
    UPDATE bank_transactions SET matched_amount = greatest(0, matched_amount - p.amount)
     WHERE id = p.bank_transaction_id AND prepaid_account_id IS DISTINCT FROM p_account;
  END LOOP;
  UPDATE ksef_imported_invoices SET payment_method = NULL
   WHERE id = ANY (p_invoices) AND company_id = p_company AND payment_method IN ('prepaid', 'user')
     AND payment_status <> 'paid';
  UPDATE bank_transactions SET matched_amount = 0 WHERE prepaid_account_id = p_account AND company_id = p_company;
  UPDATE supplier_prepaid_accounts SET start_date = p_start, updated_at = now() WHERE id = p_account;
  RETURN n;
END $$;
CREATE OR REPLACE FUNCTION public.misk_prepaid_settle(p_account uuid, p_company text, p_parts jsonb, p_user text) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  p record;
  v_done uuid[] := '{}';
  v_sum numeric := 0;
BEGIN
  PERFORM 1 FROM supplier_prepaid_accounts WHERE id = p_account AND company_id = p_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono konta przedpłatowego'; END IF;
  PERFORM 1 FROM bank_transactions
    WHERE id IN (SELECT (x->>'tx')::uuid FROM jsonb_array_elements(p_parts) x) ORDER BY id FOR UPDATE;
  PERFORM 1 FROM ksef_imported_invoices
    WHERE id IN (SELECT (x->>'invoice')::uuid FROM jsonb_array_elements(p_parts) x) ORDER BY id FOR NO KEY UPDATE;
  FOR p IN SELECT (x->>'tx')::uuid AS tx, (x->>'invoice')::uuid AS invoice, round((x->>'amount')::numeric, 2) AS amount,
                  (x->>'date')::date AS day, x->>'note' AS note
             FROM jsonb_array_elements(p_parts) WITH ORDINALITY e(x, n) ORDER BY n LOOP
    CONTINUE WHEN p.amount <= 0 OR NOT EXISTS (
      SELECT 1 FROM ksef_imported_invoices WHERE id = p.invoice AND company_id = p_company AND subject_type = 'Subject2'
         AND p.amount <= round(coalesce(gross_amount, 0) - coalesce(paid_amount, 0), 2) + 0.005);
    IF p.tx IS NOT NULL THEN
      UPDATE bank_transactions SET matched_amount = matched_amount + p.amount
       WHERE id = p.tx AND company_id = p_company AND prepaid_account_id = p_account AND status <> 'ignored'
         AND amount < 0 AND p.amount <= abs(amount) - matched_amount + 0.005;
      CONTINUE WHEN NOT FOUND;
    END IF;
    INSERT INTO purchase_invoice_payments (company_id, ksef_invoice_id, bank_transaction_id, amount, payment_date,
      split_payment, source, note, created_by)
    VALUES (p_company, p.invoice, p.tx, p.amount, p.day, false, 'prepaid', p.note, p_user);
    PERFORM misk_add_purchase_paid(p.invoice, p.amount, p.day);
    v_done := v_done || p.invoice;
    v_sum := v_sum + p.amount;
  END LOOP;
  UPDATE ksef_imported_invoices SET own_check = NULL WHERE id = ANY (v_done) AND own_check = 'ask';
  UPDATE ksef_imported_invoices SET payment_method = 'prepaid'
   WHERE id = ANY (v_done) AND payment_status = 'paid' AND payment_method IS NULL;
  RETURN jsonb_build_object('invoices', (SELECT count(DISTINCT x) FROM unnest(v_done) x), 'amount', v_sum);
END $$;
CREATE OR REPLACE FUNCTION public.misk_prepaid_unmark(p_tx uuid, p_company text, p_account uuid) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  PERFORM 1 FROM bank_transactions
    WHERE id = p_tx AND company_id = p_company AND prepaid_account_id = p_account FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM misk_bank_unmatch(p_tx, p_company, false);
  UPDATE bank_transactions SET prepaid_account_id = NULL, status = 'new', matched_amount = 0 WHERE id = p_tx;
  RETURN true;
END $$;
CREATE OR REPLACE FUNCTION public.misk_prepaid_unsettle(p_payment uuid, p_company text) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_tx uuid;
  p purchase_invoice_payments;
BEGIN
  SELECT bank_transaction_id INTO v_tx FROM purchase_invoice_payments
   WHERE id = p_payment AND company_id = p_company AND source = 'prepaid';
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM 1 FROM bank_transactions WHERE id = v_tx FOR UPDATE;
  DELETE FROM purchase_invoice_payments WHERE id = p_payment AND company_id = p_company AND source = 'prepaid'
    RETURNING * INTO p;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM misk_add_purchase_paid(p.ksef_invoice_id, -p.amount, NULL);
  UPDATE ksef_imported_invoices SET payment_method = 'user' WHERE id = p.ksef_invoice_id;
  UPDATE bank_transactions SET matched_amount = greatest(0, matched_amount - p.amount) WHERE id = p.bank_transaction_id;
  RETURN true;
END $$;
CREATE OR REPLACE FUNCTION public.misk_purge_company(p_company text, p_actor_id text, p_actor_name text, p_confirm text, p_legal_hold_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  c record;
  hold date;
  confirmed boolean;
  rest jsonb;
BEGIN
  IF coalesce(p_company, '') = '' OR coalesce(p_actor_id, '') = '' THEN
    RAISE EXCEPTION 'Brak firmy albo osoby' USING ERRCODE = 'P0001';
  END IF;
  SELECT id, name, nip, deleted_at, retain_until, coalesce(is_platform, false) AS is_platform
    INTO c FROM public.companies WHERE id = p_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie ma takiej firmy' USING ERRCODE = 'P0002'; END IF;
  IF c.is_platform THEN RAISE EXCEPTION 'Firmy MiSK nie można usunąć' USING ERRCODE = 'P0001'; END IF;
  IF c.deleted_at IS NULL THEN
    RAISE EXCEPTION 'Najpierw usuń firmę miękko (trafi do listy usuniętych)' USING ERRCODE = 'P0001';
  END IF;
  IF c.retain_until IS NOT NULL AND c.retain_until > now() THEN
    RAISE EXCEPTION 'Termin przechowywania danych firmy mija %', to_char(c.retain_until, 'YYYY-MM-DD') USING ERRCODE = 'P0001';
  END IF;
  confirmed := CASE
    WHEN coalesce(regexp_replace(c.nip, '\D', '', 'g'), '') <> ''
      THEN regexp_replace(coalesce(p_confirm, ''), '\D', '', 'g') = regexp_replace(c.nip, '\D', '', 'g')
    ELSE btrim(coalesce(p_confirm, '')) = c.name
  END;
  IF NOT confirmed THEN RAISE EXCEPTION 'Potwierdzenie (NIP albo nazwa) nie zgadza się z firmą' USING ERRCODE = 'P0001'; END IF;
  hold := public.misk_company_legal_hold_until(p_company);
  IF hold IS NOT NULL AND hold > current_date AND length(btrim(coalesce(p_legal_hold_reason, ''))) < 10 THEN
    RAISE EXCEPTION 'Firma ma dokumenty księgowe w okresie przechowywania (do %). Podaj powód trwałego usunięcia.', hold
      USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.company_admin_events (company_id, company_name, company_nip, action, actor_id, actor_name, details)
  VALUES (c.id, c.name, c.nip, 'purged', p_actor_id, p_actor_name,
          jsonb_build_object('deleted_at', c.deleted_at, 'retain_until', c.retain_until,
                             'legal_hold_until', hold, 'legal_hold_reason', nullif(btrim(coalesce(p_legal_hold_reason, '')), '')));

  PERFORM set_config('misk.allow_company_purge', 'on', true);
  PERFORM set_config('misk.activity_clear', 'on', true);
  -- dziennik działań nie zapisuje kopii kasowanych wierszy (zostałyby w nim dane firmy)
  PERFORM set_config('misk.undo_running', 'on', true);
  DELETE FROM public.companies WHERE id = p_company;
  rest := public.misk_purge_company_rest(p_company);
  PERFORM set_config('misk.allow_company_purge', 'off', true);
  PERFORM set_config('misk.activity_clear', 'off', true);
  PERFORM set_config('misk.undo_running', 'off', true);
  RETURN jsonb_build_object('purged', c.id, 'legal_hold_until', hold, 'rest', rest);
END;
$$;
CREATE OR REPLACE FUNCTION public.misk_purge_company_rest(p_company text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $_$
DECLARE
  todo text[];
  later text[];
  t text;
  n bigint;
  done jsonb := '{}'::jsonb;
BEGIN
  IF coalesce(current_setting('misk.allow_company_purge', true), '') <> 'on' THEN
    RAISE EXCEPTION 'Tylko w trakcie trwałego usunięcia firmy' USING ERRCODE = 'P0001';
  END IF;
  SELECT array_agg(c.relname::text ORDER BY c.relname) INTO todo
  FROM pg_class c
  JOIN pg_namespace ns ON ns.oid = c.relnamespace AND ns.nspname = 'public'
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'company_id' AND NOT a.attisdropped
  WHERE c.relkind IN ('r', 'p') AND NOT c.relispartition
    AND c.relname <> ALL (ARRAY['company_admin_events', 'superadmin_action_log'])
    AND NOT EXISTS (
      SELECT 1 FROM pg_constraint k
      WHERE k.conrelid = c.oid AND k.contype = 'f' AND k.confrelid = 'public.companies'::regclass
        AND k.confdeltype = 'c' AND a.attnum = ANY (k.conkey)
    );
  FOR pass IN 1..6 LOOP
    later := '{}';
    FOREACH t IN ARRAY coalesce(todo, '{}') LOOP
      BEGIN
        EXECUTE format('DELETE FROM public.%I WHERE company_id::text = $1', t) USING p_company;
        GET DIAGNOSTICS n = ROW_COUNT;
        IF n > 0 THEN done := done || jsonb_build_object(t, n); END IF;
      EXCEPTION WHEN foreign_key_violation THEN
        later := later || t;
      END;
    END LOOP;
    EXIT WHEN cardinality(later) = 0;
    todo := later;
  END LOOP;
  IF cardinality(later) > 0 THEN
    RAISE EXCEPTION 'Nie udało się usunąć danych firmy z tabel: %', array_to_string(later, ', ') USING ERRCODE = 'P0001';
  END IF;
  RETURN done;
END;
$_$;
CREATE OR REPLACE FUNCTION public.misk_purge_old_tenders(p_cutoff timestamp with time zone) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_count integer;
BEGIN
  DELETE FROM public.public_tenders t
   WHERE t.published_at < p_cutoff
     AND NOT EXISTS (
       SELECT 1 FROM public.public_tender_marks m WHERE m.tender_id = t.id AND m.status <> 'hidden'
     );
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
CREATE OR REPLACE FUNCTION public.misk_put_bank_payment(p_source text, p_id uuid, p_company text, p_tx uuid, p_amount numeric, p_date date, p_note text, p_user text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  UPDATE sales_invoice_payments SET amount = amount + p_amount
   WHERE bank_transaction_id = p_tx AND kind = 'payment'
     AND CASE p_source WHEN 'app' THEN invoice_id WHEN 'ksef' THEN ksef_invoice_id ELSE archived_invoice_id END = p_id;
  IF NOT FOUND THEN
    INSERT INTO sales_invoice_payments (company_id, invoice_id, ksef_invoice_id, archived_invoice_id, amount,
      payment_date, method, kind, source, bank_transaction_id, note, created_by)
    VALUES (p_company, CASE WHEN p_source = 'app' THEN p_id END, CASE WHEN p_source = 'ksef' THEN p_id END,
      CASE WHEN p_source NOT IN ('app', 'ksef') THEN p_id END, p_amount,
      p_date, 'transfer', 'payment', 'bank_file', p_tx, p_note, p_user);
  END IF;
  PERFORM misk_recalc_sales_payments(p_source, p_id);
END $$;
CREATE OR REPLACE FUNCTION public.misk_recalc_payroll_list(p_list uuid, p_company text, p_rows jsonb, p_gross numeric, p_net numeric, p_contributions numeric) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_status text;
  n integer;
BEGIN
  SELECT status INTO v_status FROM payroll_lists WHERE id = p_list AND company_id = p_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie ma listy płac %', p_list; END IF;
  IF v_status IN ('approved_by_accountant', 'paid', 'booked', 'archived') THEN RETURN NULL; END IF;
  n := misk_replace_payroll_entries(p_list, p_rows);
  UPDATE payroll_lists SET total_gross = p_gross, total_net = p_net, total_company_contributions = p_contributions,
    status = 'calculated', updated_at = now() WHERE id = p_list;
  RETURN n;
END $$;
CREATE OR REPLACE FUNCTION public.misk_recalc_sales_payments(p_source text, p_id uuid) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_gross numeric;
  v_corr numeric := 0;
  v_retention numeric;
  v_paid numeric;
  v_offset numeric;
  v_last date;
  v_release date;
  v_status text;
BEGIN
  IF p_source = 'app' THEN
    SELECT coalesce(gross_total, 0), corrections_total, coalesce(retention_amount, 0) INTO v_gross, v_corr, v_retention
      FROM sales_invoices WHERE id = p_id FOR NO KEY UPDATE;
  ELSIF p_source = 'ksef' THEN
    SELECT coalesce(gross_amount, 0), corrections_total, coalesce(retention_amount, 0) INTO v_gross, v_corr, v_retention
      FROM ksef_imported_invoices WHERE id = p_id AND subject_type = 'Subject1' FOR NO KEY UPDATE;
  ELSE
    SELECT coalesce(gross_amount, 0), coalesce(retention_amount, 0) INTO v_gross, v_retention
      FROM archived_invoices WHERE id = p_id AND kind = 'sale' FOR NO KEY UPDATE;
  END IF;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT coalesce(sum(amount), 0),
         coalesce(sum(amount) FILTER (WHERE method = 'compensation'
           AND (kind = 'retention_release' OR coalesce(note, '') NOT LIKE 'Коригування %')), 0),
         max(payment_date),
         max(payment_date) FILTER (WHERE kind = 'retention_release')
    INTO v_paid, v_offset, v_last, v_release
    FROM sales_invoice_payments
   WHERE CASE p_source WHEN 'app' THEN invoice_id WHEN 'ksef' THEN ksef_invoice_id ELSE archived_invoice_id END = p_id;

  v_status := CASE WHEN v_gross > 0 AND v_paid > 0.005 AND v_paid >= v_gross + v_corr - 0.005 THEN 'paid'
                   WHEN v_paid > 0.005 THEN 'partial' ELSE 'unpaid' END;
  IF v_status <> 'paid' THEN v_last := NULL; END IF;
  v_release := CASE WHEN v_retention > 0 AND v_status = 'paid' THEN coalesce(v_release, v_last) END;

  IF p_source = 'app' THEN
    UPDATE sales_invoices SET paid_amount = v_paid, offset_amount = v_offset, payment_status = v_status,
      paid_at = v_last, retention_released_at = v_release, updated_at = now() WHERE id = p_id;
  ELSIF p_source = 'ksef' THEN
    UPDATE ksef_imported_invoices SET paid_amount = v_paid, offset_amount = v_offset, payment_status = v_status,
      paid_at = v_last, retention_released_at = v_release WHERE id = p_id;
  ELSE
    UPDATE archived_invoices SET paid_amount = v_paid, offset_amount = v_offset, payment_status = v_status,
      paid_at = v_last, retention_released_at = v_release WHERE id = p_id;
  END IF;
END $$;
CREATE OR REPLACE FUNCTION public.misk_recurring_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('misk-harmonogram:' || NEW.company_id, 0));
  IF EXISTS (
    SELECT 1 FROM public.recurring_invoices r
     WHERE r.company_id = NEW.company_id AND r.active
       AND r.template_invoice_id IS NOT DISTINCT FROM NEW.template_invoice_id
       AND r.buyer_company_id IS NOT DISTINCT FROM NEW.buyer_company_id
       AND r.service_items IS NOT DISTINCT FROM NEW.service_items
       AND r.frequency = NEW.frequency AND r.interval_count = NEW.interval_count AND r.next_run = NEW.next_run
  ) THEN
    RAISE EXCEPTION 'recurring_schedule_exists' USING ERRCODE = '23P01';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.misk_refresh_corrected(p_company text, p_invoice uuid, p_ksef text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  r record;
BEGIN
  IF p_invoice IS NOT NULL THEN
    PERFORM misk_refresh_corrections('app', p_invoice);
  ELSIF nullif(p_ksef, '') IS NOT NULL THEN
    FOR r IN SELECT 'app' AS source, id FROM sales_invoices WHERE company_id = p_company AND ksef_number = p_ksef
             UNION ALL
             SELECT 'ksef', id FROM ksef_imported_invoices
              WHERE company_id = p_company AND ksef_number = p_ksef AND subject_type = 'Subject1' LOOP
      PERFORM misk_refresh_corrections(r.source, r.id);
    END LOOP;
  END IF;
END $$;
CREATE OR REPLACE FUNCTION public.misk_refresh_corrections(p_source text, p_id uuid) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_company text;
  v_ksef text;
  v_gross numeric;
  v_old numeric;
  v_new numeric;
  v_paid numeric;
  v_status text;
  v_last date;
BEGIN
  -- najpierw blokada faktury, potem suma: dwie korekty naraz nie zgubią się nawzajem
  IF p_source = 'app' THEN
    SELECT company_id, ksef_number, coalesce(gross_total, 0), corrections_total, coalesce(paid_amount, 0), payment_status
      INTO v_company, v_ksef, v_gross, v_old, v_paid, v_status
      FROM sales_invoices WHERE id = p_id FOR NO KEY UPDATE;
  ELSE
    SELECT company_id, ksef_number, coalesce(gross_amount, 0), corrections_total, coalesce(paid_amount, 0), payment_status
      INTO v_company, v_ksef, v_gross, v_old, v_paid, v_status
      FROM ksef_imported_invoices WHERE id = p_id AND subject_type = 'Subject1' FOR NO KEY UPDATE;
  END IF;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT coalesce(sum(k.gross_total), 0) INTO v_new
    FROM sales_invoices k
   WHERE k.company_id = v_company AND k.status = 'issued' AND k.kind LIKE 'KOR%' AND k.gross_total < 0
     AND coalesce(k.ksef_status, '') NOT IN ('rejected', 'error') AND k.id <> p_id
     AND ((p_source = 'app' AND k.corrected_invoice_id = p_id)
       OR (k.corrected_invoice_id IS NULL AND nullif(v_ksef, '') IS NOT NULL AND k.corrected_ksef_number = v_ksef));
  IF v_new = v_old THEN RETURN; END IF;

  -- Wpłaty się nie zmieniają, zmienia się tylko to, czy wystarczają
  IF v_gross > 0 AND v_status <> 'paid' AND v_paid > 0.005 AND v_paid >= v_gross + v_new - 0.005 THEN
    v_status := 'paid';
    SELECT max(payment_date) INTO v_last FROM sales_invoice_payments
     WHERE CASE p_source WHEN 'app' THEN invoice_id ELSE ksef_invoice_id END = p_id;
  ELSIF v_status = 'paid' AND v_paid >= v_gross + v_old - 0.005 AND v_paid < v_gross + v_new - 0.005 THEN
    v_status := CASE WHEN v_paid > 0.005 THEN 'partial' ELSE 'unpaid' END;
  ELSE
    v_status := NULL;
  END IF;
  IF p_source = 'app' THEN
    UPDATE sales_invoices SET corrections_total = v_new, payment_status = coalesce(v_status, payment_status),
      paid_at = CASE WHEN v_status IS NULL THEN paid_at WHEN v_status = 'paid' THEN coalesce(v_last, paid_at) END
     WHERE id = p_id;
  ELSE
    UPDATE ksef_imported_invoices SET corrections_total = v_new, payment_status = coalesce(v_status, payment_status),
      paid_at = CASE WHEN v_status IS NULL THEN paid_at WHEN v_status = 'paid' THEN coalesce(v_last, paid_at) END
     WHERE id = p_id;
  END IF;
END $$;
CREATE OR REPLACE FUNCTION public.misk_reopen_month(p_company text, p_month text, p_user text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_now timestamptz := now();
  v_row public.month_closings;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('misk_month:' || p_company || ':' || p_month));
  UPDATE public.month_closings
     SET status = 'reopened', reopened_at = v_now, reopened_by = p_user, updated_at = v_now
   WHERE company_id = p_company AND month = p_month
  RETURNING * INTO v_row;
  IF v_row.id IS NULL THEN
    RETURN NULL;
  END IF;
  UPDATE public.monthly_checklists
     SET month_status = 'w_trakcie_ksiegowania', updated_at = v_now
   WHERE company_id = p_company AND month = p_month AND month_status = 'miesiac_zamkniety';
  RETURN to_jsonb(v_row);
END;
$$;
CREATE OR REPLACE FUNCTION public.misk_replace_payroll_entries(p_list_id uuid, p_rows jsonb) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
DECLARE
  v_cols text;
  v_count integer := 0;
  v_status text;
BEGIN
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'p_rows musi być tablicą JSON';
  END IF;
  SELECT status INTO v_status FROM public.payroll_lists WHERE id = p_list_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nie ma listy płac %', p_list_id;
  END IF;
  -- Lista zatwierdzona / wypłacona / zaksięgowana: bez przeliczenia (jak w API, ale pod blokadą wiersza)
  IF v_status IN ('approved_by_accountant', 'paid', 'booked', 'archived') THEN
    RAISE EXCEPTION 'Lista jest zatwierdzona albo wypłacona – nie można jej przeliczyć' USING ERRCODE = 'P0001';
  END IF;

  DELETE FROM public.payroll_entries WHERE payroll_list_id = p_list_id;
  IF jsonb_array_length(p_rows) = 0 THEN
    RETURN 0;
  END IF;

  SELECT string_agg(quote_ident(c.column_name), ', ' ORDER BY c.ordinal_position)
    INTO v_cols
    FROM information_schema.columns c
   WHERE c.table_schema = 'public'
     AND c.table_name = 'payroll_entries'
     AND c.column_name <> 'payroll_list_id'
     AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_rows) r WHERE r ? c.column_name);

  EXECUTE format(
    'INSERT INTO public.payroll_entries (payroll_list_id, %1$s) SELECT $1, %1$s FROM jsonb_populate_recordset(NULL::public.payroll_entries, $2)',
    v_cols
  ) USING p_list_id, p_rows;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$_$;
CREATE OR REPLACE FUNCTION public.misk_restore_ops(p_ops text[], p_by text, p_company text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
DECLARE
  l record;
  cur jsonb;
  later record;
  k text;
  cols text;
  sets text;
  cnt integer := 0;
  id_type text;
BEGIN
  PERFORM set_config('misk.undo_running', 'on', true);
  FOR l IN
    SELECT * FROM public.company_activity_log
    WHERE op_id = ANY(p_ops) AND company_id = p_company AND undone_at IS NULL
    ORDER BY id DESC
    FOR UPDATE
  LOOP
    IF NOT l.undoable THEN
      RAISE EXCEPTION '%', coalesce(l.undo_block, 'Tej zmiany nie da się przywrócić.') USING ERRCODE = 'P0001';
    END IF;
    IF to_regclass(format('public.%I', l.table_name)) IS NULL THEN
      RAISE EXCEPTION 'Tej zmiany nie da się już przywrócić.' USING ERRCODE = 'P0001';
    END IF;

    -- Ktoś inny zmienił ten rekord później?
    SELECT a.created_at, coalesce(u.name, u.email, 'inna osoba') AS who INTO later
    FROM public.company_activity_log a
    LEFT JOIN public.users u ON u.id::text = a.actor
    WHERE a.table_name = l.table_name AND a.row_key = l.row_key AND a.id > l.id
      AND a.undone_at IS NULL AND NOT (a.op_id = ANY(p_ops))
    ORDER BY a.id DESC LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'Nie da się przywrócić: „%” zmienił(a) potem %. Najpierw przywróć nowsze zmiany tego rekordu (są wyżej w historii) albo popraw ręcznie.',
        coalesce(l.record_label, 'rekord'), later.who USING ERRCODE = 'P0001';
    END IF;

    -- Porównanie w typie klucza (uuid albo text), żeby działał indeks klucza głównego zamiast odczytu całej tabeli
    SELECT format_type(a.atttypid, a.atttypmod) INTO id_type FROM pg_attribute a
     WHERE a.attrelid = format('public.%I', l.table_name)::regclass AND a.attname = 'id' AND NOT a.attisdropped;
    EXECUTE format('SELECT to_jsonb(t) FROM public.%I t WHERE t.id = $1::%s', l.table_name, id_type) INTO cur USING l.row_key;

    IF l.action = 'INSERT' THEN
      IF cur IS NOT NULL THEN
        EXECUTE format('DELETE FROM public.%I WHERE id = $1::%s', l.table_name, id_type) USING l.row_key;
      END IF;
    ELSIF l.action = 'UPDATE' THEN
      IF cur IS NULL THEN
        RAISE EXCEPTION 'Nie da się przywrócić: „%” został później usunięty.', coalesce(l.record_label, 'rekord') USING ERRCODE = 'P0001';
      END IF;
      FOR k IN SELECT jsonb_object_keys(l.new_data) LOOP
        IF (cur -> k) IS DISTINCT FROM (l.new_data -> k) THEN
          RAISE EXCEPTION 'Nie da się przywrócić: „%” zmienił się w międzyczasie.', coalesce(l.record_label, 'rekord') USING ERRCODE = 'P0001';
        END IF;
      END LOOP;
      SELECT string_agg(format('%I = r.%I', a.attname, a.attname), ', ') INTO sets
      FROM pg_attribute a
      WHERE a.attrelid = format('public.%I', l.table_name)::regclass AND a.attnum > 0 AND NOT a.attisdropped
        AND a.attgenerated = '' AND l.old_data ? a.attname;
      IF sets IS NOT NULL THEN
        EXECUTE format('UPDATE public.%I t SET %s FROM jsonb_populate_record(NULL::public.%I, $1) r WHERE t.id = $2::%s',
          l.table_name, sets, l.table_name, id_type) USING l.old_data, l.row_key;
      END IF;
    ELSE
      IF cur IS NULL THEN
        SELECT string_agg(format('%I', a.attname), ', ') INTO cols
        FROM pg_attribute a
        WHERE a.attrelid = format('public.%I', l.table_name)::regclass AND a.attnum > 0 AND NOT a.attisdropped
          AND a.attgenerated = '' AND l.old_data ? a.attname;
        EXECUTE format('INSERT INTO public.%I (%s) OVERRIDING SYSTEM VALUE SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1)',
          l.table_name, cols, cols, l.table_name) USING l.old_data;
      END IF;
    END IF;

    UPDATE public.company_activity_log SET undone_at = now(), undone_by = p_by WHERE id = l.id;
    cnt := cnt + 1;
  END LOOP;
  RETURN cnt;
END;
$_$;
CREATE OR REPLACE FUNCTION public.misk_revoke_accountant_shares(p_company_id text, p_sharer_id text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  r record;
BEGIN
  FOR r IN
    DELETE FROM public.company_users
     WHERE shared_by = p_sharer_id
       AND (p_company_id IS NULL OR company_id = p_company_id)
    RETURNING id, company_id, user_id, role, permissions
  LOOP
    -- przy usuwaniu całej firmy (CASCADE) firmy już nie ma – wtedy bez wpisu w historii
    IF EXISTS (SELECT 1 FROM public.companies WHERE id = r.company_id) THEN
      INSERT INTO public.company_access_events (company_id, action, actor_id, target_user_id, role, permissions, details)
      VALUES (r.company_id, 'removed', NULL, r.user_id, r.role, to_jsonb(r.permissions),
              jsonb_build_object('member_id', r.id, 'shared_by', p_sharer_id, 'cascade', true, 'by', 'db'));
    END IF;
  END LOOP;

  UPDATE public.company_invitations
     SET status = 'revoked', decided_at = now()
   WHERE shared_by = p_sharer_id
     AND status = 'pending'
     AND (p_company_id IS NULL OR company_id = p_company_id);
END;
$$;
CREATE OR REPLACE FUNCTION public.misk_save_document_tx(p_id uuid, p_company text, p_patch jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $_$
DECLARE
  v_old uuid;
  v_new uuid;
  v_now uuid;
  v_sets text;
  v_doc jsonb;
  v_tx uuid;
BEGIN
  SELECT bank_transaction_id INTO v_old FROM documents WHERE id = p_id AND company_id = p_company;
  IF NOT FOUND THEN RETURN NULL; END IF;
  v_new := CASE WHEN p_patch ? 'bank_transaction_id' THEN (p_patch->>'bank_transaction_id')::uuid ELSE v_old END;
  IF v_new IS DISTINCT FROM v_old AND v_new IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM bank_transactions WHERE id = v_new AND company_id = p_company) THEN
    RAISE EXCEPTION 'Nie znaleziono operacji';
  END IF;
  -- Operacje przed dokumentem, wg id – jak przy „Cofnij” dopasowanie
  PERFORM 1 FROM bank_transactions WHERE id IN (v_old, v_new) ORDER BY id FOR UPDATE;
  -- Ktoś przepiął dokument, zanim dostaliśmy blokadę: przelicz też tę operację
  SELECT bank_transaction_id INTO v_now FROM documents WHERE id = p_id FOR UPDATE;
  IF p_patch IS NULL THEN
    DELETE FROM documents WHERE id = p_id AND company_id = p_company RETURNING to_jsonb(documents.*) INTO v_doc;
  ELSE
    SELECT string_agg(format('%1$I = r.%1$I', c.column_name), ', ') INTO v_sets
      FROM information_schema.columns c
     WHERE c.table_schema = 'public' AND c.table_name = 'documents' AND c.column_name NOT IN ('id', 'company_id')
       AND p_patch ? c.column_name;
    EXECUTE format('UPDATE documents d SET %s FROM jsonb_populate_record(NULL::documents, $1) r
                     WHERE d.id = $2 AND d.company_id = $3 RETURNING to_jsonb(d.*)', v_sets)
      INTO v_doc USING p_patch, p_id, p_company;
  END IF;
  FOR v_tx IN SELECT DISTINCT x FROM unnest(ARRAY[v_old, v_now, v_new]) x WHERE x IS NOT NULL ORDER BY 1 LOOP
    PERFORM misk_tx_coverage(v_tx);
  END LOOP;
  RETURN v_doc;
END $_$;
CREATE OR REPLACE FUNCTION public.misk_save_packages(p_packages jsonb, p_valid_from date, p_user text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  r misk_packages;
  v_last misk_package_prices;
BEGIN
  PERFORM 1 FROM misk_packages WHERE code IN (SELECT e->>'code' FROM jsonb_array_elements(p_packages) e)
    ORDER BY code FOR UPDATE;
  FOR r IN SELECT * FROM jsonb_populate_recordset(NULL::misk_packages, p_packages) LOOP
    SELECT * INTO v_last FROM misk_package_prices WHERE package_code = r.code ORDER BY valid_from DESC LIMIT 1;
    IF NOT FOUND OR (v_last.name, v_last.price_net, v_last.yearly_months)
         IS DISTINCT FROM (r.name, r.price_net, r.yearly_months) THEN
      IF p_valid_from < v_last.valid_from THEN
        RAISE EXCEPTION '%: od % jest już nowsza cena – wybierz ten miesiąc albo późniejszy',
          r.name, to_char(v_last.valid_from, 'MM.YYYY');
      END IF;
      INSERT INTO misk_package_prices (package_code, valid_from, name, price_net, yearly_months, updated_by, updated_at)
      VALUES (r.code, p_valid_from, r.name, r.price_net, r.yearly_months, p_user, now())
      ON CONFLICT (package_code, valid_from) DO UPDATE SET name = EXCLUDED.name, price_net = EXCLUDED.price_net,
        yearly_months = EXCLUDED.yearly_months, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at;
    END IF;
    UPDATE misk_packages SET name = r.name, price_net = r.price_net, yearly_months = r.yearly_months,
      included_gb = r.included_gb, included_wa = r.included_wa, included_questions = r.included_questions,
      included_docs = r.included_docs, included_photos = r.included_photos, description = r.description,
      active = r.active, updated_by = p_user, updated_at = now()
    WHERE code = r.code;
    IF NOT FOUND THEN RAISE EXCEPTION '%: nie ma takiego pakietu', r.name; END IF;
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION public.misk_save_recipe_sale(p_company text, p_date date, p_lines jsonb, p_moves jsonb, p_user text, p_key text DEFAULT NULL::text) RETURNS TABLE(o_id uuid, o_date date, o_lines jsonb, o_moves integer, o_new boolean)
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_id uuid;
  v_moves integer;
BEGIN
  INSERT INTO recipe_sales (company_id, sale_date, lines, created_by, request_key)
  VALUES (p_company, p_date, p_lines, p_user, p_key)
  ON CONFLICT (company_id, request_key) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    RETURN QUERY SELECT s.id, s.sale_date, s.lines,
        (SELECT count(*)::int FROM warehouse_moves m WHERE m.company_id = p_company AND m.sale_ref = 'danie:' || s.id),
        false
      FROM recipe_sales s WHERE s.company_id = p_company AND s.request_key = p_key;
    RETURN;
  END IF;
  INSERT INTO warehouse_moves (company_id, item_id, kind, qty, move_date, sale_ref, line_no, invoice_number, target, note, created_by)
  SELECT p_company, m.item_id, 'out', m.qty, p_date, 'danie:' || v_id, m.line_no, m.invoice_number, m.target, m.note, p_user
    FROM jsonb_to_recordset(p_moves)
      AS m(item_id uuid, qty numeric, line_no integer, invoice_number text, target text, note text);
  GET DIAGNOSTICS v_moves = ROW_COUNT;
  RETURN QUERY SELECT v_id, p_date, p_lines, v_moves, true;
END $$;
CREATE OR REPLACE FUNCTION public.misk_service_period_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE taken text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('misk-okres-obslugi:' || NEW.company_id || ':' || NEW.service_client_id, 0));
  IF NEW.service_separate THEN RETURN NEW; END IF;
  SELECT string_agg(COALESCE(i.number, i.status), ', ') INTO taken
    FROM public.sales_invoices i
    WHERE i.company_id = NEW.company_id AND i.service_client_id = NEW.service_client_id
      AND i.id <> NEW.id AND i.kind IN ('VAT', 'UPR') AND i.status <> 'cancelled'
      AND i.service_months && NEW.service_months
      AND (
        NEW.recurring_id IS NULL OR i.recurring_id IS NULL
        OR (NEW.recurring_id = i.recurring_id AND NOT EXISTS (
          SELECT 1 FROM public.recurring_invoices r WHERE r.id = NEW.recurring_id AND r.frequency = 'weekly'))
      );
  IF taken IS NOT NULL THEN
    RAISE EXCEPTION 'service_period_taken: %', taken USING ERRCODE = '23P01';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.misk_set_company_package(p_row jsonb, p_change jsonb, p_user text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  r misk_company_packages := jsonb_populate_record(NULL::misk_company_packages, p_row);
BEGIN
  INSERT INTO misk_company_packages AS c
    (company_id, package_code, price_override, discount_pct, billing_period, office_pays, since, note, updated_by, updated_at)
  VALUES (r.company_id, r.package_code, r.price_override, coalesce(r.discount_pct, 0), r.billing_period, false, r.since,
    r.note, p_user, now())
  ON CONFLICT (company_id) DO UPDATE SET package_code = EXCLUDED.package_code,
    price_override = CASE WHEN p_row ? 'price_override' THEN EXCLUDED.price_override ELSE c.price_override END,
    discount_pct = CASE WHEN p_row ? 'discount_pct' THEN EXCLUDED.discount_pct ELSE c.discount_pct END,
    note = CASE WHEN p_row ? 'note' THEN EXCLUDED.note ELSE c.note END,
    billing_period = EXCLUDED.billing_period, office_pays = false, since = EXCLUDED.since,
    updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at;
  INSERT INTO misk_company_package_history (company_id, change, changed_by) VALUES (r.company_id, p_change, p_user);
END $$;
CREATE OR REPLACE FUNCTION public.misk_settle_purchase_correction(p_company text, p_correction uuid, p_original uuid, p_expected_status text, p_delta numeric, p_date date) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  PERFORM 1 FROM ksef_imported_invoices WHERE id IN (p_correction, p_original) ORDER BY id FOR NO KEY UPDATE;
  PERFORM 1 FROM ksef_imported_invoices WHERE id = p_original AND company_id = p_company;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE ksef_imported_invoices SET payment_status = 'paid', paid_at = p_date, updated_at = now()
   WHERE id = p_correction AND company_id = p_company AND payment_status = p_expected_status;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM misk_add_purchase_paid(p_original, p_delta, p_date);
  UPDATE ksef_imported_invoices SET own_check = NULL WHERE id = p_original AND own_check = 'ask';
  RETURN true;
END $$;
CREATE OR REPLACE FUNCTION public.misk_site_assignment_same_company() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.site_workers w WHERE w.id = NEW.worker_id AND w.company_id = NEW.company_id) THEN
    RAISE EXCEPTION 'Pracownik nie należy do tej firmy' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.projects p WHERE p.id = NEW.project_id AND p.company_id = NEW.company_id) THEN
    RAISE EXCEPTION 'Projekt nie należy do tej firmy' USING ERRCODE = '23514';
  END IF;
  IF NEW.custom_role_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.company_custom_roles r WHERE r.id = NEW.custom_role_id AND r.company_id = NEW.company_id
  ) THEN
    RAISE EXCEPTION 'Rola nie należy do tej firmy' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.misk_stale_staged_files(p_from timestamp with time zone, p_before timestamp with time zone, p_limit integer DEFAULT 500) RETURNS TABLE(name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT o.name
  FROM storage.objects o
  WHERE o.bucket_id = 'upload-staging'
    AND o.created_at >= p_from
    AND o.created_at < p_before
  ORDER BY o.created_at
  LIMIT least(greatest(p_limit, 1), 1000)
$$;
CREATE OR REPLACE FUNCTION public.misk_tax_delete(p_company text, p_ids uuid[]) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_txs uuid[];
  n integer;
BEGIN
  -- Najpierw operacje, potem zobowiązania – jak misk_tax_link. Nowe zapłaty nie dojdą: zobowiązania są zablokowane
  PERFORM 1 FROM bank_transactions b
    WHERE b.id IN (SELECT p.bank_transaction_id FROM tax_obligation_payments p
                    WHERE p.obligation_id = ANY (p_ids) AND p.company_id = p_company)
    ORDER BY b.id FOR UPDATE;
  PERFORM 1 FROM tax_obligations WHERE id = ANY (p_ids) AND company_id = p_company ORDER BY id FOR UPDATE;
  WITH gone AS (
    DELETE FROM tax_obligation_payments WHERE obligation_id = ANY (p_ids) AND company_id = p_company
    RETURNING bank_transaction_id)
  SELECT array_agg(bank_transaction_id) INTO v_txs FROM gone;
  UPDATE bank_transactions SET matched_amount = 0, status = 'new' WHERE id = ANY (v_txs) AND company_id = p_company;
  DELETE FROM tax_obligations WHERE id = ANY (p_ids) AND company_id = p_company;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
CREATE OR REPLACE FUNCTION public.misk_tax_link(p_tx uuid, p_company text, p_obligation uuid, p_expected numeric, p_amount numeric, p_source text, p_user text, p_from uuid) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  t bank_transactions;
BEGIN
  SELECT * INTO t FROM bank_transactions WHERE id = p_tx AND company_id = p_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono operacji'; END IF;
  -- Oba zobowiązania wg id: przepięcia w przeciwne strony nie blokują się nawzajem
  PERFORM 1 FROM tax_obligations WHERE id IN (p_obligation, p_from) ORDER BY id FOR NO KEY UPDATE;
  PERFORM 1 FROM tax_obligations WHERE id = p_obligation AND company_id = p_company;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono zobowiązania'; END IF;
  IF p_from IS NULL THEN
    IF t.status <> 'new' OR t.matched_amount <> p_expected
       OR EXISTS (SELECT 1 FROM tax_obligation_payments WHERE bank_transaction_id = p_tx) THEN
      RETURN false;
    END IF;
    INSERT INTO tax_obligation_payments (company_id, obligation_id, bank_transaction_id, amount, payment_date, source, created_by)
    VALUES (p_company, p_obligation, p_tx, round(p_amount, 2), t.booking_date, p_source, p_user);
  ELSE
    UPDATE tax_obligation_payments SET obligation_id = p_obligation, source = p_source, created_by = p_user
     WHERE bank_transaction_id = p_tx AND obligation_id = p_from;
    IF NOT FOUND THEN RETURN false; END IF;
  END IF;
  UPDATE bank_transactions SET matched_amount = abs(amount), status = 'matched'
   WHERE id = p_tx AND (status <> 'matched' OR matched_amount <> abs(amount));
  PERFORM misk_tax_recalc(jsonb_build_array(jsonb_build_object('id', p_obligation)) ||
    CASE WHEN p_from IS NULL OR p_from = p_obligation THEN '[]'::jsonb
         ELSE jsonb_build_array(jsonb_build_object('id', p_from)) END, NULL);
  RETURN true;
END $$;
CREATE OR REPLACE FUNCTION public.misk_tax_recalc(p_items jsonb, p_today date) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  i record;
  o tax_obligations;
  v_paid numeric;
  v_last date;
BEGIN
  FOR i IN SELECT DISTINCT ON ((x->>'id')::uuid) (x->>'id')::uuid AS id, x ? 'due' AS has_due, (x->>'due')::date AS due
             FROM jsonb_array_elements(p_items) x ORDER BY 1 LOOP
    SELECT * INTO o FROM tax_obligations WHERE id = i.id FOR NO KEY UPDATE;
    CONTINUE WHEN NOT FOUND;
    SELECT round(coalesce(sum(amount), 0), 2), max(payment_date) INTO v_paid, v_last
      FROM tax_obligation_payments WHERE obligation_id = i.id;
    UPDATE tax_obligations SET
      paid_amount = v_paid,
      paid_at = CASE WHEN v_last IS NOT NULL THEN (v_last::text || 'T12:00:00Z')::timestamptz END,
      status = CASE
        WHEN (o.amount <= 0.005 AND v_paid <= 0.005) OR (v_paid > 0.005 AND v_paid >= o.amount - 0.005) THEN 'paid'
        WHEN i.has_due AND i.due < p_today THEN 'overdue'
        WHEN NOT i.has_due AND o.status = 'overdue' THEN 'overdue'
        WHEN v_paid > 0.005 THEN 'partially_paid'
        ELSE 'pending' END,
      updated_at = now()
     WHERE id = i.id;
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION public.misk_tax_unlink(p_tx uuid, p_company text) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_obligation uuid;
BEGIN
  PERFORM 1 FROM bank_transactions WHERE id = p_tx AND company_id = p_company FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  DELETE FROM tax_obligation_payments WHERE bank_transaction_id = p_tx AND company_id = p_company
    RETURNING obligation_id INTO v_obligation;
  IF NOT FOUND THEN RETURN NULL; END IF;
  UPDATE bank_transactions SET matched_amount = 0, status = 'new' WHERE id = p_tx;
  PERFORM misk_tax_recalc(jsonb_build_array(jsonb_build_object('id', v_obligation)), NULL);
  RETURN v_obligation;
END $$;
CREATE OR REPLACE FUNCTION public.misk_tutorial_voice_claim(p_clip text, p_voice_key text, p_chars integer, p_day_chars integer, p_day_calls integer, p_lease_seconds integer, p_force boolean DEFAULT false) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  c public.tutorial_voice_clips;
  s public.tutorial_voice_spend;
  d date := (now() AT TIME ZONE 'Europe/Kyiv')::date;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('misk-glos-samouczkow', 0));
  SELECT * INTO c FROM public.tutorial_voice_clips WHERE clip_id = p_clip;
  IF c.lease_until > clock_timestamp() THEN RETURN 'busy'; END IF;
  IF c.voice_key = p_voice_key AND NOT p_force THEN RETURN 'recorded'; END IF;
  SELECT * INTO s FROM public.tutorial_voice_spend WHERE day = d;
  IF COALESCE(s.chars, 0) + p_chars > p_day_chars OR COALESCE(s.calls, 0) + 1 > p_day_calls THEN RETURN 'limit'; END IF;
  INSERT INTO public.tutorial_voice_spend AS t (day, chars, calls) VALUES (d, p_chars, 1)
    ON CONFLICT (day) DO UPDATE SET chars = t.chars + EXCLUDED.chars, calls = t.calls + 1;
  INSERT INTO public.tutorial_voice_clips AS t (clip_id, claimed_key, claimed_at, lease_until)
    VALUES (p_clip, p_voice_key, clock_timestamp(), clock_timestamp() + make_interval(secs => p_lease_seconds))
    ON CONFLICT (clip_id) DO UPDATE
      SET claimed_key = EXCLUDED.claimed_key, claimed_at = EXCLUDED.claimed_at, lease_until = EXCLUDED.lease_until;
  RETURN 'claimed';
END $$;
CREATE OR REPLACE FUNCTION public.misk_tx_coverage(p_tx uuid) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  t bank_transactions;
  v_cov numeric;
BEGIN
  SELECT * INTO t FROM bank_transactions WHERE id = p_tx FOR UPDATE;
  IF NOT FOUND OR t.status = 'ignored' OR t.financing_id IS NOT NULL OR t.prepaid_account_id IS NOT NULL
     OR EXISTS (SELECT 1 FROM sales_invoice_payments WHERE bank_transaction_id = p_tx)
     OR EXISTS (SELECT 1 FROM purchase_invoice_payments WHERE bank_transaction_id = p_tx)
     OR EXISTS (SELECT 1 FROM tax_obligation_payments WHERE bank_transaction_id = p_tx) THEN
    RETURN;
  END IF;
  SELECT round(least(abs(t.amount), coalesce(sum(coalesce(abs(amount), abs(t.amount))), 0)), 2) INTO v_cov
    FROM documents WHERE bank_transaction_id = p_tx;
  UPDATE bank_transactions SET matched_amount = v_cov, status = CASE WHEN v_cov <= 0.005 THEN 'new' ELSE 'matched' END
   WHERE id = p_tx;
END $$;
CREATE OR REPLACE FUNCTION public.misk_uid() RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  SELECT nullif(coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'misk_uid', '')
$$;
CREATE OR REPLACE FUNCTION public.misk_user_company_ids() RETURNS SETOF text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT cu.company_id
    FROM public.company_users cu
    JOIN public.companies c ON c.id = cu.company_id
   WHERE cu.user_id = public.misk_uid()
     AND c.deleted_at IS NULL
  UNION
  SELECT c.id
    FROM public.companies c
   WHERE c.deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = public.misk_uid() AND u.role = 'super_admin')
$$;
CREATE OR REPLACE FUNCTION public.misk_users_share_cascade() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  PERFORM public.misk_revoke_accountant_shares(NULL, OLD.id);
  RETURN OLD;
END;
$$;
CREATE OR REPLACE FUNCTION public.office_billing_history_frozen() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
DECLARE
  v_new jsonb := to_jsonb(NEW);
  v_old jsonb := to_jsonb(OLD);
  k text;
BEGIN
  FOREACH k IN ARRAY ARRAY['recurring_id', 'invoice_id'] LOOP
    IF v_new ? k AND v_new -> k = 'null'::jsonb THEN
      v_old := v_old || jsonb_build_object(k, null);
    END IF;
  END LOOP;
  IF v_new IS DISTINCT FROM v_old THEN
    RAISE EXCEPTION 'Zapisanej wersji cennika ani specyfikacji faktury nie można zmienić' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION public.office_price_version_capture() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF NEW.buyer_company_id IS NULL OR jsonb_typeof(NEW.service_items) IS DISTINCT FROM 'array' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.service_items IS NOT DISTINCT FROM OLD.service_items
     AND NEW.service_price_mode = OLD.service_price_mode THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.office_price_versions (recurring_id, company_id, client_id, version, price_mode, items)
  SELECT NEW.id, NEW.company_id, NEW.buyer_company_id, coalesce(max(v.version), 0) + 1, NEW.service_price_mode, NEW.service_items
  FROM public.office_price_versions v WHERE v.recurring_id = NEW.id;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION public.office_time_segments_add(p_user text, p_segments jsonb, p_tz text) RETURNS TABLE(segment_id uuid, credited integer, duplicate boolean)
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
DECLARE
  s record;
  d record;
  v_free tstzmultirange;
  v_total integer;
  v_seen integer;
BEGIN
  -- Dwa okna jednej osoby po kolei: bez tego oba nie widziałyby nawzajem swoich odcinków
  PERFORM pg_advisory_xact_lock(hashtextextended('office_time:' || p_user, 0));
  FOR s IN
    SELECT x.* FROM jsonb_to_recordset(p_segments)
      AS x(id uuid, company_id text, office_key text, started_at timestamptz, ended_at timestamptz)
    ORDER BY x.started_at
  LOOP
    SELECT t.seconds INTO v_seen FROM public.office_time_segments t WHERE t.user_id = p_user AND t.id = s.id;
    IF FOUND THEN
      RETURN QUERY SELECT s.id, v_seen, true;
      CONTINUE;
    END IF;

    SELECT tstzmultirange(tstzrange(s.started_at, s.ended_at))
           - COALESCE(range_agg(tstzrange(t.started_at, t.ended_at)), '{}'::tstzmultirange)
      INTO v_free
      FROM public.office_time_segments t
     WHERE t.user_id = p_user
       AND t.started_at < s.ended_at
       AND t.started_at > s.started_at - interval '1 hour'
       AND t.ended_at > s.started_at;

    v_total := 0;
    FOR d IN
      SELECT g.day, round(sum(extract(epoch FROM upper(p.part) - lower(p.part))))::integer AS secs
        FROM unnest(v_free) AS r(span)
       CROSS JOIN LATERAL (
         SELECT ((lower(r.span) AT TIME ZONE p_tz)::date + n) AS day
           FROM generate_series(0, (upper(r.span) AT TIME ZONE p_tz)::date - (lower(r.span) AT TIME ZONE p_tz)::date) AS n
       ) AS g
       CROSS JOIN LATERAL (
         SELECT r.span * tstzrange(g.day::timestamp AT TIME ZONE p_tz, (g.day + 1)::timestamp AT TIME ZONE p_tz) AS part
       ) AS p
       WHERE NOT isempty(p.part)
       GROUP BY g.day
    LOOP
      CONTINUE WHEN d.secs <= 0;
      INSERT INTO public.office_time_auto (user_id, company_id, work_date, office_key, seconds, updated_at)
      VALUES (p_user, s.company_id, d.day, COALESCE(s.office_key, ''), d.secs, now())
      ON CONFLICT (user_id, company_id, work_date, office_key)
      DO UPDATE SET seconds = least(public.office_time_auto.seconds + excluded.seconds, 86400), updated_at = now();
      v_total := v_total + d.secs;
    END LOOP;

    INSERT INTO public.office_time_segments (user_id, id, company_id, office_key, started_at, ended_at, seconds)
    VALUES (p_user, s.id, s.company_id, COALESCE(s.office_key, ''), s.started_at, s.ended_at, v_total);
    RETURN QUERY SELECT s.id, v_total, false;
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION public.policy_reminder_deliver(p_id uuid, p_lease uuid, p_title text, p_body text, p_metadata jsonb) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
DECLARE
  o policy_reminder_outbox;
BEGIN
  UPDATE policy_reminder_outbox SET notified_at = now(), lease_token = NULL, lease_until = NULL
   WHERE id = p_id AND lease_token = p_lease AND notified_at IS NULL
  RETURNING * INTO o;
  IF NOT FOUND THEN RETURN false; END IF;

  INSERT INTO client_notifications (company_id, title, body, type, status, metadata)
  VALUES (o.company_id, p_title, p_body, 'policy_reminder', 'unread', p_metadata);

  -- Przypomnienie tygodniowe zamyka też miesięczne (polisa dodana tuż przed końcem nie dostanie obu)
  UPDATE insurance_policies SET
    reminder_week_sent_at = CASE WHEN o.kind = 'week' THEN now() ELSE reminder_week_sent_at END,
    reminder_month_sent_at = CASE WHEN o.kind = 'month' THEN now()
                                  WHEN o.kind = 'week' THEN coalesce(reminder_month_sent_at, now())
                                  ELSE reminder_month_sent_at END,
    payment_reminder_sent_on = CASE WHEN o.kind = 'payment_confirmation' THEN o.period ELSE payment_reminder_sent_on END
   WHERE id = o.policy_id;
  RETURN true;
END $$;
CREATE OR REPLACE FUNCTION public.policy_reminders_claim(p_phase text, p_limit integer, p_lease_seconds integer DEFAULT 600) RETURNS SETOF public.policy_reminder_outbox
    LANGUAGE sql
    SET search_path TO 'public'
    AS $$
  WITH picked AS (
    SELECT o.id FROM policy_reminder_outbox o
     WHERE (o.lease_until IS NULL OR o.lease_until < now())
       AND CASE p_phase
             WHEN 'bell' THEN o.notified_at IS NULL
             WHEN 'email' THEN o.notified_at IS NOT NULL AND o.email_status = 'pending'
             ELSE false END
     ORDER BY o.period, o.id
     LIMIT p_limit
     FOR UPDATE SKIP LOCKED
  ), leased AS (
    UPDATE policy_reminder_outbox o
       SET lease_token = gen_random_uuid(), lease_until = now() + make_interval(secs => p_lease_seconds)
      FROM picked WHERE o.id = picked.id
    RETURNING o.*
  )
  SELECT * FROM leased ORDER BY period, id;
$$;
CREATE OR REPLACE FUNCTION public.policy_reminders_enqueue(p_today date) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
DECLARE
  v_ending integer;
  v_payment integer;
BEGIN
  DELETE FROM policy_reminder_outbox WHERE period < p_today - 60;

  INSERT INTO policy_reminder_outbox (policy_id, company_id, kind, period)
  SELECT p.id, p.company_id, CASE WHEN p.end_date - p_today <= 7 THEN 'week' ELSE 'month' END, p.end_date
    FROM insurance_policies p
   WHERE p.status <> 'cancelled' AND p.reminders_enabled
     AND p.end_date BETWEEN p_today AND p_today + 30
     AND coalesce(CASE WHEN p.end_date - p_today <= 7 THEN p.reminder_week_sent_at ELSE p.reminder_month_sent_at END,
                  '-infinity'::timestamptz) < p.end_date - 31
  ON CONFLICT (policy_id, kind, period) DO NOTHING;
  GET DIAGNOSTICS v_ending = ROW_COUNT;

  INSERT INTO policy_reminder_outbox (policy_id, company_id, kind, period)
  SELECT p.id, p.company_id, 'payment_confirmation', p_today
    FROM insurance_policies p
   WHERE p.status <> 'cancelled' AND p.payment_confirmation_url IS NULL
     AND p.payment_due_date < p_today + 7 -- termin = dzień dodania + 7: w dniu dodania polisy jeszcze nie przypominamy
     AND (p.payment_reminder_sent_on IS NULL OR p.payment_reminder_sent_on < p_today)
  ON CONFLICT (policy_id, kind, period) DO NOTHING;
  GET DIAGNOSTICS v_payment = ROW_COUNT;
  RETURN v_ending + v_payment;
END $$;
CREATE OR REPLACE FUNCTION public.projects_check_parent() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
BEGIN
  IF NEW.parent_id IS NULL THEN RETURN NEW; END IF;
  IF NEW.parent_id = NEW.id
     OR NOT EXISTS (SELECT 1 FROM public.projects p
                     WHERE p.id = NEW.parent_id AND p.company_id = NEW.company_id AND p.parent_id IS NULL)
     OR EXISTS (SELECT 1 FROM public.projects c WHERE c.parent_id = NEW.id) THEN
    RAISE EXCEPTION 'projects_parent_invalid' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.related_party_common_nips(p_nips text[], p_min integer DEFAULT 5) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  SELECT COALESCE(jsonb_agg(nip), '[]'::jsonb) FROM (
    SELECT seller_nip AS nip FROM ksef_imported_invoices
     WHERE seller_nip = ANY (p_nips) AND subject_type = 'Subject2'
     GROUP BY seller_nip HAVING count(DISTINCT company_id) >= p_min
  ) x
$$;
CREATE OR REPLACE FUNCTION public.related_party_turnover(p_companies text[], p_from date, p_to date, p_min numeric DEFAULT 0) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $_$
  WITH raw AS (
    SELECT s.company_id, 'sprzedaz' AS side,
           COALESCE(NULLIF(s.buyer_nip, ''), s.buyer_tax_id) AS nip, s.buyer_name AS name,
           COALESCE(s.sale_date, s.issue_date) AS d, s.net_pln AS amount
      FROM sales_invoices s
     WHERE s.company_id = ANY (p_companies) AND s.status = 'issued' AND s.kind <> 'PRO'
       AND COALESCE(s.sale_date, s.issue_date) BETWEEN p_from AND p_to
    UNION ALL
    SELECT k.company_id, 'sprzedaz',
           COALESCE(NULLIF(k.buyer_nip, ''), k.buyer_identifier_value), k.buyer_name,
           COALESCE(k.sale_date, k.issue_date), k.net_pln
      FROM ksef_imported_invoices k
     WHERE k.company_id = ANY (p_companies) AND k.subject_type = 'Subject1'
       AND k.review_status NOT IN ('hidden', 'rejected')
       AND COALESCE(k.sale_date, k.issue_date) BETWEEN p_from AND p_to
       AND NOT EXISTS (SELECT 1 FROM sales_invoices s WHERE s.company_id = k.company_id AND s.ksef_number = k.ksef_number)
    UNION ALL
    SELECT k.company_id, 'zakup', k.seller_nip, k.seller_name,
           COALESCE(k.sale_date, k.issue_date),
           CASE WHEN c.vat_payer IS FALSE THEN k.gross_pln ELSE k.net_pln END
      FROM ksef_imported_invoices k JOIN companies c ON c.id = k.company_id
     WHERE k.company_id = ANY (p_companies) AND k.subject_type = 'Subject2'
       AND k.review_status NOT IN ('hidden', 'rejected')
       AND k.private_status IS NULL
       AND COALESCE(k.sale_date, k.issue_date) BETWEEN p_from AND p_to
  ), norm AS (
    SELECT company_id, side, name, d, amount,
           regexp_replace(regexp_replace(upper(nip), '[^0-9A-Z]', '', 'g'), '^PL(?=[0-9]{10}$)', '') AS nip
      FROM raw WHERE nip IS NOT NULL
  ), grouped AS (
    SELECT company_id, nip, side, to_char(d, 'YYYY-MM') AS month, max(name) AS name,
           round(sum(amount), 2) AS net, count(*) AS invoices
      FROM norm WHERE nip ~ '^[0-9A-Z]{4,20}$'
     GROUP BY 1, 2, 3, 4
  ), totals AS (
    SELECT *, sum(net) OVER (PARTITION BY company_id, nip, side) AS side_total FROM grouped
  ), keep AS (
    SELECT DISTINCT t.company_id, t.nip FROM totals t
     WHERE t.side_total >= p_min
        OR EXISTS (SELECT 1 FROM ryczalt_related_parties r
                    WHERE r.company_id = t.company_id AND r.counterparty_nip = t.nip AND r.removed_at IS NULL)
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('company_id', t.company_id, 'nip', t.nip, 'side', t.side, 'month', t.month,
                                               'name', t.name, 'net', t.net, 'invoices', t.invoices)), '[]'::jsonb)
    FROM totals t JOIN keep USING (company_id, nip)
$_$;
CREATE OR REPLACE FUNCTION public.reserve_ai_user_budget(p_user_id text, p_source text, p_since timestamp with time zone, p_limit_usd numeric, p_hold_usd numeric, p_max_parallel integer) RETURNS TABLE(reservation_id uuid, reason text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_used numeric;
  v_held numeric;
  v_running integer;
  v_id uuid;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ai-user:' || p_user_id, 0));
  DELETE FROM public.ai_user_reservations r
   WHERE r.user_id = p_user_id AND r.created_at < pg_catalog.now() - interval '10 minutes';
  SELECT COALESCE(SUM(r.hold_usd), 0), COUNT(*) INTO v_held, v_running
    FROM public.ai_user_reservations r WHERE r.user_id = p_user_id;
  SELECT COALESCE(SUM(u.cost_usd), 0) INTO v_used
    FROM public.ai_token_usage u
   WHERE u.user_id = p_user_id AND u.company_id IS NULL AND u.created_at >= p_since;
  IF v_used + v_held >= p_limit_usd THEN
    RETURN QUERY SELECT NULL::uuid, 'limit'::text;
    RETURN;
  END IF;
  IF v_running >= p_max_parallel THEN
    RETURN QUERY SELECT NULL::uuid, 'busy'::text;
    RETURN;
  END IF;
  INSERT INTO public.ai_user_reservations (user_id, source, hold_usd)
  VALUES (p_user_id, p_source, p_hold_usd) RETURNING id INTO v_id;
  RETURN QUERY SELECT v_id, 'ok'::text;
END $$;
CREATE OR REPLACE FUNCTION public.reserve_miska_question(p_company text, p_user text, p_role text, p_model text, p_channel text, p_since timestamp with time zone, p_user_limit integer, p_company_limit integer) RETURNS TABLE(usage_id uuid, user_used integer, company_used integer)
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_user integer;
  v_company integer;
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('miska-user:' || p_user, 0));
  perform pg_advisory_xact_lock(hashtextextended('miska-company:' || p_company, 0));

  select count(*) into v_user from public.ai_assistant_usage
    where user_id = p_user and created_at >= p_since;
  select count(*) into v_company from public.ai_assistant_usage
    where company_id = p_company and created_at >= p_since;

  if v_user < p_user_limit and v_company < p_company_limit then
    insert into public.ai_assistant_usage (company_id, user_id, role, model, channel)
      values (p_company, p_user, p_role, p_model, p_channel)
      returning id into v_id;
  end if;

  return query select v_id, v_user, v_company;
end;
$$;
CREATE OR REPLACE FUNCTION public.ryczalt_related_party_log() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_who text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.ryczalt_related_party_history (party_id, company_id, action, before, after, changed_by)
    VALUES (NEW.id, NEW.company_id, 'dodano', NULL, to_jsonb(NEW), NEW.created_by);
  ELSIF TG_OP = 'UPDATE' THEN
    INSERT INTO public.ryczalt_related_party_history (party_id, company_id, action, before, after, changed_by)
    VALUES (NEW.id, NEW.company_id,
            CASE WHEN NEW.removed_at IS NOT NULL AND OLD.removed_at IS NULL THEN 'usunieto' ELSE 'zmieniono' END,
            to_jsonb(OLD), to_jsonb(NEW), COALESCE(NEW.removed_by, NEW.updated_by));
  ELSIF TG_OP = 'DELETE' THEN
    -- „Cofnij” dodania wpisu kasuje wiersz: ślad zostaje w dzienniku
    BEGIN
      v_who := nullif(nullif(current_setting('request.headers', true), '')::json ->> 'x-misk-user', '');
    EXCEPTION WHEN others THEN
      v_who := NULL;
    END;
    INSERT INTO public.ryczalt_related_party_history (party_id, company_id, action, before, after, changed_by)
    VALUES (OLD.id, OLD.company_id, 'usunieto', to_jsonb(OLD), NULL, COALESCE(v_who, OLD.updated_by));
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION public.sales_invoice_issued_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  in_ksef boolean;
BEGIN
  IF pg_trigger_depth() > 1 THEN
    -- zmiany z innych wyzwalaczy (np. kwota zapłacona po wpłacie) – dozwolone jak dotąd
    IF TG_OP = 'UPDATE' THEN
      RETURN NEW;
    END IF;
    -- kaskada z usunięcia firmy (wyzwalacz klucza obcego): wiersza firmy już nie ma
    IF current_setting('misk.allow_company_purge', true) = 'on'
       OR NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = OLD.company_id) THEN
      RETURN OLD;
    END IF;
  END IF;

  in_ksef := OLD.status IN ('issued', 'cancelled')
             AND (nullif(btrim(coalesce(OLD.ksef_number, '')), '') IS NOT NULL
                  OR coalesce(OLD.ksef_status, '') IN ('queued', 'sending', 'processing', 'accepted'));

  IF TG_OP = 'DELETE' THEN
    IF in_ksef THEN
      RAISE EXCEPTION 'Faktura % jest w KSeF – nie można jej usunąć, wystaw fakturę korygującą', coalesce(OLD.number, '')
        USING ERRCODE = 'P0001';
    END IF;
    IF OLD.status = 'cancelled' THEN
      RAISE EXCEPTION 'Anulowanej faktury % nie można usunąć – zapis zostaje w rejestrze', coalesce(OLD.number, '')
        USING ERRCODE = 'P0001';
    END IF;
    IF OLD.status = 'issued' AND NOT public.sales_invoice_unlocked(OLD) THEN
      RAISE EXCEPTION 'Wystawionej faktury % nie można usunąć – wystaw korektę albo anuluj fakturę', coalesce(OLD.number, '')
        USING ERRCODE = 'P0001';
    END IF;
    IF OLD.status = 'issued' AND EXISTS (SELECT 1 FROM public.sales_invoice_payments p WHERE p.invoice_id = OLD.id) THEN
      RAISE EXCEPTION 'Do faktury % są zapisane wpłaty – nie można jej usunąć', coalesce(OLD.number, '')
        USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM public.sales_invoices k WHERE k.corrected_invoice_id = OLD.id AND k.id <> OLD.id) THEN
      RAISE EXCEPTION 'Do faktury % jest wystawiona korekta – najpierw usuń korektę', coalesce(OLD.number, '')
        USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;

  -- UPDATE
  -- faktury w KSeF nie anuluje się (korekta do zera), a numeru KSeF nie zmienia
  IF in_ksef AND (
       NEW.status IS DISTINCT FROM OLD.status
    OR (nullif(btrim(coalesce(OLD.ksef_number, '')), '') IS NOT NULL AND NEW.ksef_number IS DISTINCT FROM OLD.ksef_number)
  ) THEN
    RAISE EXCEPTION 'Faktura % jest w KSeF – nie można jej anulować ani zmienić, wystaw fakturę korygującą', coalesce(OLD.number, '')
      USING ERRCODE = 'P0001';
  END IF;
  IF (OLD.status = 'cancelled' AND NEW.status IS DISTINCT FROM OLD.status)
     OR ((OLD.status = 'cancelled' OR in_ksef OR (OLD.status = 'issued' AND NOT public.sales_invoice_unlocked(OLD))) AND (
       NEW.status NOT IN ('issued', 'cancelled')
    OR NEW.company_id IS DISTINCT FROM OLD.company_id
    OR NEW.kind IS DISTINCT FROM OLD.kind
    OR NEW.number IS DISTINCT FROM OLD.number
    OR NEW.issue_date IS DISTINCT FROM OLD.issue_date
    OR NEW.sale_date IS DISTINCT FROM OLD.sale_date
    OR NEW.currency IS DISTINCT FROM OLD.currency
    OR NEW.exchange_rate IS DISTINCT FROM OLD.exchange_rate
    OR NEW.net_total IS DISTINCT FROM OLD.net_total
    OR NEW.vat_total IS DISTINCT FROM OLD.vat_total
    OR NEW.gross_total IS DISTINCT FROM OLD.gross_total
    OR NEW.vat_total_pln IS DISTINCT FROM OLD.vat_total_pln
    OR NEW.vat_breakdown IS DISTINCT FROM OLD.vat_breakdown
    OR NEW.buyer_nip IS DISTINCT FROM OLD.buyer_nip
    OR NEW.buyer_tax_id IS DISTINCT FROM OLD.buyer_tax_id
    OR NEW.buyer_name IS DISTINCT FROM OLD.buyer_name
    OR NEW.corrected_invoice_id IS DISTINCT FROM OLD.corrected_invoice_id
  )) THEN
    RAISE EXCEPTION 'Wystawionej faktury % nie można zmienić – wystaw fakturę korygującą', coalesce(OLD.number, '')
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION public.sales_invoice_items_issued_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  inv public.sales_invoices;
BEGIN
  -- kaskada z usunięcia faktury (szkicu, odrzuconej w KSeF) albo firmy – dozwolona
  IF pg_trigger_depth() > 1 THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  SELECT * INTO inv FROM public.sales_invoices
   WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.invoice_id ELSE NEW.invoice_id END;
  IF FOUND AND NOT public.sales_invoice_unlocked(inv) THEN
    RAISE EXCEPTION 'Pozycji wystawionej faktury % nie można zmienić – wystaw fakturę korygującą', coalesce(inv.number, '')
      USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.invoice_id IS DISTINCT FROM OLD.invoice_id THEN
    SELECT * INTO inv FROM public.sales_invoices WHERE id = OLD.invoice_id;
    IF FOUND AND NOT public.sales_invoice_unlocked(inv) THEN
      RAISE EXCEPTION 'Pozycji wystawionej faktury % nie można zmienić – wystaw fakturę korygującą', coalesce(inv.number, '')
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
CREATE OR REPLACE FUNCTION public.sales_invoice_payment_bank_dupe_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  target text := coalesce(NEW.invoice_id::text, NEW.ksef_invoice_id::text, NEW.archived_invoice_id::text);
BEGIN
  IF NEW.bank_transaction_id IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE'
     AND OLD.bank_transaction_id IS NOT DISTINCT FROM NEW.bank_transaction_id
     AND coalesce(OLD.invoice_id::text, OLD.ksef_invoice_id::text, OLD.archived_invoice_id::text) = target
     AND OLD.kind IS NOT DISTINCT FROM NEW.kind THEN
    RETURN NEW;
  END IF;
  -- równoległe zapisy tej samej operacji czekają na siebie (bez unikalnego indeksu – stare dane mogą mieć duble)
  PERFORM pg_advisory_xact_lock(hashtextextended('sales_invoice_payments:' || NEW.bank_transaction_id::text, 0));
  IF EXISTS (
    SELECT 1 FROM public.sales_invoice_payments p
     WHERE p.bank_transaction_id = NEW.bank_transaction_id
       AND coalesce(p.invoice_id::text, p.ksef_invoice_id::text, p.archived_invoice_id::text) = target
       AND p.kind IS NOT DISTINCT FROM NEW.kind
       AND p.id <> NEW.id
  ) THEN
    RAISE EXCEPTION 'Ta operacja bankowa jest już zapisana jako wpłata na tę fakturę' USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION public.sales_invoice_rate_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM 'issued'
     OR coalesce(NEW.kind, '') = 'PRO'
     OR coalesce(NEW.currency, 'UAH') = 'UAH'
     OR coalesce(NEW.exchange_rate, 0) > 0 THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND OLD.status = 'issued'
     AND OLD.currency IS NOT DISTINCT FROM NEW.currency
     AND OLD.exchange_rate IS NOT DISTINCT FROM NEW.exchange_rate
     AND OLD.net_total IS NOT DISTINCT FROM NEW.net_total
     AND OLD.vat_total IS NOT DISTINCT FROM NEW.vat_total
     AND OLD.gross_total IS NOT DISTINCT FROM NEW.gross_total THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Рахунок у валюті % не можна виставити без курсу – вкажіть курс валюти (завантажте з НБУ)', NEW.currency
    USING ERRCODE = 'P0001';
END;
$$;
CREATE OR REPLACE FUNCTION public.sales_invoice_unlocked(inv public.sales_invoices) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT inv.status IS DISTINCT FROM 'issued'
      OR (coalesce(inv.ksef_status, '') NOT IN ('queued', 'sending', 'processing', 'accepted')
          AND (coalesce(inv.ksef_status, '') IN ('rejected', 'error')
               OR (coalesce(inv.approval_status, '') IN ('pending', 'rejected') AND inv.last_emailed_at IS NULL)
               OR coalesce(inv.source_protocol ->> 'kind', '') = 'photo'));
$$;
CREATE OR REPLACE FUNCTION public.site_traffic_report(p_from date, p_to date) RETURNS TABLE(day date, source text, visitors bigint, views bigint, clickers bigint, starters bigint, signups bigint)
    LANGUAGE sql STABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  WITH ev AS (
    SELECT
      e.day,
      e.kind,
      e.visitor,
      first_value(e.source) OVER (
        PARTITION BY e.day, e.visitor
        ORDER BY (e.source = 'wewnetrzne'), e.created_at, e.id
      ) AS landing
    FROM public.site_traffic_events e
    WHERE e.day BETWEEN p_from AND p_to
  )
  SELECT
    ev.day,
    CASE WHEN ev.landing = 'wewnetrzne' THEN 'bezposrednie' ELSE ev.landing END AS source,
    count(DISTINCT ev.visitor) FILTER (WHERE ev.kind = 'wejscie') AS visitors,
    count(*) FILTER (WHERE ev.kind = 'wejscie') AS views,
    count(DISTINCT ev.visitor) FILTER (WHERE ev.kind = 'klik') AS clickers,
    count(DISTINCT ev.visitor) FILTER (WHERE ev.kind = 'start') AS starters,
    count(*) FILTER (WHERE ev.kind = 'rejestracja') AS signups
  FROM ev
  GROUP BY 1, 2
  ORDER BY 1, 2
$$;
CREATE OR REPLACE FUNCTION public.superadmin_action_log_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  RAISE EXCEPTION 'Dziennika superadmina nie można zmieniać ani usuwać' USING ERRCODE = 'P0001';
END;
$$;
CREATE OR REPLACE FUNCTION public.tax_obligations_replace_bank_history() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_paid numeric;
  v_last date;
BEGIN
  IF NEW.source IS DISTINCT FROM 'bank' AND EXISTS (
    SELECT 1 FROM public.tax_obligations o
     WHERE o.company_id = NEW.company_id AND o.month = NEW.month AND o.tax_type = NEW.tax_type
       AND o.source = 'bank' AND o.id <> NEW.id
  ) THEN
    UPDATE public.tax_obligation_payments p
       SET obligation_id = NEW.id
     WHERE p.obligation_id IN (
       SELECT o.id FROM public.tax_obligations o
        WHERE o.company_id = NEW.company_id AND o.month = NEW.month AND o.tax_type = NEW.tax_type
          AND o.source = 'bank' AND o.id <> NEW.id
     );
    DELETE FROM public.tax_obligations o
     WHERE o.company_id = NEW.company_id AND o.month = NEW.month AND o.tax_type = NEW.tax_type
       AND o.source = 'bank' AND o.id <> NEW.id;
    SELECT COALESCE(SUM(amount), 0), MAX(payment_date) INTO v_paid, v_last
      FROM public.tax_obligation_payments WHERE obligation_id = NEW.id;
    UPDATE public.tax_obligations
       SET paid_amount = v_paid,
           paid_at = CASE WHEN v_last IS NULL THEN paid_at ELSE (v_last + time '12:00') AT TIME ZONE 'UTC' END,
           status = CASE
             WHEN v_paid >= amount - 0.005 THEN 'paid'
             WHEN v_paid > 0.005 THEN 'partially_paid'
             ELSE status
           END,
           updated_at = now()
     WHERE id = NEW.id;
  END IF;
  RETURN NULL;
END;
$$;
CREATE OR REPLACE FUNCTION public.usage_stats_purge(p_keep_days integer DEFAULT 730) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
DECLARE
  cutoff date := current_date - greatest(p_keep_days, 60);
  n integer := 0;
  c integer;
BEGIN
  DELETE FROM public.user_activity_daily WHERE day < cutoff; GET DIAGNOSTICS c = ROW_COUNT; n := n + c;
  DELETE FROM public.user_action_daily WHERE day < cutoff; GET DIAGNOSTICS c = ROW_COUNT; n := n + c;
  DELETE FROM public.user_nav_daily WHERE day < cutoff; GET DIAGNOSTICS c = ROW_COUNT; n := n + c;
  RETURN n;
END;
$$;
CREATE OR REPLACE FUNCTION public.user_nav_add(p_day date, p_user text, p_company text, p_from text, p_to text, p_via text, p_device text, p_moves integer) RETURNS void
    LANGUAGE sql
    SET search_path TO 'public'
    AS $$
  INSERT INTO public.user_nav_daily (day, user_id, company_id, from_path, to_path, via, device, moves, last_at)
  VALUES (p_day, p_user, p_company, p_from, p_to, coalesce(p_via, 'inne'), coalesce(p_device, 'komputer'),
          greatest(p_moves, 0), now())
  ON CONFLICT (day, user_id, (coalesce(company_id, '')), from_path, to_path, via, device)
  DO UPDATE SET moves = public.user_nav_daily.moves + excluded.moves, last_at = now();
$$;
CREATE OR REPLACE FUNCTION public.comm_package_return(p_take_key text, p_return_key text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  l public.comm_ledger%ROWTYPE;
  v_units INTEGER;
BEGIN
  -- blokada wiersza pobrania: dwa równoległe zwroty tego samego pobrania idą po kolei
  SELECT * INTO l FROM public.comm_ledger WHERE idempotency_key = p_take_key FOR UPDATE;
  IF NOT FOUND OR l.package_id IS NULL THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.comm_ledger WHERE idempotency_key = p_return_key) THEN RETURN false; END IF;
  -- to pobranie zwrócono już innym kluczem (FIN-D7)
  IF EXISTS (SELECT 1 FROM public.comm_ledger
              WHERE kind = 'package_return' AND package_id = l.package_id AND meta->>'take_key' = p_take_key) THEN
    RETURN false;
  END IF;
  v_units := COALESCE((l.meta->>'units')::INTEGER, 1);
  UPDATE public.comm_company_packages SET used = GREATEST(0, used - v_units),
    status = CASE WHEN status = 'used' THEN 'active' ELSE status END
    WHERE id = l.package_id;
  INSERT INTO public.comm_ledger (company_id, kind, amount, currency, message_id, package_id, idempotency_key, meta)
    VALUES (l.company_id, 'package_return', 0, l.currency, l.message_id, l.package_id, p_return_key,
            coalesce(l.meta, '{}'::jsonb) || jsonb_build_object('take_key', p_take_key));
  RETURN true;
END $$;
CREATE OR REPLACE FUNCTION public.comm_package_take(p_company text, p_channel text, p_category text, p_units integer, p_key text, p_message_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  p public.comm_company_packages%ROWTYPE;
  v_existing UUID;
BEGIN
  SELECT package_id INTO v_existing FROM public.comm_ledger WHERE idempotency_key = p_key;
  IF FOUND THEN RETURN v_existing; END IF;
  -- FOR UPDATE bez SKIP LOCKED: równoległe pobranie czeka na zapis poprzedniego i sprawdza wolne sztuki ponownie
  -- (SKIP LOCKED pomijał zablokowany pakiet i wiadomość szła na saldo portfela mimo wolnych sztuk – FIN-D6)
  SELECT * INTO p FROM public.comm_company_packages
    WHERE company_id = p_company AND channel = p_channel AND status = 'active'
      AND (category IS NULL OR category = p_category)
      AND (expires_at IS NULL OR expires_at > now())
      AND quantity - used >= p_units
    ORDER BY expires_at NULLS LAST, purchased_at
    LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  UPDATE public.comm_company_packages SET used = used + p_units,
    status = CASE WHEN used + p_units >= quantity THEN 'used' ELSE status END
    WHERE id = p.id;
  INSERT INTO public.comm_ledger (company_id, kind, amount, currency, message_id, package_id, idempotency_key, meta)
    VALUES (p_company, 'package_use', 0, p.currency, p_message_id, p.id, p_key, jsonb_build_object('units', p_units, 'category', p_category));
  RETURN p.id;
END $$;
CREATE OR REPLACE FUNCTION public.company_storage_bytes(p_company text, p_until timestamp with time zone) RETURNS bigint
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'storage'
    AS $$
  select
    coalesce((select sum(octet_length(k.xml_content)) from public.ksef_imported_invoices k
              where k.company_id = p_company and k.xml_content is not null
                and coalesce(k.xml_downloaded_at, k.created_at) < p_until), 0)
  + coalesce((select sum(d.file_size) from public.documents d
              where d.company_id = p_company and d.created_at < p_until), 0)
  + coalesce((select sum(f.bytes) from public.company_files f
              where f.company_id = p_company and f.created_at < p_until
                and not exists (select from public.documents d
                                where d.company_id = p_company and d.file_path = f.path)), 0)
  + coalesce((select sum(a.file_size) from public.message_attachments a
              where a.company_id = p_company and a.created_at < p_until), 0)
  + coalesce((select sum((o.metadata->>'size')::bigint) from storage.objects o
              where o.bucket_id <> 'upload-staging'
                and p_company in (split_part(o.name, '/', 1), split_part(o.name, '/', 2))
                and o.created_at < p_until), 0)
$$;
CREATE OR REPLACE FUNCTION public.misk_activity_capture() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  h json;
  v_actor text;
  v_op text;
  o jsonb;
  n jsonb;
  d_old jsonb;
  d_new jsonb;
  r jsonb;
  v_company text;
  v_row text;
  v_parent text;
  v_label text;
  v_block text;
  s_old record;
  s_new record;
  v_edit text;
  v_since timestamptz;
  v_conf record;
BEGIN
  IF coalesce(current_setting('misk.undo_running', true), '') = 'on' THEN RETURN NULL; END IF;
  BEGIN
    h := nullif(current_setting('request.headers', true), '')::json;
  EXCEPTION WHEN others THEN
    h := NULL;
  END;
  v_actor := left(nullif(h ->> 'x-misk-user', ''), 80);
  IF v_actor IS NULL THEN RETURN NULL; END IF;
  v_op := left(coalesce(nullif(h ->> 'x-misk-op', ''), 'tx:' || txid_current()::text), 120);

  IF tg_op = 'UPDATE' THEN
    o := to_jsonb(OLD);
    n := to_jsonb(NEW);
    SELECT jsonb_object_agg(key, value) INTO d_old FROM jsonb_each(o)
      WHERE key NOT IN ('updated_at', 'last_seen_at', 'issuing_at') AND (n -> key) IS DISTINCT FROM value;
    IF d_old IS NULL THEN RETURN NULL; END IF;
    SELECT jsonb_object_agg(key, n -> key) INTO d_new FROM jsonb_each(d_old);
  ELSIF tg_op = 'DELETE' THEN
    o := to_jsonb(OLD);
    d_old := o;
  ELSE
    n := to_jsonb(NEW);
    d_new := n;
  END IF;
  r := coalesce(n, o);

  v_row := r ->> 'id';
  v_parent := coalesce(r ->> 'invoice_id', r ->> 'project_id', r ->> 'worker_id', r ->> 'offer_id');
  IF tg_table_name = 'companies' THEN
    v_company := r ->> 'id';
  ELSE
    v_company := r ->> 'company_id';
  END IF;
  IF v_company IS NULL AND tg_table_name = 'sales_invoice_items' THEN
    SELECT company_id::text INTO v_company FROM public.sales_invoices WHERE id = (r ->> 'invoice_id')::uuid;
  END IF;
  IF v_company IS NULL THEN RETURN NULL; END IF;

  -- „Ktoś zmienił to w międzyczasie”: tylko dla rekordu wskazanego przez formularz (x-misk-edit)
  v_edit := nullif(h ->> 'x-misk-edit', '');
  IF v_edit IS NOT NULL AND tg_op <> 'INSERT' AND coalesce(h ->> 'x-misk-force', '') <> '1' THEN
    BEGIN
      v_since := (h ->> 'x-misk-since')::timestamptz;
    EXCEPTION WHEN others THEN
      v_since := NULL;
    END;
    IF v_since IS NOT NULL AND split_part(v_edit, ':', 2) IN (v_row, v_parent) THEN
      SELECT l.actor, l.created_at, coalesce(u.name, u.email, 'inna osoba') AS who INTO v_conf
      FROM public.company_activity_log l
      LEFT JOIN public.users u ON u.id::text = l.actor
      WHERE l.company_id = v_company
        AND l.created_at > v_since
        AND l.actor <> v_actor
        AND l.undone_at IS NULL
        AND (l.row_key = split_part(v_edit, ':', 2) OR l.parent_key = split_part(v_edit, ':', 2))
      ORDER BY l.created_at DESC
      LIMIT 1;
      IF FOUND THEN
        RAISE EXCEPTION 'MISK_CONFLICT|%|%', v_conf.who, to_char(v_conf.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  SELECT * INTO s_old FROM public.misk_activity_strip(d_old);
  SELECT * INTO s_new FROM public.misk_activity_strip(d_new);

  -- Czego „Cofnij” nie ruszy
  IF v_row IS NULL THEN
    v_block := 'Tej zmiany nie da się cofnąć automatycznie.';
  ELSIF tg_table_name = 'sales_invoices' AND (
      (tg_op <> 'DELETE' AND n ->> 'status' = 'issued' AND (o IS NULL OR o ->> 'status' IS DISTINCT FROM 'issued'))
      OR (tg_op = 'DELETE' AND (o ->> 'status' = 'issued' OR o ->> 'ksef_number' IS NOT NULL))
      OR (tg_op = 'UPDATE' AND EXISTS (SELECT 1 FROM jsonb_object_keys(d_new) k WHERE k LIKE 'ksef%' OR k = 'number'))
    ) THEN
    v_block := 'Wystawionej faktury ani zmian w KSeF nie da się cofnąć. Zrób korektę albo anuluj fakturę.';
  ELSIF tg_table_name = 'companies' AND tg_op = 'DELETE' THEN
    v_block := 'Usunięcia firmy nie da się cofnąć.';
  ELSIF cardinality(s_old.removed) > 0 AND tg_op = 'DELETE' THEN
    v_block := 'Ten rekord miał dane, których historia nie przechowuje – nie da się go odtworzyć.';
  ELSIF cardinality(s_new.removed) > 0 AND tg_op = 'UPDATE' THEN
    v_block := 'Ta zmiana dotyczyła danych, których historia nie przechowuje.';
  END IF;

  v_label := left(coalesce(
    r ->> 'number', r ->> 'invoice_number', r ->> 'name', r ->> 'title', r ->> 'full_name',
    nullif(trim(coalesce(r ->> 'first_name', '') || ' ' || coalesce(r ->> 'last_name', '')), ''),
    r ->> 'file_name', r ->> 'filename', r ->> 'original_name', r ->> 'code', r ->> 'description', r ->> 'label',
    r ->> 'counterparty_name', r ->> 'person_name', r ->> 'plate'
  ), 160);

  INSERT INTO public.company_activity_log
    (company_id, actor, op_id, table_name, row_key, parent_key, action, record_label, page, old_data, new_data, undoable, undo_block)
  VALUES (
    v_company, v_actor, v_op, tg_table_name, v_row, v_parent, tg_op, v_label,
    left(nullif(h ->> 'x-misk-page', ''), 200),
    s_old.kept, s_new.kept, v_block IS NULL, v_block
  );
  RETURN NULL;
END;
$$;
CREATE OR REPLACE FUNCTION public.misk_phone_key(p text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT CASE
    WHEN d = '' THEN NULL
    WHEN length(d) = 9 THEN '380' || d
    WHEN length(d) = 10 AND left(d, 1) = '0' THEN '380' || substr(d, 2)
    ELSE d
  END
  FROM (SELECT regexp_replace(coalesce(p, ''), '\D', '', 'g') AS d) x
$$;
CREATE OR REPLACE FUNCTION public.misk_undo_ops(p_ops text[], p_actor text, p_company text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
DECLARE
  l record;
  cur jsonb;
  later record;
  k text;
  cols text;
  sets text;
  cnt integer := 0;
  id_type text;
BEGIN
  PERFORM set_config('misk.undo_running', 'on', true);
  FOR l IN
    SELECT * FROM public.company_activity_log
    WHERE op_id = ANY(p_ops) AND company_id = p_company AND undone_at IS NULL
    ORDER BY id DESC
    FOR UPDATE
  LOOP
    IF l.actor <> p_actor THEN
      RAISE EXCEPTION 'Możesz cofnąć tylko swoje zmiany.' USING ERRCODE = 'P0001';
    END IF;
    IF NOT l.undoable THEN
      RAISE EXCEPTION '%', coalesce(l.undo_block, 'Tej zmiany nie da się cofnąć.') USING ERRCODE = 'P0001';
    END IF;
    IF to_regclass(format('public.%I', l.table_name)) IS NULL THEN
      RAISE EXCEPTION 'Tej zmiany nie da się już cofnąć.' USING ERRCODE = 'P0001';
    END IF;

    -- Ktoś inny zmienił ten rekord później?
    SELECT a.created_at, coalesce(u.name, u.email, 'inna osoba') AS who INTO later
    FROM public.company_activity_log a
    LEFT JOIN public.users u ON u.id::text = a.actor
    WHERE a.table_name = l.table_name AND a.row_key = l.row_key AND a.id > l.id
      AND a.undone_at IS NULL AND NOT (a.op_id = ANY(p_ops))
    ORDER BY a.id DESC LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'Nie da się cofnąć: „%” zmienił(a) potem %. Najpierw cofnij nowsze zmiany albo popraw ręcznie.',
        coalesce(l.record_label, 'rekord'), later.who USING ERRCODE = 'P0001';
    END IF;

    -- Porównanie w typie klucza (uuid albo text), żeby działał indeks klucza głównego zamiast odczytu całej tabeli
    SELECT format_type(a.atttypid, a.atttypmod) INTO id_type FROM pg_attribute a
     WHERE a.attrelid = format('public.%I', l.table_name)::regclass AND a.attname = 'id' AND NOT a.attisdropped;
    EXECUTE format('SELECT to_jsonb(t) FROM public.%I t WHERE t.id = $1::%s', l.table_name, id_type) INTO cur USING l.row_key;

    IF l.action = 'INSERT' THEN
      IF cur IS NOT NULL THEN
        EXECUTE format('DELETE FROM public.%I WHERE id = $1::%s', l.table_name, id_type) USING l.row_key;
      END IF;
    ELSIF l.action = 'UPDATE' THEN
      IF cur IS NULL THEN
        RAISE EXCEPTION 'Nie da się cofnąć: „%” został później usunięty.', coalesce(l.record_label, 'rekord') USING ERRCODE = 'P0001';
      END IF;
      FOR k IN SELECT jsonb_object_keys(l.new_data) LOOP
        IF (cur -> k) IS DISTINCT FROM (l.new_data -> k) THEN
          RAISE EXCEPTION 'Nie da się cofnąć: „%” zmienił się w międzyczasie.', coalesce(l.record_label, 'rekord') USING ERRCODE = 'P0001';
        END IF;
      END LOOP;
      SELECT string_agg(format('%I = r.%I', a.attname, a.attname), ', ') INTO sets
      FROM pg_attribute a
      WHERE a.attrelid = format('public.%I', l.table_name)::regclass AND a.attnum > 0 AND NOT a.attisdropped
        AND a.attgenerated = '' AND l.old_data ? a.attname;
      IF sets IS NOT NULL THEN
        EXECUTE format('UPDATE public.%I t SET %s FROM jsonb_populate_record(NULL::public.%I, $1) r WHERE t.id = $2::%s',
          l.table_name, sets, l.table_name, id_type) USING l.old_data, l.row_key;
      END IF;
    ELSE
      IF cur IS NULL THEN
        SELECT string_agg(format('%I', a.attname), ', ') INTO cols
        FROM pg_attribute a
        WHERE a.attrelid = format('public.%I', l.table_name)::regclass AND a.attnum > 0 AND NOT a.attisdropped
          AND a.attgenerated = '' AND l.old_data ? a.attname;
        EXECUTE format('INSERT INTO public.%I (%s) OVERRIDING SYSTEM VALUE SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1)',
          l.table_name, cols, cols, l.table_name) USING l.old_data;
      END IF;
    END IF;

    UPDATE public.company_activity_log SET undone_at = now(), undone_by = p_actor WHERE id = l.id;
    cnt := cnt + 1;
  END LOOP;
  RETURN cnt;
END;
$_$;
CREATE OR REPLACE FUNCTION public.misk_users_phone_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE k text;
BEGIN
  IF NEW.phone IS NULL OR NEW.phone = '' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.phone IS NOT DISTINCT FROM NEW.phone
     AND OLD.is_demo IS NOT DISTINCT FROM NEW.is_demo AND OLD.role IS NOT DISTINCT FROM NEW.role THEN
    RETURN NEW;
  END IF;
  k := public.misk_phone_key(NEW.phone);
  IF k IS NULL THEN RETURN NEW; END IF;
  IF NEW.is_demo IS TRUE THEN
    IF EXISTS (SELECT 1 FROM public.users o WHERE o.id <> NEW.id AND public.misk_phone_key(o.phone) = k) THEN
      NEW.phone := NULL;
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.role IS DISTINCT FROM 'super_admin' AND EXISTS (
       SELECT 1 FROM public.users o
        WHERE o.id <> NEW.id AND o.is_demo IS NOT TRUE AND o.role IS DISTINCT FROM 'super_admin'
          AND public.misk_phone_key(o.phone) = k) THEN
    RAISE EXCEPTION 'phone_taken: numer jest już przypisany do innego konta' USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.office_time_auto_add(p_user text, p_company text, p_date date, p_seconds integer) RETURNS integer
    LANGUAGE sql
    SET search_path TO 'public'
    AS $$
  INSERT INTO public.office_time_auto (user_id, company_id, work_date, office_key, seconds, updated_at)
  VALUES (p_user, p_company, p_date, '', least(greatest(p_seconds, 0), 86400), now())
  ON CONFLICT (user_id, company_id, work_date, office_key)
  DO UPDATE SET seconds = least(public.office_time_auto.seconds + greatest(excluded.seconds, 0), 86400), updated_at = now()
  RETURNING seconds;
$$;
DROP FUNCTION IF EXISTS public.office_year_revenue(text[], date, date);
CREATE OR REPLACE FUNCTION public.office_year_revenue(company_ids text[], d_from date, d_to date) RETURNS TABLE(company_id text, sales_net numeric, cash_net numeric, sales_gross numeric, cash_gross numeric, b2c_net numeric)
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  WITH own_sales AS (
    SELECT s.company_id,
      coalesce(s.net_pln, s.net_total, 0) AS net,
      coalesce(s.gross_pln, s.gross_total, s.net_pln, s.net_total, 0) AS gross,
      (nullif(trim(coalesce(s.buyer_nip, '')), '') IS NULL
        AND nullif(trim(coalesce(s.buyer_tax_id, '')), '') IS NULL
        AND upper(coalesce(s.buyer_id_type, 'NONE')) IN ('NONE', '')) AS b2c
    FROM sales_invoices s
    WHERE s.company_id = ANY(company_ids) AND s.issue_date BETWEEN d_from AND d_to
      AND coalesce(s.status, '') NOT IN ('draft', 'cancelled')
      AND upper(coalesce(s.kind, '')) NOT IN ('PROFORMA', 'PRO')
  ),
  ksef_sales AS (
    SELECT k.company_id,
      coalesce(k.net_pln, k.net_amount, 0) AS net,
      coalesce(k.gross_pln, k.gross_amount, k.net_pln, k.net_amount, 0) AS gross,
      (nullif(trim(coalesce(k.buyer_nip, '')), '') IS NULL
        AND nullif(trim(coalesce(k.buyer_identifier_value, '')), '') IS NULL
        AND lower(coalesce(k.buyer_identifier_type, 'brakid')) IN ('brakid', 'none', '')) AS b2c
    FROM ksef_imported_invoices k
    WHERE k.company_id = ANY(company_ids) AND k.issue_date BETWEEN d_from AND d_to
      AND k.subject_type = 'Subject1'
      AND coalesce(k.review_status, '') <> 'hidden'
      AND NOT EXISTS (
        -- ten sam warunek co own_sales, ale szukany po indeksie numeru KSeF (uq_sales_invoices_ksef_number)
        SELECT 1 FROM sales_invoices o
        WHERE o.ksef_number = k.ksef_number AND o.company_id = k.company_id
          AND o.issue_date BETWEEN d_from AND d_to
          AND coalesce(o.status, '') NOT IN ('draft', 'cancelled')
          AND upper(coalesce(o.kind, '')) NOT IN ('PROFORMA', 'PRO'))
  ),
  sales AS (
    SELECT company_id, sum(net) AS net, sum(gross) AS gross, sum(CASE WHEN b2c THEN net ELSE 0 END) AS b2c FROM (
      SELECT company_id, net, gross, b2c FROM own_sales UNION ALL SELECT company_id, net, gross, b2c FROM ksef_sales
    ) x GROUP BY 1
  ),
  cash AS (
    SELECT c.company_id, sum(coalesce(c.net_total, 0)) AS net, sum(coalesce(c.gross_total, c.net_total, 0)) AS gross
    FROM cash_register_reports c
    WHERE c.company_id = ANY(company_ids)
      AND c.period_month BETWEEN to_char(d_from, 'YYYY-MM') AND to_char(d_to, 'YYYY-MM')
    GROUP BY 1
  )
  SELECT id, coalesce(s.net, 0), coalesce(c.net, 0), coalesce(s.gross, 0), coalesce(c.gross, 0), coalesce(s.b2c, 0)
  FROM unnest(company_ids) AS id
  LEFT JOIN sales s ON s.company_id = id
  LEFT JOIN cash c ON c.company_id = id
$$;
CREATE OR REPLACE FUNCTION public.user_activity_add(p_day date, p_user text, p_company text, p_path text, p_tab text, p_visits integer, p_seconds integer) RETURNS void
    LANGUAGE sql
    SET search_path TO 'public'
    AS $$
  INSERT INTO public.user_activity_daily (day, user_id, company_id, path, tab, visits, seconds, last_at)
  VALUES (p_day, p_user, p_company, p_path, coalesce(p_tab, ''), greatest(p_visits, 0), greatest(p_seconds, 0), now())
  ON CONFLICT (day, user_id, (coalesce(company_id, '')), path, tab)
  DO UPDATE SET visits = public.user_activity_daily.visits + excluded.visits,
                seconds = public.user_activity_daily.seconds + excluded.seconds,
                last_at = now();
$$;

-- ===== Widoki =====
CREATE OR REPLACE VIEW public.accounting_ai_instructions_active WITH (security_invoker='true') AS
 SELECT DISTINCT ON (i.area) i.id,
    i.area,
    i.version,
    i.text,
    i.created_by,
    i.created_at,
    e.actor AS activated_by,
    e.created_at AS activated_at,
    e.eval_run_id
   FROM (public.accounting_ai_instructions i
     JOIN LATERAL ( SELECT ev.action,
            ev.actor,
            ev.created_at,
            ev.eval_run_id
           FROM public.accounting_ai_instruction_events ev
          WHERE (ev.instruction_id = i.id)
          ORDER BY ev.created_at DESC, ev.id DESC
         LIMIT 1) e ON ((e.action = 'aktywacja'::text)))
  ORDER BY i.area, i.version DESC;
CREATE OR REPLACE VIEW public.accounting_decisions_current WITH (security_invoker='true') AS
 SELECT id,
    company_id,
    area,
    year,
    proposal_key,
    fingerprint,
    proposal,
    decision,
    correction,
    justification,
    decided_by,
    decided_at,
    case_id,
    case_type,
    document_type,
    document_ref,
    business_context,
    ai_proposal,
    ai_argument,
    legal_basis,
    law_version,
    ai_confidence_label,
    ai_confidence,
    ai_doubts,
    scope,
    exceptions,
    model_version,
    rule_code,
    rule_version,
    supersedes_id
   FROM public.accounting_decisions d
  WHERE (NOT (EXISTS ( SELECT 1
           FROM public.accounting_decisions n
          WHERE (n.supersedes_id = d.id))));

-- ===== Klucze i ograniczenia =====
ALTER TABLE public.aml_tx_reviews DROP CONSTRAINT IF EXISTS aml_tx_reviews_company_id_item_key_key;
ALTER TABLE public.aml_client_cards DROP CONSTRAINT IF EXISTS aml_client_cards_pkey;
ALTER TABLE ONLY public.aml_client_cards
    ADD CONSTRAINT aml_client_cards_pkey PRIMARY KEY (company_id, office_key);
ALTER TABLE public.office_client_settings DROP CONSTRAINT IF EXISTS office_client_settings_pkey;
ALTER TABLE ONLY public.office_client_settings
    ADD CONSTRAINT office_client_settings_pkey PRIMARY KEY (company_id, office_key);
ALTER TABLE public.office_staff_rates DROP CONSTRAINT IF EXISTS office_staff_rates_pkey;
ALTER TABLE ONLY public.office_staff_rates
    ADD CONSTRAINT office_staff_rates_pkey PRIMARY KEY (office_key, user_id);
ALTER TABLE public.office_status_marks DROP CONSTRAINT IF EXISTS office_status_marks_pkey;
ALTER TABLE ONLY public.office_status_marks
    ADD CONSTRAINT office_status_marks_pkey PRIMARY KEY (company_id, period, kind, office_key);
ALTER TABLE public.office_time_auto DROP CONSTRAINT IF EXISTS office_time_auto_pkey;
ALTER TABLE ONLY public.office_time_auto
    ADD CONSTRAINT office_time_auto_pkey PRIMARY KEY (user_id, company_id, work_date, office_key);
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_ai_instruction_events_pkey' AND conrelid = 'public.accounting_ai_instruction_events'::regclass) THEN
    ALTER TABLE ONLY public.accounting_ai_instruction_events ADD CONSTRAINT accounting_ai_instruction_events_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_ai_instructions_pkey' AND conrelid = 'public.accounting_ai_instructions'::regclass) THEN
    ALTER TABLE ONLY public.accounting_ai_instructions ADD CONSTRAINT accounting_ai_instructions_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_ai_instructions_version_uq' AND conrelid = 'public.accounting_ai_instructions'::regclass) THEN
    ALTER TABLE ONLY public.accounting_ai_instructions ADD CONSTRAINT accounting_ai_instructions_version_uq UNIQUE (area, version);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_conflict_events_pkey' AND conrelid = 'public.accounting_conflict_events'::regclass) THEN
    ALTER TABLE ONLY public.accounting_conflict_events ADD CONSTRAINT accounting_conflict_events_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_decision_outcomes_pkey' AND conrelid = 'public.accounting_decision_outcomes'::regclass) THEN
    ALTER TABLE ONLY public.accounting_decision_outcomes ADD CONSTRAINT accounting_decision_outcomes_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_decisions_pkey' AND conrelid = 'public.accounting_decisions'::regclass) THEN
    ALTER TABLE ONLY public.accounting_decisions ADD CONSTRAINT accounting_decisions_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_eval_runs_pkey' AND conrelid = 'public.accounting_eval_runs'::regclass) THEN
    ALTER TABLE ONLY public.accounting_eval_runs ADD CONSTRAINT accounting_eval_runs_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_intel_access_log_pkey' AND conrelid = 'public.accounting_intel_access_log'::regclass) THEN
    ALTER TABLE ONLY public.accounting_intel_access_log ADD CONSTRAINT accounting_intel_access_log_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_knowledge_events_pkey' AND conrelid = 'public.accounting_knowledge_events'::regclass) THEN
    ALTER TABLE ONLY public.accounting_knowledge_events ADD CONSTRAINT accounting_knowledge_events_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_knowledge_law_links_pkey' AND conrelid = 'public.accounting_knowledge_law_links'::regclass) THEN
    ALTER TABLE ONLY public.accounting_knowledge_law_links ADD CONSTRAINT accounting_knowledge_law_links_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_knowledge_pkey' AND conrelid = 'public.accounting_knowledge'::regclass) THEN
    ALTER TABLE ONLY public.accounting_knowledge ADD CONSTRAINT accounting_knowledge_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_law_reviews_pkey' AND conrelid = 'public.accounting_law_reviews'::regclass) THEN
    ALTER TABLE ONLY public.accounting_law_reviews ADD CONSTRAINT accounting_law_reviews_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_law_reviews_uq' AND conrelid = 'public.accounting_law_reviews'::regclass) THEN
    ALTER TABLE ONLY public.accounting_law_reviews ADD CONSTRAINT accounting_law_reviews_uq UNIQUE (law_change_id, link_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_reference_cases_pkey' AND conrelid = 'public.accounting_reference_cases'::regclass) THEN
    ALTER TABLE ONLY public.accounting_reference_cases ADD CONSTRAINT accounting_reference_cases_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agencies_pkey' AND conrelid = 'public.agencies'::regclass) THEN
    ALTER TABLE ONLY public.agencies ADD CONSTRAINT agencies_pkey PRIMARY KEY (project_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_candidates_pkey' AND conrelid = 'public.agency_candidates'::regclass) THEN
    ALTER TABLE ONLY public.agency_candidates ADD CONSTRAINT agency_candidates_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_jobs_pkey' AND conrelid = 'public.agency_jobs'::regclass) THEN
    ALTER TABLE ONLY public.agency_jobs ADD CONSTRAINT agency_jobs_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_orders_pkey' AND conrelid = 'public.agency_orders'::regclass) THEN
    ALTER TABLE ONLY public.agency_orders ADD CONSTRAINT agency_orders_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_placements_pkey' AND conrelid = 'public.agency_placements'::regclass) THEN
    ALTER TABLE ONLY public.agency_placements ADD CONSTRAINT agency_placements_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_project_terms_pkey' AND conrelid = 'public.agency_project_terms'::regclass) THEN
    ALTER TABLE ONLY public.agency_project_terms ADD CONSTRAINT agency_project_terms_pkey PRIMARY KEY (project_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_settings_pkey' AND conrelid = 'public.agency_settings'::regclass) THEN
    ALTER TABLE ONLY public.agency_settings ADD CONSTRAINT agency_settings_pkey PRIMARY KEY (company_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_sites_pkey' AND conrelid = 'public.agency_sites'::regclass) THEN
    ALTER TABLE ONLY public.agency_sites ADD CONSTRAINT agency_sites_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_timesheets_order_id_period_key' AND conrelid = 'public.agency_timesheets'::regclass) THEN
    ALTER TABLE ONLY public.agency_timesheets ADD CONSTRAINT agency_timesheets_order_id_period_key UNIQUE (order_id, period);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_timesheets_pkey' AND conrelid = 'public.agency_timesheets'::regclass) THEN
    ALTER TABLE ONLY public.agency_timesheets ADD CONSTRAINT agency_timesheets_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_user_reservations_pkey' AND conrelid = 'public.ai_user_reservations'::regclass) THEN
    ALTER TABLE ONLY public.ai_user_reservations ADD CONSTRAINT ai_user_reservations_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'aml_procedure_notices_pkey' AND conrelid = 'public.aml_procedure_notices'::regclass) THEN
    ALTER TABLE ONLY public.aml_procedure_notices ADD CONSTRAINT aml_procedure_notices_pkey PRIMARY KEY (office_key, law_key);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'aml_procedures_office_key_version_key' AND conrelid = 'public.aml_procedures'::regclass) THEN
    ALTER TABLE ONLY public.aml_procedures ADD CONSTRAINT aml_procedures_office_key_version_key UNIQUE (office_key, version);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'aml_procedures_pkey' AND conrelid = 'public.aml_procedures'::regclass) THEN
    ALTER TABLE ONLY public.aml_procedures ADD CONSTRAINT aml_procedures_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'balance_confirmations_company_id_number_key' AND conrelid = 'public.balance_confirmations'::regclass) THEN
    ALTER TABLE ONLY public.balance_confirmations ADD CONSTRAINT balance_confirmations_company_id_number_key UNIQUE (company_id, number);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'balance_confirmations_pkey' AND conrelid = 'public.balance_confirmations'::regclass) THEN
    ALTER TABLE ONLY public.balance_confirmations ADD CONSTRAINT balance_confirmations_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_connection_accounts_connection_id_eb_account_uid_key' AND conrelid = 'public.bank_connection_accounts'::regclass) THEN
    ALTER TABLE ONLY public.bank_connection_accounts ADD CONSTRAINT bank_connection_accounts_connection_id_eb_account_uid_key UNIQUE (connection_id, eb_account_uid);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_connection_accounts_pkey' AND conrelid = 'public.bank_connection_accounts'::regclass) THEN
    ALTER TABLE ONLY public.bank_connection_accounts ADD CONSTRAINT bank_connection_accounts_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_connection_events_pkey' AND conrelid = 'public.bank_connection_events'::regclass) THEN
    ALTER TABLE ONLY public.bank_connection_events ADD CONSTRAINT bank_connection_events_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_connections_pkey' AND conrelid = 'public.bank_connections'::regclass) THEN
    ALTER TABLE ONLY public.bank_connections ADD CONSTRAINT bank_connections_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_statement_files_pkey' AND conrelid = 'public.bank_statement_files'::regclass) THEN
    ALTER TABLE ONLY public.bank_statement_files ADD CONSTRAINT bank_statement_files_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_statement_reminders_pkey' AND conrelid = 'public.bank_statement_reminders'::regclass) THEN
    ALTER TABLE ONLY public.bank_statement_reminders ADD CONSTRAINT bank_statement_reminders_pkey PRIMARY KEY (bank_account_id, month, sent_on, source);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_transactions_removed_pkey' AND conrelid = 'public.bank_transactions_removed'::regclass) THEN
    ALTER TABLE ONLY public.bank_transactions_removed ADD CONSTRAINT bank_transactions_removed_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'client_owner_invites_pkey' AND conrelid = 'public.client_owner_invites'::regclass) THEN
    ALTER TABLE ONLY public.client_owner_invites ADD CONSTRAINT client_owner_invites_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'client_owner_invites_token_key' AND conrelid = 'public.client_owner_invites'::regclass) THEN
    ALTER TABLE ONLY public.client_owner_invites ADD CONSTRAINT client_owner_invites_token_key UNIQUE (token);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_doc_folders_pkey' AND conrelid = 'public.company_doc_folders'::regclass) THEN
    ALTER TABLE ONLY public.company_doc_folders ADD CONSTRAINT company_doc_folders_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_duty_items_pkey' AND conrelid = 'public.company_duty_items'::regclass) THEN
    ALTER TABLE ONLY public.company_duty_items ADD CONSTRAINT company_duty_items_pkey PRIMARY KEY (company_id, item_key);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_duty_profile_pkey' AND conrelid = 'public.company_duty_profile'::regclass) THEN
    ALTER TABLE ONLY public.company_duty_profile ADD CONSTRAINT company_duty_profile_pkey PRIMARY KEY (company_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_files_pkey' AND conrelid = 'public.company_files'::regclass) THEN
    ALTER TABLE ONLY public.company_files ADD CONSTRAINT company_files_pkey PRIMARY KEY (path);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_krs_watch_pkey' AND conrelid = 'public.company_krs_watch'::regclass) THEN
    ALTER TABLE ONLY public.company_krs_watch ADD CONSTRAINT company_krs_watch_pkey PRIMARY KEY (company_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_obligations_company_id_rule_code_period_key' AND conrelid = 'public.company_obligations'::regclass) THEN
    ALTER TABLE ONLY public.company_obligations ADD CONSTRAINT company_obligations_company_id_rule_code_period_key UNIQUE (company_id, rule_code, period);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_obligations_pkey' AND conrelid = 'public.company_obligations'::regclass) THEN
    ALTER TABLE ONLY public.company_obligations ADD CONSTRAINT company_obligations_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_registry_changes_pkey' AND conrelid = 'public.company_registry_changes'::regclass) THEN
    ALTER TABLE ONLY public.company_registry_changes ADD CONSTRAINT company_registry_changes_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_registry_state_pkey' AND conrelid = 'public.company_registry_state'::regclass) THEN
    ALTER TABLE ONLY public.company_registry_state ADD CONSTRAINT company_registry_state_pkey PRIMARY KEY (company_id, source);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_tax_form_years_pkey' AND conrelid = 'public.company_tax_form_years'::regclass) THEN
    ALTER TABLE ONLY public.company_tax_form_years ADD CONSTRAINT company_tax_form_years_pkey PRIMARY KEY (company_id, year);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'complaints_pkey' AND conrelid = 'public.complaints'::regclass) THEN
    ALTER TABLE ONLY public.complaints ADD CONSTRAINT complaints_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cron_heartbeats_pkey' AND conrelid = 'public.cron_heartbeats'::regclass) THEN
    ALTER TABLE ONLY public.cron_heartbeats ADD CONSTRAINT cron_heartbeats_pkey PRIMARY KEY (job);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'czuwanie_dismissed_pkey' AND conrelid = 'public.czuwanie_dismissed'::regclass) THEN
    ALTER TABLE ONLY public.czuwanie_dismissed ADD CONSTRAINT czuwanie_dismissed_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'czuwanie_dismissed_uq' AND conrelid = 'public.czuwanie_dismissed'::regclass) THEN
    ALTER TABLE ONLY public.czuwanie_dismissed ADD CONSTRAINT czuwanie_dismissed_uq UNIQUE (company_id, kind, counterparty_key, month);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dashboard_layouts_pkey' AND conrelid = 'public.dashboard_layouts'::regclass) THEN
    ALTER TABLE ONLY public.dashboard_layouts ADD CONSTRAINT dashboard_layouts_pkey PRIMARY KEY (user_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'data_migration_files_pkey' AND conrelid = 'public.data_migration_files'::regclass) THEN
    ALTER TABLE ONLY public.data_migration_files ADD CONSTRAINT data_migration_files_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'data_migration_items_pkey' AND conrelid = 'public.data_migration_items'::regclass) THEN
    ALTER TABLE ONLY public.data_migration_items ADD CONSTRAINT data_migration_items_pkey PRIMARY KEY (company_id, item_key);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'doc_reviews_pkey' AND conrelid = 'public.doc_reviews'::regclass) THEN
    ALTER TABLE ONLY public.doc_reviews ADD CONSTRAINT doc_reviews_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'domain_events_pkey' AND conrelid = 'public.domain_events'::regclass) THEN
    ALTER TABLE ONLY public.domain_events ADD CONSTRAINT domain_events_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'domain_events_type_key_unique' AND conrelid = 'public.domain_events'::regclass) THEN
    ALTER TABLE ONLY public.domain_events ADD CONSTRAINT domain_events_type_key_unique UNIQUE (type, key);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'email_inbound_events_pkey' AND conrelid = 'public.email_inbound_events'::regclass) THEN
    ALTER TABLE ONLY public.email_inbound_events ADD CONSTRAINT email_inbound_events_pkey PRIMARY KEY (email_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'email_inbound_global_block_pkey' AND conrelid = 'public.email_inbound_global_block'::regclass) THEN
    ALTER TABLE ONLY public.email_inbound_global_block ADD CONSTRAINT email_inbound_global_block_pkey PRIMARY KEY (sender);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'email_inbound_quarantine_email_company_key' AND conrelid = 'public.email_inbound_quarantine'::regclass) THEN
    ALTER TABLE ONLY public.email_inbound_quarantine ADD CONSTRAINT email_inbound_quarantine_email_company_key UNIQUE (email_id, company_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'email_inbound_quarantine_pkey' AND conrelid = 'public.email_inbound_quarantine'::regclass) THEN
    ALTER TABLE ONLY public.email_inbound_quarantine ADD CONSTRAINT email_inbound_quarantine_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'email_inbound_rejected_pkey' AND conrelid = 'public.email_inbound_rejected'::regclass) THEN
    ALTER TABLE ONLY public.email_inbound_rejected ADD CONSTRAINT email_inbound_rejected_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_sport_cards_pkey' AND conrelid = 'public.employee_sport_cards'::regclass) THEN
    ALTER TABLE ONLY public.employee_sport_cards ADD CONSTRAINT employee_sport_cards_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'equipment_rentals_pkey' AND conrelid = 'public.equipment_rentals'::regclass) THEN
    ALTER TABLE ONLY public.equipment_rentals ADD CONSTRAINT equipment_rentals_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fuel_card_transactions_pkey' AND conrelid = 'public.fuel_card_transactions'::regclass) THEN
    ALTER TABLE ONLY public.fuel_card_transactions ADD CONSTRAINT fuel_card_transactions_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fuel_cards_pkey' AND conrelid = 'public.fuel_cards'::regclass) THEN
    ALTER TABLE ONLY public.fuel_cards ADD CONSTRAINT fuel_cards_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gl_audit_log_pkey' AND conrelid = 'public.gl_audit_log'::regclass) THEN
    ALTER TABLE ONLY public.gl_audit_log ADD CONSTRAINT gl_audit_log_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gl_jpk_files_pkey' AND conrelid = 'public.gl_jpk_files'::regclass) THEN
    ALTER TABLE ONLY public.gl_jpk_files ADD CONSTRAINT gl_jpk_files_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gl_period_snapshots_pkey' AND conrelid = 'public.gl_period_snapshots'::regclass) THEN
    ALTER TABLE ONLY public.gl_period_snapshots ADD CONSTRAINT gl_period_snapshots_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gl_periods_pkey' AND conrelid = 'public.gl_periods'::regclass) THEN
    ALTER TABLE ONLY public.gl_periods ADD CONSTRAINT gl_periods_pkey PRIMARY KEY (company_id, period);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gl_posting_rules_pkey' AND conrelid = 'public.gl_posting_rules'::regclass) THEN
    ALTER TABLE ONLY public.gl_posting_rules ADD CONSTRAINT gl_posting_rules_pkey PRIMARY KEY (company_id, kind, match_key);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gl_prepayments_pkey' AND conrelid = 'public.gl_prepayments'::regclass) THEN
    ALTER TABLE ONLY public.gl_prepayments ADD CONSTRAINT gl_prepayments_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gl_statement_data_pkey' AND conrelid = 'public.gl_statement_data'::regclass) THEN
    ALTER TABLE ONLY public.gl_statement_data ADD CONSTRAINT gl_statement_data_pkey PRIMARY KEY (company_id, year);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'infra_costs_daily_pkey' AND conrelid = 'public.infra_costs_daily'::regclass) THEN
    ALTER TABLE ONLY public.infra_costs_daily ADD CONSTRAINT infra_costs_daily_pkey PRIMARY KEY (day, provider, service);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'job_time_entries_pkey' AND conrelid = 'public.job_time_entries'::regclass) THEN
    ALTER TABLE ONLY public.job_time_entries ADD CONSTRAINT job_time_entries_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ksef_office_user_prefs_pkey' AND conrelid = 'public.ksef_office_user_prefs'::regclass) THEN
    ALTER TABLE ONLY public.ksef_office_user_prefs ADD CONSTRAINT ksef_office_user_prefs_pkey PRIMARY KEY (user_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ksef_permission_snapshots_pkey' AND conrelid = 'public.ksef_permission_snapshots'::regclass) THEN
    ALTER TABLE ONLY public.ksef_permission_snapshots ADD CONSTRAINT ksef_permission_snapshots_pkey PRIMARY KEY (company_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mail_account_companies_pkey' AND conrelid = 'public.mail_account_companies'::regclass) THEN
    ALTER TABLE ONLY public.mail_account_companies ADD CONSTRAINT mail_account_companies_pkey PRIMARY KEY (account_id, company_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mail_contacts_pkey' AND conrelid = 'public.mail_contacts'::regclass) THEN
    ALTER TABLE ONLY public.mail_contacts ADD CONSTRAINT mail_contacts_pkey PRIMARY KEY (user_id, email);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mail_invitation_accounts_pkey' AND conrelid = 'public.mail_invitation_accounts'::regclass) THEN
    ALTER TABLE ONLY public.mail_invitation_accounts ADD CONSTRAINT mail_invitation_accounts_pkey PRIMARY KEY (invitation_id, account_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mail_templates_pkey' AND conrelid = 'public.mail_templates'::regclass) THEN
    ALTER TABLE ONLY public.mail_templates ADD CONSTRAINT mail_templates_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mailing_contacts_company_id_email_key' AND conrelid = 'public.mailing_contacts'::regclass) THEN
    ALTER TABLE ONLY public.mailing_contacts ADD CONSTRAINT mailing_contacts_company_id_email_key UNIQUE (company_id, email);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mailing_contacts_pkey' AND conrelid = 'public.mailing_contacts'::regclass) THEN
    ALTER TABLE ONLY public.mailing_contacts ADD CONSTRAINT mailing_contacts_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mailing_messages_pkey' AND conrelid = 'public.mailing_messages'::regclass) THEN
    ALTER TABLE ONLY public.mailing_messages ADD CONSTRAINT mailing_messages_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mailing_settings_pkey' AND conrelid = 'public.mailing_settings'::regclass) THEN
    ALTER TABLE ONLY public.mailing_settings ADD CONSTRAINT mailing_settings_pkey PRIMARY KEY (company_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mailing_templates_pkey' AND conrelid = 'public.mailing_templates'::regclass) THEN
    ALTER TABLE ONLY public.mailing_templates ADD CONSTRAINT mailing_templates_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_backup_runs_pkey' AND conrelid = 'public.misk_backup_runs'::regclass) THEN
    ALTER TABLE ONLY public.misk_backup_runs ADD CONSTRAINT misk_backup_runs_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_company_addons_pkey' AND conrelid = 'public.misk_company_addons'::regclass) THEN
    ALTER TABLE ONLY public.misk_company_addons ADD CONSTRAINT misk_company_addons_pkey PRIMARY KEY (company_id, module_key);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_company_package_history_pkey' AND conrelid = 'public.misk_company_package_history'::regclass) THEN
    ALTER TABLE ONLY public.misk_company_package_history ADD CONSTRAINT misk_company_package_history_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_company_packages_pkey' AND conrelid = 'public.misk_company_packages'::regclass) THEN
    ALTER TABLE ONLY public.misk_company_packages ADD CONSTRAINT misk_company_packages_pkey PRIMARY KEY (company_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_company_promotions_pkey' AND conrelid = 'public.misk_company_promotions'::regclass) THEN
    ALTER TABLE ONLY public.misk_company_promotions ADD CONSTRAINT misk_company_promotions_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_company_promotions_uq' AND conrelid = 'public.misk_company_promotions'::regclass) THEN
    ALTER TABLE ONLY public.misk_company_promotions ADD CONSTRAINT misk_company_promotions_uq UNIQUE (company_id, code);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_infra_samples_pkey' AND conrelid = 'public.misk_infra_samples'::regclass) THEN
    ALTER TABLE ONLY public.misk_infra_samples ADD CONSTRAINT misk_infra_samples_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_jobs_pkey' AND conrelid = 'public.misk_jobs'::regclass) THEN
    ALTER TABLE ONLY public.misk_jobs ADD CONSTRAINT misk_jobs_pkey PRIMARY KEY (kind, key);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_office_promotions_company_uq' AND conrelid = 'public.misk_office_promotions'::regclass) THEN
    ALTER TABLE ONLY public.misk_office_promotions ADD CONSTRAINT misk_office_promotions_company_uq UNIQUE (company_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_office_promotions_pkey' AND conrelid = 'public.misk_office_promotions'::regclass) THEN
    ALTER TABLE ONLY public.misk_office_promotions ADD CONSTRAINT misk_office_promotions_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_outside_accounting_invoices_pkey' AND conrelid = 'public.misk_outside_accounting_invoices'::regclass) THEN
    ALTER TABLE ONLY public.misk_outside_accounting_invoices ADD CONSTRAINT misk_outside_accounting_invoices_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_outside_accounting_purchase_uq' AND conrelid = 'public.misk_outside_accounting_invoices'::regclass) THEN
    ALTER TABLE ONLY public.misk_outside_accounting_invoices ADD CONSTRAINT misk_outside_accounting_purchase_uq UNIQUE (purchase_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_package_invoices_pkey' AND conrelid = 'public.misk_package_invoices'::regclass) THEN
    ALTER TABLE ONLY public.misk_package_invoices ADD CONSTRAINT misk_package_invoices_pkey PRIMARY KEY (company_id, month);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_package_prices_pkey' AND conrelid = 'public.misk_package_prices'::regclass) THEN
    ALTER TABLE ONLY public.misk_package_prices ADD CONSTRAINT misk_package_prices_pkey PRIMARY KEY (package_code, valid_from);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_packages_pkey' AND conrelid = 'public.misk_packages'::regclass) THEN
    ALTER TABLE ONLY public.misk_packages ADD CONSTRAINT misk_packages_pkey PRIMARY KEY (code);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_sent_mail_pkey' AND conrelid = 'public.misk_sent_mail'::regclass) THEN
    ALTER TABLE ONLY public.misk_sent_mail ADD CONSTRAINT misk_sent_mail_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_service_operators_pkey' AND conrelid = 'public.misk_service_operators'::regclass) THEN
    ALTER TABLE ONLY public.misk_service_operators ADD CONSTRAINT misk_service_operators_pkey PRIMARY KEY (user_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_speed_samples_pkey' AND conrelid = 'public.misk_speed_samples'::regclass) THEN
    ALTER TABLE ONLY public.misk_speed_samples ADD CONSTRAINT misk_speed_samples_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'miska_pending_writes_pkey' AND conrelid = 'public.miska_pending_writes'::regclass) THEN
    ALTER TABLE ONLY public.miska_pending_writes ADD CONSTRAINT miska_pending_writes_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'missing_requests_pkey' AND conrelid = 'public.missing_requests'::regclass) THEN
    ALTER TABLE ONLY public.missing_requests ADD CONSTRAINT missing_requests_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'module_requests_pkey' AND conrelid = 'public.module_requests'::regclass) THEN
    ALTER TABLE ONLY public.module_requests ADD CONSTRAINT module_requests_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'nonconformities_company_id_number_year_number_seq_key' AND conrelid = 'public.nonconformities'::regclass) THEN
    ALTER TABLE ONLY public.nonconformities ADD CONSTRAINT nonconformities_company_id_number_year_number_seq_key UNIQUE (company_id, number_year, number_seq);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'nonconformities_pkey' AND conrelid = 'public.nonconformities'::regclass) THEN
    ALTER TABLE ONLY public.nonconformities ADD CONSTRAINT nonconformities_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'obligation_alerts_obligation_id_step_key' AND conrelid = 'public.obligation_alerts'::regclass) THEN
    ALTER TABLE ONLY public.obligation_alerts ADD CONSTRAINT obligation_alerts_obligation_id_step_key UNIQUE (obligation_id, step);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'obligation_alerts_pkey' AND conrelid = 'public.obligation_alerts'::regclass) THEN
    ALTER TABLE ONLY public.obligation_alerts ADD CONSTRAINT obligation_alerts_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_broadcast_targets_pkey' AND conrelid = 'public.office_broadcast_targets'::regclass) THEN
    ALTER TABLE ONLY public.office_broadcast_targets ADD CONSTRAINT office_broadcast_targets_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_broadcast_templates_pkey' AND conrelid = 'public.office_broadcast_templates'::regclass) THEN
    ALTER TABLE ONLY public.office_broadcast_templates ADD CONSTRAINT office_broadcast_templates_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_broadcasts_pkey' AND conrelid = 'public.office_broadcasts'::regclass) THEN
    ALTER TABLE ONLY public.office_broadcasts ADD CONSTRAINT office_broadcasts_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_invoice_specs_pkey' AND conrelid = 'public.office_invoice_specs'::regclass) THEN
    ALTER TABLE ONLY public.office_invoice_specs ADD CONSTRAINT office_invoice_specs_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_price_versions_pkey' AND conrelid = 'public.office_price_versions'::regclass) THEN
    ALTER TABLE ONLY public.office_price_versions ADD CONSTRAINT office_price_versions_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_substitutions_pkey' AND conrelid = 'public.office_substitutions'::regclass) THEN
    ALTER TABLE ONLY public.office_substitutions ADD CONSTRAINT office_substitutions_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_tasks_pkey' AND conrelid = 'public.office_tasks'::regclass) THEN
    ALTER TABLE ONLY public.office_tasks ADD CONSTRAINT office_tasks_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_time_approvals_pkey' AND conrelid = 'public.office_time_approvals'::regclass) THEN
    ALTER TABLE ONLY public.office_time_approvals ADD CONSTRAINT office_time_approvals_pkey PRIMARY KEY (office_id, company_id, month);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_time_segments_pkey' AND conrelid = 'public.office_time_segments'::regclass) THEN
    ALTER TABLE ONLY public.office_time_segments ADD CONSTRAINT office_time_segments_pkey PRIMARY KEY (user_id, id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payu_reports_pkey' AND conrelid = 'public.payu_reports'::regclass) THEN
    ALTER TABLE ONLY public.payu_reports ADD CONSTRAINT payu_reports_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payu_settings_notify_token_key' AND conrelid = 'public.payu_settings'::regclass) THEN
    ALTER TABLE ONLY public.payu_settings ADD CONSTRAINT payu_settings_notify_token_key UNIQUE (notify_token);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payu_settings_pkey' AND conrelid = 'public.payu_settings'::regclass) THEN
    ALTER TABLE ONLY public.payu_settings ADD CONSTRAINT payu_settings_pkey PRIMARY KEY (company_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payu_transactions_pkey' AND conrelid = 'public.payu_transactions'::regclass) THEN
    ALTER TABLE ONLY public.payu_transactions ADD CONSTRAINT payu_transactions_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'policy_reminder_outbox_pkey' AND conrelid = 'public.policy_reminder_outbox'::regclass) THEN
    ALTER TABLE ONLY public.policy_reminder_outbox ADD CONSTRAINT policy_reminder_outbox_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'policy_reminder_outbox_policy_id_kind_period_key' AND conrelid = 'public.policy_reminder_outbox'::regclass) THEN
    ALTER TABLE ONLY public.policy_reminder_outbox ADD CONSTRAINT policy_reminder_outbox_policy_id_kind_period_key UNIQUE (policy_id, kind, period);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_faq_base_id_key' AND conrelid = 'public.product_faq'::regclass) THEN
    ALTER TABLE ONLY public.product_faq ADD CONSTRAINT product_faq_base_id_key UNIQUE (base_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_faq_pkey' AND conrelid = 'public.product_faq'::regclass) THEN
    ALTER TABLE ONLY public.product_faq ADD CONSTRAINT product_faq_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_unit_materials_pkey' AND conrelid = 'public.product_unit_materials'::regclass) THEN
    ALTER TABLE ONLY public.product_unit_materials ADD CONSTRAINT product_unit_materials_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_unit_steps_pkey' AND conrelid = 'public.product_unit_steps'::regclass) THEN
    ALTER TABLE ONLY public.product_unit_steps ADD CONSTRAINT product_unit_steps_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_units_pkey' AND conrelid = 'public.product_units'::regclass) THEN
    ALTER TABLE ONLY public.product_units ADD CONSTRAINT product_units_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_service_costs_pkey' AND conrelid = 'public.project_service_costs'::regclass) THEN
    ALTER TABLE ONLY public.project_service_costs ADD CONSTRAINT project_service_costs_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_service_invoices_pkey' AND conrelid = 'public.project_service_invoices'::regclass) THEN
    ALTER TABLE ONLY public.project_service_invoices ADD CONSTRAINT project_service_invoices_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_service_secrets_pkey' AND conrelid = 'public.project_service_secrets'::regclass) THEN
    ALTER TABLE ONLY public.project_service_secrets ADD CONSTRAINT project_service_secrets_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_services_pkey' AND conrelid = 'public.project_services'::regclass) THEN
    ALTER TABLE ONLY public.project_services ADD CONSTRAINT project_services_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_order_settings_pkey' AND conrelid = 'public.purchase_order_settings'::regclass) THEN
    ALTER TABLE ONLY public.purchase_order_settings ADD CONSTRAINT purchase_order_settings_pkey PRIMARY KEY (company_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_orders_company_id_number_year_number_seq_key' AND conrelid = 'public.purchase_orders'::regclass) THEN
    ALTER TABLE ONLY public.purchase_orders ADD CONSTRAINT purchase_orders_company_id_number_year_number_seq_key UNIQUE (company_id, number_year, number_seq);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_orders_pkey' AND conrelid = 'public.purchase_orders'::regclass) THEN
    ALTER TABLE ONLY public.purchase_orders ADD CONSTRAINT purchase_orders_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recipe_sales_pkey' AND conrelid = 'public.recipe_sales'::regclass) THEN
    ALTER TABLE ONLY public.recipe_sales ADD CONSTRAINT recipe_sales_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recipes_pkey' AND conrelid = 'public.recipes'::regclass) THEN
    ALTER TABLE ONLY public.recipes ADD CONSTRAINT recipes_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recurring_invoice_periods_pkey' AND conrelid = 'public.recurring_invoice_periods'::regclass) THEN
    ALTER TABLE ONLY public.recurring_invoice_periods ADD CONSTRAINT recurring_invoice_periods_pkey PRIMARY KEY (recurring_id, run_date);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'related_party_alerts_company_id_key_key' AND conrelid = 'public.related_party_alerts'::regclass) THEN
    ALTER TABLE ONLY public.related_party_alerts ADD CONSTRAINT related_party_alerts_company_id_key_key UNIQUE (company_id, key);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'related_party_alerts_pkey' AND conrelid = 'public.related_party_alerts'::regclass) THEN
    ALTER TABLE ONLY public.related_party_alerts ADD CONSTRAINT related_party_alerts_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'related_party_checks_company_id_nip_key' AND conrelid = 'public.related_party_checks'::regclass) THEN
    ALTER TABLE ONLY public.related_party_checks ADD CONSTRAINT related_party_checks_company_id_nip_key UNIQUE (company_id, nip);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'related_party_checks_pkey' AND conrelid = 'public.related_party_checks'::regclass) THEN
    ALTER TABLE ONLY public.related_party_checks ADD CONSTRAINT related_party_checks_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'related_party_state_pkey' AND conrelid = 'public.related_party_state'::regclass) THEN
    ALTER TABLE ONLY public.related_party_state ADD CONSTRAINT related_party_state_pkey PRIMARY KEY (company_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rental_equipment_pkey' AND conrelid = 'public.rental_equipment'::regclass) THEN
    ALTER TABLE ONLY public.rental_equipment ADD CONSTRAINT rental_equipment_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rental_months_pkey' AND conrelid = 'public.rental_months'::regclass) THEN
    ALTER TABLE ONLY public.rental_months ADD CONSTRAINT rental_months_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rental_premises_pkey' AND conrelid = 'public.rental_premises'::regclass) THEN
    ALTER TABLE ONLY public.rental_premises ADD CONSTRAINT rental_premises_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rental_tenancies_pkey' AND conrelid = 'public.rental_tenancies'::regclass) THEN
    ALTER TABLE ONLY public.rental_tenancies ADD CONSTRAINT rental_tenancies_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ryczalt_related_parties_pkey' AND conrelid = 'public.ryczalt_related_parties'::regclass) THEN
    ALTER TABLE ONLY public.ryczalt_related_parties ADD CONSTRAINT ryczalt_related_parties_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ryczalt_related_party_history_pkey' AND conrelid = 'public.ryczalt_related_party_history'::regclass) THEN
    ALTER TABLE ONLY public.ryczalt_related_party_history ADD CONSTRAINT ryczalt_related_party_history_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_order_lines_pkey' AND conrelid = 'public.service_order_lines'::regclass) THEN
    ALTER TABLE ONLY public.service_order_lines ADD CONSTRAINT service_order_lines_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_orders_pkey' AND conrelid = 'public.service_orders'::regclass) THEN
    ALTER TABLE ONLY public.service_orders ADD CONSTRAINT service_orders_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_pass_types_pkey' AND conrelid = 'public.service_pass_types'::regclass) THEN
    ALTER TABLE ONLY public.service_pass_types ADD CONSTRAINT service_pass_types_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_passes_company_id_year_seq_key' AND conrelid = 'public.service_passes'::regclass) THEN
    ALTER TABLE ONLY public.service_passes ADD CONSTRAINT service_passes_company_id_year_seq_key UNIQUE (company_id, year, seq);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_passes_pkey' AND conrelid = 'public.service_passes'::regclass) THEN
    ALTER TABLE ONLY public.service_passes ADD CONSTRAINT service_passes_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'signup_sources_pkey' AND conrelid = 'public.signup_sources'::regclass) THEN
    ALTER TABLE ONLY public.signup_sources ADD CONSTRAINT signup_sources_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'site_traffic_events_pkey' AND conrelid = 'public.site_traffic_events'::regclass) THEN
    ALTER TABLE ONLY public.site_traffic_events ADD CONSTRAINT site_traffic_events_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'superadmin_action_log_pkey' AND conrelid = 'public.superadmin_action_log'::regclass) THEN
    ALTER TABLE ONLY public.superadmin_action_log ADD CONSTRAINT superadmin_action_log_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tax_form_reviews_pkey' AND conrelid = 'public.tax_form_reviews'::regclass) THEN
    ALTER TABLE ONLY public.tax_form_reviews ADD CONSTRAINT tax_form_reviews_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tutorial_voice_clips_pkey' AND conrelid = 'public.tutorial_voice_clips'::regclass) THEN
    ALTER TABLE ONLY public.tutorial_voice_clips ADD CONSTRAINT tutorial_voice_clips_pkey PRIMARY KEY (clip_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tutorial_voice_spend_pkey' AND conrelid = 'public.tutorial_voice_spend'::regclass) THEN
    ALTER TABLE ONLY public.tutorial_voice_spend ADD CONSTRAINT tutorial_voice_spend_pkey PRIMARY KEY (day);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_feature_prefs_pkey' AND conrelid = 'public.user_feature_prefs'::regclass) THEN
    ALTER TABLE ONLY public.user_feature_prefs ADD CONSTRAINT user_feature_prefs_pkey PRIMARY KEY (user_id, flag);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_nav_daily_pkey' AND conrelid = 'public.user_nav_daily'::regclass) THEN
    ALTER TABLE ONLY public.user_nav_daily ADD CONSTRAINT user_nav_daily_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_passkeys_pkey' AND conrelid = 'public.user_passkeys'::regclass) THEN
    ALTER TABLE ONLY public.user_passkeys ADD CONSTRAINT user_passkeys_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vat_bad_debts_pkey' AND conrelid = 'public.vat_bad_debts'::regclass) THEN
    ALTER TABLE ONLY public.vat_bad_debts ADD CONSTRAINT vat_bad_debts_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vehicle_history_entries_pkey' AND conrelid = 'public.vehicle_history_entries'::regclass) THEN
    ALTER TABLE ONLY public.vehicle_history_entries ADD CONSTRAINT vehicle_history_entries_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vehicle_history_photos_pkey' AND conrelid = 'public.vehicle_history_photos'::regclass) THEN
    ALTER TABLE ONLY public.vehicle_history_photos ADD CONSTRAINT vehicle_history_photos_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vehicle_history_vehicles_pkey' AND conrelid = 'public.vehicle_history_vehicles'::regclass) THEN
    ALTER TABLE ONLY public.vehicle_history_vehicles ADD CONSTRAINT vehicle_history_vehicles_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vehicle_history_workers_pkey' AND conrelid = 'public.vehicle_history_workers'::regclass) THEN
    ALTER TABLE ONLY public.vehicle_history_workers ADD CONSTRAINT vehicle_history_workers_pkey PRIMARY KEY (id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'whatsapp_webhook_claims_pkey' AND conrelid = 'public.whatsapp_webhook_claims'::regclass) THEN
    ALTER TABLE ONLY public.whatsapp_webhook_claims ADD CONSTRAINT whatsapp_webhook_claims_pkey PRIMARY KEY (message_id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'documents_bundle_status_check' AND conrelid = 'public.documents'::regclass) THEN
    ALTER TABLE public.documents ADD CONSTRAINT documents_bundle_status_check CHECK ((bundle_status = ANY (ARRAY['parent'::text, 'pending'::text, 'done'::text, 'error'::text])));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employees_tax_office_code_chk' AND conrelid = 'public.employees'::regclass) THEN
    ALTER TABLE public.employees ADD CONSTRAINT employees_tax_office_code_chk CHECK (((tax_office_code IS NULL) OR (tax_office_code ~ '^\d{4}$'::text)));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employment_contracts_employment_kind_check' AND conrelid = 'public.employment_contracts'::regclass) THEN
    ALTER TABLE public.employment_contracts ADD CONSTRAINT employment_contracts_employment_kind_check CHECK (((employment_kind IS NULL) OR (employment_kind = ANY (ARRAY['trial'::text, 'fixed'::text, 'indefinite'::text]))));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employment_contracts_payment_method_check' AND conrelid = 'public.employment_contracts'::regclass) THEN
    ALTER TABLE public.employment_contracts ADD CONSTRAINT employment_contracts_payment_method_check CHECK ((payment_method = ANY (ARRAY['cash'::text, 'transfer'::text])));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fixed_assets_acquisition_type_check' AND conrelid = 'public.fixed_assets'::regclass) THEN
    ALTER TABLE public.fixed_assets ADD CONSTRAINT fixed_assets_acquisition_type_check CHECK (((acquisition_type IS NULL) OR (acquisition_type = ANY (ARRAY['S'::text, 'D'::text, 'N'::text, 'W'::text, 'F'::text, 'I'::text]))));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fixed_assets_book_method_check' AND conrelid = 'public.fixed_assets'::regclass) THEN
    ALTER TABLE public.fixed_assets ADD CONSTRAINT fixed_assets_book_method_check CHECK (((book_method IS NULL) OR (book_method = ANY (ARRAY['linear'::text, 'degressive'::text, 'one_time'::text, 'none'::text]))));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fixed_assets_book_rate_check' AND conrelid = 'public.fixed_assets'::regclass) THEN
    ALTER TABLE public.fixed_assets ADD CONSTRAINT fixed_assets_book_rate_check CHECK (((book_rate IS NULL) OR ((book_rate >= (0)::numeric) AND (book_rate <= (100)::numeric))));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fixed_assets_disposal_type_check' AND conrelid = 'public.fixed_assets'::regclass) THEN
    ALTER TABLE public.fixed_assets ADD CONSTRAINT fixed_assets_disposal_type_check CHECK (((disposal_type IS NULL) OR (disposal_type = ANY (ARRAY['A'::text, 'S'::text, 'X'::text, 'K'::text, 'D'::text, 'N'::text, 'I'::text]))));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gl_entries_ai_confidence_check' AND conrelid = 'public.gl_entries'::regclass) THEN
    ALTER TABLE public.gl_entries ADD CONSTRAINT gl_entries_ai_confidence_check CHECK (((ai_confidence IS NULL) OR ((ai_confidence >= 0) AND (ai_confidence <= 100))));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kpir_overrides_ryczalt_kind_check' AND conrelid = 'public.kpir_overrides'::regclass) THEN
    ALTER TABLE public.kpir_overrides ADD CONSTRAINT kpir_overrides_ryczalt_kind_check CHECK (((ryczalt_kind IS NULL) OR (ryczalt_kind = ANY (ARRAY['pkt4'::text, 'ip_lease'::text, 'ip_copyright'::text, 'other'::text]))));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kpir_overrides_ryczalt_subject_check' AND conrelid = 'public.kpir_overrides'::regclass) THEN
    ALTER TABLE public.kpir_overrides ADD CONSTRAINT kpir_overrides_ryczalt_subject_check CHECK (((ryczalt_subject IS NULL) OR (ryczalt_subject = ANY (ARRAY['REAL_ESTATE'::text, 'MOVABLE_PROPERTY'::text, 'TRADEMARK'::text, 'PATENT'::text, 'INDUSTRIAL_PROPERTY'::text, 'COPYRIGHT'::text, 'SOFTWARE_COPYRIGHT'::text, 'KNOW_HOW'::text, 'SAAS_SERVICE'::text, 'MIXED_IP'::text, 'OTHER_IP'::text, 'REQUIRES_REVIEW'::text]))));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ksef_imported_invoices_car_split_check' AND conrelid = 'public.ksef_imported_invoices'::regclass) THEN
    ALTER TABLE public.ksef_imported_invoices ADD CONSTRAINT ksef_imported_invoices_car_split_check CHECK (((car_split IS NULL) OR
CASE
    WHEN (jsonb_typeof(car_split) = 'array'::text) THEN ((jsonb_array_length(car_split) >= 1) AND (jsonb_array_length(car_split) <= 100))
    ELSE false
END));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ksef_imported_invoices_not_mine_reason_check' AND conrelid = 'public.ksef_imported_invoices'::regclass) THEN
    ALTER TABLE public.ksef_imported_invoices ADD CONSTRAINT ksef_imported_invoices_not_mine_reason_check CHECK (((not_mine_reason IS NULL) OR (not_mine_reason = ANY (ARRAY['seller_mistake'::text, 'private'::text, 'unknown'::text, 'fraud'::text]))));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ksef_imported_invoices_own_check_check' AND conrelid = 'public.ksef_imported_invoices'::regclass) THEN
    ALTER TABLE public.ksef_imported_invoices ADD CONSTRAINT ksef_imported_invoices_own_check_check CHECK (((own_check IS NULL) OR (own_check = ANY (ARRAY['ask'::text, 'ours'::text]))));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ksef_imported_invoices_wz_status_check' AND conrelid = 'public.ksef_imported_invoices'::regclass) THEN
    ALTER TABLE public.ksef_imported_invoices ADD CONSTRAINT ksef_imported_invoices_wz_status_check CHECK (((wz_status IS NULL) OR (wz_status = ANY (ARRAY['proposed'::text, 'approved'::text]))));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mf_submissions_owner_chk' AND conrelid = 'public.mf_submissions'::regclass) THEN
    ALTER TABLE public.mf_submissions ADD CONSTRAINT mf_submissions_owner_chk CHECK (((company_id IS NOT NULL) OR (user_id IS NOT NULL)));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'miska_knowledge_source_chk' AND conrelid = 'public.miska_knowledge'::regclass) THEN
    ALTER TABLE public.miska_knowledge ADD CONSTRAINT miska_knowledge_source_chk CHECK (((source IS NULL) OR (char_length(source) <= 500)));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'miska_knowledge_validity_chk' AND conrelid = 'public.miska_knowledge'::regclass) THEN
    ALTER TABLE public.miska_knowledge ADD CONSTRAINT miska_knowledge_validity_chk CHECK (((valid_to IS NULL) OR (valid_from IS NULL) OR (valid_to >= valid_from)));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_commission_offices_status_check' AND conrelid = 'public.office_commission_offices'::regclass) THEN
    ALTER TABLE public.office_commission_offices ADD CONSTRAINT office_commission_offices_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'verified'::text, 'own_accountant'::text, 'rejected'::text])));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pit_settings_ryczalt_default_kind_check' AND conrelid = 'public.pit_settings'::regclass) THEN
    ALTER TABLE public.pit_settings ADD CONSTRAINT pit_settings_ryczalt_default_kind_check CHECK (((ryczalt_default_kind IS NULL) OR (ryczalt_default_kind = ANY (ARRAY['pkt4'::text, 'ip_lease'::text, 'ip_copyright'::text, 'other'::text]))));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pit_settings_ryczalt_default_subject_check' AND conrelid = 'public.pit_settings'::regclass) THEN
    ALTER TABLE public.pit_settings ADD CONSTRAINT pit_settings_ryczalt_default_subject_check CHECK (((ryczalt_default_subject IS NULL) OR (ryczalt_default_subject = ANY (ARRAY['REAL_ESTATE'::text, 'MOVABLE_PROPERTY'::text, 'TRADEMARK'::text, 'PATENT'::text, 'INDUSTRIAL_PROPERTY'::text, 'COPYRIGHT'::text, 'SOFTWARE_COPYRIGHT'::text, 'KNOW_HOW'::text, 'SAAS_SERVICE'::text, 'MIXED_IP'::text, 'OTHER_IP'::text, 'REQUIRES_REVIEW'::text]))));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'projects_country_check' AND conrelid = 'public.projects'::regclass) THEN
    ALTER TABLE public.projects ADD CONSTRAINT projects_country_check CHECK (((country IS NULL) OR (country ~ '^[A-Z]{2}$'::text)));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'projects_kind_check' AND conrelid = 'public.projects'::regclass) THEN
    ALTER TABLE public.projects ADD CONSTRAINT projects_kind_check CHECK ((kind = ANY (ARRAY['project'::text, 'site'::text, 'order'::text, 'cost_center'::text, 'it'::text, 'workplace'::text, 'lodging'::text])));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recurring_invoices_service_price_mode_check' AND conrelid = 'public.recurring_invoices'::regclass) THEN
    ALTER TABLE public.recurring_invoices ADD CONSTRAINT recurring_invoices_service_price_mode_check CHECK ((service_price_mode = ANY (ARRAY['net'::text, 'gross'::text])));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'site_worker_assignments_role_name_check' AND conrelid = 'public.site_worker_assignments'::regclass) THEN
    ALTER TABLE public.site_worker_assignments ADD CONSTRAINT site_worker_assignments_role_name_check CHECK (((role_name IS NULL) OR ((char_length(btrim(role_name)) >= 1) AND (char_length(btrim(role_name)) <= 60))));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'zus_client_settings_mzp_months_used_check' AND conrelid = 'public.zus_client_settings'::regclass) THEN
    ALTER TABLE public.zus_client_settings ADD CONSTRAINT zus_client_settings_mzp_months_used_check CHECK (((mzp_months_used IS NULL) OR ((mzp_months_used >= 0) AND (mzp_months_used <= 60))));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'zus_client_settings_mzp_used_until_check' AND conrelid = 'public.zus_client_settings'::regclass) THEN
    ALTER TABLE public.zus_client_settings ADD CONSTRAINT zus_client_settings_mzp_used_until_check CHECK (((mzp_used_until IS NULL) OR (mzp_used_until ~ '^\d{4}-(0[1-9]|1[0-2])$'::text)));
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'zus_months_title_code_check' AND conrelid = 'public.zus_months'::regclass) THEN
    ALTER TABLE public.zus_months ADD CONSTRAINT zus_months_title_code_check CHECK (((title_code IS NULL) OR (title_code = ANY (ARRAY['0510'::text, '0570'::text, '0590'::text, '0540'::text]))));
  END IF;
END $c$;
ALTER TABLE public.attendance_worker_documents DROP CONSTRAINT IF EXISTS attendance_worker_documents_kind_check;
ALTER TABLE public.attendance_worker_documents ADD CONSTRAINT attendance_worker_documents_kind_check CHECK ((kind = ANY (ARRAY['contract'::text, 'annex'::text, 'pit2'::text, 'statement'::text, 'id'::text, 'medical'::text, 'garnishment'::text, 'sick_leave'::text, 'termination'::text, 'work_certificate'::text, 'training'::text, 'leave_request'::text, 'other'::text, 'height_work'::text, 'psychotech'::text, 'sanitary'::text, 'license'::text, 'certificate'::text, 'diploma'::text, 'residence_card'::text, 'work_permit'::text, 'passport'::text, 'required_other'::text, 'driver_card'::text, 'driver_qualification'::text, 'driver_attestation'::text, 'udt_operator'::text, 'sep'::text, 'driving_license'::text, 'operator_authorization'::text])));
ALTER TABLE public.client_notifications DROP CONSTRAINT IF EXISTS client_notifications_type_check;
ALTER TABLE public.client_notifications ADD CONSTRAINT client_notifications_type_check CHECK ((type = ANY (ARRAY['missing_documents'::text, 'document_received'::text, 'reminder'::text, 'system'::text, 'retention_reminder'::text, 'bank_uncovered'::text, 'tax_due'::text, 'tax_missing_info'::text, 'policy_reminder'::text, 'payment_due'::text, 'contract_reminder'::text, 'medical_reminder'::text, 'site_protocol_submitted'::text, 'vehicle_reminder'::text, 'wz_without_invoice'::text, 'purchase_notice_missing'::text, 'invoice_classification'::text, 'shipment_delay'::text, 'shipment_unpicked'::text, 'tire_booking'::text, 'booking'::text, 'project_budget_alert'::text])));
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_accounting_records_check;
ALTER TABLE public.companies ADD CONSTRAINT companies_accounting_records_check CHECK (((accounting_records IS NULL) OR (accounting_records = ANY (ARRAY['kpir'::text, 'ewidencja_przychodow'::text, 'pelna_ksiegowosc'::text, 'brak'::text, 'uepik'::text]))));
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_status_check;
ALTER TABLE public.companies ADD CONSTRAINT companies_status_check CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text, 'suspended'::text, 'pending'::text, 'forming'::text])));
ALTER TABLE public.company_access_events DROP CONSTRAINT IF EXISTS company_access_events_action_check;
ALTER TABLE public.company_access_events ADD CONSTRAINT company_access_events_action_check CHECK ((action = ANY (ARRAY['invited'::text, 'invite_revoked'::text, 'granted'::text, 'changed'::text, 'removed'::text, 'share_confirmed'::text, 'exported'::text, 'support_viewed'::text])));
ALTER TABLE public.company_bank_accounts DROP CONSTRAINT IF EXISTS company_bank_accounts_source_chk;
ALTER TABLE public.company_bank_accounts ADD CONSTRAINT company_bank_accounts_source_chk CHECK ((source = ANY (ARRAY['manual'::text, 'statement'::text, 'detected'::text, 'open_banking'::text])));
ALTER TABLE public.mf_submissions DROP CONSTRAINT IF EXISTS mf_submissions_status_check;
ALTER TABLE public.mf_submissions ADD CONSTRAINT mf_submissions_status_check CHECK ((status = ANY (ARRAY['prepared'::text, 'sending'::text, 'unknown'::text, 'sent'::text, 'done'::text, 'rejected'::text, 'error'::text])));
ALTER TABLE public.tax_obligation_payments DROP CONSTRAINT IF EXISTS tax_obligation_payments_amount_check;
ALTER TABLE public.tax_obligation_payments ADD CONSTRAINT tax_obligation_payments_amount_check CHECK ((amount <> (0)::numeric));
ALTER TABLE public.zus_client_settings DROP CONSTRAINT IF EXISTS zus_client_settings_owner_pesel_check;
ALTER TABLE public.zus_client_settings ADD CONSTRAINT zus_client_settings_owner_pesel_check CHECK (((owner_pesel IS NULL) OR (owner_pesel ~ '^\d{11}$'::text) OR (owner_pesel ~~ 'pp1.%'::text)));

-- ===== Indeksy =====
DROP INDEX IF EXISTS public.ai_assistant_usage_company_created_idx;
DROP INDEX IF EXISTS public.documents_company_file_sha256_idx;
DROP INDEX IF EXISTS public.idx_accounting_profiles_company;
DROP INDEX IF EXISTS public.idx_bank_transactions_account;
DROP INDEX IF EXISTS public.idx_client_notifications_company;
DROP INDEX IF EXISTS public.idx_company_activity_actor;
DROP INDEX IF EXISTS public.idx_documents_company_created;
DROP INDEX IF EXISTS public.idx_faq_patterns_intent;
DROP INDEX IF EXISTS public.idx_ksef_auth_sessions_session_id;
DROP INDEX IF EXISTS public.idx_ksef_integrations_company_id;
DROP INDEX IF EXISTS public.idx_monthly_checklists_company_month;
DROP INDEX IF EXISTS public.idx_referral_codes_code;
DROP INDEX IF EXISTS public.idx_system_settings_key;
DROP INDEX IF EXISTS public.ksef_imported_invoices_rate_missing_idx;
DROP INDEX IF EXISTS public.mail_accounts_user_email_uidx;
CREATE INDEX IF NOT EXISTS accounting_ai_instruction_events_idx ON public.accounting_ai_instruction_events USING btree (instruction_id, created_at);
CREATE INDEX IF NOT EXISTS accounting_ai_instruction_events_run_idx ON public.accounting_ai_instruction_events USING btree (eval_run_id);
CREATE UNIQUE INDEX IF NOT EXISTS accounting_conflict_events_detected_uidx ON public.accounting_conflict_events USING btree (conflict_key) WHERE (action = 'wykryty'::text);
CREATE INDEX IF NOT EXISTS accounting_conflict_events_key_idx ON public.accounting_conflict_events USING btree (conflict_key, created_at);
CREATE INDEX IF NOT EXISTS accounting_decision_outcomes_company_idx ON public.accounting_decision_outcomes USING btree (company_id, recorded_at);
CREATE INDEX IF NOT EXISTS accounting_decision_outcomes_decision_idx ON public.accounting_decision_outcomes USING btree (decision_id, recorded_at);
CREATE INDEX IF NOT EXISTS accounting_decisions_case_idx ON public.accounting_decisions USING btree (company_id, case_id);
CREATE INDEX IF NOT EXISTS accounting_decisions_lookup_idx ON public.accounting_decisions USING btree (company_id, area, year, proposal_key, decided_at);
CREATE INDEX IF NOT EXISTS accounting_decisions_stats_idx ON public.accounting_decisions USING btree (area, decided_at);
CREATE UNIQUE INDEX IF NOT EXISTS accounting_decisions_supersedes_uidx ON public.accounting_decisions USING btree (supersedes_id) WHERE (supersedes_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS accounting_eval_runs_created_idx ON public.accounting_eval_runs USING btree (kind, created_at DESC);
CREATE INDEX IF NOT EXISTS accounting_intel_access_log_created_idx ON public.accounting_intel_access_log USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS accounting_knowledge_area_idx ON public.accounting_knowledge USING btree (area, level);
CREATE INDEX IF NOT EXISTS accounting_knowledge_company_idx ON public.accounting_knowledge USING btree (company_id) WHERE (company_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS accounting_knowledge_events_knowledge_idx ON public.accounting_knowledge_events USING btree (knowledge_id, created_at);
CREATE INDEX IF NOT EXISTS accounting_knowledge_law_links_act_idx ON public.accounting_knowledge_law_links USING btree (act_eli);
CREATE INDEX IF NOT EXISTS accounting_knowledge_law_links_case_idx ON public.accounting_knowledge_law_links USING btree (reference_case_id);
CREATE INDEX IF NOT EXISTS accounting_knowledge_law_links_knowledge_idx ON public.accounting_knowledge_law_links USING btree (knowledge_id);
CREATE UNIQUE INDEX IF NOT EXISTS accounting_knowledge_law_links_uq ON public.accounting_knowledge_law_links USING btree (COALESCE(knowledge_id, reference_case_id), act_eli, COALESCE(lower(unit), ''::text));
CREATE INDEX IF NOT EXISTS accounting_law_reviews_link_idx ON public.accounting_law_reviews USING btree (link_id);
CREATE INDEX IF NOT EXISTS accounting_law_reviews_open_idx ON public.accounting_law_reviews USING btree (created_at) WHERE (status = 'do_przegladu'::text);
CREATE INDEX IF NOT EXISTS accounting_reference_cases_area_idx ON public.accounting_reference_cases USING btree (area, rule_code);
CREATE INDEX IF NOT EXISTS accounting_reference_cases_knowledge_idx ON public.accounting_reference_cases USING btree (knowledge_id);
CREATE INDEX IF NOT EXISTS agencies_company_idx ON public.agencies USING btree (company_id, created_at);
CREATE INDEX IF NOT EXISTS agency_candidates_agency_idx ON public.agency_candidates USING btree (agency_id) WHERE (agency_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS agency_candidates_company_idx ON public.agency_candidates USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS agency_candidates_order_idx ON public.agency_candidates USING btree (order_id) WHERE (order_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS agency_candidates_worker_idx ON public.agency_candidates USING btree (worker_id) WHERE (worker_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS agency_jobs_agency_idx ON public.agency_jobs USING btree (agency_id) WHERE (agency_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS agency_jobs_company_idx ON public.agency_jobs USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS agency_jobs_order_idx ON public.agency_jobs USING btree (order_id) WHERE (order_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS agency_orders_agency_idx ON public.agency_orders USING btree (agency_id) WHERE (agency_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS agency_orders_company_idx ON public.agency_orders USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS agency_orders_project_idx ON public.agency_orders USING btree (project_id) WHERE (project_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS agency_placements_company_idx ON public.agency_placements USING btree (company_id, start_date DESC);
CREATE INDEX IF NOT EXISTS agency_placements_order_idx ON public.agency_placements USING btree (order_id);
CREATE INDEX IF NOT EXISTS agency_placements_worker_idx ON public.agency_placements USING btree (worker_id);
CREATE INDEX IF NOT EXISTS agency_project_terms_company_idx ON public.agency_project_terms USING btree (company_id);
CREATE INDEX IF NOT EXISTS agency_settings_project_idx ON public.agency_settings USING btree (project_id) WHERE (project_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS agency_sites_agency_idx ON public.agency_sites USING btree (agency_id) WHERE (agency_id IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS agency_sites_company_agency_key ON public.agency_sites USING btree (company_id, agency_id) NULLS NOT DISTINCT;
CREATE UNIQUE INDEX IF NOT EXISTS agency_sites_slug_key ON public.agency_sites USING btree (slug);
CREATE INDEX IF NOT EXISTS agency_timesheets_company_idx ON public.agency_timesheets USING btree (company_id, period);
CREATE INDEX IF NOT EXISTS agency_timesheets_invoice_idx ON public.agency_timesheets USING btree (invoice_id) WHERE (invoice_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS ai_token_usage_created_idx ON public.ai_token_usage USING btree (created_at);
CREATE INDEX IF NOT EXISTS ai_token_usage_user_private_idx ON public.ai_token_usage USING btree (user_id, created_at) WHERE (company_id IS NULL);
CREATE INDEX IF NOT EXISTS ai_user_reservations_user_idx ON public.ai_user_reservations USING btree (user_id, created_at);
CREATE INDEX IF NOT EXISTS aml_reports_company_id_fk_idx ON public.aml_reports USING btree (company_id);
CREATE UNIQUE INDEX IF NOT EXISTS aml_tx_reviews_company_item_office_key ON public.aml_tx_reviews USING btree (company_id, item_key, office_key);
CREATE INDEX IF NOT EXISTS authority_inspections_created_by_fk_idx ON public.authority_inspections USING btree (created_by);
CREATE INDEX IF NOT EXISTS authority_inspections_notice_document_id_fk_idx ON public.authority_inspections USING btree (notice_document_id);
CREATE UNIQUE INDEX IF NOT EXISTS balance_confirmations_out_uidx ON public.balance_confirmations USING btree (company_id, party_key, on_date) WHERE (direction = 'out'::text);
CREATE INDEX IF NOT EXISTS bank_imports_bank_account_id_fk_idx ON public.bank_imports USING btree (bank_account_id);
CREATE UNIQUE INDEX IF NOT EXISTS bank_statement_files_account_month_doc_uq ON public.bank_statement_files USING btree (bank_account_id, month, document_id);
CREATE INDEX IF NOT EXISTS bank_statement_files_company_month_idx ON public.bank_statement_files USING btree (company_id, month);
CREATE INDEX IF NOT EXISTS bank_statement_files_document_idx ON public.bank_statement_files USING btree (document_id);
CREATE INDEX IF NOT EXISTS bank_statement_reminders_company_month_idx ON public.bank_statement_reminders USING btree (company_id, month);
CREATE INDEX IF NOT EXISTS bank_transactions_account_sums_idx ON public.bank_transactions USING btree (company_id, bank_account_id, booking_date DESC) INCLUDE (amount);
CREATE INDEX IF NOT EXISTS bank_transactions_company_date_id_idx ON public.bank_transactions USING btree (company_id, booking_date DESC, id);
CREATE INDEX IF NOT EXISTS bank_transactions_counter_account_id_fk_idx ON public.bank_transactions USING btree (counter_account_id);
CREATE INDEX IF NOT EXISTS bank_transactions_new_by_date_idx ON public.bank_transactions USING btree (booking_date, company_id) WHERE (status = 'new'::text);
CREATE INDEX IF NOT EXISTS bank_transactions_new_company_id_idx ON public.bank_transactions USING btree (company_id, id) WHERE (status = 'new'::text);
CREATE INDEX IF NOT EXISTS bank_transactions_removed_company_idx ON public.bank_transactions_removed USING btree (company_id, removed_at DESC);
CREATE INDEX IF NOT EXISTS booking_appointments_resource_id_fk_idx ON public.booking_appointments USING btree (resource_id);
CREATE INDEX IF NOT EXISTS booking_appointments_service_id_fk_idx ON public.booking_appointments USING btree (service_id);
CREATE INDEX IF NOT EXISTS booking_messages_appointment_id_fk_idx ON public.booking_messages USING btree (appointment_id);
CREATE INDEX IF NOT EXISTS booking_messages_offer_id_fk_idx ON public.booking_messages USING btree (offer_id);
CREATE INDEX IF NOT EXISTS booking_offers_appointment_id_fk_idx ON public.booking_offers USING btree (appointment_id);
CREATE INDEX IF NOT EXISTS booking_offers_reschedule_of_fk_idx ON public.booking_offers USING btree (reschedule_of);
CREATE INDEX IF NOT EXISTS booking_offers_resource_id_fk_idx ON public.booking_offers USING btree (resource_id);
CREATE INDEX IF NOT EXISTS booking_offers_service_id_fk_idx ON public.booking_offers USING btree (service_id);
CREATE INDEX IF NOT EXISTS booking_waitlist_resource_id_fk_idx ON public.booking_waitlist USING btree (resource_id);
CREATE INDEX IF NOT EXISTS booking_waitlist_service_id_fk_idx ON public.booking_waitlist USING btree (service_id);
CREATE INDEX IF NOT EXISTS business_trips_employee_id_fk_idx ON public.business_trips USING btree (employee_id);
CREATE INDEX IF NOT EXISTS business_trips_worker_id_fk_idx ON public.business_trips USING btree (worker_id);
CREATE INDEX IF NOT EXISTS client_notifications_company_created_idx ON public.client_notifications USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS client_notifications_notification_history_id_fk_idx ON public.client_notifications USING btree (notification_history_id);
CREATE INDEX IF NOT EXISTS comm_company_packages_package_id_fk_idx ON public.comm_company_packages USING btree (package_id);
CREATE INDEX IF NOT EXISTS comm_topup_requests_package_id_fk_idx ON public.comm_topup_requests USING btree (package_id);
CREATE INDEX IF NOT EXISTS company_activity_log_company_actor_idx ON public.company_activity_log USING btree (company_id, actor, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS company_cash_entries_request_key ON public.company_cash_entries USING btree (company_id, request_key);
CREATE INDEX IF NOT EXISTS company_duty_items_valid_idx ON public.company_duty_items USING btree (valid_until) WHERE (valid_until IS NOT NULL);
CREATE INDEX IF NOT EXISTS company_files_company_created_idx ON public.company_files USING btree (company_id, created_at);
CREATE INDEX IF NOT EXISTS company_financing_files_company_id_fk_idx ON public.company_financing_files USING btree (company_id);
CREATE INDEX IF NOT EXISTS company_grants_project_id_fk_idx ON public.company_grants USING btree (project_id);
CREATE INDEX IF NOT EXISTS company_invitations_custom_role_id_fk_idx ON public.company_invitations USING btree (custom_role_id);
CREATE UNIQUE INDEX IF NOT EXISTS company_invitations_one_pending_invite ON public.company_invitations USING btree (company_id, lower(email)) WHERE ((kind = 'invite'::text) AND (status = 'pending'::text));
CREATE INDEX IF NOT EXISTS company_invitations_user_id_fk_idx ON public.company_invitations USING btree (user_id);
CREATE INDEX IF NOT EXISTS company_krs_watch_krs_idx ON public.company_krs_watch USING btree (krs);
CREATE INDEX IF NOT EXISTS company_licenses_created_by_fk_idx ON public.company_licenses USING btree (created_by);
CREATE INDEX IF NOT EXISTS company_obligations_due_idx ON public.company_obligations USING btree (due_date) WHERE (status = ANY (ARRAY['todo'::text, 'reported'::text, 'needs_review'::text]));
CREATE INDEX IF NOT EXISTS company_registry_changes_company_idx ON public.company_registry_changes USING btree (company_id, detected_at DESC);
CREATE INDEX IF NOT EXISTS company_users_user_role_idx ON public.company_users USING btree (user_id, role);
CREATE INDEX IF NOT EXISTS complaints_company_idx ON public.complaints USING btree (company_id, received_on DESC);
CREATE INDEX IF NOT EXISTS complaints_invoice_idx ON public.complaints USING btree (invoice_id) WHERE (invoice_id IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS complaints_number_idx ON public.complaints USING btree (company_id, year, seq);
CREATE INDEX IF NOT EXISTS complaints_respond_idx ON public.complaints USING btree (respond_by) WHERE (answered_on IS NULL);
CREATE INDEX IF NOT EXISTS complaints_service_order_idx ON public.complaints USING btree (service_order_id) WHERE (service_order_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS costing_kit_items_material_id_fk_idx ON public.costing_kit_items USING btree (material_id);
CREATE INDEX IF NOT EXISTS czuwanie_dismissed_company_idx ON public.czuwanie_dismissed USING btree (company_id);
CREATE UNIQUE INDEX IF NOT EXISTS doc_reviews_open_uq ON public.doc_reviews USING btree (company_id, source, source_id) WHERE (status = 'requested'::text);
CREATE INDEX IF NOT EXISTS doc_reviews_reviewer_idx ON public.doc_reviews USING btree (reviewer_id) WHERE (status = 'requested'::text);
CREATE INDEX IF NOT EXISTS doc_reviews_source_idx ON public.doc_reviews USING btree (company_id, source, source_id);
CREATE INDEX IF NOT EXISTS documents_bundle_id_idx ON public.documents USING btree (bundle_id) WHERE (bundle_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS documents_bundle_pending_idx ON public.documents USING btree (bundle_status, created_at) WHERE (bundle_status = 'pending'::text);
CREATE UNIQUE INDEX IF NOT EXISTS documents_company_file_sha256_uq ON public.documents USING btree (company_id, file_sha256) WHERE (file_sha256 IS NOT NULL);
CREATE INDEX IF NOT EXISTS documents_refund_status_idx ON public.documents USING btree (company_id, refund_status) WHERE (refund_status IS NOT NULL);
CREATE INDEX IF NOT EXISTS domain_events_company_id_fk_idx ON public.domain_events USING btree (company_id);
CREATE INDEX IF NOT EXISTS domain_events_pending_idx ON public.domain_events USING btree (created_at) WHERE (processed_at IS NULL);
CREATE INDEX IF NOT EXISTS email_inbound_events_processing_idx ON public.email_inbound_events USING btree (updated_at) WHERE (status = 'processing'::text);
CREATE INDEX IF NOT EXISTS email_inbound_log_processing_idx ON public.email_inbound_log USING btree (created_at) WHERE (status = 'processing'::text);
CREATE UNIQUE INDEX IF NOT EXISTS employees_request_key ON public.employees USING btree (company_id, request_key);
CREATE INDEX IF NOT EXISTS equipment_inspections_created_by_fk_idx ON public.equipment_inspections USING btree (created_by);
CREATE INDEX IF NOT EXISTS equipment_inspections_document_id_fk_idx ON public.equipment_inspections USING btree (document_id);
CREATE INDEX IF NOT EXISTS equipment_rentals_company_idx ON public.equipment_rentals USING btree (company_id, date_from DESC);
CREATE INDEX IF NOT EXISTS equipment_rentals_invoice_idx ON public.equipment_rentals USING btree (invoice_id) WHERE (invoice_id IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS equipment_rentals_number_idx ON public.equipment_rentals USING btree (company_id, year, seq);
CREATE INDEX IF NOT EXISTS equipment_rentals_out_idx ON public.equipment_rentals USING btree (date_to) WHERE (status = 'out'::text);
CREATE INDEX IF NOT EXISTS fixed_asset_skips_ksef_invoice_id_fk_idx ON public.fixed_asset_skips USING btree (ksef_invoice_id);
CREATE INDEX IF NOT EXISTS fixed_assets_ksef_invoice_id_fk_idx ON public.fixed_assets USING btree (ksef_invoice_id);
CREATE INDEX IF NOT EXISTS fuel_card_transactions_card_idx ON public.fuel_card_transactions USING btree (card_id) WHERE (card_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS fuel_card_transactions_date_idx ON public.fuel_card_transactions USING btree (company_id, tx_date DESC);
CREATE UNIQUE INDEX IF NOT EXISTS fuel_card_transactions_dedupe_idx ON public.fuel_card_transactions USING btree (company_id, dedupe_key);
CREATE INDEX IF NOT EXISTS fuel_card_transactions_event_idx ON public.fuel_card_transactions USING btree (event_id) WHERE (event_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS fuel_card_transactions_import_idx ON public.fuel_card_transactions USING btree (import_id);
CREATE INDEX IF NOT EXISTS fuel_card_transactions_vehicle_idx ON public.fuel_card_transactions USING btree (vehicle_id) WHERE (vehicle_id IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS fuel_cards_number_idx ON public.fuel_cards USING btree (company_id, number);
CREATE INDEX IF NOT EXISTS fuel_cards_vehicle_idx ON public.fuel_cards USING btree (vehicle_id) WHERE (vehicle_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS hr_contract_register_scan_document_id_fk_idx ON public.hr_contract_register USING btree (scan_document_id);
CREATE INDEX IF NOT EXISTS hr_postings_created_by_fk_idx ON public.hr_postings USING btree (created_by);
CREATE INDEX IF NOT EXISTS hr_timesheet_events_company_id_fk_idx ON public.hr_timesheet_events USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_bank_connection_accounts_bank_account ON public.bank_connection_accounts USING btree (bank_account_id);
CREATE INDEX IF NOT EXISTS idx_bank_connection_accounts_company ON public.bank_connection_accounts USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_bank_connection_events_company ON public.bank_connection_events USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bank_connections_company ON public.bank_connections USING btree (company_id, status);
CREATE INDEX IF NOT EXISTS idx_client_notifications_company_status_created ON public.client_notifications USING btree (company_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_client_owner_invites_company ON public.client_owner_invites USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_company_activity_company_action ON public.company_activity_log USING btree (company_id, action, id DESC);
CREATE INDEX IF NOT EXISTS idx_data_migration_files_company ON public.data_migration_files USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_data_migration_files_document ON public.data_migration_files USING btree (document_id);
CREATE INDEX IF NOT EXISTS idx_documents_company_contract ON public.documents USING btree (company_contract_id) WHERE (company_contract_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_documents_folder ON public.documents USING btree (company_id, folder_key) WHERE (folder_key IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_email_inbound_log_from ON public.email_inbound_log USING btree (from_email, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_inbound_quarantine_company ON public.email_inbound_quarantine USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_email_inbound_quarantine_from ON public.email_inbound_quarantine USING btree (from_email, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_inbound_quarantine_status ON public.email_inbound_quarantine USING btree (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_inbound_rejected_created ON public.email_inbound_rejected USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_inbound_rejected_domain ON public.email_inbound_rejected USING btree (from_domain, reason, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_inbound_rejected_from ON public.email_inbound_rejected USING btree (from_email, reason, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_employee_sport_cards_company ON public.employee_sport_cards USING btree (company_id, valid_from DESC);
CREATE INDEX IF NOT EXISTS idx_employee_sport_cards_employee ON public.employee_sport_cards USING btree (employee_id);
CREATE INDEX IF NOT EXISTS idx_employee_sport_cards_worker ON public.employee_sport_cards USING btree (worker_id);
CREATE INDEX IF NOT EXISTS idx_employment_contracts_company_employee ON public.employment_contracts USING btree (company_id, employee_id, start_date DESC);
CREATE INDEX IF NOT EXISTS idx_gl_audit_company ON public.gl_audit_log USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gl_audit_parent ON public.gl_audit_log USING btree (parent_key) WHERE (parent_key IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_gl_audit_row ON public.gl_audit_log USING btree (table_name, row_key);
CREATE INDEX IF NOT EXISTS idx_gl_entries_company_year_id ON public.gl_entries USING btree (company_id, year, id);
CREATE INDEX IF NOT EXISTS idx_gl_jpk_files ON public.gl_jpk_files USING btree (company_id, kind, year, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gl_period_snapshots ON public.gl_period_snapshots USING btree (company_id, period, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gl_prepayments_company ON public.gl_prepayments USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_kii_wz_status ON public.ksef_imported_invoices USING btree (company_id, wz_status) WHERE (wz_status IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ksef_imported_invoices_car_split ON public.ksef_imported_invoices USING gin (car_split jsonb_path_ops) WHERE (car_split IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_mail_account_companies_company ON public.mail_account_companies USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_mail_invitation_accounts_account ON public.mail_invitation_accounts USING btree (account_id);
CREATE INDEX IF NOT EXISTS idx_mailing_contacts_status ON public.mailing_contacts USING btree (company_id, status);
CREATE INDEX IF NOT EXISTS idx_mailing_messages_contact ON public.mailing_messages USING btree (contact_id);
CREATE INDEX IF NOT EXISTS idx_mailing_messages_day ON public.mailing_messages USING btree (company_id, direction, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mailing_messages_email ON public.mailing_messages USING btree (company_id, email, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mailing_settings_account ON public.mailing_settings USING btree (account_id);
CREATE INDEX IF NOT EXISTS idx_mailing_settings_ask_template ON public.mailing_settings USING btree (ask_template_id);
CREATE INDEX IF NOT EXISTS idx_mailing_settings_offer_template ON public.mailing_settings USING btree (offer_template_id);
CREATE INDEX IF NOT EXISTS idx_mailing_templates_company ON public.mailing_templates USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_mf_submissions_user_source ON public.mf_submissions USING btree (user_id, source, source_id) WHERE (user_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_misk_backup_runs_finished ON public.misk_backup_runs USING btree (finished_at DESC);
CREATE INDEX IF NOT EXISTS idx_misk_jobs_company ON public.misk_jobs USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_misk_jobs_open ON public.misk_jobs USING btree (kind, due_at) WHERE ((done_at IS NULL) AND (NOT dead));
CREATE INDEX IF NOT EXISTS idx_misk_outside_accounting_company ON public.misk_outside_accounting_invoices USING btree (company_id, issue_date DESC);
CREATE INDEX IF NOT EXISTS idx_misk_outside_accounting_seller_office ON public.misk_outside_accounting_invoices USING btree (seller_office_id);
CREATE INDEX IF NOT EXISTS idx_misk_outside_accounting_status ON public.misk_outside_accounting_invoices USING btree (status, detected_at DESC);
CREATE INDEX IF NOT EXISTS idx_module_requests_company ON public.module_requests USING btree (company_id, status);
CREATE INDEX IF NOT EXISTS idx_module_requests_decided_by ON public.module_requests USING btree (decided_by);
CREATE INDEX IF NOT EXISTS idx_module_requests_user ON public.module_requests USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_nonconformities_company ON public.nonconformities USING btree (company_id, detected_on DESC);
CREATE INDEX IF NOT EXISTS idx_nonconformities_unit ON public.nonconformities USING btree (product_unit_id) WHERE (product_unit_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_office_broadcast_targets_broadcast ON public.office_broadcast_targets USING btree (broadcast_id);
CREATE INDEX IF NOT EXISTS idx_office_broadcast_targets_dup ON public.office_broadcast_targets USING btree (company_id, subject_key, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_office_broadcast_targets_thread ON public.office_broadcast_targets USING btree (thread_id) WHERE (thread_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_office_broadcast_templates_owner ON public.office_broadcast_templates USING btree (owner_user_id);
CREATE INDEX IF NOT EXISTS idx_office_broadcasts_sender ON public.office_broadcasts USING btree (sender_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_office_invoice_specs_company ON public.office_invoice_specs USING btree (company_id, client_id);
CREATE INDEX IF NOT EXISTS idx_office_invoice_specs_invoice ON public.office_invoice_specs USING btree (invoice_id);
CREATE INDEX IF NOT EXISTS idx_office_invoice_specs_recurring ON public.office_invoice_specs USING btree (recurring_id, run_date);
CREATE INDEX IF NOT EXISTS idx_office_price_versions_company ON public.office_price_versions USING btree (company_id, client_id);
CREATE INDEX IF NOT EXISTS idx_office_time_approvals_approved_by ON public.office_time_approvals USING btree (approved_by);
CREATE INDEX IF NOT EXISTS idx_office_time_approvals_company ON public.office_time_approvals USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_office_time_segments_company ON public.office_time_segments USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_office_time_segments_user_start ON public.office_time_segments USING btree (user_id, started_at);
CREATE INDEX IF NOT EXISTS idx_payu_reports_company ON public.payu_reports USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payu_transactions_company ON public.payu_transactions USING btree (company_id, op_date DESC);
CREATE INDEX IF NOT EXISTS idx_payu_transactions_payout ON public.payu_transactions USING btree (company_id, payout_id) WHERE (payout_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_policy_reminder_outbox_company ON public.policy_reminder_outbox USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_policy_reminder_outbox_open ON public.policy_reminder_outbox USING btree (period, id) WHERE ((notified_at IS NULL) OR (email_status = 'pending'::text));
CREATE INDEX IF NOT EXISTS idx_product_unit_materials_batch ON public.product_unit_materials USING btree (company_id, lower(batch_number)) WHERE (batch_number IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_product_unit_materials_unit ON public.product_unit_materials USING btree (unit_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_product_unit_steps_unit ON public.product_unit_steps USING btree (unit_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_product_units_company ON public.product_units USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_product_units_project ON public.product_units USING btree (project_id) WHERE (project_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_project_service_costs_company ON public.project_service_costs USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_project_service_invoices_company ON public.project_service_invoices USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_project_service_invoices_invoice ON public.project_service_invoices USING btree (invoice_id);
CREATE INDEX IF NOT EXISTS idx_project_service_secrets_company ON public.project_service_secrets USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_project_service_secrets_service ON public.project_service_secrets USING btree (service_id);
CREATE INDEX IF NOT EXISTS idx_project_services_company ON public.project_services USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_project_services_project ON public.project_services USING btree (project_id);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_company ON public.purchase_orders USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_invoice ON public.purchase_orders USING btree (invoice_id) WHERE (invoice_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_recurring_invoice_periods_company ON public.recurring_invoice_periods USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_recurring_invoice_periods_invoice ON public.recurring_invoice_periods USING btree (invoice_id);
CREATE INDEX IF NOT EXISTS idx_sales_invoices_service_client ON public.sales_invoices USING btree (company_id, service_client_id) WHERE (service_client_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_tax_obligations_bank_source ON public.tax_obligations USING btree (company_id, month, tax_type) WHERE (source = 'bank'::text);
CREATE INDEX IF NOT EXISTS infra_costs_daily_day_idx ON public.infra_costs_daily USING btree (day);
CREATE INDEX IF NOT EXISTS insurance_history_requests_company_id_fk_idx ON public.insurance_history_requests USING btree (company_id);
CREATE INDEX IF NOT EXISTS insurance_periods_company_id_fk_idx ON public.insurance_periods USING btree (company_id);
CREATE INDEX IF NOT EXISTS investor_flows_project_id_fk_idx ON public.investor_flows USING btree (project_id);
CREATE INDEX IF NOT EXISTS invoice_deductions_company_id_fk_idx ON public.invoice_deductions USING btree (company_id);
CREATE INDEX IF NOT EXISTS invoice_deductions_payment_id_fk_idx ON public.invoice_deductions USING btree (payment_id);
CREATE INDEX IF NOT EXISTS job_time_entries_company_idx ON public.job_time_entries USING btree (company_id, work_date DESC);
CREATE INDEX IF NOT EXISTS job_time_entries_invoice_idx ON public.job_time_entries USING btree (invoice_id) WHERE (invoice_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS job_time_entries_line_idx ON public.job_time_entries USING btree (service_line_id) WHERE (service_line_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS job_time_entries_order_idx ON public.job_time_entries USING btree (service_order_id) WHERE (service_order_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS job_time_entries_project_idx ON public.job_time_entries USING btree (project_id) WHERE (project_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS ksef_imported_invoices_client_question_idx ON public.ksef_imported_invoices USING btree (company_id) WHERE ((client_question_at IS NOT NULL) AND (client_answer_at IS NULL));
CREATE INDEX IF NOT EXISTS ksef_imported_invoices_document_id_fk_idx ON public.ksef_imported_invoices USING btree (document_id);
CREATE INDEX IF NOT EXISTS ksef_imported_invoices_fx_missing_idx ON public.ksef_imported_invoices USING btree (company_id, id) WHERE ((exchange_rate IS NULL) AND (currency <> 'UAH'::text) AND (issue_date IS NOT NULL));
CREATE INDEX IF NOT EXISTS ksef_imported_invoices_not_mine_idx ON public.ksef_imported_invoices USING btree (company_id) WHERE ((not_mine_at IS NOT NULL) AND (not_mine_confirmed_at IS NULL));
CREATE INDEX IF NOT EXISTS ksef_imported_invoices_open_idx ON public.ksef_imported_invoices USING btree (company_id, subject_type, id) WHERE (payment_status <> 'paid'::text);
CREATE INDEX IF NOT EXISTS ksef_imported_invoices_own_check_idx ON public.ksef_imported_invoices USING btree (company_id) WHERE (own_check = 'ask'::text);
CREATE INDEX IF NOT EXISTS ksef_imported_invoices_pay_requested_idx ON public.ksef_imported_invoices USING btree (company_id, pay_requested_at) WHERE (pay_requested_at IS NOT NULL);
CREATE INDEX IF NOT EXISTS ksef_imported_invoices_purchase_created_idx ON public.ksef_imported_invoices USING btree (created_at) WHERE (subject_type = 'Subject2'::text);
CREATE INDEX IF NOT EXISTS ksef_imported_invoices_seller_nip_idx ON public.ksef_imported_invoices USING btree (seller_nip) WHERE (subject_type = 'Subject2'::text);
CREATE INDEX IF NOT EXISTS ksef_imported_invoices_storage_date_idx ON public.ksef_imported_invoices USING btree (company_id, subject_type, permanent_storage_date DESC) WHERE (permanent_storage_date IS NOT NULL);
CREATE INDEX IF NOT EXISTS ksef_imported_invoices_submitted_by_idx ON public.ksef_imported_invoices USING btree (company_id, id) WHERE (submitted_by IS NOT NULL);
CREATE INDEX IF NOT EXISTS ksef_imported_invoices_suggested_project_id_fk_idx ON public.ksef_imported_invoices USING btree (suggested_project_id);
CREATE INDEX IF NOT EXISTS ksef_imported_invoices_unpaid_no_method_idx ON public.ksef_imported_invoices USING btree (issue_date DESC) WHERE ((subject_type = 'Subject2'::text) AND (payment_status = 'unpaid'::text) AND (payment_method IS NULL));
CREATE INDEX IF NOT EXISTS ksef_imported_invoices_xml_missing_idx ON public.ksef_imported_invoices USING btree (company_id, subject_type) WHERE (xml_content IS NULL);
CREATE INDEX IF NOT EXISTS late_document_alerts_document_id_fk_idx ON public.late_document_alerts USING btree (document_id);
CREATE INDEX IF NOT EXISTS leases_fixed_asset_id_fk_idx ON public.leases USING btree (fixed_asset_id);
CREATE INDEX IF NOT EXISTS mail_account_hidden_company_id_fk_idx ON public.mail_account_hidden USING btree (company_id);
CREATE INDEX IF NOT EXISTS mail_account_members_added_by_fk_idx ON public.mail_account_members USING btree (added_by);
CREATE INDEX IF NOT EXISTS mail_accounts_company_id_fk_idx ON public.mail_accounts USING btree (company_id);
CREATE UNIQUE INDEX IF NOT EXISTS mail_accounts_user_email_private_uidx ON public.mail_accounts USING btree (user_id, lower(email), is_private);
CREATE INDEX IF NOT EXISTS mail_contacts_user_rank_idx ON public.mail_contacts USING btree (user_id, sent_count DESC, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS mail_misk_inbox_access_set_by_fk_idx ON public.mail_misk_inbox_access USING btree (set_by);
CREATE INDEX IF NOT EXISTS mail_templates_company_idx ON public.mail_templates USING btree (company_id, updated_at DESC) WHERE (company_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS mail_templates_user_idx ON public.mail_templates USING btree (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS message_attachments_company_id_fk_idx ON public.message_attachments USING btree (company_id);
CREATE INDEX IF NOT EXISTS message_attachments_message_id_fk_idx ON public.message_attachments USING btree (message_id);
CREATE INDEX IF NOT EXISTS message_threads_assigned_to_fk_idx ON public.message_threads USING btree (assigned_to);
CREATE INDEX IF NOT EXISTS message_threads_taken_over_by_fk_idx ON public.message_threads USING btree (taken_over_by);
CREATE INDEX IF NOT EXISTS messages_company_id_fk_idx ON public.messages USING btree (company_id);
CREATE INDEX IF NOT EXISTS misk_ai_assistant_answers_user_id_idx ON public.ai_assistant_answers USING btree (user_id);
CREATE INDEX IF NOT EXISTS misk_attendance_worker_documents_replaced_by_idx ON public.attendance_worker_documents USING btree (replaced_by);
CREATE INDEX IF NOT EXISTS misk_attendance_worker_documents_signed_from_id_idx ON public.attendance_worker_documents USING btree (signed_from_id);
CREATE INDEX IF NOT EXISTS misk_bank_connection_events_connection_id_idx ON public.bank_connection_events USING btree (connection_id);
CREATE INDEX IF NOT EXISTS misk_bank_transactions_bank_account_id_idx ON public.bank_transactions USING btree (bank_account_id);
CREATE INDEX IF NOT EXISTS misk_bank_transactions_paired_tx_id_idx ON public.bank_transactions USING btree (paired_tx_id);
CREATE INDEX IF NOT EXISTS misk_comm_wallets_plan_code_idx ON public.comm_wallets USING btree (plan_code);
CREATE INDEX IF NOT EXISTS misk_company_invitations_shared_by_idx ON public.company_invitations USING btree (shared_by);
CREATE INDEX IF NOT EXISTS misk_company_package_history_company_idx ON public.misk_company_package_history USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS misk_company_packages_package_idx ON public.misk_company_packages USING btree (package_code);
CREATE INDEX IF NOT EXISTS misk_company_users_shared_by_idx ON public.company_users USING btree (shared_by);
CREATE INDEX IF NOT EXISTS misk_demo_leads_user_id_idx ON public.demo_leads USING btree (user_id);
CREATE INDEX IF NOT EXISTS misk_documents_company_id_bundle_status_idx ON public.documents USING btree (company_id, bundle_status);
CREATE INDEX IF NOT EXISTS misk_documents_duplicate_of_idx ON public.documents USING btree (duplicate_of);
CREATE INDEX IF NOT EXISTS misk_documents_file_url_idx ON public.documents USING btree (file_url);
CREATE INDEX IF NOT EXISTS misk_documents_ksef_invoice_id_idx ON public.documents USING btree (ksef_invoice_id);
CREATE INDEX IF NOT EXISTS misk_documents_sales_invoice_id_idx ON public.documents USING btree (sales_invoice_id);
CREATE INDEX IF NOT EXISTS misk_email_signatures_user_id_idx ON public.email_signatures USING btree (user_id);
CREATE INDEX IF NOT EXISTS misk_fixed_asset_changes_company_id_idx ON public.fixed_asset_changes USING btree (company_id);
CREATE INDEX IF NOT EXISTS misk_hr_contract_register_pdf_document_id_idx ON public.hr_contract_register USING btree (pdf_document_id);
CREATE INDEX IF NOT EXISTS misk_infra_samples_project_time_idx ON public.misk_infra_samples USING btree (project, measured_at DESC);
CREATE INDEX IF NOT EXISTS misk_invoice_products_kit_id_idx ON public.invoice_products USING btree (kit_id);
CREATE INDEX IF NOT EXISTS misk_leases_document_id_idx ON public.leases USING btree (document_id);
CREATE INDEX IF NOT EXISTS misk_mail_misk_inbox_access_user_id_idx ON public.mail_misk_inbox_access USING btree (user_id);
CREATE INDEX IF NOT EXISTS misk_message_attachments_uploaded_by_idx ON public.message_attachments USING btree (uploaded_by);
CREATE INDEX IF NOT EXISTS misk_message_signatures_thread_id_idx ON public.message_signatures USING btree (thread_id);
CREATE INDEX IF NOT EXISTS misk_message_signatures_user_id_idx ON public.message_signatures USING btree (user_id);
CREATE INDEX IF NOT EXISTS misk_message_threads_created_by_idx ON public.message_threads USING btree (created_by);
CREATE INDEX IF NOT EXISTS misk_messages_sender_id_idx ON public.messages USING btree (sender_id);
CREATE INDEX IF NOT EXISTS misk_miska_suggestions_user_id_idx ON public.miska_suggestions USING btree (user_id);
CREATE INDEX IF NOT EXISTS misk_office_commissions_corrects_commission_id_idx ON public.office_commissions USING btree (corrects_commission_id);
CREATE INDEX IF NOT EXISTS misk_package_invoices_invoice_idx ON public.misk_package_invoices USING btree (invoice_id);
CREATE INDEX IF NOT EXISTS misk_payu_transactions_bank_transaction_id_idx ON public.payu_transactions USING btree (bank_transaction_id);
CREATE INDEX IF NOT EXISTS misk_planned_absences_user_id_idx ON public.planned_absences USING btree (user_id);
CREATE INDEX IF NOT EXISTS misk_public_tender_marks_offer_id_idx ON public.public_tender_marks USING btree (offer_id);
CREATE INDEX IF NOT EXISTS misk_public_tender_marks_tender_id_idx ON public.public_tender_marks USING btree (tender_id);
CREATE INDEX IF NOT EXISTS misk_received_delivery_note_lines_project_id_idx ON public.received_delivery_note_lines USING btree (project_id);
CREATE INDEX IF NOT EXISTS misk_recurring_invoices_template_invoice_id_idx ON public.recurring_invoices USING btree (template_invoice_id);
CREATE INDEX IF NOT EXISTS misk_recurring_invoices_usage_company_id_idx ON public.recurring_invoices USING btree (usage_company_id);
CREATE INDEX IF NOT EXISTS misk_sales_invoices_company_id_status_issue_date_idx ON public.sales_invoices USING btree (company_id, status, issue_date);
CREATE INDEX IF NOT EXISTS misk_sales_invoices_corrected_invoice_id_idx ON public.sales_invoices USING btree (corrected_invoice_id);
CREATE INDEX IF NOT EXISTS misk_sent_mail_company_idx ON public.misk_sent_mail USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS misk_sent_mail_user_idx ON public.misk_sent_mail USING btree (user_id);
CREATE INDEX IF NOT EXISTS misk_shop_settlement_ops_bank_transaction_id_idx ON public.shop_settlement_ops USING btree (bank_transaction_id);
CREATE INDEX IF NOT EXISTS misk_shop_settlement_ops_order_id_idx ON public.shop_settlement_ops USING btree (order_id);
CREATE INDEX IF NOT EXISTS misk_site_worker_assignments_company_id_idx ON public.site_worker_assignments USING btree (company_id);
CREATE INDEX IF NOT EXISTS misk_speed_samples_kind_time_idx ON public.misk_speed_samples USING btree (kind, created_at DESC);
CREATE INDEX IF NOT EXISTS misk_tire_appointments_customer_id_idx ON public.tire_appointments USING btree (customer_id);
CREATE INDEX IF NOT EXISTS misk_tire_charges_invoice_id_idx ON public.tire_charges USING btree (invoice_id);
CREATE INDEX IF NOT EXISTS misk_tire_charges_set_id_idx ON public.tire_charges USING btree (set_id);
CREATE INDEX IF NOT EXISTS misk_tire_sets_location_id_idx ON public.tire_sets USING btree (location_id);
CREATE INDEX IF NOT EXISTS misk_user_activity_daily_user_id_idx ON public.user_activity_daily USING btree (user_id);
CREATE INDEX IF NOT EXISTS misk_warehouse_stocktake_lines_item_id_idx ON public.warehouse_stocktake_lines USING btree (item_id);
CREATE INDEX IF NOT EXISTS misk_whatsapp_messages_from_number_direction_created_at_idx ON public.whatsapp_messages USING btree (from_number, direction, created_at);
CREATE INDEX IF NOT EXISTS misk_whatsapp_messages_media_url_idx ON public.whatsapp_messages USING btree (media_url);
CREATE INDEX IF NOT EXISTS misk_whatsapp_messages_stored_file_url_idx ON public.whatsapp_messages USING btree (stored_file_url);
CREATE INDEX IF NOT EXISTS misk_whatsapp_messages_user_phone_direction_created_at_idx ON public.whatsapp_messages USING btree (user_phone, direction, created_at);
CREATE INDEX IF NOT EXISTS miska_document_decisions_document_id_fk_idx ON public.miska_document_decisions USING btree (document_id);
CREATE INDEX IF NOT EXISTS miska_learning_events_invoice_id_fk_idx ON public.miska_learning_events USING btree (invoice_id);
CREATE INDEX IF NOT EXISTS miska_pending_writes_user ON public.miska_pending_writes USING btree (user_id, channel, status, created_at DESC);
CREATE INDEX IF NOT EXISTS miska_reminders_user_end_idx ON public.miska_reminders USING btree (user_id, end_date) WHERE (end_date IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS missing_requests_bank_tx_uq ON public.missing_requests USING btree (company_id, bank_tx_id) WHERE ((bank_tx_id IS NOT NULL) AND (status <> 'cancelled'::text));
CREATE INDEX IF NOT EXISTS missing_requests_company_month_idx ON public.missing_requests USING btree (company_id, month);
CREATE INDEX IF NOT EXISTS monthly_checklists_client_confirmed_by_fk_idx ON public.monthly_checklists USING btree (client_confirmed_by);
CREATE INDEX IF NOT EXISTS nonconformities_project_id_fk_idx ON public.nonconformities USING btree (project_id);
CREATE INDEX IF NOT EXISTS nonconformities_purchase_order_id_fk_idx ON public.nonconformities USING btree (purchase_order_id);
CREATE INDEX IF NOT EXISTS obligation_alerts_company_idx ON public.obligation_alerts USING btree (company_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS office_client_settings_id_key ON public.office_client_settings USING btree (id);
CREATE INDEX IF NOT EXISTS office_commission_offices_suspended_idx ON public.office_commission_offices USING btree (company_id) WHERE (suspended_at IS NOT NULL);
CREATE INDEX IF NOT EXISTS office_commissions_client_company_id_fk_idx ON public.office_commissions USING btree (client_company_id);
CREATE UNIQUE INDEX IF NOT EXISTS office_commissions_open_correction_uq ON public.office_commissions USING btree (corrects_commission_id) WHERE ((corrects_commission_id IS NOT NULL) AND (status = ANY (ARRAY['pending'::text, 'draft'::text])));
CREATE UNIQUE INDEX IF NOT EXISTS office_commissions_planned_invoice_uq ON public.office_commissions USING btree (planned_invoice_id) WHERE (planned_invoice_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS office_staff_rates_user_id_idx ON public.office_staff_rates USING btree (user_id);
CREATE INDEX IF NOT EXISTS office_substitutions_from_idx ON public.office_substitutions USING btree (from_user_id, date_to) WHERE (cancelled_at IS NULL);
CREATE INDEX IF NOT EXISTS office_substitutions_to_idx ON public.office_substitutions USING btree (to_user_id, date_to) WHERE (cancelled_at IS NULL);
CREATE INDEX IF NOT EXISTS office_tasks_assignee_idx ON public.office_tasks USING btree (assignee_id) WHERE (done_at IS NULL);
CREATE INDEX IF NOT EXISTS office_tasks_company_idx ON public.office_tasks USING btree (company_id);
CREATE INDEX IF NOT EXISTS office_tasks_creator_idx ON public.office_tasks USING btree (created_by) WHERE (done_at IS NULL);
CREATE UNIQUE INDEX IF NOT EXISTS office_time_entries_request_key ON public.office_time_entries USING btree (user_id, request_key);
CREATE INDEX IF NOT EXISTS payu_transactions_payment_id_fk_idx ON public.payu_transactions USING btree (payment_id);
CREATE INDEX IF NOT EXISTS payu_transactions_report_id_fk_idx ON public.payu_transactions USING btree (report_id);
CREATE INDEX IF NOT EXISTS personal_access_grants_advisor_id_fk_idx ON public.personal_access_grants USING btree (advisor_id);
CREATE INDEX IF NOT EXISTS phone_verifications_requested_by_fk_idx ON public.phone_verifications USING btree (requested_by);
CREATE INDEX IF NOT EXISTS planned_absences_created_by_fk_idx ON public.planned_absences USING btree (created_by);
CREATE INDEX IF NOT EXISTS product_unit_materials_purchase_invoice_id_fk_idx ON public.product_unit_materials USING btree (purchase_invoice_id);
CREATE INDEX IF NOT EXISTS product_unit_steps_company_id_fk_idx ON public.product_unit_steps USING btree (company_id);
CREATE INDEX IF NOT EXISTS product_units_product_id_fk_idx ON public.product_units USING btree (product_id);
CREATE INDEX IF NOT EXISTS project_budget_lines_category_id_fk_idx ON public.project_budget_lines USING btree (category_id);
CREATE INDEX IF NOT EXISTS project_budget_lines_offer_id_fk_idx ON public.project_budget_lines USING btree (offer_id);
CREATE INDEX IF NOT EXISTS project_budget_lines_scope_id_fk_idx ON public.project_budget_lines USING btree (scope_id);
CREATE INDEX IF NOT EXISTS project_diary_entries_budget_line_id_fk_idx ON public.project_diary_entries USING btree (budget_line_id);
CREATE INDEX IF NOT EXISTS projects_budget_offer_id_fk_idx ON public.projects USING btree (budget_offer_id);
CREATE INDEX IF NOT EXISTS projects_parent_idx ON public.projects USING btree (parent_id) WHERE (parent_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS protocol_project_requests_project_id_fk_idx ON public.protocol_project_requests USING btree (project_id);
CREATE INDEX IF NOT EXISTS protocol_writer_offers_company_id_fk_idx ON public.protocol_writer_offers USING btree (company_id);
CREATE INDEX IF NOT EXISTS protocol_writer_offers_from_user_id_fk_idx ON public.protocol_writer_offers USING btree (from_user_id);
CREATE INDEX IF NOT EXISTS protocol_writer_offers_writer_id_fk_idx ON public.protocol_writer_offers USING btree (writer_id);
CREATE INDEX IF NOT EXISTS protocol_writer_projects_project_id_fk_idx ON public.protocol_writer_projects USING btree (project_id);
CREATE INDEX IF NOT EXISTS protocol_writers_invited_email_idx ON public.protocol_writers USING btree (email) WHERE ((user_id IS NULL) AND (status = 'invited'::text));
CREATE INDEX IF NOT EXISTS purchase_notices_project_id_fk_idx ON public.purchase_notices USING btree (project_id);
CREATE INDEX IF NOT EXISTS purchase_orders_delivery_note_id_fk_idx ON public.purchase_orders USING btree (delivery_note_id);
CREATE INDEX IF NOT EXISTS purchase_orders_project_id_fk_idx ON public.purchase_orders USING btree (project_id);
CREATE INDEX IF NOT EXISTS recipe_sales_company_idx ON public.recipe_sales USING btree (company_id, sale_date DESC);
CREATE UNIQUE INDEX IF NOT EXISTS recipe_sales_request_key ON public.recipe_sales USING btree (company_id, request_key);
CREATE INDEX IF NOT EXISTS recipes_company_idx ON public.recipes USING btree (company_id, name);
CREATE INDEX IF NOT EXISTS referral_codes_credit_company_id_fk_idx ON public.referral_codes USING btree (credit_company_id);
CREATE INDEX IF NOT EXISTS rental_equipment_company_idx ON public.rental_equipment USING btree (company_id, name);
CREATE INDEX IF NOT EXISTS rental_months_company_idx ON public.rental_months USING btree (company_id, month DESC);
CREATE INDEX IF NOT EXISTS rental_months_invoice_idx ON public.rental_months USING btree (invoice_id) WHERE (invoice_id IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS rental_months_tenancy_idx ON public.rental_months USING btree (tenancy_id, month);
CREATE INDEX IF NOT EXISTS rental_premises_company_idx ON public.rental_premises USING btree (company_id, name);
CREATE INDEX IF NOT EXISTS rental_tenancies_company_idx ON public.rental_tenancies USING btree (company_id, date_from DESC);
CREATE INDEX IF NOT EXISTS rental_tenancies_premises_idx ON public.rental_tenancies USING btree (premises_id);
CREATE INDEX IF NOT EXISTS ryczalt_related_parties_company_idx ON public.ryczalt_related_parties USING btree (company_id, counterparty_nip) WHERE (removed_at IS NULL);
CREATE INDEX IF NOT EXISTS ryczalt_related_parties_nip_idx ON public.ryczalt_related_parties USING btree (counterparty_nip) WHERE (removed_at IS NULL);
CREATE INDEX IF NOT EXISTS ryczalt_related_party_history_company_idx ON public.ryczalt_related_party_history USING btree (company_id, changed_at DESC);
CREATE INDEX IF NOT EXISTS sales_invoice_attachments_company_id_fk_idx ON public.sales_invoice_attachments USING btree (company_id);
CREATE INDEX IF NOT EXISTS sales_invoice_items_product_id_fk_idx ON public.sales_invoice_items USING btree (product_id);
CREATE UNIQUE INDEX IF NOT EXISTS sales_invoice_payments_request_key ON public.sales_invoice_payments USING btree (company_id, request_key);
CREATE INDEX IF NOT EXISTS sales_invoices_bank_account_id_fk_idx ON public.sales_invoices USING btree (bank_account_id);
CREATE INDEX IF NOT EXISTS sales_invoices_print_logo_id_fk_idx ON public.sales_invoices USING btree (print_logo_id);
CREATE UNIQUE INDEX IF NOT EXISTS sales_invoices_request_key ON public.sales_invoices USING btree (company_id, request_key);
CREATE INDEX IF NOT EXISTS sales_offers_project_id_fk_idx ON public.sales_offers USING btree (project_id);
CREATE INDEX IF NOT EXISTS sales_offers_source_id_fk_idx ON public.sales_offers USING btree (source_id);
CREATE INDEX IF NOT EXISTS service_order_lines_company_idx ON public.service_order_lines USING btree (company_id);
CREATE INDEX IF NOT EXISTS service_order_lines_item_idx ON public.service_order_lines USING btree (item_id) WHERE (item_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS service_order_lines_move_idx ON public.service_order_lines USING btree (move_id) WHERE (move_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS service_order_lines_order_idx ON public.service_order_lines USING btree (order_id, created_at);
CREATE INDEX IF NOT EXISTS service_orders_company_idx ON public.service_orders USING btree (company_id, received_on DESC);
CREATE INDEX IF NOT EXISTS service_orders_invoice_idx ON public.service_orders USING btree (invoice_id) WHERE (invoice_id IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS service_orders_number_idx ON public.service_orders USING btree (company_id, year, seq);
CREATE UNIQUE INDEX IF NOT EXISTS service_orders_token_idx ON public.service_orders USING btree (public_token);
CREATE INDEX IF NOT EXISTS service_pass_types_company_idx ON public.service_pass_types USING btree (company_id, name);
CREATE INDEX IF NOT EXISTS service_passes_company_idx ON public.service_passes USING btree (company_id, sold_on DESC);
CREATE INDEX IF NOT EXISTS service_passes_invoice_idx ON public.service_passes USING btree (invoice_id) WHERE (invoice_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS service_passes_type_idx ON public.service_passes USING btree (type_id) WHERE (type_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS service_passes_valid_to_idx ON public.service_passes USING btree (valid_to) WHERE (NOT cancelled);
CREATE INDEX IF NOT EXISTS shop_orders_connection_id_fk_idx ON public.shop_orders USING btree (connection_id);
CREATE INDEX IF NOT EXISTS shop_settlement_ops_connection_id_fk_idx ON public.shop_settlement_ops USING btree (connection_id);
CREATE INDEX IF NOT EXISTS shop_settlement_ops_sales_payment_id_fk_idx ON public.shop_settlement_ops USING btree (sales_payment_id);
CREATE INDEX IF NOT EXISTS signup_sources_created_idx ON public.signup_sources USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS signup_sources_referrer_idx ON public.signup_sources USING btree (known_referrer_id);
CREATE INDEX IF NOT EXISTS signup_sources_user_idx ON public.signup_sources USING btree (user_id);
CREATE INDEX IF NOT EXISTS site_protocols_ksef_invoice_id_idx ON public.site_protocols USING btree (ksef_invoice_id) WHERE (ksef_invoice_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS site_traffic_events_day_idx ON public.site_traffic_events USING btree (day);
CREATE INDEX IF NOT EXISTS site_traffic_events_visitor_idx ON public.site_traffic_events USING btree (day, visitor);
CREATE INDEX IF NOT EXISTS site_work_entries_document_id_fk_idx ON public.site_work_entries USING btree (document_id);
CREATE INDEX IF NOT EXISTS site_worker_assignments_custom_role_id_idx ON public.site_worker_assignments USING btree (custom_role_id);
CREATE INDEX IF NOT EXISTS superadmin_action_log_actor_idx ON public.superadmin_action_log USING btree (actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS superadmin_action_log_company_idx ON public.superadmin_action_log USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS superadmin_action_log_created_idx ON public.superadmin_action_log USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS tax_advisors_user_id_fk_idx ON public.tax_advisors USING btree (user_id);
CREATE INDEX IF NOT EXISTS tax_form_reviews_company_idx ON public.tax_form_reviews USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS tax_form_reviews_open_idx ON public.tax_form_reviews USING btree (company_id) WHERE (status = ANY (ARRAY['nowa'::text, 'przekazana'::text]));
CREATE INDEX IF NOT EXISTS tire_appointments_set_id_fk_idx ON public.tire_appointments USING btree (set_id);
CREATE INDEX IF NOT EXISTS tire_charges_stay_id_fk_idx ON public.tire_charges USING btree (stay_id);
CREATE INDEX IF NOT EXISTS tire_events_company_id_fk_idx ON public.tire_events USING btree (company_id);
CREATE INDEX IF NOT EXISTS tire_intake_drafts_customer_id_fk_idx ON public.tire_intake_drafts USING btree (customer_id);
CREATE INDEX IF NOT EXISTS tire_intake_drafts_set_id_fk_idx ON public.tire_intake_drafts USING btree (set_id);
CREATE INDEX IF NOT EXISTS tire_messages_customer_id_fk_idx ON public.tire_messages USING btree (customer_id);
CREATE INDEX IF NOT EXISTS tire_messages_set_id_fk_idx ON public.tire_messages USING btree (set_id);
CREATE INDEX IF NOT EXISTS tire_set_photos_company_id_fk_idx ON public.tire_set_photos USING btree (company_id);
CREATE INDEX IF NOT EXISTS tire_sets_vehicle_id_fk_idx ON public.tire_sets USING btree (vehicle_id);
CREATE INDEX IF NOT EXISTS tire_stays_company_id_fk_idx ON public.tire_stays USING btree (company_id);
CREATE INDEX IF NOT EXISTS tire_stays_location_id_fk_idx ON public.tire_stays USING btree (location_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bank_connections_state ON public.bank_connections USING btree (auth_state_hash) WHERE (auth_state_hash IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS uq_company_doc_folders_name ON public.company_doc_folders USING btree (company_id, lower(btrim(name)));
CREATE UNIQUE INDEX IF NOT EXISTS uq_gl_entries_reversal ON public.gl_entries USING btree (reversal_of) WHERE (reversal_of IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mailing_messages_ext ON public.mailing_messages USING btree (company_id, ext_ref);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mf_submissions_sending ON public.mf_submissions USING btree (company_id, source, source_id, env) WHERE (status = ANY (ARRAY['sending'::text, 'unknown'::text]));
CREATE UNIQUE INDEX IF NOT EXISTS uq_mf_submissions_user_sending ON public.mf_submissions USING btree (user_id, source, source_id, env) WHERE ((status = 'sending'::text) AND (user_id IS NOT NULL));
CREATE UNIQUE INDEX IF NOT EXISTS uq_module_requests_pending ON public.module_requests USING btree (company_id, user_id, module_key) WHERE (status = 'pending'::text);
CREATE UNIQUE INDEX IF NOT EXISTS uq_office_price_versions ON public.office_price_versions USING btree (recurring_id, version);
CREATE UNIQUE INDEX IF NOT EXISTS uq_payu_transactions_dedupe ON public.payu_transactions USING btree (company_id, dedupe_key);
CREATE UNIQUE INDEX IF NOT EXISTS uq_personal_accounts_inbox_token ON public.personal_accounts USING btree (inbox_token) WHERE (inbox_token IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS uq_project_service_costs_month ON public.project_service_costs USING btree (service_id, month);
CREATE UNIQUE INDEX IF NOT EXISTS uq_project_service_invoices ON public.project_service_invoices USING btree (service_id, month, invoice_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sales_invoices_recurring_run ON public.sales_invoices USING btree (recurring_id, recurring_run_date) WHERE ((recurring_id IS NOT NULL) AND (recurring_run_date IS NOT NULL) AND (status <> 'cancelled'::text));
CREATE UNIQUE INDEX IF NOT EXISTS uq_sales_invoices_shop_order ON public.sales_invoices USING btree (shop_order_id) WHERE ((shop_order_id IS NOT NULL) AND (status <> 'cancelled'::text));
CREATE UNIQUE INDEX IF NOT EXISTS uq_site_worker_open_assignment ON public.site_worker_assignments USING btree (worker_id) WHERE (date_to IS NULL);
CREATE INDEX IF NOT EXISTS user_accountants_referral_code_id_fk_idx ON public.user_accountants USING btree (referral_code_id);
CREATE INDEX IF NOT EXISTS user_action_daily_company_id_fk_idx ON public.user_action_daily USING btree (company_id);
CREATE INDEX IF NOT EXISTS user_action_daily_user_id_fk_idx ON public.user_action_daily USING btree (user_id);
CREATE INDEX IF NOT EXISTS user_nav_daily_company ON public.user_nav_daily USING btree (company_id);
CREATE INDEX IF NOT EXISTS user_nav_daily_day ON public.user_nav_daily USING btree (day);
CREATE UNIQUE INDEX IF NOT EXISTS user_nav_daily_key ON public.user_nav_daily USING btree (day, user_id, COALESCE(company_id, ''::text), from_path, to_path, via, device);
CREATE INDEX IF NOT EXISTS user_nav_daily_user ON public.user_nav_daily USING btree (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS user_passkeys_credential_id_key ON public.user_passkeys USING btree (credential_id);
CREATE INDEX IF NOT EXISTS user_passkeys_user_idx ON public.user_passkeys USING btree (user_id);
CREATE INDEX IF NOT EXISTS users_wa_default_company_id_idx ON public.users USING btree (wa_default_company_id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_product_units_serial ON public.product_units USING btree (company_id, lower(serial_number));
CREATE INDEX IF NOT EXISTS value_survey_company_id_fk_idx ON public.value_survey USING btree (company_id);
CREATE INDEX IF NOT EXISTS vat_bad_debts_approved_by_idx ON public.vat_bad_debts USING btree (approved_by);
CREATE INDEX IF NOT EXISTS vat_bad_debts_company_period_idx ON public.vat_bad_debts USING btree (company_id, period);
CREATE UNIQUE INDEX IF NOT EXISTS vat_bad_debts_period_uq ON public.vat_bad_debts USING btree (company_id, side, source, invoice_id, stage, period);
CREATE UNIQUE INDEX IF NOT EXISTS vat_bad_debts_relief_uq ON public.vat_bad_debts USING btree (company_id, side, source, invoice_id) WHERE (stage = 'relief'::text);
CREATE INDEX IF NOT EXISTS vehicle_events_document_id_fk_idx ON public.vehicle_events USING btree (document_id);
CREATE INDEX IF NOT EXISTS vehicle_events_ksef_invoice_id_fk_idx ON public.vehicle_events USING btree (ksef_invoice_id);
CREATE INDEX IF NOT EXISTS vehicle_history_entries_company_idx ON public.vehicle_history_entries USING btree (company_id, performed_on DESC);
CREATE INDEX IF NOT EXISTS vehicle_history_entries_next_idx ON public.vehicle_history_entries USING btree (company_id, next_visit_on) WHERE (next_visit_on IS NOT NULL);
CREATE INDEX IF NOT EXISTS vehicle_history_entries_vehicle_idx ON public.vehicle_history_entries USING btree (vehicle_id, performed_on DESC);
CREATE INDEX IF NOT EXISTS vehicle_history_entries_worker_idx ON public.vehicle_history_entries USING btree (worker_id);
CREATE INDEX IF NOT EXISTS vehicle_history_photos_company_idx ON public.vehicle_history_photos USING btree (company_id);
CREATE INDEX IF NOT EXISTS vehicle_history_photos_entry_idx ON public.vehicle_history_photos USING btree (entry_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS vehicle_history_vehicles_plate_idx ON public.vehicle_history_vehicles USING btree (company_id, plate);
CREATE INDEX IF NOT EXISTS vehicle_history_workers_lookup_idx ON public.vehicle_history_workers USING btree (phone) WHERE active;
CREATE UNIQUE INDEX IF NOT EXISTS vehicle_history_workers_phone_idx ON public.vehicle_history_workers USING btree (company_id, phone);
CREATE INDEX IF NOT EXISTS vehicle_mileage_months_company_id_fk_idx ON public.vehicle_mileage_months USING btree (company_id);
CREATE INDEX IF NOT EXISTS warehouse_moves_shop_order_id_fk_idx ON public.warehouse_moves USING btree (shop_order_id);
CREATE INDEX IF NOT EXISTS whatsapp_pending_invoices_company_id_fk_idx ON public.whatsapp_pending_invoices USING btree (company_id);
CREATE INDEX IF NOT EXISTS whatsapp_webhook_claims_created_idx ON public.whatsapp_webhook_claims USING btree (created_at);
CREATE INDEX IF NOT EXISTS whatsapp_webhook_claims_processing_idx ON public.whatsapp_webhook_claims USING btree (updated_at) WHERE (status = 'processing'::text);

-- ===== Klucze obce =====
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_ai_instruction_events_eval_run_id_fkey' AND conrelid = 'public.accounting_ai_instruction_events'::regclass) THEN
    ALTER TABLE ONLY public.accounting_ai_instruction_events ADD CONSTRAINT accounting_ai_instruction_events_eval_run_id_fkey FOREIGN KEY (eval_run_id) REFERENCES public.accounting_eval_runs(id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_ai_instruction_events_instruction_id_fkey' AND conrelid = 'public.accounting_ai_instruction_events'::regclass) THEN
    ALTER TABLE ONLY public.accounting_ai_instruction_events ADD CONSTRAINT accounting_ai_instruction_events_instruction_id_fkey FOREIGN KEY (instruction_id) REFERENCES public.accounting_ai_instructions(id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_decision_outcomes_decision_id_fkey' AND conrelid = 'public.accounting_decision_outcomes'::regclass) THEN
    ALTER TABLE ONLY public.accounting_decision_outcomes ADD CONSTRAINT accounting_decision_outcomes_decision_id_fkey FOREIGN KEY (decision_id) REFERENCES public.accounting_decisions(id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_decisions_supersedes_fkey' AND conrelid = 'public.accounting_decisions'::regclass) THEN
    ALTER TABLE ONLY public.accounting_decisions ADD CONSTRAINT accounting_decisions_supersedes_fkey FOREIGN KEY (supersedes_id) REFERENCES public.accounting_decisions(id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_knowledge_events_knowledge_id_fkey' AND conrelid = 'public.accounting_knowledge_events'::regclass) THEN
    ALTER TABLE ONLY public.accounting_knowledge_events ADD CONSTRAINT accounting_knowledge_events_knowledge_id_fkey FOREIGN KEY (knowledge_id) REFERENCES public.accounting_knowledge(id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_knowledge_law_links_knowledge_id_fkey' AND conrelid = 'public.accounting_knowledge_law_links'::regclass) THEN
    ALTER TABLE ONLY public.accounting_knowledge_law_links ADD CONSTRAINT accounting_knowledge_law_links_knowledge_id_fkey FOREIGN KEY (knowledge_id) REFERENCES public.accounting_knowledge(id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_knowledge_law_links_reference_case_id_fkey' AND conrelid = 'public.accounting_knowledge_law_links'::regclass) THEN
    ALTER TABLE ONLY public.accounting_knowledge_law_links ADD CONSTRAINT accounting_knowledge_law_links_reference_case_id_fkey FOREIGN KEY (reference_case_id) REFERENCES public.accounting_reference_cases(id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_law_reviews_link_id_fkey' AND conrelid = 'public.accounting_law_reviews'::regclass) THEN
    ALTER TABLE ONLY public.accounting_law_reviews ADD CONSTRAINT accounting_law_reviews_link_id_fkey FOREIGN KEY (link_id) REFERENCES public.accounting_knowledge_law_links(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounting_reference_cases_knowledge_id_fkey' AND conrelid = 'public.accounting_reference_cases'::regclass) THEN
    ALTER TABLE ONLY public.accounting_reference_cases ADD CONSTRAINT accounting_reference_cases_knowledge_id_fkey FOREIGN KEY (knowledge_id) REFERENCES public.accounting_knowledge(id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agencies_company_id_fkey' AND conrelid = 'public.agencies'::regclass) THEN
    ALTER TABLE ONLY public.agencies ADD CONSTRAINT agencies_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agencies_project_id_fkey' AND conrelid = 'public.agencies'::regclass) THEN
    ALTER TABLE ONLY public.agencies ADD CONSTRAINT agencies_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_candidates_agency_id_fkey' AND conrelid = 'public.agency_candidates'::regclass) THEN
    ALTER TABLE ONLY public.agency_candidates ADD CONSTRAINT agency_candidates_agency_id_fkey FOREIGN KEY (agency_id) REFERENCES public.agencies(project_id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_candidates_company_id_fkey' AND conrelid = 'public.agency_candidates'::regclass) THEN
    ALTER TABLE ONLY public.agency_candidates ADD CONSTRAINT agency_candidates_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_candidates_order_id_fkey' AND conrelid = 'public.agency_candidates'::regclass) THEN
    ALTER TABLE ONLY public.agency_candidates ADD CONSTRAINT agency_candidates_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.agency_orders(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_candidates_worker_id_fkey' AND conrelid = 'public.agency_candidates'::regclass) THEN
    ALTER TABLE ONLY public.agency_candidates ADD CONSTRAINT agency_candidates_worker_id_fkey FOREIGN KEY (worker_id) REFERENCES public.attendance_workers(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_jobs_agency_id_fkey' AND conrelid = 'public.agency_jobs'::regclass) THEN
    ALTER TABLE ONLY public.agency_jobs ADD CONSTRAINT agency_jobs_agency_id_fkey FOREIGN KEY (agency_id) REFERENCES public.agencies(project_id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_jobs_company_id_fkey' AND conrelid = 'public.agency_jobs'::regclass) THEN
    ALTER TABLE ONLY public.agency_jobs ADD CONSTRAINT agency_jobs_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_jobs_order_id_fkey' AND conrelid = 'public.agency_jobs'::regclass) THEN
    ALTER TABLE ONLY public.agency_jobs ADD CONSTRAINT agency_jobs_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.agency_orders(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_orders_agency_id_fkey' AND conrelid = 'public.agency_orders'::regclass) THEN
    ALTER TABLE ONLY public.agency_orders ADD CONSTRAINT agency_orders_agency_id_fkey FOREIGN KEY (agency_id) REFERENCES public.agencies(project_id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_orders_company_id_fkey' AND conrelid = 'public.agency_orders'::regclass) THEN
    ALTER TABLE ONLY public.agency_orders ADD CONSTRAINT agency_orders_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_orders_project_id_fkey' AND conrelid = 'public.agency_orders'::regclass) THEN
    ALTER TABLE ONLY public.agency_orders ADD CONSTRAINT agency_orders_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_placements_company_id_fkey' AND conrelid = 'public.agency_placements'::regclass) THEN
    ALTER TABLE ONLY public.agency_placements ADD CONSTRAINT agency_placements_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_placements_order_id_fkey' AND conrelid = 'public.agency_placements'::regclass) THEN
    ALTER TABLE ONLY public.agency_placements ADD CONSTRAINT agency_placements_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.agency_orders(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_placements_worker_id_fkey' AND conrelid = 'public.agency_placements'::regclass) THEN
    ALTER TABLE ONLY public.agency_placements ADD CONSTRAINT agency_placements_worker_id_fkey FOREIGN KEY (worker_id) REFERENCES public.attendance_workers(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_project_terms_company_id_fkey' AND conrelid = 'public.agency_project_terms'::regclass) THEN
    ALTER TABLE ONLY public.agency_project_terms ADD CONSTRAINT agency_project_terms_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_project_terms_project_id_fkey' AND conrelid = 'public.agency_project_terms'::regclass) THEN
    ALTER TABLE ONLY public.agency_project_terms ADD CONSTRAINT agency_project_terms_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_settings_company_id_fkey' AND conrelid = 'public.agency_settings'::regclass) THEN
    ALTER TABLE ONLY public.agency_settings ADD CONSTRAINT agency_settings_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_settings_project_id_fkey' AND conrelid = 'public.agency_settings'::regclass) THEN
    ALTER TABLE ONLY public.agency_settings ADD CONSTRAINT agency_settings_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_sites_agency_id_fkey' AND conrelid = 'public.agency_sites'::regclass) THEN
    ALTER TABLE ONLY public.agency_sites ADD CONSTRAINT agency_sites_agency_id_fkey FOREIGN KEY (agency_id) REFERENCES public.agencies(project_id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_sites_company_id_fkey' AND conrelid = 'public.agency_sites'::regclass) THEN
    ALTER TABLE ONLY public.agency_sites ADD CONSTRAINT agency_sites_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_timesheets_company_id_fkey' AND conrelid = 'public.agency_timesheets'::regclass) THEN
    ALTER TABLE ONLY public.agency_timesheets ADD CONSTRAINT agency_timesheets_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_timesheets_invoice_id_fkey' AND conrelid = 'public.agency_timesheets'::regclass) THEN
    ALTER TABLE ONLY public.agency_timesheets ADD CONSTRAINT agency_timesheets_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.sales_invoices(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_timesheets_order_id_fkey' AND conrelid = 'public.agency_timesheets'::regclass) THEN
    ALTER TABLE ONLY public.agency_timesheets ADD CONSTRAINT agency_timesheets_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.agency_orders(id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_user_reservations_user_id_fkey' AND conrelid = 'public.ai_user_reservations'::regclass) THEN
    ALTER TABLE ONLY public.ai_user_reservations ADD CONSTRAINT ai_user_reservations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'balance_confirmations_company_id_fkey' AND conrelid = 'public.balance_confirmations'::regclass) THEN
    ALTER TABLE ONLY public.balance_confirmations ADD CONSTRAINT balance_confirmations_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_connection_accounts_bank_account_id_fkey' AND conrelid = 'public.bank_connection_accounts'::regclass) THEN
    ALTER TABLE ONLY public.bank_connection_accounts ADD CONSTRAINT bank_connection_accounts_bank_account_id_fkey FOREIGN KEY (bank_account_id) REFERENCES public.company_bank_accounts(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_connection_accounts_company_id_fkey' AND conrelid = 'public.bank_connection_accounts'::regclass) THEN
    ALTER TABLE ONLY public.bank_connection_accounts ADD CONSTRAINT bank_connection_accounts_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_connection_accounts_connection_id_fkey' AND conrelid = 'public.bank_connection_accounts'::regclass) THEN
    ALTER TABLE ONLY public.bank_connection_accounts ADD CONSTRAINT bank_connection_accounts_connection_id_fkey FOREIGN KEY (connection_id) REFERENCES public.bank_connections(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_connection_events_company_id_fkey' AND conrelid = 'public.bank_connection_events'::regclass) THEN
    ALTER TABLE ONLY public.bank_connection_events ADD CONSTRAINT bank_connection_events_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_connection_events_connection_id_fkey' AND conrelid = 'public.bank_connection_events'::regclass) THEN
    ALTER TABLE ONLY public.bank_connection_events ADD CONSTRAINT bank_connection_events_connection_id_fkey FOREIGN KEY (connection_id) REFERENCES public.bank_connections(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_connections_company_id_fkey' AND conrelid = 'public.bank_connections'::regclass) THEN
    ALTER TABLE ONLY public.bank_connections ADD CONSTRAINT bank_connections_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_statement_files_bank_account_id_fkey' AND conrelid = 'public.bank_statement_files'::regclass) THEN
    ALTER TABLE ONLY public.bank_statement_files ADD CONSTRAINT bank_statement_files_bank_account_id_fkey FOREIGN KEY (bank_account_id) REFERENCES public.company_bank_accounts(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_statement_files_company_id_fkey' AND conrelid = 'public.bank_statement_files'::regclass) THEN
    ALTER TABLE ONLY public.bank_statement_files ADD CONSTRAINT bank_statement_files_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_statement_files_document_id_fkey' AND conrelid = 'public.bank_statement_files'::regclass) THEN
    ALTER TABLE ONLY public.bank_statement_files ADD CONSTRAINT bank_statement_files_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.documents(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_statement_reminders_bank_account_id_fkey' AND conrelid = 'public.bank_statement_reminders'::regclass) THEN
    ALTER TABLE ONLY public.bank_statement_reminders ADD CONSTRAINT bank_statement_reminders_bank_account_id_fkey FOREIGN KEY (bank_account_id) REFERENCES public.company_bank_accounts(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_statement_reminders_company_id_fkey' AND conrelid = 'public.bank_statement_reminders'::regclass) THEN
    ALTER TABLE ONLY public.bank_statement_reminders ADD CONSTRAINT bank_statement_reminders_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'client_owner_invites_company_id_fkey' AND conrelid = 'public.client_owner_invites'::regclass) THEN
    ALTER TABLE ONLY public.client_owner_invites ADD CONSTRAINT client_owner_invites_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_doc_folders_company_id_fkey' AND conrelid = 'public.company_doc_folders'::regclass) THEN
    ALTER TABLE ONLY public.company_doc_folders ADD CONSTRAINT company_doc_folders_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_duty_items_company_id_fkey' AND conrelid = 'public.company_duty_items'::regclass) THEN
    ALTER TABLE ONLY public.company_duty_items ADD CONSTRAINT company_duty_items_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_duty_profile_company_id_fkey' AND conrelid = 'public.company_duty_profile'::regclass) THEN
    ALTER TABLE ONLY public.company_duty_profile ADD CONSTRAINT company_duty_profile_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_files_company_id_fkey' AND conrelid = 'public.company_files'::regclass) THEN
    ALTER TABLE ONLY public.company_files ADD CONSTRAINT company_files_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_krs_watch_company_id_fkey' AND conrelid = 'public.company_krs_watch'::regclass) THEN
    ALTER TABLE ONLY public.company_krs_watch ADD CONSTRAINT company_krs_watch_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_obligations_company_id_fkey' AND conrelid = 'public.company_obligations'::regclass) THEN
    ALTER TABLE ONLY public.company_obligations ADD CONSTRAINT company_obligations_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_registry_changes_company_id_fkey' AND conrelid = 'public.company_registry_changes'::regclass) THEN
    ALTER TABLE ONLY public.company_registry_changes ADD CONSTRAINT company_registry_changes_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_registry_state_company_id_fkey' AND conrelid = 'public.company_registry_state'::regclass) THEN
    ALTER TABLE ONLY public.company_registry_state ADD CONSTRAINT company_registry_state_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_tax_form_years_company_id_fkey' AND conrelid = 'public.company_tax_form_years'::regclass) THEN
    ALTER TABLE ONLY public.company_tax_form_years ADD CONSTRAINT company_tax_form_years_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'complaints_company_id_fkey' AND conrelid = 'public.complaints'::regclass) THEN
    ALTER TABLE ONLY public.complaints ADD CONSTRAINT complaints_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'complaints_invoice_id_fkey' AND conrelid = 'public.complaints'::regclass) THEN
    ALTER TABLE ONLY public.complaints ADD CONSTRAINT complaints_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.sales_invoices(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'complaints_service_order_id_fkey' AND conrelid = 'public.complaints'::regclass) THEN
    ALTER TABLE ONLY public.complaints ADD CONSTRAINT complaints_service_order_id_fkey FOREIGN KEY (service_order_id) REFERENCES public.service_orders(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'czuwanie_dismissed_company_id_fkey' AND conrelid = 'public.czuwanie_dismissed'::regclass) THEN
    ALTER TABLE ONLY public.czuwanie_dismissed ADD CONSTRAINT czuwanie_dismissed_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dashboard_layouts_user_id_fkey' AND conrelid = 'public.dashboard_layouts'::regclass) THEN
    ALTER TABLE ONLY public.dashboard_layouts ADD CONSTRAINT dashboard_layouts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'data_migration_files_company_id_fkey' AND conrelid = 'public.data_migration_files'::regclass) THEN
    ALTER TABLE ONLY public.data_migration_files ADD CONSTRAINT data_migration_files_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'data_migration_files_document_id_fkey' AND conrelid = 'public.data_migration_files'::regclass) THEN
    ALTER TABLE ONLY public.data_migration_files ADD CONSTRAINT data_migration_files_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.documents(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'data_migration_items_company_id_fkey' AND conrelid = 'public.data_migration_items'::regclass) THEN
    ALTER TABLE ONLY public.data_migration_items ADD CONSTRAINT data_migration_items_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'doc_reviews_company_id_fkey' AND conrelid = 'public.doc_reviews'::regclass) THEN
    ALTER TABLE ONLY public.doc_reviews ADD CONSTRAINT doc_reviews_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'documents_bundle_id_fkey' AND conrelid = 'public.documents'::regclass) THEN
    ALTER TABLE ONLY public.documents ADD CONSTRAINT documents_bundle_id_fkey FOREIGN KEY (bundle_id) REFERENCES public.documents(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'documents_company_contract_id_fkey' AND conrelid = 'public.documents'::regclass) THEN
    ALTER TABLE ONLY public.documents ADD CONSTRAINT documents_company_contract_id_fkey FOREIGN KEY (company_contract_id) REFERENCES public.company_contracts(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'domain_events_company_id_fkey' AND conrelid = 'public.domain_events'::regclass) THEN
    ALTER TABLE ONLY public.domain_events ADD CONSTRAINT domain_events_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'email_inbound_quarantine_company_id_fkey' AND conrelid = 'public.email_inbound_quarantine'::regclass) THEN
    ALTER TABLE ONLY public.email_inbound_quarantine ADD CONSTRAINT email_inbound_quarantine_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_sport_cards_company_id_fkey' AND conrelid = 'public.employee_sport_cards'::regclass) THEN
    ALTER TABLE ONLY public.employee_sport_cards ADD CONSTRAINT employee_sport_cards_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_sport_cards_employee_id_fkey' AND conrelid = 'public.employee_sport_cards'::regclass) THEN
    ALTER TABLE ONLY public.employee_sport_cards ADD CONSTRAINT employee_sport_cards_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_sport_cards_worker_id_fkey' AND conrelid = 'public.employee_sport_cards'::regclass) THEN
    ALTER TABLE ONLY public.employee_sport_cards ADD CONSTRAINT employee_sport_cards_worker_id_fkey FOREIGN KEY (worker_id) REFERENCES public.attendance_workers(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'equipment_rentals_company_id_fkey' AND conrelid = 'public.equipment_rentals'::regclass) THEN
    ALTER TABLE ONLY public.equipment_rentals ADD CONSTRAINT equipment_rentals_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'equipment_rentals_invoice_id_fkey' AND conrelid = 'public.equipment_rentals'::regclass) THEN
    ALTER TABLE ONLY public.equipment_rentals ADD CONSTRAINT equipment_rentals_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.sales_invoices(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fuel_card_transactions_card_id_fkey' AND conrelid = 'public.fuel_card_transactions'::regclass) THEN
    ALTER TABLE ONLY public.fuel_card_transactions ADD CONSTRAINT fuel_card_transactions_card_id_fkey FOREIGN KEY (card_id) REFERENCES public.fuel_cards(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fuel_card_transactions_company_id_fkey' AND conrelid = 'public.fuel_card_transactions'::regclass) THEN
    ALTER TABLE ONLY public.fuel_card_transactions ADD CONSTRAINT fuel_card_transactions_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fuel_card_transactions_event_id_fkey' AND conrelid = 'public.fuel_card_transactions'::regclass) THEN
    ALTER TABLE ONLY public.fuel_card_transactions ADD CONSTRAINT fuel_card_transactions_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.vehicle_events(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fuel_card_transactions_vehicle_id_fkey' AND conrelid = 'public.fuel_card_transactions'::regclass) THEN
    ALTER TABLE ONLY public.fuel_card_transactions ADD CONSTRAINT fuel_card_transactions_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fuel_cards_company_id_fkey' AND conrelid = 'public.fuel_cards'::regclass) THEN
    ALTER TABLE ONLY public.fuel_cards ADD CONSTRAINT fuel_cards_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fuel_cards_vehicle_id_fkey' AND conrelid = 'public.fuel_cards'::regclass) THEN
    ALTER TABLE ONLY public.fuel_cards ADD CONSTRAINT fuel_cards_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gl_entries_reversal_of_fkey' AND conrelid = 'public.gl_entries'::regclass) THEN
    ALTER TABLE ONLY public.gl_entries ADD CONSTRAINT gl_entries_reversal_of_fkey FOREIGN KEY (reversal_of) REFERENCES public.gl_entries(id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gl_jpk_files_company_id_fkey' AND conrelid = 'public.gl_jpk_files'::regclass) THEN
    ALTER TABLE ONLY public.gl_jpk_files ADD CONSTRAINT gl_jpk_files_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gl_periods_company_id_fkey' AND conrelid = 'public.gl_periods'::regclass) THEN
    ALTER TABLE ONLY public.gl_periods ADD CONSTRAINT gl_periods_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gl_posting_rules_company_id_fkey' AND conrelid = 'public.gl_posting_rules'::regclass) THEN
    ALTER TABLE ONLY public.gl_posting_rules ADD CONSTRAINT gl_posting_rules_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gl_prepayments_company_id_fkey' AND conrelid = 'public.gl_prepayments'::regclass) THEN
    ALTER TABLE ONLY public.gl_prepayments ADD CONSTRAINT gl_prepayments_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gl_statement_data_company_id_fkey' AND conrelid = 'public.gl_statement_data'::regclass) THEN
    ALTER TABLE ONLY public.gl_statement_data ADD CONSTRAINT gl_statement_data_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'job_time_entries_company_id_fkey' AND conrelid = 'public.job_time_entries'::regclass) THEN
    ALTER TABLE ONLY public.job_time_entries ADD CONSTRAINT job_time_entries_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'job_time_entries_invoice_id_fkey' AND conrelid = 'public.job_time_entries'::regclass) THEN
    ALTER TABLE ONLY public.job_time_entries ADD CONSTRAINT job_time_entries_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.sales_invoices(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'job_time_entries_project_id_fkey' AND conrelid = 'public.job_time_entries'::regclass) THEN
    ALTER TABLE ONLY public.job_time_entries ADD CONSTRAINT job_time_entries_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'job_time_entries_service_line_id_fkey' AND conrelid = 'public.job_time_entries'::regclass) THEN
    ALTER TABLE ONLY public.job_time_entries ADD CONSTRAINT job_time_entries_service_line_id_fkey FOREIGN KEY (service_line_id) REFERENCES public.service_order_lines(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'job_time_entries_service_order_id_fkey' AND conrelid = 'public.job_time_entries'::regclass) THEN
    ALTER TABLE ONLY public.job_time_entries ADD CONSTRAINT job_time_entries_service_order_id_fkey FOREIGN KEY (service_order_id) REFERENCES public.service_orders(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ksef_office_user_prefs_user_id_fkey' AND conrelid = 'public.ksef_office_user_prefs'::regclass) THEN
    ALTER TABLE ONLY public.ksef_office_user_prefs ADD CONSTRAINT ksef_office_user_prefs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ksef_permission_snapshots_company_id_fkey' AND conrelid = 'public.ksef_permission_snapshots'::regclass) THEN
    ALTER TABLE ONLY public.ksef_permission_snapshots ADD CONSTRAINT ksef_permission_snapshots_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mail_account_companies_account_id_fkey' AND conrelid = 'public.mail_account_companies'::regclass) THEN
    ALTER TABLE ONLY public.mail_account_companies ADD CONSTRAINT mail_account_companies_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.mail_accounts(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mail_account_companies_company_id_fkey' AND conrelid = 'public.mail_account_companies'::regclass) THEN
    ALTER TABLE ONLY public.mail_account_companies ADD CONSTRAINT mail_account_companies_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mail_contacts_user_id_fkey' AND conrelid = 'public.mail_contacts'::regclass) THEN
    ALTER TABLE ONLY public.mail_contacts ADD CONSTRAINT mail_contacts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mail_invitation_accounts_account_id_fkey' AND conrelid = 'public.mail_invitation_accounts'::regclass) THEN
    ALTER TABLE ONLY public.mail_invitation_accounts ADD CONSTRAINT mail_invitation_accounts_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.mail_accounts(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mail_invitation_accounts_invitation_id_fkey' AND conrelid = 'public.mail_invitation_accounts'::regclass) THEN
    ALTER TABLE ONLY public.mail_invitation_accounts ADD CONSTRAINT mail_invitation_accounts_invitation_id_fkey FOREIGN KEY (invitation_id) REFERENCES public.company_invitations(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mail_templates_company_id_fkey' AND conrelid = 'public.mail_templates'::regclass) THEN
    ALTER TABLE ONLY public.mail_templates ADD CONSTRAINT mail_templates_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mail_templates_user_id_fkey' AND conrelid = 'public.mail_templates'::regclass) THEN
    ALTER TABLE ONLY public.mail_templates ADD CONSTRAINT mail_templates_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mailing_contacts_company_id_fkey' AND conrelid = 'public.mailing_contacts'::regclass) THEN
    ALTER TABLE ONLY public.mailing_contacts ADD CONSTRAINT mailing_contacts_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mailing_messages_company_id_fkey' AND conrelid = 'public.mailing_messages'::regclass) THEN
    ALTER TABLE ONLY public.mailing_messages ADD CONSTRAINT mailing_messages_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mailing_messages_contact_id_fkey' AND conrelid = 'public.mailing_messages'::regclass) THEN
    ALTER TABLE ONLY public.mailing_messages ADD CONSTRAINT mailing_messages_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES public.mailing_contacts(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mailing_settings_account_id_fkey' AND conrelid = 'public.mailing_settings'::regclass) THEN
    ALTER TABLE ONLY public.mailing_settings ADD CONSTRAINT mailing_settings_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.mail_accounts(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mailing_settings_ask_template_id_fkey' AND conrelid = 'public.mailing_settings'::regclass) THEN
    ALTER TABLE ONLY public.mailing_settings ADD CONSTRAINT mailing_settings_ask_template_id_fkey FOREIGN KEY (ask_template_id) REFERENCES public.mailing_templates(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mailing_settings_company_id_fkey' AND conrelid = 'public.mailing_settings'::regclass) THEN
    ALTER TABLE ONLY public.mailing_settings ADD CONSTRAINT mailing_settings_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mailing_settings_offer_template_id_fkey' AND conrelid = 'public.mailing_settings'::regclass) THEN
    ALTER TABLE ONLY public.mailing_settings ADD CONSTRAINT mailing_settings_offer_template_id_fkey FOREIGN KEY (offer_template_id) REFERENCES public.mailing_templates(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mailing_templates_company_id_fkey' AND conrelid = 'public.mailing_templates'::regclass) THEN
    ALTER TABLE ONLY public.mailing_templates ADD CONSTRAINT mailing_templates_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mf_submissions_user_id_fkey' AND conrelid = 'public.mf_submissions'::regclass) THEN
    ALTER TABLE ONLY public.mf_submissions ADD CONSTRAINT mf_submissions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_company_addons_company_id_fkey' AND conrelid = 'public.misk_company_addons'::regclass) THEN
    ALTER TABLE ONLY public.misk_company_addons ADD CONSTRAINT misk_company_addons_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_company_package_history_company_id_fkey' AND conrelid = 'public.misk_company_package_history'::regclass) THEN
    ALTER TABLE ONLY public.misk_company_package_history ADD CONSTRAINT misk_company_package_history_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_company_packages_company_id_fkey' AND conrelid = 'public.misk_company_packages'::regclass) THEN
    ALTER TABLE ONLY public.misk_company_packages ADD CONSTRAINT misk_company_packages_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_company_packages_package_code_fkey' AND conrelid = 'public.misk_company_packages'::regclass) THEN
    ALTER TABLE ONLY public.misk_company_packages ADD CONSTRAINT misk_company_packages_package_code_fkey FOREIGN KEY (package_code) REFERENCES public.misk_packages(code);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_company_promotions_company_id_fkey' AND conrelid = 'public.misk_company_promotions'::regclass) THEN
    ALTER TABLE ONLY public.misk_company_promotions ADD CONSTRAINT misk_company_promotions_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_jobs_company_id_fkey' AND conrelid = 'public.misk_jobs'::regclass) THEN
    ALTER TABLE ONLY public.misk_jobs ADD CONSTRAINT misk_jobs_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_office_promotions_company_id_fkey' AND conrelid = 'public.misk_office_promotions'::regclass) THEN
    ALTER TABLE ONLY public.misk_office_promotions ADD CONSTRAINT misk_office_promotions_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_outside_accounting_invoices_company_id_fkey' AND conrelid = 'public.misk_outside_accounting_invoices'::regclass) THEN
    ALTER TABLE ONLY public.misk_outside_accounting_invoices ADD CONSTRAINT misk_outside_accounting_invoices_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_outside_accounting_invoices_purchase_id_fkey' AND conrelid = 'public.misk_outside_accounting_invoices'::regclass) THEN
    ALTER TABLE ONLY public.misk_outside_accounting_invoices ADD CONSTRAINT misk_outside_accounting_invoices_purchase_id_fkey FOREIGN KEY (purchase_id) REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_outside_accounting_invoices_seller_office_id_fkey' AND conrelid = 'public.misk_outside_accounting_invoices'::regclass) THEN
    ALTER TABLE ONLY public.misk_outside_accounting_invoices ADD CONSTRAINT misk_outside_accounting_invoices_seller_office_id_fkey FOREIGN KEY (seller_office_id) REFERENCES public.companies(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_package_invoices_company_id_fkey' AND conrelid = 'public.misk_package_invoices'::regclass) THEN
    ALTER TABLE ONLY public.misk_package_invoices ADD CONSTRAINT misk_package_invoices_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_package_invoices_invoice_id_fkey' AND conrelid = 'public.misk_package_invoices'::regclass) THEN
    ALTER TABLE ONLY public.misk_package_invoices ADD CONSTRAINT misk_package_invoices_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.sales_invoices(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_package_prices_package_code_fkey' AND conrelid = 'public.misk_package_prices'::regclass) THEN
    ALTER TABLE ONLY public.misk_package_prices ADD CONSTRAINT misk_package_prices_package_code_fkey FOREIGN KEY (package_code) REFERENCES public.misk_packages(code) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_sent_mail_company_id_fkey' AND conrelid = 'public.misk_sent_mail'::regclass) THEN
    ALTER TABLE ONLY public.misk_sent_mail ADD CONSTRAINT misk_sent_mail_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_sent_mail_user_id_fkey' AND conrelid = 'public.misk_sent_mail'::regclass) THEN
    ALTER TABLE ONLY public.misk_sent_mail ADD CONSTRAINT misk_sent_mail_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'misk_service_operators_user_id_fkey' AND conrelid = 'public.misk_service_operators'::regclass) THEN
    ALTER TABLE ONLY public.misk_service_operators ADD CONSTRAINT misk_service_operators_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'miska_pending_writes_user_id_fkey' AND conrelid = 'public.miska_pending_writes'::regclass) THEN
    ALTER TABLE ONLY public.miska_pending_writes ADD CONSTRAINT miska_pending_writes_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'missing_requests_company_id_fkey' AND conrelid = 'public.missing_requests'::regclass) THEN
    ALTER TABLE ONLY public.missing_requests ADD CONSTRAINT missing_requests_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'module_requests_company_id_fkey' AND conrelid = 'public.module_requests'::regclass) THEN
    ALTER TABLE ONLY public.module_requests ADD CONSTRAINT module_requests_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'module_requests_decided_by_fkey' AND conrelid = 'public.module_requests'::regclass) THEN
    ALTER TABLE ONLY public.module_requests ADD CONSTRAINT module_requests_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES public.users(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'module_requests_user_id_fkey' AND conrelid = 'public.module_requests'::regclass) THEN
    ALTER TABLE ONLY public.module_requests ADD CONSTRAINT module_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'nonconformities_company_id_fkey' AND conrelid = 'public.nonconformities'::regclass) THEN
    ALTER TABLE ONLY public.nonconformities ADD CONSTRAINT nonconformities_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'nonconformities_product_unit_id_fkey' AND conrelid = 'public.nonconformities'::regclass) THEN
    ALTER TABLE ONLY public.nonconformities ADD CONSTRAINT nonconformities_product_unit_id_fkey FOREIGN KEY (product_unit_id) REFERENCES public.product_units(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'nonconformities_project_id_fkey' AND conrelid = 'public.nonconformities'::regclass) THEN
    ALTER TABLE ONLY public.nonconformities ADD CONSTRAINT nonconformities_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'nonconformities_purchase_order_id_fkey' AND conrelid = 'public.nonconformities'::regclass) THEN
    ALTER TABLE ONLY public.nonconformities ADD CONSTRAINT nonconformities_purchase_order_id_fkey FOREIGN KEY (purchase_order_id) REFERENCES public.purchase_orders(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'obligation_alerts_company_id_fkey' AND conrelid = 'public.obligation_alerts'::regclass) THEN
    ALTER TABLE ONLY public.obligation_alerts ADD CONSTRAINT obligation_alerts_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'obligation_alerts_obligation_id_fkey' AND conrelid = 'public.obligation_alerts'::regclass) THEN
    ALTER TABLE ONLY public.obligation_alerts ADD CONSTRAINT obligation_alerts_obligation_id_fkey FOREIGN KEY (obligation_id) REFERENCES public.company_obligations(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_broadcast_targets_broadcast_id_fkey' AND conrelid = 'public.office_broadcast_targets'::regclass) THEN
    ALTER TABLE ONLY public.office_broadcast_targets ADD CONSTRAINT office_broadcast_targets_broadcast_id_fkey FOREIGN KEY (broadcast_id) REFERENCES public.office_broadcasts(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_broadcast_targets_company_id_fkey' AND conrelid = 'public.office_broadcast_targets'::regclass) THEN
    ALTER TABLE ONLY public.office_broadcast_targets ADD CONSTRAINT office_broadcast_targets_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_broadcast_targets_thread_id_fkey' AND conrelid = 'public.office_broadcast_targets'::regclass) THEN
    ALTER TABLE ONLY public.office_broadcast_targets ADD CONSTRAINT office_broadcast_targets_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.message_threads(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_invoice_specs_company_id_fkey' AND conrelid = 'public.office_invoice_specs'::regclass) THEN
    ALTER TABLE ONLY public.office_invoice_specs ADD CONSTRAINT office_invoice_specs_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_invoice_specs_invoice_id_fkey' AND conrelid = 'public.office_invoice_specs'::regclass) THEN
    ALTER TABLE ONLY public.office_invoice_specs ADD CONSTRAINT office_invoice_specs_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.sales_invoices(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_invoice_specs_recurring_id_fkey' AND conrelid = 'public.office_invoice_specs'::regclass) THEN
    ALTER TABLE ONLY public.office_invoice_specs ADD CONSTRAINT office_invoice_specs_recurring_id_fkey FOREIGN KEY (recurring_id) REFERENCES public.recurring_invoices(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_price_versions_company_id_fkey' AND conrelid = 'public.office_price_versions'::regclass) THEN
    ALTER TABLE ONLY public.office_price_versions ADD CONSTRAINT office_price_versions_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_price_versions_recurring_id_fkey' AND conrelid = 'public.office_price_versions'::regclass) THEN
    ALTER TABLE ONLY public.office_price_versions ADD CONSTRAINT office_price_versions_recurring_id_fkey FOREIGN KEY (recurring_id) REFERENCES public.recurring_invoices(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_tasks_company_id_fkey' AND conrelid = 'public.office_tasks'::regclass) THEN
    ALTER TABLE ONLY public.office_tasks ADD CONSTRAINT office_tasks_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_time_approvals_approved_by_fkey' AND conrelid = 'public.office_time_approvals'::regclass) THEN
    ALTER TABLE ONLY public.office_time_approvals ADD CONSTRAINT office_time_approvals_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES public.users(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_time_approvals_company_id_fkey' AND conrelid = 'public.office_time_approvals'::regclass) THEN
    ALTER TABLE ONLY public.office_time_approvals ADD CONSTRAINT office_time_approvals_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_time_approvals_office_id_fkey' AND conrelid = 'public.office_time_approvals'::regclass) THEN
    ALTER TABLE ONLY public.office_time_approvals ADD CONSTRAINT office_time_approvals_office_id_fkey FOREIGN KEY (office_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_time_segments_company_id_fkey' AND conrelid = 'public.office_time_segments'::regclass) THEN
    ALTER TABLE ONLY public.office_time_segments ADD CONSTRAINT office_time_segments_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_time_segments_user_id_fkey' AND conrelid = 'public.office_time_segments'::regclass) THEN
    ALTER TABLE ONLY public.office_time_segments ADD CONSTRAINT office_time_segments_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payu_reports_company_id_fkey' AND conrelid = 'public.payu_reports'::regclass) THEN
    ALTER TABLE ONLY public.payu_reports ADD CONSTRAINT payu_reports_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payu_settings_company_id_fkey' AND conrelid = 'public.payu_settings'::regclass) THEN
    ALTER TABLE ONLY public.payu_settings ADD CONSTRAINT payu_settings_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payu_transactions_bank_transaction_id_fkey' AND conrelid = 'public.payu_transactions'::regclass) THEN
    ALTER TABLE ONLY public.payu_transactions ADD CONSTRAINT payu_transactions_bank_transaction_id_fkey FOREIGN KEY (bank_transaction_id) REFERENCES public.bank_transactions(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payu_transactions_company_id_fkey' AND conrelid = 'public.payu_transactions'::regclass) THEN
    ALTER TABLE ONLY public.payu_transactions ADD CONSTRAINT payu_transactions_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payu_transactions_payment_id_fkey' AND conrelid = 'public.payu_transactions'::regclass) THEN
    ALTER TABLE ONLY public.payu_transactions ADD CONSTRAINT payu_transactions_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.sales_invoice_payments(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payu_transactions_report_id_fkey' AND conrelid = 'public.payu_transactions'::regclass) THEN
    ALTER TABLE ONLY public.payu_transactions ADD CONSTRAINT payu_transactions_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.payu_reports(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'policy_reminder_outbox_company_id_fkey' AND conrelid = 'public.policy_reminder_outbox'::regclass) THEN
    ALTER TABLE ONLY public.policy_reminder_outbox ADD CONSTRAINT policy_reminder_outbox_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'policy_reminder_outbox_policy_id_fkey' AND conrelid = 'public.policy_reminder_outbox'::regclass) THEN
    ALTER TABLE ONLY public.policy_reminder_outbox ADD CONSTRAINT policy_reminder_outbox_policy_id_fkey FOREIGN KEY (policy_id) REFERENCES public.insurance_policies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_unit_materials_company_id_fkey' AND conrelid = 'public.product_unit_materials'::regclass) THEN
    ALTER TABLE ONLY public.product_unit_materials ADD CONSTRAINT product_unit_materials_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_unit_materials_purchase_invoice_id_fkey' AND conrelid = 'public.product_unit_materials'::regclass) THEN
    ALTER TABLE ONLY public.product_unit_materials ADD CONSTRAINT product_unit_materials_purchase_invoice_id_fkey FOREIGN KEY (purchase_invoice_id) REFERENCES public.ksef_imported_invoices(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_unit_materials_unit_id_fkey' AND conrelid = 'public.product_unit_materials'::regclass) THEN
    ALTER TABLE ONLY public.product_unit_materials ADD CONSTRAINT product_unit_materials_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES public.product_units(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_unit_steps_company_id_fkey' AND conrelid = 'public.product_unit_steps'::regclass) THEN
    ALTER TABLE ONLY public.product_unit_steps ADD CONSTRAINT product_unit_steps_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_unit_steps_unit_id_fkey' AND conrelid = 'public.product_unit_steps'::regclass) THEN
    ALTER TABLE ONLY public.product_unit_steps ADD CONSTRAINT product_unit_steps_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES public.product_units(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_units_company_id_fkey' AND conrelid = 'public.product_units'::regclass) THEN
    ALTER TABLE ONLY public.product_units ADD CONSTRAINT product_units_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_units_product_id_fkey' AND conrelid = 'public.product_units'::regclass) THEN
    ALTER TABLE ONLY public.product_units ADD CONSTRAINT product_units_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.invoice_products(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_units_project_id_fkey' AND conrelid = 'public.product_units'::regclass) THEN
    ALTER TABLE ONLY public.product_units ADD CONSTRAINT product_units_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_service_costs_company_id_fkey' AND conrelid = 'public.project_service_costs'::regclass) THEN
    ALTER TABLE ONLY public.project_service_costs ADD CONSTRAINT project_service_costs_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_service_costs_service_id_fkey' AND conrelid = 'public.project_service_costs'::regclass) THEN
    ALTER TABLE ONLY public.project_service_costs ADD CONSTRAINT project_service_costs_service_id_fkey FOREIGN KEY (service_id) REFERENCES public.project_services(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_service_invoices_company_id_fkey' AND conrelid = 'public.project_service_invoices'::regclass) THEN
    ALTER TABLE ONLY public.project_service_invoices ADD CONSTRAINT project_service_invoices_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_service_invoices_invoice_id_fkey' AND conrelid = 'public.project_service_invoices'::regclass) THEN
    ALTER TABLE ONLY public.project_service_invoices ADD CONSTRAINT project_service_invoices_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_service_invoices_service_id_fkey' AND conrelid = 'public.project_service_invoices'::regclass) THEN
    ALTER TABLE ONLY public.project_service_invoices ADD CONSTRAINT project_service_invoices_service_id_fkey FOREIGN KEY (service_id) REFERENCES public.project_services(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_service_secrets_company_id_fkey' AND conrelid = 'public.project_service_secrets'::regclass) THEN
    ALTER TABLE ONLY public.project_service_secrets ADD CONSTRAINT project_service_secrets_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_service_secrets_service_id_fkey' AND conrelid = 'public.project_service_secrets'::regclass) THEN
    ALTER TABLE ONLY public.project_service_secrets ADD CONSTRAINT project_service_secrets_service_id_fkey FOREIGN KEY (service_id) REFERENCES public.project_services(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_services_company_id_fkey' AND conrelid = 'public.project_services'::regclass) THEN
    ALTER TABLE ONLY public.project_services ADD CONSTRAINT project_services_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_services_project_id_fkey' AND conrelid = 'public.project_services'::regclass) THEN
    ALTER TABLE ONLY public.project_services ADD CONSTRAINT project_services_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'projects_parent_id_fkey' AND conrelid = 'public.projects'::regclass) THEN
    ALTER TABLE ONLY public.projects ADD CONSTRAINT projects_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.projects(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_order_settings_company_id_fkey' AND conrelid = 'public.purchase_order_settings'::regclass) THEN
    ALTER TABLE ONLY public.purchase_order_settings ADD CONSTRAINT purchase_order_settings_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_orders_company_id_fkey' AND conrelid = 'public.purchase_orders'::regclass) THEN
    ALTER TABLE ONLY public.purchase_orders ADD CONSTRAINT purchase_orders_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_orders_delivery_note_id_fkey' AND conrelid = 'public.purchase_orders'::regclass) THEN
    ALTER TABLE ONLY public.purchase_orders ADD CONSTRAINT purchase_orders_delivery_note_id_fkey FOREIGN KEY (delivery_note_id) REFERENCES public.received_delivery_notes(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_orders_invoice_id_fkey' AND conrelid = 'public.purchase_orders'::regclass) THEN
    ALTER TABLE ONLY public.purchase_orders ADD CONSTRAINT purchase_orders_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.ksef_imported_invoices(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_orders_project_id_fkey' AND conrelid = 'public.purchase_orders'::regclass) THEN
    ALTER TABLE ONLY public.purchase_orders ADD CONSTRAINT purchase_orders_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recipe_sales_company_id_fkey' AND conrelid = 'public.recipe_sales'::regclass) THEN
    ALTER TABLE ONLY public.recipe_sales ADD CONSTRAINT recipe_sales_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recipes_company_id_fkey' AND conrelid = 'public.recipes'::regclass) THEN
    ALTER TABLE ONLY public.recipes ADD CONSTRAINT recipes_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recurring_invoice_periods_company_id_fkey' AND conrelid = 'public.recurring_invoice_periods'::regclass) THEN
    ALTER TABLE ONLY public.recurring_invoice_periods ADD CONSTRAINT recurring_invoice_periods_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recurring_invoice_periods_invoice_id_fkey' AND conrelid = 'public.recurring_invoice_periods'::regclass) THEN
    ALTER TABLE ONLY public.recurring_invoice_periods ADD CONSTRAINT recurring_invoice_periods_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.sales_invoices(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recurring_invoice_periods_recurring_id_fkey' AND conrelid = 'public.recurring_invoice_periods'::regclass) THEN
    ALTER TABLE ONLY public.recurring_invoice_periods ADD CONSTRAINT recurring_invoice_periods_recurring_id_fkey FOREIGN KEY (recurring_id) REFERENCES public.recurring_invoices(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'related_party_alerts_company_id_fkey' AND conrelid = 'public.related_party_alerts'::regclass) THEN
    ALTER TABLE ONLY public.related_party_alerts ADD CONSTRAINT related_party_alerts_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'related_party_checks_company_id_fkey' AND conrelid = 'public.related_party_checks'::regclass) THEN
    ALTER TABLE ONLY public.related_party_checks ADD CONSTRAINT related_party_checks_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'related_party_state_company_id_fkey' AND conrelid = 'public.related_party_state'::regclass) THEN
    ALTER TABLE ONLY public.related_party_state ADD CONSTRAINT related_party_state_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rental_equipment_company_id_fkey' AND conrelid = 'public.rental_equipment'::regclass) THEN
    ALTER TABLE ONLY public.rental_equipment ADD CONSTRAINT rental_equipment_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rental_months_company_id_fkey' AND conrelid = 'public.rental_months'::regclass) THEN
    ALTER TABLE ONLY public.rental_months ADD CONSTRAINT rental_months_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rental_months_invoice_id_fkey' AND conrelid = 'public.rental_months'::regclass) THEN
    ALTER TABLE ONLY public.rental_months ADD CONSTRAINT rental_months_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.sales_invoices(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rental_months_tenancy_id_fkey' AND conrelid = 'public.rental_months'::regclass) THEN
    ALTER TABLE ONLY public.rental_months ADD CONSTRAINT rental_months_tenancy_id_fkey FOREIGN KEY (tenancy_id) REFERENCES public.rental_tenancies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rental_premises_company_id_fkey' AND conrelid = 'public.rental_premises'::regclass) THEN
    ALTER TABLE ONLY public.rental_premises ADD CONSTRAINT rental_premises_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rental_tenancies_company_id_fkey' AND conrelid = 'public.rental_tenancies'::regclass) THEN
    ALTER TABLE ONLY public.rental_tenancies ADD CONSTRAINT rental_tenancies_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rental_tenancies_premises_id_fkey' AND conrelid = 'public.rental_tenancies'::regclass) THEN
    ALTER TABLE ONLY public.rental_tenancies ADD CONSTRAINT rental_tenancies_premises_id_fkey FOREIGN KEY (premises_id) REFERENCES public.rental_premises(id);
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_order_lines_company_id_fkey' AND conrelid = 'public.service_order_lines'::regclass) THEN
    ALTER TABLE ONLY public.service_order_lines ADD CONSTRAINT service_order_lines_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_order_lines_item_id_fkey' AND conrelid = 'public.service_order_lines'::regclass) THEN
    ALTER TABLE ONLY public.service_order_lines ADD CONSTRAINT service_order_lines_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.warehouse_items(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_order_lines_move_id_fkey' AND conrelid = 'public.service_order_lines'::regclass) THEN
    ALTER TABLE ONLY public.service_order_lines ADD CONSTRAINT service_order_lines_move_id_fkey FOREIGN KEY (move_id) REFERENCES public.warehouse_moves(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_order_lines_order_id_fkey' AND conrelid = 'public.service_order_lines'::regclass) THEN
    ALTER TABLE ONLY public.service_order_lines ADD CONSTRAINT service_order_lines_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.service_orders(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_orders_company_id_fkey' AND conrelid = 'public.service_orders'::regclass) THEN
    ALTER TABLE ONLY public.service_orders ADD CONSTRAINT service_orders_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_orders_invoice_id_fkey' AND conrelid = 'public.service_orders'::regclass) THEN
    ALTER TABLE ONLY public.service_orders ADD CONSTRAINT service_orders_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.sales_invoices(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_pass_types_company_id_fkey' AND conrelid = 'public.service_pass_types'::regclass) THEN
    ALTER TABLE ONLY public.service_pass_types ADD CONSTRAINT service_pass_types_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_passes_company_id_fkey' AND conrelid = 'public.service_passes'::regclass) THEN
    ALTER TABLE ONLY public.service_passes ADD CONSTRAINT service_passes_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_passes_invoice_id_fkey' AND conrelid = 'public.service_passes'::regclass) THEN
    ALTER TABLE ONLY public.service_passes ADD CONSTRAINT service_passes_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.sales_invoices(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_passes_type_id_fkey' AND conrelid = 'public.service_passes'::regclass) THEN
    ALTER TABLE ONLY public.service_passes ADD CONSTRAINT service_passes_type_id_fkey FOREIGN KEY (type_id) REFERENCES public.service_pass_types(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'signup_sources_known_referrer_id_fkey' AND conrelid = 'public.signup_sources'::regclass) THEN
    ALTER TABLE ONLY public.signup_sources ADD CONSTRAINT signup_sources_known_referrer_id_fkey FOREIGN KEY (known_referrer_id) REFERENCES public.users(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'signup_sources_user_id_fkey' AND conrelid = 'public.signup_sources'::regclass) THEN
    ALTER TABLE ONLY public.signup_sources ADD CONSTRAINT signup_sources_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'site_protocols_ksef_invoice_id_fkey' AND conrelid = 'public.site_protocols'::regclass) THEN
    ALTER TABLE ONLY public.site_protocols ADD CONSTRAINT site_protocols_ksef_invoice_id_fkey FOREIGN KEY (ksef_invoice_id) REFERENCES public.ksef_imported_invoices(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'site_worker_assignments_custom_role_id_fkey' AND conrelid = 'public.site_worker_assignments'::regclass) THEN
    ALTER TABLE ONLY public.site_worker_assignments ADD CONSTRAINT site_worker_assignments_custom_role_id_fkey FOREIGN KEY (custom_role_id) REFERENCES public.company_custom_roles(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tax_form_reviews_company_id_fkey' AND conrelid = 'public.tax_form_reviews'::regclass) THEN
    ALTER TABLE ONLY public.tax_form_reviews ADD CONSTRAINT tax_form_reviews_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_feature_prefs_user_id_fkey' AND conrelid = 'public.user_feature_prefs'::regclass) THEN
    ALTER TABLE ONLY public.user_feature_prefs ADD CONSTRAINT user_feature_prefs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_nav_daily_company_id_fkey' AND conrelid = 'public.user_nav_daily'::regclass) THEN
    ALTER TABLE ONLY public.user_nav_daily ADD CONSTRAINT user_nav_daily_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_nav_daily_user_id_fkey' AND conrelid = 'public.user_nav_daily'::regclass) THEN
    ALTER TABLE ONLY public.user_nav_daily ADD CONSTRAINT user_nav_daily_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_passkeys_user_id_fkey' AND conrelid = 'public.user_passkeys'::regclass) THEN
    ALTER TABLE ONLY public.user_passkeys ADD CONSTRAINT user_passkeys_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_wa_default_company_id_fkey' AND conrelid = 'public.users'::regclass) THEN
    ALTER TABLE ONLY public.users ADD CONSTRAINT users_wa_default_company_id_fkey FOREIGN KEY (wa_default_company_id) REFERENCES public.companies(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vat_bad_debts_approved_by_fkey' AND conrelid = 'public.vat_bad_debts'::regclass) THEN
    ALTER TABLE ONLY public.vat_bad_debts ADD CONSTRAINT vat_bad_debts_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES public.users(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vat_bad_debts_company_id_fkey' AND conrelid = 'public.vat_bad_debts'::regclass) THEN
    ALTER TABLE ONLY public.vat_bad_debts ADD CONSTRAINT vat_bad_debts_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vehicle_history_entries_company_id_fkey' AND conrelid = 'public.vehicle_history_entries'::regclass) THEN
    ALTER TABLE ONLY public.vehicle_history_entries ADD CONSTRAINT vehicle_history_entries_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vehicle_history_entries_vehicle_id_fkey' AND conrelid = 'public.vehicle_history_entries'::regclass) THEN
    ALTER TABLE ONLY public.vehicle_history_entries ADD CONSTRAINT vehicle_history_entries_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.vehicle_history_vehicles(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vehicle_history_entries_worker_id_fkey' AND conrelid = 'public.vehicle_history_entries'::regclass) THEN
    ALTER TABLE ONLY public.vehicle_history_entries ADD CONSTRAINT vehicle_history_entries_worker_id_fkey FOREIGN KEY (worker_id) REFERENCES public.vehicle_history_workers(id) ON DELETE SET NULL;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vehicle_history_photos_company_id_fkey' AND conrelid = 'public.vehicle_history_photos'::regclass) THEN
    ALTER TABLE ONLY public.vehicle_history_photos ADD CONSTRAINT vehicle_history_photos_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vehicle_history_photos_entry_id_fkey' AND conrelid = 'public.vehicle_history_photos'::regclass) THEN
    ALTER TABLE ONLY public.vehicle_history_photos ADD CONSTRAINT vehicle_history_photos_entry_id_fkey FOREIGN KEY (entry_id) REFERENCES public.vehicle_history_entries(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vehicle_history_vehicles_company_id_fkey' AND conrelid = 'public.vehicle_history_vehicles'::regclass) THEN
    ALTER TABLE ONLY public.vehicle_history_vehicles ADD CONSTRAINT vehicle_history_vehicles_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vehicle_history_workers_company_id_fkey' AND conrelid = 'public.vehicle_history_workers'::regclass) THEN
    ALTER TABLE ONLY public.vehicle_history_workers ADD CONSTRAINT vehicle_history_workers_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  END IF;
END $c$;
ALTER TABLE public.ksef_error_logs DROP CONSTRAINT IF EXISTS ksef_error_logs_user_id_fkey;
ALTER TABLE ONLY public.ksef_error_logs
    ADD CONSTRAINT ksef_error_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.tax_obligation_payments DROP CONSTRAINT IF EXISTS tax_obligation_payments_bank_transaction_id_fkey;
ALTER TABLE ONLY public.tax_obligation_payments
    ADD CONSTRAINT tax_obligation_payments_bank_transaction_id_fkey FOREIGN KEY (bank_transaction_id) REFERENCES public.bank_transactions(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE public.tax_obligation_payments DROP CONSTRAINT IF EXISTS tax_obligation_payments_obligation_id_fkey;
ALTER TABLE ONLY public.tax_obligation_payments
    ADD CONSTRAINT tax_obligation_payments_obligation_id_fkey FOREIGN KEY (obligation_id) REFERENCES public.tax_obligations(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED;

-- ===== Wyzwalacze =====
CREATE OR REPLACE TRIGGER accounting_ai_instruction_events_append_only BEFORE DELETE OR UPDATE ON public.accounting_ai_instruction_events FOR EACH ROW EXECUTE FUNCTION public.accounting_decisions_append_only();
CREATE OR REPLACE TRIGGER accounting_ai_instruction_events_check BEFORE INSERT ON public.accounting_ai_instruction_events FOR EACH ROW EXECUTE FUNCTION public.accounting_ai_instruction_events_check();
CREATE OR REPLACE TRIGGER accounting_ai_instructions_append_only BEFORE DELETE OR UPDATE ON public.accounting_ai_instructions FOR EACH ROW EXECUTE FUNCTION public.accounting_decisions_append_only();
CREATE OR REPLACE TRIGGER accounting_ai_instructions_version BEFORE INSERT ON public.accounting_ai_instructions FOR EACH ROW EXECUTE FUNCTION public.accounting_ai_instructions_version();
CREATE OR REPLACE TRIGGER accounting_conflict_events_append_only BEFORE DELETE OR UPDATE ON public.accounting_conflict_events FOR EACH ROW EXECUTE FUNCTION public.accounting_decisions_append_only();
CREATE OR REPLACE TRIGGER accounting_conflict_events_check BEFORE INSERT ON public.accounting_conflict_events FOR EACH ROW EXECUTE FUNCTION public.accounting_conflict_events_check();
CREATE OR REPLACE TRIGGER accounting_decision_outcomes_append_only BEFORE DELETE OR UPDATE ON public.accounting_decision_outcomes FOR EACH ROW EXECUTE FUNCTION public.accounting_decisions_append_only();
CREATE OR REPLACE TRIGGER accounting_decision_outcomes_before_insert BEFORE INSERT ON public.accounting_decision_outcomes FOR EACH ROW EXECUTE FUNCTION public.accounting_decision_outcomes_before_insert();
CREATE OR REPLACE TRIGGER accounting_decisions_append_only BEFORE DELETE OR UPDATE ON public.accounting_decisions FOR EACH ROW EXECUTE FUNCTION public.accounting_decisions_append_only();
CREATE OR REPLACE TRIGGER accounting_decisions_before_insert BEFORE INSERT ON public.accounting_decisions FOR EACH ROW EXECUTE FUNCTION public.accounting_decisions_before_insert();
CREATE OR REPLACE TRIGGER accounting_eval_runs_append_only BEFORE DELETE OR UPDATE ON public.accounting_eval_runs FOR EACH ROW EXECUTE FUNCTION public.accounting_decisions_append_only();
CREATE OR REPLACE TRIGGER accounting_intel_access_log_append_only BEFORE DELETE OR UPDATE ON public.accounting_intel_access_log FOR EACH ROW EXECUTE FUNCTION public.accounting_decisions_append_only();
CREATE OR REPLACE TRIGGER accounting_knowledge_events_append_only BEFORE DELETE OR UPDATE ON public.accounting_knowledge_events FOR EACH ROW EXECUTE FUNCTION public.accounting_decisions_append_only();
CREATE OR REPLACE TRIGGER accounting_knowledge_guard BEFORE INSERT OR DELETE OR UPDATE ON public.accounting_knowledge FOR EACH ROW EXECUTE FUNCTION public.accounting_knowledge_guard();
CREATE OR REPLACE TRIGGER accounting_knowledge_transition BEFORE INSERT ON public.accounting_knowledge_events FOR EACH ROW EXECUTE FUNCTION public.accounting_knowledge_transition();
CREATE OR REPLACE TRIGGER accounting_law_reviews_guard BEFORE INSERT OR UPDATE ON public.accounting_law_reviews FOR EACH ROW EXECUTE FUNCTION public.accounting_law_reviews_guard();
CREATE OR REPLACE TRIGGER accounting_reference_cases_guard BEFORE DELETE OR UPDATE ON public.accounting_reference_cases FOR EACH ROW EXECUTE FUNCTION public.accounting_reference_cases_guard();
CREATE OR REPLACE TRIGGER company_users_share_cascade AFTER DELETE OR UPDATE OF role, shared_by, user_id, company_id ON public.company_users FOR EACH ROW EXECUTE FUNCTION public.misk_company_users_share_cascade();
CREATE OR REPLACE TRIGGER projects_check_parent BEFORE INSERT OR UPDATE OF parent_id, company_id ON public.projects FOR EACH ROW EXECUTE FUNCTION public.projects_check_parent();
CREATE OR REPLACE TRIGGER ryczalt_related_party_log AFTER INSERT OR DELETE OR UPDATE ON public.ryczalt_related_parties FOR EACH ROW EXECUTE FUNCTION public.ryczalt_related_party_log();
CREATE OR REPLACE TRIGGER trg_companies_delete_guard BEFORE DELETE ON public.companies FOR EACH ROW EXECUTE FUNCTION public.misk_companies_delete_guard();
CREATE OR REPLACE TRIGGER trg_companies_truncate_guard BEFORE TRUNCATE ON public.companies FOR EACH STATEMENT EXECUTE FUNCTION public.misk_companies_truncate_guard();
CREATE OR REPLACE TRIGGER trg_company_activity_log_guard BEFORE DELETE OR UPDATE ON public.company_activity_log FOR EACH ROW EXECUTE FUNCTION public.company_activity_log_guard();
CREATE OR REPLACE TRIGGER trg_company_activity_log_truncate BEFORE TRUNCATE ON public.company_activity_log FOR EACH STATEMENT EXECUTE FUNCTION public.company_activity_log_truncate_guard();
CREATE OR REPLACE TRIGGER trg_company_admin_events_guard BEFORE DELETE OR UPDATE ON public.company_admin_events FOR EACH ROW EXECUTE FUNCTION public.company_admin_events_guard();
CREATE OR REPLACE TRIGGER trg_company_admin_events_truncate BEFORE TRUNCATE ON public.company_admin_events FOR EACH STATEMENT EXECUTE FUNCTION public.company_admin_events_guard();
CREATE OR REPLACE TRIGGER trg_fixed_assets_undo_guard BEFORE DELETE OR UPDATE ON public.fixed_assets FOR EACH ROW EXECUTE FUNCTION public.fixed_assets_undo_guard();
CREATE OR REPLACE TRIGGER trg_gl_audit AFTER INSERT OR DELETE OR UPDATE ON public.cit_adjustments FOR EACH ROW EXECUTE FUNCTION public.gl_audit_capture();
CREATE OR REPLACE TRIGGER trg_gl_audit AFTER INSERT OR DELETE OR UPDATE ON public.cit_settings FOR EACH ROW EXECUTE FUNCTION public.gl_audit_capture();
CREATE OR REPLACE TRIGGER trg_gl_audit AFTER INSERT OR DELETE OR UPDATE ON public.fixed_asset_changes FOR EACH ROW EXECUTE FUNCTION public.gl_audit_capture();
CREATE OR REPLACE TRIGGER trg_gl_audit AFTER INSERT OR DELETE OR UPDATE ON public.fixed_assets FOR EACH ROW EXECUTE FUNCTION public.gl_audit_capture();
CREATE OR REPLACE TRIGGER trg_gl_audit AFTER INSERT OR DELETE OR UPDATE ON public.gl_accounts FOR EACH ROW EXECUTE FUNCTION public.gl_audit_capture();
CREATE OR REPLACE TRIGGER trg_gl_audit AFTER INSERT OR DELETE OR UPDATE ON public.gl_entries FOR EACH ROW EXECUTE FUNCTION public.gl_audit_capture();
CREATE OR REPLACE TRIGGER trg_gl_audit AFTER INSERT OR DELETE OR UPDATE ON public.gl_fiscal_years FOR EACH ROW EXECUTE FUNCTION public.gl_audit_capture();
CREATE OR REPLACE TRIGGER trg_gl_audit AFTER INSERT OR DELETE OR UPDATE ON public.gl_jpk_settings FOR EACH ROW EXECUTE FUNCTION public.gl_audit_capture();
CREATE OR REPLACE TRIGGER trg_gl_audit AFTER INSERT OR DELETE OR UPDATE ON public.gl_lines FOR EACH ROW EXECUTE FUNCTION public.gl_audit_capture();
CREATE OR REPLACE TRIGGER trg_gl_audit AFTER INSERT OR DELETE OR UPDATE ON public.gl_period_snapshots FOR EACH ROW EXECUTE FUNCTION public.gl_audit_capture();
CREATE OR REPLACE TRIGGER trg_gl_audit AFTER INSERT OR DELETE OR UPDATE ON public.gl_periods FOR EACH ROW EXECUTE FUNCTION public.gl_audit_capture();
CREATE OR REPLACE TRIGGER trg_gl_audit AFTER INSERT OR DELETE OR UPDATE ON public.gl_posting_rules FOR EACH ROW EXECUTE FUNCTION public.gl_audit_capture();
CREATE OR REPLACE TRIGGER trg_gl_audit_log_guard BEFORE DELETE OR UPDATE ON public.gl_audit_log FOR EACH ROW EXECUTE FUNCTION public.gl_audit_log_guard();
CREATE OR REPLACE TRIGGER trg_gl_audit_log_truncate BEFORE TRUNCATE ON public.gl_audit_log FOR EACH STATEMENT EXECUTE FUNCTION public.gl_audit_log_guard();
CREATE OR REPLACE TRIGGER trg_gl_entries_balance_guard BEFORE INSERT OR UPDATE OF status ON public.gl_entries FOR EACH ROW EXECUTE FUNCTION public.gl_entries_balance_guard();
CREATE OR REPLACE TRIGGER trg_gl_entries_guard BEFORE INSERT OR DELETE OR UPDATE ON public.gl_entries FOR EACH ROW EXECUTE FUNCTION public.gl_entries_guard();
CREATE OR REPLACE TRIGGER trg_gl_fiscal_years_delete_guard BEFORE DELETE ON public.gl_fiscal_years FOR EACH ROW EXECUTE FUNCTION public.gl_fiscal_years_delete_guard();
CREATE OR REPLACE TRIGGER trg_gl_fiscal_years_guard BEFORE UPDATE ON public.gl_fiscal_years FOR EACH ROW EXECUTE FUNCTION public.gl_fiscal_years_guard();
CREATE OR REPLACE TRIGGER trg_gl_lines_guard BEFORE INSERT OR DELETE OR UPDATE ON public.gl_lines FOR EACH ROW EXECUTE FUNCTION public.gl_lines_guard();
CREATE OR REPLACE TRIGGER trg_gl_periods_delete_guard BEFORE DELETE ON public.gl_periods FOR EACH ROW EXECUTE FUNCTION public.gl_periods_delete_guard();
CREATE OR REPLACE TRIGGER trg_gl_periods_guard BEFORE UPDATE ON public.gl_periods FOR EACH ROW EXECUTE FUNCTION public.gl_periods_guard();
CREATE OR REPLACE TRIGGER trg_gl_snapshot_guard BEFORE DELETE OR UPDATE ON public.gl_period_snapshots FOR EACH ROW EXECUTE FUNCTION public.gl_snapshot_guard();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.authority_inspections FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.balance_confirmations FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.booking_resources FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.business_trip_items FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.company_doc_folders FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.company_obligations FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.employee_sport_cards FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.fuel_cards FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.hr_required_documents FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.invoice_stores FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.nonconformities FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.project_budget_assignments FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.project_diary_entries FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.recipes FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER UPDATE ON public.related_party_checks FOR EACH ROW WHEN (((old.status = ANY (ARRAY['later'::text, 'related'::text, 'not_related'::text])) OR (new.status = ANY (ARRAY['later'::text, 'related'::text, 'not_related'::text])))) EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER UPDATE ON public.related_party_state FOR EACH ROW WHEN (((old.confirmed_at IS DISTINCT FROM new.confirmed_at) OR (old.snoozed_until IS DISTINCT FROM new.snoozed_until))) EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.rental_equipment FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.rental_premises FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.ryczalt_related_parties FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.service_pass_types FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.tax_obligation_payments FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.tire_locations FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.tire_vehicles FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.vehicle_routes FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.warehouse_categories FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity_ins AFTER INSERT ON public.related_party_checks FOR EACH ROW WHEN ((new.status = ANY (ARRAY['later'::text, 'related'::text, 'not_related'::text]))) EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_activity_ins AFTER INSERT ON public.related_party_state FOR EACH ROW WHEN (((new.confirmed_at IS NOT NULL) OR (new.snoozed_until IS NOT NULL))) EXECUTE FUNCTION public.misk_activity_capture();
CREATE OR REPLACE TRIGGER trg_misk_correction_changed AFTER INSERT OR DELETE OR UPDATE OF status, kind, gross_total, ksef_status, corrected_invoice_id, corrected_ksef_number ON public.sales_invoices FOR EACH ROW EXECUTE FUNCTION public.misk_correction_changed();
CREATE OR REPLACE TRIGGER trg_office_invoice_specs_frozen BEFORE UPDATE ON public.office_invoice_specs FOR EACH ROW EXECUTE FUNCTION public.office_billing_history_frozen();
CREATE OR REPLACE TRIGGER trg_office_price_version AFTER INSERT OR UPDATE OF service_items, service_price_mode ON public.recurring_invoices FOR EACH ROW EXECUTE FUNCTION public.office_price_version_capture();
CREATE OR REPLACE TRIGGER trg_office_price_versions_frozen BEFORE UPDATE ON public.office_price_versions FOR EACH ROW EXECUTE FUNCTION public.office_billing_history_frozen();
CREATE OR REPLACE TRIGGER trg_recurring_guard BEFORE INSERT ON public.recurring_invoices FOR EACH ROW WHEN ((new.active AND ((new.template_invoice_id IS NOT NULL) OR (new.buyer_company_id IS NOT NULL)))) EXECUTE FUNCTION public.misk_recurring_guard();
CREATE OR REPLACE TRIGGER trg_sales_invoice_issued_guard BEFORE DELETE OR UPDATE ON public.sales_invoices FOR EACH ROW EXECUTE FUNCTION public.sales_invoice_issued_guard();
CREATE OR REPLACE TRIGGER trg_sales_invoice_items_issued_guard BEFORE INSERT OR DELETE OR UPDATE ON public.sales_invoice_items FOR EACH ROW EXECUTE FUNCTION public.sales_invoice_items_issued_guard();
CREATE OR REPLACE TRIGGER trg_sales_invoice_payment_bank_dupe_guard BEFORE INSERT OR UPDATE OF bank_transaction_id, invoice_id, ksef_invoice_id, archived_invoice_id, kind ON public.sales_invoice_payments FOR EACH ROW EXECUTE FUNCTION public.sales_invoice_payment_bank_dupe_guard();
CREATE OR REPLACE TRIGGER trg_sales_invoice_rate_guard BEFORE INSERT OR UPDATE ON public.sales_invoices FOR EACH ROW EXECUTE FUNCTION public.sales_invoice_rate_guard();
CREATE OR REPLACE TRIGGER trg_service_period_guard BEFORE INSERT ON public.sales_invoices FOR EACH ROW WHEN (((new.service_client_id IS NOT NULL) AND (new.service_months IS NOT NULL) AND (new.kind = ANY (ARRAY['VAT'::text, 'UPR'::text])) AND (new.status <> 'cancelled'::text))) EXECUTE FUNCTION public.misk_service_period_guard();
CREATE OR REPLACE TRIGGER trg_site_assignment_same_company BEFORE INSERT OR UPDATE OF company_id, worker_id, project_id, custom_role_id ON public.site_worker_assignments FOR EACH ROW EXECUTE FUNCTION public.misk_site_assignment_same_company();
CREATE OR REPLACE TRIGGER trg_superadmin_action_log_guard BEFORE DELETE OR UPDATE ON public.superadmin_action_log FOR EACH ROW EXECUTE FUNCTION public.superadmin_action_log_guard();
CREATE OR REPLACE TRIGGER trg_superadmin_action_log_truncate BEFORE TRUNCATE ON public.superadmin_action_log FOR EACH STATEMENT EXECUTE FUNCTION public.superadmin_action_log_guard();
CREATE OR REPLACE TRIGGER trg_tax_obligations_replace_bank_history AFTER INSERT ON public.tax_obligations FOR EACH ROW EXECUTE FUNCTION public.tax_obligations_replace_bank_history();
CREATE OR REPLACE TRIGGER trg_zz_car_split_follows_booking BEFORE INSERT OR UPDATE ON public.ksef_imported_invoices FOR EACH ROW EXECUTE FUNCTION public.misk_car_split_follows_booking();
CREATE OR REPLACE TRIGGER users_share_cascade BEFORE DELETE ON public.users FOR EACH ROW EXECUTE FUNCTION public.misk_users_share_cascade();

-- ===== Dostęp do wierszy (RLS) =====
ALTER TABLE public.accounting_ai_instruction_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_ai_instructions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_conflict_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_decision_outcomes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_eval_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_intel_access_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_knowledge ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_knowledge_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_knowledge_law_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_law_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_reference_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_placements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_project_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_sites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_timesheets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_user_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aml_procedure_notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aml_procedures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.balance_confirmations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_connection_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_connection_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_statement_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_statement_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_transactions_removed ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_owner_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_doc_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_duty_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_duty_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_krs_watch ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_obligations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_registry_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_registry_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_tax_form_years ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cron_heartbeats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.czuwanie_dismissed ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dashboard_layouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.data_migration_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.data_migration_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doc_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_inbound_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_inbound_global_block ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_inbound_quarantine ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_inbound_rejected ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_sport_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.equipment_rentals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fuel_card_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fuel_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gl_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gl_jpk_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gl_period_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gl_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gl_posting_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gl_prepayments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gl_statement_data ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.infra_costs_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_time_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ksef_office_user_prefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ksef_permission_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mail_account_companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mail_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mail_invitation_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mail_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mailing_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mailing_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mailing_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mailing_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.misk_backup_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.misk_company_addons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.misk_company_package_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.misk_company_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.misk_company_promotions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.misk_infra_samples ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.misk_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.misk_office_promotions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.misk_outside_accounting_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.misk_package_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.misk_package_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.misk_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.misk_sent_mail ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.misk_service_operators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.misk_speed_samples ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.miska_pending_writes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.missing_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.module_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nonconformities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.obligation_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_broadcast_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_broadcast_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_broadcasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_invoice_specs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_price_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_substitutions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_time_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_time_segments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payu_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payu_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payu_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.policy_reminder_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_faq ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_unit_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_unit_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_service_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_service_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_service_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_order_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipe_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recurring_invoice_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.related_party_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.related_party_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.related_party_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rental_equipment ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rental_months ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rental_premises ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rental_tenancies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ryczalt_related_parties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ryczalt_related_party_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_order_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_pass_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_passes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.signup_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_traffic_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.superadmin_action_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tax_form_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tutorial_voice_clips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tutorial_voice_spend ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_feature_prefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_nav_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_passkeys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vat_bad_debts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_history_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_history_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_history_vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_history_workers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_webhook_claims ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can create ai_suggestions for their company" ON public.ai_suggestions;
DROP POLICY IF EXISTS "Users can create integration requests for their company" ON public.integration_requests;
DROP POLICY IF EXISTS "Users can view ai_suggestions from their company" ON public.ai_suggestions;
DROP POLICY IF EXISTS "Users can view integration requests from their company" ON public.integration_requests;
DROP POLICY IF EXISTS "users_can_insert_own_ksef_errors" ON public.ksef_error_logs;
DROP POLICY IF EXISTS "users_can_update_own_ksef_errors" ON public.ksef_error_logs;
DROP POLICY IF EXISTS "users_can_view_own_ksef_errors" ON public.ksef_error_logs;
DROP POLICY IF EXISTS "Service role full access on agencies" ON public.agencies;
CREATE POLICY "Service role full access on agencies" ON public.agencies TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on agency_candidates" ON public.agency_candidates;
CREATE POLICY "Service role full access on agency_candidates" ON public.agency_candidates TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on agency_jobs" ON public.agency_jobs;
CREATE POLICY "Service role full access on agency_jobs" ON public.agency_jobs TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on agency_orders" ON public.agency_orders;
CREATE POLICY "Service role full access on agency_orders" ON public.agency_orders TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on agency_placements" ON public.agency_placements;
CREATE POLICY "Service role full access on agency_placements" ON public.agency_placements TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on agency_project_terms" ON public.agency_project_terms;
CREATE POLICY "Service role full access on agency_project_terms" ON public.agency_project_terms TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on agency_settings" ON public.agency_settings;
CREATE POLICY "Service role full access on agency_settings" ON public.agency_settings TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on agency_sites" ON public.agency_sites;
CREATE POLICY "Service role full access on agency_sites" ON public.agency_sites TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on agency_timesheets" ON public.agency_timesheets;
CREATE POLICY "Service role full access on agency_timesheets" ON public.agency_timesheets TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on ai_user_reservations" ON public.ai_user_reservations;
CREATE POLICY "Service role full access on ai_user_reservations" ON public.ai_user_reservations TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on bank_connection_accounts" ON public.bank_connection_accounts;
CREATE POLICY "Service role full access on bank_connection_accounts" ON public.bank_connection_accounts TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on bank_connection_events" ON public.bank_connection_events;
CREATE POLICY "Service role full access on bank_connection_events" ON public.bank_connection_events TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on bank_connections" ON public.bank_connections;
CREATE POLICY "Service role full access on bank_connections" ON public.bank_connections TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on client_owner_invites" ON public.client_owner_invites;
CREATE POLICY "Service role full access on client_owner_invites" ON public.client_owner_invites TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on company_doc_folders" ON public.company_doc_folders;
CREATE POLICY "Service role full access on company_doc_folders" ON public.company_doc_folders TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on company_duty_items" ON public.company_duty_items;
CREATE POLICY "Service role full access on company_duty_items" ON public.company_duty_items TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on company_duty_profile" ON public.company_duty_profile;
CREATE POLICY "Service role full access on company_duty_profile" ON public.company_duty_profile TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on company_tax_form_years" ON public.company_tax_form_years;
CREATE POLICY "Service role full access on company_tax_form_years" ON public.company_tax_form_years TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on complaints" ON public.complaints;
CREATE POLICY "Service role full access on complaints" ON public.complaints TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on data_migration_files" ON public.data_migration_files;
CREATE POLICY "Service role full access on data_migration_files" ON public.data_migration_files TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on data_migration_items" ON public.data_migration_items;
CREATE POLICY "Service role full access on data_migration_items" ON public.data_migration_items TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on email_inbound_events" ON public.email_inbound_events;
CREATE POLICY "Service role full access on email_inbound_events" ON public.email_inbound_events TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on employee_sport_cards" ON public.employee_sport_cards;
CREATE POLICY "Service role full access on employee_sport_cards" ON public.employee_sport_cards TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on equipment_rentals" ON public.equipment_rentals;
CREATE POLICY "Service role full access on equipment_rentals" ON public.equipment_rentals TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on fuel_card_transactions" ON public.fuel_card_transactions;
CREATE POLICY "Service role full access on fuel_card_transactions" ON public.fuel_card_transactions TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on fuel_cards" ON public.fuel_cards;
CREATE POLICY "Service role full access on fuel_cards" ON public.fuel_cards TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on gl_jpk_files" ON public.gl_jpk_files;
CREATE POLICY "Service role full access on gl_jpk_files" ON public.gl_jpk_files TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on gl_period_snapshots" ON public.gl_period_snapshots;
CREATE POLICY "Service role full access on gl_period_snapshots" ON public.gl_period_snapshots TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on gl_periods" ON public.gl_periods;
CREATE POLICY "Service role full access on gl_periods" ON public.gl_periods TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on gl_posting_rules" ON public.gl_posting_rules;
CREATE POLICY "Service role full access on gl_posting_rules" ON public.gl_posting_rules TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on gl_prepayments" ON public.gl_prepayments;
CREATE POLICY "Service role full access on gl_prepayments" ON public.gl_prepayments TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on gl_statement_data" ON public.gl_statement_data;
CREATE POLICY "Service role full access on gl_statement_data" ON public.gl_statement_data TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on infra_costs_daily" ON public.infra_costs_daily;
CREATE POLICY "Service role full access on infra_costs_daily" ON public.infra_costs_daily TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on job_time_entries" ON public.job_time_entries;
CREATE POLICY "Service role full access on job_time_entries" ON public.job_time_entries TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on mail_invitation_accounts" ON public.mail_invitation_accounts;
CREATE POLICY "Service role full access on mail_invitation_accounts" ON public.mail_invitation_accounts TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on mailing_contacts" ON public.mailing_contacts;
CREATE POLICY "Service role full access on mailing_contacts" ON public.mailing_contacts TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on mailing_messages" ON public.mailing_messages;
CREATE POLICY "Service role full access on mailing_messages" ON public.mailing_messages TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on mailing_settings" ON public.mailing_settings;
CREATE POLICY "Service role full access on mailing_settings" ON public.mailing_settings TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on mailing_templates" ON public.mailing_templates;
CREATE POLICY "Service role full access on mailing_templates" ON public.mailing_templates TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on misk_jobs" ON public.misk_jobs;
CREATE POLICY "Service role full access on misk_jobs" ON public.misk_jobs TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on misk_package_prices" ON public.misk_package_prices;
CREATE POLICY "Service role full access on misk_package_prices" ON public.misk_package_prices TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on office_broadcast_targets" ON public.office_broadcast_targets;
CREATE POLICY "Service role full access on office_broadcast_targets" ON public.office_broadcast_targets TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on office_broadcast_templates" ON public.office_broadcast_templates;
CREATE POLICY "Service role full access on office_broadcast_templates" ON public.office_broadcast_templates TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on office_broadcasts" ON public.office_broadcasts;
CREATE POLICY "Service role full access on office_broadcasts" ON public.office_broadcasts TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on payu_reports" ON public.payu_reports;
CREATE POLICY "Service role full access on payu_reports" ON public.payu_reports TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on payu_settings" ON public.payu_settings;
CREATE POLICY "Service role full access on payu_settings" ON public.payu_settings TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on payu_transactions" ON public.payu_transactions;
CREATE POLICY "Service role full access on payu_transactions" ON public.payu_transactions TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on policy_reminder_outbox" ON public.policy_reminder_outbox;
CREATE POLICY "Service role full access on policy_reminder_outbox" ON public.policy_reminder_outbox TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on project_service_costs" ON public.project_service_costs;
CREATE POLICY "Service role full access on project_service_costs" ON public.project_service_costs TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on project_service_invoices" ON public.project_service_invoices;
CREATE POLICY "Service role full access on project_service_invoices" ON public.project_service_invoices TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on project_service_secrets" ON public.project_service_secrets;
CREATE POLICY "Service role full access on project_service_secrets" ON public.project_service_secrets TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on project_services" ON public.project_services;
CREATE POLICY "Service role full access on project_services" ON public.project_services TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on recipe_sales" ON public.recipe_sales;
CREATE POLICY "Service role full access on recipe_sales" ON public.recipe_sales TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on recipes" ON public.recipes;
CREATE POLICY "Service role full access on recipes" ON public.recipes TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on recurring_invoice_periods" ON public.recurring_invoice_periods;
CREATE POLICY "Service role full access on recurring_invoice_periods" ON public.recurring_invoice_periods TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on rental_equipment" ON public.rental_equipment;
CREATE POLICY "Service role full access on rental_equipment" ON public.rental_equipment TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on rental_months" ON public.rental_months;
CREATE POLICY "Service role full access on rental_months" ON public.rental_months TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on rental_premises" ON public.rental_premises;
CREATE POLICY "Service role full access on rental_premises" ON public.rental_premises TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on rental_tenancies" ON public.rental_tenancies;
CREATE POLICY "Service role full access on rental_tenancies" ON public.rental_tenancies TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on service_order_lines" ON public.service_order_lines;
CREATE POLICY "Service role full access on service_order_lines" ON public.service_order_lines TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on service_orders" ON public.service_orders;
CREATE POLICY "Service role full access on service_orders" ON public.service_orders TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on service_pass_types" ON public.service_pass_types;
CREATE POLICY "Service role full access on service_pass_types" ON public.service_pass_types TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on service_passes" ON public.service_passes;
CREATE POLICY "Service role full access on service_passes" ON public.service_passes TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on tutorial_voice_clips" ON public.tutorial_voice_clips;
CREATE POLICY "Service role full access on tutorial_voice_clips" ON public.tutorial_voice_clips TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on tutorial_voice_spend" ON public.tutorial_voice_spend;
CREATE POLICY "Service role full access on tutorial_voice_spend" ON public.tutorial_voice_spend TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on user_passkeys" ON public.user_passkeys;
CREATE POLICY "Service role full access on user_passkeys" ON public.user_passkeys TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on vat_bad_debts" ON public.vat_bad_debts;
CREATE POLICY "Service role full access on vat_bad_debts" ON public.vat_bad_debts TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on vehicle_history_entries" ON public.vehicle_history_entries;
CREATE POLICY "Service role full access on vehicle_history_entries" ON public.vehicle_history_entries TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on vehicle_history_photos" ON public.vehicle_history_photos;
CREATE POLICY "Service role full access on vehicle_history_photos" ON public.vehicle_history_photos TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on vehicle_history_vehicles" ON public.vehicle_history_vehicles;
CREATE POLICY "Service role full access on vehicle_history_vehicles" ON public.vehicle_history_vehicles TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on vehicle_history_workers" ON public.vehicle_history_workers;
CREATE POLICY "Service role full access on vehicle_history_workers" ON public.vehicle_history_workers TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role read and insert on gl_audit_log" ON public.gl_audit_log;
CREATE POLICY "Service role read and insert on gl_audit_log" ON public.gl_audit_log TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "misk_user_read" ON public.invoice_contractors;
CREATE POLICY misk_user_read ON public.invoice_contractors FOR SELECT TO authenticated USING ((company_id IN ( SELECT public.misk_user_company_ids() AS misk_user_company_ids)));
DROP POLICY IF EXISTS "misk_user_read" ON public.ksef_imported_invoices;
CREATE POLICY misk_user_read ON public.ksef_imported_invoices FOR SELECT TO authenticated USING ((company_id IN ( SELECT public.misk_user_company_ids() AS misk_user_company_ids)));
DROP POLICY IF EXISTS "misk_user_read" ON public.sales_invoices;
CREATE POLICY misk_user_read ON public.sales_invoices FOR SELECT TO authenticated USING ((company_id IN ( SELECT public.misk_user_company_ids() AS misk_user_company_ids)));

-- ===== Uprawnienia: tylko serwer (service_role), bez dostępu anonimowego =====
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.office_year_revenue(text[], date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.office_year_revenue(text[], date, date) TO service_role;
REVOKE ALL ON FUNCTION public.accounting_ai_instruction_events_check() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.accounting_ai_instruction_events_check() TO service_role;
REVOKE ALL ON FUNCTION public.accounting_ai_instructions_version() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.accounting_ai_instructions_version() TO service_role;
REVOKE ALL ON FUNCTION public.accounting_conflict_events_check() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.accounting_conflict_events_check() TO service_role;
REVOKE ALL ON FUNCTION public.accounting_decision_outcomes_before_insert() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.accounting_decision_outcomes_before_insert() TO service_role;
REVOKE ALL ON FUNCTION public.accounting_decisions_append_only() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.accounting_decisions_append_only() TO service_role;
REVOKE ALL ON FUNCTION public.accounting_decisions_before_insert() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.accounting_decisions_before_insert() TO service_role;
REVOKE ALL ON FUNCTION public.accounting_knowledge_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.accounting_knowledge_guard() TO service_role;
REVOKE ALL ON FUNCTION public.accounting_knowledge_transition() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.accounting_knowledge_transition() TO service_role;
REVOKE ALL ON FUNCTION public.accounting_law_reviews_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.accounting_law_reviews_guard() TO service_role;
REVOKE ALL ON FUNCTION public.accounting_reference_cases_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.accounting_reference_cases_guard() TO service_role;
REVOKE ALL ON FUNCTION public.ai_account_cost_usd_since(p_company_id text, p_since timestamp with time zone) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.ai_account_cost_usd_since(p_company_id text, p_since timestamp with time zone) TO service_role;
REVOKE ALL ON FUNCTION public.ai_company_tokens_since(p_company_id text, p_since timestamp with time zone) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.ai_company_tokens_since(p_company_id text, p_since timestamp with time zone) TO service_role;
REVOKE ALL ON FUNCTION public.ai_global_cost_usd_since(p_since timestamp with time zone) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.ai_global_cost_usd_since(p_since timestamp with time zone) TO service_role;
REVOKE ALL ON FUNCTION public.communication_usage(p_from timestamp with time zone, p_to timestamp with time zone) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.communication_usage(p_from timestamp with time zone, p_to timestamp with time zone) TO service_role;
REVOKE ALL ON FUNCTION public.company_activity_log_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.company_activity_log_guard() TO service_role;
REVOKE ALL ON FUNCTION public.company_activity_log_truncate_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.company_activity_log_truncate_guard() TO service_role;
REVOKE ALL ON FUNCTION public.company_admin_events_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.company_admin_events_guard() TO service_role;
REVOKE ALL ON FUNCTION public.company_file_counts(p_company text, p_from timestamp with time zone, p_until timestamp with time zone) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.company_file_counts(p_company text, p_from timestamp with time zone, p_until timestamp with time zone) TO service_role;
REVOKE ALL ON FUNCTION public.email_inbound_block_hit(p_sender text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.email_inbound_block_hit(p_sender text) TO service_role;
REVOKE ALL ON FUNCTION public.fixed_assets_undo_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.fixed_assets_undo_guard() TO service_role;
REVOKE ALL ON FUNCTION public.gl_audit_capture() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.gl_audit_capture() TO service_role;
REVOKE ALL ON FUNCTION public.gl_audit_log_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.gl_audit_log_guard() TO service_role;
REVOKE ALL ON FUNCTION public.gl_entries_balance_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.gl_entries_balance_guard() TO service_role;
REVOKE ALL ON FUNCTION public.gl_entries_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.gl_entries_guard() TO service_role;
REVOKE ALL ON FUNCTION public.gl_fiscal_years_delete_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.gl_fiscal_years_delete_guard() TO service_role;
REVOKE ALL ON FUNCTION public.gl_fiscal_years_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.gl_fiscal_years_guard() TO service_role;
REVOKE ALL ON FUNCTION public.gl_lines_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.gl_lines_guard() TO service_role;
REVOKE ALL ON FUNCTION public.gl_periods_delete_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.gl_periods_delete_guard() TO service_role;
REVOKE ALL ON FUNCTION public.gl_periods_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.gl_periods_guard() TO service_role;
REVOKE ALL ON FUNCTION public.gl_snapshot_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.gl_snapshot_guard() TO service_role;
REVOKE ALL ON FUNCTION public.misk_add_manual_payment(p_source text, p_id uuid, p_company text, p_currency text, p_row jsonb, p_confirm boolean) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_add_manual_payment(p_source text, p_id uuid, p_company text, p_currency text, p_row jsonb, p_confirm boolean) TO service_role;
REVOKE ALL ON FUNCTION public.misk_add_purchase_paid(p_id uuid, p_delta numeric, p_date date) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_add_purchase_paid(p_id uuid, p_delta numeric, p_date date) TO service_role;
REVOKE ALL ON FUNCTION public.misk_bank_account_sums(p_company text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_bank_account_sums(p_company text) TO service_role;
REVOKE ALL ON FUNCTION public.misk_bank_claim(p_tx uuid, p_company text, p_expected numeric, p_total numeric) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_bank_claim(p_tx uuid, p_company text, p_expected numeric, p_total numeric) TO service_role;
REVOKE ALL ON FUNCTION public.misk_bank_match_mismatches() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_bank_match_mismatches() TO service_role;
REVOKE ALL ON FUNCTION public.misk_bank_match_purchase(p_tx uuid, p_company text, p_expected numeric, p_parts jsonb, p_user text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_bank_match_purchase(p_tx uuid, p_company text, p_expected numeric, p_parts jsonb, p_user text) TO service_role;
REVOKE ALL ON FUNCTION public.misk_bank_match_sales(p_tx uuid, p_company text, p_expected numeric, p_parts jsonb, p_note text, p_user text, p_confirm boolean) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_bank_match_sales(p_tx uuid, p_company text, p_expected numeric, p_parts jsonb, p_note text, p_user text, p_confirm boolean) TO service_role;
REVOKE ALL ON FUNCTION public.misk_bank_refund_sales(p_tx uuid, p_company text, p_expected numeric, p_parts jsonb, p_note text, p_user text, p_confirm boolean) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_bank_refund_sales(p_tx uuid, p_company text, p_expected numeric, p_parts jsonb, p_note text, p_user text, p_confirm boolean) TO service_role;
REVOKE ALL ON FUNCTION public.misk_bank_unmatch(p_tx uuid, p_company text, p_block boolean) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_bank_unmatch(p_tx uuid, p_company text, p_block boolean) TO service_role;
REVOKE ALL ON FUNCTION public.misk_booking_accept_offer(p_offer uuid, p_company text, p_move uuid, p_row jsonb) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_booking_accept_offer(p_offer uuid, p_company text, p_move uuid, p_row jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.misk_car_split_follows_booking() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_car_split_follows_booking() TO service_role;
REVOKE ALL ON FUNCTION public.misk_cash_count(p_company text, p_version text, p_kind text, p_date date, p_amount numeric, p_description text, p_user text, p_key text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_cash_count(p_company text, p_version text, p_kind text, p_date date, p_amount numeric, p_description text, p_user text, p_key text) TO service_role;
REVOKE ALL ON FUNCTION public.misk_cash_version(p_company text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_cash_version(p_company text) TO service_role;
REVOKE ALL ON FUNCTION public.misk_clear_activity_history(p_company text, p_before timestamp with time zone, p_actor text, p_label text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_clear_activity_history(p_company text, p_before timestamp with time zone, p_actor text, p_label text) TO service_role;
REVOKE ALL ON FUNCTION public.misk_close_month(p_company text, p_month text, p_user text, p_snapshot jsonb, p_items jsonb) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_close_month(p_company text, p_month text, p_user text, p_snapshot jsonb, p_items jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.misk_companies_delete_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_companies_delete_guard() TO service_role;
REVOKE ALL ON FUNCTION public.misk_companies_to_rematch(p_since date) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_companies_to_rematch(p_since date) TO service_role;
REVOKE ALL ON FUNCTION public.misk_companies_truncate_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_companies_truncate_guard() TO service_role;
REVOKE ALL ON FUNCTION public.misk_companies_with_bookings(p_from timestamp with time zone, p_to timestamp with time zone) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_companies_with_bookings(p_from timestamp with time zone, p_to timestamp with time zone) TO service_role;
REVOKE ALL ON FUNCTION public.misk_companies_with_new_bank_tx(p_since date) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_companies_with_new_bank_tx(p_since date) TO service_role;
REVOKE ALL ON FUNCTION public.misk_company_legal_hold_until(p_company text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_company_legal_hold_until(p_company text) TO service_role;
REVOKE ALL ON FUNCTION public.misk_company_users_share_cascade() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_company_users_share_cascade() TO service_role;
REVOKE ALL ON FUNCTION public.misk_correction_changed() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_correction_changed() TO service_role;
REVOKE ALL ON FUNCTION public.misk_create_package_invoice(p_invoice jsonb, p_items jsonb, p_marker jsonb, p_lines jsonb, p_replace uuid) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_create_package_invoice(p_invoice jsonb, p_items jsonb, p_marker jsonb, p_lines jsonb, p_replace uuid) TO service_role;
REVOKE ALL ON FUNCTION public.misk_delete_bank_payment(p_payment uuid, p_company text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_delete_bank_payment(p_payment uuid, p_company text) TO service_role;
REVOKE ALL ON FUNCTION public.misk_delete_recipe_sale(p_company text, p_id uuid) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_delete_recipe_sale(p_company text, p_id uuid) TO service_role;
REVOKE ALL ON FUNCTION public.misk_deleted_company_storage(p_company text, p_after text, p_limit integer) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_deleted_company_storage(p_company text, p_after text, p_limit integer) TO service_role;
REVOKE ALL ON FUNCTION public.misk_financing_delete(p_company text, p_financing uuid) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_financing_delete(p_company text, p_financing uuid) TO service_role;
REVOKE ALL ON FUNCTION public.misk_financing_pin(p_company text, p_financing uuid, p_txs uuid[]) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_financing_pin(p_company text, p_financing uuid, p_txs uuid[]) TO service_role;
REVOKE ALL ON FUNCTION public.misk_gl_replace_entry(p_company text, p_replace uuid, p_entries jsonb) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_gl_replace_entry(p_company text, p_replace uuid, p_entries jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.misk_import_payroll_list(p_company text, p_list uuid, p_name text, p_head jsonb, p_rows jsonb, p_seen uuid[], p_drop uuid[], p_user text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_import_payroll_list(p_company text, p_list uuid, p_name text, p_head jsonb, p_rows jsonb, p_seen uuid[], p_drop uuid[], p_user text) TO service_role;
REVOKE ALL ON FUNCTION public.misk_infra_db_stats() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_infra_db_stats() TO service_role;
REVOKE ALL ON FUNCTION public.misk_jobs_claim(p_kind text, p_limit integer, p_lease_seconds integer, p_max integer) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_jobs_claim(p_kind text, p_limit integer, p_lease_seconds integer, p_max integer) TO service_role;
REVOKE ALL ON FUNCTION public.misk_jobs_enqueue(p_kind text, p_items jsonb) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_jobs_enqueue(p_kind text, p_items jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.misk_jobs_finish(p_kind text, p_key text, p_token uuid, p_error text, p_retry_seconds integer) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_jobs_finish(p_kind text, p_key text, p_token uuid, p_error text, p_retry_seconds integer) TO service_role;
REVOKE ALL ON FUNCTION public.misk_jobs_stats(p_kind text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_jobs_stats(p_kind text) TO service_role;
REVOKE ALL ON FUNCTION public.misk_kopia_sejf_wlaczony() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_kopia_sejf_wlaczony() TO service_role;
REVOKE ALL ON FUNCTION public.misk_kopia_zapisz_stan(p_source text, p_tier text, p_size bigint, p_duration integer, p_copies integer) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_kopia_zapisz_stan(p_source text, p_tier text, p_size bigint, p_duration integer, p_copies integer) TO service_role;
REVOKE ALL ON FUNCTION public.misk_lock_sales_invoice(p_source text, p_id uuid, p_company text, p_currency text, OUT o_number text, OUT o_due numeric, OUT o_paid numeric) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_lock_sales_invoice(p_source text, p_id uuid, p_company text, p_currency text, OUT o_number text, OUT o_due numeric, OUT o_paid numeric) TO service_role;
REVOKE ALL ON FUNCTION public.misk_payu_match(p_tx uuid, p_company text, p_source text, p_invoice uuid, p_number text, p_amount numeric, p_method text, p_note text, p_user text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_payu_match(p_tx uuid, p_company text, p_source text, p_invoice uuid, p_number text, p_amount numeric, p_method text, p_note text, p_user text) TO service_role;
REVOKE ALL ON FUNCTION public.misk_prepaid_restart(p_account uuid, p_company text, p_invoices uuid[], p_start date) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_prepaid_restart(p_account uuid, p_company text, p_invoices uuid[], p_start date) TO service_role;
REVOKE ALL ON FUNCTION public.misk_prepaid_settle(p_account uuid, p_company text, p_parts jsonb, p_user text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_prepaid_settle(p_account uuid, p_company text, p_parts jsonb, p_user text) TO service_role;
REVOKE ALL ON FUNCTION public.misk_prepaid_unmark(p_tx uuid, p_company text, p_account uuid) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_prepaid_unmark(p_tx uuid, p_company text, p_account uuid) TO service_role;
REVOKE ALL ON FUNCTION public.misk_prepaid_unsettle(p_payment uuid, p_company text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_prepaid_unsettle(p_payment uuid, p_company text) TO service_role;
REVOKE ALL ON FUNCTION public.misk_purge_company(p_company text, p_actor_id text, p_actor_name text, p_confirm text, p_legal_hold_reason text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_purge_company(p_company text, p_actor_id text, p_actor_name text, p_confirm text, p_legal_hold_reason text) TO service_role;
REVOKE ALL ON FUNCTION public.misk_purge_company_rest(p_company text) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.misk_purge_old_tenders(p_cutoff timestamp with time zone) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_purge_old_tenders(p_cutoff timestamp with time zone) TO service_role;
REVOKE ALL ON FUNCTION public.misk_put_bank_payment(p_source text, p_id uuid, p_company text, p_tx uuid, p_amount numeric, p_date date, p_note text, p_user text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_put_bank_payment(p_source text, p_id uuid, p_company text, p_tx uuid, p_amount numeric, p_date date, p_note text, p_user text) TO service_role;
REVOKE ALL ON FUNCTION public.misk_recalc_payroll_list(p_list uuid, p_company text, p_rows jsonb, p_gross numeric, p_net numeric, p_contributions numeric) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_recalc_payroll_list(p_list uuid, p_company text, p_rows jsonb, p_gross numeric, p_net numeric, p_contributions numeric) TO service_role;
REVOKE ALL ON FUNCTION public.misk_recalc_sales_payments(p_source text, p_id uuid) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_recalc_sales_payments(p_source text, p_id uuid) TO service_role;
REVOKE ALL ON FUNCTION public.misk_recurring_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_recurring_guard() TO service_role;
REVOKE ALL ON FUNCTION public.misk_refresh_corrected(p_company text, p_invoice uuid, p_ksef text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_refresh_corrected(p_company text, p_invoice uuid, p_ksef text) TO service_role;
REVOKE ALL ON FUNCTION public.misk_refresh_corrections(p_source text, p_id uuid) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_refresh_corrections(p_source text, p_id uuid) TO service_role;
REVOKE ALL ON FUNCTION public.misk_reopen_month(p_company text, p_month text, p_user text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_reopen_month(p_company text, p_month text, p_user text) TO service_role;
REVOKE ALL ON FUNCTION public.misk_replace_payroll_entries(p_list_id uuid, p_rows jsonb) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_replace_payroll_entries(p_list_id uuid, p_rows jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.misk_restore_ops(p_ops text[], p_by text, p_company text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_restore_ops(p_ops text[], p_by text, p_company text) TO service_role;
REVOKE ALL ON FUNCTION public.misk_revoke_accountant_shares(p_company_id text, p_sharer_id text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_revoke_accountant_shares(p_company_id text, p_sharer_id text) TO service_role;
REVOKE ALL ON FUNCTION public.misk_save_document_tx(p_id uuid, p_company text, p_patch jsonb) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_save_document_tx(p_id uuid, p_company text, p_patch jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.misk_save_packages(p_packages jsonb, p_valid_from date, p_user text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_save_packages(p_packages jsonb, p_valid_from date, p_user text) TO service_role;
REVOKE ALL ON FUNCTION public.misk_save_recipe_sale(p_company text, p_date date, p_lines jsonb, p_moves jsonb, p_user text, p_key text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_save_recipe_sale(p_company text, p_date date, p_lines jsonb, p_moves jsonb, p_user text, p_key text) TO service_role;
REVOKE ALL ON FUNCTION public.misk_service_period_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_service_period_guard() TO service_role;
REVOKE ALL ON FUNCTION public.misk_set_company_package(p_row jsonb, p_change jsonb, p_user text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_set_company_package(p_row jsonb, p_change jsonb, p_user text) TO service_role;
REVOKE ALL ON FUNCTION public.misk_settle_purchase_correction(p_company text, p_correction uuid, p_original uuid, p_expected_status text, p_delta numeric, p_date date) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_settle_purchase_correction(p_company text, p_correction uuid, p_original uuid, p_expected_status text, p_delta numeric, p_date date) TO service_role;
REVOKE ALL ON FUNCTION public.misk_site_assignment_same_company() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_site_assignment_same_company() TO service_role;
REVOKE ALL ON FUNCTION public.misk_stale_staged_files(p_from timestamp with time zone, p_before timestamp with time zone, p_limit integer) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_stale_staged_files(p_from timestamp with time zone, p_before timestamp with time zone, p_limit integer) TO service_role;
REVOKE ALL ON FUNCTION public.misk_tax_delete(p_company text, p_ids uuid[]) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_tax_delete(p_company text, p_ids uuid[]) TO service_role;
REVOKE ALL ON FUNCTION public.misk_tax_link(p_tx uuid, p_company text, p_obligation uuid, p_expected numeric, p_amount numeric, p_source text, p_user text, p_from uuid) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_tax_link(p_tx uuid, p_company text, p_obligation uuid, p_expected numeric, p_amount numeric, p_source text, p_user text, p_from uuid) TO service_role;
REVOKE ALL ON FUNCTION public.misk_tax_recalc(p_items jsonb, p_today date) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_tax_recalc(p_items jsonb, p_today date) TO service_role;
REVOKE ALL ON FUNCTION public.misk_tax_unlink(p_tx uuid, p_company text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_tax_unlink(p_tx uuid, p_company text) TO service_role;
REVOKE ALL ON FUNCTION public.misk_tutorial_voice_claim(p_clip text, p_voice_key text, p_chars integer, p_day_chars integer, p_day_calls integer, p_lease_seconds integer, p_force boolean) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_tutorial_voice_claim(p_clip text, p_voice_key text, p_chars integer, p_day_chars integer, p_day_calls integer, p_lease_seconds integer, p_force boolean) TO service_role;
REVOKE ALL ON FUNCTION public.misk_tx_coverage(p_tx uuid) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_tx_coverage(p_tx uuid) TO service_role;
REVOKE ALL ON FUNCTION public.misk_uid() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_uid() TO service_role;
GRANT ALL ON FUNCTION public.misk_uid() TO authenticated;
REVOKE ALL ON FUNCTION public.misk_user_company_ids() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_user_company_ids() TO service_role;
GRANT ALL ON FUNCTION public.misk_user_company_ids() TO authenticated;
REVOKE ALL ON FUNCTION public.misk_users_share_cascade() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.misk_users_share_cascade() TO service_role;
REVOKE ALL ON FUNCTION public.office_billing_history_frozen() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.office_billing_history_frozen() TO service_role;
REVOKE ALL ON FUNCTION public.office_price_version_capture() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.office_price_version_capture() TO service_role;
REVOKE ALL ON FUNCTION public.office_time_segments_add(p_user text, p_segments jsonb, p_tz text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.office_time_segments_add(p_user text, p_segments jsonb, p_tz text) TO service_role;
REVOKE ALL ON FUNCTION public.policy_reminder_deliver(p_id uuid, p_lease uuid, p_title text, p_body text, p_metadata jsonb) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.policy_reminder_deliver(p_id uuid, p_lease uuid, p_title text, p_body text, p_metadata jsonb) TO service_role;
REVOKE ALL ON TABLE public.policy_reminder_outbox FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.policy_reminder_outbox TO service_role;
REVOKE ALL ON FUNCTION public.policy_reminders_claim(p_phase text, p_limit integer, p_lease_seconds integer) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.policy_reminders_claim(p_phase text, p_limit integer, p_lease_seconds integer) TO service_role;
REVOKE ALL ON FUNCTION public.policy_reminders_enqueue(p_today date) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.policy_reminders_enqueue(p_today date) TO service_role;
REVOKE ALL ON FUNCTION public.projects_check_parent() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.projects_check_parent() TO service_role;
REVOKE ALL ON FUNCTION public.related_party_common_nips(p_nips text[], p_min integer) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.related_party_common_nips(p_nips text[], p_min integer) TO service_role;
REVOKE ALL ON FUNCTION public.related_party_turnover(p_companies text[], p_from date, p_to date, p_min numeric) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.related_party_turnover(p_companies text[], p_from date, p_to date, p_min numeric) TO service_role;
REVOKE ALL ON FUNCTION public.reserve_ai_user_budget(p_user_id text, p_source text, p_since timestamp with time zone, p_limit_usd numeric, p_hold_usd numeric, p_max_parallel integer) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.reserve_ai_user_budget(p_user_id text, p_source text, p_since timestamp with time zone, p_limit_usd numeric, p_hold_usd numeric, p_max_parallel integer) TO service_role;
REVOKE ALL ON FUNCTION public.reserve_miska_question(p_company text, p_user text, p_role text, p_model text, p_channel text, p_since timestamp with time zone, p_user_limit integer, p_company_limit integer) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.reserve_miska_question(p_company text, p_user text, p_role text, p_model text, p_channel text, p_since timestamp with time zone, p_user_limit integer, p_company_limit integer) TO service_role;
REVOKE ALL ON FUNCTION public.ryczalt_related_party_log() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.ryczalt_related_party_log() TO service_role;
REVOKE ALL ON FUNCTION public.sales_invoice_issued_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.sales_invoice_issued_guard() TO service_role;
REVOKE ALL ON FUNCTION public.sales_invoice_items_issued_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.sales_invoice_items_issued_guard() TO service_role;
REVOKE ALL ON FUNCTION public.sales_invoice_payment_bank_dupe_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.sales_invoice_payment_bank_dupe_guard() TO service_role;
REVOKE ALL ON FUNCTION public.sales_invoice_rate_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.sales_invoice_rate_guard() TO service_role;
REVOKE ALL ON FUNCTION public.sales_invoice_unlocked(inv public.sales_invoices) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.sales_invoice_unlocked(inv public.sales_invoices) TO service_role;
REVOKE ALL ON FUNCTION public.site_traffic_report(p_from date, p_to date) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.site_traffic_report(p_from date, p_to date) TO service_role;
REVOKE ALL ON FUNCTION public.superadmin_action_log_guard() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.superadmin_action_log_guard() TO service_role;
REVOKE ALL ON FUNCTION public.tax_obligations_replace_bank_history() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.tax_obligations_replace_bank_history() TO service_role;
REVOKE ALL ON FUNCTION public.usage_stats_purge(p_keep_days integer) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.usage_stats_purge(p_keep_days integer) TO service_role;
REVOKE ALL ON FUNCTION public.user_nav_add(p_day date, p_user text, p_company text, p_from text, p_to text, p_via text, p_device text, p_moves integer) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.user_nav_add(p_day date, p_user text, p_company text, p_from text, p_to text, p_via text, p_device text, p_moves integer) TO service_role;
REVOKE ALL ON TABLE public.accounting_ai_instruction_events FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT,INSERT,REFERENCES,TRIGGER ON TABLE public.accounting_ai_instruction_events TO service_role;
REVOKE ALL ON TABLE public.accounting_ai_instructions FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT,INSERT,REFERENCES,TRIGGER ON TABLE public.accounting_ai_instructions TO service_role;
REVOKE ALL ON TABLE public.accounting_ai_instructions_active FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.accounting_ai_instructions_active TO service_role;
REVOKE ALL ON TABLE public.accounting_conflict_events FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT,INSERT,REFERENCES,TRIGGER ON TABLE public.accounting_conflict_events TO service_role;
REVOKE ALL ON TABLE public.accounting_decision_outcomes FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT,INSERT,REFERENCES,TRIGGER ON TABLE public.accounting_decision_outcomes TO service_role;
REVOKE ALL ON TABLE public.accounting_decisions FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT,INSERT,REFERENCES,TRIGGER ON TABLE public.accounting_decisions TO service_role;
REVOKE ALL ON TABLE public.accounting_decisions_current FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.accounting_decisions_current TO service_role;
REVOKE ALL ON TABLE public.accounting_eval_runs FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT,INSERT,REFERENCES,TRIGGER ON TABLE public.accounting_eval_runs TO service_role;
REVOKE ALL ON TABLE public.accounting_intel_access_log FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT,INSERT,REFERENCES,TRIGGER ON TABLE public.accounting_intel_access_log TO service_role;
REVOKE ALL ON TABLE public.accounting_knowledge FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT,INSERT,REFERENCES,TRIGGER,UPDATE ON TABLE public.accounting_knowledge TO service_role;
REVOKE ALL ON TABLE public.accounting_knowledge_events FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT,INSERT,REFERENCES,TRIGGER ON TABLE public.accounting_knowledge_events TO service_role;
REVOKE ALL ON TABLE public.accounting_knowledge_law_links FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER ON TABLE public.accounting_knowledge_law_links TO service_role;
REVOKE ALL ON TABLE public.accounting_law_reviews FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT,INSERT,REFERENCES,TRIGGER,UPDATE ON TABLE public.accounting_law_reviews TO service_role;
REVOKE ALL ON TABLE public.accounting_reference_cases FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT,INSERT,REFERENCES,TRIGGER,UPDATE ON TABLE public.accounting_reference_cases TO service_role;
REVOKE ALL ON TABLE public.agencies FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.agencies TO service_role;
REVOKE ALL ON TABLE public.agency_candidates FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.agency_candidates TO service_role;
REVOKE ALL ON TABLE public.agency_jobs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.agency_jobs TO service_role;
REVOKE ALL ON TABLE public.agency_orders FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.agency_orders TO service_role;
REVOKE ALL ON TABLE public.agency_placements FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.agency_placements TO service_role;
REVOKE ALL ON TABLE public.agency_project_terms FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.agency_project_terms TO service_role;
REVOKE ALL ON TABLE public.agency_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.agency_settings TO service_role;
REVOKE ALL ON TABLE public.agency_sites FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.agency_sites TO service_role;
REVOKE ALL ON TABLE public.agency_timesheets FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.agency_timesheets TO service_role;
REVOKE ALL ON TABLE public.ai_user_reservations FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.ai_user_reservations TO service_role;
REVOKE ALL ON TABLE public.aml_procedure_notices FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.aml_procedure_notices TO service_role;
REVOKE ALL ON TABLE public.aml_procedures FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.aml_procedures TO service_role;
REVOKE ALL ON TABLE public.balance_confirmations FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.balance_confirmations TO service_role;
REVOKE ALL ON TABLE public.bank_connection_accounts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.bank_connection_accounts TO service_role;
REVOKE ALL ON TABLE public.bank_connection_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.bank_connection_events TO service_role;
REVOKE ALL ON TABLE public.bank_connections FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.bank_connections TO service_role;
REVOKE ALL ON TABLE public.bank_statement_files FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.bank_statement_files TO service_role;
REVOKE ALL ON TABLE public.bank_statement_reminders FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.bank_statement_reminders TO service_role;
REVOKE ALL ON TABLE public.bank_transactions_removed FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.bank_transactions_removed TO service_role;
REVOKE ALL ON TABLE public.client_owner_invites FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.client_owner_invites TO service_role;
REVOKE ALL ON TABLE public.company_doc_folders FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.company_doc_folders TO service_role;
REVOKE ALL ON TABLE public.company_duty_items FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.company_duty_items TO service_role;
REVOKE ALL ON TABLE public.company_duty_profile FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.company_duty_profile TO service_role;
REVOKE ALL ON TABLE public.company_files FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.company_files TO service_role;
REVOKE ALL ON TABLE public.company_krs_watch FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.company_krs_watch TO service_role;
REVOKE ALL ON TABLE public.company_obligations FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.company_obligations TO service_role;
REVOKE ALL ON TABLE public.company_registry_changes FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.company_registry_changes TO service_role;
REVOKE ALL ON TABLE public.company_registry_state FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.company_registry_state TO service_role;
REVOKE ALL ON TABLE public.company_tax_form_years FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.company_tax_form_years TO service_role;
REVOKE ALL ON TABLE public.complaints FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.complaints TO service_role;
REVOKE ALL ON TABLE public.cron_heartbeats FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.cron_heartbeats TO service_role;
REVOKE ALL ON TABLE public.czuwanie_dismissed FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.czuwanie_dismissed TO service_role;
REVOKE ALL ON TABLE public.dashboard_layouts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.dashboard_layouts TO service_role;
REVOKE ALL ON TABLE public.data_migration_files FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.data_migration_files TO service_role;
REVOKE ALL ON TABLE public.data_migration_items FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.data_migration_items TO service_role;
REVOKE ALL ON TABLE public.doc_reviews FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.doc_reviews TO service_role;
REVOKE ALL ON TABLE public.domain_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.domain_events TO service_role;
REVOKE ALL ON TABLE public.email_inbound_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.email_inbound_events TO service_role;
REVOKE ALL ON TABLE public.email_inbound_global_block FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.email_inbound_global_block TO service_role;
REVOKE ALL ON TABLE public.email_inbound_quarantine FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.email_inbound_quarantine TO service_role;
REVOKE ALL ON TABLE public.email_inbound_rejected FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.email_inbound_rejected TO service_role;
REVOKE ALL ON TABLE public.employee_sport_cards FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.employee_sport_cards TO service_role;
REVOKE ALL ON TABLE public.equipment_rentals FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.equipment_rentals TO service_role;
REVOKE ALL ON TABLE public.fuel_card_transactions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.fuel_card_transactions TO service_role;
REVOKE ALL ON TABLE public.fuel_cards FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.fuel_cards TO service_role;
REVOKE ALL ON TABLE public.gl_audit_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.gl_audit_log TO service_role;
REVOKE ALL ON SEQUENCE public.gl_audit_log_id_seq FROM PUBLIC, anon, authenticated;
GRANT ALL ON SEQUENCE public.gl_audit_log_id_seq TO service_role;
REVOKE ALL ON TABLE public.gl_jpk_files FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.gl_jpk_files TO service_role;
REVOKE ALL ON TABLE public.gl_period_snapshots FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.gl_period_snapshots TO service_role;
REVOKE ALL ON TABLE public.gl_periods FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.gl_periods TO service_role;
REVOKE ALL ON TABLE public.gl_posting_rules FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.gl_posting_rules TO service_role;
REVOKE ALL ON TABLE public.gl_prepayments FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.gl_prepayments TO service_role;
REVOKE ALL ON TABLE public.gl_statement_data FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.gl_statement_data TO service_role;
REVOKE ALL ON TABLE public.infra_costs_daily FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.infra_costs_daily TO service_role;
REVOKE ALL ON TABLE public.job_time_entries FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.job_time_entries TO service_role;
REVOKE ALL ON TABLE public.ksef_office_user_prefs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.ksef_office_user_prefs TO service_role;
REVOKE ALL ON TABLE public.ksef_permission_snapshots FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.ksef_permission_snapshots TO service_role;
REVOKE ALL ON TABLE public.mail_account_companies FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.mail_account_companies TO service_role;
REVOKE ALL ON TABLE public.mail_contacts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.mail_contacts TO service_role;
REVOKE ALL ON TABLE public.mail_invitation_accounts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.mail_invitation_accounts TO service_role;
REVOKE ALL ON TABLE public.mail_templates FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.mail_templates TO service_role;
REVOKE ALL ON TABLE public.mailing_contacts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.mailing_contacts TO service_role;
REVOKE ALL ON TABLE public.mailing_messages FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.mailing_messages TO service_role;
REVOKE ALL ON TABLE public.mailing_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.mailing_settings TO service_role;
REVOKE ALL ON TABLE public.mailing_templates FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.mailing_templates TO service_role;
REVOKE ALL ON TABLE public.misk_backup_runs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.misk_backup_runs TO service_role;
REVOKE ALL ON TABLE public.misk_company_addons FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.misk_company_addons TO service_role;
REVOKE ALL ON TABLE public.misk_company_package_history FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.misk_company_package_history TO service_role;
REVOKE ALL ON TABLE public.misk_company_packages FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.misk_company_packages TO service_role;
REVOKE ALL ON TABLE public.misk_company_promotions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.misk_company_promotions TO service_role;
REVOKE ALL ON TABLE public.misk_infra_samples FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.misk_infra_samples TO service_role;
REVOKE ALL ON SEQUENCE public.misk_infra_samples_id_seq FROM PUBLIC, anon, authenticated;
GRANT ALL ON SEQUENCE public.misk_infra_samples_id_seq TO service_role;
REVOKE ALL ON TABLE public.misk_jobs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.misk_jobs TO service_role;
REVOKE ALL ON TABLE public.misk_office_promotions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.misk_office_promotions TO service_role;
REVOKE ALL ON TABLE public.misk_outside_accounting_invoices FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.misk_outside_accounting_invoices TO service_role;
REVOKE ALL ON TABLE public.misk_package_invoices FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.misk_package_invoices TO service_role;
REVOKE ALL ON TABLE public.misk_package_prices FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.misk_package_prices TO service_role;
REVOKE ALL ON TABLE public.misk_packages FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.misk_packages TO service_role;
REVOKE ALL ON TABLE public.misk_sent_mail FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.misk_sent_mail TO service_role;
REVOKE ALL ON TABLE public.misk_service_operators FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.misk_service_operators TO service_role;
REVOKE ALL ON TABLE public.misk_speed_samples FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.misk_speed_samples TO service_role;
REVOKE ALL ON SEQUENCE public.misk_speed_samples_id_seq FROM PUBLIC, anon, authenticated;
GRANT ALL ON SEQUENCE public.misk_speed_samples_id_seq TO service_role;
REVOKE ALL ON TABLE public.miska_pending_writes FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.miska_pending_writes TO service_role;
REVOKE ALL ON TABLE public.missing_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.missing_requests TO service_role;
REVOKE ALL ON TABLE public.module_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.module_requests TO service_role;
REVOKE ALL ON TABLE public.nonconformities FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.nonconformities TO service_role;
REVOKE ALL ON TABLE public.obligation_alerts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.obligation_alerts TO service_role;
REVOKE ALL ON TABLE public.office_broadcast_targets FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.office_broadcast_targets TO service_role;
REVOKE ALL ON TABLE public.office_broadcast_templates FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.office_broadcast_templates TO service_role;
REVOKE ALL ON TABLE public.office_broadcasts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.office_broadcasts TO service_role;
REVOKE ALL ON TABLE public.office_invoice_specs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.office_invoice_specs TO service_role;
REVOKE ALL ON TABLE public.office_price_versions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.office_price_versions TO service_role;
REVOKE ALL ON TABLE public.office_substitutions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.office_substitutions TO service_role;
REVOKE ALL ON TABLE public.office_tasks FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.office_tasks TO service_role;
REVOKE ALL ON TABLE public.office_time_approvals FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.office_time_approvals TO service_role;
REVOKE ALL ON TABLE public.office_time_segments FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.office_time_segments TO service_role;
REVOKE ALL ON TABLE public.payu_reports FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.payu_reports TO service_role;
REVOKE ALL ON TABLE public.payu_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.payu_settings TO service_role;
REVOKE ALL ON TABLE public.payu_transactions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.payu_transactions TO service_role;
REVOKE ALL ON TABLE public.product_faq FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.product_faq TO service_role;
REVOKE ALL ON TABLE public.product_unit_materials FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.product_unit_materials TO service_role;
REVOKE ALL ON TABLE public.product_unit_steps FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.product_unit_steps TO service_role;
REVOKE ALL ON TABLE public.product_units FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.product_units TO service_role;
REVOKE ALL ON TABLE public.project_service_costs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.project_service_costs TO service_role;
REVOKE ALL ON TABLE public.project_service_invoices FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.project_service_invoices TO service_role;
REVOKE ALL ON TABLE public.project_service_secrets FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.project_service_secrets TO service_role;
REVOKE ALL ON TABLE public.project_services FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.project_services TO service_role;
REVOKE ALL ON TABLE public.purchase_order_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.purchase_order_settings TO service_role;
REVOKE ALL ON TABLE public.purchase_orders FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.purchase_orders TO service_role;
REVOKE ALL ON TABLE public.recipe_sales FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.recipe_sales TO service_role;
REVOKE ALL ON TABLE public.recipes FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.recipes TO service_role;
REVOKE ALL ON TABLE public.recurring_invoice_periods FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.recurring_invoice_periods TO service_role;
REVOKE ALL ON TABLE public.related_party_alerts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.related_party_alerts TO service_role;
REVOKE ALL ON SEQUENCE public.related_party_alerts_id_seq FROM PUBLIC, anon, authenticated;
GRANT ALL ON SEQUENCE public.related_party_alerts_id_seq TO service_role;
REVOKE ALL ON TABLE public.related_party_checks FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.related_party_checks TO service_role;
REVOKE ALL ON TABLE public.related_party_state FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.related_party_state TO service_role;
REVOKE ALL ON TABLE public.rental_equipment FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.rental_equipment TO service_role;
REVOKE ALL ON TABLE public.rental_months FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.rental_months TO service_role;
REVOKE ALL ON TABLE public.rental_premises FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.rental_premises TO service_role;
REVOKE ALL ON TABLE public.rental_tenancies FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.rental_tenancies TO service_role;
REVOKE ALL ON TABLE public.ryczalt_related_parties FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.ryczalt_related_parties TO service_role;
REVOKE ALL ON TABLE public.ryczalt_related_party_history FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.ryczalt_related_party_history TO service_role;
REVOKE ALL ON SEQUENCE public.ryczalt_related_party_history_id_seq FROM PUBLIC, anon, authenticated;
GRANT ALL ON SEQUENCE public.ryczalt_related_party_history_id_seq TO service_role;
REVOKE ALL ON TABLE public.service_order_lines FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.service_order_lines TO service_role;
REVOKE ALL ON TABLE public.service_orders FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.service_orders TO service_role;
REVOKE ALL ON TABLE public.service_pass_types FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.service_pass_types TO service_role;
REVOKE ALL ON TABLE public.service_passes FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.service_passes TO service_role;
REVOKE ALL ON TABLE public.signup_sources FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.signup_sources TO service_role;
REVOKE ALL ON SEQUENCE public.signup_sources_id_seq FROM PUBLIC, anon, authenticated;
GRANT ALL ON SEQUENCE public.signup_sources_id_seq TO service_role;
REVOKE ALL ON TABLE public.site_traffic_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.site_traffic_events TO service_role;
REVOKE ALL ON SEQUENCE public.site_traffic_events_id_seq FROM PUBLIC, anon, authenticated;
GRANT ALL ON SEQUENCE public.site_traffic_events_id_seq TO service_role;
REVOKE ALL ON TABLE public.superadmin_action_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.superadmin_action_log TO service_role;
REVOKE ALL ON SEQUENCE public.superadmin_action_log_id_seq FROM PUBLIC, anon, authenticated;
GRANT ALL ON SEQUENCE public.superadmin_action_log_id_seq TO service_role;
REVOKE ALL ON TABLE public.tax_form_reviews FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.tax_form_reviews TO service_role;
REVOKE ALL ON TABLE public.tutorial_voice_clips FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.tutorial_voice_clips TO service_role;
REVOKE ALL ON TABLE public.tutorial_voice_spend FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.tutorial_voice_spend TO service_role;
REVOKE ALL ON TABLE public.user_feature_prefs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.user_feature_prefs TO service_role;
REVOKE ALL ON TABLE public.user_nav_daily FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.user_nav_daily TO service_role;
REVOKE ALL ON SEQUENCE public.user_nav_daily_id_seq FROM PUBLIC, anon, authenticated;
GRANT ALL ON SEQUENCE public.user_nav_daily_id_seq TO service_role;
REVOKE ALL ON TABLE public.user_passkeys FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.user_passkeys TO service_role;
REVOKE ALL ON TABLE public.vat_bad_debts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.vat_bad_debts TO service_role;
REVOKE ALL ON TABLE public.vehicle_history_entries FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.vehicle_history_entries TO service_role;
REVOKE ALL ON TABLE public.vehicle_history_photos FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.vehicle_history_photos TO service_role;
REVOKE ALL ON TABLE public.vehicle_history_vehicles FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.vehicle_history_vehicles TO service_role;
REVOKE ALL ON TABLE public.vehicle_history_workers FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.vehicle_history_workers TO service_role;
REVOKE ALL ON TABLE public.whatsapp_webhook_claims FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.whatsapp_webhook_claims TO service_role;
REVOKE ALL ON FUNCTION public.fa_sale_date(xml text, fallback date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ksef_invoice_set_sale_date() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.misk_activity_strip(d jsonb, OUT kept jsonb, OUT removed text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.misk_phone_key(p text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.misk_users_phone_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.miska_learning_category() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.office_document_counters(company_ids text[], d_from date, d_to date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.office_time_auto_add(p_user text, p_company text, p_date date, p_seconds integer) FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.sales_invoices TO service_role;
GRANT SELECT ON TABLE public.sales_invoices TO authenticated;
REVOKE ALL ON FUNCTION public.update_system_settings_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_updated_at_column() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.user_action_add(p_day date, p_user text, p_company text, p_path text, p_action text, p_clicks integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.user_activity_add(p_day date, p_user text, p_company text, p_path text, p_tab text, p_visits integer, p_seconds integer) FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.invoice_contractors TO service_role;
GRANT SELECT ON TABLE public.invoice_contractors TO authenticated;
GRANT ALL ON TABLE public.ksef_imported_invoices TO service_role;
GRANT SELECT ON TABLE public.ksef_imported_invoices TO authenticated;

-- ===== Сума в гривні (net_pln, vat_pln, gross_pln) =====
-- Обчислювані колонки мали 'PLN' як валюту обліку: рахунок у злотих рахувався без курсу. Валюта обліку тут UAH.
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT table_name AS t, column_name AS k, generation_expression AS e
      FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name IN ('sales_invoices', 'ksef_imported_invoices')
       AND column_name IN ('net_pln', 'vat_pln', 'gross_pln') AND is_generated = 'ALWAYS'
       AND generation_expression LIKE '%''PLN''%'
  LOOP
    EXECUTE format('ALTER TABLE public.%I DROP COLUMN %I', c.t, c.k);
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN %I numeric GENERATED ALWAYS AS (%s) STORED',
                   c.t, c.k, replace(c.e, '''PLN''', '''UAH'''));
  END LOOP;
END $$;
ALTER TABLE public.shop_settlement_ops ALTER COLUMN currency SET DEFAULT 'UAH';
ALTER TABLE public.shop_orders ALTER COLUMN currency SET DEFAULT 'UAH';
ALTER TABLE public.office_commissions ALTER COLUMN currency SET DEFAULT 'UAH';
