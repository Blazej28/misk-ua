// Testy e2e: firma i właściciel w pustej bazie testowej (bez danych produkcyjnych).
// Użycie: TEST_DB_URL=… E2E_PASSWORD=… node e2e/seed.mjs
import bcrypt from 'bcryptjs'
import pg from 'pg'

const db = new pg.Client({ connectionString: process.env.TEST_DB_URL })
const password = process.env.E2E_PASSWORD
if (!password) throw new Error('Brak E2E_PASSWORD')

await db.connect()
const hash = await bcrypt.hash(password, 10)
await db.query(
  `insert into companies (id, name, nip, street, city, postal_code)
   values ('e2e-firma', 'Zefir e2e sp. z o.o.', '41000101', 'ul. Testowa 1', 'Łódź', '90-001')
   on conflict (id) do nothing`,
)
await db.query(
  `insert into users (id, email, name, role, password_hash)
   values ('e2e-wlasciciel', 'wlasciciel@e2e.example.test', 'Właściciel e2e', 'company_owner', $1)
   on conflict (id) do update set password_hash = excluded.password_hash`,
  [hash],
)
await db.query(
  `insert into users (id, email, name, role, password_hash)
   values ('e2e-admin', 'admin@e2e.example.test', 'Administrator e2e', 'super_admin', $1)
   on conflict (id) do update set password_hash = excluded.password_hash`,
  [hash],
)
await db.query(
  `insert into users (id, email, name, role, password_hash)
   values ('e2e-osoba', 'osoba@e2e.example.test', 'Anna Prywatna', 'client', $1)
   on conflict (id) do update set password_hash = excluded.password_hash`,
  [hash],
)
await db.query(
  `insert into users (id, email, name, role, password_hash)
   values ('e2e-ksiegowa', 'ksiegowa@e2e.example.test', 'Księgowa e2e', 'accountant', $1)
   on conflict (id) do update set password_hash = excluded.password_hash`,
  [hash],
)
await db.query(
  `insert into company_users (id, user_id, company_id, role)
   values ('e2e-cu-ksiegowa', 'e2e-ksiegowa', 'e2e-firma', 'accountant')
   on conflict (id) do nothing`,
)
await db.query(
  `insert into company_users (id, user_id, company_id, role)
   values ('e2e-cu', 'e2e-wlasciciel', 'e2e-firma', 'company_owner')
   on conflict (id) do nothing`,
)
// Osoba tylko od agencji pracy: widzi moduł agencji i nic więcej z firmy
await db.query(
  `insert into users (id, email, name, role, password_hash)
   values ('e2e-agencja', 'agencja@e2e.example.test', 'Rekruterka e2e', 'client', $1)
   on conflict (id) do update set password_hash = excluded.password_hash`,
  [hash],
)
await db.query(
  `insert into company_users (id, user_id, company_id, role, permissions)
   values ('e2e-cu-agencja', 'e2e-agencja', 'e2e-firma', 'invoicer', $1)
   on conflict (id) do nothing`,
  [['module:work_agency:full']],
)
// Brygadzista: test zmienia mu rolę i projekty w „Zespół” (e2e/agencja-pracy.spec.ts)
await db.query(
  `insert into users (id, email, name, role, password_hash)
   values ('e2e-brygadzista', 'brygadzista@e2e.example.test', 'Brygadzista e2e', 'client', $1)
   on conflict (id) do update set password_hash = excluded.password_hash`,
  [hash],
)
await db.query(
  `insert into company_users (id, user_id, company_id, role, permissions)
   values ('e2e-cu-brygadzista', 'e2e-brygadzista', 'e2e-firma', 'invoicer', $1)
   on conflict (id) do update set permissions = excluded.permissions`,
  [['agency:recruiter']],
)
// Osobny właściciel do testu pierwszego logowania (okno zgody): test nie zależy od kolejności ani od innych testów.
await db.query(
  `insert into users (id, email, name, role, password_hash)
   values ('e2e-nowy', 'nowy@e2e.example.test', 'Nowy właściciel e2e', 'company_owner', $1)
   on conflict (id) do update set password_hash = excluded.password_hash`,
  [hash],
)
await db.query(
  `insert into company_users (id, user_id, company_id, role)
   values ('e2e-cu-nowy', 'e2e-nowy', 'e2e-firma', 'company_owner')
   on conflict (id) do nothing`,
)
await db.query(
  `insert into documents (id, company_id, document_type, status, file_name, uploaded_by)
   values ('00000000-0000-4000-8000-0000000000e2', 'e2e-firma', 'other', 'received', 'umowa-najmu-e2e.pdf', 'e2e-wlasciciel')
   on conflict (id) do nothing`,
)
// Rachunek z długą nazwą: na telefonie rozpychał kartę faktury poza ekran (MISK-UX-106)
await db.query(
  `insert into company_bank_accounts (id, company_id, name, account_number, bank_name, currency, is_default, kind, source, status)
   values ('00000000-0000-4000-8000-0000000000b1', 'e2e-firma', 'Основний рахунок компанії для роботи e2e', 'UA213223130000026007233566001', 'Банк e2e',
           'UAH', true, 'main', 'manual', 'active')
   on conflict (id) do nothing`,
)
// Kontrahenci: jeden w firmie e2e, jeden w innej firmie (lista czytana z tokenem użytkownika nie może go pokazać)
await db.query(
  `insert into companies (id, name, nip) values ('e2e-inna-firma', 'Inna firma e2e', '41000473')
   on conflict (id) do nothing`,
)
await db.query(
  `insert into invoice_contractors (id, company_id, name, nip)
   values ('00000000-0000-4000-8000-0000000000c1', 'e2e-firma', 'Kontrahent e2e', '41000845'),
          ('00000000-0000-4000-8000-0000000000c2', 'e2e-inna-firma', 'Cudzy kontrahent e2e', '41001215')
   on conflict (id) do nothing`,
)
// Osoba w dwóch firmach: projekt jednej firmy nie może zostać na ekranie po przełączeniu na drugą
await db.query(
  `insert into users (id, email, name, role, password_hash)
   values ('e2e-dwiefirmy', 'dwiefirmy@e2e.example.test', 'Właściciel dwóch firm e2e', 'company_owner', $1)
   on conflict (id) do update set password_hash = excluded.password_hash`,
  [hash],
)
await db.query(
  `insert into companies (id, name, nip)
   values ('e2e-firma-a', 'Alfa e2e', '41001587'), ('e2e-firma-b', 'Beta e2e', '41001959')
   on conflict (id) do nothing`,
)
await db.query(
  `insert into company_users (id, user_id, company_id, role)
   values ('e2e-cu-a', 'e2e-dwiefirmy', 'e2e-firma-a', 'company_owner'),
          ('e2e-cu-b', 'e2e-dwiefirmy', 'e2e-firma-b', 'company_owner')
   on conflict (id) do nothing`,
)
await db.query(
  `insert into projects (id, company_id, name)
   values ('00000000-0000-4000-8000-0000000000a1', 'e2e-firma-a', 'Budowa Alfa e2e')
   on conflict (id) do nothing`,
)
// Projekt z adresem budowy (mapa Google w ramce) – e2e/csp.spec.ts
await db.query(
  `insert into projects (id, company_id, name, site_address)
   values ('00000000-0000-4000-8000-0000000000a9', 'e2e-firma-b', 'Budowa z mapą e2e', 'Piotrkowska 1, Łódź')
   on conflict (id) do nothing`,
)
const dzis = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' })
// Faktura sprzedaży z innego programu pobrana z KSeF (do testu korekty); VAT policzony od brutto (0,79, nie 0,78)
await db.query(
  `insert into ksef_imported_invoices
     (id, company_id, ksef_number, invoice_number, issue_date, seller_nip, seller_name, buyer_nip, buyer_name,
      net_amount, vat_amount, gross_amount, currency, invoice_type, subject_type, xml_content)
   values ('00000000-0000-4000-8000-0000000000f1', 'e2e-firma', '41000101-20261125-7F8A13000002-70', 'FV/E2E/25',
      $2, '41000101', 'Zefir e2e sp. z o.o.', '41000101', 'Zefir e2e sp. z o.o.', 3.41, 0.79, 4.20,
      'UAH', 'Vat', 'Subject1', $1)
   on conflict (id) do nothing`,
  [
    `<?xml version="1.0" encoding="UTF-8"?><Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/">
<Podmiot1><DaneIdentyfikacyjne><NIP>41000101</NIP><Nazwa>Zefir e2e sp. z o.o.</Nazwa></DaneIdentyfikacyjne></Podmiot1>
<Podmiot2><DaneIdentyfikacyjne><NIP>41000101</NIP><Nazwa>Zefir e2e sp. z o.o.</Nazwa></DaneIdentyfikacyjne>
<Adres><KodKraju>PL</KodKraju><AdresL1>ul. Testowa 1, 90-001 Łódź</AdresL1></Adres></Podmiot2>
<Fa><KodWaluty>UAH</KodWaluty><P_1>${dzis}</P_1><P_2>FV/E2E/25</P_2><P_6>${dzis}</P_6>
<P_13_1>3.41</P_13_1><P_14_1>0.79</P_14_1><P_15>4.20</P_15><RodzajFaktury>VAT</RodzajFaktury>
<FaWiersz><NrWierszaFa>1</NrWierszaFa><P_7>Pakiet e2e</P_7><P_8A>szt</P_8A><P_8B>20.0000</P_8B><P_9A>0.1705</P_9A><P_11>3.41</P_11><P_12>23</P_12></FaWiersz>
</Fa></Faktura>`,
    dzis,
  ],
)
// Jedna faktura za konto Vercel do rozbicia na projekty informatyczne (e2e/projekt-informatyczny.spec.ts).
// Zapłacona i nieksięgowana, żeby nie zmieniała list „do zapłaty” i kosztów w innych testach; każdy przebieg zaczyna od niepodzielonej.
await db.query(
  `insert into ksef_imported_invoices
     (id, company_id, ksef_number, invoice_number, issue_date, seller_name, buyer_nip, buyer_name,
      net_amount, vat_amount, gross_amount, currency, invoice_type, subject_type, review_status, booking_type,
      payment_status, paid_amount, paid_at)
   values ('00000000-0000-4000-8000-0000000000f7', 'e2e-firma', 'E2E-VERCEL-1', 'VERCEL/E2E/1', $1, 'Vercel Inc.',
      '41000101', 'Zefir e2e sp. z o.o.', 100, 23, 123, 'UAH', 'Vat', 'Subject2', 'new', 'none', 'paid', 123, $1)
   on conflict (id) do update set project_id = null, cost_split = false, issue_date = excluded.issue_date`,
  [dzis],
)
await db.query(`delete from invoice_line_allocations where invoice_id = '00000000-0000-4000-8000-0000000000f7'`)
// Faktura za nocleg do rozdzielenia na miejsca projektu (e2e/agencja-pracy.spec.ts)
await db.query(
  `insert into ksef_imported_invoices
     (id, company_id, ksef_number, invoice_number, issue_date, seller_name, buyer_nip, buyer_name,
      net_amount, vat_amount, gross_amount, currency, invoice_type, subject_type, review_status, booking_type,
      payment_status, paid_amount, paid_at)
   values ('00000000-0000-4000-8000-0000000000f9', 'e2e-firma', 'E2E-HOSTEL-1', 'HOSTEL/E2E/1', $1, 'Hostel Testowy',
      '41000101', 'Zefir e2e sp. z o.o.', 1000, 80, 1080, 'UAH', 'Vat', 'Subject2', 'new', 'none', 'paid', 1080, $1)
   on conflict (id) do update set project_id = null, cost_split = false, issue_date = excluded.issue_date`,
  [dzis],
)
await db.query(`delete from invoice_line_allocations where invoice_id = '00000000-0000-4000-8000-0000000000f9'`)
// Ekrany „Dziś” nowego układu: firma ze sprawami do decyzji i biuro z 30 klientami (zmyślone nazwy i NIP-y).
await db.query(
  `insert into users (id, email, name, role, password_hash)
   values ('e2e-dzis', 'dzis@e2e.example.test', 'Właściciel Dziś e2e', 'company_owner', $1),
          ('e2e-kolejka', 'kolejka@e2e.example.test', 'Księgowa Biura e2e', 'accountant', $1)
   on conflict (id) do update set password_hash = excluded.password_hash`,
  [hash],
)
await db.query(
  `insert into companies (id, name, nip)
   select 'e2e-dzis-' || n, case when n = 1 then 'Gamma e2e' else 'Klient e2e ' || lpad(n::text, 2, '0') end,
          (41003060 + n)::text
   from generate_series(1, 30) n on conflict (id) do nothing`,
)
await db.query(
  `insert into company_users (id, user_id, company_id, role)
   select 'e2e-cu-dzis-' || n, 'e2e-kolejka', 'e2e-dzis-' || n, 'accountant' from generate_series(1, 30) n
   union all select 'e2e-cu-dzis-w', 'e2e-dzis', 'e2e-dzis-1', 'company_owner'
   union all select 'e2e-cu-dzis-w2', 'e2e-dzis', 'e2e-dzis-2', 'company_owner'
   on conflict (id) do nothing`,
)
// Zaległość sprzed tygodnia: termin z wczoraj w weekend albo święto przesuwa się na dzień roboczy i nie jest jeszcze zaległy
await db.query(`delete from tax_obligations where company_id like 'e2e-dzis-%'`)
await db.query(
  `insert into tax_obligations (company_id, month, tax_type, amount, due_date, status, approved, sent_at)
   select 'e2e-dzis-' || n, to_char($1::date - 30, 'YYYY-MM'), 'VAT', 100 * n,
          $1::date + case when n <= 5 then -7 else 2 end, 'pending', true, now()
   from generate_series(1, 30) n`,
  [dzis],
)
await db.query(`delete from missing_requests where company_id like 'e2e-dzis-%'`)
await db.query(
  `insert into missing_requests (company_id, month, kind, description, status, sent_at)
   values ('e2e-dzis-1', to_char($1::date, 'YYYY-MM'), 'other', 'Umowa leasingu auta', 'open', now() - interval '5 days'),
          ('e2e-dzis-1', to_char($1::date, 'YYYY-MM'), 'other', 'Faktura za paliwo', 'open', now() - interval '5 days')`,
  [dzis],
)
await db.query(
  `insert into ksef_imported_invoices
     (company_id, ksef_number, invoice_number, issue_date, due_date, seller_nip, seller_name, buyer_nip, buyer_name,
      net_amount, vat_amount, gross_amount, currency, invoice_type, subject_type, review_status)
   select 'e2e-dzis-1', 'E2E-DZIS-' || k.kind || n, k.kind || '/' || n, $1::date - 40, $1::date - 10,
          '41003432', k.kind || ' sprzedawca', '41003432', 'Odbiorca ' || n, 1000, 230, 1230, 'UAH', 'Vat', k.st, k.rev
   from generate_series(1, 9) n
   cross join (values ('KOSZT', 'Subject2', 'new', 9), ('SPRZ', 'Subject1', 'accepted', 2)) k(kind, st, rev, ile)
   where n <= k.ile and not exists (select 1 from ksef_imported_invoices where company_id = 'e2e-dzis-1')`,
  [dzis],
)
// Nowy układ: do wyboru dla każdego (tryb „optin”), domyślnie klasyczny; wybory z poprzedniego uruchomienia znikają
await db.query(
  `insert into system_settings (key, value) values ('feature_flags', '{"workspace_v2":{"mode":"optin"},"office_billing_v2":{"mode":"pilot","pilots":["specyfikacja@e2e.example.test"]}}')
   on conflict (key) do update set value = excluded.value`,
)
await db.query(`delete from user_feature_prefs where user_id like 'e2e-%'`)
// Biuro z klientem: czas z licznika do zatwierdzenia i faktura z korektą za poprzedni miesiąc (e2e/czas-do-faktury.spec.ts)
await db.query(
  `insert into users (id, email, name, role, password_hash)
   values ('e2e-biuro-osoba', 'biuro@e2e.example.test', 'Właścicielka biura e2e', 'accountant', $1)
   on conflict (id) do update set password_hash = excluded.password_hash`,
  [hash],
)
await db.query(
  `insert into companies (id, name, nip)
   values ('e2e-biuro', 'Biuro Rachunkowe e2e', '41002329'), ('e2e-klient-biura', 'Klient biura e2e', '41002690')
   on conflict (id) do nothing`,
)
await db.query(
  `insert into company_users (id, user_id, company_id, role)
   values ('e2e-cu-biuro', 'e2e-biuro-osoba', 'e2e-biuro', 'company_owner'),
          ('e2e-cu-klient-biura', 'e2e-biuro-osoba', 'e2e-klient-biura', 'accountant')
   on conflict (id) do nothing`,
)
const [rok, mies] = dzis.split('-').map(Number)
const poprzedni = new Date(Date.UTC(rok, mies - 2, 1)).toISOString().slice(0, 7)
await db.query(
  `insert into office_time_auto (user_id, company_id, work_date, office_key, seconds)
   values ('e2e-biuro-osoba', 'e2e-klient-biura', $1, 'e2e-biuro', 12000)
   on conflict do nothing`,
  [`${poprzedni}-10`],
)
await db.query(
  `insert into office_staff_rates (office_key, user_id, hourly_cost) values ('e2e-biuro', 'e2e-biuro-osoba', 60)
   on conflict do nothing`,
)
await db.query(`delete from office_time_approvals where office_id = 'e2e-biuro'`)
await db.query(
  `insert into sales_invoices
     (id, company_id, kind, status, number, issue_date, sale_date, buyer_nip, net_total, gross_total,
      service_client_id, service_months, corrected_invoice_id)
   values ('00000000-0000-4000-8000-0000000000b1', 'e2e-biuro', 'VAT', 'issued', 'FV/E2E/B1', $1, $1, '41002690', 600, 738,
           'e2e-klient-biura', $2, null),
          ('00000000-0000-4000-8000-0000000000b2', 'e2e-biuro', 'KOR', 'issued', 'KOR/E2E/B1', $1, $1, '41002690', -100, -123,
           null, null, '00000000-0000-4000-8000-0000000000b1')
   on conflict (id) do nothing`,
  [dzis, [poprzedni]],
)
// Specyfikacja faktury biura (e2e/specyfikacja-faktury.spec.ts): osobne biuro w pilotażu, 50 dokumentów, 95 min pracy
// i godzina spotkania za poprzedni miesiąc
await db.query(
  `insert into users (id, email, name, role, password_hash)
   values ('e2e-spec-osoba', 'specyfikacja@e2e.example.test', 'Maria Biurowa', 'accountant', $1)
   on conflict (id) do update set password_hash = excluded.password_hash`,
  [hash],
)
await db.query(
  `insert into companies (id, name, nip, street, city, postal_code)
   values ('e2e-spec-biuro', 'Biuro Zefir e2e', '41006763', 'ul. Testowa 2', 'Łódź', '90-001'),
          ('e2e-spec-klient', 'Klient Wiatr e2e', '41007133', 'ul. Testowa 3', 'Łódź', '90-001')
   on conflict (id) do nothing`,
)
await db.query(
  `insert into company_users (id, user_id, company_id, role)
   values ('e2e-cu-spec-biuro', 'e2e-spec-osoba', 'e2e-spec-biuro', 'company_owner'),
          ('e2e-cu-spec-klient', 'e2e-spec-osoba', 'e2e-spec-klient', 'accountant')
   on conflict (id) do nothing`,
)
await db.query(`delete from recurring_invoices where company_id = 'e2e-spec-biuro'`)
await db.query(`delete from office_invoice_specs where company_id = 'e2e-spec-biuro'`)
await db.query(`delete from office_time_entries where company_id = 'e2e-spec-klient'`)
await db.query(`delete from documents where company_id = 'e2e-spec-klient'`)
await db.query(
  `insert into documents (company_id, document_type, status, file_name, doc_date)
   select 'e2e-spec-klient', 'cost_invoice', 'received', 'koszt-' || n || '.pdf', $1 from generate_series(1, 50) n`,
  [`${poprzedni}-15`],
)
await db.query(
  `insert into office_time_entries (user_id, company_id, office_key, work_date, minutes, source, note)
   values ('e2e-spec-osoba', 'e2e-spec-klient', 'e2e-spec-biuro', $1, 50, 'phone', 'Rozmowa o leasingu'),
          ('e2e-spec-osoba', 'e2e-spec-klient', 'e2e-spec-biuro', $1, 45, 'manual', 'Wyjaśnienie do ZUS'),
          ('e2e-spec-osoba', 'e2e-spec-klient', 'e2e-spec-biuro', $1, 60, 'meeting', 'Omówienie wyniku')`,
  [`${poprzedni}-12`],
)
// Firma z dwiema fakturami sprzedaży (e2e/uloz-pulpit.spec.ts)
await db.query(
  `insert into users (id, email, name, role, password_hash)
   values ('e2e-powiazane', 'powiazane@e2e.example.test', 'Właściciel Kwarcyt', 'company_owner', $1)
   on conflict (id) do update set password_hash = excluded.password_hash`,
  [hash],
)
await db.query(
  `insert into companies (id, name, nip, street, city, postal_code)
   values ('e2e-powiazane-firma', 'Kwarcyt Bud e2e', '41007505', 'ul. Testowa 9', 'Łódź', '90-001')
   on conflict (id) do nothing`,
)
await db.query(
  `insert into company_users (id, user_id, company_id, role)
   values ('e2e-cu-powiazane', 'e2e-powiazane', 'e2e-powiazane-firma', 'company_owner') on conflict (id) do nothing`,
)
await db.query(
  `insert into sales_invoices
     (id, company_id, kind, status, number, issue_date, sale_date, buyer_nip, buyer_name, net_total, gross_total)
   values ('00000000-0000-4000-8000-0000000000c1', 'e2e-powiazane-firma', 'VAT', 'issued', 'FV/E2E/P1', $1, $1,
           '41007877', 'Kwarcyt Invest e2e', 1600000, 1968000),
          ('00000000-0000-4000-8000-0000000000c2', 'e2e-powiazane-firma', 'VAT', 'issued', 'FV/E2E/P2', $1, $1,
           '41008247', 'Obca Firma e2e', 600000, 738000)
   on conflict (id) do nothing`,
  [dzis],
)
// „To nie moja faktura” (e2e/nie-moja-faktura.spec.ts): bilet zapłacony kartą spoza konta firmy (firma nie ma jeszcze
// wyciągu), zwykła faktura z KSeF i faktura już zaksięgowana
await db.query(
  `insert into users (id, email, name, role, password_hash)
   values ('e2e-nm-wlasciciel', 'niemoja@e2e.example.test', 'Właściciel Jaspis e2e', 'company_owner', $1),
          ('e2e-nm-ksiegowa', 'niemoja-ksiegowa@e2e.example.test', 'Księgowa Jaspis e2e', 'accountant', $1)
   on conflict (id) do update set password_hash = excluded.password_hash`,
  [hash],
)
await db.query(
  `insert into companies (id, name, nip) values ('e2e-nm-firma', 'Jaspis e2e', '41008619') on conflict (id) do nothing`,
)
await db.query(
  `insert into company_users (id, user_id, company_id, role)
   values ('e2e-cu-nm-w', 'e2e-nm-wlasciciel', 'e2e-nm-firma', 'company_owner'),
          ('e2e-cu-nm-k', 'e2e-nm-ksiegowa', 'e2e-nm-firma', 'accountant')
   on conflict (id) do nothing`,
)
for (const t of [
  'bank_transactions',
  'bank_imports',
  'client_notifications',
  'warehouse_moves',
  'warehouse_scans',
  'warehouse_items',
  'ksef_imported_invoices',
])
  await db.query(`delete from ${t} where company_id = 'e2e-nm-firma'`)
await db.query(
  `insert into ksef_imported_invoices
     (id, company_id, ksef_number, invoice_number, issue_date, seller_nip, seller_name, buyer_nip, buyer_name,
      net_amount, vat_amount, gross_amount, currency, invoice_type, subject_type, review_status,
      booking_type, booking_date, payment_status, paid_amount, paid_at, payment_method, refund_status)
   select i.id::uuid, 'e2e-nm-firma', 'E2E-NM-' || i.nr, i.nr, $1::date - 8, '41008980', i.seller, '41008619', 'Jaspis e2e',
          100, 23, 123, 'UAH', 'Vat', 'Subject2', 'new', i.book, case when i.book = 'cost' then $1::date - 8 end,
          i.pay, case when i.pay = 'paid' then 123 end, case when i.pay = 'paid' then $1::date - 8 end, i.method, i.refund
   from (values ('00000000-0000-4000-8000-0000000000d1', 'BILET/E2E/1', 'Koleje e2e', 'none', 'paid', 'card', 'no_statement'),
                ('00000000-0000-4000-8000-0000000000d2', 'OBCA/E2E/2', 'Nieznany sklep e2e', 'none', 'unpaid', null, null),
                ('00000000-0000-4000-8000-0000000000d3', 'KOSZT/E2E/3', 'Hurtownia e2e', 'cost', 'unpaid', null, null),
                ('00000000-0000-4000-8000-0000000000d9', 'OSZUST/E2E/1', 'Oszust e2e', 'none', 'unpaid', null, null))
     i(id, nr, seller, book, pay, method, refund)`,
  [dzis],
)
await db.query(
  `update ksef_imported_invoices set due_date = $1::date + 4, xml_content = $2
    where id = '00000000-0000-4000-8000-0000000000d9'`,
  [
    dzis,
    '<Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/"><Fa><KodWaluty>UAH</KodWaluty><RodzajFaktury>VAT</RodzajFaktury><FaWiersz><NrWierszaFa>1</NrWierszaFa><P_7>Cement portlandzki 25 kg e2e</P_7><P_8A>szt.</P_8A><P_8B>10</P_8B><P_9A>10</P_9A><P_11>100</P_11><P_12>23</P_12></FaWiersz></Fa></Faktura>',
  ],
)
// Długa lista niezapłaconych zakupów i jedna płatność Allegro za cztery faktury (e2e/niezaplacone-zakupy.spec.ts)
await db.query(
  `insert into users (id, email, name, role, password_hash)
   values ('e2e-zal-osoba', 'zalegle@e2e.example.test', 'Właścicielka Agat e2e', 'company_owner', $1)
   on conflict (id) do update set password_hash = excluded.password_hash`,
  [hash],
)
await db.query(
  `insert into companies (id, name, nip) values ('e2e-zal-firma', 'Agat e2e', '41009722') on conflict (id) do nothing`,
)
await db.query(
  `insert into company_users (id, user_id, company_id, role)
   values ('e2e-cu-zal', 'e2e-zal-osoba', 'e2e-zal-firma', 'company_owner') on conflict (id) do nothing`,
)
for (const t of ['bank_transactions', 'bank_imports', 'client_notifications', 'ksef_imported_invoices'])
  await db.query(`delete from ${t} where company_id = 'e2e-zal-firma'`)
await db.query(
  `insert into ksef_imported_invoices
     (company_id, ksef_number, invoice_number, issue_date, due_date, seller_nip, seller_name, buyer_nip, buyer_name,
      net_amount, vat_amount, gross_amount, currency, invoice_type, subject_type, review_status)
   select 'e2e-zal-firma', 'E2E-ZAL-' || n, 'ZAL/' || lpad(n::text, 3, '0'), $1::date - 60, $1::date - 40, '41008980',
          'Dostawca ' || lpad((n / 4)::text, 2, '0') || ' e2e', '41009722', 'Agat e2e', 100 + n, 23, 123 + n, 'UAH', 'Vat',
          'Subject2', 'new'
     from generate_series(1, 90) n
   union all
   select 'e2e-zal-firma', 'E2E-ALLEGRO-' || n, 'ROZETKA/' || n, $1::date - 4, $1::date + 10, '41008980',
          'Sprzedawca Rozetka ' || n || ' e2e', '41009722', 'Agat e2e', 203.25, 46.75, 250, 'UAH', 'Vat', 'Subject2', 'new'
     from generate_series(1, 4) n
   union all
   select 'e2e-zal-firma', 'E2E-ALLEGRO-SAMO-' || n, 'SAMO/' || n, $1::date - 29, $1::date + 10, '41008980',
          'Sprzedawca Rozetka samo ' || n || ' e2e', '41009722', 'Agat e2e', 500 * n + 11.11, 0, 500 * n + 11.11, 'UAH',
          'Vat', 'Subject2', 'new'
     from generate_series(1, 2) n`,
  [dzis],
)
// „Paliwo w miesiącu” (e2e/paliwo-w-miesiacu.spec.ts): osobna firma, auto osobowe i ciężarowe, faktury z września 2026
await db.query(
  `insert into users (id, email, name, role, password_hash)
   values ('e2e-paliwo-ksiegowa', 'paliwo@e2e.example.test', 'Księgowa Topaz e2e', 'accountant', $1)
   on conflict (id) do update set password_hash = excluded.password_hash`,
  [hash],
)
await db.query(
  `insert into companies (id, name, nip) values ('e2e-paliwo-firma', 'Topaz e2e', '41009350') on conflict (id) do nothing`,
)
await db.query(
  `insert into company_users (id, user_id, company_id, role)
   values ('e2e-cu-paliwo', 'e2e-paliwo-ksiegowa', 'e2e-paliwo-firma', 'accountant') on conflict (id) do nothing`,
)
await db.query(`delete from ksef_imported_invoices where company_id = 'e2e-paliwo-firma'`)
await db.query(
  `insert into vehicles (id, company_id, registration, make, model, vat_class)
   values ('00000000-0000-4000-8000-0000000000e1', 'e2e-paliwo-firma', 'WX12345', 'Skoda', 'Octavia', 'passenger'),
          ('00000000-0000-4000-8000-0000000000e2', 'e2e-paliwo-firma', 'WGR5K21', 'Iveco', 'Daily', 'truck')
   on conflict (id) do nothing`,
)
for (const [i, [nr, uwaga, netto, pozycje]] of [
  ['PAL/E2E/1', 'WX 12345', 200, [['Benzyna 95', 40, 200]]],
  [
    'PAL/E2E/2',
    'WGR 5K21',
    330,
    [
      ['Olej napędowy', 60, 300],
      ['AdBlue', 10, 30],
    ],
  ],
  ['PAL/E2E/3', '', 100, [['Gaz LPG', 40, 100]]],
  ['PAL/E2E/4', '', 50, [['Kawa mielona', 1, 50]]],
].entries()) {
  const wiersze = pozycje
    .map(
      ([n, q, k], j) =>
        `<FaWiersz><NrWierszaFa>${j + 1}</NrWierszaFa><P_7>${n}</P_7><P_8A>l</P_8A><P_8B>${q}</P_8B><P_11>${k}</P_11><P_12>23</P_12></FaWiersz>`,
    )
    .join('')
  const vat = Math.round(netto * 23) / 100
  await db.query(
    `insert into ksef_imported_invoices
       (id, company_id, ksef_number, invoice_number, issue_date, seller_nip, seller_name, buyer_nip, buyer_name,
        net_amount, vat_amount, gross_amount, currency, invoice_type, subject_type, review_status, booking_type, xml_content)
     values ($1::uuid, 'e2e-paliwo-firma', $2, $3, '2026-09-10', '41008980', 'ORLEN e2e', '41009350', 'Topaz e2e',
        $4, $5, $6, 'UAH', 'Vat', 'Subject2', 'new', 'none', $7)`,
    [
      `00000000-0000-4000-8000-000000000fa${i + 1}`,
      `E2E-PAL-${i + 1}`,
      nr,
      netto,
      vat,
      netto + vat,
      `<Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/"><Fa><KodWaluty>UAH</KodWaluty><RodzajFaktury>VAT</RodzajFaktury>${uwaga ? `<DodatkowyOpis><Klucz>Nr rej.</Klucz><Wartosc>${uwaga}</Wartosc></DodatkowyOpis>` : ''}${wiersze}</Fa></Faktura>`,
    ],
  )
}
// Jedna faktura za kilka aut (e2e/podzial-na-auta.spec.ts): numery w pozycjach, część bez numeru, kawa; opony osobno
const pozycjaAuta = (nr, nazwa, netto, auto) => [
  auto
    ? `<DodatkowyOpis><NrWiersza>${nr}</NrWiersza><Klucz>Nr rejestracyjny</Klucz><Wartosc>${auto}</Wartosc></DodatkowyOpis>`
    : '',
  `<FaWiersz><NrWierszaFa>${nr}</NrWierszaFa><P_7>${nazwa}</P_7><P_8A>l</P_8A><P_8B>50</P_8B><P_11>${netto}</P_11><P_12>23</P_12></FaWiersz>`,
]
for (const [i, nr, sprzedawca, pozycje] of [
  [
    5,
    'PAL/E2E/ZBIORCZA',
    'ORLEN e2e',
    [
      ['Olej napędowy', 400, 'WGR5K21'],
      ['Benzyna 95', 300, 'WX 12345'],
      ['Benzyna 95', 250, ''],
      ['Kawa', 50, ''],
    ],
  ],
  [6, 'PAL/E2E/OPONY', 'Hurtownia e2e', [['Opony zimowe 205/55 R16', 1200, '']]],
]) {
  const xml = pozycje.map(([n, k, auto], j) => pozycjaAuta(j + 1, n, k, auto))
  const netto = pozycje.reduce((s, [, k]) => s + k, 0)
  await db.query(
    `insert into ksef_imported_invoices
       (id, company_id, ksef_number, invoice_number, issue_date, seller_nip, seller_name, buyer_nip, buyer_name,
        net_amount, vat_amount, gross_amount, currency, invoice_type, subject_type, review_status, booking_type, xml_content)
     values ($1::uuid, 'e2e-paliwo-firma', $2, $3, '2026-10-10', '41008980', $4, '41009350', 'Topaz e2e',
        $5::numeric, $5::numeric * 0.23, $5::numeric * 1.23, 'UAH', 'Vat', 'Subject2', 'new', 'none', $6)`,
    [
      `00000000-0000-4000-8000-000000000fa${i}`,
      `E2E-PAL-${i}`,
      nr,
      sprzedawca,
      netto,
      `<Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/"><Fa><KodWaluty>UAH</KodWaluty><RodzajFaktury>VAT</RodzajFaktury>${xml.map(x => x[0]).join('')}${xml.map(x => x[1]).join('')}</Fa></Faktura>`,
    ],
  )
}
// Koszt godziny ukryty przed Fakturzystą i „Tylko podgląd” (e2e/moduly-dwie-osoby.spec.ts)
await db.query(
  `insert into users (id, email, name, role, password_hash)
   values ('e2e-fakturzysta', 'fakturzysta@e2e.example.test', 'Fakturzysta e2e', 'invoicer', $1),
          ('e2e-podglad', 'podglad@e2e.example.test', 'Tylko podgląd e2e', 'viewer', $1)
   on conflict (id) do update set password_hash = excluded.password_hash`,
  [hash],
)
await db.query(
  `insert into company_users (id, user_id, company_id, role)
   values ('e2e-cu-fakturzysta', 'e2e-fakturzysta', 'e2e-firma', 'invoicer'),
          ('e2e-cu-podglad', 'e2e-podglad', 'e2e-firma', 'viewer')
   on conflict (id) do nothing`,
)
// Część na zlecenie serwisowe (e2e/moduly-dwie-osoby.spec.ts)
await db.query(
  `insert into warehouse_items (id, company_id, item_key, name, unit)
   values ('00000000-0000-4000-8000-0000000000da', 'e2e-firma', 'filtr oleju e2e', 'Filtr oleju e2e', 'szt.')
   on conflict (id) do nothing`,
)
// Zakładka „Do zapłacenia” (e2e/do-zaplacenia.spec.ts): własna firma z fakturami zleconymi do zapłaty
await db.query(
  `insert into users (id, email, name, role, password_hash)
   values ('e2e-zaplata', 'zaplata@e2e.example.test', 'Właściciel Zapłata e2e', 'company_owner', $1)
   on conflict (id) do update set password_hash = excluded.password_hash`,
  [hash],
)
await db.query(
  `insert into companies (id, name, nip) values ('e2e-zaplata-firma', 'Bursztyn e2e', '41003804') on conflict (id) do nothing`,
)
await db.query(
  `insert into company_users (id, user_id, company_id, role)
   values ('e2e-cu-zaplata', 'e2e-zaplata', 'e2e-zaplata-firma', 'company_owner') on conflict (id) do nothing`,
)
await db.query(`delete from ksef_imported_invoices where company_id = 'e2e-zaplata-firma'`)
{
  const konto = 'UA213223130000026007233566001'
  // nazwa, numer, brutto, termin (dni od dziś), konto, MPP, zlecona, status
  const faktury = [
    ['Hurtownia Farb Tęcza sp. z o.o.', 'FV/118/12/2026', 1845.6, 9, konto, false, true, 'accepted'],
    ['Energia dla Firm S.A.', 'E/2026/99812', 642.18, -2, konto, false, true, 'accepted'],
    ['Stal-Bud sp. z o.o.', 'SB/77/2026', 18450, 2, konto, true, true, 'accepted'],
    ['Usługi Transportowe Kowalczyk', '45/12/2026', 984, 5, '', false, true, 'accepted'],
    ['Biuro Druku Kolor', 'BD/501/2026', 12300, 14, konto, false, true, 'accepted'],
    ['Odrzucony sprzedawca', 'ODRZUCONA/1', 100, 1, konto, false, true, 'rejected'],
    ['Papiernia Arkusz', 'PA/12/2026', 246, 20, konto, false, false, 'new'],
  ]
  for (const [i, [nazwa, numer, brutto, dni, rachunek, mpp, zlecona, status]] of faktury.entries()) {
    const netto = Math.round((brutto / 1.23) * 100) / 100
    const xml = `<?xml version="1.0" encoding="UTF-8"?><Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/"><Podmiot1><DaneIdentyfikacyjne><NIP>41000473</NIP><Nazwa>${nazwa}</Nazwa></DaneIdentyfikacyjne></Podmiot1><Podmiot2><DaneIdentyfikacyjne><NIP>41003804</NIP><Nazwa>Bursztyn e2e</Nazwa></DaneIdentyfikacyjne></Podmiot2><Fa><KodWaluty>UAH</KodWaluty><P_1>${dzis}</P_1><P_2>${numer}</P_2><P_13_1>${netto}</P_13_1><P_14_1>${(brutto - netto).toFixed(2)}</P_14_1><P_15>${brutto}</P_15><Adnotacje><P_18A>${mpp ? 1 : 2}</P_18A></Adnotacje><RodzajFaktury>VAT</RodzajFaktury><FaWiersz><NrWierszaFa>1</NrWierszaFa><P_7>Towar albo usługa e2e</P_7><P_8B>1</P_8B><P_9A>${netto}</P_9A><P_11>${netto}</P_11><P_12>23</P_12></FaWiersz><Platnosc>${rachunek ? `<RachunekBankowy><NrRB>${rachunek}</NrRB></RachunekBankowy>` : ''}</Platnosc></Fa></Faktura>`
    await db.query(
      `insert into ksef_imported_invoices
         (company_id, ksef_number, invoice_number, issue_date, due_date, due_date_checked_at, seller_nip, seller_name, buyer_nip,
          buyer_name, net_amount, vat_amount, gross_amount, currency, invoice_type, subject_type, review_status, xml_content,
          pay_requested_at, pay_requested_by_name)
       values ('e2e-zaplata-firma', $1, $2, $3::date, $3::date + $4::int, now(), '41000473', $5, '41003804', 'Bursztyn e2e',
          $6, $7, $8, 'UAH', 'Vat', 'Subject2', $9, $10, $11, $12)`,
      [
        `41000473-20261202-0100A0B1C2D3-${10 + i}`,
        numer,
        dzis,
        dni,
        nazwa,
        netto,
        brutto - netto,
        brutto,
        status,
        xml,
        zlecona ? new Date().toISOString() : null,
        zlecona ? 'Fakturzystka Anna' : null,
      ],
    )
  }
}
// Opłata biur 11% (e2e/biuro-oplata.spec.ts): biuro prosto po rejestracji (bez weryfikacji), jego klient i wystawca MiSK
await db.query(
  `insert into users (id, email, name, role, password_hash)
   values ('e2e-prow-osoba', 'prowizja@e2e.example.test', 'Właścicielka biura Malachit', 'accountant_admin', $1)
   on conflict (id) do update set password_hash = excluded.password_hash`,
  [hash],
)
await db.query(
  `insert into companies (id, name, nip, street, city, postal_code)
   values ('e2e-prow-misk', 'Wystawca MiSK e2e', '41004174', 'ul. Testowa 4', 'Łódź', '90-001'),
          ('e2e-prow-biuro', 'Biuro Malachit e2e', '41004546', 'ul. Testowa 5', 'Łódź', '90-001'),
          ('e2e-prow-klient', 'Klient Malachitu e2e', '41004918', 'ul. Testowa 6', 'Łódź', '90-001')
   on conflict (id) do nothing`,
)
await db.query(
  `insert into company_users (id, user_id, company_id, role)
   values ('e2e-cu-prow-biuro', 'e2e-prow-osoba', 'e2e-prow-biuro', 'company_owner'),
          ('e2e-cu-prow-klient', 'e2e-prow-osoba', 'e2e-prow-klient', 'accountant')
   on conflict (id) do nothing`,
)
// Ponowne uruchomienie na tej samej bazie: wystawionych faktur nie wolno usuwać, więc tylko tu bez triggerów
await db.query(`set session_replication_role = replica`)
await db.query(
  `delete from sales_invoice_items where invoice_id in (select id from sales_invoices where company_id in ('e2e-prow-biuro', 'e2e-prow-misk'))`,
)
await db.query(`delete from office_commissions where office_company_id = 'e2e-prow-biuro'`)
await db.query(`delete from sales_invoices where company_id in ('e2e-prow-biuro', 'e2e-prow-misk')`)
await db.query(`delete from office_commission_offices where company_id = 'e2e-prow-biuro'`)
await db.query(`set session_replication_role = default`)
await db.query(
  `insert into system_settings (key, value) values ('billing_company_id', 'e2e-prow-misk'), ('office_commission', $1)
   on conflict (key) do update set value = excluded.value`,
  [JSON.stringify({ enabled: true, pct: 11, startDate: dzis, vatRate: '23', promoMonths: 0 })],
)
// Potwierdzenia sald (e2e/potwierdzenia-sald.spec.ts): dłużnik, kontrahent rozliczony do zera, dostawca i osoba bez NIP
await db.query(
  `insert into users (id, email, name, role, password_hash)
   values ('e2e-salda-osoba', 'salda@e2e.example.test', 'Barbara Bilans', 'company_owner', $1)
   on conflict (id) do update set password_hash = excluded.password_hash`,
  [hash],
)
await db.query(
  `insert into companies (id, name, nip, street, city, postal_code)
   values ('e2e-salda', 'Bursztyn e2e sp. z o.o.', '41005288', 'ul. Testowa 7', 'Łódź', '90-001')
   on conflict (id) do nothing`,
)
await db.query(
  `insert into company_users (id, user_id, company_id, role)
   values ('e2e-cu-salda', 'e2e-salda-osoba', 'e2e-salda', 'company_owner') on conflict (id) do nothing`,
)
await db.query(`delete from balance_confirmations where company_id = 'e2e-salda'`)
await db.query(
  `insert into sales_invoices
     (id, company_id, kind, status, number, issue_date, sale_date, due_date, buyer_nip, buyer_name, net_total, gross_total,
      payment_status, paid_amount, paid_at)
   values ('00000000-0000-4000-8000-00000000d001', 'e2e-salda', 'VAT', 'issued', 'FV/12/2026', '2026-10-05', '2026-10-05',
           '2026-10-19', '41005658', 'Dąb Meble sp. z o.o.', 1000, 1230, 'unpaid', 0, null),
          ('00000000-0000-4000-8000-00000000d002', 'e2e-salda', 'VAT', 'issued', 'FV/15/2026', '2026-11-10', '2026-11-10',
           '2026-11-24', '41005658', 'Dąb Meble sp. z o.o.', 2000, 2460, 'unpaid', 0, null),
          ('00000000-0000-4000-8000-00000000d003', 'e2e-salda', 'VAT', 'issued', 'FV/9/2026', '2026-09-01', '2026-09-01',
           '2026-09-15', '41006023', 'Sosna Projekt S.A.', 10000, 12300, 'paid', 12300, '2026-09-14'),
          ('00000000-0000-4000-8000-00000000d004', 'e2e-salda', 'VAT', 'issued', 'FV/16/2026', '2026-11-12', '2026-11-12',
           '2026-11-26', null, 'Jan Zieliński', 300, 369, 'unpaid', 0, null)
   on conflict (id) do nothing`,
)
await db.query(
  `insert into ksef_imported_invoices
     (id, company_id, ksef_number, invoice_number, issue_date, due_date, seller_nip, seller_name, buyer_nip, net_amount,
      vat_amount, gross_amount, currency, subject_type, payment_status, paid_amount)
   values ('00000000-0000-4000-8000-00000000d005', 'e2e-salda', 'E2E-SALDA-1', 'F/2026/88', '2026-11-03', '2026-11-17',
           '41006391', 'Hurtownia Klon sp. z o.o.', '41005288', 500, 115, 615, 'UAH', 'Subject2', 'unpaid', 0)
   on conflict do nothing`,
)
// Każde uruchomienie zaczyna od pierwszego logowania: bez zapisanej zgody na politykę prywatności.
await db.query(
  `delete from privacy_consents where user_id in ('e2e-wlasciciel', 'e2e-nowy', 'e2e-admin', 'e2e-osoba', 'e2e-ksiegowa', 'e2e-dwiefirmy', 'e2e-biuro-osoba', 'e2e-dzis', 'e2e-kolejka', 'e2e-spec-osoba', 'e2e-powiazane', 'e2e-tpr', 'e2e-nm-wlasciciel', 'e2e-nm-ksiegowa', 'e2e-fakturzysta', 'e2e-podglad', 'e2e-bilansistka', 'e2e-prow-osoba', 'e2e-salda-osoba', 'e2e-zal-osoba')`,
)
await db.end()
console.log('seed e2e: firma i właściciel gotowi')
