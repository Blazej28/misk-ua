import { IS_UA } from '@/lib/country'
import { describe, expect, it } from 'vitest'
import { fileHead, fileTaxpayerNip, headerText, recognizeFile } from '@/lib/przeniesienie/recognize'
import { buildXlsx, buildXlsxBook } from '@/lib/export/xlsx-write'
import { mimeFromName, sniffMime } from '@/lib/files/mime'

/**
 * Panel Bomba (/przeniesienie) – test rozpoznawania plików ze starego biura na syntetycznych plikach:
 * JPK (V7, FA, KR, PKPIR, EWP, ST, WB, MAG), e-Deklaracje PIT/CIT, UPO, KEDU z Płatnika, e-faktury, e-Sprawozdanie,
 * wyciągi MT940 i CSV z banków, tabele CSV/Excel (Optima, Symfonia, Subiekt), PDF-y umów, polis i pełnomocnictw
 * oraz pliki nietypowe (UTF-16, windows-1250, inne rozszerzenia, dane mylące w wierszach tabeli).
 * Oczekiwanie = pozycja checklisty (itemKey); null = rozpoznanie zostaje dla MiSKi (AI) albo człowieka.
 */

const enc = (s: string) => new TextEncoder().encode(s)
const cp1250 = (s: string) => {
  // tylko polskie znaki
  const m: Record<string, number> = {
    ą: 0xb9,
    ć: 0xe6,
    ę: 0xea,
    ł: 0xb3,
    ń: 0xf1,
    ó: 0xf3,
    ś: 0x9c,
    ź: 0x9f,
    ż: 0xbf,
    Ą: 0xa5,
    Ć: 0xc6,
    Ę: 0xca,
    Ł: 0xa3,
    Ń: 0xd1,
    Ó: 0xd3,
    Ś: 0x8c,
    Ź: 0x8f,
    Ż: 0xaf,
  }
  return Uint8Array.from([...s].map(c => m[c] ?? c.charCodeAt(0)))
}
const xl = (rows: (string | number)[][]) => buildXlsx({ name: 'Arkusz1', rows } as any)

const jpk = (kod: string, extra = '') => `<?xml version="1.0" encoding="UTF-8"?>
<JPK xmlns="http://crd.gov.pl/wzor/2021/12/27/11148/" xmlns:etd="http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2021/06/08/eD/DefinicjeTypy/">
<Naglowek><KodFormularza kodSystemowy="${kod}" wersjaSchemy="1-0E">${kod.split(' ')[0].replace(/_V7[MK]/, '_VAT')}</KodFormularza><WariantFormularza>2</WariantFormularza><DataWytworzeniaJPK>2026-12-01T10:00:00</DataWytworzeniaJPK><NazwaSystemu>Comarch ERP Optima</NazwaSystemu><CelZlozenia poz="P_7">1</CelZlozenia><KodUrzedu>1471</KodUrzedu><Rok>2026</Rok><Miesiac>11</Miesiac></Naglowek>
<Podmiot1 rola="Podatnik"><OsobaNiefizyczna><NIP>5250001009</NIP><PelnaNazwa>Test sp. z o.o.</PelnaNazwa></OsobaNiefizyczna></Podmiot1>${extra}</JPK>`
const edekl = (kod: string, nr: string, ns = '2023/12/13/13064') => `<?xml version="1.0" encoding="UTF-8"?>
<Deklaracja xmlns="http://crd.gov.pl/wzor/${ns}/" xmlns:etd="http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2022/09/13/eD/DefinicjeTypy/">
<Naglowek><KodFormularza kodPodatku="${kod.startsWith('CIT') ? 'CIT' : 'PIT'}" kodSystemowy="${kod} (${nr})" rodzajZobowiazania="Z" wersjaSchemy="1-0E">${kod}</KodFormularza><WariantFormularza>${nr}</WariantFormularza><CelZlozenia poz="P_7">1</CelZlozenia><Rok>2025</Rok></Naglowek>
<Podmiot1 rola="Podatnik"><etd:OsobaFizyczna><etd:NIP>1234563218</etd:NIP><etd:ImiePierwsze>JAN</etd:ImiePierwsze></etd:OsobaFizyczna></Podmiot1></Deklaracja>`

const mt940 = `:20:ST261130
:25:/PL61109010140000071219812874
:28C:00211/1
:60F:C261129PLN1000,00
:61:2611301130C200,00NTRFNONREF//
:86:020~00TRF~20FV 1/2026
:62F:C261130PLN1200,00
`
const mt940Header = `{1:F01BREXPLPWAXXX0000000000}{2:I940BREXPLPWXXXXN}{4:\r\n${mt940.replace(/\n/g, '\r\n')}-}`

type C = [string, string, Uint8Array | string, string | null]
const cases: C[] = [
  // JPK
  ['JPK_V7M Optima', 'JPK_V7M_2026_11.xml', jpk('JPK_V7M (3)'), 'jpk_v7'],
  ['JPK_V7K', 'jpk.xml', jpk('JPK_V7K (3)'), 'jpk_v7'],
  ['JPK_V7M bez nazwy (export.xml)', 'export.xml', jpk('JPK_V7M (2)'), 'jpk_v7'],
  ['JPK_FA(4)', 'JPK_FA_11.xml', jpk('JPK_FA (4)', '<Faktura><P_2A>FV 1</P_2A></Faktura>'), 'faktury'],
  ['JPK_KR', 'jpk_kr.xml', jpk('JPK_KR (1)'), 'ksiegi_rok'],
  ['JPK_KR_PD', 'plik.xml', jpk('JPK_KR_PD (1)'), 'ksiegi_rok'],
  ['JPK_PKPIR', 'a.xml', jpk('JPK_PKPIR (3)'), 'kpir'],
  ['JPK_EWP', 'a.xml', jpk('JPK_EWP (4)'), 'kpir'],
  ['JPK_ST', 'a.xml', jpk('JPK_ST (1)'), 'srodki_trwale'],
  ['JPK_ST_KR', 'a.xml', jpk('JPK_ST_KR (1)'), 'srodki_trwale'],
  ['JPK_WB', 'a.xml', jpk('JPK_WB (1)'), 'bank'],
  ['JPK_MAG', 'a.xml', jpk('JPK_MAG (2)'), 'remanent'],
  ['JPK_V7 UTF-8 BOM', 'x.xml', '\uFEFF' + jpk('JPK_V7M (3)'), 'jpk_v7'],
  ['JPK_V7 windows-1250', 'x.xml', cp1250(jpk('JPK_V7M (3)').replace('Test', 'Łódź Żółć')), 'jpk_v7'],
  [
    'JPK_V7 w UTF-16 z BOM',
    'x.xml',
    (() => {
      const s = '\uFEFF' + jpk('JPK_V7M (3)')
      const b = new Uint8Array(s.length * 2)
      for (let i = 0; i < s.length; i++) {
        b[i * 2] = s.charCodeAt(i) & 255
        b[i * 2 + 1] = s.charCodeAt(i) >> 8
      }
      return b
    })(),
    'jpk_v7',
  ],
  [
    'JPK_V7 z prefiksem tns:',
    'x.xml',
    jpk('JPK_V7M (3)').replace(/<(\/?)(JPK|Naglowek|KodFormularza)/g, '<$1tns:$2'),
    'jpk_v7',
  ],
  ['JPK_V7 z wielkim .XML', 'JPK.XML', jpk('JPK_V7M (3)'), 'jpk_v7'],
  // e-Deklaracje
  ['PIT-36', 'zeznanie.xml', edekl('PIT-36', '30'), 'pit_rok'],
  ['PIT-36L', 'z.xml', edekl('PIT-36L', '19'), 'pit_rok'],
  ['PIT-28', 'z.xml', edekl('PIT-28', '27'), 'pit_rok'],
  ['PIT-38', 'z.xml', edekl('PIT-38', '17'), 'pit_rok'],
  ['PIT-11', 'z.xml', edekl('PIT-11', '29'), 'listy_plac'],
  ['PIT-4R', 'z.xml', edekl('PIT-4R', '12'), 'listy_plac'],
  ['PIT-8AR', 'z.xml', edekl('PIT-8AR', '13'), 'listy_plac'],
  ['CIT-8', 'z.xml', edekl('CIT-8', '33'), 'cit_rok'],
  ['VAT-UE', 'z.xml', edekl('VAT-UE', '5'), 'jpk_v7'],
  [
    'PIT-36 z załącznikiem PIT/ZG',
    'z.xml',
    edekl('PIT-36', '30').replace('</Deklaracja>', '<Zalaczniki><PIT-ZG>...</PIT-ZG></Zalaczniki></Deklaracja>'),
    'pit_rok',
  ],
  [
    'UPO do JPK_V7',
    'UPO.xml',
    `<?xml version="1.0"?><Potwierdzenie xmlns="http://e-deklaracje.mf.gov.pl/Repozytorium/Definicje/UPO/"><NazwaPodmiotuPrzyjmujacego>Ministerstwo Finansów</NazwaPodmiotuPrzyjmujacego><NumerReferencyjny>abc</NumerReferencyjny><Dokument><NIP1>5250001009</NIP1><KodFormularza kodSystemowy="JPK_V7M (3)">JPK_VAT</KodFormularza></Dokument></Potwierdzenie>`,
    'jpk_v7',
  ],
  [
    'UPO do PIT-36',
    'upo_pit.xml',
    `<?xml version="1.0"?><Potwierdzenie xmlns="http://e-deklaracje.mf.gov.pl/"><NumerReferencyjny>abc</NumerReferencyjny><KodFormularza kodSystemowy="PIT-36 (30)">PIT-36</KodFormularza></Potwierdzenie>`,
    'pit_rok',
  ],
  [
    'UPO do CIT-8',
    'upo.xml',
    `<?xml version="1.0"?><Potwierdzenie xmlns="http://e-deklaracje.mf.gov.pl/"><NumerReferencyjny>abc</NumerReferencyjny><KodFormularza kodSystemowy="CIT-8 (33)">CIT-8</KodFormularza></Potwierdzenie>`,
    'cit_rok',
  ],
  // KEDU
  [
    'KEDU Płatnik .xml',
    'DRA_11_2026.xml',
    `<?xml version="1.0" encoding="windows-1250"?><KEDU wersja_schematu="1" xmlns="http://www.zus.pl/2022/KEDU_5_5"><naglowek.KEDU><program><producent>Asseco Poland SA</producent><symbol>Płatnik</symbol></program></naglowek.KEDU><ZUSDRA id_dokumentu="1"></ZUSDRA></KEDU>`,
    'listy_plac',
  ],
  [
    'KEDU .kdu',
    'export.kdu',
    `<?xml version="1.0" encoding="windows-1250"?><KEDU wersja_schematu="1"><ZUSRCA></ZUSRCA></KEDU>`,
    'listy_plac',
  ],
  [
    'KEDU tylko ZUS RSA',
    'x.xml',
    `<?xml version="1.0"?><KEDU wersja_schematu="1"><ZUSRSA></ZUSRSA></KEDU>`,
    'listy_plac',
  ],
  [
    'KEDU ZUS ZUA (zgłoszenie)',
    'zgloszenia.xml',
    `<?xml version="1.0"?><KEDU wersja_schematu="1"><ZUSZUA></ZUSZUA></KEDU>`,
    'pracownicy',
  ],
  // KSeF / UBL
  [
    'e-faktura KSeF FA(3)',
    'faktura.xml',
    `<?xml version="1.0"?><Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/"><Naglowek><KodFormularza kodSystemowy="FA (3)" wersjaSchemy="1-0E">FA</KodFormularza></Naglowek></Faktura>`,
    'faktury',
  ],
  [
    'UBL invoice',
    'inv.xml',
    `<?xml version="1.0"?><Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"></Invoice>`,
    'faktury',
  ],
  // MT940
  ['MT940 .sta', 'wyciag.sta', mt940, 'bank'],
  ['MT940 .txt bez nazwy', 'export.txt', mt940, 'bank'],
  ['MT940 .mt940', 'x.mt940', mt940, 'bank'],
  ['MT940 z nagłówkiem SWIFT .txt', '1234.txt', mt940Header, 'bank'],
  ['MT940 .940', 'a.940', mt940, 'bank'],
  ['MT940 .exp', 'a.exp', mt940, 'bank'],
  ['MT940 .pli', 'a.pli', mt940, 'bank'],
  ['MT940 bez rozszerzenia', 'wyc_2026_11', mt940, 'bank'],
  ['MT940 .csv ext (błędne)', 'x.csv', mt940, 'bank'],
  // CSV banki
  [
    'mBank CSV',
    'lista_operacji.csv',
    cp1250(
      'mBank S.A. Bankowość Detaliczna;\n#Klient;\nJAN TEST;\n\n#Data operacji;#Opis operacji;#Rachunek;#Kategoria;#Kwota;\n2026-11-02;PRZELEW;eKonto;Inne;-100,00 PLN;\n',
    ),
    'bank',
  ],
  [
    'PKO CSV',
    'history.csv',
    '"Data operacji","Data waluty","Typ transakcji","Kwota","Waluta","Saldo po transakcji","Opis transakcji"\n"2026-11-02","2026-11-02","Przelew","-100.00","PLN","900.00","Tytuł: FV 1"\n',
    'bank',
  ],
  [
    'ING CSV',
    'Lista_transakcji.csv',
    cp1250(
      '"Lista transakcji"\n"Dokument nr 0001"\n\n"Data transakcji";"Data księgowania";"Dane kontrahenta";"Tytuł";"Nr rachunku";"Nazwa banku";"Szczegóły";"Nr transakcji";"Kwota transakcji (waluta rachunku)";"Waluta"\n2026-11-02;2026-11-02;"Jan";"FV 1";"\'123";"ING";"";"1";-100,00;PLN\n',
    ),
    'bank',
  ],
  [
    'Millennium CSV',
    'historia_transakcji.csv',
    'Numer rachunku/karty,Data transakcji,Data rozliczenia,Rodzaj transakcji,Na konto/Z konta,Odbiorca/Zleceniodawca,Opis,Obciążenia,Uznania,Saldo,Waluta\nPL123,2026-11-02,2026-11-02,PRZELEW,PL456,Jan,FV 1,-100.00,,900.00,PLN\n',
    'bank',
  ],
  [
    'Santander CSV bez nagłówka – zostaje dla MiSKi (AI)',
    'historia_2026-12-01.csv',
    '01-11-2026,30-11-2026,\'12345\',JAN TEST,PLN,"1000,00","1200,00",2,\n02-11-2026,02-11-2026,PRZELEW FV 1,JAN,PL123,"200,00","1200,00",1\n',
    null,
  ],
  [
    'Pekao CSV',
    'operacje.csv',
    'Data księgowania;Data waluty;Nadawca / Odbiorca;Adres nadawcy / odbiorcy;Rachunek źródłowy;Rachunek docelowy;Tytułem;Kwota operacji;Waluta;Numer referencyjny;Typ operacji;Kategoria\n02.11.2026;02.11.2026;Jan;ul. X 1;PL1;PL2;FV 1;-100,00;PLN;R1;PRZELEW;\n',
    'bank',
  ],
  // Plan kont
  ['Plan kont Optima CSV', 'plan_kont.csv', 'Konto;Nazwa;Typ\n010;Środki trwałe;Bilansowe\n', 'plan_kont'],
  [
    'Plan kont Symfonia CSV bez nazwy',
    'eksport.csv',
    'Symbol konta;Nazwa konta;Rodzaj\n010;Środki trwałe;B\n',
    'plan_kont',
  ],
  ['Plan kont nr/nazwa', 'pk.csv', 'Numer konta;Nazwa konta\n010;ŚT\n', 'plan_kont'],
  [
    'Plan kont xlsx z tytułem (Optima)',
    'Wydruk.xlsx',
    xl([
      ['Comarch ERP Optima'],
      ['Plan kont'],
      ['Firma: Test sp. z o.o.'],
      ['Okres: 2026'],
      [''],
      [''],
      [''],
      [''],
      [''],
      ['Numer konta', 'Nazwa konta', 'Typ'],
      ['010', 'Środki trwałe', 'B'],
    ]),
    'plan_kont',
  ],
  // ZOiS
  [
    'ZOiS CSV',
    'zois.csv',
    'Konto;Nazwa;BO Wn;BO Ma;Obroty Wn;Obroty Ma;Saldo Wn;Saldo Ma\n010;ŚT;100;0;0;0;100;0\n',
    'zois_bo',
  ],
  [
    'ZOiS xlsx bez nazwy',
    'raport.xlsx',
    xl([
      ['Konto', 'Nazwa konta', 'Obroty Wn', 'Obroty Ma', 'Saldo Wn', 'Saldo Ma'],
      ['010', 'ŚT', 1, 0, 1, 0],
    ]),
    'zois_bo',
  ],
  // Kontrahenci
  [
    'Kontrahenci Optima',
    'kontrahenci.csv',
    'Kod;Nazwa;NIP;Ulica;Miasto;Kod pocztowy\nK1;Firma;5250001009;Prosta 1;Warszawa;00-001\n',
    'kontrahenci',
  ],
  [
    'Kontrahenci z kontem bank',
    'baza.csv',
    'NIP;Nazwa;Adres;Nr konta bankowego\n5250001009;Firma;Prosta 1;PL61109010140000071219812874\n',
    'kontrahenci',
  ],
  [
    'Kontrahenci Subiekt',
    'kh.csv',
    'Symbol;Nazwa pełna;NIP;Miejscowość;Ulica;Kod\nK1;Firma;5250001009;Warszawa;Prosta;00-001\n',
    'kontrahenci',
  ],
  // Środki trwałe
  [
    'ŚT CSV',
    'st.csv',
    'Nr inwentarzowy;Nazwa;KŚT;Data przyjęcia;Wartość początkowa;Stawka amortyzacji;Umorzenie\n1;Laptop;491;2026-01-01;5000;30;1500\n',
    'srodki_trwale',
  ],
  [
    'ŚT xlsx',
    'Ewidencja.xlsx',
    xl([
      ['Nazwa', 'Wartość początkowa', 'Stawka %', 'Umorzenie narastająco'],
      ['Auto', 100000, 20, 20000],
    ]),
    'srodki_trwale',
  ],
  // Płace
  [
    'Lista płac CSV',
    'lp.csv',
    'Pracownik;Brutto;Składka emerytalna;Zaliczka PIT;Do wypłaty\nJan;8000;780;500;5800\n',
    'listy_plac',
  ],
  [
    'Lista płac xlsx Optima',
    'lista_plac_11.xlsx',
    xl([
      ['Lista płac nr 11/2026'],
      ['Pracownik', 'Wynagrodzenie zasadnicze', 'Brutto', 'Netto do wypłaty'],
      ['Jan', 8000, 8000, 5800],
    ]),
    'listy_plac',
  ],
  [
    'Pracownicy CSV',
    'prac.csv',
    'Nazwisko;Imię;PESEL;Stanowisko;Data zatrudnienia\nTest;Jan;80010112345;Księgowy;2020-01-01\n',
    'pracownicy',
  ],
  // Faktury
  [
    'Faktury CSV',
    'rejestr.csv',
    'Nr faktury;Data;Kontrahent;NIP;Netto;VAT;Brutto\nFV 1;2026-11-01;Firma;5250001009;100;23;123\n',
    'faktury',
  ],
  [
    'Rejestr VAT sprzedaży Symfonia',
    'rej.csv',
    'Lp;Nr dokumentu;Data wystawienia;Kontrahent;NIP;Netto 23%;VAT 23%;Brutto\n1;FV 1;2026-11-01;X;5250001009;100;23;123\n',
    'faktury',
  ],
  ['Cennik', 'towary.csv', 'Nazwa;Jm;Cena netto;Stawka VAT\nUsługa;szt;100;23\n', 'kontrahenci'],
  // KPiR
  [
    'KPiR CSV',
    'kpir.csv',
    'Lp;Data;Nr dowodu;Kontrahent;Opis;Przychód ze sprzedaży;Pozostałe przychody;Razem przychód;Zakup towarów;Wynagrodzenia w gotówce;Pozostałe wydatki\n1;2026-11-01;FV 1;X;Usługa;100;0;100;0;0;0\n',
    'kpir',
  ],
  // Excel
  [
    'Stary Excel .xls (BIFF) plan kont',
    'plan_kont.xls',
    new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
    'plan_kont',
  ],
  ['Stary Excel .xls bez nazwy', 'eksport.xls', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), null],
  ['XLSX uszkodzony', 'zois.xlsx', enc('to nie jest zip'), 'zois_bo'],
  [
    'XLSX ZOiS w 2. arkuszu',
    'dane.xlsx',
    buildXlsxBook([
      { name: 'Info', rows: [['Raport']] },
      { name: 'ZOiS', rows: [['Konto', 'Obroty Wn', 'Saldo Wn']] },
    ] as any),
    'zois_bo',
  ],
  // PDF / nazwy
  ['UPL-1 PDF', 'UPL-1_Kowalski.pdf', '%PDF-1.4', 'pelnomocnictwa'],
  ['PEL ZUS', 'PEL.pdf', '%PDF-1.4', 'pelnomocnictwa'],
  ['Pełnomocnictwo ogólne', 'Pełnomocnictwo ogólne PPO-1.pdf', '%PDF-1.4', 'pelnomocnictwa'],
  ['PPS-1 (do doręczeń)', 'PPS-1.pdf', '%PDF-1.4', 'pelnomocnictwa'],
  ['Polisa OC', 'Polisa OC WX12345.pdf', '%PDF-1.4', 'polisy'],
  ['OC samochodu', 'OC_samochod_2026.pdf', '%PDF-1.4', 'polisy'],
  ['Ubezpieczenie biura', 'ubezpieczenie_biura_PZU.pdf', '%PDF-1.4', 'polisy'],
  ['Umowa najmu', 'Umowa najmu lokalu.pdf', '%PDF-1.4', 'umowy_stale'],
  ['Umowa leasingu', 'Umowa_leasingu_operacyjnego.pdf', '%PDF-1.4', 'leasingi'],
  ['Umowa o pracę', 'umowa o prace - Kowalski.pdf', '%PDF-1.4', 'pracownicy'],
  ['Umowa zlecenia', 'Umowa_zlecenia_Nowak.pdf', '%PDF-1.4', 'pracownicy'],
  ['Umowa o dzieło', 'umowa o dzielo Nowak.pdf', '%PDF-1.4', 'pracownicy'],
  ['Umowa spółki', 'Umowa spolki.pdf', '%PDF-1.4', 'dane_spolki'],
  ['Odpis KRS', 'odpis_KRS_0000123456.pdf', '%PDF-1.4', 'dane_spolki'],
  ['CEIDG', 'wydruk_ceidg.pdf', '%PDF-1.4', 'dane_jdg'],
  ['Protokół przekazania', 'Protokół zdawczo-odbiorczy.pdf', '%PDF-1.4', 'protokol'],
  ['Zaśw. o niezaleganiu z US', 'zaswiadczenie_o_niezaleganiu_US.pdf', '%PDF-1.4', null],
  ['Zaśw. o niezaleganiu ZUS', 'zaswiadczenie_o_niezaleganiu_ZUS.pdf', '%PDF-1.4', 'zus_ulgi'],
  ['Harmonogram kredytu → stałe umowy (nie leasing)', 'harmonogram_splat_kredytu.pdf', '%PDF-1.4', 'umowy_stale'],
  ['Polisa leasingowa', 'polisa_do_leasingu.pdf', '%PDF-1.4', 'polisy'],
  ['Skan bez nazwy', 'skan0001.pdf', '%PDF-1.4', null],
  ['Zdjęcie', 'IMG_2031.jpg', new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), null],
  ['ZIP', 'archiwum.zip', new Uint8Array([0x50, 0x4b, 3, 4]), null],
  [
    'Sprawozdanie e-SF XML',
    'SF_2025.xml',
    `<?xml version="1.0"?><JednostkaInna xmlns="http://www.mf.gov.pl/schematy/SF/DefinicjeTypySprawozdaniaFinansowe/2018/07/09/JednostkaInnaWZlotych"><Naglowek><OkresOd>2025-01-01</OkresOd></Naglowek><Bilans/><RZiS/></JednostkaInna>`,
    'sprawozdanie',
  ],
  [
    'Sprawozdanie e-SF bez nazwy',
    'plik.xml',
    `<?xml version="1.0"?><tns:JednostkaInna xmlns:tns="http://www.mf.gov.pl/schematy/SF/DefinicjeTypySprawozdaniaFinansowe/2018/07/09/JednostkaInnaWZlotych"><tns:Naglowek/></tns:JednostkaInna>`,
    'sprawozdanie',
  ],
  // błędne / nietypowe
  ['XML uszkodzony', 'cos.xml', '<?xml version="1.0"?><JPK><Naglowek><KodForm', null],
  [
    'Plik HTML jako .xls (stary eksport)',
    'zois.xls',
    '<html><table><tr><td>Konto</td><td>Obroty Wn</td></tr></table></html>',
    'zois_bo',
  ],
  [
    'CSV z danymi mylącymi (kontrahenci z „amortyzacja” w nazwie)',
    'kontrahenci.csv',
    'NIP;Nazwa;Adres\n5250001009;Amortyzacja Sp. z o.o.;Prosta 1\n',
    'kontrahenci',
  ],
  [
    'Wyciąg CSV z KST w opisie',
    'wyciag.csv',
    'Data operacji;Opis;Kwota\n2026-11-01;Zakup KST 491 laptop - umorzenie;-100\n',
    'bank',
  ],
  [
    'Lista faktur z pracownikiem PESEL',
    'faktury.csv',
    'Nr faktury;Kontrahent;PESEL;Netto;VAT\nFV 1;Jan;80010112345;100;23\n',
    'faktury',
  ],
  ['TXT z notatką', 'notatki.txt', 'Hasło do e-Urzędu: brak\n', null],
  ['JPK_V7 o nazwie umowa.xml', 'umowa.xml', jpk('JPK_V7M (3)'), 'jpk_v7'],
  ['Wyciąg PDF', 'wyciag_11_2026.pdf', '%PDF-1.4', 'bank'],
  ['Deklaracja PIT bez XML', 'PIT-36 2025.pdf', '%PDF-1.4', 'pit_rok'],
  ['Deklaracja VAT-7 PDF', 'VAT-7 11.pdf', '%PDF-1.4', 'jpk_v7'],
  ['DRA PDF', 'ZUS DRA 11.2026.pdf', '%PDF-1.4', 'listy_plac'],
  ['Remanent', 'spis_z_natury_31.12.2025.xlsx', xl([['Lp', 'Nazwa', 'Ilość', 'Cena']]), 'remanent'],
]

describe.skipIf(IS_UA)('Panel Bomba – rozpoznanie typu pliku i pozycji checklisty', () => {
  it.each(cases)('%s (%s)', (_label, name, content, want) => {
    const bytes = typeof content === 'string' ? enc(content) : content
    const mime = sniffMime(bytes) || mimeFromName(name) || 'application/octet-stream'
    const rec = recognizeFile({ name, mime, head: fileHead(name, bytes) })
    expect(rec.itemKey).toBe(want)
    if (want === null) expect(rec.confident && !/ZIP/.test(rec.label)).toBe(false)
  })

  it('UPO opisane jako UPO (nie jako sama deklaracja) i przypięte do deklaracji', () => {
    const upo = `<?xml version="1.0"?><Potwierdzenie xmlns="http://e-deklaracje.mf.gov.pl/"><NumerReferencyjny>abc</NumerReferencyjny><KodFormularza kodSystemowy="PIT-36 (30)">PIT-36</KodFormularza></Potwierdzenie>`
    const rec = recognizeFile({ name: 'upo.xml', head: upo })
    expect(rec.label).toBe('UPO – poświadczenie odbioru PIT-36')
    expect(rec.itemKey).toBe('pit_rok')
  })

  it('nagłówek tabeli bez wierszy danych; tytuły nad tabelą zostają', () => {
    expect(headerText('Plan kont\nFirma: X\nKonto;Nazwa\n010;Amortyzacja\n')).toBe('Plan kont\nFirma: X\nKonto;Nazwa')
    expect(headerText('"Dokument nr 1"\n"Data";"Kwota"\n2026-01-01;5\n')).toBe('Data;Kwota')
  })
})

describe.skipIf(IS_UA)('Panel Bomba – NIP podatnika z pliku (przypisanie do firmy)', () => {
  it('JPK i e-Deklaracja: NIP z Podmiot1, UPO: NIP1', () => {
    expect(fileTaxpayerNip(jpk('JPK_V7M (3)'))).toBe('5250001009')
    expect(fileTaxpayerNip(edekl('PIT-36', '30'))).toBe('1234563218')
    expect(
      fileTaxpayerNip(
        '<Potwierdzenie><NumerReferencyjny>a</NumerReferencyjny><NIP1>525-000-10-09</NIP1></Potwierdzenie>',
      ),
    ).toBe('5250001009')
  })
  it('bez NIP dla e-faktur, CSV i MT940', () => {
    expect(
      fileTaxpayerNip(
        '<Faktura><Podmiot2><DaneIdentyfikacyjne><NIP>5250001009</NIP></DaneIdentyfikacyjne></Podmiot2></Faktura>',
      ),
    ).toBeNull()
    expect(fileTaxpayerNip('NIP;Nazwa\n5250001009;X')).toBeNull()
    expect(fileTaxpayerNip(mt940)).toBeNull()
    expect(fileTaxpayerNip(null)).toBeNull()
  })
})
