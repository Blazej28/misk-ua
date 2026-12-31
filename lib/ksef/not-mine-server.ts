import type { SessionUser } from '@/lib/session'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { ACCOUNTANT_ROLES, OWNER_ROLES, companyName, companyUsers, notifyUsers } from '@/lib/documents/flow-server'
import { isCompanyAccountant } from '@/lib/braki/server'
import { safeErrorText } from '@/lib/security/safe-error'
import { forgetInvoiceInWarehouse } from '@/lib/warehouse/store'
import {
  canReportNotMine,
  confirmUpdate,
  notMineReasonLabel,
  reportUpdate,
  withdrawUpdate,
  type NotMineReason,
} from './not-mine-core'

type Row = Record<string, unknown>
type Result = { ok: true; invoice: Row; waiting?: boolean } | { error: string; status: number }

const TABLE = 'ksef_imported_invoices'
const quiet = (p: Promise<unknown>) => p.catch(e => console.error('[ksef/not-mine]', (e as Error).message))
const who = (u: SessionUser) => (u.name || u.email || 'Osoba').slice(0, 120)
const label = (inv: Row) => `${inv.invoice_number || 'bez numeru'} (${inv.seller_name || 'nieznany sprzedawca'})`

/**
 * Zapis tylko wtedy, gdy zgłoszenie i księgowanie są takie jak przy odczycie (dwie osoby albo dwa okna naraz:
 * faktura zaksięgowana w międzyczasie nie może zniknąć z kosztów bez księgowej).
 */
async function save(inv: Row, update: Row): Promise<Result> {
  let q = createServiceRoleClient()
    .from(TABLE)
    .update(update)
    .eq('id', String(inv.id))
    .eq('booking_type', String(inv.booking_type ?? 'none'))
  q = inv.not_mine_at ? q.eq('not_mine_at', String(inv.not_mine_at)) : q.is('not_mine_at', null)
  q = inv.not_mine_confirmed_at ? q.not('not_mine_confirmed_at', 'is', null) : q.is('not_mine_confirmed_at', null)
  const { data, error } = await q.select('*').maybeSingle()
  if (error) return { error: safeErrorText(error.message), status: 400 }
  if (!data)
    return { error: 'Ta faktura właśnie zmieniła się w innym oknie. Odśwież stronę i spróbuj ponownie.', status: 409 }
  // Towar z odrzuconej faktury schodzi ze stanu, a z przywróconej wraca przy następnym przeglądzie faktur
  if ((inv.review_status === 'rejected') !== (data.review_status === 'rejected'))
    await quiet(forgetInvoiceInWarehouse(String(inv.company_id), String(inv.id)))
  return { ok: true, invoice: data as Row }
}

/** Czy fakturę zapłacono z konta firmy (powiązana operacja z wyciągu)? Błąd odczytu = nie zgadujemy. */
async function paidFromBank(inv: Row): Promise<boolean> {
  const { data, error } = await createServiceRoleClient()
    .from('purchase_invoice_payments')
    .select('id')
    .eq('ksef_invoice_id', String(inv.id))
    .limit(1)
  if (error) throw new Error(error.message)
  return !!data?.length
}

export async function reportNotMine(
  user: SessionUser,
  inv: Row,
  o: { reason: NotMineReason; note: string },
): Promise<Result> {
  if (!canReportNotMine(inv))
    return { error: 'Zgłosić można tylko fakturę zakupową, która przyszła z KSeF', status: 400 }
  if (inv.not_mine_confirmed_at) return { error: 'Księgowa już potwierdziła to zgłoszenie', status: 409 }
  const companyId = String(inv.company_id)
  const [byAccountant, accountants, bankPaid] = await Promise.all([
    isCompanyAccountant(user, companyId),
    companyUsers(companyId, ACCOUNTANT_ROLES, user.id),
    paidFromBank(inv),
  ])
  const update = reportUpdate(inv, {
    ...o,
    userId: user.id,
    userName: who(user),
    byAccountant,
    bankPaid,
    now: new Date().toISOString(),
  })
  const r = await save(inv, update)
  if ('error' in r) return r
  if (!byAccountant && accountants.length)
    await quiet(
      companyName(companyId).then(name =>
        notifyUsers(companyId, accountants, {
          title: `${name}: „To nie moja faktura” – ${label(inv)}`,
          body: `${who(user)}: ${notMineReasonLabel(o.reason)}${o.note ? ` – ${o.note}` : ''}. Otwórz fakturę i potwierdź zgłoszenie.`,
          link: `/ksef/${inv.id}`,
          kind: 'ksef_not_mine',
          ref: { ksef_invoice_id: inv.id },
        }),
      ),
    )
  return { ...r, waiting: !update.not_mine_confirmed_at && (byAccountant || accountants.length > 0) }
}

/** Zgłoszenie potwierdza księgowa. W firmie bez księgowej robi to sam właściciel: inaczej czekałoby bez końca. */
export async function canConfirmNotMine(user: SessionUser, companyId: string): Promise<boolean> {
  if (await isCompanyAccountant(user, companyId)) return true
  const [accountants, owners] = await Promise.all([
    companyUsers(companyId, ACCOUNTANT_ROLES),
    companyUsers(companyId, OWNER_ROLES),
  ])
  return !accountants.length && owners.includes(user.id)
}

export async function confirmNotMine(user: SessionUser, inv: Row): Promise<Result> {
  const companyId = String(inv.company_id)
  if (!inv.not_mine_at) return { error: 'Tej faktury nikt nie zgłosił', status: 400 }
  if (inv.not_mine_confirmed_at) return { ok: true, invoice: inv }
  if (!(await canConfirmNotMine(user, companyId))) return { error: 'Zgłoszenie potwierdza księgowa firmy', status: 403 }
  if (inv.booking_type && inv.booking_type !== 'none') {
    const month = String(inv.booking_date ?? inv.issue_date ?? '').slice(0, 7)
    const { data: closed, error } = await createServiceRoleClient()
      .from('month_closings')
      .select('month')
      .eq('company_id', companyId)
      .eq('month', month)
      .eq('status', 'closed')
      .limit(1)
    if (error) return { error: safeErrorText(error.message), status: 400 }
    if (closed?.length)
      return {
        error: `Faktura jest zaksięgowana w zamkniętym miesiącu ${month.slice(5, 7)}.${month.slice(0, 4)}. Otwórz go w „Zamknięciu miesiąca” i potwierdź ponownie.`,
        status: 409,
      }
  }
  const r = await save(inv, confirmUpdate({ userId: user.id, userName: who(user), now: new Date().toISOString() }))
  if ('error' in r) return r
  const by = String(inv.not_mine_by ?? '')
  if (by && by !== user.id)
    await quiet(
      notifyUsers(companyId, [by], {
        title: `Księgowa potwierdziła: to nie Wasza faktura – ${label(inv)}`,
        body: 'Faktura jest poza kosztami, VAT i płatnościami. Jeśli sprzedawca jeszcze nie wie, wyślij mu gotowe pismo z karty faktury.',
        link: `/ksef/${inv.id}`,
        kind: 'ksef_not_mine',
        ref: { ksef_invoice_id: inv.id },
      }),
    )
  return r
}

export async function withdrawNotMine(user: SessionUser, inv: Row): Promise<Result> {
  if (!inv.not_mine_at) return { error: 'Tej faktury nikt nie zgłosił', status: 400 }
  const companyId = String(inv.company_id)
  if (inv.not_mine_confirmed_at && !(await canConfirmNotMine(user, companyId)))
    return { error: 'Zgłoszenie potwierdziła już księgowa – tylko ona może je cofnąć', status: 403 }
  return save(inv, withdrawUpdate(inv, new Date().toISOString()))
}

/** Odhaczenie kroku: napisano do sprzedawcy / zgłoszono nadużycie w Aplikacji Podatnika KSeF. */
export async function markNotMineStep(inv: Row, step: 'seller' | 'ksef', done: boolean): Promise<Result> {
  if (!inv.not_mine_at) return { error: 'Tej faktury nikt nie zgłosił', status: 400 }
  const now = new Date().toISOString()
  return save(inv, {
    [step === 'seller' ? 'not_mine_seller_notified_at' : 'not_mine_ksef_reported_at']: done ? now : null,
    updated_at: now,
  })
}

/** „Tak, to zakup firmy” – odpowiedź na pytanie o płatność spoza konta firmy. */
export async function confirmOwnPurchase(inv: Row): Promise<Result> {
  if (inv.not_mine_at) return { error: 'Faktura jest zgłoszona jako nie nasza', status: 409 }
  return save(inv, { own_check: 'ours', updated_at: new Date().toISOString() })
}

/**
 * Oznacza fakturę pytaniem „Czy to zakup firmy?” i powiadamia właściciela. Kolejne pytania dopisują się do jednego
 * nieprzeczytanego powiadomienia.
 */
export async function askOwnPurchase(inv: { id: string; company_id: string }): Promise<boolean> {
  const db = createServiceRoleClient()
  const { data, error } = await db
    .from(TABLE)
    .update({ own_check: 'ask' })
    .eq('id', inv.id)
    .is('own_check', null)
    .is('not_mine_at', null)
    .eq('booking_type', 'none')
    .select('id, invoice_number, seller_name')
  if (error) throw new Error(error.message)
  if (!data?.length) return false
  const { data: open, error: openError } = await db
    .from('client_notifications')
    .select('id')
    .eq('company_id', inv.company_id)
    .eq('status', 'unread')
    .eq('metadata->>kind', 'ksef_own_check')
    .limit(1)
  // Nie wiadomo, czy powiadomienie już jest: lepiej nie wysłać drugiego (pytanie i tak widać na panelu)
  if (openError || open?.length) return true
  await quiet(
    companyUsers(inv.company_id, OWNER_ROLES).then(to =>
      notifyUsers(inv.company_id, to, {
        title: `Czy to zakup firmy? ${label(data[0] as Row)}`,
        body: 'Faktura z KSeF jest już zapłacona, ale tej płatności nie ma na koncie firmy. Jeśli to zakup prywatny, kliknij „To nie moja faktura”.',
        link: '/client/potrzebujemy',
        kind: 'ksef_own_check',
        ref: { ksef_invoice_id: inv.id },
      }),
    ),
  )
  return true
}
