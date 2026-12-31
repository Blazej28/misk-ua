import { APP_LOCALE } from '@/lib/country'
import { insertDocuments } from '@/lib/documents/store'
import { PAYROLL_NOTE } from '@/lib/documents/hr-only'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { sameCompany } from '@/lib/tax/info-pdf'
import {
  KIND_LABEL,
  payrollListName,
  personKey,
  splitPersonName,
  type AccountantPayroll,
  type AccountantPayrollKind,
} from './accountant-payroll'
import { readAccountantPayrollPdf } from './accountant-payroll-ai'
import { round2 } from '@/lib/utils'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'
import { txRpc } from '@/lib/supabase/tx-rpc'

export type PayrollImportResult =
  | {
      ok: true
      kind: AccountantPayrollKind
      kindLabel: string
      listId: string
      listName: string
      period: string
      people: number
      newEmployees: number
      gross: number
      toPay: number
      alreadyIncluded: boolean
      documentId: string | null
      warnings: string[]
      message: string
    }
  | { ok: false; status: number; error: string; notPayroll?: boolean; mismatch?: boolean }

const zl = (n: number) => n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' грн'
const lastDay = (period: string) => {
  const [y, m] = period.split('-').map(Number)
  return `${period}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`
}

/** Statusy, przy których lista jest po wypłacie: ponownie wgrany PDF jej nie nadpisuje. */
const CLOSED_LIST_STATUSES = ['paid', 'booked', 'archived']

/** Ten sam rachunek: ta sama osoba i numer rachunku. */
function sameBill(
  r: { employee_id: string; details: { bill_number?: string | null } },
  e: { employee_id: unknown; details: unknown },
): boolean {
  return (
    r.employee_id === e.employee_id &&
    ((e.details as { bill_number?: string | null } | null)?.bill_number ?? null) === (r.details.bill_number ?? null)
  )
}

/**
 * Lista płac / lista rachunków / rachunek od księgowej (PDF) → Kadry → Płace → „Listy wynagrodzeń”.
 * Lista jest już policzona przez księgową, więc zapisujemy ją jako „Zatwierdzona” (bez przeliczania w programie).
 * Brakujące osoby dopisujemy do Kadr → Pracownicy. PDF zostaje w „Moje dokumenty”.
 */
export async function importAccountantPayrollPdf(opts: {
  companyId: string
  bytes: Uint8Array
  fileName: string
  mime?: string
  userId: string
  force?: boolean
  documentId?: string | null
  read?: AccountantPayroll
}): Promise<PayrollImportResult> {
  let p: AccountantPayroll
  try {
    p = opts.read ?? (await readAccountantPayrollPdf(opts.bytes))
  } catch (e) {
    return { ok: false, status: 502, error: `Nie udało się odczytać PDF: ${(e as Error).message}` }
  }
  if (!p.isPayroll)
    return { ok: false, status: 422, error: 'To nie wygląda na listę płac ani rachunek', notPayroll: true }
  if (!p.people.length)
    return { ok: false, status: 422, error: p.warnings[0] ?? 'W dokumencie nie znaleziono osób z kwotami' }
  const period =
    p.period ?? (p.paymentDate ? p.paymentDate.slice(0, 7) : null) ?? p.people[0]?.billDate?.slice(0, 7) ?? null
  if (!period) return { ok: false, status: 422, error: 'Nie odczytano, za jaki miesiąc jest lista' }

  const supabase = createServiceRoleClient()
  const { data: company } = await supabase.from('companies').select('name, nip').eq('id', opts.companyId).maybeSingle()
  const match = sameCompany(p, company ?? {})
  if (match === false && !opts.force) {
    return {
      ok: false,
      status: 409,
      mismatch: true,
      error: `Dokument dotyczy firmy „${p.company ?? p.nip}”, a wybrana jest „${company?.name ?? ''}”. Wybierz właściwą firmę albo zapisz mimo to.`,
    }
  }

  // Pracownicy: dopasowanie po imieniu i nazwisku (w dowolnej kolejności), brakujących dopisujemy
  const { data: emps } = await allRows(
    supabase.from('employees').select('id, first_name, last_name').eq('company_id', opts.companyId),
  )
  const byKey = new Map<string, string>()
  for (const e of emps ?? []) byKey.set(personKey(`${e.first_name ?? ''} ${e.last_name ?? ''}`), e.id as string)
  let newEmployees = 0
  const label = KIND_LABEL[p.kind]
  for (const person of p.people) {
    const k = personKey(person.name)
    if (byKey.has(k)) continue
    const { first_name, last_name } = splitPersonName(person.name)
    const { data: created, error } = await supabase
      .from('employees')
      .insert({
        company_id: opts.companyId,
        first_name,
        last_name,
        status: 'active',
        contract_type: person.contract,
        notes: `Dopisany z dokumentu od księgowej (${label}${p.number ? ` ${p.number}` : ''}). Uzupełnij dane w Kadrach.`,
        created_by: opts.userId,
      })
      .select('id')
      .single()
    if (error || !created)
      return {
        ok: false,
        status: 500,
        error: `Nie udało się dopisać pracownika ${person.name}: ${error?.message ?? ''}`,
      }
    byKey.set(k, created.id as string)
    newEmployees++
  }

  // PDF w „Moje dokumenty” (gdy wgrany z przycisku „Wgraj PDF od księgowej”, a nie z Moich dokumentów)
  let documentId = opts.documentId ?? null
  const docNote = `${label}${p.number ? ` ${p.number}` : ''}${p.title ? ` „${p.title}”` : ''} za ${period.slice(5)}/${period.slice(0, 4)} – ${p.people.length} os.`
  if (!documentId) {
    const { data: dup } = await supabase
      .from('documents')
      .select('id')
      .eq('company_id', opts.companyId)
      .eq('original_file_name', opts.fileName)
      .eq('file_size', opts.bytes.byteLength)
      .limit(1)
      .maybeSingle()
    if (dup) documentId = dup.id as string
    else {
      try {
        const safe = opts.fileName.replace(/[^a-zA-Z0-9._-]/g, '_')
        const path = `documents/${opts.companyId}/${period.slice(0, 4)}/${period.slice(5)}/${Date.now()}-${safe}`
        await putPrivateFile(path, Buffer.from(opts.bytes), opts.mime || 'application/pdf')
        const now = new Date().toISOString()
        const { data: doc } = await insertDocuments(supabase, {
          company_id: opts.companyId,
          file_name: opts.fileName,
          original_file_name: opts.fileName,
          document_type: 'other',
          description: docNote,
          file_path: path,
          mime_type: opts.mime || 'application/pdf',
          file_size: opts.bytes.byteLength,
          status: 'received',
          uploaded_by: opts.userId,
          month: period,
          counterparty: 'Księgowa',
          verification_status: 'ok',
          verification_note: `${PAYROLL_NOTE}: ${docNote}. Zapisany w Kadry → Płace.`,
          is_test_data: false,
          created_at: now,
          updated_at: now,
        })
          .select('id')
          .single()
        documentId = (doc?.id as string) ?? null
      } catch (e) {
        console.error('[payroll-import] zapis PDF', e)
      }
    }
  } else {
    await supabase
      .from('documents')
      .update({
        description: docNote,
        month: period,
        verification_status: 'ok',
        verification_note: `${PAYROLL_NOTE}: ${docNote}. Zapisany w Kadry → Płace.`,
        updated_at: new Date().toISOString(),
      })
      .eq('id', documentId)
      .eq('company_id', opts.companyId)
  }

  const rows = p.people.map(person => ({
    company_id: opts.companyId,
    employee_id: byKey.get(personKey(person.name))!,
    contract_type: person.contract,
    civil_law_type:
      person.contract === 'civil_law'
        ? person.zusEmployee > 0
          ? 'full_zus'
          : person.health > 0
            ? 'healthcare_only'
            : 'no_contributions'
        : null,
    gross_salary: person.gross,
    bonuses: 0,
    other_earnings: 0,
    zus_employee: person.zusEmployee,
    social_security: person.zusEmployee,
    zus_employer: person.employerZus,
    zus_ppk: 0,
    pit_tax: person.pit,
    pit_tax_advanced: person.pit,
    pfron_contribution: 0,
    health_insurance: person.health,
    other_deductions: round2(Math.max(0, person.net - person.toPay)),
    net_salary: person.toPay,
    costs_amount: person.costs,
    status: 'approved',
    notes: person.billNumber ? `Rachunek ${person.billNumber}${person.billDate ? ` z ${person.billDate}` : ''}` : null,
    details: {
      name: person.name,
      source: 'accountant',
      bill_number: person.billNumber,
      bill_date: person.billDate,
      net: person.net,
      document_id: documentId,
    },
    created_by: opts.userId,
  }))

  // Pojedynczy rachunek, który już jest na wgranej liście rachunków za ten miesiąc – nic nie dublujemy
  const start = `${period}-01`
  if (p.kind === 'R') {
    const { data: lists } = await supabase
      .from('payroll_lists')
      .select('id, name')
      .eq('company_id', opts.companyId)
      .eq('pay_period_start', start)
    const ids = (lists ?? []).map(l => l.id as string)
    if (ids.length) {
      const { data: existing } = await rowsIn(ids, part =>
        supabase.from('payroll_entries').select('payroll_list_id, employee_id, details').in('payroll_list_id', part),
      )
      const found = (existing ?? []).find(e =>
        rows.some(
          r =>
            r.employee_id === e.employee_id &&
            (!r.details.bill_number ||
              (e.details as { bill_number?: string } | null)?.bill_number === r.details.bill_number),
        ),
      )
      const foundList = found && lists!.find(l => l.id === found.payroll_list_id)
      if (found && foundList && !/^Rachunki /.test(foundList.name as string)) {
        const gross = round2(rows.reduce((a, r) => a + r.gross_salary, 0))
        const toPay = round2(rows.reduce((a, r) => a + r.net_salary, 0))
        return {
          ok: true,
          kind: p.kind,
          kindLabel: label,
          listId: foundList.id as string,
          listName: foundList.name as string,
          period,
          people: rows.length,
          newEmployees,
          gross,
          toPay,
          alreadyIncluded: true,
          documentId,
          warnings: p.warnings,
          message: `Rachunek ${p.people[0].name} jest już na liście „${foundList.name}”. PDF zapisano w „Moje dokumenty”.`,
        }
      }
    }
  }

  // Lista: ta sama nazwa (np. ponownie wgrana poprawiona lista) → zastępujemy pozycje
  let listName =
    p.kind === 'R'
      ? `Rachunki ${period.slice(5)}/${period.slice(0, 4)} (od księgowej)`
      : payrollListName({ ...p, period })
  let existingList: { id: string } | null = null
  // Lista już wypłacona, zaksięgowana albo zamknięta nie jest nadpisywana (audyt 20.12.2026 AR1-N07). Nowe rachunki
  // z tego miesiąca trafiają wtedy na kolejną listę („… cz. 2”), a poprawiona lista płac wymaga cofnięcia wypłaty.
  const baseName = listName
  for (let part = 1; ; part++) {
    listName = part === 1 ? baseName : `${baseName} cz. ${part}`
    const { data: found, error } = await supabase
      .from('payroll_lists')
      .select('id, status')
      .eq('company_id', opts.companyId)
      .eq('name', listName)
      .limit(1)
      .maybeSingle()
    if (error) return { ok: false, status: 500, error: `Nie udało się sprawdzić listy: ${error.message}` }
    if (!found || !CLOSED_LIST_STATUSES.includes(String(found.status))) {
      existingList = found ? { id: found.id as string } : null
      break
    }
    if (p.kind === 'R' && part < 50) {
      const { data: on, error: onError } = await supabase
        .from('payroll_entries')
        .select('employee_id, details')
        .eq('payroll_list_id', found.id)
      if (onError) return { ok: false, status: 500, error: `Nie udało się sprawdzić listy: ${onError.message}` }
      if (!(on ?? []).some(e => rows.some(r => sameBill(r, e)))) continue
    }
    return {
      ok: false,
      status: 409,
      error: `Lista „${listName}” jest już wypłacona albo zaksięgowana. Najpierw zmień jej status w Kadry → Płace → „Listy wynagrodzeń”, potem wgraj PDF ponownie.`,
    }
  }
  let listId = existingList?.id as string | undefined
  const listRow = {
    pay_period_start: start,
    pay_period_end: lastDay(period),
    payment_date: p.paymentDate ?? p.people[0]?.billDate ?? null,
    status: 'approved_by_accountant',
    notes: `Lista od księgowej z PDF: ${opts.fileName.slice(0, 120)}. Kwoty przepisane z dokumentu, bez przeliczania w programie.`,
    updated_at: new Date().toISOString(),
  }
  // Stare pozycje usuwamy dopiero po zapisaniu nowych: przerwany import nie zostawi pustej listy
  let drop: string[] = []
  let seen: string[] = []
  if (listId) {
    const { data: old, error: oldError } = await supabase
      .from('payroll_entries')
      .select('id, employee_id, details')
      .eq('payroll_list_id', listId)
    if (oldError) return { ok: false, status: 500, error: `Nie udało się sprawdzić listy: ${oldError.message}` }
    // Rachunki: zastępujemy tylko rachunek tej samej osoby (i numeru)
    drop = (old ?? []).filter(e => p.kind !== 'R' || rows.some(r => sameBill(r, e))).map(e => e.id as string)
    seen = (old ?? []).map(e => e.id as string)
  }
  // Nagłówek, pozycje i sumy w jednej transakcji; MSK02 = lista zmieniła się od odczytu i nic nie zapisano
  const saved = await txRpc<string>(
    'misk_import_payroll_list',
    {
      p_company: opts.companyId,
      p_list: listId ?? null,
      p_name: listName,
      p_head: listRow,
      p_rows: rows,
      p_seen: seen,
      p_drop: drop,
      p_user: opts.userId,
    },
    supabase,
  )
  if (saved.error)
    return saved.error.code === 'MSK02'
      ? { ok: false, status: 409, error: saved.error.message }
      : { ok: false, status: 500, error: `Nie udało się zapisać listy: ${saved.error.message}` }
  if (!saved.missing) listId = saved.data
  // Baza bez migracji 540: krok po kroku
  else if (listId) {
    const { error: updError } = await supabase.from('payroll_lists').update(listRow).eq('id', listId)
    if (updError) return { ok: false, status: 500, error: `Nie udało się zapisać listy: ${updError.message}` }
  } else {
    const { data: created, error } = await supabase
      .from('payroll_lists')
      .insert({
        company_id: opts.companyId,
        name: listName,
        created_by: opts.userId,
        total_gross: 0,
        total_net: 0,
        total_company_contributions: 0,
        ...listRow,
      })
      .select('id')
      .single()
    if (error || !created)
      return { ok: false, status: 500, error: `Nie udało się zapisać listy: ${error?.message ?? ''}` }
    listId = created.id as string
  }

  if (saved.missing) {
    const withList = rows.map(r => ({ ...r, payroll_list_id: listId! }))
    let ins = await supabase.from('payroll_entries').insert(withList)
    if (ins.error && /details/.test(ins.error.message))
      ins = await supabase.from('payroll_entries').insert(withList.map(({ details: _d, ...x }) => x))
    if (ins.error) return { ok: false, status: 500, error: `Nie udało się zapisać pozycji listy: ${ins.error.message}` }
    if (drop.length) {
      const { error: dropError } = await supabase.from('payroll_entries').delete().in('id', drop)
      if (dropError)
        return { ok: false, status: 500, error: `Nie udało się zastąpić starych pozycji listy: ${dropError.message}` }
    }

    const { data: all } = await supabase
      .from('payroll_entries')
      .select('gross_salary, bonuses, net_salary, zus_employer')
      .eq('payroll_list_id', listId)
    const sum = (k: 'gross_salary' | 'bonuses' | 'net_salary' | 'zus_employer') =>
      round2((all ?? []).reduce((a, x) => a + (Number(x[k]) || 0), 0))
    await supabase
      .from('payroll_lists')
      .update({
        total_gross: round2(sum('gross_salary') + sum('bonuses')),
        total_net: sum('net_salary'),
        total_company_contributions: sum('zus_employer'),
      })
      .eq('id', listId)
  }
  await supabase
    .from('payroll_audit_log')
    .insert({
      company_id: opts.companyId,
      payroll_list_id: listId,
      action: existingList ? 'modified' : 'created',
      entity_type: 'payroll_list',
      changes: { source: 'accountant_pdf', file: opts.fileName, people: rows.length },
      changed_by: opts.userId,
    })
    .then(
      () => undefined,
      () => undefined,
    )

  const gross = round2(rows.reduce((a, r) => a + r.gross_salary, 0))
  const toPay = round2(rows.reduce((a, r) => a + r.net_salary, 0))
  const message =
    `${label}${p.number ? ` ${p.number}` : ''} za ${period.slice(5)}/${period.slice(0, 4)}: ${rows.length} os., brutto ${zl(gross)}, do wypłaty ${zl(toPay)}. ` +
    `Zapisano w Kadry → Płace → „Listy wynagrodzeń”${newEmployees ? `, dopisano ${newEmployees} ${newEmployees === 1 ? 'osobę' : 'osób'} do Kadr` : ''}.`
  return {
    ok: true,
    kind: p.kind,
    kindLabel: label,
    listId,
    listName,
    period,
    people: rows.length,
    newEmployees,
    gross,
    toPay,
    alreadyIncluded: false,
    documentId,
    warnings: p.warnings,
    message,
  }
}
