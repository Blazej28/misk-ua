import { createServiceRoleClient } from '@/lib/supabase/server'
import type { PolicyData } from './analyze'
import { policyVehicleFor } from '@/lib/vehicles/policy-match'

/**
 * Polisa z dokumentu → „Moje polisy” bez duplikatów:
 * - ten sam numer i kolejny okres → kontynuacja: aktualizujemy okres, składkę i plik, poprzedni okres zostaje w notatkach,
 * - aneks / rozszerzenie (albo okres w trakcie istniejącej polisy) → dopisujemy do notatek, wydłużamy ochronę, jeśli trzeba,
 * - ten sam albo starszy okres → tylko łączymy dokument z polisą,
 * - brak polisy o tym numerze → nowa pozycja.
 */

export type PolicyAction = 'created' | 'renewed' | 'annex' | 'linked'

export interface PolicyResult {
  policyId: string | null
  action: PolicyAction | null
  message: string
}

const norm = (n: string | null | undefined) => (n ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
const DAY = 86_400_000
const days = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / DAY)
const pl = (d: string) => d.split('-').reverse().join('.')
const money = (n: number) => n.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function statusFor(end: string) {
  const today = new Date().toISOString().slice(0, 10)
  if (end < today) return 'expired'
  return days(end, today) <= 30 ? 'expiring_soon' : 'active'
}

const appendNote = (notes: string | null, line: string) => (notes ? `${notes}\n${line}` : line).slice(-5000)

interface ExistingPolicy {
  id: string
  policy_number: string
  start_date: string
  end_date: string
  premium_amount: number | string
  notes: string | null
}

export async function upsertPolicyFromDocument(opts: {
  companyId: string
  userId: string
  data: PolicyData
  documentUrl: string | null
  documentName: string
  description: string | null
}): Promise<PolicyResult> {
  const d = opts.data
  const supabase = createServiceRoleClient()
  const { data: rows } = await supabase
    .from('insurance_policies')
    .select('id, policy_number, start_date, end_date, premium_amount, notes')
    .eq('company_id', opts.companyId)
  const list = (rows ?? []) as ExistingPolicy[]
  const own = norm(d.number)
  const base = norm(d.baseNumber)
  const sameNumber = list.filter(p => (own && norm(p.policy_number) === own) || (base && norm(p.policy_number) === base))
  // Najnowszy okres tej polisy
  const existing = sameNumber.sort((a, b) => b.end_date.localeCompare(a.end_date))[0]
  const today = new Date().toISOString().slice(0, 10)

  if (existing) {
    const start = d.startDate
    const end = d.endDate
    const label = `${pl(today)}: ${opts.documentName}`

    // Ten sam okres albo starszy dokument tej polisy — tylko powiązanie
    if (start && end && ((start === existing.start_date && end === existing.end_date && d.relation !== 'annex') || end < existing.start_date)) {
      return { policyId: existing.id, action: 'linked', message: `Dokument powiązany z polisą ${existing.policy_number} w „Moje polisy”.` }
    }

    const insideCurrent = start ? start >= existing.start_date && start < existing.end_date && days(existing.end_date, start) > 45 : false
    if (d.relation === 'annex' || (insideCurrent && d.relation !== 'renewal')) {
      const extra = [d.insuredObject, d.sumInsured ? `suma ${d.sumInsured}` : null, d.premium !== null ? `składka ${money(d.premium)} zł` : null]
        .filter(Boolean)
        .join(', ')
      const patch: Record<string, unknown> = {
        notes: appendNote(existing.notes, `Aneks / rozszerzenie (${label})${extra ? `: ${extra}` : ''}`),
        updated_at: new Date().toISOString(),
      }
      if (end && end > existing.end_date) {
        patch.end_date = end
        patch.status = statusFor(end)
      }
      await supabase.from('insurance_policies').update(patch).eq('id', existing.id)
      return { policyId: existing.id, action: 'annex', message: `Aneks dopisany do polisy ${existing.policy_number} w „Moje polisy”.` }
    }

    if (start && end && start >= existing.start_date) {
      // Kontynuacja: nowy okres tej samej polisy
      const prev = `Poprzedni okres ${pl(existing.start_date)}–${pl(existing.end_date)}, składka ${money(Number(existing.premium_amount) || 0)} zł`
      await supabase
        .from('insurance_policies')
        .update({
          start_date: start,
          end_date: end,
          status: statusFor(end),
          premium_amount: d.premium ?? Number(existing.premium_amount) ?? 0,
          premium_frequency: d.frequency,
          ...(d.insurer ? { insurer_name: d.insurer } : {}),
          ...(d.insuredObject ? { insured_object: d.insuredObject } : {}),
          document_url: opts.documentUrl,
          next_payment_date: null,
          next_payment_amount: null,
          notes: appendNote(existing.notes, `Kontynuacja (${label}). ${prev}`),
          updated_at: new Date().toISOString(),
        })
        .eq('id', existing.id)
      return {
        policyId: existing.id,
        action: 'renewed',
        message: `Polisa ${existing.policy_number} przedłużona do ${pl(end)} w „Moje polisy” (bez nowej pozycji).`,
      }
    }
    return { policyId: existing.id, action: 'linked', message: `Dokument powiązany z polisą ${existing.policy_number} w „Moje polisy”.` }
  }

  if (!d.number || !d.insurer || !d.startDate || !d.endDate) {
    return {
      policyId: null,
      action: null,
      message: 'Dokument zapisany, ale nie udało się odczytać numeru, ubezpieczyciela albo okresu ochrony — dodaj polisę w „Moje polisy” ręcznie.',
    }
  }
  if (d.endDate < d.startDate) {
    return { policyId: null, action: null, message: 'Dokument zapisany, ale okres ochrony jest nieprawidłowy — dodaj polisę w „Moje polisy” ręcznie.' }
  }

  // Polisa auta z kartoteki (numer rejestracyjny / VIN w przedmiocie ubezpieczenia) → przypisana do auta
  const vehicleId = await policyVehicleFor(opts.companyId, { policy_type: d.type, insured_object: d.insuredObject, notes: opts.description })
    .then(r => r.vehicleId)
    .catch(() => null)
  const { data: pol, error } = await supabase
    .from('insurance_policies')
    .insert({
      company_id: opts.companyId,
      vehicle_id: vehicleId,
      policy_number: d.number,
      policy_type: d.type,
      status: statusFor(d.endDate),
      insurer_name: d.insurer,
      insured_object: d.insuredObject,
      start_date: d.startDate,
      end_date: d.endDate,
      premium_amount: d.premium ?? 0,
      premium_frequency: d.frequency,
      document_url: opts.documentUrl,
      notes: [d.sumInsured ? `Suma ubezpieczenia: ${d.sumInsured}` : null, d.relation === 'annex' ? 'Dodano z aneksu — brak polisy bazowej w systemie' : null, opts.description]
        .filter(Boolean)
        .join('\n') || null,
      source: 'upload',
      created_by: opts.userId,
    })
    .select('id')
    .single()
  if (error || !pol) {
    console.error('[documents/policy] insert error', error)
    return { policyId: null, action: null, message: 'Dokument zapisany, ale nie udało się dodać polisy do „Moje polisy”.' }
  }
  return { policyId: pol.id, action: 'created', message: `Polisa ${d.number} dodana do „Moje polisy”.` }
}
