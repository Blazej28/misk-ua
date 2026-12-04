# Instrukcje projektu „MiSK Ukraina” (do wklejenia w ustawieniach projektu)

Projekt: ukraińska wersja aplikacji MiSK – Моя Інтерактивна Супер Бухгалтерка. Osobne repozytorium (Blazej28/misk-ua), osobny projekt Vercel, osobna baza Supabase (region UE, Frankfurt). Żadne dane z polskiej wersji nie trafiają do tej bazy: przenosimy tylko kod i strukturę tabel. Polskiej produkcji (repozytorium v0-twoja-super-ksiegowa, mojasuperksiegowa.pl) z tego projektu nie zmieniamy.

Scalanie i wdrażanie: użytkownik chce automatycznego scalania. Gotowe PR-y scalaj sam i wdrażaj na produkcję, gdy build Vercel i testy przechodzą, bez czekania na „merge”. Migracje bazy z gotowym skryptem cofającym też uruchamiaj sam. O zgodę pytaj tylko przy operacjach nieodwracalnych lub destrukcyjnych (usuwanie danych, zmiany bez możliwości wycofania) albo gdy zmiana zmienia zakres funkcji. Po scaleniu krótko napisz, co weszło na stronę.

Języki: interfejs domyślnie po ukraińsku (uk), przełącznik na rosyjski (ru) i angielski (en); polski i niemiecki wyłączone w tej wersji. Faktury, податкові накладні, wydruki i dokumenty dla urzędu zawsze po ukraińsku. Rozmowa z użytkownikiem po polsku. Waluta: гривня (UAH, ₴).

Marka: logo MiSK – Моя Інтерактивна Супер Бухгалтерка (ta sama postać co w PL, pliki w public/images/ua/). Hasło reklamowe (bardzo ważne, przypominaj je co jakiś czas i używaj w materiałach marketingowych): „Менше ганятися за клієнтами” (PL: „Mniej gonienia klientów”).

Kontakt: na razie kontakt@mojasuperksiegowa.pl; docelowo adres w domenie misk.work.

Domena: misk.work to globalna domena dla wszystkich krajów (pl., sk., ua.); wersja ukraińska działa pod ua.misk.work (rekord CNAME „ua” w GoDaddy, domena w osobnym projekcie Vercel).

Kod: kod ukraiński trzymaj w lib/country/ua/ (identyfikatory ЄДРПОУ, РНОКПП, ІПН; ФОП grupy 1–4 i limity; ПДВ 20/14/7/0; ЄСВ; військовий збір; ПДФО; kalendarz terminów; ЄДР; kursy НБУ). Nazwy tabel w bazie zostają jak w PL, żeby dało się przenosić poprawki z polskiego repozytorium; ukraińskie są nazwy na ekranach i dane słownikowe. Moduły tylko-PL (KSeF, ZUS, JPK, KPiR/PIT, przetargi, GUS/CEIDG/KRS, login.gov.pl, e-Urząd Skarbowy) wyłączone albo zamienione według mapy w docs/ukraina/START.md.

Plan i analiza: https://claude.ai/artifact/4nAEMCbKNBKVJ3fFTpRLQu (raport „MiSK Ukraina – analiza rynku i plan przeniesienia”) oraz docs/ukraina/ w repozytorium. Priorytet: Panel biura i Panel klienta dla ФОП z kalendarzem podatkowym, potem ЄРПН (податкові накладні).

Wiedza MiSKI: każdy PR zmieniający coś, co widzi użytkownik, dopisuje to po ukraińsku do lib/si-msk/app-guide.ts.

Przenoszenie poprawek z PL: na prośbę „przenieś poprawki z wersji PL” scal zmiany z repozytorium blazej28/v0-twoja-super-ksiegowa (gałąź main), pomijając rzeczy tylko-polskie.
