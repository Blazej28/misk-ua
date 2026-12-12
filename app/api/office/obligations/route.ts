import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireAccountantPanel } from '@/lib/auth/company-access'
import { companyFormSummary } from '@/lib/tax-forms'
import { saveObligations, type CleanItem } from '@/lib/tax/save'
import { paymentState } from '@/lib/tax/match'
import { zusDueDay } from '@/lib/zus/status'
import { OBLIGATION_TYPES, OBLIGATION_TYPE_SET, suggestedTemplates, type Template } from '@/lib/office/core'
import { inScope, officeCompanies, officeStaff } from '@/lib/office/server'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const round2 = (n: number) => Math.round(n * 100) / 100
const cleanAccount = (v: unknown) => (v ? String(v).replace(/[^\d ]/g, '').trim().slice(0, 40) || null : null)
const parseAmount = (v: unknown) => round2(Number(String(v ?? '').replace(/\s/g, '').replace(',', '.')))

/**
 * GET /api/office/obligations?month=YYYY-MM — Składki i podatki klientów (panel biura):
 * wszystkie firmy biura z szablonem pozycji, zobowiązaniami okresu i ustawieniami przypomnień.
 * Firma bez zapisanego szablonu dostaje podpowiedź wg formy prawnej, opodatkowania, VAT i pracowników.
 */
export async function GET(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const month = request.nextUrl.searchParams.get('month') ?? ''
  if (!MONTH_RE.test(month)) return NextResponse.json({ error: 'Nieprawidłowy okres' }, { status: 400 })
  const companies = await officeCompanies(u.scope).catch(e => (e as Error).message)
  if (typeof companies === 'string') return NextResponse.json({ error: companies }, { status: 500 })
  const ids = companies.map(c => c.id)
  const inIds = ids.length ? ids : ['__none__']
  const supabase = createServiceRoleClient()
  const [tpl, obl, settings, emp, staff] = await Promise.all([
    supabase.from('tax_obligation_templates').select('*').in('company_id', inIds),
    supabase.from('tax_obligations').select('*').in('company_id', inIds).eq('month', month),
    supabase.from('office_client_settings').select('*').in('company_id', inIds),
    supabase.from('employees').select('company_id').in('company_id', inIds).limit(10000),
    officeStaff(ids),
  ])
  if (tpl.error) return NextResponse.json({ error: safeErrorText(tpl.error?.message) }, { status: 500 })
  const hasEmp = new Set((emp.data ?? []).map(r => r.company_id as string))
  const rows = companies.map(c => {
    const saved = (tpl.data ?? []).filter(t => t.company_id === c.id)
    const templates: Template[] = saved.length
      ? saved.map(t => ({
          tax_type: t.tax_type,
          cycle: t.cycle,
          due_day: t.due_day,
          account_number: t.account_number,
          default_amount: t.default_amount === null ? null : Number(t.default_amount),
          active: t.active,
        }))
      : suggestedTemplates({ ...c, employees: hasEmp.has(c.id) }).map(type => ({
          tax_type: type,
          cycle: 'monthly' as const,
          due_day: type === 'ZUS' ? zusDueDay(c.legal_form) : OBLIGATION_TYPES.find(t => t.type === type)?.day ?? 20,
          account_number: null,
          default_amount: null,
          active: true,
        }))
    templates.sort((a, b) => OBLIGATION_TYPES.findIndex(t => t.type === a.tax_type) - OBLIGATION_TYPES.findIndex(t => t.type === b.tax_type))
    const obligations = (obl.data ?? [])
      .filter(o => o.company_id === c.id)
      .map(o => ({ ...o, amount: Number(o.amount), paid_amount: Number(o.paid_amount || 0), payment_state: paymentState(Number(o.amount), Number(o.paid_amount || 0)) }))
    return {
      id: c.id,
      name: c.name,
      nip: c.nip,
      tax_form: companyFormSummary(c as Parameters<typeof companyFormSummary>[0]),
      templates,
      template_saved: saved.length > 0,
      obligations,
      settings: (settings.data ?? []).find(s => s.company_id === c.id) ?? null,
    }
  })
  return NextResponse.json({ month, companies: rows, staff }, { headers: { 'Cache-Control': 'no-store' } })
}

/**
 * POST — akcje panelu biura:
 *  { action: 'save', month, send, entries: [{ company_id, items: [{ tax_type, amount, due_date, account_number }] }] }
 *     zapisuje szkice albo (send=true) zatwierdza i wysyła klientom – każdemu jego pozycje (powiadomienie w aplikacji);
 *  { action: 'templates', company_id, templates: [...] } – szablon pozycji klienta;
 *  { action: 'settings', company_ids, patch: { accountant_user_id?, hr_user_id?, tax_reminder_days?, documents_reminder_day? } }.
 */
export async function POST(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const body = await request.json().catch(() => ({}))
  const supabase = createServiceRoleClient()

  if (body.action === 'save') {
    const month = String(body.month ?? '')
    if (!MONTH_RE.test(month)) return NextResponse.json({ error: 'Nieprawidłowy okres' }, { status: 400 })
    const send = body.send === true
    const entries: { company_id: string; items: Record<string, unknown>[] }[] = Array.isArray(body.entries) ? body.entries.slice(0, 500) : []
    const results: { company_id: string; saved?: number; matched?: number; error?: string }[] = []
    for (const e of entries) {
      if (!inScope(u.scope, e.company_id)) {
        results.push({ company_id: e.company_id, error: 'Brak dostępu do firmy' })
        continue
      }
      const items: CleanItem[] = []
      let bad: string | null = null
      for (const it of Array.isArray(e.items) ? e.items : []) {
        const type = String(it.tax_type ?? '')
        if (!OBLIGATION_TYPE_SET.has(type)) bad = `Nieznana pozycja: ${type}`
        if (String(it.amount ?? '').trim() === '') continue
        const amount = parseAmount(it.amount)
        if (!Number.isFinite(amount) || amount < 0) bad = `Nieprawidłowa kwota ${type}`
        const due = it.due_date ? String(it.due_date) : null
        if (due && !DATE_RE.test(due)) bad = `Nieprawidłowy termin ${type}`
        items.push({ tax_type: type, amount, due_date: due, account_number: cleanAccount(it.account_number), notes: it.notes ? String(it.notes).slice(0, 1000) : null })
      }
      if (bad) {
        results.push({ company_id: e.company_id, error: bad })
        continue
      }
      if (!items.length) continue
      const r = await saveObligations({ companyId: e.company_id, month, items, send, userId: u.user.id })
      results.push('error' in r ? { company_id: e.company_id, error: r.error } : { company_id: e.company_id, saved: r.saved.length, matched: r.matched })
    }
    return NextResponse.json({ ok: true, send, results })
  }

  if (body.action === 'templates') {
    const companyId = String(body.company_id ?? '')
    if (!inScope(u.scope, companyId)) return NextResponse.json({ error: 'Brak dostępu do firmy' }, { status: 403 })
    const list: Record<string, unknown>[] = Array.isArray(body.templates) ? body.templates : []
    const rows = []
    for (const t of list) {
      const type = String(t.tax_type ?? '')
      if (!OBLIGATION_TYPE_SET.has(type)) return NextResponse.json({ error: `Nieznana pozycja: ${type}` }, { status: 400 })
      const day = Math.round(Number(t.due_day))
      if (!(day >= 1 && day <= 31)) return NextResponse.json({ error: `Dzień terminu 1–31 (${type})` }, { status: 400 })
      const raw = String(t.default_amount ?? '').trim()
      const amount = raw === '' ? null : parseAmount(raw)
      if (amount !== null && (!Number.isFinite(amount) || amount < 0)) return NextResponse.json({ error: `Nieprawidłowa kwota ${type}` }, { status: 400 })
      rows.push({
        company_id: companyId,
        tax_type: type,
        cycle: t.cycle === 'quarterly' ? 'quarterly' : 'monthly',
        due_day: day,
        account_number: cleanAccount(t.account_number),
        default_amount: amount,
        active: t.active !== false,
        updated_at: new Date().toISOString(),
      })
    }
    const types = [...new Set(rows.map(r => r.tax_type))]
    if (types.length !== rows.length) return NextResponse.json({ error: 'Każda pozycja może wystąpić raz' }, { status: 400 })
    let del = supabase.from('tax_obligation_templates').delete().eq('company_id', companyId)
    if (types.length) del = del.not('tax_type', 'in', `(${types.join(',')})`)
    const { error: delErr } = await del
    if (delErr) return NextResponse.json({ error: safeErrorText(delErr?.message) }, { status: 500 })
    if (rows.length) {
      const { error } = await supabase.from('tax_obligation_templates').upsert(rows, { onConflict: 'company_id,tax_type' })
      if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 500 })
    }
    return NextResponse.json({ ok: true, saved: rows.length })
  }

  if (body.action === 'settings') {
    const ids: string[] = (Array.isArray(body.company_ids) ? body.company_ids : [body.company_id]).filter((id: unknown): id is string => typeof id === 'string')
    if (!ids.length || ids.some(id => !inScope(u.scope, id))) return NextResponse.json({ error: 'Brak dostępu do firmy' }, { status: 403 })
    const p = body.patch ?? {}
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString(), updated_by: u.user.id }
    if ('accountant_user_id' in p) patch.accountant_user_id = p.accountant_user_id ? String(p.accountant_user_id) : null
    if ('hr_user_id' in p) patch.hr_user_id = p.hr_user_id ? String(p.hr_user_id) : null
    if ('tax_reminder_days' in p) {
      const d = p.tax_reminder_days === null || p.tax_reminder_days === '' ? null : Math.round(Number(p.tax_reminder_days))
      if (d !== null && !(d >= 1 && d <= 60)) return NextResponse.json({ error: 'Przypomnienie: od 1 do 60 dni po terminie' }, { status: 400 })
      patch.tax_reminder_days = d
    }
    if ('documents_reminder_day' in p) {
      const d = p.documents_reminder_day === null || p.documents_reminder_day === '' ? null : Math.round(Number(p.documents_reminder_day))
      if (d !== null && !(d >= 1 && d <= 28)) return NextResponse.json({ error: 'Dzień dostarczenia dokumentów: od 1 do 28' }, { status: 400 })
      patch.documents_reminder_day = d
    }
    if (Object.keys(patch).length <= 2) return NextResponse.json({ error: 'Brak zmian' }, { status: 400 })
    const { error } = await supabase.from('office_client_settings').upsert(
      ids.map(company_id => ({ company_id, ...patch })),
      { onConflict: 'company_id' },
    )
    if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 500 })
    return NextResponse.json({ ok: true, updated: ids.length })
  }

  return NextResponse.json({ error: 'Nieznana akcja' }, { status: 400 })
}
