/**
 * Własna kolorystyka programu dla firmy (companies.brand_color, #rrggbb).
 * NULL = standardowe kolory MiSKa. Kolor nadpisuje zmienne CSS --primary (przyciski, linki, akcenty).
 */

export const BRAND_PRESETS: { name: string; hex: string }[] = [
  { name: 'Granat (standard)', hex: '#1f2f6b' },
  { name: 'Turkus', hex: '#0f8f86' },
  { name: 'Zieleń', hex: '#15803d' },
  { name: 'Niebieski', hex: '#2563eb' },
  { name: 'Fiolet', hex: '#7c3aed' },
  { name: 'Róż', hex: '#db2777' },
  { name: 'Bordo', hex: '#9f1239' },
  { name: 'Czerwień', hex: '#dc2626' },
  { name: 'Pomarańcz', hex: '#ea580c' },
  { name: 'Złoto', hex: '#b7791f' },
  { name: 'Grafit', hex: '#374151' },
  { name: 'Czerń', hex: '#111827' },
]

export function normalizeHex(v: unknown): string | null {
  if (typeof v !== 'string') return null
  let s = v.trim().toLowerCase()
  if (!s.startsWith('#')) s = '#' + s
  if (/^#[0-9a-f]{3}$/.test(s))
    s =
      '#' +
      s
        .slice(1)
        .split('')
        .map(c => c + c)
        .join('')
  return /^#[0-9a-f]{6}$/.test(s) ? s : null
}

/** Kolor opisany słowami („butelkowa zieleń”, „ciemny fiolet”) → #rrggbb. Zwraca null, gdy nie rozpoznamy. */
const WORDS: [RegExp, string][] = [
  [/terakot|ceglast|boho|ziemist|rdzaw/, '#b85c38'],
  [/szałwi|szalwi/, '#6b8f71'],
  [/butelkow|ciemn\w* ziel|zieleń butel/, '#14532d'],
  [/miętow|mint/, '#10b981'],
  [/oliwk|khaki/, '#65712b'],
  [/turkus|morsk|teal|błękitno-?ziel/, '#0f8f86'],
  [/granat|navy/, '#1f2f6b'],
  [/błękit|jasnoniebiesk|baby blue/, '#38bdf8'],
  [/niebiesk|blue/, '#2563eb'],
  [/lawend|liliow/, '#8b5cf6'],
  [/fiolet|purpur|śliwk/, '#7c3aed'],
  [/pudrow|brzoskwin|łososi/, '#e0828a'],
  [/fuksj|magent|amarant/, '#c026d3'],
  [/róż|pink/, '#db2777'],
  [/bordo|wiśni|burgund|wino/, '#9f1239'],
  [/czerwon|red/, '#dc2626'],
  [/pomarańcz|orange|miedzi|rud/, '#ea580c'],
  [/złot|gold|musztard|bursztyn/, '#b7791f'],
  [/żółt|yellow|cytryn/, '#ca8a04'],
  [/brąz|brąz|czekolad|kawow|beż|karmel/, '#92400e'],
  [/grafit|szar|antracyt|stalow/, '#374151'],
  [/czarn|black/, '#111827'],
  [/ziel|green/, '#15803d'],
]
export function colorFromWords(text: string): string | null {
  const t = text.toLowerCase()
  for (const [re, hex] of WORDS) if (re.test(t)) return hex
  return null
}

function rgb(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => v / 255)
}
function luminance(hex: string) {
  const [r, g, b] = rgb(hex).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** Biały albo ciemny tekst na przycisku w tym kolorze (lepszy kontrast). */
export function foregroundFor(hex: string) {
  return luminance(hex) > 0.42 ? '#111827' : '#ffffff'
}

/**
 * Zmienne motywu, które podmieniamy. Poza przyciskami barwimy też menu boczne (najbardziej widoczna część ekranu),
 * podświetlenia i pierwszy kolor wykresów, żeby zmiana kolorystyki była widać od razu.
 */
function brandVars(c: string): Record<string, string> {
  const fg = foregroundFor(c)
  const mix = (pct: number, other: string) => `color-mix(in oklch, ${c} ${pct}%, ${other})`
  return {
    '--brand': c,
    '--brand-foreground': fg,
    '--primary': c,
    '--primary-foreground': fg,
    '--ring': c,
    '--chart-1': c,
    '--hover': mix(7, 'transparent'),
    '--hover-strong': mix(11, 'transparent'),
    // Menu boczne: ciemny odcień koloru firmy, akcent w jaśniejszym odcieniu
    '--sidebar': mix(38, 'oklch(0.16 0.01 260)'),
    '--sidebar-accent': mix(45, 'oklch(0.24 0.01 260)'),
    '--sidebar-border': mix(35, 'oklch(0.30 0.01 260)'),
    '--sidebar-primary': mix(60, 'white'),
    '--sidebar-primary-foreground': 'oklch(0.18 0.02 260)',
    '--sidebar-ring': mix(60, 'white'),
  }
}
const VARS = Object.keys(brandVars('#000000'))

/** Ustawia (albo usuwa, gdy null) kolor firmy na całym dokumencie. Styl inline wygrywa z motywem jasnym i ciemnym. */
export function applyBrandColor(hex: string | null) {
  if (typeof document === 'undefined') return
  const el = document.documentElement
  const c = normalizeHex(hex)
  if (!c) {
    for (const v of VARS) el.style.removeProperty(v)
    el.removeAttribute('data-brand-color')
    return
  }
  for (const [k, v] of Object.entries(brandVars(c))) el.style.setProperty(k, v)
  el.setAttribute('data-brand-color', c)
}

/** Zdarzenie po zmianie koloru w Ustawieniach, żeby nakładka od razu go podmieniła. */
export const BRAND_EVENT = 'miska:brand-color'
