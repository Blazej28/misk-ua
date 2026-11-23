import { NextRequest, NextResponse } from 'next/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { generateFromSchedule } from '@/lib/invoicing/recurring'
import { loadSchedule } from '../../shared'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** POST — utwórz kolejną fakturę z harmonogramu teraz (z datą najbliższego terminu). */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const s = await loadSchedule(id)
  if (!s) return NextResponse.json({ error: 'Nie znaleziono harmonogramu' }, { status: 404 })
  const g = await guardCompany(s.company_id, 'invoices', undefined, 'recurring')
  if (g.error) return g.error
  const r = await generateFromSchedule(s)
  if (!r.invoiceId) return NextResponse.json({ error: r.error ?? 'Nie udało się utworzyć faktury' }, { status: 400 })
  return NextResponse.json(r)
}
