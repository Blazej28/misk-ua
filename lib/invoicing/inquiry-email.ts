/**
 * Cały e-mail jako załącznik zapytania ofertowego: Outlook (.msg), .eml albo winmail.dat (TNEF).
 * Wyciąga nagłówki (od kogo, temat, data), treść i załączniki (PDF, Excel, Word, zdjęcia…),
 * które dalej idą do AI tak, jakby użytkownik dodał je osobno. Zagnieżdżone e-maile
 * (np. przekazane „FW:” jako załącznik) są rozpakowywane do głębokości 3.
 */

import { isTnef, parseTnef, tnefFileMime } from '@/lib/files/tnef'

export const MSG_MIME = 'application/vnd.ms-outlook'
export const EML_MIME = 'message/rfc822'
/** winmail.dat z Outlooka (TNEF): temat, treść i wszystkie załączniki w jednym pliku */
export const TNEF_MIME = 'application/ms-tnef'

export interface EmailFile {
  bytes: Uint8Array
  mime: string
  name?: string | null
}

export interface ExpandedEmail {
  /** Nagłówki i treść e-maila (z zagnieżdżonymi e-mailami) do przekazania modelowi */
  text: string
  /** Załączniki obsługiwanego typu (już bez e-maili, te są rozpakowane) */
  attachments: EmailFile[]
  /** Nazwy załączników pominiętych (nieobsługiwany typ, logo ze stopki) */
  skipped: string[]
}

const MAX_DEPTH = 3
/** Małe obrazki osadzone w treści to zwykle logo i ikony ze stopki */
const MIN_INLINE_IMAGE = 15 * 1024

export const htmlToText = (html: string) =>
  html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>|<\/p>|<\/tr>|<\/div>|<\/li>|<\/h\d>/gi, '\n')
    .replace(/<\/t[dh]>/gi, '\t')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

const toBytes = (c: ArrayBuffer | Uint8Array | string): Uint8Array =>
  typeof c === 'string' ? new TextEncoder().encode(c) : c instanceof Uint8Array ? c : new Uint8Array(c)

const header = (h: { from?: string | null; to?: string | null; date?: string | null; subject?: string | null }) =>
  [h.from && `Od: ${h.from}`, h.to && `Do: ${h.to}`, h.date && `Data: ${h.date}`, h.subject && `Temat: ${h.subject}`]
    .filter(Boolean)
    .join('\n')

const isEmail = (mime: string | null, name: string) =>
  mime === MSG_MIME || mime === EML_MIME || mime === TNEF_MIME || /\.(msg|eml)$/i.test(name)

type Resolve = (mime: string | null | undefined, name: string) => string | null

interface Collector {
  resolve: Resolve
  parts: string[]
  attachments: EmailFile[]
  skipped: string[]
}

function addAttachment(
  c: Collector,
  depth: number,
  name: string,
  mimeIn: string | null,
  bytes: Uint8Array,
  inline: boolean,
): Promise<void> | void {
  const mime = c.resolve(mimeIn, name)
  if (isEmail(mime, name) || isTnef(bytes))
    return expandInto(
      c,
      {
        bytes,
        mime: isTnef(bytes) ? TNEF_MIME : (mime ?? (name.toLowerCase().endsWith('.msg') ? MSG_MIME : EML_MIME)),
        name,
      },
      depth + 1,
    )
  if (!mime) {
    c.skipped.push(name)
    return
  }
  if (inline && mime.startsWith('image/') && bytes.length < MIN_INLINE_IMAGE) return
  c.attachments.push({ bytes, mime, name })
}

async function expandInto(c: Collector, f: EmailFile, depth: number): Promise<void> {
  if (depth > MAX_DEPTH) {
    c.skipped.push(f.name ?? 'e-mail')
    return
  }
  const label = f.name ? `„${f.name}”` : 'e-mail'
  if (f.mime === TNEF_MIME || isTnef(f.bytes)) {
    const t = parseTnef(f.bytes)
    if (!t) throw new Error('to nie jest plik winmail.dat z Outlooka')
    c.parts.push(
      [`E-MAIL ${label} (Outlook winmail.dat):`, header({ subject: t.subject }), t.body ?? '']
        .filter(Boolean)
        .join('\n'),
    )
    for (const a of t.files) await addAttachment(c, depth, a.name, tnefFileMime(a), a.bytes, a.inline)
    return
  }
  const msg = f.mime === MSG_MIME || /\.msg$/i.test(f.name ?? '')
  if (msg) {
    const { default: MsgReader } = await import('@kenjiuno/msgreader')
    const buf = f.bytes.buffer.slice(f.bytes.byteOffset, f.bytes.byteOffset + f.bytes.byteLength) as ArrayBuffer
    const reader = new MsgReader(buf)
    const data = reader.getFileData()
    if (data.error) throw new Error(data.error)
    const to = (data.recipients ?? [])
      .map(r => [r.name, r.email && r.email !== r.name ? `<${r.email}>` : ''].filter(Boolean).join(' '))
      .filter(Boolean)
      .join(', ')
    const html = data.bodyHtml ?? (data.html ? new TextDecoder().decode(data.html) : '')
    const body = (data.body ?? '').trim() || (html ? htmlToText(html) : '')
    c.parts.push(
      [
        `E-MAIL ${label}:`,
        header({
          from: [data.senderName, data.senderEmail ? `<${data.senderEmail}>` : ''].filter(Boolean).join(' '),
          to,
          date: data.messageDeliveryTime ?? data.clientSubmitTime ?? data.creationTime ?? null,
          subject: data.subject,
        }),
        body,
      ]
        .filter(Boolean)
        .join('\n'),
    )
    for (const a of data.attachments ?? []) {
      const name = a.fileName ?? a.fileNameShort ?? a.name ?? 'załącznik'
      if (a.innerMsgContent) {
        // Przekazany e-mail jako załącznik: getAttachment zwraca go jako osobny plik .msg
        const inner = reader.getAttachment(a)
        await expandInto(c, { bytes: inner.content, mime: MSG_MIME, name: inner.fileName || `${name}.msg` }, depth + 1)
        continue
      }
      if (a.attachmentHidden && !/\.(pdf|xlsx|docx)$/i.test(name)) continue
      const att = reader.getAttachment(a)
      if (!att?.content?.length) continue
      await addAttachment(c, depth, att.fileName || name, a.attachMimeTag ?? null, att.content, !!a.pidContentId)
    }
    return
  }

  const { default: PostalMime } = await import('postal-mime')
  const email = await PostalMime.parse(f.bytes, { attachmentEncoding: 'arraybuffer', rfc822Attachments: true })
  const addr = (a?: { name?: string; address?: string } | null) =>
    a ? [a.name, a.address ? `<${a.address}>` : ''].filter(Boolean).join(' ') : ''
  const body = (email.text ?? '').trim() || (email.html ? htmlToText(email.html) : '')
  c.parts.push(
    [
      `E-MAIL ${label}:`,
      header({
        from: addr(email.from as { name?: string; address?: string } | undefined),
        to: (email.to ?? []).map(t => addr(t as { name?: string; address?: string })).join(', '),
        date: email.date ?? null,
        subject: email.subject ?? null,
      }),
      body,
    ]
      .filter(Boolean)
      .join('\n'),
  )
  for (const a of email.attachments) {
    const name = a.filename ?? (a.mimeType === EML_MIME ? 'wiadomosc.eml' : 'załącznik')
    await addAttachment(c, depth, name, a.mimeType, toBytes(a.content), a.disposition === 'inline' || !!a.related)
  }
}

/** Rozpakowuje e-mail (.msg / .eml / winmail.dat). Rzuca, gdy plik jest uszkodzony. */
export async function expandEmailFile(f: EmailFile, resolve: Resolve): Promise<ExpandedEmail> {
  const c: Collector = { resolve, parts: [], attachments: [], skipped: [] }
  await expandInto(c, f, 0)
  return { text: c.parts.join('\n\n---\n\n'), attachments: c.attachments, skipped: c.skipped }
}

export const isEmailFile = (f: { mime: string; name?: string | null }) => isEmail(f.mime, f.name ?? '')
