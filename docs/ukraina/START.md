# MiSK Україна – punkt startowy

To repozytorium jest kopią kodu MiSK PL (blazej28/v0-twoja-super-ksiegowa, gałąź main, commit a5fdf51 z 4.12.2026, z pełną historią). Od tego miejsca rozwijamy wersję ukraińską. Danych z bazy PL tu nie ma, tylko kod.

- Analiza rynku i plan (podatki, konkurencja, mapa funkcji PL → UA): https://claude.ai/artifact/4nAEMCbKNBKVJ3fFTpRLQu
- Instrukcje projektu w Claude: `instrukcje-projektu-misk-ukraina.md` (w paczce: 01-…)
- Rzeczy do zrobienia poza kodem: `do-zrobienia.md`
- Prototyp Panelu klienta (UA/RU/EN): `prototyp/prototyp-panel-klienta-ua.html` + zrzuty `prototyp/prototyp-*.png`
- Logo: `public/images/ua/` (`logo-misk-ua.*` z postacią, `misk-napis-ua.*` sam napis, `misk-logo-bez-napisu.webp`)
- Stałe podatkowe 2026 (punkt wyjścia): `lib/country/ua/stawki-2026.ts`

## Ustalenia

| Co | Wartość |
| --- | --- |
| Marka | MiSK (po łacinie), rozwinięcie „Моя Інтерактивна Супер Бухгалтерка” |
| Hasło | „Менше ганятися за клієнтами” (PL: „Mniej gonienia klientów”) |
| Języki | uk domyślny, przełącznik ru i en; pl i de wyłączone; dokumenty urzędowe zawsze uk |
| Waluta | UAH (₴) |
| Domena | `ua.misk.work` (misk.work = globalna domena: pl., sk., ua.) |
| Infrastruktura | osobne repo, osobny projekt Vercel (`fra1`), osobna baza Supabase (Frankfurt) |
| Klienci na start | biura rachunkowe obsługujące ФОП i małe ТОВ; ФОП grup 1–3 |

## Kolejne kroki (etap 1, ok. 2–3 tygodnie)

1. **Baza Supabase UA** (Frankfurt). Struktura: zrzut samego schematu z bazy PL (`pg_dump --schema-only`) zapisany jako `sql/ua/001-schemat.sql` albo migracje ze `scripts/` i `sql/` **bez** skryptów z danymi (seed, `*-demo*`, importy firm, `*vtask*`, `*adbal*`, `seed-financial-test-data*`). Żadnych danych z PL.
2. **Projekt Vercel UA** podpięty do tego repo, region `fra1`. Zmienne: nowe klucze Supabase, `SESSION_SECRET`, `CRON_SECRET`, `VAPID_*`, klucz AI; bez `KSEF_*`, `CEIDG_*`, `GUS_*`; nowe `COUNTRY=UA`, `DEFAULT_LOCALE=uk`, `DEFAULT_CURRENCY=UAH`. Crony KSeF, ZUS i JPK wyłączone. Domena `ua.misk.work` (CNAME `ua` w GoDaddy na adres podany przez Vercel).
3. **Język**: `lib/i18n/core.ts` – w wersji UA tylko `uk`, `ru`, `en`, domyślnie `uk`. Słowniki `lib/i18n/dict/uk.ts`, `ru.ts`, `en.ts` już są; dopisać słownictwo podatkowe UA (ФОП, ЄСВ, ЄРПН, ПН, ПРРО…). Faktury i wydruki zawsze po ukraińsku.
4. **Marka**: podmienić logo na `public/images/ua/*`, nazwę w `app/layout.tsx`, `app/manifest.ts`, `components/app-sidebar.tsx`, `components/brand/miska-loading-screen.tsx`, stronie logowania i rejestracji; hasło „Менше ганятися за клієнтами”.
5. **Pakiet `lib/country/ua/`**: walidacja ЄДРПОУ (8 cyfr) i РНОКПП (10 cyfr, suma kontrolna), ІПН (12 cyfr); grupy ФОП i limity; stawki ПДВ 20/14/7/0; ЄСВ; військовий збір; ПДФО 18%; kalendarz terminów (z dniami wolnymi i przesunięciami); wyszukiwanie firmy w ЄДР (dane otwarte), kursy НБУ (`bank.gov.ua/NBUStatService`).
6. **Wyłączyć moduły tylko-PL** w menu i trasach: KSeF, ZUS, JPK, KPiR/PIT/ryczałt, przetargi, konto prywatne z PIT, GUS/CEIDG/KRS/Biała lista, login.gov.pl, e-Urząd Skarbowy.
7. **Panel klienta UA** według prototypu: karta „До сплати” (ЄРПН, ПДВ, ЄСВ, єдиний податок + військовий збір), „Бракує документів”, licznik limitu grupy ФОП, MiSKA po ukraińsku.
8. **Wiedza MiSKI**: `lib/si-msk/app-guide.ts` przepisać po ukraińsku dla ekranów wersji UA; baza wiedzy `miska_knowledge` od zera.

## Etap 2

- Faktury: рахунок-фактура, акт, видаткова накладна; податкова накладна (XML J12010) z podpisem КЕП i rejestracją w ЄРПН (przez API Електронного кабінету albo partnera, np. M.E.Doc / Вчасно), kontrola terminów i blokad СМКОР.
- Deklaracje: jednolity podatek ФОП (grupy 1–3), ПДВ miesięczna, kwartalne rozliczenie ПДФО/ВЗ/ЄСВ za pracowników.
- Bank: import wyciągów monobank i ПриватБанк (API), IBAN UA, kod QR przelewu wg standardu НБУ, tytuły płatności podatków.
- ПРРО: integracja z Checkbox (paragony do dokumentów).
- Kadry i płace UA, pełna księgowość wg П(С)БО dla ТОВ.
- Import z BAS/1С dla firm odchodzących od zakazanego oprogramowania.
- Gotowość na ПДВ dla ФОП od 2027 (projekt ustawy: próg 4 mln ₴) – ostrzeżenie przy zbliżaniu się do progu.

## Mapa funkcji PL → UA (skrót)

| Zostaje (tylko tłumaczenie) | Zamienić | Dodać |
| --- | --- | --- |
| Panel biura, Panel klienta, Mój link, Dokumenty, zdjęcia faktur (AI), faktury z maila, Brakuje dokumentów, MiSKA, Centrum AI, wiadomości, komentarze, akceptacje, czas pracy biura, Cofnij, kalkulacja cen, oferty, magazyn | Faktury → рахунок/накладна/акт; KSeF → ЄРПН; ZUS → ЄСВ; KPiR/PIT → книга обліку доходів i deklaracja ФОП; JPK/VAT-7 → deklaracja ПДВ; GUS/CEIDG → ЄДР; banki PL → monobank/ПриватБанк; kasa fiskalna → ПРРО; kadry → ПДФО/ВЗ/ЄСВ | kalendarz podatkowy ФОП, licznik limitu grupy, podpis КЕП (plik klucza, Дія.Підпис), tryb oszczędny przy słabym internecie, import z BAS/1С |

## Domena

`misk.work` to globalna domena MiSK dla wszystkich krajów (decyzja z 4.12.2026): `pl.misk.work`, `sk.misk.work`, `ua.misk.work`. Strona główna `misk.work` może wybierać kraj i język.

## Przenoszenie poprawek z wersji PL

Nazwy tabel zostają jak w PL. Kod ukraiński trzymaj w `lib/country/ua/`, żeby poprawki z PL dało się przenosić: dodaj repo PL jako `upstream` (`git remote add upstream https://github.com/blazej28/v0-twoja-super-ksiegowa`) i regularnie scalaj `upstream/main` (albo poproś Claude w projekcie UA: „przenieś poprawki z wersji PL”).
