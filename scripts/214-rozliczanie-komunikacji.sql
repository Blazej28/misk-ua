-- 214: Rozliczanie komunikacji firm z klientami (zadanie 28E): warianty usług, cennik wiadomości wg kanału, kraju
--   i kategorii (koszt dostawcy osobno od ceny dla klienta), saldo firmy z przedpłatą, pakiety, doładowania, limity
--   wydatków, księga operacji z kluczem idempotencji, koszty numerów od MiSK.
--   Rozszerza tabele z 209 (komunikacja z klientami) (customer_messages, customer_comm_channels) – istniejące dane zostają bez zmian.
--   Wszystko domyślnie WYŁĄCZONE: system_settings 'comm_billing' enabled=false, stawki z przykładu nieaktywne.
--   Wycofanie: 214-rozliczanie-komunikacji-ROLLBACK.sql
BEGIN;

-- Warianty usług (Basic / Business / Business Plus): opłaty ustawia superadmin
CREATE TABLE IF NOT EXISTS public.comm_plans (
  code TEXT PRIMARY KEY CHECK (code IN ('basic','business','business_plus')),
  name TEXT NOT NULL,
  description TEXT,
  monthly_fee NUMERIC(12,2) NOT NULL DEFAULT 0,
  number_fee NUMERIC(12,2) NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true,
  sort INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Cennik wiadomości: koszt dostawcy (w walucie dostawcy) i cena dla klienta albo marża %, z datami obowiązywania
CREATE TABLE IF NOT EXISTS public.comm_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan TEXT NOT NULL DEFAULT '*' CHECK (plan IN ('*','basic','business','business_plus')),
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp','sms')),
  country TEXT NOT NULL DEFAULT '*',
  category TEXT NOT NULL CHECK (category IN ('service','utility','marketing','authentication','sms')),
  provider_cost NUMERIC(12,5) NOT NULL DEFAULT 0,
  cost_currency TEXT NOT NULL DEFAULT 'USD',
  client_price NUMERIC(12,4),
  margin_pct NUMERIC(7,2),
  valid_from DATE NOT NULL DEFAULT CURRENT_DATE,
  valid_to DATE,
  active BOOLEAN NOT NULL DEFAULT true,
  note TEXT,
  updated_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (client_price IS NOT NULL OR margin_pct IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_comm_rates_lookup ON public.comm_rates (channel, category, country, plan) WHERE active;

-- Saldo i limity firmy
CREATE TABLE IF NOT EXISTS public.comm_wallets (
  company_id TEXT PRIMARY KEY,
  plan_code TEXT REFERENCES public.comm_plans(code),
  balance NUMERIC(14,4) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL,
  low_balance_threshold NUMERIC(12,2) NOT NULL DEFAULT 0,
  daily_limit NUMERIC(12,2) NOT NULL DEFAULT 0,
  monthly_limit NUMERIC(12,2) NOT NULL DEFAULT 0,
  hourly_messages INTEGER NOT NULL DEFAULT 0,
  daily_messages INTEGER NOT NULL DEFAULT 0,
  blocked BOOLEAN NOT NULL DEFAULT false,
  blocked_reason TEXT,
  low_notified_at TIMESTAMPTZ,
  updated_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Pakiety do kupienia i pakiety kupione przez firmy
CREATE TABLE IF NOT EXISTS public.comm_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp','sms')),
  category TEXT CHECK (category IN ('service','utility','marketing','authentication','sms')),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  price NUMERIC(12,2) NOT NULL CHECK (price >= 0),
  currency TEXT NOT NULL,
  validity_days INTEGER NOT NULL DEFAULT 365 CHECK (validity_days > 0),
  active BOOLEAN NOT NULL DEFAULT true,
  sort INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.comm_company_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL,
  package_id UUID REFERENCES public.comm_packages(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp','sms')),
  category TEXT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  used INTEGER NOT NULL DEFAULT 0 CHECK (used >= 0),
  price NUMERIC(12,2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','used','expired','cancelled')),
  purchased_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ,
  source TEXT NOT NULL DEFAULT 'balance' CHECK (source IN ('balance','payment','admin')),
  created_by TEXT,
  CHECK (used <= quantity)
);
CREATE INDEX IF NOT EXISTS idx_comm_company_packages_active ON public.comm_company_packages (company_id, channel) WHERE status = 'active';

-- Prośby firm o doładowanie / pakiet do opłacenia (superadmin potwierdza wpłatę)
CREATE TABLE IF NOT EXISTS public.comm_topup_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('topup','package')),
  package_id UUID REFERENCES public.comm_packages(id) ON DELETE SET NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','cancelled')),
  note TEXT,
  requested_by TEXT,
  requested_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_by TEXT,
  decided_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_comm_topup_requests_pending ON public.comm_topup_requests (created_at DESC) WHERE status = 'pending';

-- Księga operacji salda. Ten sam klucz idempotencji nie może się powtórzyć (brak podwójnych naliczeń).
CREATE TABLE IF NOT EXISTS public.comm_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('topup','package_buy','package_use','package_return','hold','release','charge_diff','refund_diff','number_fee','plan_fee','adjustment')),
  amount NUMERIC(12,4) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL,
  balance_after NUMERIC(12,4),
  message_id UUID,
  package_id UUID,
  idempotency_key TEXT NOT NULL,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  note TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_comm_ledger_key ON public.comm_ledger (idempotency_key);
CREATE INDEX IF NOT EXISTS idx_comm_ledger_company ON public.comm_ledger (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_comm_ledger_message ON public.comm_ledger (message_id) WHERE message_id IS NOT NULL;

-- Wiadomości: cena naliczona klientowi i rzeczywisty koszt dostawcy osobno
ALTER TABLE public.customer_messages
  ADD COLUMN IF NOT EXISTS bill_status TEXT,
  ADD COLUMN IF NOT EXISTS bill_plan TEXT,
  ADD COLUMN IF NOT EXISTS bill_category TEXT,
  ADD COLUMN IF NOT EXISTS bill_country TEXT,
  ADD COLUMN IF NOT EXISTS bill_units INTEGER,
  ADD COLUMN IF NOT EXISTS bill_hold NUMERIC(12,4),
  ADD COLUMN IF NOT EXISTS bill_price NUMERIC(12,4),
  ADD COLUMN IF NOT EXISTS bill_package_id UUID,
  ADD COLUMN IF NOT EXISTS provider_cost NUMERIC(12,5),
  ADD COLUMN IF NOT EXISTS provider_cost_currency TEXT,
  ADD COLUMN IF NOT EXISTS provider_cost_source TEXT,
  ADD COLUMN IF NOT EXISTS provider_billable BOOLEAN;
CREATE INDEX IF NOT EXISTS idx_customer_messages_bill ON public.customer_messages (bill_status, sent_at) WHERE bill_status IN ('held','charged');
CREATE INDEX IF NOT EXISTS idx_customer_messages_api_sent ON public.customer_messages (company_id, sent_at DESC) WHERE mode = 'api' AND direction = 'out';

-- Numery od MiSK: koszt utrzymania u dostawcy i opłata miesięczna dla firmy (pusta = opłata z wariantu)
ALTER TABLE public.customer_comm_channels
  ADD COLUMN IF NOT EXISTS number_cost NUMERIC(12,4),
  ADD COLUMN IF NOT EXISTS number_cost_currency TEXT,
  ADD COLUMN IF NOT EXISTS number_price NUMERIC(12,2);

-- Atomowa operacja na saldzie: blokada wiersza firmy, klucz idempotencji, brak salda i limity kwotowe.
CREATE OR REPLACE FUNCTION public.comm_wallet_apply(
  p_company TEXT, p_currency TEXT, p_amount NUMERIC, p_kind TEXT, p_key TEXT,
  p_allow_negative BOOLEAN DEFAULT false, p_check_limits BOOLEAN DEFAULT false,
  p_message_id UUID DEFAULT NULL, p_package_id UUID DEFAULT NULL, p_meta JSONB DEFAULT '{}'::jsonb,
  p_note TEXT DEFAULT NULL, p_created_by TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  w public.comm_wallets%ROWTYPE;
  v_spent_day NUMERIC; v_spent_month NUMERIC; v_new NUMERIC;
BEGIN
  INSERT INTO public.comm_wallets (company_id, currency) VALUES (p_company, p_currency) ON CONFLICT (company_id) DO NOTHING;
  SELECT * INTO w FROM public.comm_wallets WHERE company_id = p_company FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.comm_ledger WHERE idempotency_key = p_key) THEN
    RETURN jsonb_build_object('ok', true, 'duplicate', true, 'balance', w.balance);
  END IF;
  IF p_amount < 0 AND p_check_limits THEN
    IF w.blocked THEN RETURN jsonb_build_object('ok', false, 'reason', 'blocked', 'balance', w.balance); END IF;
    SELECT COALESCE(SUM(-amount), 0) INTO v_spent_day FROM public.comm_ledger
      WHERE company_id = p_company AND kind IN ('hold','release','charge_diff','refund_diff')
        AND created_at >= date_trunc('day', now() AT TIME ZONE 'Europe/Kyiv') AT TIME ZONE 'Europe/Kyiv';
    IF w.daily_limit > 0 AND v_spent_day - p_amount > w.daily_limit THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'daily_limit', 'balance', w.balance);
    END IF;
    SELECT COALESCE(SUM(-amount), 0) INTO v_spent_month FROM public.comm_ledger
      WHERE company_id = p_company AND kind IN ('hold','release','charge_diff','refund_diff')
        AND created_at >= date_trunc('month', now() AT TIME ZONE 'Europe/Kyiv') AT TIME ZONE 'Europe/Kyiv';
    IF w.monthly_limit > 0 AND v_spent_month - p_amount > w.monthly_limit THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'monthly_limit', 'balance', w.balance);
    END IF;
  END IF;
  v_new := w.balance + p_amount;
  IF p_amount < 0 AND NOT p_allow_negative AND v_new < 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'balance', 'balance', w.balance);
  END IF;
  UPDATE public.comm_wallets SET balance = v_new, updated_at = now(),
    low_notified_at = CASE WHEN v_new > low_balance_threshold THEN NULL ELSE low_notified_at END
    WHERE company_id = p_company;
  INSERT INTO public.comm_ledger (company_id, kind, amount, currency, balance_after, message_id, package_id, idempotency_key, meta, note, created_by)
    VALUES (p_company, p_kind, p_amount, w.currency, v_new, p_message_id, p_package_id, p_key, COALESCE(p_meta, '{}'::jsonb), p_note, p_created_by);
  RETURN jsonb_build_object('ok', true, 'balance', v_new, 'threshold', w.low_balance_threshold, 'low_notified_at', w.low_notified_at);
END $$;

-- Wiadomość z pakietu: najpierw pakiet, który wygasa najwcześniej. Ten sam klucz = ta sama wiadomość, bez drugiego zużycia.
CREATE OR REPLACE FUNCTION public.comm_package_take(
  p_company TEXT, p_channel TEXT, p_category TEXT, p_units INTEGER, p_key TEXT, p_message_id UUID
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p public.comm_company_packages%ROWTYPE;
  v_existing UUID;
BEGIN
  SELECT package_id INTO v_existing FROM public.comm_ledger WHERE idempotency_key = p_key;
  IF FOUND THEN RETURN v_existing; END IF;
  SELECT * INTO p FROM public.comm_company_packages
    WHERE company_id = p_company AND channel = p_channel AND status = 'active'
      AND (category IS NULL OR category = p_category)
      AND (expires_at IS NULL OR expires_at > now())
      AND quantity - used >= p_units
    ORDER BY expires_at NULLS LAST, purchased_at
    LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  UPDATE public.comm_company_packages SET used = used + p_units,
    status = CASE WHEN used + p_units >= quantity THEN 'used' ELSE status END
    WHERE id = p.id;
  INSERT INTO public.comm_ledger (company_id, kind, amount, currency, message_id, package_id, idempotency_key, meta)
    VALUES (p_company, 'package_use', 0, p.currency, p_message_id, p.id, p_key, jsonb_build_object('units', p_units, 'category', p_category));
  RETURN p.id;
END $$;

-- Zwrot wiadomości do pakietu (wysyłka nie wyszła). Ten sam klucz zwrotu nie zadziała dwa razy.
CREATE OR REPLACE FUNCTION public.comm_package_return(p_take_key TEXT, p_return_key TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  l public.comm_ledger%ROWTYPE;
  v_units INTEGER;
BEGIN
  SELECT * INTO l FROM public.comm_ledger WHERE idempotency_key = p_take_key;
  IF NOT FOUND OR l.package_id IS NULL THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.comm_ledger WHERE idempotency_key = p_return_key) THEN RETURN false; END IF;
  v_units := COALESCE((l.meta->>'units')::INTEGER, 1);
  UPDATE public.comm_company_packages SET used = GREATEST(0, used - v_units),
    status = CASE WHEN status = 'used' THEN 'active' ELSE status END
    WHERE id = l.package_id;
  INSERT INTO public.comm_ledger (company_id, kind, amount, currency, message_id, package_id, idempotency_key, meta)
    VALUES (l.company_id, 'package_return', 0, l.currency, l.message_id, l.package_id, p_return_key, l.meta);
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.comm_wallet_apply(TEXT, TEXT, NUMERIC, TEXT, TEXT, BOOLEAN, BOOLEAN, UUID, UUID, JSONB, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.comm_package_take(TEXT, TEXT, TEXT, INTEGER, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.comm_package_return(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.comm_wallet_apply(TEXT, TEXT, NUMERIC, TEXT, TEXT, BOOLEAN, BOOLEAN, UUID, UUID, JSONB, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.comm_package_take(TEXT, TEXT, TEXT, INTEGER, TEXT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.comm_package_return(TEXT, TEXT) TO service_role;

ALTER TABLE public.comm_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comm_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comm_wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comm_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comm_company_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comm_topup_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comm_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.comm_plans, public.comm_rates, public.comm_wallets, public.comm_packages,
  public.comm_company_packages, public.comm_topup_requests, public.comm_ledger FROM anon, authenticated;

-- Warianty: nazwy i opisy, opłaty 0 (ustawia superadmin w /nimda/komunikacja-klientow → Cennik)
INSERT INTO public.comm_plans (code, name, description, sort) VALUES
  ('basic', 'Basic', 'MiSKA готує повідомлення, підприємець надсилає його вручну зі свого телефону.', 1),
  ('business', 'Business', 'Власний номер компанії, підключений до MiSK, і автоматична комунікація. Провайдер (Meta/оператор) виставляє рахунок компанії напряму.', 2),
  ('business_plus', 'Business Plus', 'Окремий номер від MiSK і автоматична комунікація. Витрати провайдера покриває MiSK і списує їх з балансу компанії.', 3)
ON CONFLICT (code) DO NOTHING;

-- Przykładowe stawki z analizy 28E (Meta od 1.10.2026, Twilio XI 2026), ceny w UAH – NIEAKTYWNE, do sprawdzenia i włączenia przez superadmina
INSERT INTO public.comm_rates (plan, channel, country, category, provider_cost, cost_currency, client_price, active, note) VALUES
  ('business_plus', 'whatsapp', 'UA', 'service', 0, 'USD', 1.00, false, 'Відповідь у вікні 24 год – у Meta безкоштовна'),
  ('business_plus', 'whatsapp', 'UA', 'utility', 0.0298, 'USD', 2.50, false, 'Сервісний шаблон поза вікном 24 год'),
  ('business_plus', 'whatsapp', 'UA', 'marketing', 0.0860, 'USD', 6.00, false, 'Маркетинговий шаблон'),
  ('business_plus', 'whatsapp', 'UA', 'authentication', 0.0298, 'USD', 2.50, false, 'Шаблон автентифікації'),
  ('business_plus', 'sms', 'UA', 'sms', 0.2268, 'USD', 13.00, false, 'Twilio, 1 сегмент (дорого – розглянути місцевого провайдера)'),
  ('business', 'whatsapp', '*', 'service', 0, 'USD', 0.20, false, 'Плата платформи MiSK (Meta виставляє рахунок компанії)'),
  ('business', 'whatsapp', '*', 'utility', 0, 'USD', 0.30, false, 'Плата платформи MiSK (Meta виставляє рахунок компанії)'),
  ('business', 'whatsapp', '*', 'marketing', 0, 'USD', 0.30, false, 'Плата платформи MiSK (Meta виставляє рахунок компанії)'),
  ('business', 'sms', '*', 'sms', 0, 'USD', 0.20, false, 'Плата платформи MiSK (оператор виставляє рахунок компанії)');

INSERT INTO public.system_settings (key, value, description)
VALUES ('comm_billing', '{"enabled":false,"fx":{"USD":41.5,"EUR":48,"UAH":1},"globalDailyCap":0,"settleAfterHours":48}',
        'Rozliczanie SMS/WhatsApp firm (28E): włączenie, kursy walut kosztów dostawców do waluty wersji, dzienny limit kosztów MiSK, rozliczenie wiadomości bez statusu po X h')
ON CONFLICT (key) DO NOTHING;

COMMIT;
