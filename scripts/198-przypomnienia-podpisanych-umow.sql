-- 198: Historia przypomnień o brakujących podpisanych umowach (Kadry → Umowy → „Brakujące podpisane umowy”).
--   Przypomnienia idą co 21 dni (dzwonek, e-mail, WhatsApp), dopóki nie ma skanu podpisanej umowy albo ktoś
--   z uprawnieniem Kadry nie wybierze „Nie pilnuj podpisu”. Każde wysłanie, ręczne ponowienie, wyłączenie
--   pilnowania i wgranie skanu to wiersz w historii. Unikalny wpis automatyczny na osobę i dzień = bez dubli z crona.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 198-przypomnienia-podpisanych-umow-ROLLBACK.sql
DO $$
DECLARE company_type text; worker_type text;
BEGIN
  SELECT data_type INTO company_type FROM information_schema.columns WHERE table_schema='public' AND table_name='companies' AND column_name='id';
  SELECT data_type INTO worker_type FROM information_schema.columns WHERE table_schema='public' AND table_name='attendance_workers' AND column_name='id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.hr_contract_sign_reminders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %1$s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      worker_id %2$s NOT NULL REFERENCES public.attendance_workers(id) ON DELETE CASCADE,
      kind text NOT NULL CHECK (kind IN ('auto','manual','cancelled','done')),
      sign_status text,
      sent_at timestamptz NOT NULL DEFAULT now(),
      sent_on date NOT NULL DEFAULT current_date,
      sent_by text,
      channels jsonb NOT NULL DEFAULT '{}'::jsonb,
      recipients text[] NOT NULL DEFAULT '{}',
      message text
    )$f$, company_type, worker_type);
END $$;
CREATE INDEX IF NOT EXISTS idx_hr_sign_reminders_company ON public.hr_contract_sign_reminders(company_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_hr_sign_reminders_worker ON public.hr_contract_sign_reminders(worker_id, sent_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_hr_sign_reminders_auto_day ON public.hr_contract_sign_reminders(worker_id, sent_on) WHERE kind = 'auto';
ALTER TABLE public.hr_contract_sign_reminders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hr_contract_sign_reminders FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on hr_contract_sign_reminders" ON public.hr_contract_sign_reminders;
CREATE POLICY "Service role full access on hr_contract_sign_reminders" ON public.hr_contract_sign_reminders FOR ALL TO service_role USING (true) WITH CHECK (true);
