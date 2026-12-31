/**
 * Odpowiedź MiSKi → kawałki do wyświetlenia: zwykły tekst, **pogrubienie** i linki
 * ([tekst](https://…) oraz gołe adresy https://…). Linki do naszej aplikacji zamieniamy na ścieżkę,
 * żeby otwierały się w tej samej karcie bez przeładowania. Inne schematy niż http(s) i „/” zostają tekstem.
 */
export type RichPart =
  | { kind: 'text'; text: string }
  | { kind: 'bold'; text: string }
  | { kind: 'link'; text: string; href: string; internal: boolean }

const APP_HOSTS = ['ua.misk.work', 'mojasuperksiegowa.pl', 'www.mojasuperksiegowa.pl']
/** Pierwsze człony ścieżek ekranów aplikacji – gołą ścieżkę („/integrations/ksef”) też robimy linkiem. */
const APP_SECTIONS = [
  'activity',
  'admin',
  'ai-center',
  'all-documents',
  'approvals',
  'archive',
  'checklists',
  'client',
  'companies',
  'dla-ciebie',
  'documents',
  'finance',
  'help',
  'hr',
  'insurance',
  'integrations',
  'invoices',
  'kalendarz',
  'ksef',
  'ksiegi',
  'ksiegowosc',
  'messages',
  'missing',
  'monthly-settlement',
  'my-link',
  'nimda',
  'pit-roczne',
  'prywatne',
  'rozliczenie',
  'settings',
  'si-msk',
  'tax-obligations',
  'taxes',
  'users',
  'whatsapp',
]
const APP_PATH = `\\/(?:${APP_SECTIONS.join('|')})(?:\\/[A-Za-z0-9_-]+)*(?:\\?[A-Za-z0-9_=&%-]+)?`
const TOKEN = new RegExp(
  String.raw`(\*\*[^*\n]+\*\*)|\[([^\]\n]+)\]\(((?:https?:\/\/|\/)[^\s)]+)\)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?"'”»])|(?<=^|[\s(„"])(` +
    APP_PATH +
    String.raw`)(?![\w/])`,
  'g',
)

export function miskaLink(raw: string): { href: string; internal: boolean } | null {
  if (raw.startsWith('/') && !raw.startsWith('//')) return { href: raw, internal: true }
  try {
    const u = new URL(raw)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    if (APP_HOSTS.includes(u.hostname)) return { href: `${u.pathname}${u.search}${u.hash}`, internal: true }
    return { href: u.toString(), internal: false }
  } catch {
    return null
  }
}

export function parseMiskaLine(line: string): RichPart[] {
  const out: RichPart[] = []
  let last = 0
  for (const m of line.matchAll(TOKEN)) {
    const at = m.index ?? 0
    if (at > last) out.push({ kind: 'text', text: line.slice(last, at) })
    last = at + m[0].length
    if (m[1]) {
      out.push({ kind: 'bold', text: m[1].slice(2, -2) })
      continue
    }
    const raw = m[3] ?? m[4] ?? m[5]
    const link = miskaLink(raw)
    if (link) out.push({ kind: 'link', text: m[2] ?? raw, ...link })
    else out.push({ kind: 'text', text: m[0] })
  }
  if (last < line.length) out.push({ kind: 'text', text: line.slice(last) })
  return out
}

/**
 * Odpowiedź na WhatsApp: WhatsApp nie zna linków Markdown, więc [tekst](adres) → „tekst: pełny adres”,
 * a ścieżka aplikacji („/integrations/ksef”) → pełny adres https://…, żeby dało się ją kliknąć.
 */
export function whatsappLinks(text: string, appUrl: string): string {
  const base = appUrl.replace(/\/+$/, '')
  const full = (href: string) => (href.startsWith('/') && !href.startsWith('//') ? base + href : href)
  return text
    .split('\n')
    .map(line =>
      line
        .replace(/\[([^\]\n]+)\]\(((?:https?:\/\/|\/)[^\s)]+)\)/g, (_m, label: string, href: string) => {
          const url = full(href)
          return label.trim() === href || label.trim() === url ? url : `${label}: ${url}`
        })
        .replace(new RegExp(`(?<=^|[\\s(„"])(${APP_PATH})(?![\\w/])`, 'g'), p => base + p),
    )
    .join('\n')
}
