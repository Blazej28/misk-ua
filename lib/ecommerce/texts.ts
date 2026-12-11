/**
 * Продаж через інтернет – усе, що залежить від країни версії (UA): майданчики, оператори, ПДВ, валюта, тексти сервера.
 */

const PROVIDER_NAMES: Record<string, string> = { prom: 'Prom.ua', rozetka: 'Rozetka', paypal: 'PayPal', liqpay: 'LiqPay', wayforpay: 'WayForPay' }

export const SHOP_COUNTRY = {
  code: 'UA',
  currency: 'UAH',
  timeZone: 'Europe/Kyiv',
  defaultVat: 'bez',
  vatRates: ['20', '14', '7', '0', 'bez'],
  /** Майданчики й оператори, які підключаються через API */
  apiPlatforms: ['prom', 'rozetka', 'paypal'] as const,
  /** Оператори зі звітом у файлі */
  fileProviders: ['liqpay', 'wayforpay', 'paypal'] as const,
  /** Відправник / призначення виплати у виписці */
  payoutSender: {
    prom: /prom|евопей|evopay|пром/i,
    rozetka: /rozetka|розетка|rozetka\.pay/i,
    paypal: /paypal/i,
    liqpay: /liqpay|лікпей|приватбанк.*еквайр/i,
    wayforpay: /wayforpay|вейфорпей|wfp/i,
  } as Record<string, RegExp>,
  /** Покупець-фірма: ЄДРПОУ (8 цифр), РНОКПП (10 цифр) або номер з-за кордону */
  taxIdOk: (nip: string, country: string | null) => (country && country !== 'UA' ? nip.length >= 5 : /^(\d{8}|\d{10})$/.test(nip)),
  today: () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Kyiv' }).format(new Date()),
}

export const SHOP_TEXTS = {
  noTable: 'Продаж через інтернет ще не запущено в базі (скрипт scripts/250-prodazh-cherez-internet-fifo.sql запускається сам після злиття змін).',
  connNotFound: 'Підключення не знайдено',
  reconnect: 'Підключення втратило ключі – додайте його знову.',
  promToken: 'Prom.ua не прийняв токен. Створіть у кабінеті Prom.ua (Налаштування → Керування API) токен з доступом до замовлень і вставте його знову.',
  rozetkaLogin: 'Rozetka не прийняла логін або пароль продавця. Перевірте дані входу в кабінет продавця Rozetka.',
  paypalKeys: 'Немає даних застосунку PayPal (Client ID і Secret)',
  opNotFound: 'Операцію не знайдено',
  unlinkFirst: 'Спочатку відʼєднайте рахунок',
  delivery: 'Доставка',
  noLines: 'Замовлення без позицій',
  buyerFallback: 'Покупець інтернет-магазину',
  saveFailed: 'Не вдалося зберегти рахунок',
  providerName: (p: string) => PROVIDER_NAMES[p] ?? p,
  notConfigured: '',
}
