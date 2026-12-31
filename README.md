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
| AI | Claude wprost z API Anthropic (`ANTHROPIC_API_KEY`), pozostałe modele i zapas przez Vercel AI Gateway (modele wybierane zmiennymi `*_MODEL`) |
| Testy | Vitest (jednostkowe i bezpieczeństwa w `tests/`, bazy w `tests/db/`), Playwright (e2e w `e2e/`) |

## Struktura repozytorium

```
app/            strony i trasy API (app/api/*) – każda trasa sprawdza sesję i uprawnienia w firmie
components/     komponenty interfejsu
lib/            logika domenowa (bank, faktury, podatki, kadry, AI, bezpieczeństwo: lib/auth, lib/security)
scripts/        migracje bazy (scripts/NNN-nazwa.sql + plik -ROLLBACK), uruchamiane automatycznie po scaleniu;
                skrypty i18n-*.mjs do katalogu tłumaczeń
tests/          testy Vitest (tests/fixtures – dane testowe, klucze samopodpisane)
.github/        CI: testy, e2e, testy bazy i migracji, migracje po scaleniu, wiedza MiSKi
proxy.ts        weryfikacja podpisanej sesji przed każdym żądaniem
.env.example    lista zmiennych środowiskowych (bez wartości)
```

## Bezpieczeństwo

Mechanizmy ochrony danych, testy bezpieczeństwa, znane ograniczenia i zgłaszanie podatności: [`SECURITY.md`](SECURITY.md).
Procedury: rotacja kluczy (`docs/bezpieczenstwo/rotacja-kluczy.md`), etapy CSP (`docs/bezpieczenstwo/csp-etapy.md`),
kopie i odtwarzanie (`docs/kopie/README.md`).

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
- `scripts/` to dziennik wszystkich migracji od początku projektu, w kolejności numerów. Starsze pliki z uprawnieniami
  dla `anon`/`authenticated` albo politykami RLS zostały cofnięte późniejszymi migracjami (m.in. 301 – funkcje tylko
  dla `service_role`, 324 – usunięte stare polityki). Obowiązuje stan po ostatniej migracji: RLS włączony,
  0 uprawnień dla `anon`/`authenticated`, dostęp do danych wyłącznie przez serwer (`service_role`) po sprawdzeniu
  sesji i uprawnień w firmie.
- Filtry `.or()` Supabase: tekst od użytkownika jest wcześniej czyszczony ze znaków składni filtra (`, ( ) % " \`),
  identyfikatory sprawdzane jako UUID, a całość zawsze łączona przez AND z warunkiem `company_id` firmy,
  do której osoba ma dostęp – filtr nie może wyjść poza tę firmę.

## Kontakt

Zgłoszenia (także podatności): kontakt@mojasuperksiegowa.pl.

---

© MiSK. Kod zamknięty – wszelkie prawa zastrzeżone.
