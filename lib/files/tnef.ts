/**
 * winmail.dat (TNEF – Transport Neutral Encapsulation Format): Outlook/Exchange wysyła tak maile w formacie RTF.
 * Odbiorca spoza Outlooka (Gmail, MiSK) zamiast PDF-ów widzi jeden plik „winmail.dat”, w którym siedzą
 * temat, treść i wszystkie załączniki. Tu je wyciągamy – bez zależności, działa w przeglądarce i na serwerze.
 *
 * Format: podpis 0x223E9F78, klucz (2 B), potem atrybuty: poziom (1 B: 1 = wiadomość, 2 = załącznik),
 * id (4 B), długość (4 B), dane, suma kontrolna (2 B). Załącznik zaczyna się od attAttachRendData; nazwa
 * z attAttachTitle (8.3) albo z właściwości MAPI PR_ATTACH_LONG_FILENAME, treść z attAttachData albo
 * PR_ATTACH_DATA_OBJ. Wiadomość osadzona (załączony mail Outlooka) to zagnieżdżony TNEF – rozpakowujemy rekurencyjnie.
 */

export const TNEF_SIGNATURE = 0x223e9f78

const LVL_MESSAGE = 1
const LVL_ATTACHMENT = 2

const ATT_SUBJECT = 0x00018004
const ATT_BODY = 0x0002800c
const ATT_MSG_PROPS = 0x00069003
const ATT_ATTACH_REND_DATA = 0x00069002
const ATT_ATTACH_TITLE = 0x00018010
const ATT_ATTACH_DATA = 0x0006800f
const ATT_ATTACHMENT = 0x00069005
const ATT_OEM_CODEPAGE = 0x00069007

const PR_SUBJECT = 0x0037
const PR_BODY = 0x1000
const PR_BODY_HTML = 0x1013
const PR_ATTACH_DATA_OBJ = 0x3701
const PR_ATTACH_FILENAME = 0x3704
const PR_ATTACH_LONG_FILENAME = 0x3707
const PR_ATTACH_MIME_TAG = 0x370e
const PR_DISPLAY_NAME = 0x3001
const PR_ATTACH_CONTENT_ID = 0x3712
const PR_ATTACH_FLAGS = 0x3714
const PR_ATTACHMENT_HIDDEN = 0x7ffe

/** Najwyżej tyle plików i bajtów wyciągamy z jednego winmail.dat (ochrona przed „bombą”). */
const MAX_FILES = 50
const MAX_TOTAL_BYTES = 60 * 1024 * 1024
const MAX_DEPTH = 3

export interface TnefFile {
  name: string
  mime: string | null
  bytes: Uint8Array
  /** Obrazek osadzony w treści (logo ze stopki) – nie dokument */
  inline: boolean
}

export interface TnefContent {
  subject: string | null
  body: string | null
  files: TnefFile[]
}

/** Czy bajty to TNEF (winmail.dat) – po podpisie, nie po nazwie. */
export function isTnef(bytes: Uint8Array): boolean {
  return bytes.length >= 6 && readU32(bytes, 0) === TNEF_SIGNATURE
}

/** Nazwa albo typ wskazuje na winmail.dat (zanim pobierzemy treść). */
export function looksLikeTnefName(name: string | null | undefined, mime?: string | null): boolean {
  const m = String(mime ?? '')
    .toLowerCase()
    .split(';')[0]
    .trim()
  if (m === 'application/ms-tnef' || m === 'application/vnd.ms-tnef') return true
  return /(^|[\\/])(winmail|att\d+)\.dat$/i.test(String(name ?? '').trim())
}

function readU16(b: Uint8Array, o: number): number {
  return b[o] | (b[o + 1] << 8)
}
function readU32(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
}

function decodeText(b: Uint8Array, codepage: number | null): string {
  let end = b.length
  while (end > 0 && b[end - 1] === 0) end--
  const s = b.subarray(0, end)
  const label = codepage === 65001 ? 'utf-8' : codepage ? `windows-${codepage}` : 'windows-1252'
  try {
    return new TextDecoder(label).decode(s)
  } catch {
    return new TextDecoder('utf-8').decode(s)
  }
}
function decodeUnicode(b: Uint8Array): string {
  let end = b.length
  while (end > 1 && b[end - 1] === 0 && b[end - 2] === 0) end -= 2
  return new TextDecoder('utf-16le').decode(b.subarray(0, end))
}

type MapiValue = Uint8Array | number | boolean | string
type MapiProps = Map<number, { type: number; values: MapiValue[] }>

const FIXED_SIZE: Record<number, number> = {
  0x0001: 4, // PT_NULL
  0x0002: 4, // PT_SHORT (wyrównane do 4)
  0x0003: 4, // PT_LONG
  0x0004: 4, // PT_FLOAT
  0x0005: 8, // PT_DOUBLE
  0x0006: 8, // PT_CURRENCY
  0x0007: 8, // PT_APPTIME
  0x000a: 4, // PT_ERROR
  0x000b: 4, // PT_BOOLEAN
  0x0014: 8, // PT_I8
  0x0040: 8, // PT_SYSTIME
  0x0048: 16, // PT_CLSID
}
const VARIABLE = new Set([0x001e, 0x001f, 0x0102, 0x000d])

/** Właściwości MAPI (attMsgProps / attAttachment). Przy błędzie formatu – to, co udało się odczytać. */
function parseMapiProps(b: Uint8Array, codepage: number | null): MapiProps {
  const out: MapiProps = new Map()
  if (b.length < 4) return out
  const count = readU32(b, 0)
  let o = 4
  for (let i = 0; i < count && o + 4 <= b.length; i++) {
    const fullType = readU16(b, o)
    const id = readU16(b, o + 2)
    o += 4
    if (id >= 0x8000) {
      // właściwość nazwana: GUID + rodzaj + (id albo nazwa Unicode)
      if (o + 20 > b.length) break
      const kind = readU32(b, o + 16)
      o += 20
      if (kind === 0) o += 4
      else {
        const len = readU32(b, o)
        o += 4 + len + ((4 - (len % 4)) % 4)
      }
    }
    const multi = (fullType & 0x1000) !== 0
    const type = fullType & 0x0fff
    const values: MapiValue[] = []
    if (VARIABLE.has(type)) {
      if (o + 4 > b.length) break
      const n = readU32(b, o)
      o += 4
      for (let k = 0; k < n && o + 4 <= b.length; k++) {
        const len = readU32(b, o)
        o += 4
        if (len > b.length - o) return out
        const data = b.subarray(o, o + len)
        o += len + ((4 - (len % 4)) % 4)
        if (type === 0x001e) values.push(decodeText(data, codepage))
        else if (type === 0x001f) values.push(decodeUnicode(data))
        else values.push(data)
      }
    } else if (FIXED_SIZE[type] !== undefined) {
      const n = multi ? readU32(b, o) : 1
      if (multi) o += 4
      const size = FIXED_SIZE[type]
      for (let k = 0; k < n && o + size <= b.length; k++) {
        if (type === 0x000b) values.push(readU32(b, o) !== 0)
        else if (size === 4) values.push(readU32(b, o))
        else values.push(b.subarray(o, o + size))
        o += size
      }
    } else {
      break // nieznany typ – nie wiemy, ile bajtów pominąć
    }
    out.set(id, { type, values })
  }
  return out
}

function propString(p: MapiProps, id: number): string | null {
  const v = p.get(id)?.values[0]
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

/** Bezpieczna nazwa pliku (bez ścieżek i znaków sterujących). */
function cleanName(name: string, i: number): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: celowo usuwamy znaki sterujące z nazwy
  const n =
    name
      .replace(/[\u0000-\u001f]/g, '')
      .split(/[\\/]/)
      .pop()
      ?.trim() ?? ''
  return (n || `zalacznik-${i + 1}`).slice(0, 200)
}

interface RawAttachment {
  title: string | null
  data: Uint8Array | null
  props: MapiProps | null
}

/**
 * Rozpakowuje winmail.dat. Zwraca null, gdy to nie TNEF. Wiadomość osadzona (załączony mail) jest
 * rozpakowywana rekurencyjnie – jej pliki dochodzą do listy.
 */
export function parseTnef(bytes: Uint8Array, depth = 0): TnefContent | null {
  if (!isTnef(bytes)) return null
  let codepage: number | null = null
  let subject: string | null = null
  let body: string | null = null
  let msgProps: MapiProps | null = null
  const atts: RawAttachment[] = []
  let cur: RawAttachment | null = null
  let o = 6
  while (o + 9 <= bytes.length) {
    const level = bytes[o]
    const id = readU32(bytes, o + 1)
    const len = readU32(bytes, o + 5)
    o += 9
    if (len > bytes.length - o) break
    const data = bytes.subarray(o, o + len)
    o += len + 2 // + suma kontrolna
    if (level === LVL_MESSAGE) {
      if (id === ATT_OEM_CODEPAGE && data.length >= 4) codepage = readU32(data, 0)
      else if (id === ATT_SUBJECT) subject = decodeText(data, codepage)
      else if (id === ATT_BODY) body = decodeText(data, codepage)
      else if (id === ATT_MSG_PROPS) msgProps = parseMapiProps(data, codepage)
    } else if (level === LVL_ATTACHMENT) {
      if (id === ATT_ATTACH_REND_DATA) {
        cur = { title: null, data: null, props: null }
        atts.push(cur)
      } else if (cur) {
        if (id === ATT_ATTACH_TITLE) cur.title = decodeText(data, codepage)
        else if (id === ATT_ATTACH_DATA) cur.data = data
        else if (id === ATT_ATTACHMENT) cur.props = parseMapiProps(data, codepage)
      }
    }
  }
  if (msgProps) {
    subject = propString(msgProps, PR_SUBJECT) ?? subject
    body = propString(msgProps, PR_BODY) ?? body
    if (!body) {
      const html = msgProps.get(PR_BODY_HTML)?.values[0]
      if (html instanceof Uint8Array) body = htmlToText(decodeText(html, codepage))
      else if (typeof html === 'string') body = htmlToText(html)
    }
  }

  const files: TnefFile[] = []
  let total = 0
  for (let i = 0; i < atts.length && files.length < MAX_FILES; i++) {
    const a = atts[i]
    const p = a.props ?? new Map()
    let data = a.data
    const obj = p.get(PR_ATTACH_DATA_OBJ)
    if (obj && obj.values[0] instanceof Uint8Array) {
      const v = obj.values[0]
      // PT_OBJECT: 16 B identyfikatora interfejsu, potem treść (zwykle zagnieżdżony TNEF z wiadomością)
      const inner = obj.type === 0x000d ? v.subarray(16) : v
      if (isTnef(inner)) {
        if (depth < MAX_DEPTH) {
          const nested = parseTnef(inner, depth + 1)
          for (const f of nested?.files ?? []) {
            if (files.length >= MAX_FILES || total + f.bytes.length > MAX_TOTAL_BYTES) break
            files.push(f)
            total += f.bytes.length
          }
        }
        continue
      }
      if (!data || !data.length) data = inner
    }
    if (!data || !data.length) continue
    if (total + data.length > MAX_TOTAL_BYTES) break
    const name = cleanName(
      propString(p, PR_ATTACH_LONG_FILENAME) ??
        propString(p, PR_DISPLAY_NAME) ??
        propString(p, PR_ATTACH_FILENAME) ??
        a.title ??
        '',
      i,
    )
    const flags = p.get(PR_ATTACH_FLAGS)?.values[0]
    const hidden = p.get(PR_ATTACHMENT_HIDDEN)?.values[0] === true
    const inline =
      hidden ||
      (typeof flags === 'number' && (flags & 0x4) !== 0) ||
      (!!propString(p, PR_ATTACH_CONTENT_ID) && /^image\d*\.(png|jpe?g|gif)$/i.test(name))
    files.push({ name, mime: propString(p, PR_ATTACH_MIME_TAG), bytes: new Uint8Array(data), inline })
    total += data.length
  }
  return { subject: subject?.trim() || null, body: body?.trim() || null, files }
}

function htmlToText(html: string): string {
  return html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim()
}

/** Typ pliku z nazwy (gdy TNEF nie podał PR_ATTACH_MIME_TAG). */
export function tnefFileMime(f: Pick<TnefFile, 'name' | 'mime'>): string {
  const m = String(f.mime ?? '').toLowerCase()
  if (m && m !== 'application/octet-stream') return m
  const ext = f.name.toLowerCase().split('.').pop() ?? ''
  const map: Record<string, string> = {
    pdf: 'application/pdf',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    xml: 'application/xml',
    csv: 'text/csv',
    txt: 'text/plain',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    eml: 'message/rfc822',
    msg: 'application/vnd.ms-outlook',
    zip: 'application/zip',
  }
  return map[ext] ?? 'application/octet-stream'
}

/**
 * Przeglądarka: winmail.dat wśród wybranych plików zamienia na pliki ze środka (bez logo ze stopki).
 * Inne pliki zostają bez zmian. `unpacked` = ile plików wyjęto z winmail.dat (0 = nie było go).
 */
export async function expandTnefFiles(files: File[]): Promise<{ files: File[]; unpacked: number }> {
  const out: File[] = []
  let unpacked = 0
  for (const f of files) {
    if (!looksLikeTnefName(f.name, f.type) && !/\.dat$/i.test(f.name)) {
      out.push(f)
      continue
    }
    const t = parseTnef(new Uint8Array(await f.arrayBuffer()))
    if (!t) {
      out.push(f)
      continue
    }
    for (const a of t.files.filter(x => !x.inline)) {
      out.push(new File([a.bytes as BlobPart], a.name, { type: tnefFileMime(a) }))
      unpacked++
    }
  }
  return { files: out, unpacked }
}
