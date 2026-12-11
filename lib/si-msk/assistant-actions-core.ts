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
  | { type: 'copy'; text: string; label: string }
  | { type: 'mail-draft'; to: string; subject: string; text: string; reply: boolean }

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
    const title = typeof (x as { title?: unknown })?.title === 'string' ? ((x as { title: string }).title.replace(/[\u0000-\u001f\u007f<>]/g, ' ').trim().slice(0, 80)) : ''
    const group = typeof (x as { group?: unknown })?.group === 'string' ? (x as { group: string }).group.replace(/[\u0000-\u001f\u007f<>]/g, ' ').trim().slice(0, 60) : undefined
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
  const t = normalized.replace(/[„”"'?!.,:;]+/g, ' ').replace(/\s+/g, ' ').trim()
  const m = verbs.exec(t)
  if (!m || m.index !== 0) return null
  const rest = t.slice(m[0].length).trim()
  return rest.length >= 2 && rest.length <= 80 ? rest : null
}

/** Szkic maila z narzędzia: adresy tylko gdy wyglądają na e-mail, bez znaków sterujących, rozsądne długości. */
export function cleanMailDraft(raw: { do?: unknown; temat?: unknown; tresc?: unknown; odpowiedz?: unknown }): Extract<MiskaAssistantAction, { type: 'mail-draft' }> {
  const str = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, n) : '')
  const to = str(raw.do, 500)
    .split(/[,;\s]+/)
    .filter(a => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a))
    .slice(0, 10)
    .join(', ')
  return { type: 'mail-draft', to, subject: str(raw.temat, 300), text: str(raw.tresc, 10000), reply: raw.odpowiedz === true }
}

/** Ostatnia akcja danego rodzaju wygrywa (model mógł np. poprawić szkic maila w drugim kroku). */
export function pickActions(list: readonly MiskaAssistantAction[]): MiskaAssistantAction[] {
  const byType = new Map<string, MiskaAssistantAction>()
  for (const a of list) byType.set(a.type, a)
  return [...byType.values()]
}
