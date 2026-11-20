-- 017: Zamknięcie bezpośredniego dostępu do bazy kluczem publicznym (anon)
-- Audyt bezpieczeństwa, znalezisko SEC-01 (P0).
--
-- Klucz anon jest publiczny (NEXT_PUBLIC_SUPABASE_ANON_KEY trafia do przeglądarki).
-- Polityki "Allow public ..." z warunkiem true pozwalały każdemu w internecie:
--   * czytać users (e-maile, telefony, hashe haseł), companies, company_users, whatsapp_messages,
--   * dopisać się do dowolnej firmy (INSERT company_users) i założyć konto z dowolną rolą (INSERT users),
--   * zmieniać dane firm (UPDATE companies) i wiadomości WhatsApp.
-- Aplikacja nie używa Supabase Auth: cały dostęp do danych idzie przez API (klucz service_role),
-- które samo sprawdza sesję i dostęp do firmy. Dlatego anon i authenticated nie potrzebują żadnych praw.
--
-- WARUNEK: najpierw wdrożyć kod z PR "zamknięcie publicznego dostępu do bazy" (przeglądarka nie czyta już tabel).
-- Wycofanie: scripts/017-zamkniecie-dostepu-anon-ROLLBACK.sql

BEGIN;

DROP POLICY IF EXISTS "Allow public read users" ON public.users;
DROP POLICY IF EXISTS "Allow public insert users" ON public.users;
DROP POLICY IF EXISTS "Allow public read companies" ON public.companies;
DROP POLICY IF EXISTS "Allow public insert companies" ON public.companies;
DROP POLICY IF EXISTS "Allow public update companies" ON public.companies;
DROP POLICY IF EXISTS "Allow public read company_users" ON public.company_users;
DROP POLICY IF EXISTS "Allow public insert company_users" ON public.company_users;
DROP POLICY IF EXISTS "Allow public read access to whatsapp_messages" ON public.whatsapp_messages;
DROP POLICY IF EXISTS "Allow public insert to whatsapp_messages" ON public.whatsapp_messages;
DROP POLICY IF EXISTS "Allow public update to whatsapp_messages" ON public.whatsapp_messages;
DROP POLICY IF EXISTS "Księgowa widzi swoje kody" ON public.accountant_referral_codes;
DROP POLICY IF EXISTS "Księgowa tworzy swoje kody" ON public.accountant_referral_codes;
DROP POLICY IF EXISTS "Księgowa aktualizuje swoje kody" ON public.accountant_referral_codes;
DROP POLICY IF EXISTS "Użytkownik widzi swoje powiązania" ON public.user_accountants;
DROP POLICY IF EXISTS "System tworzy powiązania" ON public.user_accountants;
DROP POLICY IF EXISTS "Użytkownik usuwa niezablokowane powiązania" ON public.user_accountants;

-- Druga warstwa: role publiczne nie mają żadnych praw do tabel, sekwencji i funkcji w public.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated, PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

-- Nowe tabele też bez praw dla anon/authenticated.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated, PUBLIC;

COMMIT;

-- Weryfikacja (powinno zwrócić błąd "permission denied" dla każdej tabeli):
-- BEGIN; SET LOCAL ROLE anon; SELECT count(*) FROM public.users; ROLLBACK;
