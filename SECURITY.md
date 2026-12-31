# Bezpieczeństwo MiSK Polska

## Zgłaszanie podatności

Podatność albo podejrzenie wycieku danych zgłoś na **kontakt@mojasuperksiegowa.pl** (temat: „Bezpieczeństwo”).
Nie testuj na danych innych klientów i nie publikuj szczegółów przed poprawką.

## Jak chronimy dane

| Obszar | Rozwiązanie | Gdzie w kodzie |
|---|---|---|
| Sesja | własny token podpisany HMAC (`SESSION_SECRET`, obsługa klucza poprzedniego przy rotacji), ciasteczko `HttpOnly; Secure; SameSite=Lax`, unieważnianie przy wylogowaniu, zmianie hasła i „Wyloguj inne urządzenia”, wygaśnięcie po 7 dniach bez aktywności | `lib/auth/session-token.ts`, `lib/session.ts`, `proxy.ts` |
| Logowanie | bcrypt (koszt 12), jednakowy czas odpowiedzi dla istniejących i nieistniejących kont, limity prób na konto i IP, alerty o nieudanych próbach, 2FA (TOTP + kody zapasowe), sprawdzanie haseł w bazie wycieków | `app/api/auth/*`, `lib/auth/` |
| CSRF | sprawdzenie `Origin`/`Sec-Fetch-Site` dla każdego żądania zmieniającego dane | `proxy.ts` |
| Izolacja firm | każda trasa API sprawdza dostęp do firmy wspólnym strażnikiem (rola, uprawnienia, moduły, „Tylko podgląd”); firma rekordu brana z bazy, nie z żądania; test kontraktowy pilnuje, by każda trasa zmieniająca dane deklarowała zapis | `lib/auth/company-access.ts`, `tests/route-guards.test.ts`, `tests/bezp-zapis-wymaga-write.test.ts` |
| Baza | Postgres (Supabase, Frankfurt), RLS włączone na każdej tabeli, brak dostępu `anon`; odczyty list z tokenem użytkownika (RLS) tam, gdzie przeniesione – odmowa uprawnień nie wraca do klucza serwisowego; zamknięcie miesiąca w jednej transakcji z blokadą; migracje testowane przed scaleniem (2×, ROLLBACK, ponownie) | `scripts/`, `.github/workflows/test-migracji.yml`, `tests/db/` |
| Pliki | prywatny magazyn, podpisane linki na minuty, lista dozwolonych typów, SVG/HTML tylko do pobrania | `lib/storage/` |
| Sekrety integracji | tokeny KSeF, hasła poczty, klucze sklepów i sekrety 2FA szyfrowane w bazie (AES-GCM) kluczami spoza bazy; procedura rotacji | `lib/security/`, `docs/bezpieczenstwo/rotacja-kluczy.md` |
| Żądania wychodzące (SSRF) | adresy podane przez użytkownika lub z zewnętrznych danych: tylko publiczne nazwy, adres IP sprawdzany w DNS przed każdym połączeniem i po przekierowaniu | `lib/security/public-address.ts` |
| AI (MiSKa) | narzędzia działają z uprawnieniami osoby; każdy zapis przez MiSKę wymaga potwierdzenia człowieka; treści z dokumentów traktowane jako dane; dzienne limity pytań na osobę i firmę oraz limit kosztu AI całej platformy; dostawcy bez trenowania na danych i z zerową retencją | `lib/si-msk/`, `lib/ai/budget.ts` |
| Webhooki i crony | podpisy (Meta HMAC, Resend/Svix z oknem czasu), porównanie stałoczasowe `CRON_SECRET`, idempotencja | `app/api/whatsapp/`, `app/api/cron/` |
| Nagłówki | HSTS, `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, COOP, CSP (pełna polityka wymuszona od 23.12.2026), `Cache-Control: no-store` dla API | `next.config.mjs`, `docs/bezpieczenstwo/csp-etapy.md` |
| CI/CD | wymagane checki przed scaleniem (`sprawdzenie`, `testy-e2e`, `testy-bazy`), akcje przypięte do SHA, minimalne `permissions`, sekret bazy tylko w środowisku `produkcja` dla `main`, Dependabot | `.github/` |
| Kopie | kopie Supabase + niezależny, szyfrowany sejf u dostawców z UE (osobne repozytorium, inne poświadczenia), tryb odtworzenia bez wysyłek | `docs/kopie/README.md`, `lib/kopie/` |
| Prywatność | rejestr podmiotów przetwarzających i polityka w kodzie, wersjonowana akceptacja | `lib/privacy/policy.ts` |

## Testy bezpieczeństwa

- `pnpm test` – testy jednostkowe, w tym testy bezpieczeństwa `tests/bezp-*.test.ts` (uprawnienia, tokeny, limity, AI, CI),
- `pnpm test:db` – testy na prawdziwym Postgresie z kopią schematu (RLS, niezmienniki ksiąg, blokady),
- `pnpm test:e2e` – ścieżki w przeglądarce na aplikacji z pustą bazą testową (`e2e/README.md`),
- `pnpm audit --prod` – znane podatności zależności.

Wewnętrzne ataki krzyżowe robimy na izolowanym środowisku (lokalna baza z kopią schematu, dane wymyślone, sekrety
losowane przy uruchomieniu, PostgREST w tej samej wersji co w testach e2e), nigdy na produkcji. Ostatnie: 18.12.2026 –
runda 1 (PR #420, #424) i runda 2 (PR #426: numeracja faktur przy równoległym wystawianiu, zapis postępu pobierania
XML z KSeF, zgodność laboratorium z produkcją) – bez ustaleń krytycznych i wysokich.

## MISK PL GUARDIAN

Stały runner kontroli: `pnpm guardian:quick` (PR), `guardian:full` (izolowane laboratorium bazy), `guardian:nightly`,
`guardian:release` (bramka wydania), `guardian:restore` (odtworzenie syntetyczne kopii). Raporty JSON i Markdown
w `.guardian/raporty/`, rejestr ustaleń audytów z testami regresji w `tools/guardian/rejestr-ustalen.json`. Kontrole
statyczne (rejestr, sekrety, akcje, migracje, pozostałości innych krajów) idą w każdym PR. Opis: `tools/guardian/README.md`.

## Znane ograniczenia i plan

Stan na 18.12.2026. Żadne z poniższych nie pozwala obcej osobie odczytać danych firmy bez jej dostępu.

| Obszar | Stan | Plan |
|---|---|---|
| Architektura dostępu do bazy | większość tras API używa klucza serwisowego; izolacja firm jest w strażnikach w kodzie (z testami kontraktowymi), RLS jest drugą linią tylko dla odczytów przeniesionych na token użytkownika | stopniowe przenoszenie odczytów na token użytkownika; osobny worker dla integracji |
| CSP | pełna polityka wymuszona od 23.12.2026 (skrypty, ramki i połączenia tylko z listy domen); zablokowania trafiają do logów `[csp-report]`, funkcji wrażliwych na CSP pilnuje `e2e/csp.spec.ts` | nonce zamiast `'unsafe-inline'` (`docs/bezpieczenstwo/csp-etapy.md`) |
| Tokeny linków (zaproszenia, udostępnione pliki i faktury) | losowe, z terminem ważności, przechowywane jawnie, bo aplikacja pozwala skopiować link zaproszenia ponownie | skróty tokenów razem ze zmianą „kopiuj link” na „wyślij nowy link” |
| Polecenia superadmina na WhatsAppie („SA …”) | podpis Meta, numer konta superadmina z 2FA **i** odblokowanie kodem 2FA („SA 123456”) na 12 godzin; 5 złych kodów na godzinę blokuje próby; kod nie trafia do logu | – |
| Panel obsługi programu | 2FA dla operatorów obsługi wyłączone przełącznikiem `MISK_SERVICE_PANEL_2FA` – świadoma decyzja właściciela (potwierdzona 18.12.2026) | przywrócenie wymogu 2FA przed zatrudnieniem kolejnych operatorów |
| Kolejka zadań | crony przetwarzają firmy po kolei | kolejka w Postgresie (`FOR UPDATE SKIP LOCKED`) przed dużym wzrostem liczby firm |
| Trwałe usuwanie firmy | wyłączone; po włączeniu trzeba dodać usuwanie plików z Supabase Storage i zatwierdzenie drugiej osoby | przed ponownym włączeniem |
| Kopie robocze w bazie | kilka tabel z kopiami danych z migracji porządkowych | usunięcie po pierwszej kopii w sejfie (decyzja właściciela) |
| Sejf kopii | worker i testy gotowe, konta dostawców czekają na formalności; czas odtworzenia niezmierzony | uruchomienie i test odtworzenia z pomiarem RTO |
| Limit prób logowania na IP | IP z nagłówka ustawianego przez platformę (Vercel); poza Vercelem wymaga zaufanego proxy | – |
