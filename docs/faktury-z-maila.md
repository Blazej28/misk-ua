# Faktury z maila – konfiguracja

- Odbiór: Resend, domena `dokumenty.mojasuperksiegowa.pl` (Receiving + Sending). Rekordy DNS w GoDaddy dodane przez „Auto configure” (MX `dokumenty`, TXT `resend._domainkey.dokumenty`, CNAME `send.dokumenty`, `rsend.dokumenty`). Główne MX (`@`) zostają przy ImprovMX (kontakt@).
- Wysyłka maili z aplikacji: domena `mojasuperksiegowa.pl` w Resend (tylko Sending), nadawca `EMAIL_FROM = Super Księgowa <faktury@mojasuperksiegowa.pl>`.
- Webhook Resend: `https://mojasuperksiegowa.pl/api/email/inbound`, zdarzenie `email.received`.
- Zmienne w Vercel: `RESEND_API_KEY`, `EMAIL_FROM`, `RESEND_INBOUND_WEBHOOK_SECRET` (opcjonalnie `INBOUND_EMAIL_DOMAIN`, domyślnie `dokumenty.mojasuperksiegowa.pl`).
- Kod: `lib/email/inbound.ts`, `lib/email/inbound-core.ts`, `app/api/email/inbound/route.ts`, kafelek `components/invoicing/email-inbox-card.tsx`.
- Baza: `scripts/105-faktury-z-maila.sql`, `scripts/106-odpowiedz-nadawcy.sql` (+ ROLLBACK).
