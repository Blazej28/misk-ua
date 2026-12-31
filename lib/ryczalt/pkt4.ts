/**
 * Podział przychodów ryczałtu na stawki z progiem z art. 12 ust. 1 pkt 4 ustawy o ryczałcie
 * i stawkami dla przychodów od podmiotu powiązanego od 1.01.2027 r. (Dz.U. 2026 poz. 1585).
 *
 * Reguły (źródła i statusy w lib/legal/rules.ts):
 * - RYCZ-PKT4-PROG: 8,5% do 100 000 zł, 12,5% od nadwyżki; jeden próg na sumę przychodów z pkt 4 w roku
 *   (nie osobno na kontrahenta, lokal czy umowę),
 * - RYCZ-PKT4-POWIAZANY-15: od 2027 r. nadwyżka uzyskana od podmiotu powiązanego – 15%,
 * - RYCZ-IP-POWIAZANY-17: od 2027 r. najem, dzierżawa i podobne umowy dotyczące własności intelektualnej
 *   (bez prac chronionych prawem autorskim) z podmiotem powiązanym – 17% całości,
 * - RYCZ-ZRODLA-ODREBNIE: próg liczony osobno dla działalności i najmu prywatnego (art. 12 ust. 14),
 * - RYCZ-MALZONKOWIE-200K: najem prywatny małżonków z oświadczeniem z art. 12 ust. 6 – próg 200 000 zł,
 * - RYCZ-MIESZANE-KOLEJNOSC (stanowisko MF): o stawce nadwyżki decyduje chronologia uzyskania przychodów,
 * - RYCZ-JEDNOCZESNE-PROPORCJA (INTERPRETATION_PENDING): przychody z tego samego dnia, których kolejności nie da się
 *   ustalić – nadwyżka proporcjonalnie, do zatwierdzenia przez księgową (nigdy wg id, importu czy kontrahenta),
 * - RYCZ-IP17-POZA-PROGIEM (INTERPRETATION_PENDING): przychód opodatkowany 17% ma własny licznik, poza progiem z pkt 4.
 *
 * Przed 2027 r. powiązanie nie zmienia stawek (12,5% od nadwyżki), więc rozliczenia sprzed 2027 r. się nie zmieniają.
 */
import { APP_LOCALE } from '@/lib/country'
import { round2 } from '@/lib/utils'

export const RYCZALT_RELATED_FROM_YEAR = 2027
export const PKT4_THRESHOLD = 100_000
export const PKT4_THRESHOLD_SPOUSES = 200_000

/** Mechanizm ustalenia stawki. */
export type RyczaltRevenueKind =
  /** przychód z art. 12 ust. 1 pkt 4: najem i dzierżawa (prywatny i w działalności), z progiem 100 000 zł */
  | 'pkt4'
  /** najem, dzierżawa lub podobna umowa dotycząca własności intelektualnej i podobnych produktów */
  | 'ip_lease'
  /** prace chronione prawem autorskim – ustawowe wyłączenie z 17%; stawkę wybiera księgowa (bez domyślnej) */
  | 'ip_copyright'
  /** usługa (np. SaaS), nie najem – stawkę wybiera księgowa (bez domyślnej) */
  | 'service'
  /** umowa mieszana albo do weryfikacji – stawki nie liczymy, dopóki ktoś nie sklasyfikuje zapisu */
  | 'review'
  /** inny przychód, nie najem – stawka z zapisu albo domyślna z ustawień */
  | 'other'

export const RYCZALT_KIND_LABEL: Record<RyczaltRevenueKind, string> = {
  pkt4: 'Najem nieruchomości i inne przychody z art. 12 ust. 1 pkt 4',
  ip_lease: 'Najem / dzierżawa własności intelektualnej (np. znak towarowy)',
  ip_copyright: 'Prawa autorskie (wyłączone ze stawki 17%)',
  service: 'Usługa, nie najem (stawka do wybrania)',
  review: 'Do weryfikacji (stawka nieustalona)',
  other: 'Inny przychód (stawka z zapisu)',
}

export const RYCZALT_KINDS = Object.keys(RYCZALT_KIND_LABEL) as RyczaltRevenueKind[]

/** Przedmiot umowy (klasyfikacja decyzji właściciela z 16.12.2026). */
export type RyczaltSubject =
  | 'REAL_ESTATE'
  | 'MOVABLE_PROPERTY'
  | 'TRADEMARK'
  | 'PATENT'
  | 'INDUSTRIAL_PROPERTY'
  | 'COPYRIGHT'
  | 'SOFTWARE_COPYRIGHT'
  | 'KNOW_HOW'
  | 'SAAS_SERVICE'
  | 'MIXED_IP'
  | 'OTHER_IP'
  | 'REQUIRES_REVIEW'

export const RYCZALT_SUBJECT_LABEL: Record<RyczaltSubject, string> = {
  REAL_ESTATE: 'Najem nieruchomości',
  MOVABLE_PROPERTY: 'Najem rzeczy ruchomych',
  TRADEMARK: 'Znak towarowy',
  PATENT: 'Patent',
  INDUSTRIAL_PROPERTY: 'Inna własność przemysłowa (wzór, topografia)',
  COPYRIGHT: 'Prawa autorskie',
  SOFTWARE_COPYRIGHT: 'Oprogramowanie (prawa autorskie)',
  KNOW_HOW: 'Know-how',
  SAAS_SERVICE: 'Usługa SaaS',
  MIXED_IP: 'Umowa mieszana',
  OTHER_IP: 'Inna własność intelektualna',
  REQUIRES_REVIEW: 'Do weryfikacji',
}

export const RYCZALT_SUBJECTS = Object.keys(RYCZALT_SUBJECT_LABEL) as RyczaltSubject[]

/** Jak przedmiot umowy przekłada się na mechanizm stawki. */
export const SUBJECT_KIND: Record<RyczaltSubject, RyczaltRevenueKind> = {
  REAL_ESTATE: 'pkt4',
  MOVABLE_PROPERTY: 'pkt4',
  TRADEMARK: 'ip_lease',
  PATENT: 'ip_lease',
  INDUSTRIAL_PROPERTY: 'ip_lease',
  KNOW_HOW: 'ip_lease',
  OTHER_IP: 'ip_lease',
  COPYRIGHT: 'ip_copyright',
  SOFTWARE_COPYRIGHT: 'ip_copyright',
  SAAS_SERVICE: 'service',
  MIXED_IP: 'review',
  REQUIRES_REVIEW: 'review',
}

/** Przedmioty, których zakwalifikowanie nie wynika wprost z ustawy (reguła RYCZ-PRZEDMIOT-INTERPRETACJA). */
export const SUBJECT_INTERPRETATION: Partial<Record<RyczaltSubject, string>> = {
  MOVABLE_PROPERTY:
    'najem ruchomości w działalności jest w pkt 4 tylko dla usług tam wymienionych; w innym razie wybierz „nie najem”',
  KNOW_HOW: 'ustawa mówi o „własności intelektualnej i podobnych produktach” bez definicji – know-how do potwierdzenia',
  OTHER_IP: 'zakres „podobnych produktów” nie jest zdefiniowany w ustawie',
  SOFTWARE_COPYRIGHT:
    'program komputerowy jest utworem (art. 74 ustawy o prawie autorskim), więc przyjęto wyłączenie z 17% – do potwierdzenia',
  SAAS_SERVICE: 'SaaS potraktowano jako usługę, nie najem IP – do potwierdzenia',
}

export function isRyczaltSubject(v: unknown): v is RyczaltSubject {
  return typeof v === 'string' && (RYCZALT_SUBJECTS as string[]).includes(v)
}

/** Źródło przychodu: działalność gospodarcza albo najem prywatny (art. 6 ust. 1a). */
export type RyczaltSource = 'business' | 'private'

export interface RyczaltEntry {
  id: string
  /** data uzyskania przychodu podatkowego RRRR-MM-DD (nie data wprowadzenia do systemu) */
  date: string
  /** kwota przychodu (korekta in minus – ujemna) */
  amount: number
  kind: RyczaltRevenueKind
  subject?: RyczaltSubject | null
  source?: RyczaltSource
  /** kontrahent był podmiotem powiązanym w dniu przychodu */
  related?: boolean
  /** stawka zapisu */
  rate?: number | null
  /** stawkę wybrał człowiek w zapisie (a nie domyślna z ustawień) – wymagane dla praw autorskich i usług */
  rateExplicit?: boolean
}

/** Decyzja księgowej (Zatwierdź / Popraw / Odrzuć / Do konsultacji) zapisana dla propozycji. */
export type DecisionValue = 'zatwierdz' | 'popraw' | 'odrzuc' | 'konsultacja'

export interface StoredDecision {
  decision: DecisionValue
  /** odcisk danych, dla których podjęto decyzję – zmiana danych unieważnia decyzję */
  fingerprint: string
  /** przy „Popraw” dla przychodów jednoczesnych: która grupa była pierwsza */
  order?: 'powiazane_najpierw' | 'niepowiazane_najpierw' | null
}

export interface RyczaltSplitOptions {
  year: number
  /** najem prywatny małżonków: złożone oświadczenie o opodatkowaniu całości przez jednego z nich (art. 12 ust. 6) */
  spouseDeclaration?: boolean
  /** stawka dla 'other' bez własnej stawki */
  defaultRate?: number | null
  /** zapisane decyzje księgowej po kluczu propozycji */
  decisions?: Record<string, StoredDecision>
}

export interface RyczaltPart {
  rate: number
  amount: number
  /** id reguły z lib/legal/rules.ts */
  rule: string
}

export type Confidence = 'wysoki' | 'średni' | 'niski'

/** Propozycja do decyzji księgowej (model „AI uczy się od księgowych”, etap 1). */
export interface RyczaltProposal {
  key: string
  date: string
  source: RyczaltSource
  entryIds: string[]
  proposal: string
  confidence: Confidence
  argument: string
  legalBasis: string
  doubts: string
  fingerprint: string
  /** aktualna decyzja (null – brak albo nieaktualna po zmianie danych) */
  decision: StoredDecision | null
  /** blokuje zamknięcie miesiąca i eksport, dopóki nie ma decyzji „Zatwierdź” albo „Popraw” */
  blocking: boolean
  /** kwoty grupy: od powiązanych, od niepowiązanych, nadwyżka ponad próg */
  amounts: { related: number; unrelated: number; above: number }
}

export interface RyczaltSplitLine {
  id: string
  date: string
  kind: RyczaltRevenueKind
  source: RyczaltSource
  related: boolean
  parts: RyczaltPart[]
  /** przychód z pkt 4 narastająco w źródle po tym zapisie (null – zapis poza progiem) */
  cumulativeAfter: number | null
  /** klucz propozycji, gdy podział wymaga decyzji księgowej */
  proposalKey?: string
  /** stawki nie da się ustalić (brak klasyfikacji albo stawki) */
  blocked?: string
}

export interface RyczaltBlocker {
  date: string
  text: string
  /** rodzaj: decyzja księgowej (propozycja), brak stawki, przedmiot do weryfikacji, inne */
  type: 'proposal' | 'rate' | 'review' | 'other'
  proposalKey?: string
}

export interface RyczaltSplitResult {
  lines: RyczaltSplitLine[]
  /** przychód wg stawek, klucz jak w księdze: "8.5", "12.5", "15", "17" */
  byRate: Record<string, number>
  /** przychód z pkt 4 narastająco i próg w każdym źródle */
  pkt4: Record<RyczaltSource, { total: number; threshold: number; above: number }>
  /** osobny licznik przychodów z art. 12 ust. 1 pkt 1 lit. b (17%) – do ewentualnego przeliczenia */
  ip17: Record<RyczaltSource, number>
  /** reguły użyte w obliczeniu (do pokazania podstawy prawnej i statusu) */
  rulesUsed: string[]
  notes: string[]
  /** braki, przez które nie wolno zamknąć miesiąca ani wysłać ewidencji (z datą przychodu) */
  blockers: RyczaltBlocker[]
  proposals: RyczaltProposal[]
}

export function thresholdFor(source: RyczaltSource, spouseDeclaration?: boolean): number {
  return source === 'private' && spouseDeclaration ? PKT4_THRESHOLD_SPOUSES : PKT4_THRESHOLD
}

const key = (rate: number) => String(rate)

/** Odcisk grupy zapisów: zmiana kwoty, powiązania albo składu grupy unieważnia decyzję. */
export function groupFingerprint(items: { id: string; amount: number; related: boolean }[]): string {
  return items
    .map(i => `${i.id}:${round2(i.amount).toFixed(2)}:${i.related ? 1 : 0}`)
    .sort()
    .join('|')
}

/** Rozdziela kwotę `total` proporcjonalnie do wag (resztę groszy dostaje największa pozycja). */
function prorate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0)
  if (!sum) return weights.map(() => 0)
  const out = weights.map(w => round2((total * w) / sum))
  const diff = round2(total - out.reduce((s, v) => s + v, 0))
  if (diff) {
    let iMax = 0
    for (let i = 1; i < weights.length; i++) if (Math.abs(weights[i]) > Math.abs(weights[iMax])) iMax = i
    out[iMax] = round2(out[iMax] + diff)
  }
  return out
}

interface Tagged {
  e: RyczaltEntry
  source: RyczaltSource
  related: boolean
  amount: number
}

/**
 * Dzieli przychody roku na stawki. Zapisy idą w kolejności daty przychodu (chronologia – stanowisko MF).
 * Zapisy z tej samej daty tworzą grupę: nadwyżka ponad próg dzieli się w niej proporcjonalnie do kwot, bo kolejności
 * w ciągu dnia nie znamy (nigdy wg id, kolejności importu ani kontrahenta). Gdy w grupie są przychody od powiązanych
 * i niepowiązanych, a grupa przekracza próg – powstaje propozycja do decyzji księgowej.
 * Korekty in minus z danej daty liczone są po przychodach z tej daty, też proporcjonalnie.
 */
export function splitRyczaltRevenue(entries: RyczaltEntry[], opts: RyczaltSplitOptions): RyczaltSplitResult {
  const newRules = opts.year >= RYCZALT_RELATED_FROM_YEAR
  const cum: Record<RyczaltSource, number> = { business: 0, private: 0 }
  const ip17: Record<RyczaltSource, number> = { business: 0, private: 0 }
  const byRate: Record<string, number> = {}
  const rules = new Set<string>()
  const notes: string[] = []
  const blockers: RyczaltSplitResult['blockers'] = []
  const proposals: RyczaltProposal[] = []
  const lineById = new Map<string, RyczaltSplitLine>()
  const add = (parts: RyczaltPart[], rate: number, amount: number, rule: string) => {
    if (Math.abs(amount) < 0.005) return
    parts.push({ rate, amount: round2(amount), rule })
    byRate[key(rate)] = round2((byRate[key(rate)] ?? 0) + amount)
    rules.add(rule)
  }
  const line = (t: Tagged): RyczaltSplitLine => {
    const l: RyczaltSplitLine = {
      id: t.e.id,
      date: t.e.date,
      kind: t.e.kind,
      source: t.source,
      related: t.related,
      parts: [],
      cumulativeAfter: null,
    }
    lineById.set(t.e.id, l)
    return l
  }
  let aboveRelated = false
  let aboveUnrelated = false

  /** Część zapisów z jednej daty, które dzielą próg: kwoty ponad próg proporcjonalnie. */
  /** części nadwyżki ponad próg w kolejności powstania – korekta in minus zdejmuje je od końca (LIFO) */
  const aboveStack: Record<RyczaltSource, { rate: number; rule: string; amount: number }[]> = {
    business: [],
    private: [],
  }

  /** Przychody (kwoty ≥ 0) z jednej daty, które dzielą próg: kwoty ponad próg proporcjonalnie. */
  const thresholdBatch = (batch: Tagged[], source: RyczaltSource) => {
    if (!batch.length) return
    const t = thresholdFor(source, opts.spouseDeclaration)
    if (source === 'private' && opts.spouseDeclaration) rules.add('RYCZ-MALZONKOWIE-200K')
    const total = round2(batch.reduce((s, x) => s + x.amount, 0))
    const c0 = cum[source]
    const c1 = round2(c0 + total)
    const above = round2(Math.max(0, c1 - Math.max(c0, t)))
    const aboveParts =
      batch.length === 1
        ? [above]
        : prorate(
            above,
            batch.map(x => x.amount),
          )
    batch.forEach((x, i) => {
      const l = line(x)
      const high = newRules && x.related ? 15 : 12.5
      const highRule = newRules && x.related ? 'RYCZ-PKT4-POWIAZANY-15' : 'RYCZ-PKT4-PROG'
      add(l.parts, 8.5, x.amount - aboveParts[i], 'RYCZ-PKT4-PROG')
      add(l.parts, high, aboveParts[i], highRule)
      if (aboveParts[i] > 0) {
        aboveStack[source].push({ rate: high, rule: highRule, amount: aboveParts[i] })
        if (newRules && x.related) aboveRelated = true
        else aboveUnrelated = true
      }
      l.cumulativeAfter = c1
    })
    cum[source] = c1
  }

  /**
   * Korekta in minus: zmniejsza przychód narastająco. Część, która cofa nadwyżkę ponad próg, zdejmuje ostatnio
   * powstałe części nadwyżki po ich stawkach (15% albo 12,5%) – nigdy po stawce samej korekty; reszta po 8,5%.
   * Wynik dla dnia nie zależy od kolejności korekt (zdejmowana jest ta sama suma).
   */
  const correction = (x: Tagged, source: RyczaltSource) => {
    const t = thresholdFor(source, opts.spouseDeclaration)
    const c0 = cum[source]
    const c1 = round2(c0 + x.amount)
    let remove = round2(Math.max(0, c0 - Math.max(c1, t)))
    const l = line(x)
    const stack = aboveStack[source]
    const removed: Record<string, { rate: number; rule: string; amount: number }> = {}
    while (remove > 0.004 && stack.length) {
      const top = stack[stack.length - 1]
      const take = round2(Math.min(top.amount, remove))
      top.amount = round2(top.amount - take)
      if (top.amount < 0.005) stack.pop()
      remove = round2(remove - take)
      const k = `${top.rate}|${top.rule}`
      removed[k] = { rate: top.rate, rule: top.rule, amount: round2((removed[k]?.amount ?? 0) + take) }
    }
    const removedTotal = round2(Object.values(removed).reduce((s, r) => s + r.amount, 0))
    add(l.parts, 8.5, x.amount + removedTotal, 'RYCZ-PKT4-PROG')
    for (const r of Object.values(removed)) add(l.parts, r.rate, -r.amount, r.rule)
    l.cumulativeAfter = c1
    cum[source] = c1
  }

  // grupy wg daty przychodu
  const byDate = new Map<string, Tagged[]>()
  for (const e of entries) {
    const t: Tagged = {
      e,
      source: e.source ?? 'business',
      related: !!e.related,
      amount: round2(Number(e.amount) || 0),
    }
    byDate.set(e.date, [...(byDate.get(e.date) ?? []), t])
  }
  const dates = [...byDate.keys()].sort()

  for (const date of dates) {
    const group = byDate.get(date)!
    const threshold: Record<RyczaltSource, Tagged[]> = { business: [], private: [] }
    for (const x of group) {
      const { e } = x
      if (e.kind === 'ip_lease' && x.related && newRules) {
        const l = line(x)
        add(l.parts, 17, x.amount, 'RYCZ-IP-POWIAZANY-17')
        rules.add('RYCZ-IP17-POZA-PROGIEM')
        ip17[x.source] = round2(ip17[x.source] + x.amount)
      } else if (e.kind === 'pkt4' || e.kind === 'ip_lease') {
        threshold[x.source].push(x)
      } else if (e.kind === 'review') {
        const l = line(x)
        l.blocked = `Zapis z ${e.date}: umowa mieszana albo do weryfikacji – sklasyfikuj przedmiot umowy (albo podziel zapis), żeby ustalić stawkę.`
        blockers.push({ date: e.date, text: l.blocked, type: 'review' })
      } else {
        const l = line(x)
        const needsExplicit = e.kind === 'ip_copyright' || e.kind === 'service'
        const rate = needsExplicit ? (e.rateExplicit ? (e.rate ?? null) : null) : (e.rate ?? opts.defaultRate ?? null)
        if (rate === null) {
          l.blocked = needsExplicit
            ? `Zapis z ${e.date}: ${e.kind === 'service' ? 'usługa' : 'prawa autorskie'} – stawka nie jest ustawiana automatycznie (także nie 8,5%); wybierz stawkę w zapisie.`
            : `Zapis z ${e.date}: brak stawki ryczałtu – wybierz stawkę w ewidencji.`
          blockers.push({ date: e.date, text: l.blocked, type: 'rate' })
        } else add(l.parts, rate, x.amount, 'RYCZ-STAWKA-ZAPISU')
        if (e.kind === 'ip_copyright' && x.related && newRules)
          notes.push(
            `Zapis z ${e.date}: prace chronione prawem autorskim są wyłączone ze stawki 17% (art. 12 ust. 1 pkt 1 lit. b) – stawka wg rodzaju przychodu.`,
          )
      }
      if (e.subject && SUBJECT_INTERPRETATION[e.subject]) rules.add('RYCZ-PRZEDMIOT-INTERPRETACJA')
    }

    for (const source of ['business', 'private'] as RyczaltSource[]) {
      const items = threshold[source]
      if (!items.length) continue
      const pos = items.filter(x => x.amount >= 0)
      const neg = items.filter(x => x.amount < 0)
      const hasRel = newRules && pos.some(x => x.related)
      const hasUnrel = pos.some(x => !newRules || !x.related)
      // przychody z tej samej daty od powiązanych i niepowiązanych, które przekraczają próg – decyzja księgowej
      const t = thresholdFor(source, opts.spouseDeclaration)
      const posTotal = round2(pos.reduce((s, x) => s + x.amount, 0))
      // kolejność ma znaczenie tylko, gdy grupa przechodzi przez próg (cała ponad progiem – stawka wg powiązania)
      const straddles = cum[source] < t && cum[source] + posTotal > t
      const crossing = round2(Math.max(0, cum[source] + posTotal - t))
      if (hasRel && hasUnrel && straddles) {
        const pKey = `jednoczesne:${source}:${date}`
        // odcisk obejmuje też przychód narastająco przed grupą i próg – zmiana wcześniejszych zapisów unieważnia decyzję
        const fingerprint = `${groupFingerprint(pos.map(x => ({ id: x.e.id, amount: x.amount, related: x.related })))}#${round2(cum[source]).toFixed(2)}/${t}`
        const stored = opts.decisions?.[pKey]
        const decision = stored && stored.fingerprint === fingerprint ? stored : null
        const rel = round2(pos.filter(x => x.related).reduce((s, x) => s + x.amount, 0))
        const unrel = round2(posTotal - rel)
        const ordered = decision?.decision === 'popraw' && decision.order ? decision.order : null
        if (ordered) {
          const first = pos.filter(x => (ordered === 'powiazane_najpierw' ? x.related : !x.related))
          const second = pos.filter(x => (ordered === 'powiazane_najpierw' ? !x.related : x.related))
          thresholdBatch(first, source)
          thresholdBatch(second, source)
        } else thresholdBatch(pos, source)
        const resolved = decision?.decision === 'zatwierdz' || !!ordered
        for (const x of pos) lineById.get(x.e.id)!.proposalKey = pKey
        rules.add('RYCZ-JEDNOCZESNE-PROPORCJA')
        proposals.push({
          key: pKey,
          date,
          source,
          entryIds: pos.map(x => x.e.id),
          proposal: `Nadwyżkę ${crossing.toFixed(2)} грн z ${date} podzielić proporcjonalnie: od powiązanych (15%) ${rel.toFixed(2)} грн i od niepowiązanych (12,5%) ${unrel.toFixed(2)} грн w tej samej proporcji.`,
          confidence: 'niski',
          argument: `Tego dnia przychody od podmiotu powiązanego i niepowiązanego razem przekroczyły wspólny próg ${t.toLocaleString(APP_LOCALE)} грн. Stawka nadwyżki zależy od kolejności uzyskania przychodów, a kolejności w ciągu dnia nie znamy.`,
          legalBasis:
            'art. 12 ust. 1 pkt 4 ustawy o zryczałtowanym podatku dochodowym (Dz.U. 2026 poz. 1585); stanowisko MF z 10.12.2026 r. (chronologia)',
          doubts:
            'Brak potwierdzenia kolejności przychodów z tego samego dnia. Jeśli wyciąg bankowy albo dokumenty pokazują kolejność, wybierz „Popraw” i wskaż, która grupa była pierwsza.',
          fingerprint,
          decision,
          blocking: !resolved,
          amounts: { related: rel, unrelated: unrel, above: crossing },
        })
        if (!resolved)
          blockers.push({
            date,
            type: 'proposal',
            proposalKey: pKey,
            text: `Przychody z ${date} od powiązanych i niepowiązanych przekraczają próg w tym samym dniu – czeka na decyzję księgowej (propozycja: podział proporcjonalny).`,
          })
      } else thresholdBatch(pos, source)
      for (const x of neg) correction(x, source)
    }
  }

  rules.delete('RYCZ-STAWKA-ZAPISU')
  if (cum.business !== 0 && cum.private !== 0) rules.add('RYCZ-ZRODLA-ODREBNIE')
  if (aboveRelated && aboveUnrelated) {
    rules.add('RYCZ-MIESZANE-KOLEJNOSC')
    notes.push(
      'Nadwyżka ponad próg pochodzi od podmiotów powiązanych i niepowiązanych – przypisano ją w kolejności dat uzyskania przychodu (stanowisko MF z 10.12.2026 r.).',
    )
  }
  for (const k of Object.keys(byRate)) if (Math.abs(byRate[k]) < 0.005) delete byRate[k]
  const pkt4 = (s: RyczaltSource) => {
    const threshold = thresholdFor(s, opts.spouseDeclaration)
    return { total: round2(cum[s]), threshold, above: round2(Math.max(0, cum[s] - threshold)) }
  }
  // linie w kolejności wejścia (wynik nie zależy od kolejności, ale ekran pokazuje zapisy po swojemu)
  const lines = entries.map(e => lineById.get(e.id)!).filter(Boolean)
  return {
    lines,
    byRate,
    pkt4: { business: pkt4('business'), private: pkt4('private') },
    ip17,
    rulesUsed: [...rules],
    notes,
    blockers,
    proposals,
  }
}

/** Okres powiązania kontrahenta (historia zmian: każdy wpis ma daty obowiązywania). */
export interface RelationPeriod {
  related: boolean
  /** podstawa powiązania (art. 23m ust. 1 pkt 4 i ust. 2 ustawy o PIT), np. „udział 25% w kapitale” */
  basis?: string | null
  valid_from: string
  valid_to?: string | null
}

/** Czy kontrahent był podmiotem powiązanym w danym dniu (ostatni pasujący okres wygrywa; brak okresu = niepowiązany). */
export function relatedOn(periods: RelationPeriod[], date: string): boolean {
  let hit: RelationPeriod | null = null
  for (const p of periods) {
    if (p.valid_from <= date && (!p.valid_to || date <= p.valid_to)) {
      if (!hit || p.valid_from >= hit.valid_from) hit = p
    }
  }
  return hit?.related ?? false
}

export interface PrivateRentalResult {
  byRate: Record<string, number>
  notes: string[]
  rulesUsed: string[]
  /** nadwyżka ponad próg (bez IP 17%) */
  above: number
  /** z sum rocznych nie da się ustalić stawki nadwyżki – trzeba podać podział */
  needsSplit: boolean
  /** dopuszczalny zakres kwoty nadwyżki od podmiotu powiązanego (15%) */
  splitRange: { min: number; max: number } | null
  /** braki: dopóki są, zeznania nie da się zapisać */
  blockers: string[]
}

/**
 * Najem prywatny (art. 6 ust. 1a) z kwot rocznych – PIT-28 w kalkulatorze zeznania.
 * `revenue` to cały przychód z najmu; `relatedRevenue` i `ipRelatedRevenue` to jego części od podmiotu powiązanego.
 * O stawce nadwyżki decyduje chronologia uzyskania przychodów (stanowisko MF), więc z samych sum rocznych przy
 * przychodach mieszanych ponad próg nie zgadujemy: użytkownik podaje, ile z nadwyżki pochodzi od podmiotu
 * powiązanego (`aboveRelated`, 15%); reszta nadwyżki – 12,5%. Bez tego zwracamy blokadę.
 */
export function privateRentalRates(o: {
  year: number
  revenue: number
  relatedRevenue?: number
  ipRelatedRevenue?: number
  spouseDeclaration?: boolean
  /** część nadwyżki ponad próg od podmiotu powiązanego (z historii wpłat); null – nie podano */
  aboveRelated?: number | null
}): PrivateRentalResult {
  const newRules = o.year >= RYCZALT_RELATED_FROM_YEAR
  const ip = newRules ? Math.min(Math.max(0, o.revenue), Math.max(0, o.ipRelatedRevenue ?? 0)) : 0
  const pkt4 = round2(Math.max(0, o.revenue - ip))
  const rel = newRules ? Math.min(pkt4, Math.max(0, o.relatedRevenue ?? 0)) : 0
  const rest = round2(pkt4 - rel)
  const t = thresholdFor('private', o.spouseDeclaration)
  const above = round2(Math.max(0, pkt4 - t))
  const rules = new Set<string>(['RYCZ-PKT4-PROG'])
  if (o.spouseDeclaration) rules.add('RYCZ-MALZONKOWIE-200K')
  const notes: string[] = []
  const blockers: string[] = []
  const byRate: Record<string, number> = {}
  const put = (rate: number, v: number) => {
    if (Math.abs(v) >= 0.005) byRate[key(rate)] = round2((byRate[key(rate)] ?? 0) + v)
  }
  put(8.5, pkt4 - above)
  if (ip > 0) {
    put(17, ip)
    rules.add('RYCZ-IP-POWIAZANY-17')
    rules.add('RYCZ-IP17-POZA-PROGIEM')
  }
  let needsSplit = false
  let splitRange: PrivateRentalResult['splitRange'] = null
  if (above > 0) {
    if (rel === 0) put(12.5, above)
    else if (rest === 0) {
      put(15, above)
      rules.add('RYCZ-PKT4-POWIAZANY-15')
    } else {
      // przychody mieszane ponad próg: kwota od powiązanego w nadwyżce musi wynikać z kolejności wpłat
      rules.add('RYCZ-MIESZANE-KOLEJNOSC')
      rules.add('RYCZ-MIESZANE-ROCZNE')
      splitRange = { min: round2(Math.max(0, above - rest)), max: round2(Math.min(rel, above)) }
      const a = o.aboveRelated
      if (a === null || a === undefined || !Number.isFinite(a)) {
        needsSplit = true
        blockers.push(
          `Przychód z najmu przekracza próg ${t.toLocaleString(APP_LOCALE)} грн i pochodzi od podmiotu powiązanego i od innych najemców. Stawka nadwyżki (15% albo 12,5%) zależy od kolejności wpłat – podaj, ile z nadwyżki ${above.toFixed(2)} грн pochodzi od podmiotu powiązanego (od ${splitRange.min.toFixed(2)} do ${splitRange.max.toFixed(2)} грн).`,
        )
      } else if (a < splitRange.min - 0.004 || a > splitRange.max + 0.004) {
        needsSplit = true
        blockers.push(
          `Część nadwyżki od podmiotu powiązanego musi wynosić od ${splitRange.min.toFixed(2)} do ${splitRange.max.toFixed(2)} грн.`,
        )
      } else {
        put(15, a)
        put(12.5, above - a)
        rules.add('RYCZ-PKT4-POWIAZANY-15')
        notes.push(
          'Nadwyżkę ponad próg podzielono wg podanej kwoty od podmiotu powiązanego (kolejność wpłat – stanowisko MF).',
        )
      }
    }
  }
  return { byRate, notes, rulesUsed: [...rules], above, needsSplit, splitRange, blockers }
}
