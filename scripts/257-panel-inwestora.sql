-- Panel inwestora: udziałowcy (kto ma ile udziałów, za co odpowiada, czy widzi panel),
-- wkłady i wypłaty udziałowców oraz ewidencja grantów/dotacji firmy.
-- Tylko dodaje tabele. Można uruchomić wielokrotnie.
BEGIN;
CREATE TABLE IF NOT EXISTS public.investor_stakes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id text REFERENCES public.users(id) ON DELETE SET NULL,
  name text NOT NULL,
  email text,
  share_pct numeric(7,4),
  role_label text,
  responsibility text,
  panel_access boolean NOT NULL DEFAULT true,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_investor_stakes_company ON public.investor_stakes (company_id);
CREATE INDEX IF NOT EXISTS idx_investor_stakes_user ON public.investor_stakes (user_id);
CREATE INDEX IF NOT EXISTS idx_investor_stakes_email ON public.investor_stakes (lower(email));
ALTER TABLE public.investor_stakes ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.investor_flows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  stake_id uuid NOT NULL REFERENCES public.investor_stakes(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('contribution','loan','payout','loan_repayment')),
  amount numeric(15,2) NOT NULL CHECK (amount > 0),
  flow_date date NOT NULL DEFAULT current_date,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  note text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_investor_flows_company ON public.investor_flows (company_id, flow_date DESC);
CREATE INDEX IF NOT EXISTS idx_investor_flows_stake ON public.investor_flows (stake_id);
ALTER TABLE public.investor_flows ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.company_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  program text,
  status text NOT NULL DEFAULT 'opportunity' CHECK (status IN ('opportunity','applied','granted','settling','settled','rejected')),
  amount_requested numeric(15,2),
  amount_granted numeric(15,2),
  amount_received numeric(15,2),
  amount_spent numeric(15,2),
  own_share_pct numeric(5,2),
  apply_deadline date,
  settle_deadline date,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  responsible text,
  link text,
  notes text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_company_grants_company ON public.company_grants (company_id);
ALTER TABLE public.company_grants ENABLE ROW LEVEL SECURITY;
COMMIT;
