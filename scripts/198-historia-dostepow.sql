-- ============================================================
-- 198: Historia dostępów firmy (Firma → Dostępy firmy → karta „Historia dostępów”)
--   company_access_events – jeden wpis = jedna zmiana dostępu: zaproszenie, anulowanie zaproszenia,
--   nadanie dostępu, zmiana roli/uprawnień, odebranie dostępu, potwierdzenie udostępnienia.
--   Kto (actor), komu (target), rola i uprawnienia po zmianie; w details m.in. stan przed zmianą.
-- Wpisy dopisuje wyłącznie serwer (klucz serwisowy). Wpisów się nie zmienia ani nie usuwa.
-- Na start przenosi historię z company_invitations (zaproszenia i prośby o dostęp).
-- RLS włączony, bez praw dla anon/authenticated.
-- Idempotentny. Wycofanie: 198-historia-dostepow-ROLLBACK.sql
-- ============================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.company_access_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('invited','invite_revoked','granted','changed','removed','share_confirmed')),
  actor_id text,
  actor_name text,
  target_user_id text,
  target_name text,
  target_email text,
  role text,
  permissions jsonb,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_company_access_events_company ON public.company_access_events(company_id, created_at DESC);

ALTER TABLE public.company_access_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_access_events FROM anon, authenticated;

-- Historia z company_invitations (tylko raz: gdy tabela jest jeszcze pusta)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.company_access_events) THEN
    -- wysłane zaproszenia
    INSERT INTO public.company_access_events (company_id, action, actor_id, actor_name, target_user_id, target_email, role, permissions, details, created_at)
    SELECT i.company_id, 'invited', i.created_by, a.name, NULL, i.email, i.role, to_jsonb(i.permissions),
           jsonb_build_object('invitation_id', i.id, 'backfill', true), i.created_at
    FROM public.company_invitations i
    JOIN public.companies c ON c.id = i.company_id
    LEFT JOIN public.users a ON a.id = i.created_by
    WHERE i.kind = 'invite';
    -- przyjęte zaproszenia i zatwierdzone prośby = nadany dostęp
    INSERT INTO public.company_access_events (company_id, action, actor_id, actor_name, target_user_id, target_name, target_email, role, permissions, details, created_at)
    SELECT i.company_id, 'granted', i.decided_by, d.name, i.user_id, u.name, coalesce(u.email, i.email), i.role, to_jsonb(i.permissions),
           jsonb_build_object('invitation_id', i.id, 'source', CASE WHEN i.kind = 'request' THEN 'join_request' ELSE 'invite' END, 'backfill', true),
           coalesce(i.decided_at, i.created_at)
    FROM public.company_invitations i
    JOIN public.companies c ON c.id = i.company_id
    LEFT JOIN public.users u ON u.id = i.user_id
    LEFT JOIN public.users d ON d.id = i.decided_by
    WHERE i.status = 'accepted';
    -- anulowane zaproszenia
    INSERT INTO public.company_access_events (company_id, action, actor_id, actor_name, target_email, role, permissions, details, created_at)
    SELECT i.company_id, 'invite_revoked', i.decided_by, d.name, i.email, i.role, to_jsonb(i.permissions),
           jsonb_build_object('invitation_id', i.id, 'backfill', true), coalesce(i.decided_at, i.created_at)
    FROM public.company_invitations i
    JOIN public.companies c ON c.id = i.company_id
    LEFT JOIN public.users d ON d.id = i.decided_by
    WHERE i.kind = 'invite' AND i.status = 'revoked';
  END IF;
END $$;

COMMIT;
