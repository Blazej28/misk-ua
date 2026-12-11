-- ============================================================
-- 250: Продаж через інтернет (Prom.ua, Rozetka, LiqPay, WayForPay, PayPal) + склад FIFO
--   shop_connections     – підключення фірми: Prom.ua (API-токен), Rozetka (логін і пароль продавця), PayPal (API); ключі зашифровані
--   shop_orders          – замовлення з майданчика: покупець, позиції, оплата, привʼязаний рахунок
--   shop_settlement_ops  – операції операторів: оплата покупця, повернення, комісія, виплата на рахунок
--   sales_invoice_payments.source – нові значення 'paypal', 'liqpay', 'wayforpay', 'prom', 'rozetka'
--   warehouse_moves.sale_ref / shop_order_id – видача зі складу за рахунком продажу (FIFO)
--   warehouse_sale_scans – які рахунки продажу склад уже переглянув і які позиції не розпізнав
-- Ідемпотентний. Відкат: 250-prodazh-cherez-internet-fifo-ROLLBACK.sql
-- ============================================================
BEGIN;
DO $$
DECLARE id_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO id_type
  FROM pg_attribute a WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.shop_connections (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      platform text NOT NULL,
      account_name text,
      external_account_id text,
      access_token_enc text,
      refresh_token_enc text,
      token_expires_at timestamptz,
      client_id text,
      client_secret_enc text,
      sandbox boolean NOT NULL DEFAULT false,
      settings jsonb NOT NULL DEFAULT '{}'::jsonb,
      sync_from date,
      last_sync_at timestamptz,
      last_error text,
      created_by text,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )$f$, id_type);
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.shop_orders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      connection_id uuid REFERENCES public.shop_connections(id) ON DELETE SET NULL,
      platform text NOT NULL,
      external_id text NOT NULL,
      order_date date NOT NULL,
      status text,
      buyer_login text,
      buyer_name text,
      buyer_email text,
      buyer_company text,
      buyer_nip text,
      buyer_address text,
      buyer_postal_code text,
      buyer_city text,
      buyer_country text,
      invoice_required boolean NOT NULL DEFAULT false,
      payment_id text,
      payment_provider text,
      payment_type text,
      paid_amount numeric(15,2),
      total numeric(15,2) NOT NULL DEFAULT 0,
      delivery_cost numeric(15,2) NOT NULL DEFAULT 0,
      currency text NOT NULL DEFAULT 'PLN',
      marketplace text,
      lines jsonb NOT NULL DEFAULT '[]'::jsonb,
      invoice_source text CHECK (invoice_source IN ('app', 'ksef')),
      invoice_id uuid,
      invoice_number text,
      invoice_mode text CHECK (invoice_mode IN ('matched', 'issued', 'manual')),
      ignored boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )$f$, id_type);
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.shop_settlement_ops (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      connection_id uuid REFERENCES public.shop_connections(id) ON DELETE SET NULL,
      provider text NOT NULL,
      dedupe_key text NOT NULL,
      kind text NOT NULL CHECK (kind IN ('payment', 'refund', 'fee', 'payout', 'other')),
      op_type text,
      occurred_at timestamptz NOT NULL,
      op_date date NOT NULL,
      amount numeric(15,2) NOT NULL,
      currency text NOT NULL DEFAULT 'PLN',
      fee numeric(15,2),
      external_id text,
      payment_id text,
      order_external_id text,
      payout_id text,
      wallet text,
      participant text,
      description text,
      order_id uuid REFERENCES public.shop_orders(id) ON DELETE SET NULL,
      invoice_source text CHECK (invoice_source IN ('app', 'ksef', 'archive')),
      invoice_id uuid,
      invoice_number text,
      sales_payment_id uuid REFERENCES public.sales_invoice_payments(id) ON DELETE SET NULL,
      payout_op_id uuid,
      bank_transaction_id uuid REFERENCES public.bank_transactions(id) ON DELETE SET NULL,
      status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'matched', 'ignored')),
      created_at timestamptz NOT NULL DEFAULT now()
    )$f$, id_type);
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.warehouse_sale_scans (
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      sale_ref text NOT NULL,
      invoice_number text,
      issue_date date,
      lines integer NOT NULL DEFAULT 0,
      unmatched jsonb NOT NULL DEFAULT '[]'::jsonb,
      scanned_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (company_id, sale_ref)
    )$f$, id_type);
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_shop_connections_account ON public.shop_connections(company_id, platform, coalesce(external_account_id, ''));
CREATE UNIQUE INDEX IF NOT EXISTS uq_shop_orders_external ON public.shop_orders(company_id, platform, external_id);
CREATE INDEX IF NOT EXISTS idx_shop_orders_company_date ON public.shop_orders(company_id, order_date DESC);
CREATE INDEX IF NOT EXISTS idx_shop_orders_payment ON public.shop_orders(company_id, payment_id) WHERE payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_shop_orders_invoice ON public.shop_orders(invoice_id) WHERE invoice_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_shop_ops_dedupe ON public.shop_settlement_ops(company_id, dedupe_key);
CREATE INDEX IF NOT EXISTS idx_shop_ops_company_date ON public.shop_settlement_ops(company_id, op_date DESC);
CREATE INDEX IF NOT EXISTS idx_shop_ops_payment ON public.shop_settlement_ops(company_id, payment_id) WHERE payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_shop_ops_payout ON public.shop_settlement_ops(payout_op_id) WHERE payout_op_id IS NOT NULL;

ALTER TABLE public.sales_invoice_payments DROP CONSTRAINT IF EXISTS sales_invoice_payments_source_check;
ALTER TABLE public.sales_invoice_payments ADD CONSTRAINT sales_invoice_payments_source_check
  CHECK (source IN ('manual', 'bank_file', 'bank_api', 'import', 'payu', 'paypal', 'liqpay', 'wayforpay', 'prom', 'rozetka'));

-- Видача зі складу за рахунком продажу: sale_ref = 'app:<id рахунку>' або 'ksef:<id імпортованого рахунку>'
ALTER TABLE public.warehouse_moves ADD COLUMN IF NOT EXISTS sale_ref text;
ALTER TABLE public.warehouse_moves ADD COLUMN IF NOT EXISTS shop_order_id uuid REFERENCES public.shop_orders(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_warehouse_moves_sale_line ON public.warehouse_moves(company_id, sale_ref, line_no) WHERE sale_ref IS NOT NULL;

ALTER TABLE public.shop_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_settlement_ops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouse_sale_scans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shop_connections, public.shop_orders, public.shop_settlement_ops, public.warehouse_sale_scans FROM anon, authenticated;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['shop_connections', 'shop_orders', 'shop_settlement_ops', 'warehouse_sale_scans'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = t AND policyname = 'Service role full access on ' || t) THEN
      EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'Service role full access on ' || t, t);
    END IF;
  END LOOP;
END $$;
COMMIT;
