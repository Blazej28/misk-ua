import { bareEmail } from './inbound-core'
import { senderDomain, type MailAuth } from './inbound-guard-core'

/**
 * Filtr spamu i oszustw (phishing) dla maili na adres firmy – czyste funkcje (bez bazy, bez AI).
 * Testy: tests/email-spam.test.ts.
 *
 * Mail trafia do „Spam” (nie do „do obróbki”, bez powiadomienia, bez zapisu plików), gdy:
 * - podaje się za znaną markę (Meta, bank, kurier, urząd…), choć przyszedł z obcej domeny, ORAZ straszy albo ponagla
 *   („konto zostanie zablokowane”, „24 hours to submit an appeal”, „potwierdź dane”),
 * - albo ma co najmniej dwa zwroty z jednego typowego oszustwa (szantaż bitcoin, spadek/loteria, „skrzynka pełna”).
 * Sama nazwa marki nigdy nie wystarcza: faktura za reklamy na Facebooku albo mail o paczce ma przejść normalnie.
 * Zatrzymany mail zawsze widać w zakładce „Spam” i można go przywrócić przyciskiem „To nie spam”.
 */

interface Brand {
  name: string
  re: RegExp
  /** Prawdziwe domeny nadawcy (z subdomenami) */
  domains: string[]
  /** Nazwa zbyt ogólna, żeby szukać jej w temacie i treści – liczy się tylko nazwa nadawcy */
  senderOnly?: boolean
}

const BRANDS: Brand[] = [
  {
    name: 'Meta / Facebook',
    // „Meta” tylko wielką literą – „meta” to też zwykłe słowo
    re: /\b(?:Meta|META|[Ff]acebook|FACEBOOK|[Ii]nstagram|INSTAGRAM)\b/,
    domains: ['facebook.com', 'facebookmail.com', 'meta.com', 'metamail.com', 'instagram.com', 'whatsapp.com'],
  },
  { name: 'Google', re: /\bgoogle\b/i, domains: ['google.com', 'google.pl', 'youtube.com', 'googlemail.com'] },
  {
    name: 'Microsoft',
    re: /\b(?:microsoft|office ?365)\b/i,
    domains: ['microsoft.com', 'microsoftonline.com', 'office.com', 'office365.com', 'onmicrosoft.com'],
  },
  { name: 'Apple', re: /\b(?:Apple|APPLE|iCloud)\b/, domains: ['apple.com', 'icloud.com'] },
  { name: 'PayPal', re: /\bpaypal\b/i, domains: ['paypal.com', 'paypal.pl'] },
  { name: 'LinkedIn', re: /\blinkedin\b/i, domains: ['linkedin.com'] },
  { name: 'Netflix', re: /\bnetflix\b/i, domains: ['netflix.com'] },
  { name: 'Allegro', re: /\b(?:Allegro|ALLEGRO)\b/, domains: ['allegro.pl', 'allegro.com', 'allegromail.pl'] },
  { name: 'OLX', re: /\bOLX\b/, domains: ['olx.pl', 'olx.com', 'olxgroup.com'] },
  { name: 'InPost', re: /\binpost\b/i, domains: ['inpost.pl', 'inpost.eu', 'paczkomaty.pl'] },
  { name: 'DHL', re: /\bDHL\b/, domains: ['dhl.com', 'dhl.pl', 'dhl.de'] },
  { name: 'DPD', re: /\bDPD\b/, domains: ['dpd.com', 'dpd.pl', 'dpd.com.pl'] },
  { name: 'Poczta Polska', re: /\bpoczta polska\b/i, domains: ['poczta-polska.pl', 'pocztex.pl', 'envelo.pl'] },
  { name: 'PKO BP', re: /\b(?:PKO ?BP|PKO Bank|iPKO)\b/i, domains: ['pkobp.pl', 'ipko.pl', 'pko.pl'] },
  { name: 'mBank', re: /\bmbank\b/i, domains: ['mbank.pl', 'mbank.com'] },
  { name: 'ING', re: /\bING (?:Bank|Business)\b/i, domains: ['ing.pl', 'ingbank.pl', 'ing.com'] },
  { name: 'Santander', re: /\bsantander\b/i, domains: ['santander.pl', 'santander.com', 'santanderconsumer.pl'] },
  { name: 'Bank Pekao', re: /\bpekao\b/i, domains: ['pekao.com.pl', 'pekao24.pl'] },
  {
    name: 'urząd (skarbówka)',
    re: /(?:krajowa administracja skarbowa|urz[ąa]d skarbowy|ministerstwo finans[óo]w)/i,
    domains: ['gov.pl'],
    senderOnly: true,
  },
  {
    name: 'MiSK',
    re: /moja (?:interaktywna )?super ksi[ęe]gowa/i,
    domains: ['misk.work', 'mojasuperksiegowa.pl'],
    senderOnly: true,
  },
]

/** Straszenie, ponaglanie i prośby o dane. Liczy się, ile RÓŻNYCH zwrotów pasuje. */
const PRESSURE: RegExp[] = [
  /\b(?:immediate|urgent) (?:action|attention)\b|\baction required\b|\bfinal (?:warning|notice)\b|\blast warning\b/i,
  /\b(?:account|page|profile|mailbox|access|card)\b[^.\n]{0,80}\b(?:suspend|disabl|deactivat|restrict|terminat|delet|block)/i,
  /\b(?:suspend|disabl|deactivat|restrict|terminat|delet|block)\w*[^.\n]{0,80}\b(?:account|page|profile|mailbox|card)\b/i,
  /\b(?:trademark|copyright|intellectual property|community standards|polic(?:y|ies))\b[^.\n]{0,50}\b(?:violat|infring|breach)/i,
  /\bnon-compliant with\b|\bviolations? (?:confirmed|detected)\b/i,
  /\b(?:submit|file|complete)\b[^.\n]{0,20}\bappeal\b/i,
  /\b(?:within|you have)\s+(?:\d+\s*[–-]\s*)?\d+\s*(?:hours|hrs)\b/i,
  /\bfailure to (?:act|take action|respond|comply|verify)\b/i,
  /\b(?:verify|confirm|update|validate) your (?:\w+ )?(?:account|identity|payment|password|billing|information|details)\b/i,
  /(?:konto|strona|profil|dostęp|skrzynka|karta)[^.\n]{0,80}(?:zablokowan|zawieszon|usunięt|ograniczon|wyłączon|dezaktywowan)/i,
  /ostateczne (?:ostrzeżenie|powiadomienie)|natychmiastow\w+ (?:działani|reakcj)/i,
  /(?:zweryfikuj|potwierdź|zaktualizuj)[^.\n]{0,25}(?:kont|dane|tożsamoś|płatnoś|hasł|kart)/i,
  /w ciągu (?:najbliższych )?\d+ (?:godzin|h)\b/i,
  /narusz\w+[^.\n]{0,60}(?:znak\w* towarow|praw\w* autorsk|standard\w* społeczno|regulamin)/i,
  /(?:dopłat|dopłać|niedopłat)[^.\n]{0,60}(?:paczk|przesyłk)|(?:paczk|przesyłk)[^.\n]{0,60}(?:dopłat|wstrzyman)/i,
]

/** Oszustwa bez marki: potrzebne dwa różne zwroty z tej samej grupy. */
const SCAMS: { label: string; res: RegExp[] }[] = [
  {
    label: 'szantaż z żądaniem okupu',
    res: [
      /\b(?:bitcoin|btc)\b/i,
      /\b(?:recorded|filmed) you\b|\b(?:your|the) (?:webcam|camera)\b|nagra(?:łem|liśmy)[^.\n]{0,40}(?:kamer|ciebie|cię)/i,
      /\b(?:hacked|infected) your\b|(?:zhakowa|włama)[^.\n]{0,40}(?:komputer|urządzeni|kont)/i,
    ],
  },
  {
    label: 'fałszywy spadek, loteria albo darowizna',
    res: [
      /\bnext of kin\b|\binheritance\b|\bbeneficiary\b/i,
      /\b(?:million|mln)\b[^.\n]{0,20}\b(?:usd|dollars|euros?|pounds)\b|\b(?:usd|eur|gbp|\$|€|£)\s?\d[\d.,]*\s*million\b/i,
      /\b(?:lottery|you have won|winning number|donation to you)\b/i,
    ],
  },
  {
    label: 'fałszywy komunikat o skrzynce pocztowej',
    res: [
      /\b(?:mailbox|storage|email quota)\b[^.\n]{0,40}\b(?:full|exceeded|almost full)\b|skrzynka[^.\n]{0,40}(?:pełna|przepełniona)/i,
      /\bpassword\b[^.\n]{0,40}\b(?:expire|expires|expired|expiring)\b|hasło[^.\n]{0,40}(?:wygas|wygaś)/i,
      /\b(?:keep|same|current) password\b|\b(?:re-?validate|upgrade) (?:your )?(?:mailbox|email|account)\b/i,
    ],
  },
]

const hosted = (domain: string, list: string[]) => list.some(d => domain === d || domain.endsWith(`.${d}`))

/** Nazwa wyświetlana nadawcy z „Nazwa <adres>”. */
export const senderName = (from: string) => {
  const i = from.indexOf('<')
  return i > 0 ? from.slice(0, i).replace(/"/g, '').trim() : ''
}

/**
 * Tylko nowa część maila: bez cytatu i bez przesłanej dalej wiadomości. Klient, który przesyła dalej prawdziwy
 * (albo podejrzany) mail z pytaniem, nie może sam wpaść do spamu.
 */
function ownText(body: string): { text: string; cut: boolean } {
  const m =
    /^[ \t]*(?:>|(?:from|od|von|de)[ \t]*:[ \t]*\S|[-_]{3,}[^\n]*(?:original|forwarded|oryginaln|przekazan|przesłan))/im.exec(
      body,
    )
  return m ? { text: body.slice(0, m.index), cut: true } : { text: body, cut: false }
}

/** Powody, dla których mail to spam albo oszustwo (pusta lista = zwykły mail). */
export function spamReasons(o: { from: string; subject: string; body: string | null; auth: MailAuth }): string[] {
  const domain = senderDomain(bareEmail(o.from))
  const name = senderName(o.from)
  const own = ownText((o.body ?? '').slice(0, 20_000).replace(/&amp;/g, '&'))
  const forwarded = own.cut && /^\s*(?:fwd?|pd|wg|tr|re|odp|aw)\s*:/i.test(o.subject)
  const subject = forwarded ? '' : o.subject
  const text = `${subject}\n${own.text}`
  const pressure = PRESSURE.filter(re => re.test(text)).length

  if (pressure > 0) {
    const top = own.text
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean)
      .slice(0, 4)
      .filter(l => l.length <= 40)
    for (const b of BRANDS) {
      if (hosted(domain, b.domains)) continue
      let claim = b.re.test(name) ? 3 : 0
      if (!b.senderOnly) {
        const src = b.re.source
        // Nagłówek „Meta” / „Google Security Team” w osobnej linii na początku maila
        const head = new RegExp(
          `^(?:the )?(?:${src})(?: (?:for|business|security|support|team|ads|help|center)){0,3}$`,
          b.re.flags,
        )
        if (top.some(l => head.test(l))) claim += 2
        if (new RegExp(`(?:©|\\(c\\))\\s*(?:20\\d\\d\\s*)?(?:${src})`, b.re.flags).test(own.text)) claim += 2
        if (
          new RegExp(`(?:from|by|od|zespół) (?:${src})|(?:${src}) (?:support|security|team)`, b.re.flags).test(subject)
        )
          claim += 2
        else if (b.re.test(subject)) claim += 1
      }
      const unverified = o.auth.known && o.auth.dmarc !== 'pass' ? 1 : 0
      if (claim >= 2 && claim + Math.min(pressure, 3) + unverified >= 4)
        return [
          `podaje się za: ${b.name}, a przyszedł z domeny ${domain || '?'}`,
          'straszy albo ponagla, żeby kliknąć link lub podać dane',
        ]
    }
  }
  for (const s of SCAMS) if (s.res.filter(re => re.test(text)).length >= 2) return [`typowe oszustwo: ${s.label}`]
  return []
}
