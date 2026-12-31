import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadInvoice } from '../shared'
import { checkKsefSkipReason } from '@/lib/ksef/skip-reason'

export const dynamic = 'force-dynamic'

/** Statusy, przy których faktura już jest (albo jedzie) w KSeF — nie ma czego pomijać. */
const IN_KSEF = ['queued', 'sending', 'processing', 'accepted']

/**
 * POST /api/invoicing/invoices/[id]/ksef-skip — body { skip: boolean, reason?: string }.
 * Faktura z datą wystawienia od 2027-01-01: powód wymagany, zapisany w ksef_skip_reason.
 * skip=true: „Nie wysyłaj do KSeF” (np. archiwalna faktura z innego programu, po terminie) — znika z paska
 * „Faktury poza KSeF” i z wysyłki zbiorczej. skip=false: cofnięcie.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return apiError(404, 'invoice_not_found')
  const g = await guardCompany(inv.company_id, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as { skip?: boolean; reason?: unknown }
  const skip = !!body.skip
  if (skip && IN_KSEF.includes(inv.ksef_status))
    return NextResponse.json({ error: 'Ta faktura jest już w KSeF albo w trakcie wysyłki.' }, { status: 400 })
  // Faktura dla konsumenta (art. 106ga ust. 2 pkt 4) – poza obowiązkiem KSeF, powód niewymagany
  const why = checkKsefSkipReason(inv.issue_date as string | null, body.reason, inv.buyer_id_type === 'NONE')
  if (skip && why.error) return NextResponse.json({ error: why.error, code: 'reason_required' }, { status: 400 })
  const { error } = await createServiceRoleClient()
    .from('sales_invoices')
    .update(
      skip
        ? { ksef_skipped_at: new Date().toISOString(), ksef_skipped_by: g.user.id, ksef_skip_reason: why.reason }
        : { ksef_skipped_at: null, ksef_skipped_by: null, ksef_skip_reason: null },
    )
    .eq('id', id)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true, skipped: skip })
}
