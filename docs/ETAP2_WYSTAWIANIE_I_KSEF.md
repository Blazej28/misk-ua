# Etap 2: wystawianie faktur i wysyłka do KSeF

Stan na 19.11.2026. PR #8–#11.

## Przed użyciem
1. Supabase → SQL Editor: `scripts/008-etap2-wystawianie-faktur.sql` (idempotentny).
2. Firma w karcie klienta: „Wystawia w SuperKsięgowej”, uzupełniony NIP, nazwa i adres (trafiają na fakturę jako sprzedawca).
3. Wysyłka do KSeF: osoba z certyfikatu (`KSEF_CERT_PEM`/`KSEF_CERT_KEY`) musi mieć w KSeF uprawnienie do wystawiania faktur (InvoiceWrite) w kontekście NIP-u firmy.

## Gdzie co jest
| Funkcja | Miejsce |
|---|---|
| Numeracja, wartości domyślne, konta bankowe, katalog | `/invoices/settings` (Faktury → Ustawienia faktur) |
| Lista faktur wystawionych, wysyłka masowa | `/invoices`, zakładka „Wystawione” |
| Nowa faktura / korekta | `/invoices/new`, `/invoices/new?korekta=<id>` |
| Podgląd, druk/PDF, XML, wysyłka, UPO | `/invoices/sales/[id]` |

## Kod
- `lib/invoicing/`: stawki VAT FA(3), liczenie, numeracja, NBP, walidatory, zapis faktur (`invoice-service.ts`), generator FA(3) (`fa3-xml.ts`).
- `lib/ksef/send-invoices.ts`: sesja interaktywna KSeF 2.0, statusy, UPO, link KOD I.
- `app/api/invoicing/*`: API (sesja + dostęp do firmy).

## Zasady
- Szkic nie ma numeru. Numer nadaje `next_invoice_number` przy wystawieniu.
- Faktura w KSeF (lub w trakcie wysyłki) jest zablokowana: zmiany tylko korektą.
- XML wysłanej faktury jest zapisany (`xml_content`) i nie jest generowany ponownie, bo jego skrót jest w KSeF i w kodzie QR.
- Tylko środowisko produkcyjne KSeF (jak w etapie 1).

## Jeszcze nie ma
Faktury zaliczkowe/końcowe (ZAL/ROZ), tryb offline KSeF, wysyłka e-mailem, prawdziwy plik PDF (jest druk do PDF z przeglądarki), ścieżka B (biuro jako kontekst).
