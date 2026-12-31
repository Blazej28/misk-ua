/**
 * Sprzedaż internetowa – wszystko, co zależy od kraju wersji (PL): platformy, operatorzy, VAT, waluta, teksty serwera.
 */
import { APP_TIME_ZONE, DEFAULT_VAT_RATE, HOME_CURRENCY, SIMPLE_VAT_RATES } from '@/lib/country'

const PROVIDER_NAMES: Record<string, string> = {
  paypal: 'PayPal',
  prom: 'Prom.ua',
  rozetka: 'Rozetka',
  liqpay: 'LiqPay',
  wayforpay: 'WayForPay',
}

export const SHOP_COUNTRY = {
  code: 'UA',
  currency: 'UAH',
  timeZone: APP_TIME_ZONE,
  defaultVat: DEFAULT_VAT_RATE,
  vatRates: ['20', '14', '7', '0', 'bez'],
  /** Platformy, które można połączyć przez API */
  apiPlatforms: ['prom', 'rozetka', 'paypal'] as const,
  /** Operatorzy z raportem w pliku */
  fileProviders: ['liqpay', 'wayforpay', 'paypal'] as const,
  /** Nadawca / tytuł wypłaty na wyciągu */
  payoutSender: {
    paypal: /paypal/i,
    prom: /prom|евопей|evopay|пром/i,
    rozetka: /rozetka|розетка|rozetka\.pay/i,
    liqpay: /liqpay|лікпей|приватбанк.*еквайр/i,
    wayforpay: /wayforpay|вейфорпей|wfp/i,
  } as Record<string, RegExp>,
  /** Nabywca-firma: polski NIP (10 cyfr) albo numer z zagranicy */
  taxIdOk: (nip: string, country: string | null) =>
    country && country !== 'UA' ? nip.length >= 5 : /^(\d{8}|\d{10})$/.test(nip),
  today: () => new Intl.DateTimeFormat('sv-SE', { timeZone: APP_TIME_ZONE }).format(new Date()),
}

export const SHOP_TEXTS = {
  noTable:
    'Продаж через інтернет ще не запущено в базі (скрипт scripts/250-prodazh-cherez-internet-fifo.sql запускається сам після злиття змін).',
  connNotFound: 'Підключення не знайдено',
  reconnect: 'Підключення втратило ключі – додайте його знову.',
  paypalKeys: 'Немає даних застосунку PayPal (Client ID і Secret)',
  opNotFound: 'Операцію не знайдено',
  unlinkFirst: 'Спочатку відʼєднайте рахунок',
  delivery: 'Доставка',
  noLines: 'Замовлення без позицій',
  buyerFallback: 'Покупець інтернет-магазину',
  saveFailed: 'Не вдалося зберегти рахунок',
  providerName: (p: string) => PROVIDER_NAMES[p] ?? p,
  notConfigured:
    'Połączenie z Allegro nie jest jeszcze włączone w MiSK (brak aplikacji Allegro w ustawieniach serwera). Napisz do nas – włączymy je.',
  resOrders: 'Zamówienia',
  resPayments: 'Wpłaty (Allegro Finanse)',
  resBilling: 'Opłaty i prowizje Allegro',
  /** duży sklep: pobrana część, reszta przy następnym pobraniu */
  partial: 'Pobrano część danych – sklep ma ich dużo. Reszta dociągnie się przy następnym pobraniu.',
  resHint:
    'Pozostałe dane pobrano. Sprawdź, czy połączone konto to konto sprzedawcy firmy i czy przy rejestracji aplikacji Allegro zaznaczono te uprawnienia.',
  promToken:
    'Prom.ua не прийняв токен. Створіть у кабінеті Prom.ua (Налаштування → Керування API) токен з доступом до замовлень і вставте його знову.',
  rozetkaLogin: 'Rozetka не прийняла логін або пароль продавця. Перевірте дані входу в кабінет продавця Rozetka.',
}
