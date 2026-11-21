import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { checkPdf, PDF_MAX_BYTES } from '@/lib/bank/pdf'
import { sameCompany } from '@/lib/tax/info-pdf'
import { readTaxInfoPdf } from '@/lib/tax/info-pdf-ai'
import { saveObligations } from '@/lib/tax/save'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/**
 * POST /api/tax-obligations/import (multipart: file, company_id, force?)
 * „Informacja o zobowiązaniach podatkowych” od księgowej w PDF: rozpoznaje firmę, okres i kwoty,
 * zapisuje je jako zatwierdzone i wysłane (dokument księgowej jest zatwierdzeniem), zamyka miesiąc
 * („Podatki do zapłaty”), powiadamia o kwocie do zapłaty i dopasowuje przelewy z wyciągu.
 * Gdy dokument wygląda na inną firmę, nic nie zapisuje (409), chyba że force=1.
 */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'Wyślij plik PDF' }, { status: 400 })
  const companyId = String(form.get('company_id') ?? '')
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  const file = form.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Brak pliku' }, { status: 400 })
  if (file.size > PDF_MAX_BYTES) return NextResponse.json({ error: 'PDF jest za duży (maks. 4 MB)' }, { status: 400 })
  const buf = new Uint8Array(await file.arrayBuffer())
  const invalid = checkPdf(buf)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })

  let info
  try {
    info = await readTaxInfoPdf(buf)
  } catch (e) {
    return NextResponse.json({ error: `Nie udało się odczytać PDF: ${(e as Error).message}` }, { status: 502 })
  }
  if (!info.isTaxInfo) return NextResponse.json({ error: 'To nie wygląda na informację o zobowiązaniach podatkowych od księgowej' }, { status: 422 })
  if (!info.items.length) return NextResponse.json({ error: info.warnings[0] ?? 'W dokumencie nie znaleziono kwot do zapłaty', info }, { status: 422 })

  const supabase = createServiceRoleClient()
  const { data: company } = await supabase.from('companies').select('name, nip').eq('id', companyId).maybeSingle()
  const match = sameCompany(info, company ?? {})
  if (match === false && form.get('force') !== '1') {
    return NextResponse.json(
      { error: `Dokument dotyczy firmy „${info.company ?? info.nip}”, a wybrana jest „${company?.name ?? ''}”. Wybierz właściwą firmę albo zapisz mimo to.`, info, mismatch: true },
      { status: 409 },
    )
  }

  const note = [
    `Z informacji podatkowej (PDF: ${file.name.slice(0, 120)})`,
    info.issued ? `z ${new Date(info.issued).toLocaleDateString('pl-PL')}` : null,
    info.author ? `sporządziła: ${info.author}` : null,
  ]
    .filter(Boolean)
    .join(', ')
  const byMonth = new Map<string, typeof info.items>()
  for (const it of info.items) byMonth.set(it.period, [...(byMonth.get(it.period) ?? []), it])
  let matched = 0
  const saved: { period: string; tax_type: string; amount: number; due_date: string | null }[] = []
  for (const [month, items] of byMonth) {
    const r = await saveObligations({
      companyId,
      month,
      send: true,
      userId: g.access.user.id,
      items: items.map(it => ({ tax_type: it.tax_type, amount: it.amount, due_date: it.due_date, account_number: it.account_number, notes: note })),
    })
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: 500 })
    matched += r.matched
    saved.push(...items.map(it => ({ period: month, tax_type: it.tax_type, amount: it.amount, due_date: it.due_date })))
  }
  return NextResponse.json({ ok: true, company: info.company, period: info.period, items: saved, matched, warnings: info.warnings, company_match: match })
}
