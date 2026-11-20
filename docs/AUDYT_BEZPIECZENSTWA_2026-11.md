# Audyt bezpieczeństwa i wydajności – Moja Super Księgowa (MSK)

Data: 20.11.2026
Zakres: całe repozytorium `Blazej28/v0-twoja-super-ksiegowa` (jedyne repozytorium aplikacji), projekt Vercel `v0-twoja-super-ksiegowa` (zespół RAMA, domena twojasuperksiegowa.pl), baza Supabase „TSK-Database”, integracje KSeF 2.0, Twilio WhatsApp, Vercel Blob, AI Gateway (OCR i asystent).

Raport nie zawiera sekretów ani danych klientów. Liczby rekordów podano tylko po to, żeby pokazać skalę problemu.

## 1. Podsumowanie

| Priorytet | Znalezione | Naprawione i potwierdzone testami | Otwarte |
|---|---|---|---|
| P0 | 9 | 9 | 0 |
| P1 | 9 | 8 | 1 |
| P2 | 16 | 1 | 15 |
| P3 | 7 | 0 | 7 |

Najważniejsze:

1. **Baza była otwarta dla każdego w internecie** (SEC-01). Publiczny klucz Supabase plus polityki „Allow public” pozwalały czytać wszystkich użytkowników razem z hashami haseł i dopisać się do dowolnej firmy. Kod przestał korzystać z tego klucza (PR #48), a 20.11.2026 o 23:04 zamknięto dostęp w bazie skryptem `scripts/017-zamkniecie-dostepu-anon.sql`. Weryfikacja: 0 polityk „Allow public”, 0 uprawnień dla ról `anon` i `authenticated`.
2. **Około 65 tras API działało bez logowania** (SEC-02). Teraz każda trasa poza krótką listą publicznych wymaga ważnej sesji (PR #46, `proxy.ts`).
3. **Dane innych firm były dostępne po zmianie `company_id`** (SEC-07 do SEC-10). Teraz każda trasa sprawdza dostęp do firmy po stronie serwera (PR #51).
4. **Webhook WhatsApp nie sprawdzał podpisu Twilio** i pozwalał wyciągnąć klucz Twilio (SEC-03, SEC-04). Naprawione w PR #50, przy okazji naprawiony bot, który nie działał od maja (STAB-01).
5. **Role w Fakturach i KSeF nie były sprawdzane** (SEC-14). Naprawione w PR #53.
6. **Zależności z 5 krytycznymi CVE** (DEP-01): zaktualizowane w PR #57.

Wymaga działania właściciela: **zmienić hasło konta superadministratora** (SEC-15), bo pojawiło się ono w historii czatu.

## 2. Architektura (stan faktyczny)

- Next.js 16 (App Router), React 19, TypeScript, pnpm. Hosting Vercel, automatyczne wdrożenie z gałęzi `main`.
- Własne logowanie: tabela `users` (bcrypt), podpisane HMAC ciasteczko `sk_session` (`lib/auth/session-token.ts`). Supabase Auth nie jest używany.
- Wszystkie trasy API łączą się z bazą kluczem `service_role` (`createServiceRoleClient`), więc RLS ich nie chroni. Kontrola dostępu musi być w kodzie: `proxy.ts` (sesja), `lib/auth/company-access.ts` (firma, rola, uprawnienie), `lib/invoicing/api-guard.ts`.
- Role globalne: tylko `super_admin`. Role w firmie (`company_users.role`) i uprawnienia (`company_users.permissions`, `lib/team.ts`): `invoices`, `finance`, `ksef`, `documents`, `hr`, `team` i inne.
- Integracje: KSeF 2.0 (`lib/ksef/*`), Twilio (`app/api/whatsapp/*`), Vercel Blob (store prywatny), AI Gateway `openai/gpt-4o`, crony w `vercel.json` (KSeF 05:00, dzienne 07:00).

## 3. Znaleziska P0 (wszystkie naprawione)

### SEC-01 Baza dostępna publicznym kluczem
- **Lokalizacja:** polityki RLS „Allow public …” na `users`, `companies`, `company_users`, `whatsapp_messages`, polityki na `accountant_referral_codes` i `user_accountants`; klient anon w `lib/supabase/client.ts` używany m.in. w `app/(dashboard)/whatsapp/page.tsx`, `app/api/auth/register/route.ts`, `app/api/company/route.ts`, `app/api/hr/*`, `lib/companies.ts`.
- **Scenariusz:** ktokolwiek bierze `NEXT_PUBLIC_SUPABASE_ANON_KEY` ze strony i wywołuje REST Supabase. Test w bazie (`SET LOCAL ROLE anon`) pokazał dostęp do wszystkich użytkowników z hashami haseł, wszystkich firm, wszystkich powiązań i wszystkich wiadomości WhatsApp oraz możliwość `INSERT company_users` (dopisanie się do dowolnej firmy jako właściciel) i `UPDATE companies`.
- **Wpływ:** pełny wyciek danych i przejęcie każdej firmy.
- **Poprawka:** PR #48 (kod korzysta z API i klucza serwisowego); skrypt `scripts/017-zamkniecie-dostepu-anon.sql` usuwa polityki i odbiera prawa `anon`/`authenticated`, także dla przyszłych tabel. Wycofanie: `scripts/017-zamkniecie-dostepu-anon-ROLLBACK.sql`.
- **Weryfikacja:** `has_table_privilege('anon','public.users','select') = false`, `role_table_grants` dla anon/authenticated = 0, brak polityk „Allow public”. Logi produkcji po zmianie bez błędów uprawnień.
- **Status:** naprawione (kod scalony, SQL uruchomiony na produkcji 20.11.2026).

### SEC-02 Trasy API bez logowania
- **Lokalizacja:** ok. 65 plików `app/api/**/route.ts` bez sprawdzenia sesji.
- **Scenariusz:** `curl https://twojasuperksiegowa.pl/api/...` bez ciasteczka zwracał dane.
- **Wpływ:** odczyt i zmiana danych bez konta.
- **Poprawka:** PR #46: `proxy.ts` odrzuca każde żądanie `/api/*` bez ważnej sesji (401), wyjątki w `lib/auth/api-access.ts` (logowanie, rejestracja, webhook Twilio, crony z `CRON_SECRET`, publiczny podgląd faktury po tokenie).
- **Weryfikacja:** `tests/proxy.test.ts` (40 testów), na produkcji API bez sesji zwraca 401.
- **Status:** naprawione.

### SEC-03 Webhook WhatsApp bez podpisu Twilio
- **Lokalizacja:** `app/api/whatsapp/webhook/route.ts`.
- **Scenariusz:** dowolny POST udający Twilio z cudzym numerem telefonu wrzucał dokument do firmy tej osoby albo wyciągał odpowiedzi bota (np. kwoty podatków).
- **Wpływ:** podszywanie się pod klienta, wstrzykiwanie dokumentów, wyciek danych finansowych.
- **Poprawka:** PR #50: weryfikacja `X-Twilio-Signature` (`lib/whatsapp/twilio-security.ts`), 403 bez podpisu; deduplikacja po `MessageSid`.
- **Weryfikacja:** `tests/twilio-security.test.ts`, `tests/whatsapp-webhook.test.ts`.
- **Status:** naprawione.

### SEC-04 Wyciek klucza Twilio przez adres mediów
- **Lokalizacja:** `app/api/whatsapp/webhook/route.ts` (pobieranie `MediaUrl` z nagłówkiem Basic), `app/api/migrate-media/route.ts`.
- **Scenariusz:** sfałszowany webhook z `MediaUrl` wskazującym na serwer atakującego. Serwer wysyłał tam `Authorization: Basic <SID:token>`.
- **Wpływ:** przejęcie konta Twilio (wysyłka wiadomości, odczyt historii).
- **Poprawka:** PR #50: klucz wysyłany tylko na `https://api.twilio.com/2010-04-01/Accounts/<nasz SID>/Messages/.../Media/...` (`isAllowedTwilioMediaUrl`), limit 16 MB, maks. 10 plików, timeout 15 s.
- **Weryfikacja:** testy jednostkowe allowlisty.
- **Status:** naprawione. **Zalecenie:** jeśli webhook był publicznie znany, zrotować token Twilio.

### SEC-05 `/api/media` jako otwarte proxy Twilio
- **Lokalizacja:** `app/api/media/[...path]/route.ts`.
- **Scenariusz:** pobranie dowolnego załącznika z konta Twilio bez logowania; odpowiedź z `Cache-Control: public`.
- **Poprawka:** PR #50: tylko ścieżki mediów, sprawdzenie dostępu do firmy wiadomości, `Cache-Control: private`.
- **Status:** naprawione.

### SEC-07 IDOR: dane innej firmy po zmianie identyfikatora
- **Lokalizacja:** ok. 60 tras, m.in. `app/api/documents`, `app/api/invoicing/*`, `app/api/ksef/*`, `app/api/hr/*`, `app/api/tax-obligations`, `app/api/company/[id]`, `app/api/whatsapp/send`.
- **Scenariusz:** zalogowany użytkownik firmy A podaje `company_id` firmy B.
- **Wpływ:** odczyt i zmiana faktur, dokumentów, danych kadrowych innej firmy.
- **Poprawka:** PR #51: `requireCompanyAccess`, `requireRowCompanyAccess`, `requireSelf` (`lib/auth/company-access.ts`) na początku każdej trasy.
- **Weryfikacja:** `tests/idor-routes.test.ts`, `tests/company-access.test.ts`, statyczny `tests/route-guards.test.ts` (każda trasa ma strażnika).
- **Status:** naprawione.

### SEC-08 Rola brana z parametru żądania
- **Lokalizacja:** `app/api/ai-center/*`, `app/api/ai-approval-queue/route.ts` (`user_role` z query).
- **Scenariusz:** `?user_role=super_admin` dawało widok administratora.
- **Poprawka:** PR #51: rola i użytkownik tylko z sesji. Test w `tests/route-guards.test.ts` pilnuje, żeby żadna trasa nie czytała `user_role` z żądania.
- **Status:** naprawione.

### SEC-09 Administrator biura widział wszystkie firmy
- **Lokalizacja:** `lib/session.ts` (`GLOBAL_ROLES` zawierało `accountant_admin`), `app/api/documents/route.ts` (`allCompanies=true`).
- **Poprawka:** PR #51: `GLOBAL_ROLES = {super_admin}`, lista dokumentów zawężona do firm użytkownika.
- **Status:** naprawione.

### SEC-10 Przypisanie księgowej do dowolnej firmy
- **Lokalizacja:** `app/api/user-accountants/*`, `app/api/companies/route.ts` (`accountantId` w body).
- **Poprawka:** PR #51: wymagane uprawnienie `team` w firmie docelowej.
- **Status:** naprawione.

### SEC-06 / STAB-01 (P1, opisane tutaj, bo w tym samym PR)
- **SEC-06:** `app/api/migrate-media/route.ts` logował początek tokenu Twilio, `app/api/whatsapp/test` działał na produkcji. Teraz migracja tylko dla superadministratora, bez logowania tokenu, trasa testowa wyłączona na produkcji (PR #50). **Naprawione.**
- **STAB-01:** webhook odwoływał się do niezdefiniowanej zmiennej `supabase` w `findUserByPhone` i `updatePreviousDocumentWithCompany`, więc bot nie odpowiadał od maja 2026 (ostatnia wiadomość w bazie: 23.05.2026). Naprawione w PR #50, test `tests/whatsapp-webhook.test.ts`. **Naprawione.**

## 4. Znaleziska P1

| ID | Problem | Lokalizacja | Poprawka | Status |
|---|---|---|---|---|
| SEC-11 | Rola z ciasteczka zamiast z bazy: odebranie roli działało dopiero po wylogowaniu | `lib/session.ts` `getRequestUser` | Zawsze odczyt z bazy (PR #51) | Naprawione, test w `tests/permissions.test.ts` |
| SEC-12 | Rejestracja z cudzym NIP tworzyła drugą firmę z nową osobą jako właścicielem | `app/api/auth/register/route.ts:49-60` | 409 i prośba o zaproszenie (PR #51) | Naprawione |
| SEC-14 | Uprawnienia z panelu Zespół nie były sprawdzane w Fakturach, Banku, JPK, KSeF | `lib/invoicing/api-guard.ts`, `app/api/ksef/*` | `guardCompany(companyId, permission)` (PR #53) | Naprawione, 7 testów w `tests/permissions.test.ts` |
| DEP-01 | 117 podatności zależności, 5 krytycznych (`next` < 16.4) | `package.json` | `next` 16.4.5, xmldom, fast-xml-parser, axios, blob, overrides (PR #57) | Naprawione: `pnpm audit --prod` 117 → 31, 0 krytycznych; testy i build przechodzą |
| SEC-15 | Hasło superadministratora pojawiło się w historii czatu | konto superadministratora | **Zmienić hasło**, wylogować sesje (zmiana `SESSION_SECRET` unieważnia wszystkie) | **Otwarte, wymaga właściciela** |
| STAB-02 | Upload do Vercel Blob z `access: 'public'`, a store jest prywatny: zapis dokumentu kończy się błędem | `app/api/documents/upload/route.ts:87`, `app/api/whatsapp/webhook/route.ts:159`, `app/api/migrate-media/route.ts:101` | `access: 'private'` i serwowanie przez trasę z kontrolą dostępu (jak `/api/media`) | Naprawione (PR #65): `putPrivateFile` + `/api/files` z kontrolą dostępu, `tests/private-files.test.ts` |
| STAB-03 | W bazie produkcyjnej brakuje tabel używanych przez kod (m.in. `insurance_policies`, `documents`, `invoices`, tabele HR, `employees`, `monthly_accounting_periods`) | `app/api/insurance-policies/route.ts` i inne; błąd PGRST205 w logach | Ustalić, które moduły są aktywne; dla aktywnych dodać migracje, nieaktywne ukryć w menu | Naprawione dla modułów Dokumenty, Polisy, Kadry/Płace (PR #65, `scripts/020-dokumenty-polisy-kadry.sql` uruchomiony 20.11.2026, 14 tabel). Pozostałe brakujące tabele należą do nieużywanego kodu (stary import KSeF `invoices`, trasa debug, moduł finansowy) albo do skryptu 019 (wyciągi) |

## 5. Znaleziska P2 (zamiast ticketów w Jirze)

Jira nie jest podłączona, dlatego P2 i P3 są opisane tutaj. Każdy wiersz można przenieść 1:1 do ticketu.

| ID | Problem | Lokalizacja | Scenariusz i wpływ | Proponowana poprawka | Weryfikacja |
|---|---|---|---|---|---|
| SEC-13 | Trasa `verify-password` pozwalała sprawdzać hasła bez limitu (ułatwienie zgadywania) | `app/api/auth/verify-password/route.ts` | Zgadywanie hasła z pominięciem limitu logowania | Trasa wyłączona, zwraca 410 (PR #51) | **Naprawione**, `route-guards.test.ts` |
| P2-01 | Build ignoruje błędy TypeScript (262 istniejące błędy) | `next.config.mjs:4` | Błędy typów trafiają na produkcję (np. STAB-01) | Naprawiać błędy etapami, potem `ignoreBuildErrors: false`; `tsc --noEmit` w CI | `pnpm tsc` = 0 błędów |
| P2-02 | Brak nagłówków bezpieczeństwa (CSP, HSTS, X-Frame-Options, Referrer-Policy) | `next.config.mjs` | Clickjacking, słabsza ochrona przed XSS | `headers()` w configu; CSP najpierw w trybie Report-Only | `curl -I` pokazuje nagłówki |
| P2-03 | Limit prób logowania w pamięci jednej instancji | `app/api/auth/login/route.ts:24-36` | Na wielu instancjach Vercel limit da się obejść | Licznik w bazie lub Upstash/Vercel KV; też dla rejestracji i resetu hasła | Test: 6. próba z różnych instancji zablokowana |
| P2-04 | Sekwencyjne ID użytkowników i firm (`user-N`, `company-N`, `cu-N`) | `app/api/auth/register/route.ts:102-116`, `:149-163`, `:191-205` | Dwie równoczesne rejestracje dostają ten sam ID, jedna kończy się błędem; ID łatwe do zgadnięcia | UUID (`crypto.randomUUID()`) | Test równoległej rejestracji |
| P2-05 | Wykrywanie tematu przez `includes('pit')` | `lib/intent-matcher.ts:438` | „kapitał”, „szpital” uruchamiają odpowiedź o PIT | Dopasowanie całych słów (`\bpit\b`) | Rozszerzyć `tests/intent-hard-rules.test.ts` |
| P2-06 | Walidacja typu pliku tylko po nagłówku przeglądarki | `app/api/documents/upload/route.ts:61-62` | Plik z fałszywym MIME trafia do storage i OCR | Sprawdzanie sygnatury pliku (magic bytes) | Test z plikiem .exe jako image/jpeg |
| P2-07 | Wysyłka do KSeF: sprawdzenie statusu i zmiana na `sending` to dwa osobne zapytania | `lib/ksef/send-invoices.ts:176`, `:193` | Dwa szybkie kliknięcia mogą wysłać tę samą fakturę dwa razy | Warunkowy `UPDATE … WHERE ksef_status NOT IN ('accepted','processing','sending') RETURNING id` | Test równoległych wywołań |
| P2-08 | Synchronizacja KSeF wszystkich firm w jednym wywołaniu cron, po kolei, limit 60 s | `app/api/cron/ksef-sync/route.ts:14`, `:41` | Przy większej liczbie firm część nie zostanie zsynchronizowana | Kolejka (jedna firma na wywołanie) albo podział na partie z zapamiętaniem postępu | Log czasu synchronizacji na firmę |
| P2-09 | Podgląd PDF wyciągu bankowego przekracza czas | `app/api/invoicing/bank/pdf-preview/route.ts:6` (`maxDuration = 300`, w logach timeout po 120 s) | Użytkownik nie może zaimportować wyciągu z PDF (6 błędów w 15 min 20.11) | Sprawdzić limit planu Vercel; przetwarzanie w tle i odpytywanie o wynik; limit stron | Import 10-stronicowego PDF bez timeoutu |
| P2-10 | Webhook WhatsApp robi OCR i AI przed odpowiedzią do Twilio | `app/api/whatsapp/webhook/route.ts` | Twilio ponawia po 15 s, możliwe duplikaty (częściowo chroni deduplikacja z PR #50) | Szybkie 200 i dalsza praca w `after()` | Czas odpowiedzi webhooka < 2 s |
| P2-11 | Pozostałe podatności pośrednie (31 po PR #57: lodash przez recharts, postcss/nanoid przez autoprefixer, xmldom przez xml-crypto, zod) | `pnpm audit --prod` | Głównie narzędzia budowania; ryzyko niskie, ale do domknięcia | Aktualizacja recharts, xml-crypto; zod 4 osobnym PR | `pnpm audit --prod` |
| P2-12 | Funkcje SQL bez ustawionego `search_path` | `update_updated_at_column`, `increment_referral_uses`, `update_system_settings_updated_at` | Podmiana obiektów przez schemat w ścieżce | `ALTER FUNCTION … SET search_path = public` | Supabase Security Advisor |
| P2-13 | 13 kluczy obcych bez indeksów | m.in. `bank_imports`, `bank_transactions`, `sales_invoices`, `company_invitations` (Supabase Performance Advisor) | Wolne usuwanie i złączenia przy wzroście danych | Indeksy na kolumnach FK, jedna migracja z rollbackiem | Performance Advisor |
| P2-14 | `SESSION_SECRET` i `CRON_SECRET` tylko w środowisku production | ustawienia Vercel | Podglądy (preview) nie mają sesji i cronów; ryzyko domyślnego sekretu | Osobne wartości dla preview | Logowanie na preview działa |
| P2-15 | Klucz szyfrowania tokenów KSeF: README pokazuje przykładową wartość | `README.md:33`, zmienna `KSEF_ENCRYPTION_KEY` | Jeśli na produkcji jest wartość z README, tokeny KSeF da się odszyfrować | Potwierdzić, że produkcyjny klucz jest losowy; usunąć przykład z README | Sprawdzenie przez właściciela (bez ujawniania klucza) |

## 6. Znaleziska P3

| ID | Problem | Lokalizacja | Proponowana poprawka |
|---|---|---|---|
| P3-01 | `ai/answer-feedback` wysyła pole `body` zamiast `message`, poprawiona odpowiedź nie dociera | `app/api/ai/answer-feedback/route.ts:458-460` | Zmienić nazwę pola, test |
| P3-02 | Nieużywany kod z zapisem kluczem anon | `lib/companies.ts` | Usunąć plik |
| P3-03 | Trasa demo z jawnym hasłem (zablokowana na produkcji) | `app/api/seed-demo/route.ts:61-92`, `app/api/auth/login/route.ts:21` | Usunąć z produkcyjnego builda; upewnić się, że `NEXT_PUBLIC_DEMO_MODE` nie jest `true` na produkcji |
| P3-04 | Przyciski operacji widoczne dla osób bez uprawnienia (serwer i tak zwraca 403) | panele Faktury, Bank, KSeF | Ukrywać przyciski wg `effectivePermissions` |
| P3-05 | Nieużywane zmienne `API_KEY_*` w Vercel | ustawienia Vercel | Usunąć |
| P3-06 | 73 nieużywane indeksy | Supabase Performance Advisor | Przejrzeć po miesiącu ruchu, usuwać ostrożnie |
| P3-07 | Pozostała kopia repozytorium w środowisku audytu | `/home/user/repo` w kontenerze audytu | Bez wpływu na produkcję |

## 7. Obowiązkowe scenariusze funkcjonalne

Testy automatyczne: `pnpm test` (vitest), 234 testy w 8 plikach, wszystkie przechodzą. Testy jednostkowe i statyczne. Brak testów E2E w repozytorium, więc scenariusze z danymi produkcyjnymi sprawdzono przez SQL w trybie tylko do odczytu i przez logi, bez destrukcyjnych testów.

| # | Scenariusz | Wynik | Dowód |
|---|---|---|---|
| 1 | Właściciel kilku firm widzi tylko swoje firmy | OK | `company-access.test.ts`, `idor-routes.test.ts`; `/api/companies` filtruje po sesji |
| 2 | Księgowa widzi tylko swoich klientów | OK | `GLOBAL_ROLES` = tylko super_admin, `route-guards.test.ts` |
| 3 | Pracownik klienta nie wejdzie do panelu administratora | OK | `requireSuperAdmin*` na trasach admina, `proxy.test.ts` |
| 4 | Dokument z WhatsApp trafia do właściwej firmy | OK | Numer z podpisanego webhooka, `whatsapp-webhook.test.ts`; plik w prywatnym Blob, dostęp wg firmy wiadomości (`private-files.test.ts`) |
| 5 | Dokument widoczny w panelu właściwej księgowej | OK | `/api/whatsapp/messages` zwraca tylko firmy użytkownika |
| 6 | Faktura z KSeF trafia do właściwego NIP | OK | Import i sync wymagają `ksef` w firmie o tym NIP (PR #51, #53) |
| 7 | Brak duplikatu faktury przy ponowieniu | Częściowo | Status blokuje ponowną wysyłkę; wyścig równoległy: P2-07 |
| 8 | AI odpowiada na podstawie autoryzowanych danych | OK | Kontekst firmy i rola z sesji (SEC-08), słowa ZUS/VAT/CIT/PPE: `intent-hard-rules.test.ts` |
| 9 | Zmiana firmy nie pokazuje danych poprzedniej | OK | Każde zapytanie sprawdza `company_id` na serwerze |
| 10 | Usunięty użytkownik nie zaloguje się ponownie | OK z uwagą | Sesja sprawdza użytkownika w bazie przy każdym żądaniu (SEC-11); brak pola „zablokowany” – blokada = usunięcie z firm lub konta |
| 11 | Odebranie uprawnienia blokuje od razu | OK | `permissions.test.ts`: odebrane `invoices` → 403 przy następnym żądaniu |
| 12 | Błędy KSeF, Twilio i AI obsłużone | Częściowo | Timeouty Twilio i statusy KSeF obsłużone; P2-09, P2-10 otwarte |

## 8. Wydajność i infrastruktura

- **Baza:** Supabase Performance Advisor: 13 FK bez indeksów (P2-13), 7 polityk RLS z `auth.*()` liczonym per wiersz (bez znaczenia, bo aplikacja nie używa Supabase Auth; do usunięcia razem z tymi politykami), 73 nieużywane indeksy (P3-06). Dane są małe (kilkanaście firm), wydajność bazy nie jest dziś wąskim gardłem.
- **KSeF:** sync raz dziennie, sekwencyjnie (P2-08). Wysyłka maks. 25 faktur naraz, status chroni przed ponowną wysyłką.
- **WhatsApp/OCR/AI:** przetwarzanie synchroniczne w webhooku (P2-10), limity mediów dodane w PR #50.
- **Frontend:** build przechodzi (turbopack, Next 16.4.5). Bundla nie mierzono narzędziem; zalecane `next build --analyze` przy następnym PR.
- **Monitoring:** błędy widoczne w Vercel Runtime Logs. Brak alertów; zalecany alert na 5xx i timeouty (Vercel Observability lub drain).
- **Rollback:** każdy PR można wycofać przez revert; wdrożenie przez „Instant Rollback” w Vercel; zmiana w bazie ma osobny skrypt cofający.

## 9. Lista PR-ów audytu

| PR | Zakres | Status |
|---|---|---|
| #46 | Wymagane logowanie dla API (SEC-02) | Scalony |
| #48 | Zamknięcie publicznego dostępu do bazy w kodzie, skrypt SQL i rollback (SEC-01) | Scalony, SQL uruchomiony |
| #50 | Webhook i media Twilio, naprawa bota (SEC-03..06, STAB-01) | Scalony |
| #51 | Izolacja firm i role (SEC-07..13) | Scalony |
| #53 | Uprawnienia w Fakturach i KSeF (SEC-14) | Scalony |
| #57 | Aktualizacja zależności (DEP-01) | Scalony |
| #59 | Raport z audytu | Scalony |
| #65 | Pliki w prywatnym Blob, tabele Dokumenty/Polisy/Kadry (STAB-02, STAB-03) | Scalony, migracja 020 uruchomiona |

## 10. Działania dla właściciela

1. Zmienić hasło superadministratora (SEC-15).
2. Rozważyć rotację tokenu Twilio (SEC-04) i potwierdzić, że `KSEF_ENCRYPTION_KEY` nie jest wartością z README (P2-15).
3. ~~Zdecydować, które moduły bez tabel w bazie są aktywne (STAB-03).~~ Zrobione: Dokumenty, Polisy i Kadry działają (PR #65).
