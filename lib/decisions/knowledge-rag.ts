/**
 * Silnik uczenia MiSK – etap E: MiSKa korzysta tylko ze ZWERYFIKOWANEJ wiedzy księgowej (Accounting Intelligence 360,
 * pkt 7). Do promptu trafiają: reguły zatwierdzone przez specjalistę (wspólne, zanonimizowane), reguły TEJ firmy
 * i obowiązujące instrukcje księgowe dla AI. Nigdy: propozycje, robocze interpretacje ani wiedza innej firmy.
 * To wyszukiwanie w gotowej wiedzy (RAG), nie trenowanie modelu na danych klientów.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { DECISION_AREAS } from './core'
import { KNOWLEDGE_KINDS, knowledgeFor, type KnowledgeItem } from './knowledge-core'
import { lawWarningsFor } from './law-links-store'
import { todayInCountry } from '@/lib/today'

export const RAG_LIMITS = { items: 12, chars: 6000 }

export interface ActiveInstruction {
  area: string
  version: number
  text: string
}

const clean = (s: unknown, max: number) =>
  String(s ?? '')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, max)

const words = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/ł/g, 'l')
      .split(/[^a-z0-9]+/)
      .filter(w => w.length >= 3)
      // prosty rdzeń: pierwsze 5 liter („odliczę” i „odliczenie”, „paliwa” i „paliwo”)
      .map(w => w.slice(0, 5)),
  )

/** Dopasowanie do pytania: wspólne rdzenie słów (min. 3 litery) tytułu, treści i nazwy obszaru. */
function score(k: KnowledgeItem, q: Set<string>): number {
  if (!q.size) return 0
  const text = words(`${k.title} ${k.statement} ${DECISION_AREAS[k.area as keyof typeof DECISION_AREAS] ?? k.area}`)
  let s = 0
  for (const w of q) if (text.has(w)) s++
  return s
}

/**
 * Blok zweryfikowanej wiedzy dla firmy. Filtrowanie firmy robi knowledgeFor (wiedza innej firmy nigdy nie przechodzi);
 * dodatkowo odrzucamy każdy wpis z company_id innym niż ta firma (podwójne zabezpieczenie przed wyciekiem).
 */
export function verifiedKnowledgeBlock(
  items: KnowledgeItem[],
  instructions: ActiveInstruction[],
  q: { companyId: string; onDate: string; question?: string; lawWarnings?: Record<string, string> },
): string {
  const own = items.filter(k => !k.company_id || k.company_id === q.companyId)
  const areas = [...new Set(own.map(k => k.area))]
  const apply = areas.flatMap(area => knowledgeFor(own, { companyId: q.companyId, area, onDate: q.onDate }).apply)
  const qw = words(q.question ?? '')
  const ranked = apply
    .map((k, i) => ({ k, s: score(k, qw), i }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, RAG_LIMITS.items)
  const parts: string[] = []
  let used = 0
  for (const ins of instructions) {
    const part = `Instrukcja księgowa – ${DECISION_AREAS[ins.area as keyof typeof DECISION_AREAS] ?? ins.area} (wersja ${ins.version}): ${clean(ins.text, 1500)}`
    if (used + part.length > RAG_LIMITS.chars) break
    parts.push(part)
    used += part.length + 1
  }
  for (const { k } of ranked) {
    const who = k.company_id ? 'reguła tej firmy' : 'zatwierdzona przez specjalistę'
    const part = [
      `[${DECISION_AREAS[k.area as keyof typeof DECISION_AREAS] ?? k.area}] ${clean(k.title, 200)} (${KNOWLEDGE_KINDS[k.kind]}, ${who})`,
      `Treść: ${clean(k.statement, 1200)}`,
      k.exceptions ? `Wyjątki: ${clean(k.exceptions, 400)}` : '',
      k.legal_basis ? `Podstawa: ${clean(k.legal_basis, 300)}` : '',
      k.valid_from || k.valid_to ? `Obowiązuje: ${k.valid_from ?? '…'} – ${k.valid_to ?? '…'}` : '',
      q.lawWarnings?.[k.id] ? `Uwaga: ${clean(q.lawWarnings[k.id], 300)}` : '',
    ]
      .filter(Boolean)
      .join('\n')
    if (used + part.length > RAG_LIMITS.chars) break
    parts.push(part)
    used += part.length + 2
  }
  return parts.join('\n\n')
}

/** Odczyt z bazy (service_role). Błąd bazy albo brak tabel = pusta wiedza (MiSKa działa jak wcześniej). */
export async function loadVerifiedAccountingKnowledge(
  sb: SupabaseClient,
  companyId: string,
  question?: string,
  opts: { companyRules?: boolean } = {},
): Promise<string> {
  try {
    // Reguły firmy powstają z decyzji księgowej (kwoty, uzasadnienia) – tylko dla osób z dostępem do podatków.
    // Bez niego MiSKa dostaje wyłącznie ogólną wiedzę zatwierdzoną przez specjalistę (company_id = null).
    // Domyślnie bez reguł firmy (bezpieczniej): wywołujący musi jawnie potwierdzić dostęp do podatków
    const companyRules = opts.companyRules === true
    const cid = companyRules ? companyId.replace(/[^\w-]/g, '') : ''
    const base = sb
      .from('accounting_knowledge')
      .select('id, area, kind, company_id, title, statement, exceptions, legal_basis, valid_from, valid_to, level')
      .in('level', ['zatwierdzona_specjalista', 'regula_firmy'])
    const [{ data: items, error }, { data: ins }] = await Promise.all([
      (cid ? base.or(`company_id.is.null,company_id.eq.${cid}`) : base.is('company_id', null))
        .order('created_at', { ascending: false })
        .limit(300),
      sb.from('accounting_ai_instructions_active').select('area, version, text'),
    ])
    if (error || !items) return ''
    const lawWarnings = await lawWarningsFor(
      sb,
      items.map(i => i.id as string),
    ).catch(() => ({}))
    return verifiedKnowledgeBlock(items as KnowledgeItem[], (ins ?? []) as ActiveInstruction[], {
      companyId: cid,
      onDate: todayInCountry(),
      question,
      lawWarnings,
    })
  } catch {
    return ''
  }
}
