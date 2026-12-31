import type { MailAttachmentInfo } from './types'

/** Węzeł BODYSTRUCTURE (jak w imapflow, bez zależności od biblioteki – do testów). */
export interface StructNode {
  part?: string
  type: string
  parameters?: Record<string, string>
  id?: string
  encoding?: string
  size?: number
  disposition?: string
  dispositionParameters?: Record<string, string>
  childNodes?: StructNode[]
}

export interface PartRef extends MailAttachmentInfo {
  /** Numer części IMAP (BODY[1.2]). */
  part: string
}

export interface MailPlan {
  html: string | null
  text: string | null
  /** Pliki (bez obrazów osadzonych w treści – te wylicza `splitInline` po pobraniu HTML). */
  files: PartRef[]
  /** Obrazy z Content-ID, które mogą być osadzone w HTML (cid:). */
  cidImages: PartRef[]
}

/** Identyfikator załącznika oparty na numerze części – serwer pobiera wtedy tylko ten fragment wiadomości. */
export const partAttachmentId = (part: string) => `p${part}`
export const partFromAttachmentId = (id: string) => (/^p\d+(\.\d+)*$/.test(id) ? id.slice(1) : null)

const estimateSize = (n: StructNode) => {
  const s = n.size ?? 0
  return (n.encoding ?? '').toLowerCase() === 'base64' ? Math.round(s * 0.74) : s
}

const nameOf = (n: StructNode) => n.dispositionParameters?.filename || n.parameters?.name || null

const EXT: Record<string, string> = {
  'message/rfc822': 'eml',
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'text/calendar': 'ics',
  'application/ms-tnef': 'dat',
}

/**
 * Plan pobrania wiadomości z BODYSTRUCTURE: która część to treść HTML / tekst, a które to pliki.
 * Załączony mail (message/rfc822) to jeden plik .eml – nie wchodzimy do środka.
 * PDF czy dokument wysłany „inline” (Apple Mail, niektóre skanery) też jest plikiem – dawniej znikał z listy.
 */
export function planParts(root: StructNode): MailPlan {
  const plan: MailPlan = { html: null, text: null, files: [], cidImages: [] }
  let n = 0
  const walk = (node: StructNode, partFallback: string) => {
    const type = (node.type || 'application/octet-stream').toLowerCase()
    const part = node.part || partFallback
    if (type === 'message/rfc822' || !node.childNodes?.length) {
      const name = nameOf(node)
      const disp = (node.disposition || '').toLowerCase()
      const isBody = (type === 'text/html' || type === 'text/plain') && !name && disp !== 'attachment'
      if (isBody) {
        if (type === 'text/html' && !plan.html) return void (plan.html = part)
        if (type === 'text/plain' && !plan.text) return void (plan.text = part)
        return // druga wersja treści (np. w multipart/related) – pomijamy
      }
      n += 1
      const ext = EXT[type] ?? (type.split('/')[1] || 'bin').replace(/[^a-z0-9]/g, '').slice(0, 6)
      const ref: PartRef = {
        id: partAttachmentId(part),
        part,
        filename: name || (type === 'message/rfc822' ? `lyst-${n}.eml` : `vkladennia-${n}.${ext}`),
        contentType: type,
        size: estimateSize(node),
        inline: false,
        contentId: node.id ? node.id.replace(/^<|>$/g, '') : null,
      }
      if (ref.contentId && type.startsWith('image/') && disp !== 'attachment') plan.cidImages.push(ref)
      else plan.files.push(ref)
      return
    }
    node.childNodes.forEach((c, i) => walk(c, `${part}.${i + 1}`))
  }
  // Wiadomość jednoczęściowa: treść to BODY[1]; wieloczęściowa: dzieci 1, 2, 3…
  if (root.childNodes?.length && (root.type || '').toLowerCase() !== 'message/rfc822')
    root.childNodes.forEach((c, i) => walk(c, String(i + 1)))
  else walk(root, '1')
  return plan
}

/** Obrazy z Content-ID: osadzone w HTML (cid:) są „inline”, nieużyte w treści pokazujemy jako zwykłe pliki. */
export function splitInline(html: string | null, cidImages: PartRef[]): { inline: PartRef[]; files: PartRef[] } {
  const used = new Set(
    Array.from((html ?? '').matchAll(/cid:([^"'\s)>]+)/gi), m => m[1].replace(/^<|>$/g, '').toLowerCase()),
  )
  const inline: PartRef[] = []
  const files: PartRef[] = []
  for (const c of cidImages) (c.contentId && used.has(c.contentId.toLowerCase()) ? inline : files).push(c)
  return { inline: inline.map(c => ({ ...c, inline: true })), files }
}

/** Nagłówek References / In-Reply-To z surowych nagłówków → lista Message-ID. */
export function referencesFromHeaders(raw: string | Buffer | undefined | null): string[] {
  const text = (raw ? raw.toString() : '').replace(/\r?\n[ \t]+/g, ' ')
  const out: string[] = []
  for (const line of text.split(/\r?\n/)) {
    if (/^(references|in-reply-to)\s*:/i.test(line)) out.push(...(line.match(/<[^>]+>/g) ?? []))
  }
  return Array.from(new Set(out))
}
