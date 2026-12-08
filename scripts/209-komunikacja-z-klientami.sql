-- UA 209 (PL 226): Komunikacja firm z ICH klientami (zadania 28A–28C): nadawcy firm (własny numer / od MiSK / ręcznie),
--   kontakty i zgody klientów, historia wiadomości, szablony powiadomień, bezpieczne linki do plików.
--   Nowe tabele, nie zmienia istniejących danych ani komunikacji MiSKI. Wycofanie: 209-komunikacja-z-klientami-ROLLBACK.sql
BEGIN;

-- Ustawienia firmy: kto może pisać do klientów, adres odpowiedzi e-mail, stawki szacunkowe, limit miesięczny
CREATE TABLE IF NOT EXISTS public.customer_comm_settings (
  company_id TEXT PRIMARY KEY,
  allowed_roles TEXT[] NOT NULL DEFAULT ARRAY['company_owner','company_admin','invoicer'],
  reply_to_email TEXT,
  email_sender_name TEXT,
  price_sms NUMERIC(10,4),
  price_wa NUMERIC(10,4),
  price_wa_template NUMERIC(10,4),
  monthly_limit INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Nadawca firmy dla kanału: własny numer / numer od MiSK / ręcznie. Tokeny zaszyfrowane (secret_sealed).
CREATE TABLE IF NOT EXISTS public.customer_comm_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp','sms','email')),
  mode TEXT NOT NULL DEFAULT 'manual' CHECK (mode IN ('own','misk','manual')),
  provider TEXT NOT NULL DEFAULT 'manual' CHECK (provider IN ('meta','twilio','smsapi','resend','manual')),
  status TEXT NOT NULL DEFAULT 'off' CHECK (status IN ('active','pending','off')),
  sender_number TEXT,
  sender_name TEXT,
  provider_ref TEXT,
  waba_id TEXT,
  account_ref TEXT,
  secret_sealed TEXT,
  request_note TEXT,
  requested_by TEXT,
  requested_at TIMESTAMPTZ,
  activated_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, channel)
);
-- Jeden numer = jedna firma (wiadomość nie może wyjść z numeru innej firmy ani trafić do innej firmy)
CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_comm_provider_ref
  ON public.customer_comm_channels (provider, provider_ref) WHERE provider_ref IS NOT NULL AND status <> 'off';
CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_comm_sender_number
  ON public.customer_comm_channels (channel, sender_number) WHERE sender_number IS NOT NULL AND status <> 'off' AND mode <> 'manual';

-- Kontakt, preferowany kanał i zgody klienta – rozszerzenie istniejącej kartoteki (klucz jak na liście Kontrahenci)
CREATE TABLE IF NOT EXISTS public.customer_contacts (
  company_id TEXT NOT NULL,
  contractor_key TEXT NOT NULL,
  name TEXT,
  phone TEXT,
  email TEXT,
  preferred_channel TEXT CHECK (preferred_channel IN ('whatsapp','sms','email')),
  consent_service BOOLEAN,
  consent_service_at TIMESTAMPTZ,
  consent_service_source TEXT,
  consent_marketing BOOLEAN,
  consent_marketing_at TIMESTAMPTZ,
  consent_marketing_source TEXT,
  notes TEXT,
  updated_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, contractor_key)
);
CREATE INDEX IF NOT EXISTS idx_customer_contacts_phone ON public.customer_contacts (company_id, phone) WHERE phone IS NOT NULL;

-- Historia komunikacji firmy z klientami (wysłane, odebrane, do zatwierdzenia, ręczne)
CREATE TABLE IF NOT EXISTS public.customer_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL,
  contractor_key TEXT,
  direction TEXT NOT NULL CHECK (direction IN ('out','in')),
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp','sms','email')),
  mode TEXT NOT NULL DEFAULT 'api' CHECK (mode IN ('api','manual')),
  provider TEXT,
  status TEXT NOT NULL,
  from_address TEXT,
  to_address TEXT,
  subject TEXT,
  body TEXT NOT NULL DEFAULT '',
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  ref_type TEXT,
  ref_id TEXT,
  ref_label TEXT,
  event TEXT,
  purpose TEXT,
  template_key TEXT,
  dedupe_key TEXT,
  provider_message_id TEXT,
  sender_channel_id UUID,
  sent_by TEXT,
  sent_by_name TEXT,
  approved_by TEXT,
  approved_by_name TEXT,
  error TEXT,
  cost NUMERIC(10,4) NOT NULL DEFAULT 0,
  currency TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  read_at TIMESTAMPTZ,
  confirmed_at TIMESTAMPTZ
);
-- To samo zdarzenie (np. „gotowe do odbioru” dla zlecenia) nie wyjdzie dwa razy
CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_messages_dedupe ON public.customer_messages (company_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
-- Ponowiony webhook nie zapisze odpowiedzi klienta drugi raz
CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_messages_inbound ON public.customer_messages (company_id, provider_message_id) WHERE direction = 'in' AND provider_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_customer_messages_contractor ON public.customer_messages (company_id, contractor_key, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_messages_provider ON public.customer_messages (provider_message_id) WHERE provider_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_customer_messages_status ON public.customer_messages (company_id, status) WHERE status IN ('pending_approval','manual_ready');
CREATE INDEX IF NOT EXISTS idx_customer_messages_inbound ON public.customer_messages (company_id, channel, from_address, created_at DESC) WHERE direction = 'in';

-- Szablony powiadomień o zdarzeniach (treść, automatycznie / do zatwierdzenia, kanał, szablon Meta)
CREATE TABLE IF NOT EXISTS public.customer_msg_templates (
  company_id TEXT NOT NULL,
  event TEXT NOT NULL,
  body TEXT NOT NULL,
  channel TEXT CHECK (channel IN ('whatsapp','sms','email')),
  auto BOOLEAN NOT NULL DEFAULT false,
  active BOOLEAN NOT NULL DEFAULT true,
  wa_template TEXT,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, event)
);

-- Pliki dla klientów i od klientów: dostęp tylko bezpiecznym linkiem /k/<token> z datą ważności
CREATE TABLE IF NOT EXISTS public.customer_shared_files (
  token TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  message_id UUID,
  bucket TEXT NOT NULL,
  path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT,
  size_bytes INTEGER,
  expires_at TIMESTAMPTZ NOT NULL,
  open_count INTEGER NOT NULL DEFAULT 0,
  last_opened_at TIMESTAMPTZ,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_customer_shared_files_company ON public.customer_shared_files (company_id, created_at DESC);

-- Tylko serwer (klucz service role): RLS bez polityk
ALTER TABLE public.customer_comm_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_comm_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_msg_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_shared_files ENABLE ROW LEVEL SECURITY;

COMMIT;
