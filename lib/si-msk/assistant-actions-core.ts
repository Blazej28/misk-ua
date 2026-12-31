/**
 * MiSKa jako asystentka: akcje, które wykonuje okno czatu w przeglądarce (otwórz ekran, skopiuj, szkic maila).
 * Plik bez zależności serwerowych i bez tekstów kraju – identyczny w PL, SK i UA (teksty: assistant-actions-texts.ts).
 *
 * Bezpieczeństwo: MiSKa otwiera tylko ekrany z menu, które ta osoba i tak widzi (lista przychodzi z okna czatu,
 * zbudowana z tego samego modelu menu co pasek boczny), i tylko adresy wewnątrz aplikacji. Nic tu nie zapisuje
 * ani nie wysyła – mail otwiera się w Poczcie jako szkic, a „Wyślij” klika człowiek.
 */

export interface MiskaScreen {
  title: string
  href: string
  group?: string
  /** Nazwa w kodzie (po polsku), gdy `title` jest przetłumaczony na język interfejsu */
  alt?: string
}

export type MiskaAssistantAction =
  | { type: 'navigate'; href: string; title: string }
  /** „Cofnij jedną stronę”, „wróć”: przeglądarka wraca do poprzedniego ekranu (jak strzałka „Wstecz”) */
  | { type: 'back' }
  /** Prowadzenie krok po kroku: karta z krokami do odhaczania (lib/si-msk/guide-steps-core.ts) */
  | { type: 'guide'; title: string; steps: { text: string; href: string | null }[] }
  | { type: 'copy'; text: string; label: string }
  | { type: 'mail-draft'; to: string; subject: string; text: string; reply: boolean }
  /** Zapis albo wysyłka: okno czatu pokazuje przycisk, nic się nie dzieje bez kliknięcia (albo „tak” w rozmowie) */
  | MiskaConfirmAction
  /** Przypomnienie zapisane przez MiSKę (w czacie karta z „Cofnij”) */
  | { type: 'reminder'; id: string; text: string; when: string }
  /** Etap 9: przełączenie firmy klienta (księgowa) i opcjonalnie otwarcie ekranu */
  | { type: 'switch-company'; companyId: string; name: string; href: string | null }
  /** Moduły firmy zmienione przez MiSKę – okno czatu odświeża menu (bez przeładowania strony) */
  | { type: 'modules-changed'; companyId: string }
  /** Etap 10: „cofnij ostatnie” z dziennika działań – cofnięcie wykonuje przeglądarka */
  | { type: 'log-undo'; id: string; label: string; undo: MiskaUndo }
  /** Zmiana zrobiona od razu, z „Cofnij” w czacie (brief, „w porządku”, sugestia) */
  | {
      type: 'undoable'
      op: 'brief' | 'anomaly' | 'suggestion' | 'dunning-pause' | 'ask-first' | 'memory-forget' | 'memory-restore'
      arg: string
      companyId: string
      label: string
    }

/** Rodzaj maila z fakturą: faktura, przypomnienie o płatności, wezwanie do zapłaty. */
export type MiskaEmailKind = 'invoice' | 'reminder' | 'demand'

export type MiskaConfirmAction =
  | {
      type: 'confirm'
      op: 'invoice-email'
      invoiceId: string
      number: string
      kind: MiskaEmailKind
      to: string
      href: string
    }
  | { type: 'confirm'; op: 'invoice-paid'; invoiceId: string; number: string; paid: boolean; href: string }
  /** Plan automatycznych przypomnień o płatności (etap 7) – `prev` do „Cofnij” */
  | {
      type: 'confirm'
      op: 'dunning-plan'
      companyId: string
      plan: MiskaDunningPlan
      prev: MiskaDunningPlan
      invoiceId: string
      number: string
      href: string
    }
  /** Spotkanie do Kalendarza Google osoby (lib/si-msk/assistant-calendar-tools.ts) */
  | { type: 'confirm'; op: 'calendar-add'; event: MiskaCalendarEvent; when: string; href: string }
  /** Zapis narzędzia MiSKi przygotowany na serwerze (miska_pending_writes) – wykonuje go dopiero „Zapisz” (F-15) */
  | { type: 'confirm'; op: 'tool-write'; pendingId: string; question: string; href: string }

export interface MiskaDunningPlan {
  enabled: boolean
  before: number
  after: number[]
}

export interface MiskaCalendarEvent {
  title: string
  date: string
  start?: string | null
  end?: string | null
  endDate?: string | null
  allDay?: boolean
  location?: string | null
  description?: string | null
}

export const MAX_SCREENS = 250

/** Tylko ścieżka wewnątrz aplikacji („/invoices?x=1”), bez innych domen, protokołów i znaków sterujących. */
export function safeInternalHref(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  let href = raw.trim()
  // pełny link do aplikacji z odpowiedzi MiSKi → sama ścieżka
  const m = /^https?:\/\/[^/]+(\/.*)$/i.exec(href)
  if (m) href = m[1]
  if (!href.startsWith('/') || href.startsWith('//') || href.length > 300) return null
  if (/[\s\\<>"'`]|[\u0000-\u001f\u007f]/.test(href)) return null
  if (/^\/(api|_next)(\/|$)/i.test(href)) return null
  return href
}

/** Lista ekranów z okna czatu: tylko poprawne adresy, krótkie nazwy, bez powtórzeń. */
export function cleanScreens(raw: unknown): MiskaScreen[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: MiskaScreen[] = []
  for (const x of raw.slice(0, MAX_SCREENS)) {
    const href = safeInternalHref((x as { href?: unknown })?.href)
    const title =
      typeof (x as { title?: unknown })?.title === 'string'
        ? (x as { title: string }).title
            .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
            .trim()
            .slice(0, 80)
        : ''
    const group =
      typeof (x as { group?: unknown })?.group === 'string'
        ? (x as { group: string }).group
            .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
            .trim()
            .slice(0, 60)
        : undefined
    if (!href || !title || seen.has(href)) continue
    seen.add(href)
    out.push(group ? { title, href, group } : { title, href })
  }
  return out
}

/** Słowa z tekstu (litery i cyfry dowolnego alfabetu), bez krótkich spójników. */
export function words(normalized: string): string[] {
  return normalized
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(w => w.length >= 2)
}

/** Wspólny początek słowa (odmiana: „fakturach” ~ „faktury”, „dokumentów” ~ „dokumenty”). */
function sameStem(a: string, b: string): boolean {
  if (a === b) return true
  const n = Math.min(a.length, b.length)
  if (n < 4) return false
  const k = Math.max(4, Math.min(6, n - 1))
  return a.slice(0, k) === b.slice(0, k)
}

/**
 * Szuka ekranu po nazwie. `normalize` – ta sama funkcja co dla pytania (małe litery, bez znaków diakrytycznych).
 * `stop` – słowa bez znaczenia w nazwie ekranu („ekran”, „strona”, „moje”…), `aliases` – inne nazwy tego samego ekranu.
 * Zwraca ekran tylko przy pewnym dopasowaniu (wszystkie ważne słowa prośby są w nazwie); inaczej najbliższe propozycje.
 */
export function findScreen(
  target: string,
  screens: readonly MiskaScreen[],
  opts: { normalize: (s: string) => string; stop?: readonly string[]; aliases?: Readonly<Record<string, string>> },
): { screen: MiskaScreen | null; candidates: MiskaScreen[] } {
  const stop = new Set((opts.stop ?? []).map(s => opts.normalize(s)))
  let q = opts.normalize(target).trim()
  for (const [alias, title] of Object.entries(opts.aliases ?? {})) {
    if (q === opts.normalize(alias)) q = opts.normalize(title)
  }
  const qWords = words(q).filter(w => !stop.has(w))
  if (!qWords.length) return { screen: null, candidates: [] }
  const scored = screens
    .map(s => {
      const names = [s.title, ...(s.alt ? [s.alt] : [])].map(n => opts.normalize(n))
      const variants = names.map(t => ({ t, tWords: words(t).filter(w => !stop.has(w)) }))
      // lepsza z nazw (przetłumaczona albo polska z kodu)
      const best = variants
        .map(v => ({ ...v, hit: qWords.filter(w => v.tWords.some(tw => sameStem(w, tw))).length }))
        .sort((a, b) => b.hit - a.hit || a.tWords.length - b.tWords.length)[0]
      const { t, tWords, hit } = best
      const exact = t === q || tWords.join(' ') === qWords.join(' ')
      // pełne dopasowanie i jak najmniej nadmiarowych słów w nazwie ekranu
      const score = exact ? 1000 : hit === qWords.length ? 100 - (tWords.length - hit) : hit * 10 - tWords.length
      return { s, hit, exact, score }
    })
    .filter(x => x.hit > 0)
    .sort((a, b) => b.score - a.score)
  if (!scored.length) return { screen: null, candidates: [] }
  const best = scored[0]
  const full = best.exact || best.hit === qWords.length
  // dwa różne ekrany z tym samym wynikiem = niejednoznaczne, pytamy
  const tie = scored.length > 1 && scored[1].score === best.score && scored[1].s.href !== best.s.href && !best.exact
  return {
    screen: full && !tie ? best.s : null,
    candidates: scored.slice(0, 4).map(x => x.s),
  }
}

/**
 * Polecenie „otwórz …” / „przejdź do …”: zwraca nazwę ekranu z prośby albo null.
 * `verbs` – wyrażenie z czasownikami kraju dopasowane do POCZĄTKU tekstu (po znormalizowaniu).
 */
export function openTarget(normalized: string, verbs: RegExp): string | null {
  const t = normalized
    .replace(/[„”"'?!.,:;]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const m = verbs.exec(t)
  if (!m || m.index !== 0) return null
  const rest = t.slice(m[0].length).trim()
  return rest.length >= 2 && rest.length <= 80 ? rest : null
}

/** Szkic maila z narzędzia: adresy tylko gdy wyglądają na e-mail, bez znaków sterujących, rozsądne długości. */
export function cleanMailDraft(raw: {
  do?: unknown
  temat?: unknown
  tresc?: unknown
  odpowiedz?: unknown
}): Extract<MiskaAssistantAction, { type: 'mail-draft' }> {
  const str = (v: unknown, n: number) =>
    typeof v === 'string'
      ? v
          .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
          .trim()
          .slice(0, n)
      : ''
  const to = str(raw.do, 500)
    .split(/[,;\s]+/)
    .filter(a => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a))
    .slice(0, 10)
    .join(', ')
  return {
    type: 'mail-draft',
    to,
    subject: str(raw.temat, 300),
    text: str(raw.tresc, 10000),
    reply: raw.odpowiedz === true,
  }
}

/** Ostatnia akcja danego rodzaju wygrywa (model mógł np. poprawić szkic maila w drugim kroku). */
import type { MiskaUndo } from '@/lib/si-msk/action-log-core'

export function pickActions(list: readonly MiskaAssistantAction[]): MiskaAssistantAction[] {
  const byType = new Map<string, MiskaAssistantAction>()
  for (const a of list) byType.set(a.type, a)
  return [...byType.values()]
}

/** Zgoda w rozmowie: „tak”, „wyślij”, „potwierdzam” (słowa kraju po znormalizowaniu). Tylko cała krótka wypowiedź. */
export function confirmReply(normalized: string, yes: readonly string[], no: readonly string[]): 'yes' | 'no' | null {
  const t = normalized
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!t || t.split(' ').length > 4) return null
  if (no.some(w => t === w || t.startsWith(`${w} `))) return 'no'
  if (yes.some(w => t === w || t.startsWith(`${w} `))) return 'yes'
  return null
}

/** Kwota z frazy („1 230,50”, „1230.5 zł”) albo null. */
export function amountOf(fraza: string): number | null {
  const m = /^\s*(\d{1,3}(?:[ \u00a0]\d{3})+|\d+)(?:[.,](\d{1,2}))?\s*\p{L}{0,3}\.?\s*$/u.exec(fraza)
  if (!m) return null
  return Number(`${m[1].replace(/[ \u00a0]/g, '')}.${m[2] ?? '0'}`)
}

const flat = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
const compact = (s: string) => flat(s).replace(/[^\p{L}\p{N}]+/gu, '')

/**
 * Czy rekord pasuje do frazy: numer dokumentu (bez spacji i ukośników), NIP / kod (same cyfry), kwota brutto
 * albo wszystkie słowa frazy w nazwie (początki słów, bez wielkości liter i znaków diakrytycznych).
 */
export function recordMatches(
  fraza: string,
  r: {
    number?: string | null
    name?: string | null
    ids?: (string | null | undefined)[]
    amount?: number | null
    email?: string | null
  },
): boolean {
  const q = fraza.trim()
  if (!q) return true
  const amount = amountOf(q)
  if (amount != null && r.amount != null && Math.abs(Math.abs(r.amount) - amount) < 0.005) return true
  const qc = compact(q)
  if (qc.length >= 2 && r.number && compact(r.number).includes(qc)) return true
  const digits = q.replace(/\D/g, '')
  if (digits.length >= 6 && (r.ids ?? []).some(id => id && id.replace(/\D/g, '').includes(digits))) return true
  if (r.email && q.includes('@') && flat(r.email) === flat(q)) return true
  const name = flat(r.name ?? '')
  const nameWords = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const qWords = flat(q)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(w => w.length >= 2)
  if (!qWords.length) return false
  return qWords.every(w => nameWords.some(nw => nw.startsWith(w)) || (w.length >= 4 && name.includes(w)))
}
