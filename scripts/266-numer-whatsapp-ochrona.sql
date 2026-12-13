-- 266 (UA): ochrona numeru WhatsApp przed przejęciem przez inne konto (13.12.2026).
--   1. phone_claims – prośba innego konta o numer, który już ktoś ma; właściciel decyduje „to ja” / „to nie ja”
--      (lib/whatsapp/phone-claims.ts). Do decyzji numer zostaje przy obecnym koncie.
--   2. Kopia i usunięcie numeru z kont demo, które mają ten sam numer co prawdziwe konto
--      (formularz „Wypróbuj demo” zapisywał numer bez sprawdzania; wiadomości z WhatsAppa trafiały do demo).
--   3. Trigger na users.phone: konto demo nigdy nie dostaje zajętego numeru (numer znika po cichu),
--      a zwykłe konto nie dostanie numeru innego zwykłego konta (błąd „phone_taken”). Superadmin może mieć
--      ten sam numer co swoje konto klienta.
-- Klucz numeru: same cyfry; 9 cyfr albo 10 cyfr z 0 na początku = numer krajowy bez kierunkowego (UA: +380).
-- Można uruchomić wielokrotnie. Wycofanie: 266-numer-whatsapp-ochrona-ROLLBACK.sql

DO $$
DECLARE user_type text;
BEGIN
  SELECT data_type INTO user_type FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.phone_claims (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      phone text NOT NULL,
      owner_user_id %1$s NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      claimant_user_id %1$s NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      source text,
      status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
      created_at timestamptz NOT NULL DEFAULT now(),
      decided_at timestamptz
    )$f$, COALESCE(user_type, 'text'));
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.phone_demo_backup_266 (
      user_id %1$s PRIMARY KEY,
      phone text NOT NULL,
      saved_at timestamptz NOT NULL DEFAULT now()
    )$f$, COALESCE(user_type, 'text'));
END $$;
CREATE INDEX IF NOT EXISTS phone_claims_owner_idx ON public.phone_claims (owner_user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS phone_claims_claimant_idx ON public.phone_claims (claimant_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS phone_claims_phone_idx ON public.phone_claims (phone, status, created_at DESC);
ALTER TABLE public.phone_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.phone_claims FROM anon, authenticated;
COMMENT ON TABLE public.phone_claims IS 'Prośby innego konta o zajęty numer WhatsApp; decyduje właściciel numeru';
ALTER TABLE public.phone_demo_backup_266 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.phone_demo_backup_266 FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.misk_phone_key(p text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN d = '' THEN NULL
    WHEN length(d) = 9 THEN '380' || d
    WHEN length(d) = 10 AND left(d, 1) = '0' THEN '380' || substr(d, 2)
    ELSE d
  END
  FROM (SELECT regexp_replace(coalesce(p, ''), '\D', '', 'g') AS d) x
$$;

-- 2. Konta demo z numerem prawdziwego konta: kopia, potem numer usunięty
INSERT INTO public.phone_demo_backup_266 (user_id, phone)
SELECT d.id, d.phone FROM public.users d
 WHERE d.is_demo IS TRUE AND d.phone IS NOT NULL
   AND EXISTS (SELECT 1 FROM public.users r
                WHERE r.id <> d.id AND r.is_demo IS NOT TRUE
                  AND public.misk_phone_key(r.phone) = public.misk_phone_key(d.phone))
ON CONFLICT (user_id) DO NOTHING;
UPDATE public.users u SET phone = NULL, updated_at = now()
  FROM public.phone_demo_backup_266 b
 WHERE b.user_id = u.id AND u.is_demo IS TRUE AND u.phone IS NOT NULL;

-- 3. Blokada w bazie (na wypadek nowego miejsca w kodzie, które zapisze numer bez sprawdzenia)
CREATE OR REPLACE FUNCTION public.misk_users_phone_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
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

DROP TRIGGER IF EXISTS misk_users_phone_guard ON public.users;
CREATE TRIGGER misk_users_phone_guard BEFORE INSERT OR UPDATE OF phone, is_demo, role ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.misk_users_phone_guard();
