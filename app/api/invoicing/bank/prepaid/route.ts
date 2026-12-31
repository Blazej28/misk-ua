import { detectUaTaxId, sameUaSupplier, uaSupplierCode } from '@/lib/country/ua'
import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { cleanNip } from '@/lib/invoicing/validators'
import type { BankTx } from '@/lib/bank/matching'
import {
  guessSeller,
  markTopUp,
  prepaidAccount,
  prepaidSummaries,
  restartPrepaid,
  settlePrepaidAccount,
  unsettleInvoice,
} from '@/lib/bank/prepaid'
import { bankVisibility, txHiddenFromAccountant } from '@/lib/bank/accountant-visibility'
import { safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MIGRATION = 'Для передоплат постачальникам потрібно виконати в базі скрипт scripts/161-konta-przedplatowe.sql'
const BAD_CODE = 'Код постачальника: ЄДРПОУ має 8 цифр, РНОКПП – 10, ІПН платника ПДВ – 12'

const BAD_CHECK = 'Код ЄДРПОУ / РНОКПП постачальника має неправильну контрольну цифру'

/** Kod dostawcy z formularza: '' gdy pusty, null gdy błędny (zła długość albo cyfra kontrolna). */
function supplierCode(v: string | null | undefined): { code: string; error?: string } {
  if (!v || !String(v).trim()) return { code: '' }
  const code = uaSupplierCode(v)
  if (!code) return { code: '', error: BAD_CODE }
  if (detectUaTaxId(code)?.valid === false) return { code: '', error: BAD_CHECK }
  return { code }
}

const missing = (msg: string) => /supplier_prepaid_accounts|prepaid_account_id|does not exist|schema cache/i.test(msg)

/**
 * GET /api/invoicing/bank/prepaid?company_id[&tx_id] — konta przedpłatowe u dostawców: saldo, zasilenia, rozliczone faktury.
 *   Z tx_id dodatkowo lista dostawców z faktur zakupowych i podpowiedź, do którego pasuje ten wydatek (okno „Przedpłata u dostawcy”).
 */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams
  const companyId = p.get('company_id')
  const g = await guardCompany(companyId, undefined, 'bank')
  if (g.error) return g.error
  try {
    const vis = await bankVisibility(companyId!, g.access)
    const accounts = await prepaidSummaries(companyId!, vis)
    const txId = p.get('tx_id')
    if (!txId) return NextResponse.json({ accounts })
    const supabase = createServiceRoleClient()
    const { data: tx } = await supabase
      .from('bank_transactions')
      .select('id, title, counterparty_name, bank_account_id')
      .eq('id', txId)
      .eq('company_id', companyId!)
      .maybeSingle()
    const { data: inv } = await allRows(
      supabase
        .from('ksef_imported_invoices')
        .select('seller_name, seller_nip')
        .eq('company_id', companyId!)
        .eq('subject_type', 'Subject2')
        .not('seller_nip', 'is', null)
        .order('issue_date', { ascending: false }),
    )
    const seen = new Map<string, { seller_name: string | null; seller_nip: string | null }>()
    for (const r of inv ?? []) {
      const code = uaSupplierCode(r.seller_nip as string)
      if (code && !seen.has(code)) seen.set(code, { seller_name: (r.seller_name as string) ?? null, seller_nip: code })
    }
    const sellers = [...seen.values()].sort((a, b) => (a.seller_name ?? '').localeCompare(b.seller_name ?? '', 'uk'))
    const guess = tx && vis.sees(tx.bank_account_id) ? guessSeller(tx, sellers) : null
    return NextResponse.json({ accounts, sellers, guess })
  } catch (e) {
    const msg = (e as Error).message
    if (missing(msg)) return NextResponse.json({ accounts: [], migration: MIGRATION })
    return dbError(msg)
  }
}

interface Body {
  company_id?: string
  action?: 'create' | 'update' | 'settle' | 'unsettle' | 'delete'
  id?: string
  tx_id?: string
  invoice_id?: string
  payment_id?: string
  seller_name?: string
  seller_nip?: string | null
  title_hint?: string | null
  auto_settle?: boolean
  active?: boolean
  note?: string | null
  /** „Liczymy od” (RRRR-MM-DD); pusty = od pierwszego zasilenia */
  start_date?: string | null
}

const START_MIGRATION = 'Для дати «Рахуємо від» потрібно виконати в базі скрипт scripts/222-przedplaty-liczymy-od.sql'

/**
 * POST /api/invoicing/bank/prepaid
 *   { action: 'create', seller_name, seller_nip?, title_hint?, auto_settle?, tx_id? } — nowe konto (z tx_id: ten wydatek to pierwsze zasilenie)
 *   { action: 'update', id, ...pola } — zmiana danych, wyłączenie automatycznego rozliczania albo konta
 *   { action: 'update', id, start_date } — „Zacznij od tej daty”: starsze faktury zamknięte, saldo od zera, przeliczenie od nowa
 *   { action: 'settle', id?, invoice_id? } — rozlicz z salda czekające faktury (albo jedną wskazaną fakturę)
 *   { action: 'unsettle', payment_id } — cofnij rozliczenie jednej faktury z przedpłaty
 *   { action: 'delete', id } — usuń konto bez zasileń
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Body
  const companyId = body.company_id
  const g = await guardCompany(companyId, 'bank', undefined, undefined, true)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  try {
    if (body.action === 'create') {
      const name = (body.seller_name ?? '').trim().slice(0, 300)
      if (!name) return NextResponse.json({ error: 'Вкажіть назву постачальника' }, { status: 400 })
      const sc = supplierCode(body.seller_nip)
      if (sc.error) return NextResponse.json({ error: sc.error }, { status: 400 })
      const nip = sc.code
      let tx: BankTx | null = null
      if (body.tx_id) {
        const { data } = await supabase
          .from('bank_transactions')
          .select(
            'id, company_id, booking_date, amount, currency, counterparty_name, counterparty_account, title, status, matched_amount, bank_account_id',
          )
          .eq('id', body.tx_id)
          .eq('company_id', companyId!)
          .maybeSingle()
        if (!data || (await txHiddenFromAccountant(companyId!, g.access, data.bank_account_id)))
          return NextResponse.json({ error: 'Операцію не знайдено' }, { status: 404 })
        tx = {
          ...(data as unknown as BankTx),
          amount: Number(data.amount),
          matched_amount: Number(data.matched_amount ?? 0),
        }
        if (tx.amount >= 0)
          return NextResponse.json({ error: 'Поповненням передоплати може бути лише витрата' }, { status: 400 })
        if (tx.matched_amount > 0.005)
          return NextResponse.json({ error: 'Спочатку скасуйте зіставлення з рахунком' }, { status: 400 })
      }
      // Ten sam kod (ЄДРПОУ / РНОКПП, także ІПН tej samej firmy) = to samo konto (kolejne zasilenie)
      let id: string | null = null
      if (nip) {
        const { data: ex } = await supabase
          .from('supplier_prepaid_accounts')
          .select('id, seller_nip')
          .eq('company_id', companyId!)
          .not('seller_nip', 'is', null)
        id = ((ex ?? []).find(a => sameUaSupplier(a.seller_nip as string, nip))?.id as string) ?? null
      }
      if (!id) {
        const row: Record<string, unknown> = {
          company_id: companyId,
          seller_name: name,
          seller_nip: nip || null,
          title_hint: (body.title_hint ?? '').trim().slice(0, 100) || null,
          counterparty_account:
            tx?.counterparty_account?.replace(/\D/g, '').length &&
            tx.counterparty_account.replace(/\D/g, '').length >= 10
              ? tx.counterparty_account
              : null,
          auto_settle: body.auto_settle !== false,
          created_by: g.user.id,
          // Faktury sprzed pierwszego zasilenia nie wiszą jako „do zapłaty” – liczymy od tego dnia
          ...(tx ? { start_date: tx.booking_date } : {}),
        }
        let { data: created, error } = await supabase
          .from('supplier_prepaid_accounts')
          .insert(row)
          .select('id')
          .single()
        if (error && /start_date/.test(error.message)) {
          delete row.start_date
          ;({ data: created, error } = await supabase
            .from('supplier_prepaid_accounts')
            .insert(row)
            .select('id')
            .single())
        }
        if (error || !created) throw new Error(error?.message ?? 'Не вдалося зберегти рахунок передоплати')
        id = created.id as string
      }
      const account = await prepaidAccount(companyId!, id)
      if (!account) throw new Error('Не вдалося зберегти передоплату у постачальника')
      const r = tx ? await markTopUp(tx, account, g.user.id, account.auto_settle) : { settled: 0, amount: 0 }
      return NextResponse.json({ ok: true, id, ...r })
    }

    if (body.action === 'update') {
      const account = body.id ? await prepaidAccount(companyId!, body.id) : null
      if (!account) return NextResponse.json({ error: 'Передоплату у постачальника не знайдено' }, { status: 404 })
      const upd: Record<string, unknown> = { updated_at: new Date().toISOString() }
      if (typeof body.seller_name === 'string' && body.seller_name.trim())
        upd.seller_name = body.seller_name.trim().slice(0, 300)
      if (body.seller_nip !== undefined) {
        const sc = supplierCode(body.seller_nip)
        if (sc.error) return NextResponse.json({ error: sc.error }, { status: 400 })
        upd.seller_nip = sc.code || null
      }
      if (body.title_hint !== undefined) upd.title_hint = (body.title_hint ?? '').trim().slice(0, 100) || null
      if (typeof body.auto_settle === 'boolean') upd.auto_settle = body.auto_settle
      if (typeof body.active === 'boolean') upd.active = body.active
      if (body.note !== undefined) upd.note = (body.note ?? '').slice(0, 1000) || null
      const { error } = await supabase.from('supplier_prepaid_accounts').update(upd).eq('id', account.id)
      if (error) throw new Error(error.message)
      if (body.start_date !== undefined) {
        const d = (body.start_date ?? '').trim()
        if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d))
          return NextResponse.json({ error: 'Вкажіть дату у форматі РРРР-ММ-ДД' }, { status: 400 })
        try {
          const r = await restartPrepaid({ ...account, ...(upd as Partial<typeof account>) }, d || null, g.user.id)
          return NextResponse.json({ ok: true, ...r })
        } catch (e) {
          if (/start_date/.test(safeErrorText((e as Error).message)))
            return NextResponse.json({ error: START_MIGRATION }, { status: 400 })
          throw e
        }
      }
      return NextResponse.json({ ok: true })
    }

    if (body.action === 'settle') {
      let account = body.id ? await prepaidAccount(companyId!, body.id) : null
      if (body.invoice_id && !account) {
        // Strona faktury: konto dostawcy tej faktury
        const { data: inv } = await supabase
          .from('ksef_imported_invoices')
          .select('seller_nip')
          .eq('id', body.invoice_id)
          .eq('company_id', companyId!)
          .eq('subject_type', 'Subject2')
          .maybeSingle()
        const code = uaSupplierCode(inv?.seller_nip as string)
        if (code) {
          const { data: accs } = await supabase
            .from('supplier_prepaid_accounts')
            .select('id, seller_nip')
            .eq('company_id', companyId!)
            .not('seller_nip', 'is', null)
          const acc = (accs ?? []).find(a => sameUaSupplier(a.seller_nip as string, code))
          if (acc) account = await prepaidAccount(companyId!, acc.id as string)
        }
      }
      if (!account) return NextResponse.json({ error: 'Передоплату цього постачальника не знайдено' }, { status: 404 })
      const r = await settlePrepaidAccount(account, { invoiceId: body.invoice_id, userId: g.user.id })
      return NextResponse.json({ ok: true, ...r })
    }

    if (body.action === 'unsettle') {
      if (!body.payment_id) return NextResponse.json({ error: 'Зарахування не вказано' }, { status: 400 })
      await unsettleInvoice(companyId!, body.payment_id)
      return NextResponse.json({ ok: true })
    }

    if (body.action === 'delete') {
      const account = body.id ? await prepaidAccount(companyId!, body.id) : null
      if (!account) return NextResponse.json({ error: 'Передоплату у постачальника не знайдено' }, { status: 404 })
      const { count } = await supabase
        .from('bank_transactions')
        .select('id', { count: 'exact', head: true })
        .eq('prepaid_account_id', account.id)
      if (count)
        return NextResponse.json(
          {
            error:
              'Є поповнення. Спочатку біля кожного поповнення натисніть «Це не передоплата» або вимкніть передоплату.',
          },
          { status: 400 },
        )
      const { error } = await supabase.from('supplier_prepaid_accounts').delete().eq('id', account.id)
      if (error) throw new Error(error.message)
      return NextResponse.json({ ok: true })
    }
    return NextResponse.json({ error: 'Невідома дія' }, { status: 400 })
  } catch (e) {
    const msg = (e as Error).message
    if (missing(msg)) return NextResponse.json({ error: MIGRATION }, { status: 400 })
    return NextResponse.json({ error: safeErrorText(msg) }, { status: 400 })
  }
}
