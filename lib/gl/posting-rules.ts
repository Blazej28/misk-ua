import { synthetic } from './chart'
import type { GlEntryInput, GlLineInput } from './auto'

/**
 * Propozycje dekretów: ocena pewności, zapamiętane wybory księgowej i nauka na poprawkach.
 * - zakup (ZAK z KSeF): konto kosztu dla dostawcy (NIP) – jak księgowa ostatnio poprawiła,
 * - wyciąg (BANK): konto zamiast „249 do wyjaśnienia” dla kontrahenta z wyciągu (nazwa).
 * Funkcje są czyste; reguły trzyma tabela gl_posting_rules.
 */

export interface PostingRule {
  kind: 'purchase' | 'bank'
  match_key: string
  match_label?: string | null
  account_number: string
  hits: number
}

export type Proposal = GlEntryInput & { ai_confidence?: number | null; ai_reason?: string | null }

/** Konta, które nie są „kontem decyzji” w zakupie (VAT, rozrachunek z dostawcą). */
const PURCHASE_FIXED = new Set(['221', '202'])
/** Konta stałe w dowodzie bankowym (rachunek, rozrachunki z fakturami, przelewy własne). */
const BANK_FIXED = new Set(['130', '139', '201', '202'])

export function normName(s?: string | null): string {
  return String(s ?? '')
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\b(sp|z|o|oo|s\.?a|spolka|sa|ltd|gmbh|inc|sk|sp\.k|s\.c)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 80)
}

const kindOf = (e: Pick<GlEntryInput, 'source_key'>): 'purchase' | 'bank' | null =>
  e.source_key?.startsWith('ksefz:') ? 'purchase' : e.source_key?.startsWith('bank:') ? 'bank' : null

/** Klucz reguły dla dowodu: NIP dostawcy albo znormalizowana nazwa kontrahenta z wyciągu. */
export function ruleKey(
  e: Pick<GlEntryInput, 'source_key' | 'counterparty_nip' | 'counterparty_name'>,
): { kind: 'purchase' | 'bank'; key: string } | null {
  const kind = kindOf(e)
  if (kind === 'purchase') return e.counterparty_nip ? { kind, key: e.counterparty_nip } : null
  if (kind === 'bank') {
    const k = normName(e.counterparty_name)
    return k.length >= 3 ? { kind, key: k } : null
  }
  return null
}

/** Zapis „decyzyjny” dowodu: konto kosztu w zakupie albo konto do wyjaśnienia (249) w wyciągu. */
function decisionLine(e: Pick<GlEntryInput, 'source_key' | 'lines'>): GlLineInput | undefined {
  const kind = kindOf(e)
  if (kind === 'purchase') return e.lines.find(l => l.side === 'Wn' && !PURCHASE_FIXED.has(synthetic(l.account_number)))
  if (kind === 'bank') return e.lines.find(l => !BANK_FIXED.has(synthetic(l.account_number)) && !l.settlement_doc)
  return undefined
}

/** Reguła z poprawki księgowej: konto decyzyjne zmienione względem propozycji. */
export function learnFromEdit(before: Proposal, after: Pick<GlEntryInput, 'lines'>): Omit<PostingRule, 'hits'> | null {
  const k = ruleKey(before)
  if (!k) return null
  const was = decisionLine(before)
  const now = decisionLine({ source_key: before.source_key, lines: after.lines })
  if (!now || !now.account_number) return null
  if (was && was.account_number === now.account_number) return null
  return {
    kind: k.kind,
    match_key: k.key,
    match_label: before.counterparty_name ?? null,
    account_number: now.account_number,
  }
}

/** Ocena pewności i uzasadnienie dla propozycji ze schematu (przed regułami). */
export function baseConfidence(p: Proposal): { confidence: number; reason: string } {
  const key = p.source_key ?? ''
  if (key.startsWith('sale:'))
    return { confidence: 98, reason: 'Faktura sprzedaży wystawiona w aplikacji: schemat 201 / 700 / 222' }
  if (key.startsWith('wydanie:'))
    return { confidence: 98, reason: 'Dzień wydania towaru z faktury zaliczkowej: schemat 840 / 700' }
  if (key.startsWith('ksefs:'))
    return { confidence: 92, reason: 'Faktura sprzedaży z KSeF spoza aplikacji: schemat 201 / 700 / 222' }
  if (key.startsWith('pay:')) return { confidence: 95, reason: 'Lista płac: 404 / 231 i składki pracodawcy 405 / 229' }
  if (key.startsWith('dep:'))
    return { confidence: 99, reason: 'Amortyzacja z ewidencji środków trwałych (plan bilansowy)' }
  if (key.startsWith('ksefz:')) {
    const acc = decisionLine(p)?.account_number
    const def = acc === '402' && /^Zakup$/.test(p.description)
    return def
      ? {
          confidence: 60,
          reason: 'Zakup bez kategorii kosztu: domyślnie 402 usługi obce. Sprawdź konto albo użyj podpowiedzi AI.',
        }
      : { confidence: 85, reason: `Konto ${acc} z kategorii kosztu przypisanej do faktury` }
  }
  if (key.startsWith('bank:')) {
    const open = p.lines.find(l => synthetic(l.account_number) === '249')
    if (open)
      return {
        confidence: 40,
        reason:
          'Operacja bez dopasowanej faktury: konto 249 do wyjaśnienia. Wskaż konto (system zapamięta kontrahenta) albo użyj podpowiedzi AI.',
      }
    if (p.lines.some(l => synthetic(l.account_number) === '139'))
      return { confidence: 90, reason: 'Przelew między własnymi rachunkami (139)' }
    return { confidence: 95, reason: 'Zapłata dopasowana do faktur (rozrachunki 201 / 202)' }
  }
  return { confidence: 80, reason: 'Dowód utworzony ręcznie' }
}

/** Podmienia konto decyzyjne wg zapamiętanych reguł i ustawia pewność z uzasadnieniem. */
export function applyRules(proposals: Proposal[], rules: PostingRule[]): Proposal[] {
  const by = new Map(rules.map(r => [`${r.kind}|${r.match_key}`, r]))
  return proposals.map(p => {
    // Konto wybrane przez księgową przy księgowaniu faktury (ma już pewność i uzasadnienie) – bez reguł
    if (p.ai_confidence != null && p.ai_reason) return p
    const base = baseConfidence(p)
    const k = ruleKey(p)
    const rule = k ? by.get(`${k.kind}|${k.key}`) : undefined
    const line = decisionLine(p)
    if (!rule || !line) return { ...p, ai_confidence: base.confidence, ai_reason: base.reason }
    const lines = p.lines.map(l =>
      l === line
        ? {
            ...l,
            account_number: rule.account_number,
            description: l.description?.startsWith('Do wyjaśnienia') ? null : l.description,
          }
        : l,
    )
    const confidence = Math.min(97, 85 + Math.min(rule.hits, 4) * 3)
    const who =
      k!.kind === 'purchase'
        ? `dostawcy ${p.counterparty_name ?? k!.key}`
        : `kontrahenta „${p.counterparty_name ?? k!.key}”`
    return {
      ...p,
      lines,
      ai_confidence: confidence,
      ai_reason: `Konto ${rule.account_number} zapamiętane z poprawek księgowej dla ${who} (${rule.hits} ${rule.hits === 1 ? 'raz' : 'razy'})`,
    }
  })
}

/** Odpowiedź modelu z podpowiedzią konta (JSON) → konto z planu kont albo null. */
export function parseAiSuggestion(
  text: string,
  known: Set<string>,
): { account: string; confidence: number; reason: string } | null {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return null
  try {
    const j = JSON.parse(m[0]) as { account?: unknown; confidence?: unknown; reason?: unknown }
    const account = String(j.account ?? '').trim()
    if (!known.has(account)) return null
    const confidence = Math.max(0, Math.min(90, Math.round(Number(j.confidence) || 0)))
    return {
      account,
      confidence,
      reason: String(j.reason ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 300),
    }
  } catch {
    return null
  }
}

export { decisionLine }
