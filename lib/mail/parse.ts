import type { MailAddress, MailAttachmentInfo } from './types'

type PmAddress = { name?: string; address?: string; group?: PmAddress[] }

/** Adresy z postal-mime (także grupy) → płaska lista. */
export function flatAddresses(list: PmAddress[] | PmAddress | null | undefined): MailAddress[] {
  const arr = Array.isArray(list) ? list : list ? [list] : []
  const out: MailAddress[] = []
  for (const a of arr) {
    if (a.group) out.push(...flatAddresses(a.group))
    else if (a.address) out.push({ name: a.name || null, address: a.address })
  }
  return out
}

export interface ParsedMail {
  from: MailAddress | null
  to: MailAddress[]
  cc: MailAddress[]
  bcc: MailAddress[]
  replyTo: MailAddress[]
  subject: string
  date: string | null
  messageId: string | null
  references: string[]
  html: string | null
  text: string | null
  attachments: (MailAttachmentInfo & { content: Uint8Array })[]
}

/** Pełna treść wiadomości (RFC 822) → pola do wyświetlenia i załączniki. */
export async function parseRawMail(source: Uint8Array): Promise<ParsedMail> {
  const { default: PostalMime } = await import('postal-mime')
  const m = await PostalMime.parse(source, { attachmentEncoding: 'arraybuffer' })
  const refs = [m.inReplyTo, m.references].filter(Boolean).join(' ')
  return {
    from: flatAddresses(m.from as PmAddress)[0] ?? null,
    to: flatAddresses(m.to as PmAddress[]),
    cc: flatAddresses(m.cc as PmAddress[]),
    bcc: flatAddresses(m.bcc as PmAddress[]),
    replyTo: flatAddresses(m.replyTo as PmAddress[]),
    subject: m.subject ?? '',
    date: m.date ? (Number.isNaN(Date.parse(m.date)) ? null : new Date(m.date).toISOString()) : null,
    messageId: m.messageId ?? null,
    references: Array.from(new Set(refs.match(/<[^>]+>/g) ?? [])),
    html: m.html ?? null,
    text: m.text ?? null,
    // obraz osadzony w treści (cid:) = inline; PDF czy dokument wysłany „inline” to zwykły plik (dawniej znikał z listy)
    attachments: (m.attachments ?? []).map((a, i) => {
      const content =
        a.content instanceof Uint8Array
          ? a.content
          : typeof a.content === 'string'
            ? new TextEncoder().encode(a.content)
            : new Uint8Array(a.content)
      return {
        id: String(i),
        filename: a.filename || `attachment-${i + 1}`,
        contentType: a.mimeType || 'application/octet-stream',
        size: content.byteLength,
        inline:
          !!a.contentId &&
          /^image\//i.test(a.mimeType || '') &&
          (m.html ?? '').toLowerCase().includes(`cid:${a.contentId.replace(/^<|>$/g, '').toLowerCase()}`),
        contentId: a.contentId ? a.contentId.replace(/^<|>$/g, '') : null,
        content,
      }
    }),
  }
}

/** Adresy wpisane przez użytkownika: „Jan <jan@x.pl>, ola@y.pl” → lista; błędny adres = wyjątek z tym adresem. */
export function parseRecipientList(raw: unknown): { list: MailAddress[]; bad: string | null } {
  const text = typeof raw === 'string' ? raw : Array.isArray(raw) ? raw.join(',') : ''
  const parts = text
    .split(/[,;\n]+/)
    .map(s => s.trim())
    .filter(Boolean)
  const list: MailAddress[] = []
  for (const p of parts.slice(0, 100)) {
    const m = p.match(/^(?:"?([^"<]*?)"?\s*)?<([^>]+)>$/)
    const address = (m ? m[2] : p).trim()
    if (!/^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]{2,}$/.test(address)) return { list, bad: p }
    list.push({ name: m?.[1]?.trim() || null, address })
  }
  return { list, bad: null }
}

export const formatAddress = (a: MailAddress) => (a.name ? `"${a.name.replace(/"/g, "'")}" <${a.address}>` : a.address)

/** Obrazy osadzone w treści (cid:) → data: (podgląd w izolowanej ramce nie pobiera plików z aplikacji). Razem do ~3 MB. */
export function inlineCidImages(
  html: string | null,
  parts: { contentId?: string | null; contentType: string; content: Uint8Array }[],
): string | null {
  if (!html || !/cid:/i.test(html)) return html
  let budget = 3 * 1024 * 1024
  const map = new Map<string, string>()
  for (const p of parts) {
    if (!p.contentId || !/^image\//i.test(p.contentType) || p.content.byteLength > budget) continue
    budget -= p.content.byteLength
    map.set(p.contentId.toLowerCase(), `data:${p.contentType};base64,${Buffer.from(p.content).toString('base64')}`)
  }
  return html.replace(/cid:([^"'\s)>]+)/gi, (all, id: string) => map.get(id.replace(/^<|>$/g, '').toLowerCase()) ?? all)
}
