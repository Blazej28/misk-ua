# Numer WhatsApp MiSK Polska

Stan na 17.12.2026.

| Co | Wartość |
|---|---|
| Numer nadawcy | +48 455 449 445 (tylko do komunikacji MiSKi, bez aplikacji WhatsApp na telefonie) |
| Konto WhatsApp Business (WABA) | „MiSK Polska”, ID `1424455706189063`, portfolio „Task” (business_id `4189739667975904`) |
| Phone Number ID | `1508235829044296` |
| Aplikacja Meta | „MiSKA - Moja Super Księgowa”, ID `3783289525155065` |
| Webhook | `https://vtask.app/api/whatsapp/meta-webhook`, subskrypcja WABA włączona |
| Token | użytkownik systemowy „Conversions API System User” ma pełny dostęp do WABA MiSK Polska |
| Poprzedni numer (testowy) | +1 555 171 3451, Phone Number ID `1435419876328012`, WABA `2230756394171371` („Test Messaging Account”) |

## Zmienne w Vercel (projekt misk-pl)

- `META_WA_PHONE_NUMBER_ID` = `1508235829044296`
- `META_WA_DISPLAY_NUMBER` = `+48455449445`
- `META_WA_BUSINESS_ACCOUNT_ID` = `1424455706189063`
- `META_WA_ACCESS_TOKEN`, `META_WA_APP_SECRET`, `META_WA_VERIFY_TOKEN` – bez zmian (ta sama aplikacja Meta)

Zmiana zmiennych działa dopiero po nowym wdrożeniu.

## Po zmianie numeru

1. Szablony wiadomości są przypisane do WABA – w nowym koncie trzeba je zgłosić ponownie:
   jako superadmin w panelu `/nimda/whatsapp-koszty` → „Szablony WhatsApp w Meta” → „Zgłoś brakujące szablony”.
   Bez tego powiadomienia do osób, które nie pisały w ciągu 24 godzin, czekają w kolejce (błąd 132001, tak było od 17.12.2026).
2. Subskrypcja webhooków: `GET /api/whatsapp/meta-subscribe` (lista), `POST` (subskrybuje aplikację).
3. Metoda płatności w WABA jest potrzebna do wiadomości wysyłanych z inicjatywy firmy (szablony).
4. Nazwa użytkownika WhatsApp (np. `misk.pl`) – rezerwacja w ustawieniach numeru w WhatsApp Manager.
   Gdy wejdą nazwy użytkowników, część osób może pisać bez numeru (BSUID) – aplikacja rozpoznaje dziś ludzi po numerze.
