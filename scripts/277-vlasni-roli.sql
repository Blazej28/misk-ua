-- 277: Własne role w Dostępach firmy (prośba użytkownika 14.12): Właściciel / Administrator tworzy swoje role
-- (np. „Kierownik robót”) z nazwą, rolą bazową, uprawnieniami i poziomami modułów, i nadaje je osobom
-- przy zaproszeniu albo w „Zmień uprawnienia”. Zmiana roli od razu zmienia dostęp wszystkich osób z tą rolą.
--  * company_custom_roles: role firmy (access = uprawnienia + wpisy module:<klucz>:<poziom>, jak company_users.permissions)
--  * company_users.custom_role_id, company_invitations.custom_role_id: która własna rola (NULL = ustawione ręcznie)
-- Nowa tabela i dwie kolumny, dane bez zmian. Można uruchomić wielokrotnie. Wycofanie: 277-vlasni-roli-ROLLBACK.sql
BEGIN;

DO $$
DECLARE id_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO id_type
  FROM pg_attribute a WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';

  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.company_custom_roles (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
      description text NULL CHECK (description IS NULL OR char_length(description) <= 300),
      base_role text NOT NULL CHECK (base_role IN ('company_admin', 'hr', 'invoicer', 'viewer', 'employee')),
      access text[] NOT NULL DEFAULT '{}',
      created_by text NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )$f$, id_type);
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS company_custom_roles_name_uq
  ON public.company_custom_roles (company_id, lower(name));

ALTER TABLE public.company_users
  ADD COLUMN IF NOT EXISTS custom_role_id uuid NULL REFERENCES public.company_custom_roles(id) ON DELETE SET NULL;
ALTER TABLE public.company_invitations
  ADD COLUMN IF NOT EXISTS custom_role_id uuid NULL REFERENCES public.company_custom_roles(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS company_users_custom_role_idx
  ON public.company_users (custom_role_id) WHERE custom_role_id IS NOT NULL;

ALTER TABLE public.company_custom_roles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_custom_roles FROM anon, authenticated;

COMMIT;
