/**
 * Сума прописом українською, np. „сто двадцять три гривні 45 копійок”.
 * Гривня i тисяча są rodzaju żeńskiego (одна, дві), мільйон i мільярд męskiego.
 */
const ONES_M = ['', 'один', 'два', 'три', 'чотири', 'пʼять', 'шість', 'сім', 'вісім', 'девʼять']
const ONES_F = ['', 'одна', 'дві', 'три', 'чотири', 'пʼять', 'шість', 'сім', 'вісім', 'девʼять']
const TEENS = [
  'десять',
  'одинадцять',
  'дванадцять',
  'тринадцять',
  'чотирнадцять',
  'пʼятнадцять',
  'шістнадцять',
  'сімнадцять',
  'вісімнадцять',
  'девʼятнадцять',
]
const TENS = ['', '', 'двадцять', 'тридцять', 'сорок', 'пʼятдесят', 'шістдесят', 'сімдесят', 'вісімдесят', 'девʼяносто']
const HUNDREDS = ['', 'сто', 'двісті', 'триста', 'чотириста', 'пʼятсот', 'шістсот', 'сімсот', 'вісімсот', 'девʼятсот']
/** [forma 1, forma 2–4, forma 5+], rodzaj żeński? */
const SCALES: [[string, string, string], boolean][] = [
  [['', '', ''], true],
  [['тисяча', 'тисячі', 'тисяч'], true],
  [['мільйон', 'мільйони', 'мільйонів'], false],
  [['мільярд', 'мільярди', 'мільярдів'], false],
  [['трильйон', 'трильйони', 'трильйонів'], false],
]

/** Forma liczebnikowa: 1 гривня, 2–4 гривні, 5+ гривень (11–14 → гривень). */
export function uaPlural(n: number, forms: [string, string, string]): string {
  const t = n % 100
  const u = n % 10
  if (t >= 11 && t <= 14) return forms[2]
  if (u === 1) return forms[0]
  if (u >= 2 && u <= 4) return forms[1]
  return forms[2]
}

function triple(n: number, feminine: boolean): string {
  const h = Math.floor(n / 100)
  const r = n % 100
  const parts = [HUNDREDS[h]]
  if (r >= 10 && r < 20) parts.push(TEENS[r - 10])
  else parts.push(TENS[Math.floor(r / 10)], (feminine ? ONES_F : ONES_M)[r % 10])
  return parts.filter(Boolean).join(' ')
}

/** Liczba słownie (całe), dla rzeczownika żeńskiego (гривня) albo męskiego. */
export function numberToWordsUa(n: number, feminine = true): string {
  n = Math.floor(Math.abs(n))
  if (n === 0) return 'нуль'
  const out: string[] = []
  for (let g = 0; n > 0 && g < SCALES.length; g++) {
    const chunk = n % 1000
    n = Math.floor(n / 1000)
    if (!chunk) continue
    const [forms, fem] = SCALES[g]
    const words = triple(chunk, g === 0 ? feminine : fem)
    out.unshift(g === 0 ? words : `${words} ${uaPlural(chunk, forms)}`)
  }
  return out.join(' ')
}

/** „сто двадцять три гривні 45 копійок”; inna waluta: „сто двадцять три EUR 45/100”. */
export function amountInWordsUa(v: number, currency = 'UAH'): string {
  const abs = Math.round(Math.abs(v) * 100) / 100
  const whole = Math.floor(abs)
  const cents = Math.round((abs - whole) * 100)
  const minus = v < 0 ? 'мінус ' : ''
  const cc = String(cents).padStart(2, '0')
  if ((currency || 'UAH').toUpperCase() === 'UAH') {
    return `${minus}${numberToWordsUa(whole, true)} ${uaPlural(whole, ['гривня', 'гривні', 'гривень'])} ${cc} ${uaPlural(cents, ['копійка', 'копійки', 'копійок'])}`
  }
  return `${minus}${numberToWordsUa(whole, false)} ${currency} ${cc}/100`
}
