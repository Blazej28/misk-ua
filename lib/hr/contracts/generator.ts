import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib'

/**
 * Generator umowy zlecenia (wzór jak w programie kadrowym: §1 przedmiot, §2 czas trwania, §3 wynagrodzenie,
 * §4 warunki, §5 odpowiedzialność, §6 inne postanowienia, podpisy i zgoda RODO).
 * Zawsze jedna strona A4: gdy tekst się nie mieści, czcionka zmniejsza się krokami do 7 pt.
 */

export interface ContractData {
  number: string
  contract_date: string // YYYY-MM-DD
  place: string
  company: { name: string; address: string; nip: string | null; representative: string }
  worker: { first_name: string; last_name: string; address: string | null; pesel: string | null }
  subject: string
  start: string
  end: string | null // null = na czas nieokreślony
  /** null = minimalna stawka godzinowa z ustawy (jak we wzorze) */
  hourly_rate: number | null
  payment: 'cash' | 'transfer'
  payment_days: number
}

export const DEFAULT_SUBJECT = 'Prace ogólnobudowlane w dniach i godzinach dogodnych dla Zleceniobiorcy i według potrzeb Zleceniodawcy'

/** Kobieta, gdy przedostatnia cyfra PESEL jest parzysta. Bez PESEL zakładamy „Panem”. */
export const isFemale = (pesel: string | null | undefined) => !!pesel && /^\d{11}$/.test(pesel) && Number(pesel[9]) % 2 === 0

/** „ul. X 1, Miasto, 00-000” → „ul. X 1, 00-000 Miasto” (tak jak na wzorze). */
export function formatAddress(a: string | null | undefined) {
  const s = (a ?? '').replace(/\s+/g, ' ').trim()
  const m = s.match(/^(.*?),\s*([^,]+?),\s*(\d{2}-\d{3})$/)
  return m ? `${m[1]}, ${m[3]} ${m[2]}` : s
}

/** Następny numer „UZ n/RRRR” na podstawie numerów umów już zapisanych w firmie. */
export function nextContractNumber(existing: (string | null | undefined)[], year: number) {
  let max = 0
  for (const n of existing) {
    const m = (n ?? '').match(/(\d+)\s*\/\s*(\d{4})\s*$/)
    if (m && Number(m[2]) === year) max = Math.max(max, Number(m[1]))
  }
  return `UZ ${max + 1}/${year}`
}

const pln = (v: number) => v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Segment tekstu: zwykły, pogrubiony albo „pole” (wartość wpisana w umowę, podkreślona). */
type Seg = { t: string; b?: boolean; f?: boolean }
type Block =
  | { kind: 'title'; lines: string[] }
  | { kind: 'para'; segs: Seg[]; align?: 'left' | 'center'; gap?: number }
  | { kind: 'heading'; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'signatures'; workerOnly?: boolean }
  | { kind: 'small'; text: string }

export function contractBlocks(d: ContractData): Block[] {
  const female = isFemale(d.worker.pesel)
  const who = `${d.worker.first_name} ${d.worker.last_name}`.trim()
  const rate =
    d.hourly_rate && d.hourly_rate > 0
      ? `Z tytułu wykonywanych czynności opisanych w §1 niniejszej umowy Zleceniobiorca otrzyma wynagrodzenie w wysokości ${pln(d.hourly_rate)} zł brutto za 1 godzinę wykonywania zlecenia, nie niższe niż minimalna stawka godzinowa wynikająca z ustawy z dnia 10 października 2002 r. o minimalnym wynagrodzeniu za pracę.`
      : 'Z tytułu wykonywanych czynności opisanych w §1 niniejszej umowy Zleceniobiorca otrzyma wynagrodzenie w wysokości minimalnej stawki godzinowej, zgodnie z ustawą z dnia 10 października 2002 roku o minimalnym wynagrodzeniu za pracę (Dz. U. 2002, nr 200, poz. 1679, z późn. zm.) za 1 godz.'
  const pay =
    d.payment === 'transfer'
      ? `Wynagrodzenie zostanie przekazane na rachunek bankowy wskazany przez Zleceniobiorcę w terminie ${d.payment_days} dni po przedłożeniu rachunku do umowy.`
      : `Wymieniona kwota zostanie zapłacona gotówką Zleceniobiorcy lub osobie upoważnionej przez Zleceniobiorcę w terminie ${d.payment_days} dni po przedłożeniu rachunku do umowy.`
  return [
    { kind: 'title', lines: ['Umowa zlecenie', `nr ${d.number}`] },
    {
      kind: 'para',
      align: 'center',
      segs: [{ t: 'Zawarta w dniu ' }, { t: d.contract_date, b: true }, { t: ' w miejscowości ' }, { t: d.place, b: true }, { t: ' pomiędzy' }],
    },
    {
      kind: 'para',
      segs: [
        { t: d.company.name, f: true },
        { t: ' z siedzibą ' },
        { t: d.company.address, f: true },
        ...(d.company.nip ? [{ t: ' NIP ' }, { t: d.company.nip, f: true }] : []),
        ...(d.company.representative ? [{ t: ' reprezentowaną przez ' }, { t: d.company.representative, f: true }] : []),
        { t: ' zwanym dalej ' },
        { t: 'Zleceniodawcą', b: true },
        { t: female ? ', a Panią ' : ', a Panem ' },
        { t: who, f: true },
        { t: female ? ' zamieszkałą ' : ' zamieszkałym ' },
        { t: d.worker.address || '……………………………………', f: true },
        { t: ' PESEL ' },
        { t: d.worker.pesel || '…………………', f: true },
        { t: female ? ' zwaną ' : ' zwanym ' },
        { t: 'Zleceniobiorcą', b: true },
        { t: '.' },
      ],
    },
    { kind: 'heading', text: '§1 - Przedmiot umowy' },
    { kind: 'para', segs: [{ t: 'Zleceniobiorca zobowiązuje się na zlecenie Zleceniodawcy do wykonania następujących czynności: ' }, { t: d.subject, f: true }] },
    { kind: 'heading', text: '§2 - Czas trwania umowy' },
    {
      kind: 'para',
      segs: d.end
        ? [{ t: 'Umowa niniejsza zostaje zawarta na czas od dnia ' }, { t: d.start, f: true }, { t: ' do dnia ' }, { t: d.end, f: true }, { t: '.' }]
        : [{ t: 'Umowa niniejsza zostaje zawarta na czas nieokreślony od dnia ' }, { t: d.start, f: true }, { t: '.' }],
    },
    { kind: 'heading', text: '§3 - Wynagrodzenie' },
    {
      kind: 'list',
      items: [
        rate,
        pay,
        'Zleceniodawca zastrzega sobie prawo dokonania stosownych potrąceń z wynagrodzenia na poczet zaliczki na podatek dochodowy i składek ZUS.',
        'Zleceniobiorca oświadcza, że w zakresie wykonywanej umowy zlecenie nie prowadzi działalności gospodarczej w rozumieniu art. 10 ust. 1 pkt 3 ustawy z 26 lipca 1991 r. o podatku dochodowym od osób fizycznych.',
      ],
    },
    { kind: 'heading', text: '§4 - Warunki wykonywania umowy' },
    {
      kind: 'list',
      items: [
        'Zleceniobiorca zobowiązuje się wykonywać powierzone czynności z należytą starannością i nie powierzać osobie trzeciej wykonania czynności będących przedmiotem niniejszej umowy bez uprzedniego zezwolenia Zleceniodawcy.',
        'Zleceniobiorca nie może bez uprzedniej pisemnej zgody Zleceniodawcy zmienić uzgodnionego sposobu wykonywania zlecenia.',
        'Zleceniobiorca zobowiązuje się udzielać Zleceniodawcy potrzebnych informacji o przebiegu wykonywania zlecenia.',
      ],
    },
    { kind: 'heading', text: '§5 - Odpowiedzialność Zleceniodawcy' },
    { kind: 'para', segs: [{ t: 'Odpowiedzialność wobec osób trzecich za wykonaną przez Zleceniobiorcę umowę zlecenia przechodzi na Zleceniodawcę z dniem wykonania umowy.' }] },
    { kind: 'heading', text: '§6 - Inne postanowienia' },
    {
      kind: 'list',
      items: [
        'W sprawach nieuregulowanych w niniejszej umowie mają zastosowanie przepisy kodeksu cywilnego.',
        'Ewentualne spory mogące wyniknąć z realizacji niniejszej umowy podlegają rozstrzygnięciu przez sąd powszechny miejscowo właściwy dla siedziby Zleceniodawcy.',
        'Wszelkie zmiany niniejszej umowy wymagają zachowania formy pisemnej pod rygorem nieważności.',
        'Umowę sporządzono w dwóch jednobrzmiących egzemplarzach po jednym dla każdej strony.',
      ],
    },
    { kind: 'signatures' },
    {
      kind: 'small',
      text: 'Wyrażam zgodę na przetwarzanie moich danych osobowych dla celów niezbędnych do zawarcia oraz realizacji niniejszej umowy, zgodnie z Rozporządzeniem Parlamentu Europejskiego i Rady (UE) 2016/679 z dnia 27 kwietnia 2016 r. w sprawie ochrony osób fizycznych w związku z przetwarzaniem danych osobowych i w sprawie swobodnego przepływu takich danych oraz uchylenia dyrektywy 95/46/WE (ogólne rozporządzenie o ochronie danych). Przyjmuję do wiadomości, że podanie tych danych jest dobrowolne, ale niezbędne do zawarcia i realizacji umowy.',
    },
    { kind: 'signatures', workerOnly: true },
  ]
}

const A4: [number, number] = [595.28, 841.89]
const M = { x: 48, top: 40, bottom: 36 }
const INK = rgb(0.1, 0.1, 0.1)
const MUTED = rgb(0.35, 0.35, 0.35)

interface Fonts {
  regular: PDFFont
  bold: PDFFont
}

type Word = { t: string; font: PDFFont; field: boolean; space: boolean }

/** Dzieli segmenty na słowa (z informacją o spacji przed słowem), żeby zawijać tekst z pogrubieniami. */
function words(segs: Seg[], f: Fonts): Word[] {
  const out: Word[] = []
  let pendingSpace = false
  for (const s of segs) {
    const parts = s.t.split(/(\s+)/)
    for (const p of parts) {
      if (!p) continue
      if (/^\s+$/.test(p)) {
        pendingSpace = true
        continue
      }
      out.push({ t: p, font: s.b ? f.bold : f.regular, field: !!s.f, space: pendingSpace && out.length > 0 })
      pendingSpace = false
    }
  }
  return out
}

function wrap(ws: Word[], size: number, width: number) {
  const lines: Word[][] = []
  let line: Word[] = []
  let w = 0
  for (const word of ws) {
    const ww = word.font.widthOfTextAtSize(word.t, size)
    const sp = word.space ? word.font.widthOfTextAtSize(' ', size) : 0
    if (line.length && w + sp + ww > width) {
      lines.push(line)
      line = [{ ...word, space: false }]
      w = ww
    } else {
      line.push(word)
      w += (line.length > 1 ? sp : 0) + ww
    }
  }
  if (line.length) lines.push(line)
  return lines
}

function lineWidth(line: Word[], size: number) {
  return line.reduce((s, w, i) => s + (i && w.space ? w.font.widthOfTextAtSize(' ', size) : 0) + w.font.widthOfTextAtSize(w.t, size), 0)
}

/** Rysuje (albo tylko mierzy, gdy page = null) całą umowę; zwraca wysokość, jaką zajęła. */
function layout(page: PDFPage | null, blocks: Block[], d: ContractData, f: Fonts, size: number): number {
  const W = A4[0] - 2 * M.x
  const lh = size * 1.3
  let y = A4[1] - M.top

  const header = (yy: number) => {
    // nagłówek z danymi firmy, prawa strona, jak na wzorze
    const lines = [d.company.name, d.company.address, d.company.nip ? `NIP: ${d.company.nip}` : ''].filter(Boolean)
    const hs = Math.max(7, size - 1)
    page?.drawLine({ start: { x: M.x, y: yy }, end: { x: A4[0] - M.x, y: yy }, thickness: 0.6, color: MUTED })
    let ly = yy - hs * 1.4
    lines.forEach((t, i) => {
      const font = i === 0 ? f.bold : f.regular
      page?.drawText(t, { x: A4[0] - M.x - font.widthOfTextAtSize(t, hs), y: ly, size: hs, font, color: INK })
      ly -= hs * 1.25
    })
    page?.drawLine({ start: { x: M.x, y: ly + hs * 0.3 }, end: { x: A4[0] - M.x, y: ly + hs * 0.3 }, thickness: 0.6, color: MUTED })
    return ly - hs * 0.6
  }

  const drawLines = (lines: Word[][], x0: number, width: number, align: 'left' | 'center', sz: number, l: number) => {
    for (const line of lines) {
      let x = align === 'center' ? x0 + (width - lineWidth(line, sz)) / 2 : x0
      for (let i = 0; i < line.length; i++) {
        const w = line[i]
        if (i && w.space) x += w.font.widthOfTextAtSize(' ', sz)
        const ww = w.font.widthOfTextAtSize(w.t, sz)
        page?.drawText(w.t, { x, y: y - sz, size: sz, font: w.font, color: INK })
        if (w.field) {
          // podkreślenie pola (także spacji między słowami jednego pola)
          const next = line[i + 1]
          const tail = next && next.field && next.space ? w.font.widthOfTextAtSize(' ', sz) : 0
          page?.drawLine({ start: { x, y: y - sz - 1.6 }, end: { x: x + ww + tail, y: y - sz - 1.6 }, thickness: 0.4, color: MUTED })
        }
        x += ww
      }
      y -= l
    }
  }

  y = header(y)
  y -= size * 1.2
  for (const b of blocks) {
    if (b.kind === 'title') {
      const ts = size + 5
      for (const t of b.lines) {
        page?.drawText(t, { x: (A4[0] - f.regular.widthOfTextAtSize(t, ts)) / 2, y: y - ts, size: ts, font: f.regular, color: INK })
        y -= ts * 1.25
      }
      y -= size * 0.8
    } else if (b.kind === 'para') {
      drawLines(wrap(words(b.segs, f), size, W), M.x, W, b.align ?? 'left', size, lh)
      y -= size * 0.45
    } else if (b.kind === 'heading') {
      y -= size * 0.35
      page?.drawText(b.text, { x: (A4[0] - f.bold.widthOfTextAtSize(b.text, size)) / 2, y: y - size, size, font: f.bold, color: INK })
      y -= lh + size * 0.2
    } else if (b.kind === 'list') {
      const ind = size * 1.8
      b.items.forEach((it, i) => {
        page?.drawText(`${i + 1}.`, { x: M.x + size * 0.4, y: y - size, size, font: f.regular, color: INK })
        drawLines(wrap(words([{ t: it }], f), size, W - ind), M.x + ind, W - ind, 'left', size, lh)
      })
      y -= size * 0.45
    } else if (b.kind === 'small') {
      const ss = Math.max(6.5, size - 1.5)
      drawLines(wrap(words([{ t: b.text }], f), ss, W), M.x, W, 'left', ss, ss * 1.28)
      y -= size * 0.3
    } else if (b.kind === 'signatures') {
      const sw = 200
      y -= b.workerOnly ? size * 2.6 : size * 3.6
      const ss = Math.max(6, size - 2.5)
      const left = 'Podpis Zleceniobiorcy'
      const right = ['Podpis Zleceniodawcy lub osoby reprezentującej Zleceniodawcę', 'albo osoby upoważnionej do składania oświadczeń', 'w imieniu Zleceniodawcy']
      page?.drawLine({ start: { x: M.x, y }, end: { x: M.x + sw, y }, thickness: 0.6, color: INK })
      page?.drawText(left, { x: M.x + (sw - f.regular.widthOfTextAtSize(left, ss)) / 2, y: y - ss - 2, size: ss, font: f.regular, color: MUTED })
      if (b.workerOnly) {
        y -= ss * 1.2 + size * 0.4
        continue
      }
      page?.drawLine({ start: { x: A4[0] - M.x - sw, y }, end: { x: A4[0] - M.x, y }, thickness: 0.6, color: INK })
      right.forEach((t, i) =>
        page?.drawText(t, { x: A4[0] - M.x - sw + (sw - f.regular.widthOfTextAtSize(t, ss)) / 2, y: y - ss - 2 - i * ss * 1.2, size: ss, font: f.regular, color: MUTED }),
      )
      y -= ss * 1.2 * right.length + size * 0.9
    }
  }
  return A4[1] - y
}

/** Buduje PDF umowy (jedna strona). Czcionki: TTF z polskimi znakami (np. Liberation Sans). */
export async function buildContractPdf(d: ContractData, fontBytes: { regular: Uint8Array; bold: Uint8Array }) {
  const fontkit = (await import('@pdf-lib/fontkit')).default
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const f: Fonts = { regular: await doc.embedFont(fontBytes.regular, { subset: true }), bold: await doc.embedFont(fontBytes.bold, { subset: true }) }
  doc.setTitle(`Umowa zlecenie nr ${d.number}`)
  doc.setAuthor(d.company.name)
  doc.setCreator('MiSKA – Moja Interaktywna Super Księgowa AI')
  const blocks = contractBlocks(d)
  const avail = A4[1] - M.bottom
  let size = 10
  while (size > 7 && layout(null, blocks, d, f, size) > avail) size -= 0.25
  const page = doc.addPage(A4)
  layout(page, blocks, d, f, size)
  return { bytes: await doc.save(), fontSize: size, pages: doc.getPageCount() }
}
