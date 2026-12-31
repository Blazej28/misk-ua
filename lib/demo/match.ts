import type { DemoKind } from '@/lib/demo/kinds'
import { analyzeNeeds, type Feature } from '@/lib/demo/personalize'

/**
 * „Czym się zajmujesz?” na stronie /demo i w okienku „Porozmawiajmy o Twojej firmie”: z opisu firmy wybieramy
 * demo najbliższe branży, funkcje programu do włączenia. Same słowa kluczowe – bez AI i bez kosztu.
 * Plik bez zależności serwerowych (UI, API i e-mail do zespołu).
 */

/** Małe litery, pojedyncze odstępy, jeden apostrof („кав’ярня” = „кав'ярня”). */
function plain(text: string): string {
  return ` ${text.toLowerCase().replace(/[’ʼ`]/g, "'").replace(/\s+/g, ' ')} `
}

/** Słowa, po których poznajemy firmę (po ukraińsku i rosyjsku). `near` = nie ma takiego demo, ale to jest najbliższe. */
const KIND_WORDS: { kind: DemoKind; exact: RegExp; near?: RegExp }[] = [
  {
    kind: 'biuro',
    exact:
      /бухгалтерськ\S* (бюро|послуг|фірм|компан)|бухгалтерск\S* (бюро|услуг|фирм)|аутсорс\S* бухгалтер|веду (облік|бухгалтер)|я бухгалтер|податков\S* консульт/g,
  },
  {
    kind: 'tov',
    exact:
      /(^|\s)(тов|ооо)(?=[\s,.«"])|загальн\S* систем|общ\S* систем|будівельн|строительн|ремонт\S* (офіс|квартир|приміщ)/g,
    near: /будів|будує|строит|ремонт|підряд|подряд|виробницт|производств|завод|логіст|перевез|деревообр/g,
  },
  {
    kind: 'fop3',
    exact: /3.?(-?[юяої]+)? груп|трет\S* груп|кондиціонер|кондиционер|платник\S* пдв|з пдв|монтаж/g,
    near: /інтернет.?магазин|интернет.?магазин|опт|гуртів|айті|програміст|программист|дизайн|маркетинг|агентств|електрик|сантехн|сто(?=\s)|автосервіс/g,
  },
  {
    kind: 'fop2',
    exact: /2.?(-?[юяої]+)? груп|друг\S* груп|втор\S* груп|кондитер|торт|десерт|пекарн/g,
    near: /фоп|флп|кав'ярн|кафе|кофейн|ресторан|салон|перукар|парикмахер|манікюр|маникюр|магазин|квіт|цвет|краси/g,
  },
]

export interface KindMatch {
  kind: DemoKind
  /** true = demo dokładnie tej branży, false = najbliższe z tych, które mamy */
  exact: boolean
}

/** Demo pasujące do opisu firmy albo null, gdy opis nie mówi, czym firma się zajmuje. */
export function matchDemoKind(text: string): KindMatch | null {
  const t = plain(text)
  const hits = (re?: RegExp) => (re ? (t.match(re)?.length ?? 0) : 0)
  let best: (KindMatch & { score: number }) | null = null
  for (const w of KIND_WORDS) {
    const exact = hits(w.exact)
    // Nazwa branży waży więcej niż słowo pokrewne
    const score = exact * 3 + hits(w.near)
    if (score > 0 && (!best || score > best.score)) best = { kind: w.kind, exact: exact > 0, score }
  }
  return best && { kind: best.kind, exact: best.exact }
}

const WORD_NUMBERS: Record<string, number> = {
  один: 1,
  одного: 1,
  двоє: 2,
  двох: 2,
  двое: 2,
  троє: 3,
  трьох: 3,
  трое: 3,
  четверо: 4,
  чотирьох: 4,
  "п'ять": 5,
  "п'ятьох": 5,
  "п'ятеро": 5,
  пять: 5,
  шість: 6,
  сім: 7,
  вісім: 8,
  "дев'ять": 9,
  десять: 10,
}
const STAFF = new RegExp(
  `(\\d{1,4}|${Object.keys(WORD_NUMBERS).join('|')}) (?:\\S+ )?(?:працівн|людей|людин|осіб|особ|водії|майстр|монтажник|сотрудник|работник|человек)`,
)

/** Liczba pracowników z opisu („маю 4 працівників”, „працює п’ять людей”) albo null. */
export function staffFromText(text: string): number | null {
  const m = plain(text).match(STAFF)
  if (!m) return null
  return WORD_NUMBERS[m[1]] ?? Number(m[1])
}

export interface NeedsMatch {
  kind: KindMatch | null
  features: Feature[]
}

export function matchNeeds(text: string): NeedsMatch {
  const kind = matchDemoKind(text)
  return { kind, features: analyzeNeeds(text).existing }
}
