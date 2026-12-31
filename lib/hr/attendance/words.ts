/** Kwota słownie po polsku, w formie z rachunków: „dwa tysiące dwadzieścia osiem 53/100”. */
const UNITS = ['', 'jeden', 'dwa', 'trzy', 'cztery', 'pięć', 'sześć', 'siedem', 'osiem', 'dziewięć']
const TEENS = [
  'dziesięć',
  'jedenaście',
  'dwanaście',
  'trzynaście',
  'czternaście',
  'piętnaście',
  'szesnaście',
  'siedemnaście',
  'osiemnaście',
  'dziewiętnaście',
]
const TENS = [
  '',
  '',
  'dwadzieścia',
  'trzydzieści',
  'czterdzieści',
  'pięćdziesiąt',
  'sześćdziesiąt',
  'siedemdziesiąt',
  'osiemdziesiąt',
  'dziewięćdziesiąt',
]
const HUNDREDS = [
  '',
  'sto',
  'dwieście',
  'trzysta',
  'czterysta',
  'pięćset',
  'sześćset',
  'siedemset',
  'osiemset',
  'dziewięćset',
]
const GROUPS: [string, string, string][] = [
  ['', '', ''],
  ['tysiąc', 'tysiące', 'tysięcy'],
  ['milion', 'miliony', 'milionów'],
]

function triple(n: number): string[] {
  const h = Math.floor(n / 100)
  const t = Math.floor((n % 100) / 10)
  const u = n % 10
  const out = [HUNDREDS[h]]
  if (t === 1) out.push(TEENS[u])
  else out.push(TENS[t], UNITS[u])
  return out.filter(Boolean)
}

function form(n: number, forms: [string, string, string]) {
  if (n === 1) return forms[0]
  const u = n % 10
  const t = n % 100
  if (u >= 2 && u <= 4 && (t < 12 || t > 14)) return forms[1]
  return forms[2]
}

export function integerToWords(n: number): string {
  n = Math.floor(Math.abs(n))
  if (n === 0) return 'zero'
  const parts: string[] = []
  let g = 0
  while (n > 0 && g < GROUPS.length) {
    const chunk = n % 1000
    if (chunk > 0) {
      const words = g > 0 && chunk === 1 ? [] : triple(chunk)
      if (g > 0) words.push(form(chunk, GROUPS[g]))
      parts.unshift(words.join(' '))
    }
    n = Math.floor(n / 1000)
    g++
  }
  return parts.join(' ')
}

export function amountToWords(amount: number): string {
  const grosze = Math.round(Math.abs(amount) * 100)
  const zl = Math.floor(grosze / 100)
  return `${integerToWords(zl)} ${String(grosze % 100).padStart(2, '0')}/100`
}
