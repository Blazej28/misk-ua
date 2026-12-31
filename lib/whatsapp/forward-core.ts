/**
 * Polecenie przy pliku: „wyślij do Andrii Kowalczuk i napisz podpisany tak jak chciałeś”.
 * Bez zależności serwerowych (testowalne).
 */

const VERB =
  '(?:wy[sś]lij|prze[sś]lij|przeka[zż]|pode[sś]lij|wy[sś]lijcie|send|forward|надішли|надіслати|перешли|передаи|передай|відправ)'
const NOTE =
  '(?:napisz(?:\\s+(?:mu|jej|im))?|dopisz|z\\s+dopiskiem|z\\s+wiadomo[sś]ci[aą]|i\\s+powiedz|powiedz|z\\s+tekstem|tre[sś][cć]|напиши(?:\\s+(?:йому|їи|їй|їм))?|допиши|з\\s+припискою|із?\\s+текстом|і\\s+скажи)'
const RE = new RegExp(
  `^\\s*${VERB}\\s+(?:(?:to|ten|ten\\s+plik|plik|dokument|pdf|zdj[eę]cie|go|j[aą]|це|цеи|цей|цеи\\s+файл|цей\\s+файл|файл|документ|фото|його)\\s+)?(?:do|dla|до|для)\\s+(.+?)(?:\\s*[,.;:]?\\s*(?:i\\s+|oraz\\s+|і\\s+|та\\s+)?${NOTE}\\s*[:,\\-–]?\\s*(.*))?\\s*$`,
  'is',
)

export interface ForwardCommand {
  /** Do kogo (jak napisał użytkownik), np. „Andrii kowalczuk” */
  recipient: string
  /** Dopisek do przekazania, np. „Podpisany, tak jak chciałeś.” (null = bez dopisku) */
  note: string | null
  /** Użytkownik prosi wprost o kopię w kartotece osoby w Kadrach („i dołącz kopię do jego kartoteki w kadrach”) */
  hrCopy: boolean
}

// „… i dołącz / dodaj / zapisz kopię do jego kartoteki w kadrach” – polecenie dla MiSKi, nie część dopisku
const HR_CLAUSE =
  /\s*(?:[,.;]\s*)?(?:(?:і|та|а)\s+)?(?:додай|додаи|збережи|поклади)\s+(?:(?:також|копію|його|її|файл|це|документ)\s+)*(?:до|в|у)\s+[^"„“”«»]*?(?:кадр|особов|картк)[\s\S]*$|\s*(?:[,.;]\s*)?(?:(?:i|oraz|a)\s+)?(?:do(?:łą|la)cz|dodaj|zapisz|wrzu[cć]|za(?:łą|la)cz|wstaw)\w*\s+(?:(?:te[zż]|tak[zż]e)\s+)?(?:(?:kopi[eęa]|go|j[aą]|plik|to|dokument)\s+)?(?:do|w)\s+[^"„“”]*?(?:kadr|kartotek|akt\w*\s+osobow|dokument\w*\s+(?:kadrow|pracownik))\w*[\s\S]*$/i

export function parseForwardCommand(text: string): ForwardCommand | null {
  const full = (text || '').trim()
  // Polecenie o Kadrach szukamy tylko poza cudzysłowem („kopia jest załączona do twojej kartoteki” w dopisku to treść dla osoby)
  const lastQuote = Math.max(...['"', '”', '“'].map(q => full.lastIndexOf(q)))
  const head = lastQuote > 0 ? full.slice(0, lastQuote + 1) : ''
  const tail = lastQuote > 0 ? full.slice(lastQuote + 1) : full
  const hrCopy = HR_CLAUSE.test(tail)
  const m = (head + tail.replace(HR_CLAUSE, '')).trim().match(RE)
  if (!m) return null
  const recipient = m[1]
    .replace(/\s+(?:przez\s+whatsapp|na\s+whatsapp|na\s+whatsappa)$/i, '')
    .replace(/[.,;:!]+$/, '')
    .trim()
  if (recipient.length < 2 || recipient.split(/\s+/).length > 5) return null
  // „do księgowej” obsługuje osobna akcja wiadomości
  if (/^(ksi[eę]gow|biura)/i.test(recipient)) return null
  let note = (m[2] ?? '').trim()
  // Dopisek w cudzysłowie: bierzemy tylko to, co w cudzysłowie
  const quoted = /^["„“']([^"”“]+)["”“']/.exec(note)
  note = (quoted ? quoted[1] : note.replace(/^["„“']|["”“']$/g, '')).trim()
  if (note) note = note.charAt(0).toUpperCase() + note.slice(1)
  if (note && !/[.!?]$/.test(note)) note += '.'
  return { recipient, note: note || null, hrCopy }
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
 * Czy „Andrii kowalczuk” / „Jana Kowalskiego” to ta osoba („ANDRII KOWALCZUK”, „Jan Kowalski”).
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

/**
 * Oddziela nazwę firmy od osoby: „Andrii kowalczuk kupcy”, „Andrii Kowalczuk w firmie Kupcy”, „Andrii z Kupców”.
 * `isCompanyWord` mówi, czy słowo to nazwa jednej z firm użytkownika (sprawdza to akcja na jego firmach).
 */
export function splitRecipientCompany(
  recipient: string,
  isCompanyWord: (word: string) => boolean,
): { person: string; companyWords: string[] } {
  const words = recipient.trim().split(/\s+/)
  const companyWords: string[] = []
  const person: string[] = []
  for (let i = 0; i < words.length; i++) {
    const w = words[i].replace(/[.,;:!?()"„”]+/g, '')
    if (!w) continue
    if (/^(w|z|ze|od|do|dla)$/i.test(w) && i > 0) {
      // „w firmie X” / „z firmy X” / „z X”: dalej jest już firma
      const rest = words
        .slice(i + 1)
        .map(x => x.replace(/[.,;:!?()"„”]+/g, ''))
        .filter(x => x && !/^firm\w*$/i.test(x))
      if (rest.length && rest.some(isCompanyWord)) {
        companyWords.push(...rest)
        break
      }
    }
    if (/^firm\w*$/i.test(w)) continue
    if (person.length >= 1 && isCompanyWord(w)) companyWords.push(w)
    else person.push(w)
  }
  return { person: person.join(' '), companyWords }
}

/** Krótka odpowiedź z samą osobą po pytaniu „Nie znalazłem osoby…” („Andrii Kowalczuk w firmie Kupcy”). */
export function isPersonAnswer(text: string): boolean {
  const t = (text || '').trim()
  if (
    /^(halo|hej|cze[sś][cć]|dzie[nń] dobry|dzi[eę]ki|dzi[eę]kuj[eę]|ok|okej|tak|nie|pomoc|menu|anuluj|stop)\b/i.test(t)
  )
    return false
  return t.length >= 3 && t.length <= 80 && t.split(/\s+/).length <= 7 && !/[?]/.test(t) && !parseForwardCommand(t)
}
