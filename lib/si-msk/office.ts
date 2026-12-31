import { tool } from 'ai'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { accountantCompanyIds } from '@/lib/auth/company-access'
import { REMINDER_TZ } from '@/lib/si-msk/assistant-actions-texts'
import { safeInternalHref, type MiskaAssistantAction } from '@/lib/si-msk/assistant-actions-core'
import { localParts } from '@/lib/si-msk/reminders-core'
import { addDays } from '@/lib/si-msk/cash-forecast-core'
import { withEffectiveDue } from '@/lib/tax/due-dates'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * Etap 9 MiSKi: MiSKa dla biura. Księgowa pyta „co u klientów?” – MiSKa przegląda WSZYSTKIE firmy, w których osoba
 * jest księgową (company_users), i układa listę pilnych spraw: podatki po terminie / do 7 dni / niewysłane klientowi,
 * dokumenty do sprawdzenia, szkice ze zdjęć, sprawy klientów czekające na odpowiedź. „Przejdź do klienta X” przełącza
 * firmę w aplikacji. Tylko odczyt (liczniki). Plik identyczny w PL, SK i UA.
 */

export interface OfficeRow {
  id: string
  name: string
  taxOverdue: number
  taxSoon: number
  taxUnsent: number
  docs: number
  photos: number
  cases: number
  oldestCaseHours: number
}

export function officeScore(r: OfficeRow): number {
  return (
    r.taxOverdue * 50 +
    r.cases * 20 +
    Math.min(r.oldestCaseHours, 96) +
    r.taxSoon * 10 +
    r.taxUnsent * 8 +
    r.docs * 2 +
    r.photos
  )
}

export function officeText(rows: OfficeRow[], max = 15): string {
  const busy = rows.filter(r => officeScore(r) > 0).sort((a, b) => officeScore(b) - officeScore(a))
  const sum = (k: keyof OfficeRow) => rows.reduce((s, r) => s + (r[k] as number), 0)
  if (!busy.length)
    return `Przejrzane firmy klientów: ${rows.length}. Nic pilnego: brak podatków po terminie, dokumentów do sprawdzenia i spraw czekających na odpowiedź.`
  return [
    `Przejrzane firmy klientów: ${rows.length}. Razem: podatki po terminie ${sum('taxOverdue')}, do zapłaty w 7 dni ${sum('taxSoon')}, niewysłane klientom ${sum('taxUnsent')}, dokumenty do sprawdzenia ${sum('docs')}, szkice ze zdjęć ${sum('photos')}, sprawy klientów czekające na odpowiedź ${sum('cases')}.`,
    'Najpilniejsze (id firmy do „przejdz”):',
    ...busy.slice(0, max).map(r => {
      const p = [
        r.taxOverdue && `podatki po terminie ${r.taxOverdue}`,
        r.cases && `sprawy czekają ${r.cases} (najdłużej ${r.oldestCaseHours} h)`,
        r.taxSoon && `podatki do 7 dni ${r.taxSoon}`,
        r.taxUnsent && `niewysłane klientowi ${r.taxUnsent}`,
        r.docs && `dokumenty do sprawdzenia ${r.docs}`,
        r.photos && `szkice ze zdjęć ${r.photos}`,
      ].filter(Boolean)
      return `- ${r.name} [id ${r.id}]: ${p.join(', ')}`
    }),
    busy.length > max ? `…i ${busy.length - max} innych firm z drobniejszymi sprawami.` : '',
    'Odpowiadając: najpierw 2–3 najpilniejsze firmy, krótko; zaproponuj przejście do pierwszej.',
  ]
    .filter(Boolean)
    .join('\n')
}

const count = (rows: { company_id: string }[] | null | undefined) => {
  const m = new Map<string, number>()
  for (const r of rows ?? []) m.set(String(r.company_id), (m.get(String(r.company_id)) ?? 0) + 1)
  return m
}

export async function officeRows(db: SupabaseClient, userId: string, now = new Date()): Promise<OfficeRow[]> {
  const ids = (await accountantCompanyIds(userId)).slice(0, 300)
  if (!ids.length) return []
  const today = localParts(now, REMINDER_TZ).date
  const week = addDays(today, 7)
  const chunks: string[][] = []
  for (let i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100))
  const all = async <T>(f: (c: string[]) => PromiseLike<{ data: T[] | null; error: unknown }>) =>
    (await Promise.all(chunks.map(c => f(c)))).flatMap(r => (r.error ? [] : (r.data ?? [])))
  const [names, taxes, docs, photos, cases] = await Promise.all([
    all<{ id: string; name: string }>(c => db.from('companies').select('id, name').in('id', c)),
    all<{ company_id: string; tax_type: string; due_date: string | null; sent_at: string | null }>(c =>
      allRows(
        db
          .from('tax_obligations')
          .select('company_id, tax_type, due_date, sent_at')
          .in('company_id', c)
          .in('status', ['pending', 'overdue', 'partially_paid'])
          .lte('due_date', week),
      ),
    ),
    all<{ company_id: string }>(c =>
      allRows(
        db
          .from('documents')
          .select('company_id')
          .in('company_id', c)
          .in('status', ['received', 'to_verify', 'to_clarify']),
      ),
    ),
    all<{ company_id: string }>(c =>
      allRows(
        db.from('ksef_imported_invoices').select('company_id').in('company_id', c).eq('photo_review_status', 'pending'),
      ),
    ),
    all<{ company_id: string; waiting_since: string | null }>(c =>
      allRows(
        db
          .from('message_threads')
          .select('company_id, waiting_since')
          .in('company_id', c)
          .in('case_status', ['new', 'waiting_accountant']),
      ),
    ),
  ])
  const due = withEffectiveDue(taxes)
  const d = count(docs)
  const ph = count(photos)
  return ids.map(id => {
    const t = due.filter(x => String(x.company_id) === id)
    const cs = cases.filter(x => String(x.company_id) === id)
    const oldest = cs.reduce(
      (m, x) =>
        x.waiting_since ? Math.max(m, Math.round((now.getTime() - Date.parse(x.waiting_since)) / 3600000)) : m,
      0,
    )
    return {
      id,
      name: names.find(n => String(n.id) === id)?.name ?? id,
      taxOverdue: t.filter(x => x.due_date && x.due_date < today).length,
      taxSoon: t.filter(x => x.due_date && x.due_date >= today).length,
      taxUnsent: t.filter(x => !x.sent_at).length,
      docs: d.get(id) ?? 0,
      photos: ph.get(id) ?? 0,
      cases: cs.length,
      oldestCaseHours: oldest,
    }
  })
}

export function officeTool(o: { supabase: SupabaseClient; userId: string; actions: MiskaAssistantAction[] }) {
  return tool({
    description:
      'MiSKa dla biura rachunkowego: przegląd WSZYSTKICH firm klientów tej księgowej naraz. akcja „przeglad”: „co u klientów?”, „co mam dziś w biurze?”, „który klient czeka?” – podatki po terminie i do 7 dni, ' +
      'niewysłane klientom, dokumenty do sprawdzenia, szkice ze zdjęć, sprawy klientów czekające na odpowiedź, posortowane od najpilniejszych. ' +
      'akcja „przejdz”: przełącza aplikację na firmę klienta (id z przeglądu albo nazwa) i opcjonalnie otwiera ekran (ścieżka z „/”, np. /tax-obligations, /all-documents, /messages).',
    inputSchema: z.object({
      akcja: z.enum(['przeglad', 'przejdz']),
      firma: z.string().max(120).optional().nullable().describe('id firmy z przeglądu albo jej nazwa (dla „przejdz”)'),
      ekran: z.string().max(200).optional().nullable(),
    }),
    execute: async ({ akcja, firma, ekran }) => {
      const rows = await officeRows(o.supabase, o.userId)
      if (!rows.length) return 'Ta osoba nie jest księgową żadnej firmy klienta.'
      if (akcja === 'przeglad') return officeText(rows)
      const q = (firma ?? '').trim().toLowerCase()
      const hit =
        rows.find(r => r.id === firma) ??
        rows.find(r => r.name.toLowerCase() === q) ??
        rows.filter(r => q.length >= 3 && r.name.toLowerCase().includes(q))[0]
      if (!hit) return { ok: false, blad: 'Nie ma takiej firmy wśród klientów tej księgowej – dopytaj o nazwę.' }
      o.actions.push({
        type: 'switch-company',
        companyId: hit.id,
        name: hit.name,
        href: (ekran && safeInternalHref(ekran)) || null,
      })
      return { ok: true, firma: hit.name, uwaga: 'Przełączam firmę w aplikacji. Powiedz jednym zdaniem.' }
    },
  })
}
