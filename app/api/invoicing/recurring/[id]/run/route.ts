import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { generateFromSchedule } from '@/lib/invoicing/recurring'
import { loadSchedule } from '../../shared'
import { todayWarsaw } from '@/lib/hr/contract-period'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * POST — utwórz kolejną fakturę z harmonogramu teraz (z datą najbliższego terminu).
 * body { decision } – odpowiedź na konflikt „jest już faktura za ten okres”: 'skip' (okres rozliczony, pomiń)
 * albo 'separate' (osobna usługa, wystaw mimo to). Bez decyzji konflikt wraca jako 409.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const s = await loadSchedule(id)
  if (!s) return apiError(404, 'schedule_not_found')
  const g = await guardCompany(s.company_id, 'invoices', undefined, 'recurring', true)
  if (g.error) return g.error
  const { decision, draft } = (await request.json().catch(() => ({}))) as { decision?: unknown; draft?: unknown }
  // „Utwórz teraz” przed terminem: faktura miałaby datę w przyszłości, więc najwyżej szkic do sprawdzenia
  const future = s.auto_issue && s.next_run > todayWarsaw() && decision !== 'skip'
  if (future && draft !== true)
    return NextResponse.json(
      {
        error: `Najbliższy termin to ${s.next_run}. Nie można teraz wystawić faktury z późniejszą datą. Powstanie sama w tym dniu.`,
        future: true,
      },
      { status: 409 },
    )
  const r = await generateFromSchedule(
    future ? { ...s, auto_issue: false } : s,
    decision === 'skip' || decision === 'separate' ? decision : undefined,
  )
  if (r.skipped) return NextResponse.json(r)
  if (r.conflict) return NextResponse.json({ error: r.error, conflict: r.conflict }, { status: 409 })
  if (!r.invoiceId) return NextResponse.json({ error: r.error ?? 'Nie udało się utworzyć faktury' }, { status: 400 })
  return NextResponse.json(r)
}
