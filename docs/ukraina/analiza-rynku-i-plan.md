# MiSK Ukraina – analiza rynku i plan przeniesienia

Stan: 4.12.2026. Wersja do edycji i komentarzy: https://claude.ai/artifact/4nAEMCbKNBKVJ3fFTpRLQu

## Podsumowanie

MiSK Ukraina startuje jako kopia całego kodu MiSK PL w osobnym repozytorium `misk-ua`, z osobną bazą i osobnym projektem Vercel, bez żadnych danych z Polski. Pierwsza grupa docelowa to ФОП (jednoosobowi przedsiębiorcy) na jednolitym podatku i biura rachunkowe, które ich obsługują. Ich największy ból to terminy, deklaracje i papiery w Електронний кабінет oraz rejestracja податкових накладних, czyli dokładnie to, w czym MiSK pomaga w Polsce.

| Decyzja | Wartość |
| --- | --- |
| Projekt w Claude | MiSK Ukraina |
| Repozytorium | `Blazej28/misk-ua` (prywatne) |
| Domena | `ua.misk.work` (misk.work = globalna domena, jak `pl.` i `sk.`) |
| Marka | MiSK po łacinie, rozwinięcie „Моя Інтерактивна Супер Бухгалтерка” |
| Hasło | „Менше ганятися за клієнтами” (PL: „Mniej gonienia klientów”) |
| Języki | ukraiński domyślny, przełącznik na rosyjski i angielski |
| Waluta | гривня (UAH, ₴) |
| Rozmowa z użytkownikiem | po polsku |

## Rynek ukraiński: podatki i obowiązki

Kwoty na 2026 (płaca minimalna 8 647 грн):

| Grupa ФОП | Jednolity podatek | Військовий збір | Limit przychodu 2026 | Kto |
| --- | --- | --- | --- | --- |
| 1 | do 332,80 грн/mies. | 864,70 грн/mies. | 1,44 mln грн | drobny handel, usługi dla ludności, bez pracowników |
| 2 | do 1 729,40 грн/mies. | 864,70 грн/mies. | 7,21 mln грн | usługi i handel, do 10 pracowników |
| 3 | 5% przychodu (3% z ПДВ) | 1% przychodu | 10,09 mln грн | IT, usługi dla firm, eksport; też ТОВ |
| 4 | od hektara | 864,70 грн/mies. | – | rolnicy |

- **ЄСВ**: minimum 1 902,34 грн miesięcznie za siebie, płacone kwartalnie, także bez przychodu. Za pracownika 22% od wynagrodzenia.
- **Pracownicy**: ПДФО 18% i військовий збір 5%. Od 2026 ФОП z pracownikami rozliczają ПДФО, ВЗ i ЄСВ co kwartał.
- **ТОВ**: podatek dochodowy 18% albo 3. grupa jednolitego podatku; pełna księgowość według П(С)БО.
- **ПДВ**: 20%, 14%, 7%, 0%. Każda податкова накладна musi być zarejestrowana w **ЄРПН** z podpisem КЕП: wystawione 1–15 dnia do końca miesiąca, 16–31 do 15. dnia następnego. СМКОР może zablokować rejestrację.
- **ПДВ dla ФОП od 2027 (projekt)**: automatyczna rejestracja jako płatnik ПДВ po przekroczeniu 4 mln грн przychodu (dane IV kw. 2025 – III kw. 2026). Projekt nieuchwalony.
- **ПРРО**: ФОП grup 2–4 przy sprzedaży za gotówkę i kartą wydają paragony przez programową kasę (Checkbox, Вчасно.Каса).
- **Deklaracje**: grupa 3 kwartalnie, grupy 1–2 rocznie, przez Електронний кабінет (cabinet.tax.gov.ua) z КЕП albo programy (M.E.Doc).
- **Дія**: rejestracja ФОП, Дія.Підпис. Dla MiSK sposób logowania i podpisu.
- **Rejestry**: ЄДР i rejestr płatników ПДВ jako dane otwarte; kursy z API НБУ; banki (monobank, ПриватБанк) mają API.
- **Wojna**: dane w UE (Frankfurt), praca przy przerwach w prądzie i słabym internecie, terminy bywają przesuwane.

Źródła: https://dou.ua/lenta/news/whats-new-taxes-2026/ , https://sud.ua/uk/news/publication/356601-dokhody-fop-za-2025-god-mogut-stat-osnovaniem-dlya-avtomaticheskogo-nds-s-2027-go

## Konkurencja i nisza MiSK

W styczniu 2026 Держспецзвʼязку wpisała 1С i BAS na listę zakazanego oprogramowania (dla państwa i infrastruktury krytycznej), projekt ustawy 13505 przewiduje kary dla wszystkich od 2030. Według badania Dilovod 47% MŚP z automatyzacją używa rosyjskich programów, 38% księgowych rozważa zmianę.

| Program | Co robi | Słabość, którą MiSK wykorzysta |
| --- | --- | --- |
| BAS / 1С | pełna księgowość, kadry, handel | lista zakazanego oprogramowania, instalacja lokalna, drogie wdrożenia |
| M.E.Doc | sprawozdania, ЄРПН, obieg dokumentów | stary interfejs, tylko komputer, brak pracy z klientem biura |
| Dilovod, Дебет Плюс | ukraińskie programy księgowe | brak AI, słaby panel klienta biura |
| Вчасно | elektroniczny obieg dokumentów, накладні, kasa | narzędzie do dokumentów, nie księgowość |
| Checkbox | programowa kasa ПРРО | tylko kasa (MiSK może się łączyć) |
| Taxer, ПриватБанк, monobank | proste rozliczenie ФОП z telefonu | dobre dla jednego ФОП, bez biura, kadr, ofert i rozmowy z księgową |

**Nisza MiSK**: biuro rachunkowe z wieloma klientami (ФОП i małe ТОВ) w jednej przeglądarce, panel klienta w telefonie, MiSKA po ukraińsku, przypomnienia o terminach. Dodatkowo ukraińscy przedsiębiorcy w Polsce prowadzący firmę w obu krajach.

Źródła: https://7eminar.ua/news/16193-ci-naspravdi-zaboronena-bas , https://mind.ua/news/20290126-bilshist-kompanij-avtomatizuvali-buhoblik-ale-polovina-z-rosijskim-pz , https://privatbank.ua/business/tax-help

## Mapa funkcji PL → UA

| Moduł MiSK PL | W wersji UA | Co konkretnie |
| --- | --- | --- |
| Panel biura, lista klientów, Panel klienta, Mój link | zostaje | tłumaczenie, waluta ₴ |
| Dokumenty, zdjęcia faktur (AI), faktury z maila, Brakuje dokumentów | zostaje | AI rozpoznaje рахунки, акти, видаткові накладні, чеки ПРРО |
| MiSKA, Centrum AI | zostaje | wiedza po ukraińsku od nowa |
| Wiadomości, komentarze, akceptacje, czas pracy biura, Cofnij | zostaje | tłumaczenie |
| Kalkulacja cen, oferty, magazyn, kilometrówka | zostaje | stawki i normy od nowa |
| Faktury sprzedaży | zamienić | рахунок-фактура, видаткова накладна, акт; ЄДРПОУ/РНОКПП, ІПН; ПДВ 20/14/7/0 |
| KSeF | zamienić | ЄРПН: податкова накладна (XML J12010), КЕП, terminy i blokady СМКОР |
| ZUS | zamienić | ЄСВ 22% i minimum za ФОП; військовий збір 1% / 864,70 ₴ |
| KPiR, PIT, ryczałt | zamienić | книга обліку доходів ФОП, deklaracja jednolitego podatku, limity grup |
| JPK, VAT-7 | zamienić | deklaracja ПДВ, rejestr ПН |
| Pełna księgowość, CIT | etap 2 | П(С)БО, podatek 18% |
| Kadry i płace | etap 2 | ПДФО 18%, ВЗ 5%, ЄСВ 22%, umowy ЦПХ |
| GUS, CEIDG, KRS, Biała lista | zamienić | ЄДР, rejestr płatników ПДВ, kursy НБУ |
| Bank | zamienić | monobank i ПриватБанк API, IBAN UA, QR wg standardu НБУ |
| Kasa fiskalna | zamienić | ПРРО (Checkbox) |
| Przetargi, konto prywatne z PIT, e-US, login.gov.pl | wyłączyć | wrócą przy popycie |
| — | dodać | kalendarz podatkowy ФОП z przypomnieniami |
| — | dodać | licznik limitu grupy i ostrzeżenie przed progiem ПДВ |
| — | dodać | podpis КЕП (plik klucza, Дія.Підпис) |
| — | dodać | tryb oszczędny przy słabym internecie |
| — | etap 2 | import z BAS/1С |

## Logo, prototyp, języki

Logo: ta sama postać i napis MiSK, linia „Моя Інтерактивна Супер Бухгалтерка” (folder `logo/`). Prototyp Panelu klienta z przełącznikiem UA/RU/EN (folder `prototyp/`, kwoty przykładowe). Języki: uk domyślny; ru tylko w interfejsie (dokumenty urzędowe zawsze po ukraińsku); en dla zagranicznych właścicieli. Polski i niemiecki wyłączone w wersji UA.

## Plan

| Etap | Zakres | Czas |
| --- | --- | --- |
| 1 | uk + ru/en, ₴, logo i hasło, wyłączenie modułów tylko-PL, `lib/country/ua/`, kalendarz podatkowy, Panel klienta wg prototypu, ЄДР, kursy НБУ | 2–3 tygodnie |
| 2 | податкові накладні i ЄРПН z КЕП, deklaracje ФОП i ПДВ, monobank/ПриватБанк, ПРРО | 4–6 tygodni |
| 3 | kadry i płace UA, pełna księgowość ТОВ, import z BAS/1С, ПДВ dla ФОП od 2027 | po pilotażu |

## Pytania do Błażeja

- Kto będzie administratorem danych i stroną umowy z klientami na Ukrainie?
- Biuro rachunkowe do pilotażu?
- Ceny w ₴: pakiet dla biura czy osobno dla ФОП?
- Rosyjski widoczny od razu na logowaniu czy tylko w ustawieniach?
