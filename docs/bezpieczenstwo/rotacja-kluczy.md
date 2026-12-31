# Rotacja kluczy i sekretów – procedura

Stan na 16.12.2026. **Nie wykonywać rotacji produkcyjnej bez osobnej decyzji właściciela** (część kluczy wyloguje
użytkowników albo odetnie integracje). Sekrety są w Vercel → misk-pl → Settings → Environment Variables
(Production / Preview osobno) i w GitHub → Settings → Secrets (`SUPABASE_DB_URL` dla migracji).

## Zasady ogólne

1. Nowy sekret generuj lokalnie (`openssl rand -base64 48`) albo w panelu dostawcy; nie wklejaj go do czatu,
   ticketu ani repozytorium.
2. Zmień wartość w Vercel (Production), potem **Redeploy** ostatniego wdrożenia produkcyjnego – zmienne działają
   dopiero w nowym wdrożeniu.
3. Unieważnij stary klucz u dostawcy dopiero po sprawdzeniu, że nowe wdrożenie działa (logowanie, wysyłka e-mail,
   KSeF, bank).
4. Zapisz w dzienniku zmian: co, kiedy, kto, dlaczego (bez wartości).

## Klucze i skutki rotacji

| Zmienna | Skutek zmiany | Uwagi |
|---|---|---|
| `SESSION_SECRET` | wszyscy wylogowani (sesje i kody podpisane starym kluczem tracą ważność) | brak obsługi dwóch kluczy naraz – robić w nocy; zalecana zmiana w kodzie: `SESSION_SECRET_PREVIOUS` do weryfikacji przez okres przejściowy |
| `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_JWT_SECRET` | rotacja w Supabase → Settings → API (nowe klucze API) | po zmianie JWT secret wszystkie tokeny Supabase nieważne; najpierw Vercel, potem unieważnienie starych kluczy |
| `KSEF_ENCRYPTION_KEY`, `MAIL_ENCRYPTION_KEY`, `SHOP_ENCRYPTION_KEY` | **dane zaszyfrowane starym kluczem przestają się odczytywać** (tokeny KSeF, hasła poczty, klucze sklepów) | wymaga skryptu ponownego szyfrowania (odczyt starym, zapis nowym) w jednej operacji; kod nie ma dziś wersji klucza – do zrobienia przed pierwszą rotacją |
| `CRON_SECRET` | crony Vercel dostają nowy nagłówek automatycznie po redeploy | bez przestoju |
| `RESEND_API_KEY`, `RESEND_INBOUND_WEBHOOK_SECRET` | wysyłka e-mail / poczta przychodząca | webhook secret zmienić równocześnie w Resend |
| `META_WA_ACCESS_TOKEN`, `META_WA_APP_SECRET`, `META_WA_VERIFY_TOKEN` | WhatsApp | app secret i verify token zmienić też w Meta for Developers |
| `SMSAPI_TOKEN` | SMS | nowy token w panelu dostawcy |
| `ENABLE_BANKING_PRIVATE_KEY` | połączenia z bankami | nowy klucz aplikacji w Enable Banking; istniejące zgody bankowe mogą wymagać ponownej autoryzacji |
| `KSEF_CERT_KEY`, `KSEF_CERT_PASSWORD`, `KSEF_ENTITY_CERT_*` | certyfikat KSeF | rotacja razem z nowym certyfikatem w KSeF |
| `ELEVENLABS_API_KEY` i `OPENAI_API_KEY` (głos MiSKi), `ANTHROPIC_API_KEY` (MiSKa, odczyt dokumentów), klucze AI Gateway | AI | bez przestoju |
| `GOOGLE_CALENDAR_CLIENT_SECRET`, `MS_MAIL_CLIENT_SECRET`, `ALLEGRO_CLIENT_SECRET` | integracje OAuth | sekret klienta zmienić u dostawcy; tokeny użytkowników zostają |
| `VAPID_PRIVATE_KEY` / `VAPID_PUBLIC_KEY` | powiadomienia push – subskrypcje trzeba odnowić | rzadko rotować |
| `SUPABASE_DB_URL` (GitHub) | workflow „Migracje bazy” | zmiana hasła bazy w Supabase → Database |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | testy e2e na podglądach | Vercel → Deployment Protection |

## Po wycieku (tryb awaryjny)

1. Natychmiast rotuj wyciekły klucz (pomiń okres przejściowy), redeploy.
2. Sprawdź logi Vercel i Supabase z okresu ekspozycji.
3. Dla kluczy szyfrujących: najpierw skrypt ponownego szyfrowania na kopii bazy, potem produkcja.
4. Oceń obowiązek zgłoszenia naruszenia do PUODO (72 h) – decyzja administratora danych.
