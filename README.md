# MiSK Україна

**MiSK – Twój portfel biznesowy.** Moja Interaktywna Super Księgowa: dokumenty, faktury, bank, kadry i podatki firmy
w jednym miejscu, z asystentką AI (MiSKA) w aplikacji i na WhatsAppie. Jedna platforma dla właściciela firmy, jego zespołu
i biura rachunkowego.

Wersja krajowa: **UA** · https://ua.misk.work · interfejs: ukraiński. Pozostałe wersje: [misk-pl](https://github.com/Blazej28/misk-pl) (Polska), [misk-sk](https://github.com/Blazej28/misk-sk) (Słowacja).

## Najważniejsze moduły

- **Zakupy i sprzedaż** – faktury z maila, WhatsAppa, zdjęć i plików; rozpoznawanie przez AI, kontrola dubli i numeracji, wystawianie faktur (także walutowych).
- **Bank** – import wyciągów z plików (Open Banking EB nie obejmuje Ukrainy), wyciągi PDF/MT940, automatyczne dopasowanie płatności, kontrola salda z bankiem.
- **Księgowość i podatki** – ЄДРПОУ/РНОКПП, ПДВ, ЄСВ, kursy НБУ.
- **Kadry** – pracownicy, umowy i aneksy, dokumentacja BHP i badania, listy obecności, godziny z budów.
- **Współpraca z biurem rachunkowym** – panel biura, sprawy klient ↔ księgowa, udostępnianie firm, historia dostępów.
- **MiSKA** – asystentka AI odpowiadająca na pytania o firmę i wykonująca polecenia (wiedza o aplikacji w `lib/si-msk/app-guide.ts`).

## Technologia

| Warstwa | Rozwiązanie |
|---|---|
| Aplikacja | Next.js 16 (App Router, React 19, TypeScript), Tailwind CSS, Radix UI |
| Hosting | Vercel (funkcje serverless, cron), pliki w prywatnym Vercel Blob |
| Baza | Supabase (Postgres, Frankfurt), dostęp wyłącznie z serwera; RLS na każdej tabeli |
| AI | Vercel AI Gateway (modele wybierane zmiennymi `*_MODEL`) |
| Testy | Vitest (testy jednostkowe w `tests/`) |

## Struktura repozytorium

```
app/            strony i trasy API (app/api/*) – każda trasa sprawdza sesję i uprawnienia w firmie
components/     komponenty interfejsu
lib/            logika domenowa (bank, faktury, podatki, kadry, AI, bezpieczeństwo: lib/auth, lib/security)
scripts/        migracje bazy (scripts/NNN-nazwa.sql + plik -ROLLBACK), uruchamiane automatycznie po scaleniu
tests/          testy Vitest
proxy.ts        weryfikacja podpisanej sesji przed każdym żądaniem
SECURITY.md     model bezpieczeństwa, sekrety (tylko nazwy), historia naprawionych zagrożeń
.env.example    lista zmiennych środowiskowych (bez wartości)
```

## Uruchomienie lokalne

```bash
pnpm install
cp .env.example .env.local   # uzupełnij wartości dla własnej, testowej bazy Supabase
pnpm dev                     # http://localhost:3000
```

Kontrole przed scaleniem:

```bash
pnpm typecheck
pnpm test
pnpm audit --prod
```

## Zasady pracy

- Każda zmiana: osobna gałąź → Pull Request → build podglądowy Vercel → scalenie do `main` (wdrożenie produkcyjne).
- Migracje bazy: idempotentne pliki `scripts/NNN-nazwa.sql` z parą `-ROLLBACK`; po scaleniu uruchamia je workflow
  `.github/workflows/migracje-bazy.yml` i zapisuje w tabeli `misk_applied_migrations`.
- Zmiana widoczna dla użytkownika aktualizuje w tym samym PR wiedzę MiSKI (`lib/si-msk/app-guide.ts`)
  i listę nowości (`lib/marketing/features.ts`).
- Sekrety nigdy nie trafiają do repozytorium – są tylko w Vercel (typ Sensitive) i w sekretach GitHub Actions.

## Bezpieczeństwo

Opis architektury bezpieczeństwa, gdzie są sekrety i historia naprawionych zagrożeń: [SECURITY.md](SECURITY.md).
Zgłoszenia podatności: kontakt@mojasuperksiegowa.pl.

---

© MiSK. Kod zamknięty – wszelkie prawa zastrzeżone.
