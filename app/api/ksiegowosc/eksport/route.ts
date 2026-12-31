import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { logDataExport } from '@/lib/access-history'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { loadEntries } from '@/lib/gl/entries-server'
import {
  contractorsCsv,
  contractorsFromEntries,
  entriesCsv,
  symfoniaAms,
  toCp1250,
  type ExportContractor,
} from '@/lib/gl/export-formats'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

/** Kontrahenci firmy: z kartoteki, z faktur sprzedaży i z dekretów (bez powtórzeń po NIP albo nazwie). */
async function loadContractors(companyId: string, year: number): Promise<ExportContractor[]> {
  const supabase = createServiceRoleClient()
  const [rc, rs, entries] = await Promise.all([
    allRows(
      supabase
        .from('invoice_contractors')
        .select('name, nip, address, postal_code, city, email')
        .eq('company_id', companyId),
    ),
    allRows(
      supabase
        .from('sales_invoices')
        .select('buyer_name, buyer_nip, buyer_address, buyer_postal_code, buyer_city, buyer_email')
        .eq('company_id', companyId)
        .not('buyer_name', 'is', null),
    ),
    loadEntries(companyId, year),
  ])
  const map = new Map<string, ExportContractor>()
  const add = (c: ExportContractor) => {
    const nip = (c.nip ?? '').replace(/\D/g, '')
    const key = nip || c.name.toLowerCase().replace(/\s+/g, ' ').trim()
    const prev = map.get(key)
    if (!prev) map.set(key, { ...c, nip: nip || null })
    else {
      prev.address ??= c.address
      prev.city ??= c.city
      prev.email ??= c.email
    }
  }
  const addr = (a: unknown, p: unknown) => [a, p].filter(Boolean).join(', ') || null
  for (const c of rc.error ? [] : (rc.data ?? []))
    if (c.name) add({ name: c.name, nip: c.nip, address: addr(c.address, c.postal_code), city: c.city, email: c.email })
  for (const s of rs.error ? [] : (rs.data ?? []))
    add({
      name: s.buyer_name,
      nip: s.buyer_nip,
      address: addr(s.buyer_address, s.buyer_postal_code),
      city: s.buyer_city,
      email: s.buyer_email,
    })
  for (const c of contractorsFromEntries(entries)) add(c)
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl'))
}

/**
 * GET /api/ksiegowosc/eksport?company_id&year&format=symfonia|csv|kontrahenci
 * Pliki do przeniesienia ksiąg do Symfonii FK (import specjalny), enova365 i innych programów (CSV).
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const year = Number(sp.get('year'))
  const format = sp.get('format')
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!Number.isInteger(year) || year < 2020 || year > 2100) return apiError(400, 'invalid_year')
  try {
    const attach = async (body: BodyInit, type: string, name: string, count: number) => {
      await logDataExport(companyId!, g.access.user, `Eksport księgowy: ${name}`, count)
      return new NextResponse(body, {
        headers: {
          'Content-Type': type,
          'Content-Disposition': `attachment; filename="${name}"`,
          'Cache-Control': 'no-store',
          'X-Export-Count': String(count),
        },
      })
    }
    if (format === 'kontrahenci') {
      const list = await loadContractors(companyId!, year)
      return attach(contractorsCsv(list), 'text/csv; charset=utf-8', `kontrahenci-${year}.csv`, list.length)
    }
    const entries = await loadEntries(companyId!, year)
    if (!entries.length)
      return NextResponse.json({ error: `Brak zaksięgowanych dowodów w ${year} r.` }, { status: 404 })
    if (format === 'symfonia') {
      const text = symfoniaAms(entries)
      return attach(
        new Uint8Array(toCp1250(text)),
        'text/plain; charset=windows-1250',
        `symfonia-dekrety-${year}.txt`,
        entries.length,
      )
    }
    if (format === 'csv')
      return attach(entriesCsv(entries), 'text/csv; charset=utf-8', `dekrety-${year}.csv`, entries.length)
    return NextResponse.json({ error: 'Nieznany format' }, { status: 400 })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
