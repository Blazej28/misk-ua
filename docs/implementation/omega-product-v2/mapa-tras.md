# Mapa: menu klasyczne i nowy układ

Adresy ekranów się nie zmieniły. Zmieniło się tylko miejsce w menu. Tabelę generuje
`npx vitest run tests/workspace-v2.test.ts -u` z kodu menu, a ten sam test pilnuje, że żadna pozycja nie ginie.

## Firma

| Adres | Nazwa w menu klasycznym | Miejsce w nowym układzie |
|---|---|---|
| `/client` | Panel klienta | Dziś |
| `/client/reports` | Zestawienia | Więcej → Raporty |
| `/messages` | Wiadomości | Więcej → Komunikacja |
| `/poczta` | Poczta | Więcej → Komunikacja |
| `/whatsapp` | WhatsApp | Więcej → Komunikacja |
| `/si-msk` | MiSKa | Więcej → Komunikacja |
| `/analiza-plikow` | Analiza plików Excel | Więcej → Raporty |
| `/program-polecajacy` | Program polecający | Więcej → Firma |
| `/protokolant` | Moje protokoły (protokolant) | Sprzedaż |
| `/invoices` | Faktury | Sprzedaż |
| `/invoices/recurring` | Faktury cykliczne | Sprzedaż |
| `/invoices/projects` | Projekty | Operacje |
| `/invoices/projects/pracownicy` | Pracownicy na budowach | Operacje |
| `/invoices/offers` | Oferty | Sprzedaż |
| `/invoices/wz` | Видаткові накладні | Sprzedaż |
| `/przechowalnia` |  | Operacje |
| `/historia-pojazdow` | Historia pojazdów | Operacje |
| `/zlecenia` | Zlecenia serwisowe | Operacje |
| `/karnety` | Karnety i pakiety usług | Operacje |
| `/receptury` | Receptury i koszt dania | Operacje |
| `/najem` | Najem lokali i rozliczanie mediów | Operacje |
| `/wypozyczalnia` | Wypożyczalnia sprzętu | Operacje |
| `/czas-zlecen` | Czas pracy na zleceniach | Operacje |
| `/reklamacje` | Gwarancje i reklamacje | Operacje |
| `/wizyty` |  | Operacje |
| `/invoices/offers/protokoly` | Protokoły odbioru | Sprzedaż |
| `/invoices/protokoly-robot` | Protokoły odbioru robót | Sprzedaż |
| `/invoices/zostan-protokolantem` | Zostań protokolantem firmy | Sprzedaż |
| `/invoices/price-list` | Cennik usług i produktów | Sprzedaż |
| `/client/documents` | Moje dokumenty | Dokumenty |
| `/invoices/wz-od-dostawcow` | Накладні від постачальників | Koszty |
| `/invoices/do-zaplacenia` | До оплати | Pieniądze |
| `/invoices/bank/accounts` | Rachunki firmy | Pieniądze |
| `/client/taxes` | Податки та ЄСВ | Pieniądze |
| `/ksiegi` |  | Więcej → Księgowość (podgląd) |
| `/ksiegi/srodki-trwale` | Środki trwałe i wyposażenie | Więcej → Księgowość (podgląd) |
| `/invoices/vat` | Реєстр ПДВ | Więcej → Księgowość (podgląd) |
| `/hr` | HR i Kadry | Więcej → Kadry i płace |
| `/hr/contracts` | Umowy pracowników | Więcej → Kadry i płace |
| `/hr/attendance` | Listy obecności i rachunki | Więcej → Kadry i płace |
| `/hr/timesheets` | Czas pracy | Więcej → Kadry i płace |
| `/hr/listy-godzin` | Табелі годин (бригадири) | Więcej → Kadry i płace |
| `/hr/documents` | Dokumenty kadrowe | Więcej → Kadry i płace |
| `/hr/dokumentacja` | Dokumentacja BHP i badania | Więcej → Kadry i płace |
| `/hr/delegowanie` | Delegowanie za granicę (A1) | Więcej → Kadry i płace |
| `/hr/rozliczenie-wyplat` | Звірка виплат | Więcej → Kadry i płace |
| `/hr/te-same-osoby` | Te same osoby: Kadry i faktury | Więcej → Kadry i płace |
| `/produkcja/karty` | Karty produktów | Operacje |
| `/produkcja/zamowienia` | Zamówienia zakupu | Operacje |
| `/produkcja/niezgodnosci` | Niezgodności i reklamacje | Operacje |
| `/client/my-accountants` | Dostępy firmy | Więcej → Firma |
| `/client/insurance` | Moje polisy | Operacje |
| `/client/vehicles` | Pojazdy | Operacje |
| `/karty-paliwowe` | Karty paliwowe | Operacje |
| `/client/leases` | Leasingi | Operacje |
| `/client/badania-sprzetu` |  | Operacje |
| `/invoices/warehouse` | Magazyn | Operacje |
| `/client/koszt-misk` | Koszt MiSK | Więcej → Firma |
| `/invoices?tab=purchases` |  | Koszty |
| `/companies` | Moi klienci | Więcej → Ustawienia |
| `/client/my-accountants` | Dostępy firmy | Więcej → Firma |
| `/integrations` |  | Więcej → Ustawienia |
| `/settings/whatsapp` | Integracja WhatsApp | Więcej → Ustawienia |
| `/settings/phones` | Numery telefonów | Więcej → Ustawienia |
| `/activity` |  | Więcej → Ustawienia |
| `/archive` | Archiwum | Więcej → Ustawienia |
| `/settings` | Ustawienia firmy | Więcej → Ustawienia |

## Biuro

| Adres | Nazwa w menu klasycznym | Miejsce w nowym układzie |
|---|---|---|
| `/` | Panel księgowej | Dziś |
| `/moj-dzien` | Mój dzień | Dziś |
| `/companies` | Moi klienci | Klienci |
| `/companies/statusy` | Tablica statusów | Klienci |
| `/companies/czas-pracy` | Czas pracy i rentowność | Biuro |
| `/kalendarz` | Kalendarz terminów | Terminy |
| `/biuro/faktury` | Fakturowanie biura | Biuro |
| `/biuro/aml` | AML (pranie pieniędzy) | Biuro |
| `/rozliczenie` | Rozliczenie miesiąca | Wybrany klient: Podatki |
| `/messages` | Wiadomości | Komunikacja |
| `/poczta` | Poczta | Komunikacja |
| `/analiza-plikow` | Analiza plików Excel | Biuro |
| `/client/documents` | Moje dokumenty | Wybrany klient: Koszty |
| `/client/contracts` | Umowy firmy | Wybrany klient: Dokumenty |
| `/all-documents` | Wszystkie dokumenty | Dokumenty i wyjątki |
| `/approvals` | Do zatwierdzenia | Wybrany klient: Koszty |
| `/braki` | Lista braków | Wybrany klient: Koszty |
| `/companies/protokoly-przekazania` | Protokoły przekazania dokumentów | Dokumenty i wyjątki |
| `/przeniesienie` | Panel Bomba – dane ze starego biura | Klienci |
| `/invoices` | Faktury | Wybrany klient: Przychody / Sprzedaż |
| `/invoices/projects` | Projekty | Wybrany klient: Przychody / Sprzedaż |
| `/invoices/projects/pracownicy` | Pracownicy na budowach | Wybrany klient: Przychody / Sprzedaż |
| `/invoices/bank` | Wyciągi bankowe | Wybrany klient: Bank |
| `/invoices/vat` | Реєстр ПДВ | Wybrany klient: Podatki |
| `/tax-obligations` | Wyślij podatki klientowi | Wybrany klient: Wyślij podatki klientowi |
| `/tax-obligations/klienci` | Składki i podatki klientów | Terminy |
| `/ksiegi` |  | Wybrany klient: Przychody / Sprzedaż |
| `/ksiegi/srodki-trwale` | Środki trwałe i wyposażenie | Wybrany klient: Środki trwałe i wyposażenie |
| `/ksiegowosc` | Pełna księgowość: plan kont, dziennik | Wybrany klient: Pełna księgowość |
| `/ksiegowosc/rozrachunki` | Rozrachunki i windykacja | Wybrany klient: Przychody / Sprzedaż |
| `/ksiegowosc/potwierdzenia-sald` | Potwierdzenia sald | Wybrany klient: Przychody / Sprzedaż |
| `/ksiegowosc/sprawozdania` |  | Wybrany klient: Podatki |
| `/whatsapp` | WhatsApp | Komunikacja |
| `/ai-center` | Centrum AI | Komunikacja |
| `/si-msk` | MiSKa | Komunikacja |
| `/program-polecajacy` | Program polecający | Biuro |
| `/hr` | HR i Kadry | Wybrany klient: Kadry i płace |
| `/hr/employees` | Pracownicy | Wybrany klient: Kadry i płace |
| `/hr/contracts` | Umowy pracowników | Wybrany klient: Kadry i płace |
| `/hr/attendance` | Listy obecności i rachunki | Wybrany klient: Kadry i płace |
| `/hr/listy-godzin` | Табелі годин (бригадири) | Wybrany klient: Kadry i płace |
| `/hr/absences` | Nieobecności | Wybrany klient: Kadry i płace |
| `/hr/delegacje` | Відрядження | Wybrany klient: Kadry i płace |
| `/hr/delegowanie` | Delegowanie za granicę (A1) | Wybrany klient: Kadry i płace |
| `/hr/zaswiadczenia` | Zaświadczenia o zatrudnieniu | Wybrany klient: Kadry i płace |
| `/hr/rozliczenie-wyplat` | Звірка виплат | Wybrany klient: Kadry i płace |
| `/hr/documents` | Dokumenty kadrowe | Wybrany klient: Kadry i płace |
| `/hr/dokumentacja` | Dokumentacja BHP i badania | Wybrany klient: Kadry i płace |
| `/hr/te-same-osoby` | Te same osoby: Kadry i faktury | Wybrany klient: Kadry i płace |
| `/companies/forma-opodatkowania` | Przegląd form opodatkowania | Klienci |
| `/companies/zus` | ZUS klientów | Terminy |
| `/jpk-klientow` | JPK i UPO klientów | Terminy |
| `/all-documents?scope=mine` |  | Dokumenty i wyjątki |
| `/companies/komunikaty` |  | Komunikacja |
| `/invoices?tab=sales` |  | Wybrany klient: Przychody / Sprzedaż |
| `/invoices/new` |  | Wybrany klient: Przychody / Sprzedaż |
| `/invoices/contractors` |  | Wybrany klient: Przychody / Sprzedaż |
| `/invoices/recurring` | Faktury cykliczne | Wybrany klient: Przychody / Sprzedaż |
| `/invoices/offers` | Oferty | Wybrany klient: Przychody / Sprzedaż |
| `/invoices/wz` | Видаткові накладні | Wybrany klient: Przychody / Sprzedaż |
| `/przechowalnia` |  | Wybrany klient: Przychody / Sprzedaż |
| `/historia-pojazdow` | Historia pojazdów | Wybrany klient: Przychody / Sprzedaż |
| `/zlecenia` | Zlecenia serwisowe | Wybrany klient: Przychody / Sprzedaż |
| `/najem` | Najem lokali i rozliczanie mediów | Wybrany klient: Przychody / Sprzedaż |
| `/receptury` | Receptury i koszt dania | Wybrany klient: Przychody / Sprzedaż |
| `/karnety` | Karnety i pakiety usług | Wybrany klient: Przychody / Sprzedaż |
| `/wypozyczalnia` | Wypożyczalnia sprzętu | Wybrany klient: Przychody / Sprzedaż |
| `/reklamacje` | Gwarancje i reklamacje | Wybrany klient: Przychody / Sprzedaż |
| `/wizyty` |  | Wybrany klient: Przychody / Sprzedaż |
| `/invoices/price-list` | Cennik usług i produktów | Wybrany klient: Przychody / Sprzedaż |
| `/czas-zlecen` | Czas pracy na zleceniach | Wybrany klient: Przychody / Sprzedaż |
| `/invoices/warehouse` | Magazyn | Wybrany klient: Przychody / Sprzedaż |
| `/invoices/noty` |  | Wybrany klient: Przychody / Sprzedaż |
| `/invoices?tab=purchases` |  | Wybrany klient: Koszty |
| `/invoices/cost` |  | Wybrany klient: Koszty |
| `/invoices/wz-od-dostawcow` | Накладні від постачальників | Wybrany klient: Koszty |
| `/invoices/bank/accounts` | Rachunki firmy | Wybrany klient: Bank |
| `/rozliczenie?sekcja=zus` |  | Wybrany klient: ЄСВ |
| `/client/taxes` | Податки та ЄСВ | Wybrany klient: ЄСВ |
| `/invoices/vat/informacje` | VAT-UE, VAT-27, złe długi | Wybrany klient: Podatki |
| `/pit-roczne` | Roczne PIT | Wybrany klient: Podatki |
| `/client/vehicles` | Pojazdy | Wybrany klient: Środki trwałe i wyposażenie |
| `/karty-paliwowe` | Karty paliwowe | Wybrany klient: Środki trwałe i wyposażenie |
| `/client/leases` | Leasingi | Wybrany klient: Środki trwałe i wyposażenie |
| `/checklists` | Checklisty JDG | Wybrany klient: Dokumenty |
| `/settings/accounting-profile` |  | Wybrany klient: Dokumenty |
| `/hr/urlopy` | Urlopy | Wybrany klient: Kadry i płace |
| `/hr/stanowiska` | Stanowiska i jawność płac | Wybrany klient: Kadry i płace |
| `/hr/ppk-autozapis` | Autozapis do PPK 2027 | Wybrany klient: Kadry i płace |
| `/hr/legalizacja` | Legalizacja pobytu | Wybrany klient: Kadry i płace |
| `/client/my-accountants` | Dostępy firmy | Ustawienia |
| `/integrations` |  | Ustawienia |
| `/settings/whatsapp` | Integracja WhatsApp | Ustawienia |
| `/settings/phones` | Numery telefonów | Ustawienia |
| `/activity` |  | Ustawienia |
| `/archive` | Archiwum | Ustawienia |
| `/settings` | Ustawienia firmy | Ustawienia |
