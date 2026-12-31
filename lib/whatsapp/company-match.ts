/**
 * Rozpoznanie firmy wymienionej w wiadomości („polisy w Kupcach”, „kadry w Malowaniu”).
 * Porównujemy rdzenie słów (polska odmiana: kupcy / kupcach, malowanie / malowaniu)
 * i pomijamy słowa formy prawnej („spółka”, „ograniczoną”…), które pasowałyby do każdej spółki.
 */

const STOP = new Set([
  'тов',
  'фоп',
  'пп',
  'ат',
  'пат',
  'прат',
  'компанія',
  'компанії',
  'фірма',
  'фірми',
  'підприємство',
  'україна',
  'україни',
  'spolka',
  'spolki',
  'spolce',
  'ograniczona',
  'ograniczonej',
  'odpowiedzialnoscia',
  'odpowiedzialnosci',
  'jawna',
  'komandytowa',
  'akcyjna',
  'cywilna',
  'firma',
  'firmy',
  'firmie',
  'zoo',
  'sp',
  'oo',
  'z',
  'i',
  'w',
  'na',
  'dla',
  'grupa',
  'group',
  'polska',
  'poland',
  'uslugi',
  'handel',
  'przedsiebiorstwo',
  'zaklad',
])

export function plainWords(s: string): string[] {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
}

/** Rdzeń słowa: bez ostatnich 2 liter (min. 5 znaków), żeby złapać odmianę. */
const stem = (w: string) => (w.length >= 7 ? w.slice(0, w.length - 2) : w.length >= 5 ? w.slice(0, w.length - 1) : w)

/**
 * `ignoreNames`: imię i nazwisko nadawcy – podpis „pozdrawiam Błażej” nie może wybierać jego jednoosobowej
 * firmy „… BŁAŻEJ DĄBROWSKI”, gdy w tej samej wiadomości jest nazwa innej firmy.
 */
export function matchCompanyInText<T extends { id: string; name: string }>(
  message: string,
  companies: T[],
  ignoreNames: (string | null | undefined)[] = [],
): T | null {
  if (!message || !companies.length) return null
  const ignore = new Set(ignoreNames.flatMap(n => plainWords(n ?? '')).filter(w => w.length >= 3))
  const all = plainWords(message)
  if (ignore.size) {
    // najpierw bez imienia i nazwiska nadawcy; gdy nic innego nie pasuje – z nimi („firma Błażej Dąbrowski”)
    return (
      matchWords(
        all.filter(w => !ignore.has(w)),
        companies,
      ) ?? matchWords(all, companies)
    )
  }
  return matchWords(all, companies)
}

function matchWords<T extends { id: string; name: string }>(words: string[], companies: T[]): T | null {
  let best: { c: T; score: number } | null = null
  for (const c of companies) {
    const key = plainWords(c.name).filter(w => w.length >= 4 && !STOP.has(w))
    let score = 0
    for (const k of key) {
      const st = stem(k)
      if (words.some(w => w === k || (st.length >= 4 && w.startsWith(st) && w.length <= k.length + 3))) score++
    }
    if (score > 0 && (!best || score > best.score)) best = { c, score }
    else if (score > 0 && best && score === best.score) best = { c: best.c, score: best.score + 0.001 } // remis: pierwsza z listy
  }
  return best?.c ?? null
}
