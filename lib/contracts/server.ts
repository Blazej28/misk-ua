import { hasTaxIdLength } from '@/lib/country/ua/ids'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { canView } from '@/lib/team'
import { getCompanyModules } from '@/lib/modules/server'
import type { CompanyAccess } from '@/lib/auth/company-access'
import { contractLabel } from '@/lib/hr/contract-types'
import { cleanNip } from '@/lib/invoicing/validators'
import {
  OWN_CATEGORY_KEYS,
  PERIODS,
  UTILITIES,
  type AmountPeriod,
  type ContractRow,
  type OwnContractCategory,
  type Utility,
} from './categories'
import { isContractsFolder, type CustomFolder } from './folders'
import { splitBills } from './bills-core'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'

export const COMPANY_CONTRACTS_BUCKET = 'invoice-attachments'
export const MISSING_TABLE = 'Umowy czekają na uruchomienie skryptu SQL 138-umowy-firmy.sql w bazie.'
export const isMissingTable = (m: string) => /company_contracts.*(does not exist|schema cache)|42P01/i.test(m)

const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v))
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null)

/** Czy osoba widzi dany obszar (superadmin: wszystko). */
const sees = (a: CompanyAccess, area: Parameters<typeof canView>[2]) =>
  a.isSuperAdmin || canView(a.role, a.permissions, area)

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function toOwnRow(r: any, projectName: string | null = null): ContractRow {
  return {
    id: r.id,
    source: 'own',
    category: r.category,
    utility: r.utility ?? null,
    title: r.title,
    counterparty_name: r.counterparty_name ?? null,
    counterparty_nip: r.counterparty_nip ?? null,
    contract_number: r.contract_number ?? null,
    contract_date: r.contract_date ?? null,
    valid_from: r.valid_from ?? null,
    valid_to: r.valid_to ?? null,
    amount: num(r.amount),
    amount_period: r.amount_period ?? null,
    project_id: r.project_id ?? null,
    project_name: projectName ?? r.projects?.name ?? null,
    notes: r.notes ?? null,
    file_name: r.file_name ?? null,
    has_file: !!r.storage_path,
    href: null,
    created_at: r.created_at ?? null,
  }
}

/**
 * Wszystkie umowy firmy w jednym miejscu: wpisy z „Umowy” + umowy z projektów, z Kadr i leasingi,
 * każde tylko gdy osoba ma dostęp do tego obszaru i moduł jest włączony.
 */
export async function loadContractRows(
  companyId: string,
  access: CompanyAccess,
): Promise<{ rows: ContractRow[]; ready: boolean }> {
  const supabase = createServiceRoleClient()
  const modules = await getCompanyModules(companyId)
  const rows: ContractRow[] = []
  let ready = true

  const own = await supabase
    .from('company_contracts')
    .select('*, projects(name)')
    .eq('company_id', companyId)
    .order('created_at', { ascending: false })
  if (own.error) {
    if (!isMissingTable(own.error.message)) throw new Error(own.error.message)
    ready = false
  } else {
    rows.push(...(own.data ?? []).map(r => toOwnRow(r)))
  }

  const tasks: Promise<void>[] = []

  // Umowy z projektów (Sprzedaż → Projekty → karta projektu)
  if (modules.projects && sees(access, 'invoices')) {
    tasks.push(
      (async () => {
        const { data } = await supabase
          .from('project_contracts')
          .select(
            'id, project_id, counterparty_name, counterparty_nip, contract_number, contract_date, subject, contract_value, file_name, storage_path, created_at, projects(name, end_date)',
          )
          .eq('company_id', companyId)
          .order('created_at', { ascending: false })
        for (const r of (data ?? []) as unknown as {
          id: string
          project_id: string
          counterparty_name: string | null
          counterparty_nip: string | null
          contract_number: string | null
          contract_date: string | null
          subject: string | null
          contract_value: number | string | null
          file_name: string | null
          storage_path: string | null
          created_at: string
          projects: { name: string; end_date: string | null } | null
        }[]) {
          rows.push({
            id: r.id,
            source: 'project',
            category: 'client',
            utility: null,
            title:
              r.subject ||
              (r.contract_number ? `Umowa ${r.contract_number}` : `Umowa – ${r.projects?.name ?? 'projekt'}`),
            counterparty_name: r.counterparty_name,
            counterparty_nip: r.counterparty_nip,
            contract_number: r.contract_number,
            contract_date: r.contract_date,
            valid_from: null,
            valid_to: r.projects?.end_date ?? null,
            amount: num(r.contract_value),
            amount_period: r.contract_value ? 'once' : null,
            project_id: r.project_id,
            project_name: r.projects?.name ?? null,
            notes: null,
            file_name: r.file_name,
            has_file: !!r.storage_path,
            href: `/invoices/projects/${r.project_id}`,
            created_at: r.created_at,
          })
        }
      })(),
    )
  }

  // Umowy z Kadr: zleceniobiorcy z kartoteki i umowy o pracę
  if (modules.hr && sees(access, 'hr')) {
    tasks.push(
      (async () => {
        const [ws, files, emp] = await Promise.all([
          supabase
            .from('attendance_workers')
            .select(
              'id, first_name, last_name, contract_type, contract_number, contract_date, contract_start, contract_end, created_at',
            )
            .eq('company_id', companyId),
          supabase
            .from('attendance_worker_documents')
            .select('worker_id, name')
            .eq('company_id', companyId)
            .eq('kind', 'contract'),
          supabase
            .from('employment_contracts')
            .select(
              'id, contract_number, contract_type, start_date, end_date, salary_gross, created_at, employee:employees(first_name, last_name)',
            )
            .eq('company_id', companyId),
        ])
        const fileBy = new Map<string, string>()
        for (const f of (files.data ?? []) as { worker_id: string; name: string }[]) fileBy.set(f.worker_id, f.name)
        for (const w of (ws.data ?? []) as {
          id: string
          first_name: string
          last_name: string
          contract_type: string | null
          contract_number: string | null
          contract_date: string | null
          contract_start: string | null
          contract_end: string | null
          created_at: string | null
        }[]) {
          if (!(w.contract_number || w.contract_start || w.contract_date || w.contract_end || fileBy.has(w.id)))
            continue
          rows.push({
            id: w.id,
            source: 'hr',
            category: 'employee',
            utility: null,
            title: `${contractLabel(w.contract_type)} – ${w.first_name} ${w.last_name}`,
            counterparty_name: `${w.first_name} ${w.last_name}`,
            counterparty_nip: null,
            contract_number: w.contract_number,
            contract_date: w.contract_date,
            valid_from: w.contract_start,
            valid_to: w.contract_end,
            amount: null,
            amount_period: null,
            project_id: null,
            project_name: null,
            notes: null,
            file_name: fileBy.get(w.id) ?? null,
            has_file: fileBy.has(w.id),
            href: '/hr/contracts',
            created_at: w.created_at,
          })
        }
        for (const c of (emp.data ?? []) as unknown as {
          id: string
          contract_number: string | null
          contract_type: string | null
          start_date: string | null
          end_date: string | null
          salary_gross: number | string | null
          created_at: string | null
          employee: { first_name: string; last_name: string } | null
        }[]) {
          const who = c.employee ? `${c.employee.first_name} ${c.employee.last_name}` : null
          rows.push({
            id: c.id,
            source: 'hr_employment',
            category: 'employee',
            utility: null,
            title: `${contractLabel(c.contract_type)}${who ? ` – ${who}` : ''}`,
            counterparty_name: who,
            counterparty_nip: null,
            contract_number: c.contract_number,
            contract_date: c.start_date,
            valid_from: c.start_date,
            valid_to: c.end_date,
            amount: num(c.salary_gross),
            amount_period: 'month',
            project_id: null,
            project_name: null,
            notes: null,
            file_name: null,
            has_file: false,
            href: '/hr/contracts',
            created_at: c.created_at,
          })
        }
      })(),
    )
  }

  // Leasingi (Firma → Leasingi)
  if (sees(access, 'fleet')) {
    tasks.push(
      (async () => {
        const { data } = await supabase
          .from('leases')
          .select(
            'id, subject_name, lessor_name, lessor_nip, contract_number, start_date, end_date, installment_net, document_id, notes, created_at',
          )
          .eq('company_id', companyId)
        for (const l of (data ?? []) as {
          id: string
          subject_name: string | null
          lessor_name: string
          lessor_nip: string | null
          contract_number: string | null
          start_date: string | null
          end_date: string | null
          installment_net: number | string | null
          document_id: string | null
          notes: string | null
          created_at: string | null
        }[]) {
          rows.push({
            id: l.id,
            source: 'lease',
            category: 'lease',
            utility: null,
            title: `Leasing${l.subject_name ? ` – ${l.subject_name}` : ''}`,
            counterparty_name: l.lessor_name,
            counterparty_nip: l.lessor_nip,
            contract_number: l.contract_number,
            contract_date: l.start_date,
            valid_from: l.start_date,
            valid_to: l.end_date,
            amount: num(l.installment_net),
            amount_period: l.installment_net ? 'month' : null,
            project_id: null,
            project_name: null,
            notes: l.notes,
            file_name: null,
            has_file: !!l.document_id,
            href: '/client/leases',
            created_at: l.created_at,
          })
        }
      })(),
    )
  }

  // Polisy (Firma → Moje polisy)
  if (modules.insurance && sees(access, 'fleet')) {
    tasks.push(
      (async () => {
        const { data } = await supabase
          .from('insurance_policies')
          .select(
            'id, policy_number, policy_type, insurer_name, insured_object, start_date, end_date, premium_amount, premium_frequency, document_url, document_name, notes, created_at',
          )
          .eq('company_id', companyId)
        for (const p of (data ?? []) as {
          id: string
          policy_number: string | null
          policy_type: string | null
          insurer_name: string | null
          insured_object: string | null
          start_date: string | null
          end_date: string | null
          premium_amount: number | string | null
          premium_frequency: string | null
          document_url: string | null
          document_name: string | null
          notes: string | null
          created_at: string | null
        }[]) {
          const freq =
            p.premium_frequency === 'monthly'
              ? 'month'
              : p.premium_frequency === 'quarterly'
                ? 'quarter'
                : p.premium_frequency === 'annual' || p.premium_frequency === 'yearly'
                  ? 'year'
                  : p.premium_amount
                    ? 'once'
                    : null
          rows.push({
            id: p.id,
            source: 'policy',
            category: 'policy',
            utility: null,
            title: `Polisa${p.insured_object ? ` – ${p.insured_object}` : p.policy_type ? ` ${p.policy_type}` : ''}`,
            counterparty_name: p.insurer_name,
            counterparty_nip: null,
            contract_number: p.policy_number,
            contract_date: p.start_date,
            valid_from: p.start_date,
            valid_to: p.end_date,
            amount: num(p.premium_amount),
            amount_period: freq,
            project_id: null,
            project_name: null,
            notes: p.notes,
            file_name: p.document_name,
            has_file: !!p.document_url,
            href: '/client/insurance',
            created_at: p.created_at,
            file_url: p.document_url,
          })
        }
      })(),
    )
  }

  // Dokumenty z „Moje dokumenty” w teczkach umów (bez przypięcia do konkretnej umowy) i przypięte do umów
  tasks.push(
    (async () => {
      const { data, error } = await allRows(
        supabase
          .from('documents')
          .select(
            'id, file_name, file_url, description, counterparty, amount, doc_date, folder_key, company_contract_id, created_at',
          )
          .eq('company_id', companyId)
          .or('folder_key.not.is.null,company_contract_id.not.is.null'),
      )
      if (error) return
      const byContract = new Map<string, { id: string; file_name: string; file_url: string | null }[]>()
      for (const d of (data ?? []) as {
        id: string
        file_name: string
        file_url: string | null
        description: string | null
        counterparty: string | null
        amount: number | string | null
        doc_date: string | null
        folder_key: string | null
        company_contract_id: string | null
        created_at: string | null
      }[]) {
        if (d.company_contract_id) {
          byContract.set(d.company_contract_id, [
            ...(byContract.get(d.company_contract_id) ?? []),
            { id: d.id, file_name: d.file_name, file_url: d.file_url },
          ])
          continue
        }
        if (!isContractsFolder(d.folder_key)) continue
        if (d.folder_key === 'employee' && !(modules.hr && sees(access, 'hr'))) continue
        rows.push({
          id: d.id,
          source: 'document',
          category: d.folder_key as ContractRow['category'],
          utility: null,
          title: d.file_name,
          counterparty_name: d.counterparty,
          counterparty_nip: null,
          contract_number: null,
          contract_date: d.doc_date,
          valid_from: null,
          valid_to: null,
          amount: num(d.amount),
          amount_period: null,
          project_id: null,
          project_name: null,
          notes: d.description,
          file_name: d.file_name,
          has_file: !!d.file_url,
          href: `/client/documents?doc=${d.id}`,
          created_at: d.created_at,
          file_url: d.file_url,
        })
      }
      for (const r of rows) if (r.source === 'own') r.documents = byContract.get(r.id) ?? []
    })(),
  )

  await Promise.all(tasks)
  rows.sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))
  return { rows, ready }
}

/** Własne teczki firmy (pusta lista przed migracją 139). */
export async function loadCustomFolders(companyId: string): Promise<CustomFolder[]> {
  const { data, error } = await createServiceRoleClient()
    .from('company_doc_folders')
    .select('id, name')
    .eq('company_id', companyId)
    .order('name')
  return error ? [] : ((data ?? []) as CustomFolder[])
}

const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)
const text = (v: unknown, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

/** Pola umowy z formularza (POST/PATCH). Zwraca błąd, gdy brakuje nazwy albo kategoria jest zła. */
export function cleanContractInput(
  b: Record<string, unknown>,
  partial: boolean,
): { fields: Record<string, unknown>; error?: string } {
  const f: Record<string, unknown> = {}
  const has = (k: string) => Object.prototype.hasOwnProperty.call(b, k)
  if (!partial || has('category')) {
    if (!OWN_CATEGORY_KEYS.includes(b.category as OwnContractCategory))
      return { fields: f, error: 'Wybierz kategorię umowy' }
    f.category = b.category
  }
  if (!partial || has('title')) {
    const t = text(b.title, 200)
    if (!t) return { fields: f, error: 'Wpisz nazwę umowy' }
    f.title = t
  }
  if (has('utility')) f.utility = UTILITIES.some(u => u.key === b.utility) ? (b.utility as Utility) : null
  if (has('counterparty_name')) f.counterparty_name = text(b.counterparty_name)
  if (has('counterparty_nip')) f.counterparty_nip = cleanNip(str(b.counterparty_nip)) || null
  if (has('contract_number')) f.contract_number = text(b.contract_number, 100)
  for (const k of ['contract_date', 'valid_from', 'valid_to']) if (has(k)) f[k] = date(b[k])
  if (has('amount')) {
    const n = num(typeof b.amount === 'string' ? b.amount.replace(',', '.').replace(/\s/g, '') : b.amount)
    f.amount = n === null || !Number.isFinite(n) ? null : Math.round(n * 100) / 100
  }
  if (has('amount_period'))
    f.amount_period = PERIODS.some(p => p.key === b.amount_period) ? (b.amount_period as AmountPeriod) : null
  if (has('project_id'))
    f.project_id = typeof b.project_id === 'string' && /^[0-9a-f-]{36}$/i.test(b.project_id) ? b.project_id : null
  if (has('notes')) f.notes = text(b.notes, 2000)
  if (f.utility && f.category && f.category !== 'supplier') f.utility = null
  return { fields: f }
}

const BILL_COLS =
  'id, invoice_number, issue_date, due_date, gross_amount, paid_amount, currency, payment_status, seller_name'

/**
 * Rachunki umowy: faktury zakupowe, których dokument jest przypięty do tej umowy, i osobno faktury kontrahenta (po NIP)
 * nieprzypisane do żadnej umowy. null = nie ma takiej umowy w tej firmie. Błąd zapytania rzuca wyjątek (nie pusta lista).
 */
export async function billsForContract(companyId: string, contractId: string) {
  const supabase = createServiceRoleClient()
  const contract = await supabase
    .from('company_contracts')
    .select('id, counterparty_nip')
    .eq('id', contractId)
    .eq('company_id', companyId)
    .maybeSingle()
  if (contract.error) throw contract.error
  if (!contract.data) return null
  const purchases = () =>
    supabase
      .from('ksef_imported_invoices')
      .select(BILL_COLS)
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject2')
      .neq('review_status', 'hidden')
      .order('issue_date', { ascending: false })
      .limit(60)
  const attached = await supabase
    .from('documents')
    .select('ksef_invoice_id')
    .eq('company_id', companyId)
    .eq('company_contract_id', contractId)
    .not('ksef_invoice_id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(60)
  if (attached.error) throw attached.error
  const attachedIds = (attached.data ?? []).map(d => String(d.ksef_invoice_id))
  const nip = cleanNip(contract.data.counterparty_nip ?? '')
  const [own, byNip] = await Promise.all([
    attachedIds.length ? purchases().in('id', attachedIds) : null,
    hasTaxIdLength(nip) ? purchases().eq('seller_nip', nip) : null,
  ])
  if (own?.error) throw own.error
  if (byNip?.error) throw byNip.error
  const rows = [...new Map([...(own?.data ?? []), ...(byNip?.data ?? [])].map(r => [r.id as string, r])).values()]
  const ids = rows.map(r => r.id as string)
  const links = await rowsIn(ids, part =>
    supabase
      .from('documents')
      .select('ksef_invoice_id, company_contract_id')
      .eq('company_id', companyId)
      .in('ksef_invoice_id', part)
      .not('company_contract_id', 'is', null),
  )
  if (links.error) throw links.error
  return splitBills(
    rows
      .map(r => ({ ...r, id: r.id as string, gross_amount: num(r.gross_amount), paid_amount: num(r.paid_amount) }))
      .sort((a, b) => String(b.issue_date ?? '').localeCompare(String(a.issue_date ?? ''))),
    (links.data ?? []).map(l => ({
      invoice_id: String(l.ksef_invoice_id),
      contract_id: String(l.company_contract_id),
    })),
    contractId,
  )
}
