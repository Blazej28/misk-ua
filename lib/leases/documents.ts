import { createServiceRoleClient } from '@/lib/supabase/server'
import { findRegistrationInText, normalizeRegistration } from '@/lib/vehicles/core'
import { readLeaseContract, type ContractReading } from './read-contract'
import { linkLeaseInvoices } from './server'

/**
 * Dokumenty leasingu z „Moje dokumenty” i z WhatsApp (umowa, harmonogram, aneks, inne):
 * AI odczytuje umowę, dokument przypina się do istniejącej umowy (numer umowy, NIP leasingodawcy, auto),
 * a gdy umowy jeszcze nie ma — z umowy / harmonogramu powstaje nowa w „Leasingi”. Puste pola umowy uzupełnia odczyt.
 */

export type LeaseDocType = 'contract' | 'schedule' | 'annex' | 'other'
export const LEASE_DOC_LABEL: Record<LeaseDocType, string> = {
  contract: 'Umowa',
  schedule: 'Harmonogram',
  annex: 'Aneks',
  other: 'Inny plik',
}

const norm = (s: string | null | undefined) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
const digits = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '')

interface LeaseRow {
  id: string
  vehicle_id: string | null
  lessor_nip: string | null
  lessor_name: string
  contract_number: string | null
  document_id: string | null
  bought_out_at: string | null
  [k: string]: unknown
}

/** Która umowa firmy pasuje do odczytu: numer umowy → auto (VIN / rejestracja) u tego leasingodawcy → jedyna umowa u tego leasingodawcy. */
export function pickLease(r: ContractReading, leases: LeaseRow[], vehicleId: string | null): LeaseRow | null {
  const nr = norm(r.contract_number)
  if (nr.length >= 4) {
    const hit = leases.filter(l => norm(l.contract_number) === nr)
    if (hit.length === 1) return hit[0]
  }
  const nip = digits(r.lessor_nip)
  const sameLessor = nip ? leases.filter(l => digits(l.lessor_nip) === nip) : []
  if (vehicleId) {
    const byCar = (sameLessor.length ? sameLessor : leases).filter(l => l.vehicle_id === vehicleId)
    if (byCar.length === 1) return byCar[0]
  }
  // Bez numeru umowy w dokumencie: jedyna (aktywna) umowa u tego leasingodawcy
  if (!nr && sameLessor.length === 1) return sameLessor[0]
  const active = sameLessor.filter(l => !l.bought_out_at)
  if (!nr && active.length === 1) return active[0]
  return null
}

/** Pola z odczytu do zapisania w umowie (tylko te, które umowa ma puste — nie nadpisujemy wpisanych ręcznie). */
export function fieldsFromReading(
  r: ContractReading,
  existing: Record<string, unknown> | null,
  vehicleId: string | null,
): Record<string, unknown> {
  const passenger = r.vehicle?.passenger
  const fuel = r.vehicle?.fuel
  const vehicle = r.subject_kind === 'vehicle' || !!r.vehicle
  const candidate: Record<string, unknown> = {
    lessor_name: r.lessor_name,
    lessor_nip: r.lessor_nip,
    contract_number: r.contract_number,
    lease_type: r.lease_type,
    subject_kind: r.subject_kind ?? (vehicle ? 'vehicle' : null),
    subject_name:
      r.subject_name ??
      ([r.vehicle?.make, r.vehicle?.model, r.vehicle?.registration].filter(Boolean).join(' ') || null),
    vehicle_id: vehicleId,
    start_date: r.start_date,
    end_date: r.end_date,
    installments_count: r.installments_count,
    installment_net: r.installment_net,
    initial_payment_net: r.initial_payment_net,
    buyout_net: r.buyout_net,
    subject_value_net: r.subject_value_net,
    currency: r.currency,
    car_category: vehicle ? (passenger === false ? 'truck' : 'passenger') : null,
    emission: vehicle ? (fuel === 'electric' ? 'electric' : fuel === 'plugin' ? 'low' : 'other') : null,
  }
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(candidate)) {
    if (v === null || v === undefined || v === '') continue
    if (existing && existing[k] !== null && existing[k] !== undefined && existing[k] !== '') continue
    out[k] = v
  }
  if (existing) {
    // Typ przedmiotu i parametry auta ustawione przy dodaniu umowy zostają
    delete out.subject_kind
    delete out.car_category
    delete out.emission
  }
  return out
}

/**
 * Przypina dokument do umowy leasingu (albo zakłada umowę z umowy / harmonogramu). Nigdy nie rzuca.
 * Zwraca jedno zdanie do odpowiedzi (WhatsApp / komunikat po dodaniu) albo null.
 */
export async function attachLeaseDocument(opts: {
  companyId: string
  userId: string | null
  documentId: string
  docType: LeaseDocType
  file: { bytes: Uint8Array; mime: string } | null
  /** Umowa wskazana przez osobę (dodanie pliku z karty umowy) — bez szukania. */
  leaseId?: string | null
}): Promise<{ leaseId: string | null; created: boolean; message: string | null }> {
  const supabase = createServiceRoleClient()
  try {
    const { data: company } = await supabase
      .from('companies')
      .select('id, name, nip')
      .eq('id', opts.companyId)
      .maybeSingle()
    const readable =
      opts.file &&
      (opts.docType === 'contract' || opts.docType === 'schedule' || opts.docType === 'annex' || !opts.leaseId)
    const read =
      readable && company
        ? await readLeaseContract({
            file: opts.file!,
            company: { id: company.id, name: company.name ?? '', nip: company.nip ?? null },
            userId: opts.userId,
          })
        : { reading: null }
    const r = read.reading && read.reading.is_lease !== false ? read.reading : null

    const [{ data: leases }, { data: cars }] = await Promise.all([
      supabase.from('leases').select('*').eq('company_id', opts.companyId),
      supabase.from('vehicles').select('id, registration, vin, archived_at').eq('company_id', opts.companyId),
    ])
    const all = (leases ?? []) as LeaseRow[]
    let vehicleId: string | null = null
    if (r?.vehicle) {
      const vin = norm(r.vehicle.vin)
      const byVin = vin.length === 17 ? (cars ?? []).find(c => norm(c.vin) === vin) : undefined
      const reg = normalizeRegistration(r.vehicle.registration)
      vehicleId = byVin?.id ?? (reg.length >= 4 ? (findRegistrationInText(reg, cars ?? [])?.id ?? null) : null)
    }

    let lease = opts.leaseId ? (all.find(l => l.id === opts.leaseId) ?? null) : r ? pickLease(r, all, vehicleId) : null
    let created = false
    if (!lease && r && r.lessor_name && (opts.docType === 'contract' || opts.docType === 'schedule')) {
      const fields = fieldsFromReading(r, null, vehicleId)
      const { data: ins, error } = await supabase
        .from('leases')
        .insert({
          ...fields,
          company_id: opts.companyId,
          subject_kind: fields.subject_kind ?? 'other',
          vat_deduction: fields.car_category === 'passenger' ? '50' : '100',
          notes: ['Dodane automatycznie z dokumentu — sprawdź dane.', r.notes].filter(Boolean).join(' '),
          created_by: opts.userId,
        })
        .select('*')
        .single()
      if (error) throw new Error(error.message)
      lease = ins as LeaseRow
      created = true
    } else if (lease && r) {
      const fields = fieldsFromReading(r, lease, vehicleId)
      if (Object.keys(fields).length)
        await supabase
          .from('leases')
          .update({ ...fields, updated_at: new Date().toISOString() })
          .eq('id', lease.id)
    }
    if (!lease) {
      return {
        leaseId: null,
        created: false,
        message: 'Wygląda na dokument leasingu, ale nie wiem, do której umowy go przypiąć. Przypnij go w „Leasingi”.',
      }
    }

    await supabase
      .from('documents')
      .update({
        lease_id: lease.id,
        lease_doc_type: opts.docType,
        ...(lease.vehicle_id || vehicleId ? { vehicle_id: lease.vehicle_id ?? vehicleId } : {}),
      })
      .eq('id', opts.documentId)
    if (opts.docType === 'contract' && !lease.document_id)
      await supabase.from('leases').update({ document_id: opts.documentId }).eq('id', lease.id)
    const linked = await linkLeaseInvoices(opts.companyId).catch(() => ({ linked: 0 }))
    const what = `${lease.lessor_name}${lease.contract_number ? `, umowa ${lease.contract_number}` : r?.contract_number ? `, umowa ${r.contract_number}` : ''}`
    const inv = linked.linked ? ` Przypięto też faktur leasingowych z KSeF: ${linked.linked}.` : ''
    return {
      leaseId: lease.id,
      created,
      message: created
        ? `📑 Założyłem umowę leasingu w „Leasingi” (${what}) z danymi odczytanymi z dokumentu. Sprawdź je.${inv}`
        : `📑 ${LEASE_DOC_LABEL[opts.docType]} przypięty do umowy leasingu (${what}).${inv}`,
    }
  } catch (e) {
    console.error('[leases/documents]', (e as Error).message)
    return { leaseId: null, created: false, message: null }
  }
}
