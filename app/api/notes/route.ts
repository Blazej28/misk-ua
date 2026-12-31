import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { migration160Error } from '@/lib/db-missing-160'
import { cleanNote, nextNoteNumber } from '@/lib/notes/core'
import { formatAccount } from '@/lib/invoicing/validators'

export const dynamic = 'force-dynamic'

/** GET ?company_id – noty obciążeniowe i uznaniowe firmy (najnowsze najpierw). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, 'invoices')
  if (g.error) return g.error
  const { data, error } = await createServiceRoleClient()
    .from('accounting_notes')
    .select(
      'id, kind, number, issue_date, due_date, counterparty_name, counterparty_nip, reason, title, total, currency, status, paid_at',
    )
    .eq('company_id', companyId!)
    .order('issue_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(500)
  if (error) return migration160Error(error)!
  return NextResponse.json({ notes: data ?? [] }, { headers: { 'Cache-Control': 'no-store' } })
}

/** POST { company_id, ...nota } – wystawia notę z kolejnym numerem w roku (NO/…, NU/…). */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = String(body.company_id ?? '')
  const g = await guardCompany(companyId, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  const c = cleanNote(body)
  if ('errors' in c) return NextResponse.json({ error: c.errors[0], errors: c.errors }, { status: 400 })
  const supabase = createServiceRoleClient()
  if (!c.note.bank_account && c.note.kind === 'debit') {
    // Rachunek do zapłaty: domyślny rachunek firmy (jak na fakturach)
    const { data: acc } = await supabase
      .from('company_bank_accounts')
      .select('account_number, status')
      .eq('company_id', companyId)
      .order('is_default', { ascending: false })
      .order('created_at')
      .limit(3)
    const a = (acc ?? []).find((x: { status?: string }) => x.status !== 'rejected') as
      { account_number?: string } | undefined
    if (a?.account_number) c.note.bank_account = formatAccount(a.account_number)
  }
  const year = Number(c.note.issue_date.slice(0, 4))
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: existing, error: e1 } = await supabase
      .from('accounting_notes')
      .select('number')
      .eq('company_id', companyId)
      .eq('kind', c.note.kind)
      .like('number', `%/${year}`)
    if (e1) return migration160Error(e1)!
    const number = nextNoteNumber(
      (existing ?? []).map(r => r.number as string),
      c.note.kind,
      year,
    )
    const { data, error } = await supabase
      .from('accounting_notes')
      .insert({ ...c.note, company_id: companyId, number, created_by: g.user.id })
      .select('id, number')
      .single()
    if (!error) return NextResponse.json(data)
    if (error.code !== '23505') return migration160Error(error)!
  }
  return NextResponse.json({ error: 'Nie udało się nadać numeru – spróbuj ponownie' }, { status: 409 })
}
