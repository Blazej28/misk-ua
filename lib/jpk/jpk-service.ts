import { assertRead } from '@/lib/db-missing'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { cleanNip } from '@/lib/invoicing/validators'
import { ensureKsefExchangeRates } from '@/lib/ksef/exchange-rates'
import { buildVatRegister, rowsWithoutRate, type TaxDateBasis, type VatRegister } from './vat-register'
import { buildJpkV7Xml, checkJpkSubject, type JpkSubject } from './jpk-v7'
import { noFormula } from '@/lib/security/csv-safe'

export interface JpkSettings {
  jpk_period: 'M' | 'K'
  jpk_tax_office: string
  jpk_taxpayer_kind: 'company' | 'person'
  jpk_first_name: string
  jpk_last_name: string
  jpk_birth_date: string
  jpk_email: string
  jpk_phone: string
  jpk_tax_basis: TaxDateBasis
}

export const JPK_SETTING_FIELDS =
  'jpk_period, jpk_tax_office, jpk_taxpayer_kind, jpk_first_name, jpk_last_name, jpk_birth_date, jpk_email, jpk_phone, jpk_tax_basis, seller_email, seller_phone'

export async function loadJpkSettings(companyId: string): Promise<JpkSettings & { nip: string; fullName: string }> {
  const supabase = createServiceRoleClient()
  const [{ data: s }, { data: co }] = await Promise.all([
    supabase.from('invoice_settings').select(JPK_SETTING_FIELDS).eq('company_id', companyId).maybeSingle(),
    supabase.from('companies').select('name, nip').eq('id', companyId).maybeSingle(),
  ])
  const d = (s ?? {}) as Record<string, string | null>
  return {
    jpk_period: d.jpk_period === 'K' ? 'K' : 'M',
    jpk_tax_office: d.jpk_tax_office ?? '',
    jpk_taxpayer_kind: d.jpk_taxpayer_kind === 'person' ? 'person' : 'company',
    jpk_first_name: d.jpk_first_name ?? '',
    jpk_last_name: d.jpk_last_name ?? '',
    jpk_birth_date: d.jpk_birth_date ?? '',
    jpk_email: d.jpk_email || d.seller_email || '',
    jpk_phone: d.jpk_phone || d.seller_phone || '',
    jpk_tax_basis: d.jpk_tax_basis === 'issue' ? 'issue' : 'sale',
    nip: cleanNip((co as { nip?: string } | null)?.nip ?? ''),
    fullName: (co as { name?: string } | null)?.name ?? '',
  }
}

export function toSubject(s: Awaited<ReturnType<typeof loadJpkSettings>>): JpkSubject {
  return {
    nip: s.nip,
    kind: s.jpk_taxpayer_kind,
    fullName: s.fullName,
    firstName: s.jpk_first_name,
    lastName: s.jpk_last_name,
    birthDate: s.jpk_birth_date,
    email: s.jpk_email,
    phone: s.jpk_phone,
    taxOffice: s.jpk_tax_office,
  }
}

/** Okres poprzedniej deklaracji (M: poprzedni miesiąc, K: ostatni miesiąc poprzedniego kwartału). */
function previousDeclarationMonth(variant: 'M' | 'K', year: number, month: number) {
  const back = variant === 'M' ? 1 : month - (Math.ceil(month / 3) - 1) * 3
  const d = new Date(Date.UTC(year, month - 1 - back, 1))
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 }
}

/** Nadwyżka do przeniesienia z ostatniego pliku za poprzedni okres (P_62 → P_39). */
export async function suggestedCarryOver(companyId: string, variant: 'M' | 'K', year: number, month: number) {
  const prev = previousDeclarationMonth(variant, year, month)
  const res = await createServiceRoleClient()
    .from('jpk_files')
    .select('excess, refund')
    .eq('company_id', companyId)
    .eq('year', prev.year)
    .eq('month', prev.month)
    .eq('has_declaration', true)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  assertRead('nadwyżka VAT z poprzedniego okresu', res)
  const data = res.data
  if (!data || data.refund) return 0
  return Number(data.excess) || 0
}

export interface GenerateInput {
  companyId: string
  year: number
  month: number
  purpose: 1 | 2
  carryOver?: number | null
  refund?: boolean
  userId?: string
}

export async function generateJpk(input: GenerateInput) {
  const s = await loadJpkSettings(input.companyId)
  const subject = toSubject(s)
  const errors = checkJpkSubject(subject, input.year)
  if (errors.length) return { errors }
  const variant = s.jpk_period
  const basis = s.jpk_tax_basis
  // Brakujące kursy faktur walutowych z KSeF pobieramy przed zestawieniem (bez limitu czasu jak w podglądzie)
  await ensureKsefExchangeRates(input.companyId).catch(() => null)
  const register = await buildVatRegister(input.companyId, input.year, input.month, basis)
  let declarationRegisters: VatRegister[] | undefined
  if (variant === 'M') declarationRegisters = [register]
  else if (input.month % 3 === 0) {
    const others = await Promise.all(
      [input.month - 2, input.month - 1].map(m => buildVatRegister(input.companyId, input.year, m, basis)),
    )
    declarationRegisters = [...others, register]
  }
  // Dokument walutowy bez kursu: w ewidencji ma 0 zł – pliku z niepełnymi kwotami nie tworzymy
  const noRate = rowsWithoutRate(declarationRegisters ?? [register])
  if (noRate.length)
    return {
      errors: [
        `Dokumenty w walucie obcej bez kursu NBP: ${[...new Set(noRate.map(r => r.doc_number || r.id))].slice(0, 10).join(', ')}. W ewidencji mają 0 zł. Faktury z KSeF dostają kurs z NBP automatycznie – spróbuj ponownie za chwilę; przy pozostałych uzupełnij kurs i utwórz JPK ponownie.`,
      ],
    }
  const carryOver =
    input.carryOver ??
    (declarationRegisters ? await suggestedCarryOver(input.companyId, variant, input.year, input.month) : 0)
  const { xml, declaration } = buildJpkV7Xml(subject, {
    variant,
    year: input.year,
    month: input.month,
    purpose: input.purpose,
    register,
    declarationRegisters,
    carryOver,
    refund: !!input.refund,
  })
  const { data, error } = await createServiceRoleClient()
    .from('jpk_files')
    .insert({
      company_id: input.companyId,
      variant,
      year: input.year,
      month: input.month,
      purpose: input.purpose,
      has_declaration: !!declaration,
      tax_due: register.taxDue,
      tax_deductible: register.taxDeductible,
      to_pay: declaration?.toPay ?? 0,
      excess: declaration?.excess ?? 0,
      carry_over: declaration ? carryOver : 0,
      refund: !!input.refund,
      sales_count: register.sales.length,
      purchase_count: register.purchases.length,
      xml,
      created_by: input.userId ?? null,
    })
    .select('id')
    .single()
  if (error) return { errors: [error.message] }
  return { id: data.id as string, variant, declaration, warnings: register.warnings }
}

export function jpkFileName(variant: string, year: number, month: number, purpose: number) {
  return `JPK_V7${variant}_${year}-${String(month).padStart(2, '0')}${purpose === 2 ? '_korekta' : ''}.xml`
}

const CSV_COLS = ['lp', 'doc_number', 'issue_date', 'other_date', 'counterparty_id', 'counterparty_name'] as const
/** Nagłówki kolumn CSV zamiast wewnętrznych kluczy rejestru */
const CSV_HEAD: Record<string, string> = {
  K_10: 'Без ПДВ',
  K_11: 'Поза Україною',
  K_13: '0%',
  K_15: 'База 7%',
  K_16: 'ПДВ 7%',
  K_17: 'База 14%',
  K_18: 'ПДВ 14%',
  K_19: 'База 20%',
  K_20: 'ПДВ 20%',
  K_21: '0% ЄС',
  K_22: '0% експорт',
  K_40: 'База ОЗ',
  K_41: 'ПДВ ОЗ',
  K_42: 'База інші',
  K_43: 'ПДВ інші',
}

/** Rejestr w CSV (średnik, przecinek dziesiętny — otwiera się w Excelu). */
export function registerCsv(reg: VatRegister, kind: 'sales' | 'purchases') {
  const rows = reg[kind]
  const keys = [...new Set(rows.flatMap(r => Object.keys(r.k)))].sort((a, b) => Number(a.slice(2)) - Number(b.slice(2)))
  const q = (v: unknown) => {
    const s = typeof v === 'number' ? String(v) : noFormula(String(v ?? ''))
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const head = [
    '№',
    'Номер',
    'Дата виставлення',
    kind === 'sales' ? 'Дата продажу' : 'Дата отримання',
    'Код',
    'Контрагент',
    ...keys.map(k => CSV_HEAD[k] ?? k),
    'Примітки',
  ]
  const lines = rows.map(r =>
    [
      ...CSV_COLS.map(c => r[c]),
      ...keys.map(k => (r.k[k] ?? 0).toFixed(2).replace('.', ',')),
      r.gtu.join(' '),
      r.warnings.join(' | '),
    ]
      .map(q)
      .join(';'),
  )
  return '﻿' + [head.map(q).join(';'), ...lines].join('\r\n')
}
