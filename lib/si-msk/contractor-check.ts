import { grossDue } from '@/lib/invoicing/due'
import { tool } from 'ai'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { contractorHref, loadContractors, type ContractorRow } from '@/lib/invoicing/contractors-list'
import { recordMatches } from '@/lib/si-msk/assistant-actions-core'
import {
  paymentFinding,
  paymentHistory,
  reportText,
  type Finding,
  type PayRow,
} from '@/lib/si-msk/contractor-check-core'
import { COUNTRY_CHECK } from '@/lib/si-msk/contractor-check-country'
import { memberCompanies } from '@/lib/si-msk/tax-answer'
import { canView, isOwnOnlyRole } from '@/lib/team'
import { allRows } from '@/lib/supabase/fetch-all'
import { todayInCountry } from '@/lib/today'

/**
 * Narzędzie MiSKI sprawdz_kontrahenta: „sprawdź X w KRD”, „czy X jest wiarygodny”, „czy mogę mu zaufać”.
 * Kontrahent z kartotek WSZYSTKICH firm osoby (najpierw bieżąca), a gdy go tam nie ma – numer z rejestru po nazwie (albo podany numer) → rejestry publiczne kraju (bez kluczy i opłat) + jak płaci tej firmie.
 * Płatne rejestry dłużników (KRD, BIG) nie są podłączone – raport podaje link i mówi to wprost.
 * Tylko czyta. Plik identyczny w PL, SK i UA (różnice kraju w contractor-check-country.ts).
 */

const today = () => todayInCountry()
const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '')

async function payRows(
  supabase: SupabaseClient,
  companyIds: string[],
  c: { id: string | null; name: string },
): Promise<PayRow[]> {
  const [app, ksef] = await Promise.all([
    allRows(
      supabase
        .from('sales_invoices')
        .select(
          'buyer_nip, buyer_tax_id, buyer_name, gross_total, corrections_total, paid_amount, currency, due_date, paid_at, payment_status, status, ksef_number',
        )
        .in('company_id', companyIds)
        .eq('status', 'issued'),
    ),
    allRows(
      supabase
        .from('ksef_imported_invoices')
        .select('buyer_nip, buyer_name, gross_amount, currency, due_date, payment_status, ksef_number')
        .in('company_id', companyIds)
        .eq('subject_type', 'Subject1')
        .neq('review_status', 'hidden'),
    ),
  ])
  if (app.error) throw new Error(app.error.message)
  const name = c.name.toLowerCase().trim()
  const mine = (ids: unknown[], n: unknown) =>
    c.id
      ? ids.some(x => digits(x) === c.id)
      : String(n ?? '')
          .toLowerCase()
          .trim() === name
  const appRows = (app.data ?? []).filter(r => mine([r.buyer_nip, r.buyer_tax_id], r.buyer_name))
  const own = new Set(appRows.map(r => r.ksef_number).filter(Boolean))
  return [
    ...appRows.map(r => ({
      gross: grossDue(r),
      paid: Number(r.paid_amount) || 0,
      currency: String(r.currency ?? ''),
      status: 'issued',
      payment: (r.payment_status as string | null) ?? null,
      due: (r.due_date as string | null) ?? null,
      paidAt: (r.paid_at as string | null) ?? null,
    })),
    ...(ksef.error ? [] : (ksef.data ?? []))
      .filter(r => (!r.ksef_number || !own.has(r.ksef_number)) && mine([r.buyer_nip], r.buyer_name))
      .map(r => ({
        gross: Number(r.gross_amount) || 0,
        paid: r.payment_status === 'paid' ? Number(r.gross_amount) || 0 : 0,
        currency: String(r.currency ?? ''),
        status: 'issued',
        payment: (r.payment_status as string | null) ?? null,
        due: (r.due_date as string | null) ?? null,
        paidAt: null,
      })),
  ]
}

interface Hit {
  c: ContractorRow
  companyId: string
  companyName: string
}

/** Firmy osoby z dostępem do faktur albo dokumentów; bieżąca pierwsza. Superadmin: tylko bieżąca. */
async function companiesFor(o: {
  userId: string | null
  companyId: string
  isSuperAdmin: boolean
}): Promise<{ id: string; name: string }[]> {
  if (!o.userId || o.isSuperAdmin) return [{ id: o.companyId, name: '' }]
  const all = await memberCompanies(o.userId, null, false).catch(() => [])
  // bez firm, w których osoba jest tylko „Pracownikiem” (widzi tam wyłącznie własne dokumenty)
  const ok = all.filter(
    c =>
      c.id === o.companyId ||
      (!isOwnOnlyRole(c.role) &&
        (canView(c.role, c.permissions, 'invoices') || canView(c.role, c.permissions, 'documents'))),
  )
  const list = [...ok.filter(c => c.id === o.companyId), ...ok.filter(c => c.id !== o.companyId)].slice(0, 15)
  return list.length ? list.map(c => ({ id: c.id, name: c.name })) : [{ id: o.companyId, name: '' }]
}

export async function contractorReport(
  supabase: SupabaseClient,
  o: { companyId: string; userId: string | null; isSuperAdmin: boolean },
  fraza: string,
): Promise<string> {
  const C = COUNTRY_CHECK
  const companies = await companiesFor(o)
  const lists = await Promise.all(
    companies.map(co => loadContractors(supabase, co.id).catch(() => [] as ContractorRow[])),
  )
  const hits: Hit[] = lists.flatMap((list, i) =>
    list
      .filter(c => recordMatches(fraza, { name: c.name, ids: [c.nip, c.tax_id] }))
      .map(c => ({ c, companyId: companies[i].id, companyName: companies[i].name })),
  )
  const keyOf = (h: Hit) => C.normalizeId(h.c.nip ?? h.c.tax_id) ?? `name:${h.c.name.toLowerCase().trim()}`
  const byKey = new Map<string, Hit[]>()
  for (const h of hits) byKey.set(keyOf(h), [...(byKey.get(keyOf(h)) ?? []), h])
  if (byKey.size > 1) {
    return [
      `Pasuje kilku kontrahentów (${byKey.size}) – zapytaj, którego sprawdzić (albo o ${C.idLabel}):`,
      ...[...byKey.values()].slice(0, 8).map((hs, i) => {
        const c = hs[0].c
        return `${i + 1}. ${c.name}${c.nip || c.tax_id ? `, ${C.idLabel} ${c.nip ?? c.tax_id}` : ''} (w firmie: ${hs.map(h => h.companyName || 'bieżąca').join(', ')})`
      }),
    ].join('\n')
  }
  const mine = [...byKey.values()][0] ?? []
  const c = mine[0]?.c ?? null
  let id = C.normalizeId(c ? (c.nip ?? c.tax_id) : fraza)
  let name = c?.name ?? (id ? `${C.idLabel} ${id}` : fraza)
  let fromRegistry = ''
  if (!c && !id) {
    // Nie ma go w żadnej firmie osoby: numer z rejestru po nazwie
    const found = await C.findByName(fraza).catch(() => null)
    if (found === null)
      return `Nie ma kontrahenta „${fraza}” w dokumentach i kartotekach firm tej osoby, a rejestr nie pozwala szukać po nazwie. Poproś o ${C.idLabel} – sprawdzę go od razu.`
    if (!found.length)
      return `Nie ma kontrahenta „${fraza}” w kartotekach firm tej osoby ani w rejestrze (${C.nameRegistry}). Sprawdź pisownię albo poproś o ${C.idLabel}.`
    if (found.length > 1)
      return [
        `„${fraza}” nie ma w kartotekach, w rejestrze (${C.nameRegistry}) pasuje kilka firm – zapytaj, którą sprawdzić:`,
        ...found.slice(0, 8).map((f, i) => `${i + 1}. ${f.name}, ${C.idLabel} ${f.id}`),
      ].join('\n')
    id = found[0].id
    name = found[0].name
    fromRegistry = ` (nie ma go w kartotekach – ${C.idLabel} znaleziony w rejestrze ${C.nameRegistry})`
  }
  const where = mine.length ? mine.map(h => h.companyName).filter(Boolean) : []
  const ownUrl = mine[0] ? contractorHref(mine[0].c.key) : '/invoices/contractors'
  const [registry, rows] = await Promise.all([
    id ? C.registry(id, c?.name ?? name).catch(() => [] as Finding[]) : Promise.resolve([] as Finding[]),
    mine.length
      ? payRows(supabase, [...new Set(mine.map(h => h.companyId))], { id, name: c?.name ?? '' }).catch(
          () => [] as PayRow[],
        )
      : Promise.resolve([] as PayRow[]),
  ])
  const purchases = mine.reduce((s, h) => s + h.c.purchases, 0)
  const purchasesGross = mine.reduce((s, h) => s + h.c.purchases_gross, 0)
  const last =
    mine
      .map(h => h.c.last_date)
      .filter(Boolean)
      .sort()
      .at(-1) ?? '—'
  const findings: Finding[] = [
    ...registry,
    ...(id
      ? []
      : [
          {
            source: 'Rejestry',
            url: ownUrl,
            level: 'info' as const,
            text: `W danych brak ${C.idLabel} tego kontrahenta – rejestrów nie sprawdzę bez numeru (dopytaj o niego).`,
          },
        ]),
    ...(mine.length ? [paymentFinding(paymentHistory(rows, today()), { url: ownUrl })] : []),
    ...(purchases
      ? [
          {
            source: 'Zakupy od niego (MiSK)',
            url: ownUrl,
            level: 'info' as const,
            text: `${purchases} faktur kosztowych na ${purchasesGross.toFixed(2)}, ostatni dokument ${last}.`,
          },
        ]
      : []),
    ...C.manual(id),
  ]
  const label = `${name}${where.length && (where.length > 1 || mine[0].companyId !== o.companyId) ? ` (kontrahent firmy: ${where.join(', ')})` : ''}${fromRegistry}`
  return reportText({
    name: label,
    idLabel: C.idLabel,
    id,
    findings,
    checkedAt: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
  })
}

export function contractorCheckTool(o: {
  supabase: SupabaseClient
  companyId: string
  userId: string | null
  isSuperAdmin: boolean
  missing: string[]
}) {
  return tool({
    description:
      `Sprawdza wiarygodność kontrahenta: „sprawdź X w ${COUNTRY_CHECK.debtRegisters}”, „czy X jest wiarygodny / wypłacalny”, „czy mogę mu zaufać”, „czy podwykonawca X ma długi”. ` +
      'Szuka go w kartotekach WSZYSTKICH firm tej osoby (po nazwie albo numerze), a gdy go tam nie ma – w rejestrze po nazwie; sprawdza darmowe rejestry publiczne kraju (status firmy, VAT, likwidacja, upadłość) i to, jak płaci faktury tej firmy. ' +
      `Płatne rejestry dłużników (${COUNTRY_CHECK.debtRegisters}) NIE są podłączone – wynik podaje do nich link. Zwraca ocenę i punkty z linkami do źródeł. Użyj ZAWSZE przy takim pytaniu, nawet bez numeru – nie odsyłaj osoby do rejestrów sama.`,
    inputSchema: z.object({
      fraza: z.string().min(2).max(100).describe(`Nazwa kontrahenta (fragment) albo ${COUNTRY_CHECK.idLabel}`),
    }),
    execute: async ({ fraza }) => {
      try {
        return await contractorReport(
          o.supabase,
          { companyId: o.companyId, userId: o.userId, isSuperAdmin: o.isSuperAdmin },
          fraza,
        )
      } catch (e) {
        o.missing.push(`Sprawdzenie kontrahenta: ${(e as Error)?.message?.slice(0, 120) ?? 'błąd'}`)
        return 'brak danych – nie udało się sprawdzić kontrahenta'
      }
    },
  })
}
