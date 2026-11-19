# Etap 1 (pobieranie z KSeF) i nowy panel logowania

Stan na 19.11.2026. Plan funkcji: dokument „Funkcje fakturowo.pl do wdrożenia w SuperKsięgowej”.
fakturowo.pl służyło tylko jako inspiracja (układ, przebieg, co oferuje logowanie). Grafika, kolory i teksty są własne.

## Co jest w tym wdrożeniu

### Logowanie
- Nowy ekran `/login`: panel marki po lewej, formularz po prawej (na telefonie jedna kolumna), zakładki Logowanie / Załóż konto, „Nie pamiętasz hasła?”, pokaż hasło, ostrzeżenie o Caps Lock, „Zapamiętaj mnie” (tylko teraz / 1 dzień / 30 dni), rozwijane zasady bezpiecznego logowania, przekierowanie `?next=` po zalogowaniu.
- Hasło sprawdza serwer (`POST /api/auth/login`, bcrypt). Hash hasła nie trafia już do przeglądarki.
- Serwer wydaje podpisane ciasteczko HttpOnly `sk_session` (HMAC-SHA256). `GET /api/auth/session`, `POST /api/auth/logout`.
- Limit 8 nieudanych prób na 10 minut (na instancję).
- Hasło `12345678` i szybkie logowanie kontami testowymi działają tylko przy `NEXT_PUBLIC_DEMO_MODE=true`.
- `POST /api/auth/set-password` wymaga nagłówka `x-admin-secret` = `ADMIN_API_SECRET` (wcześniej każdy mógł zmienić hasło dowolnego konta).
- Czcionka: aplikacja ładowała Inter, ale CSS wskazywał nieładowaną Geist (w efekcie czcionka szeryfowa). Teraz wszędzie Inter.

### Etap 1: pobieranie z KSeF dla każdego klienta
- Karta klienta (`/companies/[id]`): przełącznik „Fakturuje w innym programie” / „Wystawia w SuperKsięgowej”, włączenie codziennego pobierania i zakres dni wstecz.
  - Inny program: pobieramy sprzedaż i zakupy. Wystawia u nas: pobieramy zakupy.
  - Formularz nowej faktury pokazuje informację, gdy firma fakturuje w innym programie.
- Automatyczne pobieranie: Vercel Cron codziennie o 5:00 UTC (`vercel.json` → `/api/cron/ksef-sync`). Obsługuje firmy, które najdłużej czekały, do ~50 s na wywołanie, z paginacją (do 1000 faktur na kierunek). Historia w tabeli `ksef_sync_runs`.
- Przycisk „Pobierz teraz” (`POST /api/ksef/inbox/sync`).
- Strona `/ksef` „Faktury z KSeF” (link w menu już był, ale strona nie istniała): zakładki Zakupy / Sprzedaż, wyszukiwarka, filtry statusu, płatności i księgowania, kafelki, akcje pojedyncze i masowe.
- Oznaczanie: nowa / zaakceptowana / do wyjaśnienia / odrzucona / ukryta, płatność: niezapłacona / częściowo / zapłacona / przelew zlecony.
- Faktura KSeF → koszt albo przychód z kategorią KPiR i datą księgowania (cofnięcie możliwe). Kategorie w `lib/ksef/inbox-types.ts`, numery kolumn to podpowiedź do sprawdzenia z wzorem KPiR na dany rok.
- Podgląd faktury z XML (`/ksef/[id]`): wizualizacja FA(2)/FA(3) (strony, pozycje, stawki VAT, płatność, konta), pobranie XML, „Drukuj / zapisz PDF” (PDF z okna druku przeglądarki). XML pobierany z KSeF przy pierwszym podglądzie i zapisywany w bazie.
- Trasy `/api/ksef/invoices/*` i `/api/integrations/ksef` rozpoznają teraz użytkownika z nowej sesji (wcześniej `supabase.auth.getUser()` zawsze zwracało brak użytkownika, bo aplikacja nie używa Supabase Auth). Trasy z `companyId` sprawdzają dostęp do firmy.

Uwierzytelnianie KSeF bez zmian: certyfikat XAdES z env, kontekst = NIP firmy. Ścieżka B (biuro 7712928529) nadal do zrobienia.

## Do zrobienia przed/po wdrożeniu (kolejność)

1. Supabase → SQL Editor: `scripts/007-etap1-jeden-skrypt.sql` (tworzy `ksef_imported_invoices` i `ksef_sync_runs`, dodaje kolumny etapu 1; typ `company_id` dobiera do `companies.id`). Dla produkcyjnej bazy TSK to jedyny potrzebny skrypt: CHECK-i z 005 już tam są. `005` i `006` zostają dla baz, w których `ksef_imported_invoices` już istnieje.
2. Vercel → Settings → Environment Variables: dodać zmienne z tabeli niżej i zrobić redeploy.
3. Ustawić hasła (bcrypt) kontom, które logowały się hasłem 12345678. Bez `NEXT_PUBLIC_DEMO_MODE=true` to hasło przestaje działać.
4. Po sprawdzeniu: odebrać rolom anon/authenticated odczyt `users.password_hash` (instrukcja na końcu pliku 006).

## Nowe zmienne środowiskowe

| Zmienna | Wymagana | Opis |
|---|---|---|
| `SESSION_SECRET` | tak (zalecane) | losowy ciąg min. 32 znaki, np. `openssl rand -hex 32`. Bez niej sekret jest wyprowadzany z `SUPABASE_SERVICE_ROLE_KEY`. Zmiana wylogowuje wszystkich. |
| `CRON_SECRET` | tak, dla crona | losowy ciąg; Vercel sam dołącza go do wywołań crona. Bez niej cron zwraca 401. |
| `ADMIN_API_SECRET` | opcjonalna | tylko do ręcznego `POST /api/auth/set-password` (nagłówek `x-admin-secret`). Bez niej trasa jest wyłączona. |
| `NEXT_PUBLIC_DEMO_MODE` | opcjonalna | `true` = konta testowe i hasło 12345678. Na produkcji zostaw puste. |

## Znane ograniczenia i kolejne kroki

- Pozostałe trasy API (poza KSeF, nowymi i logowaniem) nadal nie sprawdzają sesji, a część stron czyta dane bezpośrednio kluczem anon. Do przepięcia na `lib/session.ts` w kolejnych krokach.
- Reset hasła e-mailem: brak wysyłki e-mail w projekcie, dlatego ekran „Nie pamiętasz hasła?” kieruje do biura.
- Limit prób logowania działa w pamięci jednej instancji. Docelowo tabela lub Upstash.
- Cron na planie Hobby: raz dziennie. Na Pro można częściej (np. co 6 h), zmieniając `schedule` w `vercel.json`.
- Link weryfikacyjny KSeF na wizualizacji (kod QR I) trzeba potwierdzić z aktualną specyfikacją KSeF 2.0. Obrazek kodu QR jeszcze nie jest generowany.
- `ksef_imported_invoices.company_id` jest uuid; firmy demo z mock-data mają id tekstowe, więc działają tylko firmy z bazy.
- Etap 1 nie obejmuje jeszcze ścieżki B (biuro jako kontekst), pobierania jako Podmiot3, samofakturowania i VAT RR.
- Etapy 2–5 planu: faktura gotowa do KSeF, wysyłka do KSeF, pieniądze i JPK, dodatki.
