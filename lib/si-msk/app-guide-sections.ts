import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import { APP_GUIDE } from './app-guide'

/**
 * Opis aplikacji w częściach (przegląd architektury F-01).
 *
 * Cały APP_GUIDE (~700 KB) w każdym pytaniu kosztował i spowalniał odpowiedź. Do modelu idzie stała część
 * (zasady ścieżek, nagłówki menu, adresy ekranów), opisy sekcji pasujących do pytania (wybór po słowach; z długich
 * tylko pasujące zdania), nazwy kolejnych podobnych sekcji i narzędzie `instrukcja_aplikacji` do doczytania reszty.
 * Pełny spis ~220 sekcji (ok. 10 tys. tokenów) nie idzie już w każdym pytaniu (22.12.2026).
 * Zmienna MISKA_GUIDE_FULL=1 przywraca dawny tryb (cały opis w prompcie).
 */
export const GUIDE_FULL = process.env.MISKA_GUIDE_FULL === '1'

export type GuideSection = {
  id: number
  title: string
  text: string
  tf: Map<string, number>
  len: number
  /** Opis wewnętrzny programu (panel superadmina, koszty i crony MiSK) – tylko dla superadmina. */
  internal: boolean
}

/**
 * Sekcje o wewnętrznej obsłudze programu (MISK Brain 360, pkt 20): zwykły użytkownik nie dostaje ich ani w spisie,
 * ani we fragmentach, ani z narzędzia instrukcja_aplikacji (wcześniej np. „gdzie widzę faktury kosztowe” dawało
 * opis panelu obsługi programu z kosztami i marżami). Początki tytułów sekcji z app-guide.ts.
 */
export const INTERNAL_SECTION_TITLES = [
  'Superadmin (administrator platformy)',
  'Obsługa programu MiSK',
  'Firma MiSK (przełącznik firm',
  'Zadania automatyczne (crony)',
  'Koszt MiSK',
]

export interface GuideAudience {
  /** Superadmin widzi też sekcje wewnętrzne. */
  internal?: boolean
}

/** Linie dłuższe niż to (bez „- ” na początku) są sekcjami, krótsze – nagłówkami w stałej części. */
const CORE_LINE_MAX = 1200

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l')

/** Słowa jako początki (5 znaków) – „faktury”, „fakturę”, „fakturowanie” dają ten sam klucz. */
const STOP = new Set([
  'jak',
  'gdzie',
  'dla',
  'mnie',
  'moge',
  'mozna',
  'czy',
  'jest',
  'sie',
  'nie',
  'ten',
  'tej',
  'tego',
  'tak',
  'albo',
  'oraz',
  'przy',
  'aby',
  'zeby',
  'co',
  'od',
  'do',
  'na',
  'po',
  'za',
  'ze',
  'the',
  'and',
  'як',
  'де',
  'для',
  'мені',
  'можна',
  'чи',
  'або',
  'при',
  'щоб',
  'що',
  'від',
  'до',
  'на',
  'по',
  'за',
  'це',
  'не',
  'мо',
  'из',
  'как',
  'где',
  'что',
])

/**
 * Słowa potoczne → słowa z opisu aplikacji (tylko po stronie pytania; MISK Brain 360, pkt 8 „synonimy, język potoczny”).
 * Klucz i wartości to początki słów (5 znaków) po normalizacji. Zbiór referencyjny: tests/miska-brain/guide-questions.ts.
 */
const SYNONYMS: Record<string, string[]> = {
  koryg: ['korek'], // korygująca → korekta
  euro: ['walut'],
  eur: ['walut'],
  usd: ['walut'],
  dolar: ['walut'],
  konto: ['rachu'], // „numer konta” → rachunek
  konta: ['rachu'],
  osoba: ['uzytk'], // „dodać osobę” → użytkownik
  osobe: ['uzytk'],
  praco: ['kadry'], // „dodać pracownika” → Kadry
  pracw: ['kadry'],
  ksiaz: ['ksieg'],
}

/**
 * Pytanie po ukraińsku albo rosyjsku → słowa z opisu (opis jest w większości po polsku). Klucz: początek słowa po
 * `norm` (й→и, ї→і), wartości: początki polskich słów. Bez tego pytanie cyrylicą nie znajdowało żadnej sekcji.
 */
const UA_TERMS: [RegExp, string[]][] = [
  [/^(рахунк|рахунок|фактур|инвоис|інвоис|счет|счёт)/, ['faktu', 'rachu']],
  [/^(накладн)/, ['nakla', 'wz', 'накла']],
  [/^(акт)/, ['proto', 'акт']],
  [/^(виста|випис|выстав|створ|создать|оформ)/, ['wysta', 'nowa']],
  [/^(виписк|выписк)/, ['wycia']],
  [/^(банк)/, ['bank', 'banko']],
  [/^(додат|добав|додаи)/, ['dodaj']],
  [/^(видал|удал)/, ['usun']],
  [/^(змін|измен|редаг)/, ['zmien', 'edytu', 'zmian']],
  [/^(корегув|коригув|коррект|корект)/, ['korek']],
  [/^(валют|евро|євро|долар|доллар)/, ['walut']],
  [/^(курс)/, ['kurs']],
  [/^(контрагент|покупец|покупц|клієнт|клиент)/, ['kontr', 'klien']],
  [/^(постачальн|поставщ)/, ['dosta']],
  [/^(закупі|закупк|закупов|купівл|витрат|расход)/, ['zakup', 'koszt']],
  [/^(продаж)/, ['sprze']],
  [/^(чек|квитанц)/, ['parag']],
  [/^(документ)/, ['dokum']],
  [/^(договір|договор|контракт)/, ['umowa', 'umowy']],
  [/^(працівн|сотрудн|працюю|співробітн|кадр)/, ['praco', 'kadry']],
  [/^(зарплат|заробітн)/, ['place', 'wynag']],
  [/^(відпуст|отпуск)/, ['urlop']],
  [/^(відрядж|командиров)/, ['deleg', 'відря']],
  [/^(табел|облік робоч)/, ['obecn', 'lista']],
  [/^(склад)/, ['magaz']],
  [/^(товар|послуг|услуг|прайс)/, ['cenni', 'towar', 'uslug']],
  [/^(авто|машин|транспорт)/, ['pojaz', 'auto']],
  [/^(пропозиц|предлож|кошторис)/, ['ofert']],
  [/^(проєкт|проект|об'єкт|об’єкт)/, ['proje']],
  [/^(каса|касі|касу|касов|готівк|налич)/, ['kasa', 'gotow']],
  [/^(пдв|ндс)/, ['vat', 'пдв']],
  [/^(податк|податок|налог|єдин)/, ['podat', 'подат']],
  [/^(строк|термін|срок|дедлайн|дедлаин)/, ['termi']],
  [/^(нагад|напомин)/, ['przyp']],
  [/^(оплат|сплат|платіж|платеж|заплат|переказ)/, ['zapla', 'plat', 'przel']],
  [/^(борг|заборг|долг)/, ['zaleg', 'windy']],
  [/^(бухгалтер)/, ['ksieg']],
  [/^(доступ|запрос|приглас|рол|прав)/, ['doste', 'zapro', 'upraw']],
  [/^(користувач|пользоват|людин)/, ['uzytk', 'osobe']],
  [/^(парол)/, ['hasla', 'haslo']],
  [/^(налаштув|настрои|настроє)/, ['ustaw']],
  [/^(імпорт|импорт|завантаж|загруз)/, ['impor', 'wgraj']],
  [/^(експорт|экспорт|скачат|вивантаж)/, ['ekspo', 'pobie']],
  [/^(друк|печат|роздрук)/, ['druku', 'wydru', 'друк']],
  [/^(пошт|маил|лист|email|почт)/, ['poczt', 'mail']],
  [/^(повідомл|сообщ|чат)/, ['wiado']],
  [/^(ватсап|вотсап|вацап)/, ['whats']],
  [/^(телефон|мобільн)/, ['telef']],
  [/^(лізинг|лизинг)/, ['leasi']],
  [/^(поліс|полис|страхув)/, ['polis', 'ubezp']],
  [/^(позик|кредит|займ)/, ['pozyc', 'kredy']],
  [/^(ліценз|лиценз)/, ['licen']],
  [/^(перевір|провер)/, ['kontr', 'перев']],
  [/^(звіт|отчет|отчёт|зведен)/, ['zesta', 'rapor']],
  [/^(календар)/, ['kalen']],
  [/^(зустріч|встреч)/, ['spotk']],
  [/^(візит|запис)/, ['wizyt']],
  [/^(модул)/, ['modul']],
  [/^(меню|вкладк)/, ['menu', 'zakla']],
  [/^(компан|фірм|фирм)/, ['firma', 'firmy']],
  [/^(підпис|подпис|печатк)/, ['podpi', 'piecz']],
  [/^(протокол)/, ['proto']],
  [/^(скасув|відмін|отмен)/, ['cofni', 'anulu']],
  [/^(повторюв|регулярн|циклічн|щомісяч)/, ['cykli']],
  [/^(реферальн|рекоменд)/, ['polec', 'рефер']],
  [/^(шин)/, ['opon']],
  [/^(ремонт|сервіс|сервис)/, ['serwi', 'zlece']],
  [/^(скарг|реклам|повернен|возврат)/, ['rekla', 'zwrot']],
  [/^(оренд|аренд)/, ['najem', 'wypoz']],
  [/^(рецепт|страв|блюд)/, ['recep', 'dania']],
  [/^(абонемент)/, ['karne']],
  [/^(пальн|топлив)/, ['paliw']],
  [/^(основн)/, ['srodk', 'trwal']],
  [/^(статистик|прибут|прибыл)/, ['zysk', 'rento']],
]

function uaTerms(query: string): string[] {
  const words = norm(query).match(/[а-яёєіґ'’]{2,}/g) ?? []
  return words.flatMap(w => UA_TERMS.filter(([re]) => re.test(w)).flatMap(([, to]) => to))
}

function expand(words: string[]): string[] {
  return [...new Set(words.flatMap(w => [w, ...(SYNONYMS[w] ?? [])]))]
}

/** „sprawozdanie” po 5 znakach byłoby tym samym co „sprawdź” i „sprawa”, czyli słowami z prawie każdej sekcji. */
const stem = (w: string) => w.slice(0, w.startsWith('sprawoz') ? 7 : 5)

function stems(s: string): string[] {
  return (norm(s).match(/[a-z0-9]{2,}|[а-яёєіґ'’]{2,}/g) ?? []).filter(w => !STOP.has(w)).map(stem)
}

function termFreq(text: string, title: string): { tf: Map<string, number>; len: number } {
  const tf = new Map<string, number>()
  const body = stems(text)
  for (const w of body) tf.set(w, (tf.get(w) ?? 0) + 1)
  // słowa z tytułu sekcji ważą więcej (tytuł = nazwa ekranu/funkcji)
  for (const w of stems(title)) tf.set(w, (tf.get(w) ?? 0) + 5)
  return { tf, len: body.length }
}

function titleOf(text: string): string {
  const body = text.replace(/^-\s*/, '')
  const cut = body.search(/:\s/)
  const t = (cut > 0 && cut < 220 ? body.slice(0, cut) : body.slice(0, 160)).trim()
  return t.length > 200 ? `${t.slice(0, 200)}…` : t
}

function split(guide: string): { core: string; sections: GuideSection[] } {
  const lines = guide.split('\n')
  const core: string[] = []
  const sections: GuideSection[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const isEntry = line.startsWith('- ')
    // pierwsza linia (zasady ścieżek) i blok ADRESY EKRANÓW zostają zawsze w stałej części
    const alwaysCore =
      i === 0 ||
      line.startsWith('ZASADY PODAWANIA ŚCIEŻEK') ||
      /^ADRESY EKRANÓW/.test(lines[i - 1] ?? '') ||
      /^ADRESY EKRANÓW/.test(line)
    if (!alwaysCore && (isEntry || line.length > CORE_LINE_MAX)) {
      let text = line
      // podpunkty („  • …”) należą do sekcji powyżej
      while (i + 1 < lines.length && /^\s+•/.test(lines[i + 1])) text += `\n${lines[++i]}`
      const title = titleOf(text)
      const internal = INTERNAL_SECTION_TITLES.some(t => title.startsWith(t))
      sections.push({ id: sections.length + 1, title, text, internal, ...termFreq(text, title) })
    } else {
      core.push(line)
    }
  }
  return { core: core.join('\n').replace(/\n{3,}/g, '\n\n'), sections }
}

const SPLIT = split(APP_GUIDE)
export const GUIDE_SECTIONS = SPLIT.sections

const HOW_TO_USE = `JAK KORZYSTAĆ Z TEGO OPISU: opisy ekranów pasujące do pytania są w bloku <wiedza_o_aplikacji_fragmenty>, a na jego końcu – nazwy innych podobnych sekcji ([nr] nazwa). Gdy opis jest skrócony, potrzebujesz innej sekcji albo nie ma tam odpowiedzi (przyciski, pola, kroki), wywołaj narzędzie instrukcja_aplikacji z numerami sekcji albo słowami z pytania, zanim odpowiesz. Nie zgaduj nazw przycisków ani ścieżek, których nie widzisz w opisie, i nie pisz, że czegoś nie ma w aplikacji, zanim nie sprawdzisz tym narzędziem.`

/** Stała część opisu: zasady, nagłówki menu, adresy ekranów. Ta sama dla wszystkich – w cache promptu. */
export const GUIDE_CORE = `${SPLIT.core}

${HOW_TO_USE}`

const docFreq = new Map<string, number>()
for (const s of GUIDE_SECTIONS) for (const w of s.tf.keys()) docFreq.set(w, (docFreq.get(w) ?? 0) + 1)
const AVG_LEN = GUIDE_SECTIONS.reduce((a, s) => a + s.len, 0) / Math.max(1, GUIDE_SECTIONS.length)

/** Sekcje najlepiej pasujące do tekstu (BM25: rzadkie słowa ważą więcej, długie sekcje nie wygrywają samą długością). */
export function findGuideSections(query: string, limit = 5, who: GuideAudience = {}): GuideSection[] {
  const q = expand([...stems(query), ...uaTerms(query)])
  if (!q.length) return []
  const n = GUIDE_SECTIONS.length
  const k1 = 1.2
  const b = 0.75
  return GUIDE_SECTIONS.filter(s => who.internal || !s.internal)
    .map(s => {
      let score = 0
      for (const w of q) {
        const f = s.tf.get(w)
        if (!f) continue
        const df = docFreq.get(w) ?? 1
        const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5))
        score += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * s.len) / AVG_LEN))
      }
      return { s, score }
    })
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(x => x.s)
}

const MAX_FRAGMENT_CHARS = 60_000

export function formatSections(list: GuideSection[]): string {
  let out = ''
  for (const s of list) {
    const piece = `[${s.id}] ${s.text}\n\n`
    if (out.length + piece.length > MAX_FRAGMENT_CHARS) break
    out += piece
  }
  return out.trim()
}

/** Najlepiej pasująca sekcja idzie (prawie) w całości, z dalszych długich – tylko zdania pasujące do pytania. */
const EXCERPT_CHARS = { first: 7000, next: 2500 }
/** Ile kolejnych podobnych sekcji podać samą nazwą (zamiast spisu wszystkich). */
const MORE_TITLES = 15

/** Skrót długiej sekcji: początek (nazwa, ścieżka w menu) i zdania ze słowami z pytania, w kolejności z opisu. */
export function excerpt(s: GuideSection, query: string, max: number): string {
  if (s.text.length <= max) return s.text
  const parts = s.text.split(/(?<=[.;])\s+(?=[\p{Lu}„(\d])|\n/u)
  const q = new Set(expand([...stems(query), ...uaTerms(query)]))
  const scored = parts.map((text, i) => {
    const words = new Set(stems(text))
    let score = 0
    for (const w of q) if (words.has(w)) score += Math.log(1 + GUIDE_SECTIONS.length / (docFreq.get(w) ?? 1))
    return { i, text, score }
  })
  const take = new Set<number>([0])
  let used = Math.min(parts[0].length, max)
  const add = (i: number) => {
    if (i >= parts.length || take.has(i) || used + parts[i].length > max) return
    take.add(i)
    used += parts[i].length + 1
  }
  for (const p of scored.filter(x => x.score > 0).sort((a, b) => b.score - a.score || a.i - b.i)) {
    add(p.i)
    add(p.i + 1) // zdanie po trafieniu zwykle kończy instrukcję
  }
  for (let i = 1; i < parts.length && used < max * 0.9; i++) add(i)
  const body = [...take]
    .sort((a, b) => a - b)
    .map(i => parts[i].slice(0, max))
    .join(' ')
  return `${body} [… opis skrócony, całość: instrukcja_aplikacji, sekcja ${s.id}]`
}

/** Fragmenty opisu dobrane do pytania (i ostatnich wiadomości) – idą w zmiennej części promptu. */
export function guideFragmentsFor(
  question: string,
  history: string[] = [],
  limit = 5,
  who: GuideAudience = {},
  /** Ekran otwarty teraz (nazwa i ścieżka) – jego opis dochodzi jako jedna sekcja (pkt 13 MISK Brain 360). */
  screen = '',
): string {
  if (GUIDE_FULL) return ''
  const ranked = findGuideSections(question, limit + MORE_TITLES, who)
  const recent = history.slice(-2).join(' ')
  const extra = recent ? findGuideSections(recent, 2, who) : []
  const onScreen = screen ? findGuideSections(screen, 1, who) : []
  const seen = new Set<number>()
  const list = [...ranked.slice(0, limit), ...onScreen, ...extra].filter(s =>
    seen.has(s.id) ? false : (seen.add(s.id), true),
  )
  if (!list.length) return ''
  const query = [question, recent, screen].join(' ')
  const texts = list.map((s, i) => `[${s.id}] ${excerpt(s, query, i ? EXCERPT_CHARS.next : EXCERPT_CHARS.first)}`)
  const more = ranked.slice(limit).filter(s => !seen.has(s.id))
  if (more.length)
    texts.push(
      `Inne podobne sekcje (instrukcja_aplikacji): ${more.map(s => `[${s.id}] ${s.title.slice(0, 70)}`).join('; ')}`,
    )
  return `<wiedza_o_aplikacji_fragmenty>\n${texts.join('\n\n')}\n</wiedza_o_aplikacji_fragmenty>`
}

/** Narzędzie MiSKi: doczytanie sekcji opisu aplikacji po numerach albo słowach. */
export function appGuideTools(who: GuideAudience = {}): ToolSet {
  if (GUIDE_FULL) return {}
  return {
    instrukcja_aplikacji: tool({
      description:
        'Pełny opis ekranów i funkcji aplikacji MiSK (ścieżki w menu, przyciski, pola, kroki). Podaj numery sekcji z <wiedza_o_aplikacji_fragmenty> albo słowa kluczowe (np. „wyciąg bankowy import”).',
      inputSchema: z.object({
        sekcje: z.array(z.number().int()).max(8).optional().describe('numery sekcji'),
        fraza: z.string().max(300).optional().describe('słowa kluczowe, gdy nie znasz numeru'),
      }),
      execute: async ({ sekcje, fraza }) => {
        const byId = (sekcje ?? [])
          .map(id => GUIDE_SECTIONS[id - 1])
          .filter((s): s is GuideSection => !!s && (!!who.internal || !s.internal))
        const byText = fraza ? findGuideSections(fraza, 5, who) : []
        const seen = new Set<number>()
        const list = [...byId, ...byText].filter(s => (seen.has(s.id) ? false : (seen.add(s.id), true)))
        return list.length ? formatSections(list) : 'Brak pasującej sekcji w opisie aplikacji.'
      },
    }),
  }
}
