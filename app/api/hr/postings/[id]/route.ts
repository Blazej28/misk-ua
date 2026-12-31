import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { UI } from '@/lib/hr/posting/posting-texts'
import { postingDbError } from '@/lib/hr/posting/db'
import { proposalPatch, type PostingProposal } from '@/lib/hr/posting/self-core'
import { A1_REMINDER_COLS } from '@/lib/hr/posting/core'
import { clearTiers } from '@/lib/hr/documents/tiers'
import { todayInPoland } from '@/lib/hr/posting/today'

export const dynamic = 'force-dynamic'

/** DELETE – usuwa delegowanie z rejestru. */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = createServiceRoleClient()
  const { data: row, error } = await supabase.from('hr_postings').select('id, company_id').eq('id', id).maybeSingle()
  if (error) return postingDbError(error)
  if (!row) return NextResponse.json({ error: UI.errors.notFound }, { status: 404 })
  const auth = await requireHrAccess(row.company_id as string, { write: true })
  if (auth.error) return auth.error
  const { error: e2 } = await supabase.from('hr_postings').delete().eq('id', id)
  if (e2) return postingDbError(e2)
  return NextResponse.json({ ok: true })
}

/**
 * PATCH { action: 'apply_proposal' | 'dismiss_proposal' } – dane odczytane przez MiSKę ze skanu A1 / potwierdzenia
 * zgłoszenia: „Wpisz dane” przenosi numer i daty do delegowania, „Odrzuć” usuwa propozycję.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const b = (await request.json().catch(() => ({}))) as { action?: string }
  const supabase = createServiceRoleClient()
  const { data: row, error } = await supabase
    .from('hr_postings')
    .select('id, company_id, ai_proposal, a1_valid_until')
    .eq('id', id)
    .maybeSingle()
  if (error) return postingDbError(error)
  if (!row) return NextResponse.json({ error: UI.errors.notFound }, { status: 404 })
  const auth = await requireHrAccess(row.company_id as string, { write: true })
  if (auth.error) return auth.error
  const proposal = row.ai_proposal as PostingProposal | null
  if (b.action === 'apply_proposal' && proposal) {
    const patch = proposalPatch(proposal, todayInPoland())
    const reset =
      patch.a1_valid_until && patch.a1_valid_until !== row.a1_valid_until ? clearTiers(A1_REMINDER_COLS) : {}
    const { error: e2 } = await supabase
      .from('hr_postings')
      .update({ ...patch, ...reset, ai_proposal: null, updated_at: new Date().toISOString() })
      .eq('id', id)
    if (e2) return postingDbError(e2)
    return NextResponse.json({ ok: true, applied: patch })
  }
  if (b.action === 'dismiss_proposal') {
    const { error: e2 } = await supabase.from('hr_postings').update({ ai_proposal: null }).eq('id', id)
    if (e2) return postingDbError(e2)
    return NextResponse.json({ ok: true })
  }
  return NextResponse.json({ error: UI.errors.notFound }, { status: 400 })
}
