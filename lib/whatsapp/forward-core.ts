/**
 * Polecenie przy pliku: „wyślij do Andrii Demchuk i napisz podpisany tak jak chciałeś”.
 * Bez zależności serwerowych (testowalne).
 */

const VERB = '(?:wy[sś]lij|prze[sś]lij|przeka[zż]|pode[sś]lij|wy[sś]lijcie|send|forward)'
const NOTE = '(?:napisz(?:\\s+(?:mu|jej|im))?|dopisz|z\\s+dopiskiem|z\\s+wiadomo[sś]ci[aą]|i\\s+powiedz|powiedz|z\\s+tekstem|tre[sś][cć])'
const RE = new RegExp(
  `^\\s*${VERB}\\s+(?:(?:to|ten|ten\\s+plik|plik|dokument|pdf|zdj[eę]cie|go|j[aą])\\s+)?(?:do|dla)\\s+(.+?)(?:\\s*[,.;:]?\\s*(?:i\\s+|oraz\\s+)?${NOTE}\\s*[:,\\-–]?\\s*(.*))?\\s*$`,
  'is',
)

export interface ForwardCommand {
  /** Do kogo (jak napisał użytkownik), np. „Andrii demchuk” */
  recipient: string
  /** Dopisek do przekazania, np. „Podpisany, tak jak chciałeś.” (null = bez dopisku) */
  note: string | null
}

export function parseForwardCommand(text: string): ForwardCommand | null {
  const m = (text || '').trim().match(RE)
  if (!m) return null
  const recipient = m[1]
    .replace(/\s+(?:przez\s+whatsapp|na\s+whatsapp|na\s+whatsappa)$/i, '')
    .replace(/[.,;:!]+$/, '')
    .trim()
  if (recipient.length < 2 || recipient.split(/\s+/).length > 5) return null
  // „do księgowej” obsługuje osobna akcja wiadomości
  if (/^(ksi[eę]gow|biura)/i.test(recipient)) return null
  let note = (m[2] ?? '').trim().replace(/^["„“']|["”“']$/g, '').trim()
  if (note) note = note.charAt(0).toUpperCase() + note.slice(1)
  if (note && !/[.!?]$/.test(note)) note += '.'
  return { recipient, note: note || null }
}

const tokens = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .split(/[^a-z0-9]+/)
    .filter(t => t.length >= 2)

/**
 * Czy „Andrii demchuk” / „Jana Kowalskiego” to ta osoba („ANDRII DEMCHUK”, „Jan Kowalski”).
 * Każde słowo z polecenia musi pasować do słowa z imienia i nazwiska (dokładnie albo tym samym rdzeniem – odmiana).
 * Samo imię wystarcza tylko wtedy, gdy użytkownik podał jedno słowo.
 */
export function personMatches(query: string, fullName: string): boolean {
  const q = tokens(query)
  const n = tokens(fullName)
  if (!q.length || !n.length) return false
  const same = (a: string, b: string) => {
    if (a === b) return true
    const [sh, lo] = a.length <= b.length ? [a, b] : [b, a]
    if (sh.length >= 3 && lo.startsWith(sh) && lo.length - sh.length <= 2) return true
    const k = Math.min(a.length, b.length) - 2
    return k >= 3 && a.slice(0, k) === b.slice(0, k)
  }
  return q.every(t => n.some(x => same(t, x)))
}
