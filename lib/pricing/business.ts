/**
 * Publiczny cennik dla firm i biur rachunkowych (ceny netto, miesięcznie).
 * Źródło: dokument „Cennik MiSKA 2026 – propozycja” (24.11.2026).
 * Używane na stronie głównej (/welcome) i w wiedzy czatu MiSKA dla gości.
 */
export interface BusinessPlan {
  name: string
  /** cena netto za miesiąc, zł */
  price: number
  /** dopisek przy cenie, np. „za pracownika” */
  priceNote?: string
  forWhom: string
  limits: string[]
  highlight?: boolean
}

export const BUSINESS_PLANS: BusinessPlan[] = [
  { name: 'Mini', price: 0, forWhom: 'na start i test, KSeF', limits: ['3 faktury sprzedaży', '10 dokumentów kosztowych', 'bez WhatsApp (tylko aplikacja)'] },
  { name: 'Solo', price: 49, forWhom: 'JDG z kilkoma fakturami, ryczałt lub KPiR', limits: ['10 faktur sprzedaży', '30 dokumentów kosztowych', '300 wiadomości WhatsApp z AI'], highlight: true },
  { name: 'Firma', price: 99, forWhom: 'JDG z VAT i stałą sprzedażą, 2 użytkowników', limits: ['50 faktur sprzedaży', '100 dokumentów kosztowych', '1 000 wiadomości WhatsApp z AI'] },
  { name: 'Biznes', price: 199, forWhom: 'spółka z o.o., pełna księgowość i CIT, 5 użytkowników', limits: ['200 faktur sprzedaży', '300 dokumentów kosztowych', '3 000 wiadomości WhatsApp z AI'] },
]

export const BUSINESS_EXTRAS = {
  cooperation: { name: 'Współpraca', price: 39, text: 'firma z własną księgową spoza MiSKA: faktury i dokumenty jak w pakiecie Firma, 500 wiadomości WhatsApp, księgowa ma panel za darmo' },
  hrPerEmployee: 15,
  included: 'W płatnych pakietach: KSeF, JPK_V7, zaliczki PIT i ZUS, środki trwałe, zeznanie roczne PIT lub CIT, asystentka MiSKA w aplikacji i na WhatsApp.',
  overage: 'Ponad limit: 0,30 zł za fakturę, 0,20 zł za dokument kosztowy, 0,10 zł za wiadomość WhatsApp.',
  yearly: 'Płatność roczna: 2 miesiące gratis.',
}

export const OFFICE_PRICING = {
  percent: 11,
  minPerClient: 15,
  points: [
    'Konto biura i panel księgowej za darmo.',
    'Klienci biura płacą jak dotąd swojej księgowej i nie płacą MiSKA osobno.',
    'Biuro oddaje 11% tego, co dostaje od klienta, minimum 15 zł netto za klienta.',
    'W opłacie za klienta: aplikacja, KSeF, faktury, odczyt dokumentów przez AI, do 200 wiadomości WhatsApp miesięcznie (ponad limit 0,10 zł). Kadry: +5 zł za pracownika.',
  ],
  example: '30 klientów po 150 zł = 495 zł netto miesięcznie (16,50 zł za klienta).',
  byDocuments: 'Albo stała opłata według liczby dokumentów klienta: do 20 dok. 16 zł, 21–50 dok. 33 zł, 51–100 dok. 66 zł, ponad 100 dok. 110 zł.',
}

/** Tekst cennika dla czatu MiSKA (goście). */
export function businessPricingText(): string {
  return [
    'Cennik dla firm (ceny netto za miesiąc):',
    ...BUSINESS_PLANS.map(p => `- ${p.name}: ${p.price === 0 ? '0 zł' : `${p.price} zł`}, ${p.forWhom}; ${p.limits.join(', ')}.`),
    `- ${BUSINESS_EXTRAS.cooperation.name}: ${BUSINESS_EXTRAS.cooperation.price} zł, ${BUSINESS_EXTRAS.cooperation.text}.`,
    `- Kadry i płace: +${BUSINESS_EXTRAS.hrPerEmployee} zł za pracownika.`,
    BUSINESS_EXTRAS.included,
    BUSINESS_EXTRAS.overage,
    BUSINESS_EXTRAS.yearly,
    'Dla biur rachunkowych i księgowych:',
    ...OFFICE_PRICING.points.map(p => `- ${p}`),
    `- Przykład: ${OFFICE_PRICING.example}`,
    `- ${OFFICE_PRICING.byDocuments}`,
  ].join('\n')
}
