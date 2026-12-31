import { createServiceRoleClient } from '@/lib/supabase/server'
import { buildPayerYear } from '@/lib/payer/declarations'
import { loadJpkSettings } from '@/lib/gl/jpk-settings-server'
import { loadAccounts, loadLines } from '@/lib/gl/ledger'
import { computeCit, monthlyPl } from '@/lib/gl/cit'
import { loadCit } from '@/lib/gl/cit-server'
import {
  buildCit8,
  buildPit11,
  buildPit4r,
  missingCit8,
  missingPayer,
  missingPit11,
  type DeclarationOut,
  type Payer,
} from './forms'
import type { EdekSource } from './gateway'
import { loadAnnualDeclaration } from './annual-server'

/** Błąd danych do deklaracji – komunikat dla użytkownika (co uzupełnić). */
export class EdekDataError extends Error {}

export interface EdekParams {
  /** kod US pracownika (PIT-11) */
  taxOffice?: string
  /** strata z lat ubiegłych do CIT-8/O */
  lossYear?: string | number
  lossAmount?: string | number
  lossDeductedBefore?: string | number
  correction?: boolean
  /** zeznanie roczne: środowisko i dane autoryzujące (null = podpis) */
  annual?: { env: 'prod' | 'test'; auth: (OwnerPerson & { nip: string }) | null }
}

/** Właściciel JDG (płatnik – osoba fizyczna): z danych autoryzujących wpisanych w oknie wysyłki. */
export interface OwnerPerson {
  firstName: string
  lastName: string
  birthDate: string
}

const n = (v: unknown) =>
  Number(
    String(v ?? '')
      .replace(/\s/g, '')
      .replace(',', '.'),
  ) || 0

async function payerFor(companyId: string, year: number, owner: OwnerPerson | null) {
  const { settings, subject } = await loadJpkSettings(companyId, year)
  const person = !subject.legalForm || subject.legalForm === 'jdg'
  if (person && !owner)
    throw new EdekDataError(
      'Firma jest jednoosobową działalnością: wpisz imię, nazwisko i datę urodzenia właściciela (Dane autoryzujące).',
    )
  const payer: Payer = {
    nip: subject.nip,
    name: subject.name,
    person: person ? owner : null,
    taxOffice: settings.tax_office_code,
  }
  const miss = missingPayer(payer)
  if (miss.length)
    throw new EdekDataError(
      `Uzupełnij: ${miss.join(', ')} (Księgowość → Sprawozdania → JPK_KR_PD → „Dane do JPK i e-Sprawozdania”).`,
    )
  return { payer, settings, subject }
}

async function fiscalYear(companyId: string, year: number) {
  const { data } = await createServiceRoleClient()
    .from('gl_fiscal_years')
    .select('start_date, end_date')
    .eq('company_id', companyId)
    .eq('year', year)
    .maybeSingle()
  return data as { start_date?: string; end_date?: string } | null
}

/**
 * Deklaracja do wysyłki przez e-Deklaracje:
 * pit4r: source_id = rok; pit11: source_id = "rok:id_pracownika"; cit8: source_id = rok;
 * pit_roczny: source_id = id zapisanego zeznania (tax_returns).
 */
export async function loadEdekDeclaration(
  companyId: string,
  source: EdekSource,
  sourceId: string,
  params: EdekParams,
  owner: OwnerPerson | null,
): Promise<DeclarationOut> {
  if (source === 'pit_roczny') {
    const r = await loadAnnualDeclaration(
      createServiceRoleClient(),
      companyId,
      sourceId,
      params.annual ?? { env: 'prod', auth: null },
    )
    if (!r.ok) throw new EdekDataError(r.error)
    return r.decl
  }
  const [y, empId] = sourceId.split(':')
  const year = Number(y)
  if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new EdekDataError('Nieprawidłowy rok deklaracji')
  const supabase = createServiceRoleClient()

  if (source === 'pit4r' || source === 'pit11') {
    const [{ payer }, py] = await Promise.all([payerFor(companyId, year, owner), buildPayerYear(companyId, year)])
    if (source === 'pit4r') return buildPit4r({ payer, year, months: py.pit4r, correction: !!params.correction })
    const p = py.pit11.find(x => x.person.employee_id === empId)
    if (!p) throw new EdekDataError('Ta osoba nie ma wypłat w tym roku')
    let taxOffice = String(params.taxOffice ?? '').trim()
    if (!taxOffice) {
      const { data } = await supabase.from('employees').select('tax_office_code').eq('id', empId).maybeSingle()
      taxOffice = String((data as { tax_office_code?: string } | null)?.tax_office_code ?? '')
    }
    const input = {
      payer,
      year,
      taxOffice,
      person: {
        firstName: p.person.first_name,
        lastName: p.person.last_name,
        pesel: p.person.pesel,
        birthDate: p.person.birth_date,
        street: p.person.street,
        postalCode: p.person.postal_code,
        city: p.person.city,
      },
      employment: p.employment,
      mandate: {
        revenue: p.civil.revenue - p.task.revenue,
        costs: p.civil.costs - p.task.costs,
        advance: p.civil.advance - p.task.advance,
        social: p.civil.social - p.task.social,
        health: p.civil.health - p.task.health,
      },
      task: p.task,
      exempt: p.exempt,
      monthsWorked: p.months.length,
      correction: !!params.correction,
    }
    const miss = missingPit11(input)
    if (miss.length)
      throw new EdekDataError(`Uzupełnij w kartotece pracownika (Kadry → Pracownicy): ${miss.join(', ')}.`)
    return buildPit11(input)
  }

  // CIT-8: wynik podatkowy z ksiąg (jak w Sprawozdania → CIT)
  const { settings, subject } = await loadJpkSettings(companyId, year)
  if (!subject.legalForm || subject.legalForm === 'jdg')
    throw new EdekDataError('CIT-8 składają spółki i inne osoby prawne, nie jednoosobowa działalność.')
  if (subject.estonian)
    throw new EdekDataError('Firma jest na estońskim CIT: zamiast CIT-8 składa się CIT-8E (jeszcze nie w programie).')
  const { accounts, ready } = await loadAccounts(companyId)
  const fy0 = await fiscalYear(companyId, year)
  if ((fy0?.start_date || `${year}-01-01`) < '2026-01-01')
    throw new EdekDataError(
      'Program wysyła CIT-8 w wersji 35 (lata podatkowe od 2026). Zeznanie za wcześniejszy rok złóż w e-Urzędzie Skarbowym.',
    )
  if (!ready) throw new EdekDataError('Najpierw załóż plan kont (Księgowość → Plan kont).')
  const [lines, cit] = await Promise.all([loadLines(companyId, year, {}), loadCit(companyId, year)])
  const result = computeCit(
    monthlyPl(lines, accounts, cit.taxFlags),
    cit.adjustments,
    cit.settings,
    cit.settings.loss_deduction,
  )
  const a = result.annual
  const loss =
    a.lossDeduction > 0
      ? {
          year: Number(params.lossYear) || year - 1,
          amount: n(params.lossAmount),
          deductedBefore: n(params.lossDeductedBefore),
        }
      : null
  const input = {
    subject: { nip: subject.nip, name: subject.name },
    address: settings,
    taxOffice: settings.tax_office_code,
    from: fy0?.start_date || `${year}-01-01`,
    to: fy0?.end_date || `${year}-12-31`,
    rate: cit.settings.rate,
    method: cit.settings.method,
    taxRevenue: a.taxRevenue,
    taxCosts: a.taxCosts,
    lossDeduction: a.lossDeduction,
    loss,
    donations: a.donations,
    advances: result.months.map(m => m.advance),
    correction: !!params.correction,
  }
  const miss = missingCit8(input)
  if (miss.length) throw new EdekDataError(`Uzupełnij: ${miss.join(', ')}.`)
  return buildCit8(input)
}
