import type { DemoDataset, DemoParty } from '@/lib/demo/data'
import { fakeEdrpou, fakeRnokpp } from './fake-ids'

/**
 * Dane dem MiSK Україна. Wszystko jest wymyślone: nazwy firm i osób, adresy, kwoty.
 * ЄДРПОУ zaczynają się od 99, РНОКПП mają poprawną sumę kontrolną, ale nie należą do nikogo znanego,
 * adresy e-mail są w domenie example.com (zarezerwowanej do przykładów).
 * Kwoty w гривнях (UAH). Teksty dokumentów zawsze po ukraińsku.
 */

const addr = (street: string, postal: string, city: string) => ({ street, postal, city })
const tov = (name: string, seed: number, a: ReturnType<typeof addr>, email?: string): DemoParty => ({ name, nip: fakeEdrpou(seed), ...a, email: email ?? null })
const fop = (name: string, seed: number, a: ReturnType<typeof addr>, female = false, email?: string): DemoParty => ({
  name,
  nip: fakeRnokpp(seed, female),
  ...a,
  email: email ?? null,
})

// ============================================================================
// ФОП 2 ГРУПИ: кондитерська у Львові (не платник ПДВ)
// ============================================================================
const K_BOROSHNO = tov('ТОВ «Галицький Млин Демо»', 201, addr('вул. Городоцька, 210', '79000', 'Львів'), 'zakaz@mlyn-demo.example.com')
const K_MOLOKO = tov('ТОВ «Молочна Долина Демо»', 202, addr('вул. Липинського, 36', '79000', 'Львів'))
const K_UPAK = fop('ФОП Литвин Ігор Степанович (упаковка)', 203, addr('вул. Шевченка, 120', '79000', 'Львів'))
const K_ORENDA = tov('ТОВ «Цех на Підвальній Демо»', 204, addr('вул. Підвальна, 9', '79000', 'Львів'))
const K_ENERGO = tov('ТОВ «Львівенергозбут Демо»', 205, addr('вул. Козельницька, 15', '79000', 'Львів'))
const K_ZVYAZOK = tov('ТОВ «Мобільний Зв’язок Демо»', 206, addr('вул. Лейпцизька, 15', '01000', 'Київ'))

const K_KAVA1 = fop('ФОП Мельник Софія Андріївна (кав’ярня «Ранкова Кава»)', 211, addr('пл. Ринок, 14', '79000', 'Львів'), true, 'kava@rankova-demo.example.com')
const K_KAVA2 = fop('ФОП Шевчук Тарас Іванович (кав’ярня «Брама»)', 212, addr('вул. Краківська, 7', '79000', 'Львів'), false, 'brama@kava-demo.example.com')
const K_PEKARNYA = fop('ФОП Гнатюк Марія Олегівна (пекарня «Хлібна Хата»)', 213, addr('вул. Зелена, 101', '79000', 'Львів'), true)

const fop2: DemoDataset = {
  company: {
    name: 'ФОП Коваленко Олена Петрівна',
    nip: fakeRnokpp(200, true),
    regon: '',
    street: 'вул. Підвальна, 9, цех 2',
    postal: '79008',
    city: 'Львів',
    voivodeship: 'Львівська область',
    legal_form: 'jdg',
    tax_form: 'ryczalt',
    accounting_records: 'ewidencja_przychodow',
    pkd_main: '10.71',
    email: 'olena@solodkyi-ranok-demo.example.com',
    phone: '+380 00 000 10 01',
    bank: 'Демо Банк',
    ownerFemale: true,
  },
  ua: { kind: 'fop', group: 2, vatPayer: false, employees: true },
  categories: ['Сировина (борошно, вершки, шоколад)', 'Упаковка', 'Оренда цеху', 'Комунальні послуги', 'Зв’язок і інтернет', 'Пальне і доставка', 'Обладнання'],
  projects: [],
  products: [
    { name: 'Торт «Медовик» (1 кг)', kind: 'product', unit: 'кг', price: 620, vat: 'bez', category: 'Торти', stock: 6, minStock: 4, purchasePrice: 240 },
    { name: 'Торт «Київський» (1 кг)', kind: 'product', unit: 'кг', price: 680, vat: 'bez', category: 'Торти', stock: 4, minStock: 4, purchasePrice: 270 },
    { name: 'Чізкейк Сан-Себастьян (порція)', kind: 'product', unit: 'шт.', price: 95, vat: 'bez', category: 'Десерти', stock: 30, minStock: 20, purchasePrice: 38 },
    { name: 'Еклер ванільний', kind: 'product', unit: 'шт.', price: 45, vat: 'bez', category: 'Десерти', stock: 60, minStock: 40, purchasePrice: 16 },
    { name: 'Торт на замовлення з декором', kind: 'service', unit: 'кг', price: 950, vat: 'bez', category: 'Замовлення', description: 'Начинка на вибір, фігурки з мастики, напис' },
    { name: 'Доставка по Львову', kind: 'service', unit: 'посл.', price: 150, vat: 'bez', category: 'Доставка' },
  ],
  sales: [
    { daysAgo: 88, buyer: K_KAVA1, paid: 'paid', lines: [{ name: 'Чізкейк Сан-Себастьян (порція)', unit: 'шт.', qty: 240, price: 95, vat: 'bez' }, { name: 'Еклер ванільний', unit: 'шт.', qty: 400, price: 45, vat: 'bez' }] },
    { daysAgo: 74, buyer: K_KAVA2, paid: 'paid', lines: [{ name: 'Торт «Медовик» (1 кг)', unit: 'кг', qty: 30, price: 620, vat: 'bez' }, { name: 'Торт «Київський» (1 кг)', unit: 'кг', qty: 20, price: 680, vat: 'bez' }] },
    { daysAgo: 58, buyer: K_KAVA1, paid: 'paid', lines: [{ name: 'Чізкейк Сан-Себастьян (порція)', unit: 'шт.', qty: 260, price: 95, vat: 'bez' }, { name: 'Еклер ванільний', unit: 'шт.', qty: 420, price: 45, vat: 'bez' }] },
    { daysAgo: 52, buyer: null, buyerPerson: 'Ірина Ткачук', paid: 'paid', method: 'card', lines: [{ name: 'Торт на замовлення з декором', unit: 'кг', qty: 4, price: 950, vat: 'bez' }, { name: 'Доставка по Львову', unit: 'посл.', qty: 1, price: 150, vat: 'bez' }] },
    { daysAgo: 44, buyer: K_PEKARNYA, paid: 'paid', lines: [{ name: 'Еклер ванільний', unit: 'шт.', qty: 600, price: 45, vat: 'bez' }] },
    { daysAgo: 43, buyer: K_KAVA2, paid: 'paid', lines: [{ name: 'Торт «Медовик» (1 кг)', unit: 'кг', qty: 34, price: 620, vat: 'bez' }, { name: 'Торт «Київський» (1 кг)', unit: 'кг', qty: 22, price: 680, vat: 'bez' }] },
    { daysAgo: 28, buyer: K_KAVA1, paid: 'paid', lines: [{ name: 'Чізкейк Сан-Себастьян (порція)', unit: 'шт.', qty: 280, price: 95, vat: 'bez' }, { name: 'Еклер ванільний', unit: 'шт.', qty: 450, price: 45, vat: 'bez' }] },
    { daysAgo: 19, buyer: null, buyerPerson: 'Андрій Бойко', paid: 'paid', method: 'cash', lines: [{ name: 'Торт на замовлення з декором', unit: 'кг', qty: 6, price: 950, vat: 'bez' }] },
    { daysAgo: 12, buyer: K_KAVA2, paid: 'partial', dueDays: 14, lines: [{ name: 'Торт «Медовик» (1 кг)', unit: 'кг', qty: 36, price: 620, vat: 'bez' }, { name: 'Торт «Київський» (1 кг)', unit: 'кг', qty: 24, price: 680, vat: 'bez' }] },
    { daysAgo: 6, buyer: K_PEKARNYA, paid: 'unpaid', dueDays: 10, lines: [{ name: 'Еклер ванільний', unit: 'шт.', qty: 650, price: 45, vat: 'bez' }, { name: 'Доставка по Львову', unit: 'посл.', qty: 2, price: 150, vat: 'bez' }] },
    { daysAgo: 1, buyer: K_KAVA1, paid: 'unpaid', draft: true, lines: [{ name: 'Чізкейк Сан-Себастьян (порція)', unit: 'шт.', qty: 300, price: 95, vat: 'bez' }] },
  ],
  purchases: [
    { daysAgo: 85, seller: K_BOROSHNO, title: 'Борошно вищого ґатунку, цукор, какао', net: 18400, vat: '20', category: 'Сировина (борошно, вершки, шоколад)', paid: true },
    { daysAgo: 84, seller: K_MOLOKO, title: 'Вершки 33%, вершкове масло, сир маскарпоне', net: 22600, vat: '20', category: 'Сировина (борошно, вершки, шоколад)', paid: true },
    { daysAgo: 80, seller: K_ORENDA, title: 'Оренда цеху', net: 18000, vat: '20', category: 'Оренда цеху', paid: true },
    { daysAgo: 70, seller: K_UPAK, title: 'Коробки для тортів, підложки, стрічки', net: 6300, vat: 'bez', category: 'Упаковка', paid: true },
    { daysAgo: 55, seller: K_BOROSHNO, title: 'Борошно вищого ґатунку, цукор, шоколад', net: 19800, vat: '20', category: 'Сировина (борошно, вершки, шоколад)', paid: true },
    { daysAgo: 54, seller: K_MOLOKO, title: 'Вершки 33%, вершкове масло', net: 23900, vat: '20', category: 'Сировина (борошно, вершки, шоколад)', paid: true },
    { daysAgo: 50, seller: K_ORENDA, title: 'Оренда цеху', net: 18000, vat: '20', category: 'Оренда цеху', paid: true },
    { daysAgo: 47, seller: K_ENERGO, title: 'Електроенергія, цех', net: 7150, vat: '20', category: 'Комунальні послуги', paid: true },
    { daysAgo: 33, seller: K_ZVYAZOK, title: 'Мобільний зв’язок та інтернет', net: 540, vat: '20', category: 'Зв’язок і інтернет', paid: true },
    { daysAgo: 25, seller: K_BOROSHNO, title: 'Борошно, цукор, бельгійський шоколад', net: 21300, vat: '20', category: 'Сировина (борошно, вершки, шоколад)', paid: true },
    { daysAgo: 20, seller: K_ORENDA, title: 'Оренда цеху', net: 18000, vat: '20', category: 'Оренда цеху', paid: true },
    { daysAgo: 16, seller: K_ENERGO, title: 'Електроенергія, цех', net: 7480, vat: '20', category: 'Комунальні послуги', paid: true },
    { daysAgo: 4, seller: K_MOLOKO, title: 'Вершки 33%, масло, маскарпоне', net: 24700, vat: '20', category: 'Сировина (борошно, вершки, шоколад)', paid: false, review: 'new', dueDays: 7 },
    { daysAgo: 2, seller: K_UPAK, title: 'Коробки для тортів, новорічний дизайн', net: 7900, vat: 'bez', category: 'Упаковка', paid: false, review: 'new', dueDays: 14 },
  ],
  offers: [
    { daysAgo: 9, title: 'Новорічні торти для мережі кав’ярень «Брама»', status: 'sent', buyer: K_KAVA2, lines: [
      { name: 'Торт «Медовик» (1 кг)', unit: 'кг', qty: 60, price: 600, vat: 'bez' },
      { name: 'Торт «Київський» (1 кг)', unit: 'кг', qty: 40, price: 660, vat: 'bez' },
      { name: 'Доставка по Львову', unit: 'посл.', qty: 4, price: 150, vat: 'bez' },
    ], notes: 'Поставки 22, 27, 29 і 30 грудня. Ціна дійсна при замовленні до 15 грудня. Продавець – платник єдиного податку 2 групи, без ПДВ.' },
  ],
  protocols: [],
  workers: [
    { first: 'Наталія', last: 'Савчук', position: 'Кондитерка', kind: 'employment_contract', gross: 16000, startDaysAgo: 540 },
    { first: 'Остап', last: 'Кравець', position: 'Кур’єр (доставка тортів)', kind: 'civil_law', hourly: 180, startDaysAgo: 120, endInDays: 60 },
  ],
  vehicles: [{ registration: 'BC 4821 KO', make: 'Renault', model: 'Kangoo', year: 2019, vin: 'VF1KWDEM000000011', fuel: 'diesel', odometer: 148200, inspectionInDays: 75, driver: 'Остап Кравець' }],
  policies: [
    { number: 'ЕР-208733104', type: 'oc_auto', insurer: 'СК «Надійний Захист Демо»', object: 'ОСЦПВ (автоцивілка) Renault Kangoo BC 4821 KO', vehicle: 0, startDaysAgo: 340, endInDays: 25, premium: 2950, frequency: 'annual', notes: 'Електронний поліс, перевірка в МТСБУ.' },
    { number: 'МН-2026-00417', type: 'property', insurer: 'СК «Надійний Захист Демо»', object: 'Обладнання кондитерського цеху (печі, міксери, холодильні вітрини)', startDaysAgo: 150, premium: 6400, frequency: 'quarterly' },
    { number: 'ЦВ-2026-0291', type: 'oc_firm', insurer: 'СК «Надійний Захист Демо»', object: 'Цивільна відповідальність перед третіми особами (харчова продукція)', startDaysAgo: 90, premium: 3200, frequency: 'annual' },
  ],
  bankExtras: [
    { daysAgo: 60, amount: -12320, name: 'Савчук Наталія', title: 'Заробітна плата за попередній місяць' },
    { daysAgo: 29, amount: -12320, name: 'Савчук Наталія', title: 'Заробітна плата за попередній місяць' },
    { daysAgo: 30, amount: -120, name: 'Демо Банк', title: 'Комісія за обслуговування рахунку' },
    { daysAgo: 0, amount: -120, name: 'Демо Банк', title: 'Комісія за обслуговування рахунку' },
  ],
}

// ============================================================================
// ФОП 3 ГРУПИ, ПЛАТНИК ПДВ: продаж і монтаж кондиціонерів у Києві
// ============================================================================
const C_GREE = tov('ТОВ «Клімат Дистрибуція Демо»', 301, addr('вул. Електриків, 29', '04176', 'Київ'), 'sales@klimat-demo.example.com')
const C_MID = tov('ТОВ «Мідь і Фреон Демо»', 302, addr('просп. Степана Бандери, 6', '04073', 'Київ'))
const C_SKLAD = tov('ТОВ «Складський Комплекс Оболонь Демо»', 303, addr('вул. Маршала Малиновського, 4', '04212', 'Київ'))
const C_PALYVO = tov('ТОВ «Мережа АЗС Демо»', 304, addr('вул. Велика Васильківська, 100', '03150', 'Київ'))
const C_REKLAMA = fop('ФОП Ткаченко Дмитро Олегович (реклама)', 305, addr('вул. Хрещатик, 22', '01001', 'Київ'))
const C_BURO = tov('ТОВ «Баланс Плюс Демо» (бухгалтерські послуги)', 306, addr('вул. Саксаганського, 50', '01033', 'Київ'))

const C_OFIS = tov('ТОВ «Айті Парк Демо»', 311, addr('вул. Дегтярівська, 27', '04119', 'Київ'), 'office@itpark-demo.example.com')
const C_HOTEL = tov('ТОВ «Готель Дніпровий Демо»', 312, addr('Набережне шосе, 2', '01001', 'Київ'), 'eng@dniprovyi-demo.example.com')
const C_SHKOLA = tov('ТОВ «Приватна Школа Знання Демо»', 313, addr('вул. Січових Стрільців, 60', '04050', 'Київ'), 'admin@znannia-demo.example.com')
const C_PRIVATE: DemoParty = { name: 'Олександр Мороз', ...addr('вул. Ахматової, 13, кв. 41', '02068', 'Київ'), email: 'moroz@example.com', phone: '+380 00 000 30 41' }

const fop3: DemoDataset = {
  company: {
    name: 'ФОП Бондаренко Андрій Вікторович',
    nip: fakeRnokpp(300),
    regon: '',
    street: 'вул. Оболонська, 21, офіс 4',
    postal: '04071',
    city: 'Київ',
    voivodeship: 'м. Київ',
    legal_form: 'jdg',
    tax_form: 'ryczalt',
    accounting_records: 'ewidencja_przychodow',
    pkd_main: '43.22',
    email: 'andrii@klimat-montazh-demo.example.com',
    phone: '+380 00 000 30 00',
    bank: 'Демо Банк',
    ryczalt_rate: 3,
  },
  ua: { kind: 'fop', group: 3, vatPayer: true, employees: false },
  categories: ['Кондиціонери (товар)', 'Матеріали для монтажу', 'Оренда складу', 'Пальне', 'Реклама', 'Бухгалтерські послуги', 'Інструмент'],
  projects: [],
  products: [
    { name: 'Кондиціонер інверторний 12 000 BTU', kind: 'product', unit: 'шт.', price: 21500, vat: '20', category: 'Кондиціонери', stock: 7, minStock: 5, purchasePrice: 16800 },
    { name: 'Кондиціонер інверторний 18 000 BTU', kind: 'product', unit: 'шт.', price: 31900, vat: '20', category: 'Кондиціонери', stock: 3, minStock: 3, purchasePrice: 25300 },
    { name: 'Мідна труба 1/4"+3/8" з ізоляцією', kind: 'product', unit: 'м', price: 420, vat: '20', category: 'Матеріали', stock: 140, minStock: 100, purchasePrice: 290 },
    { name: 'Фреон R32 (балон 3 кг)', kind: 'product', unit: 'шт.', price: 1850, vat: '20', category: 'Матеріали', stock: 2, minStock: 4, purchasePrice: 1320 },
    { name: 'Стандартний монтаж кондиціонера (до 3 м траси)', kind: 'service', unit: 'посл.', price: 4500, vat: '20', category: 'Монтаж' },
    { name: 'Додатковий метр траси', kind: 'service', unit: 'м', price: 650, vat: '20', category: 'Монтаж' },
    { name: 'Сервісне обслуговування (чистка, дозаправка)', kind: 'service', unit: 'посл.', price: 1800, vat: '20', category: 'Сервіс' },
  ],
  sales: [
    { daysAgo: 128, buyer: C_OFIS, paid: 'paid', lines: [{ name: 'Кондиціонер інверторний 18 000 BTU', unit: 'шт.', qty: 6, price: 31900, vat: '20' }, { name: 'Стандартний монтаж кондиціонера (до 3 м траси)', unit: 'посл.', qty: 6, price: 4500, vat: '20' }, { name: 'Додатковий метр траси', unit: 'м', qty: 22, price: 650, vat: '20' }] },
    { daysAgo: 112, buyer: C_PRIVATE, paid: 'paid', method: 'card', lines: [{ name: 'Кондиціонер інверторний 12 000 BTU', unit: 'шт.', qty: 2, price: 21500, vat: '20' }, { name: 'Стандартний монтаж кондиціонера (до 3 м траси)', unit: 'посл.', qty: 2, price: 4500, vat: '20' }] },
    { daysAgo: 101, buyer: C_HOTEL, paid: 'paid', lines: [{ name: 'Сервісне обслуговування (чистка, дозаправка)', unit: 'посл.', qty: 24, price: 1800, vat: '20' }, { name: 'Фреон R32 (балон 3 кг)', unit: 'шт.', qty: 3, price: 1850, vat: '20' }] },
    { daysAgo: 84, buyer: C_SHKOLA, paid: 'paid', lines: [{ name: 'Кондиціонер інверторний 12 000 BTU', unit: 'шт.', qty: 8, price: 21500, vat: '20' }, { name: 'Стандартний монтаж кондиціонера (до 3 м траси)', unit: 'посл.', qty: 8, price: 4500, vat: '20' }] },
    { daysAgo: 63, buyer: C_HOTEL, paid: 'paid', lines: [{ name: 'Кондиціонер інверторний 18 000 BTU', unit: 'шт.', qty: 4, price: 31900, vat: '20' }, { name: 'Стандартний монтаж кондиціонера (до 3 м траси)', unit: 'посл.', qty: 4, price: 4500, vat: '20' }, { name: 'Додатковий метр траси', unit: 'м', qty: 18, price: 650, vat: '20' }] },
    { daysAgo: 41, buyer: C_OFIS, paid: 'paid', lines: [{ name: 'Сервісне обслуговування (чистка, дозаправка)', unit: 'посл.', qty: 12, price: 1800, vat: '20' }] },
    { daysAgo: 24, buyer: C_SHKOLA, paid: 'partial', dueDays: 30, lines: [{ name: 'Кондиціонер інверторний 12 000 BTU', unit: 'шт.', qty: 4, price: 21500, vat: '20' }, { name: 'Стандартний монтаж кондиціонера (до 3 м траси)', unit: 'посл.', qty: 4, price: 4500, vat: '20' }] },
    { daysAgo: 8, buyer: C_HOTEL, paid: 'unpaid', dueDays: 14, lines: [{ name: 'Сервісне обслуговування (чистка, дозаправка)', unit: 'посл.', qty: 10, price: 1800, vat: '20' }, { name: 'Фреон R32 (балон 3 кг)', unit: 'шт.', qty: 2, price: 1850, vat: '20' }] },
    { daysAgo: 2, buyer: C_PRIVATE, paid: 'unpaid', draft: true, lines: [{ name: 'Сервісне обслуговування (чистка, дозаправка)', unit: 'посл.', qty: 2, price: 1800, vat: '20' }] },
  ],
  purchases: [
    { daysAgo: 132, seller: C_GREE, title: 'Кондиціонери інверторні 18 000 BTU (6 шт.)', net: 151800, vat: '20', category: 'Кондиціонери (товар)', paid: true },
    { daysAgo: 118, seller: C_GREE, title: 'Кондиціонери інверторні 12 000 BTU (10 шт.)', net: 168000, vat: '20', category: 'Кондиціонери (товар)', paid: true },
    { daysAgo: 95, seller: C_SKLAD, title: 'Оренда складу, вересень', net: 9500, vat: '20', category: 'Оренда складу', paid: true },
    { daysAgo: 90, seller: C_MID, title: 'Мідна труба, ізоляція, кронштейни', net: 23400, vat: '20', category: 'Матеріали для монтажу', paid: true },
    { daysAgo: 66, seller: C_GREE, title: 'Кондиціонери інверторні 18 000 BTU (6 шт.)', net: 151800, vat: '20', category: 'Кондиціонери (товар)', paid: true },
    { daysAgo: 65, seller: C_SKLAD, title: 'Оренда складу, жовтень', net: 9500, vat: '20', category: 'Оренда складу', paid: true },
    { daysAgo: 60, seller: C_PALYVO, title: 'Дизельне пальне, жовтень', net: 8900, vat: '20', category: 'Пальне', paid: true },
    { daysAgo: 58, seller: C_REKLAMA, title: 'Реклама в соцмережах, жовтень', net: 12000, vat: 'bez', category: 'Реклама', paid: true },
    { daysAgo: 56, seller: C_BURO, title: 'Бухгалтерський супровід ФОП 3 групи з ПДВ', net: 4000, vat: '20', category: 'Бухгалтерські послуги', paid: true },
    { daysAgo: 35, seller: C_SKLAD, title: 'Оренда складу, листопад', net: 9500, vat: '20', category: 'Оренда складу', paid: true },
    { daysAgo: 30, seller: C_PALYVO, title: 'Дизельне пальне, листопад', net: 7600, vat: '20', category: 'Пальне', paid: true },
    { daysAgo: 26, seller: C_BURO, title: 'Бухгалтерський супровід ФОП 3 групи з ПДВ', net: 4000, vat: '20', category: 'Бухгалтерські послуги', paid: true },
    { daysAgo: 5, seller: C_MID, title: 'Фреон R32, мідна труба', net: 14200, vat: '20', category: 'Матеріали для монтажу', paid: false, review: 'new', dueDays: 10 },
    { daysAgo: 3, seller: C_SKLAD, title: 'Оренда складу, грудень', net: 9500, vat: '20', category: 'Оренда складу', paid: false, review: 'new', dueDays: 5 },
  ],
  offers: [
    { daysAgo: 6, title: 'Кондиціонування нового поверху офісу (8 кімнат)', status: 'sent', buyer: C_OFIS, lines: [
      { name: 'Кондиціонер інверторний 12 000 BTU', unit: 'шт.', qty: 8, price: 21000, vat: '20' },
      { name: 'Стандартний монтаж кондиціонера (до 3 м траси)', unit: 'посл.', qty: 8, price: 4500, vat: '20' },
      { name: 'Додатковий метр траси', unit: 'м', qty: 30, price: 650, vat: '20' },
    ], notes: 'Монтаж за 3 робочі дні, гарантія на монтаж 24 місяці. Оплата: 50% передоплата, 50% після підписання акта.' },
    { daysAgo: 1, title: 'Сервіс кондиціонерів перед літнім сезоном', status: 'draft', buyer: C_SHKOLA, lines: [{ name: 'Сервісне обслуговування (чистка, дозаправка)', unit: 'посл.', qty: 12, price: 1700, vat: '20' }] },
  ],
  protocols: [],
  workers: [{ first: 'Віталій', last: 'Поліщук', position: 'Монтажник кондиціонерів', kind: 'civil_law', hourly: 250, startDaysAgo: 200, endInDays: 160 }],
  vehicles: [{ registration: 'AA 7315 MT', make: 'Ford', model: 'Transit Custom', year: 2021, vin: 'WF0YDEM0000000022', fuel: 'diesel', odometer: 96400, inspectionInDays: 40, driver: 'Андрій Бондаренко' }],
  policies: [
    { number: 'ЕР-211954027', type: 'oc_auto', insurer: 'СК «Захист Плюс Демо»', object: 'ОСЦПВ (автоцивілка) Ford Transit Custom AA 7315 MT', vehicle: 0, startDaysAgo: 200, premium: 3600, frequency: 'annual' },
    { number: 'КАСКО-2026-1185', type: 'ac_auto', insurer: 'СК «Захист Плюс Демо»', object: 'КАСКО Ford Transit Custom AA 7315 MT', vehicle: 0, startDaysAgo: 200, premium: 21400, frequency: 'quarterly' },
    { number: 'ЦВ-2026-7732', type: 'oc_firm', insurer: 'СК «Захист Плюс Демо»', object: 'Відповідальність за шкоду під час монтажних робіт', startDaysAgo: 300, endInDays: 20, premium: 5200, frequency: 'annual', notes: 'Замовники-ТОВ просять копію поліса перед монтажем.' },
  ],
  bankExtras: [
    { daysAgo: 62, amount: -36000, name: 'Поліщук Віталій', title: 'Оплата за цивільно-правовим договором, жовтень' },
    { daysAgo: 31, amount: -41000, name: 'Поліщук Віталій', title: 'Оплата за цивільно-правовим договором, листопад' },
    { daysAgo: 30, amount: -150, name: 'Демо Банк', title: 'Комісія за обслуговування рахунку' },
    { daysAgo: 0, amount: -150, name: 'Демо Банк', title: 'Комісія за обслуговування рахунку' },
  ],
}

// ============================================================================
// ТОВ НА ЗАГАЛЬНІЙ СИСТЕМІ: ремонт офісів і квартир у Дніпрі
// ============================================================================
const T_BUDMAT = tov('ТОВ «Епіцентр Будматеріали Демо»', 401, addr('вул. Калинова, 9', '49000', 'Дніпро'), 'b2b@budmat-demo.example.com')
const T_FARBY = tov('ТОВ «Фарби Придніпров’я Демо»', 402, addr('вул. Січеславська Набережна, 15', '49000', 'Дніпро'))
const T_ELEKTRO = fop('ФОП Руденко Максим Сергійович (електромонтаж)', 403, addr('вул. Робоча, 23', '49000', 'Дніпро'))
const T_PALYVO = tov('ТОВ «Мережа АЗС Демо»', 304, addr('вул. Велика Васильківська, 100', '03150', 'Київ'))
const T_RISHTUV = tov('ТОВ «Риштування Прокат Демо»', 404, addr('вул. Будівельників, 31', '49000', 'Дніпро'))
const T_VYVIZ = fop('ФОП Литвиненко Олег Петрович (вивіз сміття)', 405, addr('вул. Шосейна, 12', '49000', 'Дніпро'))
const T_BURO = tov('ТОВ «Баланс Плюс Демо» (бухгалтерські послуги)', 306, addr('вул. Саксаганського, 50', '01033', 'Київ'))
const T_ORENDA = tov('ТОВ «Бізнес Центр Дніпро Демо»', 406, addr('просп. Дмитра Яворницького, 52', '49000', 'Дніпро'))

const T_BANK = tov('ТОВ «Фінансова Група Південь Демо»', 411, addr('вул. Воскресенська, 30', '49000', 'Дніпро'), 'office@fg-pivden-demo.example.com')
const T_OSBB = tov('ОСББ «Набережна 77 Демо»', 412, addr('Січеславська Набережна, 77', '49000', 'Дніпро'), 'osbb77@example.com')
const T_KLINIKA = tov('ТОВ «Медичний Центр Здоров’я Демо»', 413, addr('вул. Херсонська, 18', '49000', 'Дніпро'), 'admin@zdorovia-demo.example.com')

const tovDs: DemoDataset = {
  company: {
    name: 'ТОВ «БудМайстер Дніпро»',
    nip: fakeEdrpou(400),
    regon: '',
    street: 'просп. Дмитра Яворницького, 52, офіс 310',
    postal: '49000',
    city: 'Дніпро',
    voivodeship: 'Дніпропетровська область',
    legal_form: 'spolka_zoo',
    tax_form: 'cit_19',
    accounting_records: 'pelna_ksiegowosc',
    pkd_main: '43.39',
    email: 'office@budmaister-demo.example.com',
    phone: '+380 00 000 40 00',
    bank: 'Демо Банк',
  },
  ua: { kind: 'tov', vatPayer: true, employees: true },
  categories: ['Будівельні матеріали', 'Фарби і оздоблення', 'Субпідряд', 'Оренда риштувань', 'Вивіз сміття', 'Пальне', 'Оренда офісу', 'Бухгалтерські послуги'],
  scopes: ['Демонтаж', 'Оздоблювальні роботи', 'Електромонтаж', 'Сантехніка'],
  projects: [
    { name: 'Ремонт офісу «Фінансова Група Південь», 3 поверх', buyer: T_BANK, contract: 'Договір підряду № 17/2026', startDaysAgo: 70, endInDays: 40, retention: 5, status: 'active' },
    { name: 'Ремонт під’їздів ОСББ «Набережна 77»', buyer: T_OSBB, contract: 'Договір № 09-О/2026', startDaysAgo: 110, endInDays: -15, retention: 5, status: 'finished' },
  ],
  products: [
    { name: 'Шпаклювання стін під фарбування', kind: 'service', unit: 'м²', price: 240, vat: '20', category: 'Оздоблювальні роботи' },
    { name: 'Фарбування стін у 2 шари', kind: 'service', unit: 'м²', price: 160, vat: '20', category: 'Оздоблювальні роботи' },
    { name: 'Укладання ламінату', kind: 'service', unit: 'м²', price: 280, vat: '20', category: 'Оздоблювальні роботи' },
    { name: 'Демонтаж перегородок', kind: 'service', unit: 'м²', price: 190, vat: '20', category: 'Демонтаж' },
    { name: 'Монтаж гіпсокартонних перегородок', kind: 'service', unit: 'м²', price: 520, vat: '20', category: 'Оздоблювальні роботи' },
    { name: 'Шпаклівка фінішна 25 кг', kind: 'product', unit: 'міш.', price: 610, vat: '20', category: 'Матеріали', stock: 42, minStock: 30, purchasePrice: 455 },
    { name: 'Фарба інтер’єрна біла 10 л', kind: 'product', unit: 'відро', price: 1650, vat: '20', category: 'Матеріали', stock: 9, minStock: 12, purchasePrice: 1240 },
    { name: 'Профіль CW 50 (3 м)', kind: 'product', unit: 'шт.', price: 135, vat: '20', category: 'Матеріали', stock: 160, minStock: 100, purchasePrice: 96 },
  ],
  sales: [
    { daysAgo: 95, buyer: T_OSBB, project: 1, paid: 'paid', lines: [{ name: 'Шпаклювання стін під фарбування', unit: 'м²', qty: 640, price: 240, vat: '20' }, { name: 'Фарбування стін у 2 шари', unit: 'м²', qty: 640, price: 160, vat: '20' }] },
    { daysAgo: 64, buyer: T_OSBB, project: 1, paid: 'paid', lines: [{ name: 'Фарбування стін у 2 шари', unit: 'м²', qty: 820, price: 160, vat: '20' }, { name: 'Заміна освітлення в під’їздах', unit: 'посл.', qty: 1, price: 68000, vat: '20' }] },
    { daysAgo: 60, buyer: T_BANK, project: 0, paid: 'paid', lines: [{ name: 'Демонтаж перегородок', unit: 'м²', qty: 210, price: 190, vat: '20' }, { name: 'Аванс за оздоблювальні роботи згідно з договором', unit: 'посл.', qty: 1, price: 300000, vat: '20' }] },
    { daysAgo: 45, buyer: T_KLINIKA, paid: 'paid', lines: [{ name: 'Монтаж гіпсокартонних перегородок', unit: 'м²', qty: 96, price: 520, vat: '20' }, { name: 'Фарбування стін у 2 шари', unit: 'м²', qty: 300, price: 160, vat: '20' }] },
    { daysAgo: 30, buyer: T_BANK, project: 0, paid: 'paid', lines: [{ name: 'Монтаж гіпсокартонних перегородок', unit: 'м²', qty: 380, price: 520, vat: '20' }, { name: 'Шпаклювання стін під фарбування', unit: 'м²', qty: 900, price: 240, vat: '20' }] },
    { daysAgo: 20, buyer: T_OSBB, project: 1, paid: 'unpaid', dueDays: 30, lines: [{ name: 'Гарантійне утримання 5% за актом приймання робіт', unit: 'посл.', qty: 1, price: 24480, vat: '20' }] },
    { daysAgo: 7, buyer: T_BANK, project: 0, paid: 'unpaid', dueDays: 14, lines: [{ name: 'Фарбування стін у 2 шари', unit: 'м²', qty: 900, price: 160, vat: '20' }, { name: 'Укладання ламінату', unit: 'м²', qty: 420, price: 280, vat: '20' }] },
    { daysAgo: 1, buyer: T_KLINIKA, paid: 'unpaid', draft: true, lines: [{ name: 'Укладання ламінату', unit: 'м²', qty: 140, price: 280, vat: '20' }] },
  ],
  purchases: [
    { daysAgo: 98, seller: T_BUDMAT, title: 'Шпаклівка, ґрунтовка, сітка', net: 64500, vat: '20', category: 'Будівельні матеріали', project: 1, paid: true },
    { daysAgo: 92, seller: T_FARBY, title: 'Фарба інтер’єрна, валики, стрічка', net: 48200, vat: '20', category: 'Фарби і оздоблення', project: 1, paid: true },
    { daysAgo: 70, seller: T_ELEKTRO, title: 'Заміна освітлення в під’їздах (субпідряд)', net: 41000, vat: 'bez', category: 'Субпідряд', project: 1, paid: true },
    { daysAgo: 62, seller: T_RISHTUV, title: 'Оренда риштувань, 30 днів', net: 14400, vat: '20', category: 'Оренда риштувань', project: 0, paid: true },
    { daysAgo: 58, seller: T_BUDMAT, title: 'Гіпсокартон, профіль CW/UW, кріплення', net: 132600, vat: '20', category: 'Будівельні матеріали', project: 0, paid: true },
    { daysAgo: 55, seller: T_VYVIZ, title: 'Вивіз будівельного сміття (4 контейнери)', net: 9600, vat: 'bez', category: 'Вивіз сміття', project: 0, paid: true },
    { daysAgo: 50, seller: T_ORENDA, title: 'Оренда офісу, жовтень', net: 22000, vat: '20', category: 'Оренда офісу', paid: true },
    { daysAgo: 48, seller: T_BURO, title: 'Бухгалтерське обслуговування ТОВ і кадри', net: 12500, vat: '20', category: 'Бухгалтерські послуги', paid: true },
    { daysAgo: 33, seller: T_PALYVO, title: 'Пальне для службових авто', net: 15800, vat: '20', category: 'Пальне', paid: true },
    { daysAgo: 28, seller: T_BUDMAT, title: 'Шпаклівка фінішна, профіль, ламінат', net: 118300, vat: '20', category: 'Будівельні матеріали', project: 0, paid: true },
    { daysAgo: 20, seller: T_ORENDA, title: 'Оренда офісу, листопад', net: 22000, vat: '20', category: 'Оренда офісу', paid: true },
    { daysAgo: 18, seller: T_BURO, title: 'Бухгалтерське обслуговування ТОВ і кадри', net: 12500, vat: '20', category: 'Бухгалтерські послуги', paid: true },
    { daysAgo: 4, seller: T_FARBY, title: 'Фарба інтер’єрна, ґрунтовка', net: 39700, vat: '20', category: 'Фарби і оздоблення', project: 0, paid: false, review: 'new', dueDays: 14 },
    { daysAgo: 2, seller: T_RISHTUV, title: 'Оренда риштувань, 30 днів', net: 14400, vat: '20', category: 'Оренда риштувань', project: 0, paid: false, review: 'new', dueDays: 7 },
  ],
  offers: [
    { daysAgo: 12, title: 'Ремонт кабінетів 2 поверху медичного центру', status: 'sent', buyer: T_KLINIKA, lines: [
      { name: 'Демонтаж перегородок', unit: 'м²', qty: 80, price: 190, vat: '20' },
      { name: 'Монтаж гіпсокартонних перегородок', unit: 'м²', qty: 140, price: 520, vat: '20' },
      { name: 'Фарбування стін у 2 шари', unit: 'м²', qty: 620, price: 160, vat: '20' },
    ], notes: 'Строк виконання 35 робочих днів. Матеріали замовника або за окремим рахунком. Гарантія 24 місяці.' },
    { daysAgo: 100, title: 'Ремонт офісу 3 поверху', status: 'accepted', buyer: T_BANK, project: 0, lines: [{ name: 'Шпаклювання стін під фарбування', unit: 'м²', qty: 900, price: 240, vat: '20' }, { name: 'Фарбування стін у 2 шари', unit: 'м²', qty: 900, price: 160, vat: '20' }] },
  ],
  protocols: [],
  workers: [
    { first: 'Сергій', last: 'Петренко', position: 'Виконроб', kind: 'employment_contract', gross: 32000, startDaysAgo: 900 },
    { first: 'Василь', last: 'Онищенко', position: 'Штукатур-маляр', kind: 'employment_contract', gross: 24000, startDaysAgo: 610 },
    { first: 'Микола', last: 'Захарченко', position: 'Монтажник гіпсокартону', kind: 'employment_contract', gross: 23000, startDaysAgo: 420 },
    { first: 'Юлія', last: 'Кравченко', position: 'Офіс-менеджерка', kind: 'employment_contract', gross: 18000, startDaysAgo: 300 },
    { first: 'Дмитро', last: 'Лисенко', position: 'Різноробочий (сезонно)', kind: 'civil_law', hourly: 170, startDaysAgo: 80, endInDays: 30 },
  ],
  vehicles: [
    { registration: 'AE 3305 KX', make: 'Volkswagen', model: 'Crafter', year: 2020, vin: 'WV1ZDEM0000000041', fuel: 'diesel', odometer: 187300, inspectionInDays: 22, driver: 'Сергій Петренко' },
    { registration: 'AE 9184 IC', make: 'Renault', model: 'Duster', year: 2022, vin: 'X7LHDEM0000000042', fuel: 'petrol', odometer: 64500, inspectionInDays: 210, driver: 'Юлія Кравченко' },
  ],
  policies: [
    { number: 'ЕР-209110566', type: 'oc_auto', insurer: 'СК «Дніпро Гарант Демо»', object: 'ОСЦПВ (автоцивілка) Volkswagen Crafter AE 3305 KX', vehicle: 0, startDaysAgo: 352, endInDays: 13, premium: 4100, frequency: 'annual', notes: 'Закінчується: продовжити до кінця місяця.' },
    { number: 'ЕР-210887302', type: 'oc_auto', insurer: 'СК «Дніпро Гарант Демо»', object: 'ОСЦПВ (автоцивілка) Renault Duster AE 9184 IC', vehicle: 1, startDaysAgo: 120, premium: 2700, frequency: 'annual' },
    { number: 'БР-2026-0058', type: 'oc_firm', insurer: 'СК «Дніпро Гарант Демо»', object: 'Страхування будівельно-монтажних ризиків і відповідальності підрядника', startDaysAgo: 75, premium: 18600, frequency: 'quarterly', agent: 'Страховий агент Демо, Ірина Полісна' },
  ],
  bankExtras: [
    { daysAgo: 58, amount: -74690, name: 'Зарплатний проєкт', title: 'Виплата заробітної плати за попередній місяць' },
    { daysAgo: 28, amount: -74690, name: 'Зарплатний проєкт', title: 'Виплата заробітної плати за попередній місяць' },
    { daysAgo: 30, amount: -250, name: 'Демо Банк', title: 'Комісія за обслуговування рахунку' },
    { daysAgo: 0, amount: -250, name: 'Демо Банк', title: 'Комісія за обслуговування рахунку' },
  ],
}

export const UA_DEMO_DATA = { fop2, fop3, tov: tovDs } satisfies Record<'fop2' | 'fop3' | 'tov', DemoDataset>
