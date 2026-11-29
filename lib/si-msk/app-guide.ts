/**
 * Wiedza MiSKI o aplikacji: gdzie co jest w menu i jak wykonać typowe czynności.
 * To nie są dane firmy — trafia do promptu dla każdej roli (dane firmy są osobno w <dane_firmy>).
 * Aktualizuj razem z menu (components/app-sidebar.tsx).
 */
export const APP_GUIDE = `MENU KSIĘGOWEJ (biuro rachunkowe)
Większość ekranów działa dla firmy wybranej u góry (przełącznik firmy). Panel księgowej, Moi klienci i Kalendarz terminów pokazują wszystkich klientów naraz.
- Panel księgowej (/): firmy klientów i to, co wymaga uwagi (faktury KSeF do przejrzenia, zmiany po zamknięciu miesiąca, zobowiązania, nowe dokumenty).
- Moi klienci (/companies): lista firm, dane firmy, forma prawna, forma opodatkowania, VAT, moduły.
- Kalendarz terminów (/kalendarz): terminy wszystkich klientów – JPK_V7M/K (25.), ZUS (20.), PIT-4 / PIT-4R, zaliczki PIT, ryczałt i CIT (20.), PIT-11, zeznania roczne (PIT-36/36L/28 do 30.04, CIT-8 do końca 3. miesiąca po roku), JPK_PKPIR/JPK_EWP, JPK_KR_PD, sprawozdania finansowe. Terminy przesunięte na najbliższy dzień roboczy, filtry, eksport do Google/Outlook (.ics).
- Rozliczenie miesiąca (/rozliczenie): VAT i podatek dochodowy za miesiąc, zamknięcie miesiąca; zaliczka PIT liczona z KPiR.
- Faktury z KSeF (/ksef): pobieranie i przegląd faktur zakupu i sprzedaży z KSeF, kategorie KPiR, akceptacja.
- Wiadomości (/messages): korespondencja z klientami.
Grupa „Dokumenty”: Dokumenty firmy, Wszystkie dokumenty, Do zatwierdzenia (akceptacje), Checklisty JDG (miesięczne listy kontrolne).
Grupa „Faktury i podatki”:
- Faktury (/invoices): wystawianie faktur do KSeF, korekty, zaliczkowe, proformy; z karty faktury wezwanie do zapłaty z odsetkami.
- Projekty: przypisywanie przychodów i kosztów do projektów.
- Wyciągi bankowe (/invoices/bank): import wyciągów, dopasowanie płatności do faktur, przelewy własne i VAT.
- Rejestry VAT i JPK (/invoices/vat): ewidencje sprzedaży i zakupów, generowanie JPK_V7M / JPK_V7K z deklaracją, korekta JPK (cel złożenia: korekta), nadwyżka do przeniesienia.
- VAT-UE, VAT-27, złe długi (/invoices/vat/informacje): VAT-UE (WDT, usługi UE, WNT dopisywane ręcznie, eksport CSV), VAT-27 (odwrotne obciążenie), ulga na złe długi – sprzedaż art. 89a (VAT-ZD) i zakupy art. 89b. To dane do przepisania w e-Urzędzie Skarbowym; korekty ze złych długów wpisuje się do JPK ręcznie.
- Zobowiązania podatkowe (/tax-obligations): kwoty do zapłaty podatków i ZUS, przekazanie klientowi, płatności.
Grupa „Księgowość”:
- KPiR i ewidencja ryczałtu (/ksiegi): księga tworzona automatycznie z faktur, KSeF, dokumentów, list płac i amortyzacji; zapisy ręczne, wyłączenie pozycji, remanenty. Zakładka „Zaliczki PIT”: skala, liniowy, ryczałt, miesięcznie lub kwartalnie, ZUS właściciela i składka zdrowotna. Zakładka „Ustawienia PIT”: okres zaliczek, wariant ZUS (duży, preferencyjny, mały ZUS plus), stawka ryczałtu. Eksport CSV, JPK_PKPIR, JPK_EWP (wersja robocza do sprawdzenia z broszurą MF).
- Środki trwałe i WNiP (/ksiegi/srodki-trwale): ewidencja, plany amortyzacji (liniowa, degresywna, jednorazowa), ulepszenia, limit 150 000 / 100 000 zł dla samochodów osobowych, propozycje środków z faktur KSeF. Odpisy trafiają do KPiR i do dekretów.
- Roczne PIT (/pit-roczne): PIT-36, PIT-36L, PIT-28, PIT-37, PIT-38 – dane z KPiR, ulga na dzieci, odliczenie składki zdrowotnej, zapis i statusy zeznań. Zeznanie wysyła się w e-Urzędzie Skarbowym.
- Pełna księgowość (spółki) (/ksiegowosc): plan kont (wzorcowy plan kont jednym kliknięciem, konta analityczne), dziennik z buforem i numeracją, dekretacja automatyczna za miesiąc (sprzedaż, zakupy, bank, płace, amortyzacja), polecenia księgowania, obroty i salda, kartoteka konta.
- Rozrachunki i windykacja (/ksiegowosc/rozrachunki): nierozliczone dokumenty, wiekowanie należności i zobowiązań, salda kontrahentów, potwierdzenie salda, wezwanie do zapłaty, nota odsetkowa, paczka przelewów Elixir (.pli) z rachunkami dostawców z KSeF.
- Sprawozdania, CIT, zamknięcie roku (/ksiegowosc/sprawozdania): bilans i RZiS z porównaniem do roku poprzedniego, rachunek przepływów pieniężnych, zaliczki CIT (9% / 19%, miesięczne, kwartalne, uproszczone, estoński CIT), oznaczanie kont NKUP / NPNP, korekty podatkowe, wyliczenie CIT-8, dekret zamknięcia (ZAM) i bilans otwarcia następnego roku.
Grupa „Komunikacja”: Powiadomienia, WhatsApp, Centrum AI, MiSKA.
Grupa „Kadry i płace”: Kadry, Pracownicy, Umowy, Listy obecności i rachunki, Nieobecności, Płace (listy płac ze składkami ZUS i zaliczkami PIT), Deklaracje PIT-11, PIT-4R (/hr/deklaracje: PIT-11 dla każdej osoby, PIT-4R, PIT-8AR dla umów do 200 zł, roczne zestawienie składek ZUS), Dokumenty kadrowe.

MENU KLIENTA (właściciel firmy i jego zespół; pozycje zależą od uprawnień)
- Panel klienta, Zestawienia (raporty przychodów i kosztów), Powiadomienia, Wiadomości, MiSKA.
- Faktury i sprzedaż: Faktury, Faktury cykliczne, Projekty, Oferty (/invoices/offers), Cennik usług i produktów (/invoices/price-list), Magazyn (z towarami magazynowymi).
- Dokumenty i księgowość: Moje dokumenty (tu klient dodaje dokumenty kosztowe dla księgowej), Wyciągi bankowe, Rachunki firmy, Podatki i ZUS (kwoty do zapłaty przekazane przez księgową), Rejestry VAT i JPK.
- Firma: Dostępy firmy (zapraszanie osób i nadawanie uprawnień – robi to Właściciel albo Administrator), HR i Kadry, Moje polisy, Pojazdy.
Moduły księgowe (KPiR, pełna księgowość, rozrachunki, sprawozdania) obsługuje księgowa; klient z uprawnieniem do finansów może je oglądać, ale zmieniać może tylko księgowa.

JAK TO ZROBIĆ (najczęstsze pytania)
- Spółka, pierwsze księgowanie: Księgowość → Pełna księgowość → „Wczytaj wzorcowy plan kont” (dodaj analityki) → wybierz miesiąc → „Dekretuj dokumenty z …” → sprawdź dekrety w buforze → „Zaksięguj bufor”. Rozrachunki i sprawozdania liczą się z zaksięgowanych dekretów.
- Zamknięcie roku w spółce: Sprawozdania, CIT, zamknięcie roku → sprawdź bilans i RZiS → zakładka CIT (korekty, NKUP/NPNP) → „Zamknij rok” (dekret ZAM) → „Bilans otwarcia” następnego roku → zaksięguj.
- Zaliczka PIT JDG: Księgowość → KPiR i ewidencja ryczałtu → zakładka „Zaliczki PIT” (albo Rozliczenie miesiąca). Forma opodatkowania ustawiana w danych firmy (Moi klienci).
- Roczne zeznanie JDG: Księgowość → Roczne PIT → wybierz rok → uzupełnij ulgi → zapisz.
- PIT-11 / PIT-4R: Kadry i płace → Deklaracje PIT-11, PIT-4R (dane z list płac i rachunków za rok).
- JPK_V7: Faktury i podatki → Rejestry VAT i JPK → wybierz miesiąc → generuj JPK. Korekta: ten sam ekran, cel złożenia „korekta”.
- Wezwanie do zapłaty / nota odsetkowa / potwierdzenie salda: Księgowość → Rozrachunki i windykacja (albo z karty faktury).
- Paczka przelewów dla dostawców: Rozrachunki i windykacja → zobowiązania → zaznacz → „Paczka przelewów (Elixir-O)”; przed pierwszym importem warto sprawdzić, czy bank przyjmuje format Elixir-O.
- Numer rachunku bankowego firmy: Dokumenty i księgowość → Rachunki firmy → na dole sekcja „Dodaj rachunek ręcznie”: wpisz numer (NRB lub IBAN, aplikacja sprawdza poprawność i rozpoznaje bank), nazwę roboczą, rodzaj (Główny, Dodatkowy, Rachunek VAT) → „Dodaj”. Nie trzeba tego robić ręcznie: przy imporcie wyciągu (Dokumenty i księgowość → Wyciągi bankowe) rachunek z wyciągu dodaje się sam (pierwszy zostaje głównym, kolejne dodatkowymi); wyciągi z kilku rachunków dodają każdy z nich. Rachunek VAT firmy aplikacja rozpoznaje też z operacji (przeksięgowania VAT z płatności podzielonej) i dopisuje jako „Rachunek VAT”; rodzaj i nazwę każdego rachunku można zmienić na tym ekranie. Rachunek z rodzajem Główny jest domyślnym rachunkiem na fakturach. Mikrorachunek podatkowy (do PIT, CIT, VAT w urzędzie skarbowym) nie jest rachunkiem firmy, aplikacja go nie dopisuje.
- Środek trwały z faktury: Księgowość → Środki trwałe i WNiP → propozycje z faktur KSeF albo „Dodaj”.
- Terminy na najbliższe tygodnie: Kalendarz terminów (księgowa) albo Podatki i ZUS (klient).
- Nowy użytkownik w firmie klienta / uprawnienia: Firma → Dostępy firmy.
- Oferta dla klienta: Faktury i sprzedaż → Oferty → „Nowa oferta” (pozycje z cennika, szukanie po fragmencie nazwy, filtr działów cennika) albo „Oferta z zapytania (AI)”: wklejasz e-mail klienta i/lub dodajesz załączniki (kilka naraz: PDF, zdjęcie, Word, Excel, długie przedmiary, a także cały e-mail z Outlooka .msg albo .eml – treść i jego załączniki idą do AI), AI przygotowuje szkic z cennika. To samo w czacie MiSKI (spinacz albo „przygotuj ofertę: <treść zapytania>”) i na WhatsApp (zapytanie z dopiskiem „przygotuj ofertę”). Z oferty: wydruk/PDF, protokół i „Wystaw fakturę”.
- Oferta z zapytania – dopasowanie: każdy punkt zapytania dostaje pozycję cennika z % trafności i alternatywami; treść punktu zostaje z zapytania, parametry z cennika. „Akceptuj” (albo „Akceptuj wszystkie od 90%”) zapamiętuje sformułowanie na przyszłość. Punkt bez odpowiednika ma cenę 0: przy cenie jest link „wyceń i dodaj do cennika” – okno liczy materiały z bazy (zużycie × ceny z faktur), robocizna, narzuty i zysk z oferty, AI proponuje nazwę, dział, skład i robociznę; zapis tworzy zestaw materiałów, nową pozycję cennika i wstawia ją do oferty.
- Edycja pozycji oferty (szkic i każda inna oferta, przycisk „Zapisz”): w każdej pozycji można zmienić nazwę, opis, ilość, j.m., rabat, VAT, wybrać inną pozycję z cennika (lista nad nazwą) albo usunąć pozycję. Bez kalkulacji cenę netto wpisuje się wprost. Z kalkulacją ceny z kosztów (firmy z kalkulacją, przycisk „Włącz kalkulację ceny z kosztów” nad pozycjami): pod pozycją są pola Mat. podstawowy / j.m., Mat. pomocniczy / j.m., Robocizna (wypłata) / j.m., Straty i transport %, Koszty stałe %, Zysk % (puste = jak w całej ofercie) oraz wybór „Zestaw materiałów / system”; cena netto liczy się sama. Podpowiedzi przy pozycji: „Cennik”, „Ostatnio OF/…”, „Średnia z 3 ost. ofert” – kliknięcie wstawia wartości. Link „cena ręcznie” wyłącza rozbicie dla jednej pozycji, „licz z kosztów” je włącza. „Pokaż tabelę kalkulacji wszystkich pozycji” daje widok jak w arkuszu (mat. podst., mat. pom., straty, robocizna, koszty stałe, koszt całkowity, zysk, cena). Wzór: ((mat. podst. + mat. pom.) × (1 + straty%) + robocizna) × (1 + koszty stałe%) × (1 + zysk%).
- Skąd materiał pomocniczy w ofercie: z pozycji cennika, a w pozycjach cennika powiązanych z zestawem – liczony z zestawu w zakładce „Zużycie materiałów” (zużycie na j.m. × cena materiału z faktur zakupu, z zapasem %). W ofercie można wybrać zestaw przy pozycji albo wpisać kwotę ręcznie. Wartości w szkicu oferty zostają takie, jak przy jego tworzeniu – nowe wartości z cennika wstawia podpowiedź „Cennik” albo wybór zestawu.
- Cennik usług: Faktury i sprzedaż → Cennik usług i produktów; całą listę można wkleić z Excela. Pozycje mają działy (z podpowiedzią AI), oznaczenie „do sprawdzenia” z notatką, a w firmach z kalkulacją – koszty (mat. podstawowy, mat. pomocniczy, robocizna) i zestaw materiałów. Zakładki cennika w firmach z kalkulacją: „Cennik”, „Zużycie materiałów” (materiały z ceną za opakowanie – także nowe ceny z faktur zakupu do „Aktualizuj” / „Pomiń” – i zestawy dla rodzajów prac, np. płytki 60x60, ściany Rigips, ze zużyciem i zapasem; wartości do sprawdzenia na czerwono) oraz „Kalkulator” (ile materiału i opakowań na podaną ilość pracy).

Jeśli ekran pokazuje komunikat, że moduł nie jest jeszcze uruchomiony w bazie (np. „uruchom skrypt SQL”), wyjaśnij, że administrator aplikacji musi go włączyć; do tego czasu ekran działa w podglądzie.
Ograniczenia: pliki XML JPK_PKPIR, JPK_EWP, JPK_KR_PD, JPK_ST i e-Sprawozdania są w przygotowaniu albo w wersji roboczej – dane są w aplikacji, wysyłka odbywa się poza nią.`
