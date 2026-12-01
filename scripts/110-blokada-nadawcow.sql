-- 110: zablokowani nadawcy maili na adres firmy (Ustawienia → „Adres e-mail firmy” → „Zablokuj”).
-- sender = pełny adres (jan@bat.pl) albo cała domena (@bat.pl). Maile od nich są pomijane.
CREATE TABLE IF NOT EXISTS public.email_inbound_blocked (
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  sender text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text,
  PRIMARY KEY (company_id, sender)
);
ALTER TABLE public.email_inbound_blocked ENABLE ROW LEVEL SECURITY;
