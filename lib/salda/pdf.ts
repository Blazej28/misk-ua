import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import type { SettlementItem } from '@/lib/gl/settlements'
import { round2 } from '@/lib/utils'
import { balanceSentence, plDay, REPLY_DAYS, stampLines, zl } from './core'

/**
 * Pisma A4: prośba o potwierdzenie salda (z odcinkiem zwrotnym) i odpowiedź na prośbę kontrahenta
 * z pieczątką weryfikacji w MiSK. Czcionki z lib/hr/contracts/fonts (polskie znaki).
 */

const A4: [number, number] = [595.28, 841.89]
const M = 56
const W = A4[0] - 2 * M
const INK = rgb(0.08, 0.08, 0.1)
const GREY = rgb(0.42, 0.45, 0.5)
const LINE = rgb(0.78, 0.8, 0.84)
const GREEN = rgb(0.03, 0.45, 0.32)
const RED = rgb(0.72, 0.11, 0.11)

export interface Party {
  name: string
  nip: string | null
  address: string | null
}
export interface BalanceLetter {
  direction: 'out' | 'in'
  number: string
  from: Party
  to: Party
  place: string
  date: string
  onDate: string
  receivable: number
  payable: number
  items: Pick<SettlementItem, 'doc' | 'docDate' | 'dueDate' | 'direction' | 'original' | 'remaining'>[]
  source: 'ksiegi' | 'faktury'
  /** saldo z prośby kontrahenta (nasz znak) – tylko w odpowiedzi */
  theirNet?: number | null
  agreed?: boolean
  note?: string | null
  verifiedBy: string
  stampPng?: { bytes: Uint8Array; widthMm: number } | null
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = []
  let line = ''
  for (const word of text.split(/[ \t\r\n]+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word
    if (font.widthOfTextAtSize(next, size) <= width) {
      line = next
      continue
    }
    if (line) out.push(line)
    let w = word
    while (w.length > 1 && font.widthOfTextAtSize(w, size) > width) {
      let n = w.length - 1
      while (n > 1 && font.widthOfTextAtSize(w.slice(0, n), size) > width) n--
      out.push(w.slice(0, n))
      w = w.slice(n)
    }
    line = w
  }
  if (line) out.push(line)
  return out
}

export async function balancePdf(
  l: BalanceLetter,
  fonts: { regular: Uint8Array; bold: Uint8Array },
): Promise<Uint8Array> {
  const fontkit = (await import('@pdf-lib/fontkit')).default
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  const regular = await pdf.embedFont(fonts.regular, { subset: true })
  const bold = await pdf.embedFont(fonts.bold, { subset: true })
  // Znak spoza czcionki (np. emoji w nazwie) nie może przerwać tworzenia pisma
  const chars = new Set(regular.getCharacterSet())
  const safe = (s: string) => [...s].filter(c => chars.has(c.codePointAt(0)!)).join('')
  pdf.setTitle(
    `${l.direction === 'out' ? 'Звірка розрахунків' : 'Відповідь на запит про звірку розрахунків'} ${l.number}`,
  )
  let page: PDFPage = pdf.addPage(A4)
  let y = A4[1] - M
  const ensure = (h: number) => {
    if (y - h < M) {
      page = pdf.addPage(A4)
      y = A4[1] - M
    }
  }
  type Opt = { x?: number; w?: number; font?: PDFFont; size?: number; align?: 'right' | 'center'; color?: typeof INK }
  const text = (raw: string, o: Opt = {}) => {
    const font = o.font ?? regular
    const size = o.size ?? 10
    const x0 = o.x ?? M
    const w = o.w ?? W - (x0 - M)
    for (const t of wrap(safe(raw), font, size, w)) {
      ensure(size * 1.45)
      const lw = font.widthOfTextAtSize(t, size)
      const x = o.align === 'right' ? x0 + w - lw : o.align === 'center' ? x0 + (w - lw) / 2 : x0
      page.drawText(t, { x, y: y - size, size, font, color: o.color ?? INK })
      y -= size * 1.45
    }
  }
  const party = (p: Party, x: number, w: number) => {
    text(p.name, { x, w, font: bold })
    if (p.address) text(p.address, { x, w })
    if (p.nip) text(`Код ${p.nip}`, { x, w })
  }
  const cols = [
    { t: 'Документ', x: 0, w: 165 },
    { t: 'Дата', x: 170, w: 60 },
    { t: 'Строк', x: 235, w: 60 },
    { t: 'Сума документа', x: 300, w: 90, r: true },
    { t: 'Залишок', x: 395, w: W - 395, r: true },
  ]
  const row = (cells: string[], font = regular, color = INK) => {
    ensure(16)
    cols.forEach((c, i) => {
      let s = safe(cells[i] ?? '')
      while (s.length > 1 && font.widthOfTextAtSize(s, 9) > c.w) s = s.slice(0, -1)
      const x = M + c.x + (c.r ? c.w - font.widthOfTextAtSize(s, 9) : 0)
      page.drawText(s, { x, y: y - 11, size: 9, font, color })
    })
    page.drawLine({ start: { x: M, y: y - 16 }, end: { x: M + W, y: y - 16 }, thickness: 0.5, color: LINE })
    y -= 16
  }
  const table = (title: string, dir: 1 | -1) => {
    const its = l.items.filter(i => i.direction === dir)
    if (!its.length) return
    y -= 6
    ensure(60)
    text(title, { font: bold })
    y -= 2
    row(
      cols.map(c => c.t),
      bold,
      GREY,
    )
    for (const i of its)
      row([i.doc || 'переплата / аванс', plDay(i.docDate), plDay(i.dueDate), zl(i.original), zl(i.remaining)])
    row(['Разом', '', '', '', zl(round2(its.reduce((s, i) => s + i.remaining, 0)))], bold)
  }

  const net = round2(l.receivable - l.payable)
  const basis = l.source === 'ksiegi' ? 'даними бухгалтерського обліку' : 'обліком рахунків і оплат'
  text(`${l.place ? `${l.place}, ` : ''}${plDay(l.date)}`, { align: 'right' })
  y -= 4
  party(l.from, M, W * 0.55)
  y -= 14
  party(l.to, M + W * 0.55, W * 0.45)
  y -= 20
  text(
    l.direction === 'out'
      ? `Звірка розрахунків № ${l.number}`
      : `Відповідь на запит про звірку розрахунків № ${l.number}`,
    {
      font: bold,
      size: 14,
      align: 'center',
    },
  )
  y -= 10

  if (l.direction === 'out') {
    text(
      l.source === 'ksiegi'
        ? `У зв’язку з інвентаризацією розрахунків (ст. 10 Закону України «Про бухгалтерський облік та фінансову звітність в Україні») просимо підтвердити сальдо станом на ${plDay(l.onDate)}.`
        : `Просимо підтвердити сальдо взаємних розрахунків станом на ${plDay(l.onDate)}.`,
    )
    text(`За ${l.source === 'ksiegi' ? 'нашими' : 'нашим'} ${basis} ${balanceSentence(net)}.`, { font: bold })
  } else {
    text(`У відповідь на ваш запит ми перевірили сальдо наших розрахунків станом на ${plDay(l.onDate)} за ${basis}.`)
    y -= 4
    if (l.agreed) text(`Підтверджуємо сальдо: ${balanceSentence(net)}.`, { font: bold })
    else {
      text('Не підтверджуємо сальдо, вказане у вашому листі.', { font: bold })
      text(`За вашим листом ${balanceSentence(l.theirNet ?? 0)}.`)
      text(`За нашими записами ${balanceSentence(net)}.`)
      text(`Різниця: ${zl((l.theirNet ?? 0) - net)}. Просимо зв’язатися з нами, щоб її з’ясувати.`)
    }
  }
  table('Наша дебіторська заборгованість (ви винні нам)', 1)
  table('Наша кредиторська заборгованість (ми винні вам)', -1)
  if (l.note) {
    y -= 8
    text(`Примітки: ${l.note}`)
  }
  if (l.direction === 'out') {
    y -= 8
    text(
      `Просимо надіслати підписаний талон протягом ${REPLY_DAYS} днів після отримання листа. Якщо сальдо не збігається, вкажіть суму за вашими записами та причину різниці.`,
    )
  }

  // Pieczątka weryfikacji (odpowiedź) i podpis / pieczątka firmy – razem na jednej stronie
  ensure(118)
  y -= 16
  const top = y
  if (l.direction === 'in') {
    const s = stampLines({
      agreed: !!l.agreed,
      net,
      onDate: l.onDate,
      verifiedAt: l.date,
      by: l.verifiedBy,
      number: l.number,
    })
    const color = l.agreed ? GREEN : RED
    const bw = 262
    const inner = bw - 24
    const result = wrap(s.result, bold, 11, inner)
    const rows = s.rows.flatMap(r => wrap(safe(r), regular, 8.5, inner))
    const h = 34 + result.length * 14 + rows.length * 12
    page.drawRectangle({ x: M, y: top - h, width: bw, height: h, borderColor: color, borderWidth: 1.8 })
    page.drawRectangle({ x: M + 4, y: top - h + 4, width: bw - 8, height: h - 8, borderColor: color, borderWidth: 0.6 })
    let sy = top - 20
    const center = (t: string, font: PDFFont, size: number) =>
      page.drawText(t, { x: M + (bw - font.widthOfTextAtSize(t, size)) / 2, y: sy, size, font, color })
    center(s.head, bold, 9)
    sy -= 17
    for (const t of result) {
      center(t, bold, 11)
      sy -= 14
    }
    for (const t of rows) {
      center(t, regular, 8.5)
      sy -= 12
    }
    y = top - h
  }
  const sx = M + W - 180
  let bottom = top - 62
  if (l.stampPng) {
    const img = await pdf.embedPng(l.stampPng.bytes)
    const w = Math.min(170, (l.stampPng.widthMm * 72) / 25.4)
    const k = Math.min(w / img.width, 84 / img.height)
    const [iw, ih] = [img.width * k, img.height * k]
    page.drawImage(img, { x: sx + (180 - iw) / 2, y: top - ih, width: iw, height: ih })
    bottom = Math.min(bottom, top - ih - 4)
  }
  page.drawLine({ start: { x: sx, y: bottom }, end: { x: sx + 180, y: bottom }, thickness: 0.6, color: GREY })
  const cap = l.stampPng ? safe(l.from.name).slice(0, 44) : 'підпис і печатка'
  page.drawText(cap, {
    x: sx + Math.max(0, (180 - regular.widthOfTextAtSize(cap, 8)) / 2),
    y: bottom - 11,
    size: 8,
    font: regular,
    color: GREY,
  })
  y = Math.min(y, bottom - 14)

  if (l.direction === 'out') {
    ensure(190)
    y -= 14
    page.drawLine({ start: { x: M, y }, end: { x: M + W, y }, thickness: 0.8, color: GREY, dashArray: [4, 3] })
    y -= 10
    text(`Зворотний талон для: ${l.from.name}`, { font: bold })
    text(`Лист № ${l.number}, сальдо станом на ${plDay(l.onDate)}`)
    y -= 6
    const box = (t: string) => {
      ensure(30)
      page.drawRectangle({ x: M, y: y - 11, width: 9, height: 9, borderColor: INK, borderWidth: 0.8 })
      text(t, { x: M + 16 })
      y -= 5
    }
    // Odcinek podpisuje kontrahent, więc kierunek salda jest z jego strony
    box(
      Math.abs(net) < 0.005
        ? 'Підтверджуємо сальдо: 0,00 грн.'
        : `Підтверджуємо сальдо: ${zl(net)} ${net > 0 ? 'на вашу користь (наш борг)' : 'на нашу користь (ваш борг)'}.`,
    )
    box('Не підтверджуємо сальдо. За нашими записами воно становить ………………………… грн.')
    text('Причина різниці: ………………………………………………………………………………………', { x: M + 16 })
    y -= 34
    const sig = (x: number, t: string) => {
      page.drawLine({ start: { x, y }, end: { x: x + 180, y }, thickness: 0.6, color: GREY })
      page.drawText(t, {
        x: x + (180 - regular.widthOfTextAtSize(t, 8)) / 2,
        y: y - 11,
        size: 8,
        font: regular,
        color: GREY,
      })
    }
    sig(M, 'дата')
    sig(sx, 'підпис уповноваженої особи і печатка')
  }
  return pdf.save()
}
