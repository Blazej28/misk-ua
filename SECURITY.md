# Bezpieczeństwo MiSK – dokument dla audytora

Stan na 12.12.2026. Dotyczy trzech wersji krajowych z jednego kodu bazowego:
`misk-pl` (Polska), `misk-sk` (Słowacja), `misk-ua` (Ukraina). Każda wersja ma osobne repozytorium,
osobny projekt Vercel i osobną bazę Supabase. Dokument nie zawiera wartości żadnych sekretów.

Zgłaszanie podatności: kontakt@mojasuperksiegowa.pl (prosimy o opis i kroki odtworzenia; nie publikuj przed poprawką).

## 1. Architektura

| | PL | SK | UA |
|---|---|---|---|
| Aplikacja | Next.js 16 (App Router), Vercel, funkcje serverless `iad1` (USA, Waszyngton) | jw., `fra1` (Frankfurt) | jw., `fra1` (Frankfurt) |
| Baza | Supabase Postgres 17, `us-east-1` (AWS, Wirginia) | Supabase, `eu-central-1` (AWS, Frankfurt) | Supabase, `eu-central-1` (AWS, Frankfurt) |
| Pliki | prywatny Vercel Blob przez `/api/files`; część modułów (umowy, kadry, przetargi, pieczątki) w prywatnych bucketach Supabase Storage z krótkimi podpisanymi URL | jw. | jw. |
| Domeny | pl.misk.work, mojasuperksiegowa.pl, misk.work | sk.misk.work | ua.misk.work |

Vercel i Supabase działają na infrastrukturze AWS; nie mamy własnego konta AWS ani serwerów.

Przepływ danych: przeglądarka → `proxy.ts` (sprawdza podpisane ciasteczko sesji) → trasa `/api/*`
(sprawdza członkostwo w firmie i uprawnienia) → Supabase przez klucz `service_role` (tylko serwer).
Przeglądarka nigdy nie łączy się z bazą: rola `anon`/`authenticated` nie ma żadnych uprawnień do tabel,
RLS włączony na każdej tabeli bez polityk (deny-all poza `service_role`).

Integracje zewnętrzne: KSeF (MF, tylko PL), Enable Banking (Open Banking AIS, PL i SK; UA poza EOG),
Meta WhatsApp Cloud API, Twilio, Resend (poczta wychodząca i przychodząca), PayU (raporty transakcji, PL/SK),
InPost, Microsoft Graph / IMAP / SMTP (moduł Poczta), Vercel AI Gateway (modele językowe), rejestry firm (GUS, CEIDG, Biała lista, VIES).

## 2. Uwierzytelnianie i sesje

- Własny mechanizm (bez Supabase Auth). Hasła: bcrypt (koszt 10–12). Proste hasła odrzucane (`lib/auth/weak-password.ts`).
- Hasła z wycieków (od 12.12.2026): przy rejestracji, zmianie i resecie hasło jest sprawdzane w bazie Have I Been Pwned metodą k-anonimowości
  (wysyłane jest tylko 5 pierwszych znaków skrótu SHA-1, odpowiedź z losowym wypełnieniem); hasło z wycieku jest odrzucane. Gdy serwis nie odpowie w 2 s, sprawdzenie jest pomijane.
- Sesja: ciasteczko `sk_session` = `base64url(payload).HMAC-SHA256`, `HttpOnly`, `Secure`, `SameSite=Lax`.
  Payload: `uid`, `exp`, `iat`, `sid`. Weryfikacja stałoczasowa (`lib/auth/session-token.ts`).
- Czas życia: „nie zapamiętuj” = ciasteczko sesyjne, maks. 12 h; „1 dzień”; „30 dni”.
- Unieważnianie: `users.sessions_valid_after` (zmiana hasła, reset kodem, „Wyloguj inne urządzenia”) – starsze tokeny odrzucane.
- Limit logowań w bazie (`auth_login_failures`): 10 prób na konto i 50 na IP w 15 min; ten sam komunikat i czas odpowiedzi dla złego e-maila i hasła.
- Rejestracja bez zaproszenia wymaga kodu e-mail; reset hasła kodem e-mail (5 prób na kod, limity na adres i IP).
- Numer WhatsApp przypisuje się do konta dopiero po odesłaniu kodu z tego numeru.
- Superadmin (`/nimda`): rola `super_admin` w `users`; każda trasa `/api/nimda/*` wywołuje `requireSuperAdmin*`.
  „Widok jako” wygasa po 2 h, Poczta w nim zablokowana, wejścia zapisywane w dzienniku dostępu firmy.
- 2FA (od 12.12.2026, dobrowolne): TOTP RFC 6238 (`lib/auth/totp.ts`, `lib/auth/two-factor.ts`, `/api/auth/two-factor`), sekret zaszyfrowany
  (`users.totp_secret_enc`), kod jednorazowy (`totp_last_step`), 10 kodów zapasowych jako skróty SHA-256; zły kod liczy się do limitu logowań.
  Superadmin może wyłączyć 2FA osobie, która zgubiła telefon (/nimda → użytkownik → „Wyłącz 2FA”, kończy jej sesje). Brak kluczy sprzętowych (WebAuthn).
- Konta demonstracyjne: tylko wiersze `users.is_demo = true` z fikcyjnymi danymi; wspólne hasło demo działa wyłącznie przy
  `NEXT_PUBLIC_DEMO_MODE=true` i nigdy dla zwykłych kont ani superadmina. Dane przykładowe w kodzie (`lib/mock-data.ts`) są fikcyjne.

## 3. Autoryzacja i izolacja firm

- `proxy.ts`: każde `/api/*` poza jawną listą `lib/auth/api-access.ts` wymaga ważnej sesji.
- Trasy sprawdzają dostęp do firmy (`requireCompanyAccess`, `requireRowCompanyAccess`, `guardCompany*` itd.) –
  firma brana z żądania albo z rekordu, nigdy z zaufania do klienta. Role: Właściciel, Administrator, Księgowa, Pracownik, „tylko podgląd”, uprawnienia per moduł.
- Test `tests/route-guards.test.ts` przechodzi przez wszystkie trasy `app/api/**/route.ts` i wymaga wywołania strażnika
  (lub wpisu na liście publicznych z uzasadnieniem). `tests/idor-routes.test.ts` sprawdza wybrane trasy pod IDOR.
- Trasy publiczne mają własne zabezpieczenie: losowy token w adresie (18–24 bajty), podpis dostawcy albo sekret.
- CSRF (od 12.12.2026, `lib/security/same-origin.ts` w `proxy.ts`): każde żądanie `/api/*` zmieniające dane (POST/PUT/PATCH/DELETE)
  z innej witryny jest odrzucane (403) – sprawdzane `Sec-Fetch-Site` i zgodność `Origin` z adresem aplikacji. Wyjątek: webhooki dostawców
  (podpisane, bez ciasteczek). Dodatkowo ciasteczko sesji ma `SameSite=Lax`.
- Błędy bazy (od 12.12.2026, `lib/security/safe-error.ts`): odpowiedzi API nie zawierają surowych komunikatów PostgreSQL/PostgREST
  (nazw tabel, kolumn, ograniczeń) – użytkownik dostaje zwykłe zdanie, oryginał trafia tylko do logów serwera.

## 4. Webhooki i zadania okresowe

| Wejście | Zabezpieczenie |
|---|---|
| `/api/whatsapp/meta-webhook` | HMAC `X-Hub-Signature-256` (`META_WA_APP_SECRET`), porównanie stałoczasowe; GET – `hub.verify_token` |
| `/api/email/inbound` (Resend) | podpis Svix (`RESEND_INBOUND_WEBHOOK_SECRET`) |
| `/api/client-comm/twilio` | `X-Twilio-Signature` tokenem konta właściciela numeru |
| `/api/payu/notify/[token]`, `/api/couriers/webhook/inpost/[key]` | losowy token w adresie; dane i tak pobierane z API dostawcy |
| `/api/enable-banking/callback` | jednorazowy `state` (1 h) przypięty do zalogowanej osoby |
| `/api/cron/*` | `Authorization: Bearer CRON_SECRET`, porównanie stałoczasowe (`lib/security/cron-auth.ts`); bez ustawionego sekretu trasa odmawia |

## 5. Sekrety – gdzie są i skąd się je czyta

Wszystkie sekrety są wyłącznie w zmiennych środowiskowych projektu Vercel (Settings → Environment Variables)
i odczytywane po stronie serwera przez `process.env`. W repozytorium i w historii gita nie ma sekretów
(skan całej historii 12.12.2026; jedyne klucze to testowe w `tests/fixtures/`). Do przeglądarki trafiają tylko
zmienne `NEXT_PUBLIC_*`: adres aplikacji, adres i klucz publiczny Supabase (bez uprawnień do danych), flagi wyglądu, identyfikator aplikacji Meta.

Najważniejsze zmienne (nazwy): `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET`, `CRON_SECRET`, `MISK_DATA_KEY` (klucz danych), `KSEF_CREDENTIALS_KEY` (opcjonalna),
`ENABLE_BANKING_APP_ID`, `ENABLE_BANKING_PRIVATE_KEY`, `ENABLE_BANKING_ENCRYPTION_KEY` (opcjonalna), `META_WA_*`, `RESEND_*`,
`MS_MAIL_CLIENT_SECRET`, `VAPID_PRIVATE_KEY`, `BLOB_READ_WRITE_TOKEN`, dane integracji Allegro/PayPal.

Szyfrowanie w bazie (AES-256-GCM, klucz wyprowadzony SHA-256 z sekretu serwera z osobną etykietą dla każdego zastosowania):
tokeny i certyfikaty KSeF (`ksef_credentials.encrypted`), tokeny sesji KSeF (`ksef_integrations.access_token/refresh_token`, od 12.12.2026),
identyfikator sesji banku (`bank_connections.session_id_enc`), hasła i tokeny skrzynek pocztowych, kalendarzy, sklepów i kanałów SMS/WhatsApp (`*_sealed`, `*_enc`).
Klucz bazowy do zapisu: `MISK_DATA_KEY`, a gdy jej brak – dedykowana zmienna modułu, `SESSION_SECRET`, potem `SUPABASE_SERVICE_ROLE_KEY`.
Odczyt próbuje wszystkich tych sekretów (oraz `MISK_DATA_KEY_OLD`), więc dodanie lub zmiana klucza nie gubi danych
(`lib/security/data-key.ts`). `/nimda/klucze-szyfrowania` pokazuje liczby wartości zapisanych bieżącym i starym kluczem i przeszyfrowuje stare.

## 6. Open Banking (Enable Banking)

- Tylko odczyt (AIS). Użytkownik loguje się w swoim banku (przekierowanie do banku, silne uwierzytelnienie banku);
  MiSK nie widzi ani nie przechowuje loginu ani hasła do banku.
- Zgoda ważna maks. 180 dni (lub krócej, wg banku); przedłużenie wymaga ponownego logowania w banku.
- MiSK przechowuje: zaszyfrowany identyfikator sesji EB, listę rachunków (IBAN, nazwa), salda i operacje (jawnie w bazie, jak inne dane księgowe).
- Wywołania API EB podpisane JWT kluczem prywatnym aplikacji (`ENABLE_BANKING_PRIVATE_KEY`). Przelewy (PIS) nie są włączone.
- Księgowa widzi tylko rachunki, które właściciel udostępnił.

## 7. Pliki i treści

- `/api/files`: dostęp wg firmy dokumentu, ścieżki walidowane, Pracownik widzi tylko swoje pliki.
  W przeglądarce otwierają się tylko obrazy i PDF; inne typy jako załącznik z `Content-Security-Policy: sandbox`.
- Nagłówki: HSTS, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`,
  `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`, CSP `object-src 'none'; base-uri 'self'; frame-ancestors 'self'`;
  bez nagłówka `X-Powered-By`.
- Maile w module Poczta wyświetlane w ramce bez skryptów. `dangerouslySetInnerHTML` tylko dla treści generowanych przez aplikację z escapowaniem.
- Do modeli AI PESEL jest maskowany (`lib/security/pii.ts`).
- PESEL w bazie jest zaszyfrowany (od 12.12.2026, `lib/security/pii-at-rest.ts`): warstwa w kliencie bazy szyfruje zapisy i filtry,
  odszyfrowuje odczyty (AES-256-GCM, deterministycznie – wyszukiwanie po PESEL działa). Kolumny: `attendance_workers.pesel`,
  `employees.pesel`, `personal_accounts.pesel`, `zus_client_settings.owner_pesel`. Jawne wartości sprzed zmiany szyfruje „Przeszyfruj” w `/nimda/klucze-szyfrowania`.

## 8. Limity zapytań

Logowanie, reset hasła, kody e-mail, czat dla gości, demo i wyszukiwanie firmy po NIP bez logowania mają limity w bazie (na konto i/lub skrót IP).
Pozostałe trasy wymagają sesji. Na poziomie platformy działa domyślny firewall Vercel (bez własnych reguł).

## 9. Model zagrożeń (skrót)

| Zagrożenie | Ochrona |
|---|---|
| Użytkownik jednej firmy czyta dane innej (IDOR) | strażnik w każdej trasie + test wszystkich tras |
| Kradzież ciasteczka sesji | HttpOnly/Secure, unieważnianie sesji, krótka sesja bez „zapamiętaj” |
| Zgadywanie haseł | limit w bazie, blokada prostych haseł i haseł z wycieków, bcrypt, dobrowolne 2FA |
| Fałszywe żądanie z obcej strony (CSRF) | odrzucanie żądań cross-site w `proxy.ts`, `SameSite=Lax` |
| Rozpoznanie bazy z komunikatów błędów | komunikaty bazy zamieniane na zwykłe zdania |
| Fałszywe webhooki | podpisy HMAC/Svix/Twilio, losowe tokeny, dane pobierane od dostawcy |
| XSS przez przesłany plik | inline tylko obraz/PDF, sandbox dla reszty |
| Wyciek bazy (kopia, dostęp do Supabase) | tokeny i hasła integracji zaszyfrowane; dane księgowe i osobowe jawne w bazie (szyfrowanie dysku po stronie Supabase) |
| Przejęcie konta Vercel/Supabase/GitHub | poza aplikacją – patrz zalecenia (2FA na kontach administracyjnych) |
| Podatne zależności | `pnpm audit` = 0 znanych podatności (12.12.2026) |

## 10. Znane ograniczenia i decyzje otwarte

1. 2FA jest dobrowolne (od 12.12.2026); obowiązkowe 2FA dla Właściciela, Księgowej i superadmina – planowane po okresie dobrowolnym.
2. CSP bez `script-src` (Next.js wymaga nonce i dynamicznego renderowania – osobny projekt).
3. Dopóki stare wartości nie zostaną przeszyfrowane kluczem `MISK_DATA_KEY` (/nimda/klucze-szyfrowania), część danych jest zaszyfrowana kluczem
   wyprowadzonym z `SESSION_SECRET` / klucza Supabase – zmiana tych sekretów przed przeszyfrowaniem odcięłaby dostęp do tych danych.
4. IBAN, dane z wyciągów i faktur są w bazie jawnie (chronione dostępem tylko przez serwer, nie szyfrowaniem kolumn). PESEL jest szyfrowany (sekcja 7);
   szyfrowanie deterministyczne pokazuje tylko, czy dwa wiersze mają ten sam PESEL, nie jego wartość.
5. Baza PL jest w regionie USA (`us-east-1`), SK/UA w UE. Przeniesienie PL do UE to osobna decyzja (patrz raport).
6. Zmienne z kluczem `service_role` są dostępne także dla wdrożeń podglądowych (chronionych logowaniem Vercel) i środowiska development.
7. W bazie PL są tabele-kopie z napraw (`backup_*`, `_kopia_*`, `fix20x_*`) – niedostępne z internetu, do usunięcia po weryfikacji.
8. Wyszukiwanie tekstowe buduje filtry PostgREST `.or(...)` z tekstu użytkownika; od 12.12.2026 znaki specjalne filtra (`, ( ) " \\ * %`) są usuwane we wszystkich takich miejscach, a filtr firmy i tak jest osobnym warunkiem AND.

## 11. Jak uruchomić kontrole

```bash
pnpm install
pnpm audit            # zależności
npx tsc --noEmit      # typy
npx vitest run        # testy, w tym route-guards, idor-routes, auth-hardening, security-hardening
```

## 12. Naprawione zagrożenia (historia)

Zasada: każdy PR, który zmienia bezpieczeństwo, dopisuje tu wiersz i poprawia sekcje wyżej. Pełne raporty z audytów są poza repo
(u właściciela projektu). Numery PR dotyczą tego repozytorium. Ocena: K – krytyczne, W – wysokie, Ś – średnie, N – niskie.

| Data | Zagrożenie (stan przed poprawką) | Ocena | Poprawka | PR |
|---|---|---|---|---|
| 10.12.2026 | Limit prób logowania tylko w pamięci jednej instancji – przy wielu instancjach zgadywanie haseł praktycznie bez limitu | W | wspólny limit w bazie na konto i IP (`lib/auth/login-throttle.ts`) | #167 |
| 10.12.2026 | Pliki klientów (SVG/HTML) otwierane w przeglądarce w domenie aplikacji – możliwy XSS z wgranego pliku | W | inline tylko zdjęcia i PDF, reszta jako pobranie, CSP `sandbox` dla `/api/files` | #167 |
| 10.12.2026 | Brak nagłówków CSP / Permissions-Policy | Ś | nagłówki dla stron (bez `script-src`, patrz ograniczenia) | #167 |
| 10.12.2026 | Zmiana hasła nie wylogowywała innych urządzeń (skradziona sesja działała dalej) | W | `sessions_valid_after`, „Wyloguj inne urządzenia” | #170 |
| 10.12.2026 | Konto zakładane na cudzy e-mail bez potwierdzenia; reset hasła tylko przez administratora | Ś | kod z e-maila przy rejestracji i „Nie pamiętasz hasła?” | #170 |
| 10.12.2026 | Konta z hasłem domyślnym `12345678` | K | proste hasła odrzucane, logowanie nimi zablokowane (reset kodem) | #170 |
| 10.12.2026 | Numer WhatsApp dopisywany do konta bez potwierdzenia – cudzy numer mógł sterować kontem przez WhatsApp | W | numer aktywny dopiero po wiadomości z kodem z tego telefonu | #170 |
| 12.12.2026 | Trasa `/api/auth/set-password` zmieniała hasło dowolnego konta po podaniu sekretu administratora (tylna furtka) | K | trasa usunięta, razem z trasą debug używającą klucza service role | #217 |
| 12.12.2026 | Tokeny sesji KSeF jawnie w bazie i zwracane do przeglądarki przez „Sprawdź połączenie” | W | szyfrowanie AES-256-GCM, odpowiedź bez tokenów | #217 |
| 12.12.2026 | Otwarte przekierowanie po logowaniu (`?next=/\obca-strona`) – link do phishingu | Ś | `lib/auth/safe-next.ts` | #217 |
| 12.12.2026 | Wyszukiwanie firmy po NIP bez logowania i bez limitu (masowe pobieranie danych z rejestrów), pełna odpowiedź CEIDG w logach | Ś | 30 zapytań/h z IP bez sesji, bez logowania danych | #217 |
| 12.12.2026 | Podatne biblioteki (`pnpm audit`: krytyczne i wysokie, m.in. xml-crypto, nodemailer, sharp) | W | aktualizacja i `pnpm.overrides` – 0 znanych podatności | #217 |
| 12.12.2026 | Funkcje bazy bez stałego `search_path`, funkcje SECURITY DEFINER wykonywalne przez `anon` | N | migracja z `search_path` i odebranym EXECUTE | #217 |
| 12.12.2026 | Klucze szyfrowania danych wyprowadzane z `SESSION_SECRET` / klucza Supabase – zmiana tych sekretów zgubiłaby dane | Ś | osobny `MISK_DATA_KEY`, odczyt starych kluczy, przeszyfrowanie w `/nimda/klucze-szyfrowania` | #218 |
| 12.12.2026 | Logowanie tylko hasłem (brak drugiego składnika) | W | dobrowolne 2FA (TOTP + kody zapasowe) | #219 |
| 12.12.2026 | PESEL pracowników i właścicieli jawnie w bazie (wyciek kopii bazy = wyciek PESEL) | Ś | szyfrowanie kolumn PESEL w warstwie klienta bazy + przeszyfrowanie istniejących | #220 |
| 12.12.2026 | Dane osób i klientów w repozytorium: jednorazowe skrypty napraw z numerami rachunków i operacjami, prawdziwe e-maile i telefony w danych demo, trasa `seed-demo` z jawnym hasłem demo; skan sekretów w bieżących plikach i całej historii git – bez prawdziwych kluczy | Ś | skrypty i stare dokumenty usunięte z repo (archiwum poza repo), dane demo fikcyjne, trasa usunięta, konto demo nie może być superadminem, `.env.example` tylko z nazwami zmiennych | #221 |
| 12.12.2026 | Brak ochrony przed CSRF poza `SameSite=Lax` (obca strona mogła próbować wysłać żądanie zmieniające dane w imieniu zalogowanej osoby) | Ś | odrzucanie żądań cross-site w `proxy.ts` (`Sec-Fetch-Site`, `Origin`) | #225 |
| 12.12.2026 | Odpowiedzi API z surowym komunikatem bazy (nazwy tabel, kolumn, ograniczeń) | N | `safeErrorText` – zwykłe zdanie dla użytkownika, oryginał w logach | #225 |
| 12.12.2026 | Sekret cronów porównywany zwykłym `!==` (teoretyczny atak czasowy) | N | porównanie stałoczasowe skrótów | #225 |
| 12.12.2026 | Można było ustawić hasło znane z wycieków innych serwisów | Ś | sprawdzenie w Have I Been Pwned (k-anonimowość) przy rejestracji, zmianie i resecie | #225 |
| 12.12.2026 | Część wyszukiwań (kadry, panel administratora) wstawiała tekst bez usuwania znaków filtra PostgREST | N | usuwanie znaków specjalnych | #225 |
