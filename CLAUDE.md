# Zasady pracy w tym repozytorium

## Wiedza MiSKI aktualizowana przy każdej zmianie

MiSKA (asystentka AI w aplikacji, `lib/si-msk/`) nie widzi kodu. O ekranach, przyciskach i funkcjach wie tylko to, co jest w:

- `lib/si-msk/app-guide.ts` – opis aplikacji (ścieżki w menu, nazwy przycisków i pól, co robią),
- tabeli `miska_knowledge` – odpowiedzi administracji zapamiętane w panelu `/nimda/si-msk` (podgląd i edycja: `/nimda/si-msk/wiedza`).

Dlatego **każdy PR, który dodaje albo zmienia coś, co widzi użytkownik** (nowy ekran, przycisk, pole, status, wydruk, zmiana ścieżki w menu, nowe zachowanie), **w tym samym PR dopisuje to do `lib/si-msk/app-guide.ts`**:

- pisz tak, jak użytkownik zobaczy to na ekranie: ścieżka w menu → nazwa przycisku/pola w cudzysłowie → co się stanie,
- krótko, prostym językiem, po polsku; dopisuj do istniejącej linii modułu zamiast tworzyć duplikaty,
- jeden moduł = jedna linia zaczynająca się od „- ” z nazwą ekranu przed pierwszym dwukropkiem: MiSKa dostaje w każdym pytaniu tylko spis tych linii i pełny opis linii pasujących do pytania (`lib/si-msk/app-guide-sections.ts`), więc nazwa na początku linii musi mówić, czego dotyczy,
- gdy zmiana usuwa albo przenosi funkcję, popraw też stary opis (MiSKA nie może wskazywać nieistniejących przycisków),
- w opisie PR dodaj linię „Wiedza MiSKI: …” (co dopisano) albo „Wiedza MiSKI: bez zmian (zmiana niewidoczna dla użytkownika)”.

Test `tests/miska-brain/feature-registry.test.ts` (rejestr funkcji) pilnuje tego automatycznie: każda pozycja menu i każdy ekran panelu musi być w `app-guide.ts` (albo na liście wyjątków z powodem), a każdy adres ekranu z opisu musi istnieć w kodzie.

Nowy moduł albo ważna nowa funkcja dostaje też krótki samouczek w `lib/tour/tours.ts` (moduł: `moduleTour({…})`); test `tests/tour/tours.test.ts` nie przepuści modułu bez samouczka.

Zmiany czysto techniczne (refaktor, testy, wydajność, poprawka błędu bez zmiany ekranu) nie wymagają wpisu.

## Migracje bazy uruchamiają się same po scaleniu

Workflow `.github/workflows/migracje-bazy.yml` po scaleniu do `main` uruchamia w bazie Supabase każdy nowy plik `scripts/NNN-nazwa.sql` (bez `-ROLLBACK`), po kolei, każdy w transakcji, i zapisuje go w tabeli `public.misk_applied_migrations`. Wynik trafia jako komentarz do scalonego PR. Sekret: `SUPABASE_DB_URL` (Supabase → Connect → Session pooler).

- Nie proś użytkownika o wklejanie migracji w SQL Editor – wystarczy scalić PR. Pisz migracje idempotentnie (`IF NOT EXISTS`, `CREATE OR REPLACE`).
- Plik, który ma iść ręcznie (np. duży import danych), oznacz linią `-- misk:recznie` – automat go pominie.
- Plik wklejony już ręcznie: Actions → „Migracje bazy” → Run workflow → „Oznacz jako wykonane” = nazwa pliku.
- Błąd w pliku: zmiany z niego są wycofane, kolejne pliki czekają; popraw plik w nowym PR.
- Przed scaleniem workflow „Test migracji” uruchamia nowe pliki z PR na kopii schematu bazy (bez danych): 2× (idempotentność), `-ROLLBACK`, ponownie. Czerwony test = popraw migrację przed scaleniem.
- Build produkcyjny na Vercelu czeka po `next build` na migracje z tego wdrożenia (`.github/scripts/czekaj-na-migracje.mjs`, najwyżej 8 min). Gdy ich nie ma w bazie, wdrożenie kończy się błędem i na stronie zostaje poprzednia wersja: napraw migrację, potem Redeploy.
- Aktualny schemat bazy jest w `db/schemat-public.sql` (generuje go workflow „Schemat bazy” po migracjach – nie edytuj ręcznie).

## Demo: nowa trasa API jest domyślnie zablokowana

Trasa w `app/api/**`, która zmienia dane (POST, PUT, PATCH, DELETE), działa w demo tylko z listy `lib/demo/api-allowed.ts`. Dopisz ją tam, gdy zapisuje wyłącznie w firmie demo; gdy łączy się z urzędem, bankiem, prawdziwym kontem albo osobą, dopisz ją z powodem do `lib/demo/api-block.ts`. Pilnuje tego `tests/demo-allow-list.test.ts`.

## Scalanie PR

Przed scaleniem muszą być zielone „Sprawdzenie PR” (numery migracji, typy, formatowanie prettier, testy vitest), „Testy bazy”, „Testy e2e” i build Vercel. Test modułu tylko-PL pomijaj przez `skipIf(IS_UA)`, nie usuwaj. PR z migracją (`scripts/NNN-*.sql`) dostaje etykietę `migracja` i scala go człowiek.

## Kody firm i kraj

Kod firmy to ЄДРПОУ (8 cyfr) albo РНОКПП (10), kontrahent może mieć też ІПН (12). Sprawdzaj funkcjami z `lib/country/ua/ids.ts`, nie polskim `isValidNip` ani długością 10. Rejestrów PL (GUS, CEIDG, KRS) nie wywołujemy: przyciski ukrywa `COMPANY_REGISTRY_LOOKUP`. Główna działalność to КВЕД `43.33`, bez litery.

## Wersja ukraińska (synchronizacja z PL)

Nowe funkcje powstają w wersji PL (`misk-pl`); UA dostaje je przy synchronizacji. Elementy krajowe są w `lib/country/index.ts` (`HOME_CURRENCY` = UAH, `CURRENCY_SYMBOL` = грн, `APP_LOCALE` = uk-UA, `APP_TIME_ZONE`) i `lib/country/ua/`. Moduły tylko-PL (KSeF, JPK, ZUS, PIT, KRS, pisma do urzędów…) blokuje `lib/country/ua/pl-only.ts`; nowa strona tylko-PL musi trafić też do `config.matcher` w `proxy.ts` (test `tests/country-ua.test.ts`). Synchronizacja nie może tego nadpisać.

## Nowości i opis programu do wysyłania (lib/marketing/features.ts)

Publiczne strony z opisem programu (`/funkcje…`, w PL też stałe linki `www.misk.work/dla-biur` i `www.misk.work/dla-firm`) czytają jedną listę: `lib/marketing/features.ts`. Ludzie przekazują te linki dalej zamiast PDF-ów, więc lista musi być aktualna.

Dlatego **każdy PR z nową funkcją widoczną dla użytkownika w tym samym PR dopisuje do `lib/marketing/features.ts`**:

- wpis w `NEWS`: `date` (RRRR-MM-DD, dzień scalenia), `name` (nazwa jak na ekranie), `text` (1–2 zdania prostym językiem, w języku wersji), `for`: `'biuro'` (księgowa, biuro rachunkowe), `'firma'` (właściciel i zespół) albo `'oba'`,
- pozycję we właściwej grupie (`accountant.groups` – funkcje biura, `client.groups` – funkcje firmy) z `added: 'RRRR-MM-DD'` (znaczek „Nowość” przez 30 dni); poprawkę istniejącej funkcji dopisz do jej opisu,
- gdy funkcja była w `ROADMAP` („Co planujemy”) – usuń ją stamtąd,
- bez cen, bez spraw wewnętrznych (panel superadmina, prowizje, migracje) i bez nazw firm klientów.

Data „Stan na” liczy się sama z najnowszego wpisu w `NEWS`. W opisie PR dodaj linię „Nowości: …” (co dopisano) albo „Nowości: bez zmian (zmiana niewidoczna dla użytkownika)”.

## Polityka prywatności i rejestr podmiotów przetwarzających (lib/privacy/policy.ts)

Polityka prywatności (`app/polityka-prywatnosci/page.tsx`), umowa powierzenia (`app/umowa-powierzenia/page.tsx`) i rejestr podmiotów przetwarzających (`PRIVACY_PROCESSORS` w `lib/privacy/policy.ts`) muszą opisywać to, co aplikacja naprawdę robi z danymi osobowymi.

Dlatego **każdy PR, który dodaje albo zmienia przetwarzanie danych osobowych, w tym samym PR poprawia politykę**:

- nowy dostawca lub integracja, która dostaje dane (AI, SMS, e-mail, bank, płatności, kurier, sklep, kalendarz, analityka, przechowywanie plików) → wpis w `PRIVACY_PROCESSORS` (`name`, `purpose`, `where` – kraj i podstawa przekazania poza EOG) i zdanie w polityce,
- nowy moduł z nowym rodzajem danych (zwłaszcza dane o zdrowiu, dokumenty tożsamości, PESEL/rodné číslo/РНОКПП, dane dzieci, lokalizacja, nagrania), nowy okres przechowywania albo nowe użycie danych przez AI → opis w polityce (co, po co, podstawa prawna, jak długo),
- usunięcie dostawcy lub funkcji → usuń go z rejestru i z polityki,
- po zmianie treści ustaw nową datę w `PRIVACY_POLICY_VERSION` (użytkownicy po zalogowaniu zaakceptują nową wersję); umowa powierzenia obiecuje informację o nowym podprzetwarzającym z 14-dniowym wyprzedzeniem, więc nowego dostawcę dopisz przed włączeniem go dla klientów,
- teksty w języku wersji (PL po polsku, SK po słowacku, UA po ukraińsku), z przepisami kraju (organ nadzorczy, ustawy krajowe),
- w opisie PR dodaj linię „Polityka prywatności: …” (co dopisano) albo „Polityka prywatności: bez zmian (zmiana nie dotyczy danych osobowych)”.

Ostateczną treść przed publikacją większych zmian powinien przejrzeć prawnik.

## Tłumaczenia i prace jednorazowe robi Claude w sesji, nie płatne API

Decyzja właściciela (20.12.2026): wszystko, co da się zrobić raz z góry – tłumaczenia interfejsu i słowników, teksty wiedzy MiSKi, opisy, generowanie danych, przeglądy – robi Claude w sesji (wątku) w ramach abonamentu właściciela i zapisuje wynik do repo. Ani aplikacja na Vercelu, ani workflowy GitHub nie wołają do tego AI Gateway ani żadnego płatnego API.

- Aplikacja tylko czyta gotowe tłumaczenia (`lib/i18n/dict/*`, `lib/i18n/source/*.tsv`, tabela `ui_translations`). Tłumaczenie przez SI w czasie działania (`/api/i18n/translate`, `/api/i18n/prefill`) jest wyłączone; włącza je tylko zmienna `I18N_AI_ENABLED=1` – nie ustawiaj jej bez zgody właściciela.
- Nowe albo zmienione napisy: przetłumacz je w sesji i dopisz do słownika w tym samym PR. Brakujący napis zostaje w języku źródłowym, nie trafia do SI.
- Nie dodawaj workflowów ani skryptów, które wołają płatne API modeli (AI Gateway, Anthropic, OpenAI…) do prac jednorazowych.
- AI Gateway zostaje wyłącznie dla funkcji, które działają dla klientów na bieżąco (MiSKa w czacie i na WhatsAppie, odczyt dokumentów, transkrypcja).
- Do trudnych tekstów (prawo, podatki, umowy) koordynator może wybrać mocniejszy model sesji.
