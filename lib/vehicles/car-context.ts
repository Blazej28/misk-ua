import { leaseCarValue, leaseCostLimit, type Lease } from '@/lib/leases/core'
import { allRows } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { proposeCarSplit, type CardTx, type LeaseLimit, type SplitCar } from './car-propose'
import type { CarPart } from './car-split'
import type { CarContext, FuelVehicle } from './fuel-month'

/** Dane do podpowiedzi podziału faktury na auta (serwer): auta, umowy leasingu, transakcje kart paliwowych, podatek firmy. */

/** Formy opodatkowania CIT: przy nich nie ma „samochodu prywatnego przedsiębiorcy” (20% kosztu, art. 23 ust. 1 pkt 46 PIT) */
export const isPit = (taxForm: string | null | undefined): boolean => !!taxForm && !/cit|not_set/.test(taxForm)

export async function loadCarVehicles(companyId: string): Promise<FuelVehicle[]> {
  const { data } = await createServiceRoleClient()
    .from('vehicles')
    .select('id, registration, make, model, usage_kind, vat_class, vat26_date')
    .eq('company_id', companyId)
    .is('archived_at', null)
    .order('registration')
  return (data ?? []) as unknown as FuelVehicle[]
}

/** Część kosztu leasingu wg limitu wartości auta, po id umowy i po id auta (umowa niewykupiona ma pierwszeństwo). */
async function leaseLimits(companyId: string, year: string): Promise<Map<string, LeaseLimit>> {
  const { data } = await allRows(
    createServiceRoleClient()
      .from('leases')
      .select(
        'id, vehicle_id, subject_kind, car_category, emission, start_date, lease_type, subject_value_net, vat_deduction, bought_out_at',
      )
      .eq('company_id', companyId)
      .order('id'),
  )
  const out = new Map<string, LeaseLimit>()
  const rows = ((data ?? []) as unknown as Lease[]).sort(
    (a, b) => Number(!!b.bought_out_at) - Number(!!a.bought_out_at),
  )
  for (const l of rows) {
    if (l.subject_kind !== 'vehicle') continue
    const limit = leaseCostLimit(l, year)
    const value = leaseCarValue(l)
    const ratio =
      limit === null ? 1 : value && value > 0 ? Math.min(1, Math.round((limit / value) * 10_000) / 10_000) : null
    const x: LeaseLimit = { ratio, value, financial: l.lease_type === 'financial' }
    out.set(l.id, x)
    if (l.vehicle_id) out.set(l.vehicle_id, x)
  }
  return out
}

/** `from`–`to`: daty wystawienia faktur, dla których liczymy podpowiedź. */
export async function loadCarContext(
  companyId: string,
  from: string,
  to: string,
  taxForm: string | null | undefined,
): Promise<CarContext> {
  const since = new Date(Date.parse(`${from}T12:00:00Z`) - 62 * 86_400_000).toISOString().slice(0, 10)
  const [leases, cards] = await Promise.all([
    leaseLimits(companyId, to.slice(0, 4)),
    allRows(
      createServiceRoleClient()
        .from('fuel_card_transactions')
        .select('id, tx_date, vehicle_id, amount')
        .eq('company_id', companyId)
        .eq('currency', 'UAH')
        .gte('tx_date', since)
        .lte('tx_date', to)
        .order('id'),
    ),
  ])
  return { pit: isPit(taxForm), leases, cards: (cards.data ?? []) as unknown as CardTx[] }
}

/**
 * Podział zapisywany sam, gdy całą fakturę za leasing albo ubezpieczenie auta osobowego księguje się jako zwykły koszt:
 * rata nie podlega limitowi 75%, tylko limitowi wartości auta.
 */
export function autoCostSplit(
  inv: {
    lease_id?: string | null
    vehicle_id: string | null
    net_amount: unknown
    vat_amount: unknown
    issue_date: string | null
    seller_name: string | null
    xml_content: string | null
  },
  cars: SplitCar[],
  ctx: CarContext,
): CarPart[] | null {
  const p = proposeCarSplit(
    {
      net: Number(inv.net_amount) || 0,
      vat: Number(inv.vat_amount) || 0,
      issue_date: inv.issue_date,
      seller_name: inv.seller_name,
      xml_content: inv.xml_content,
      vehicle_id: inv.vehicle_id,
    },
    cars,
    { pit: ctx.pit, lease: ctx.leases?.get(inv.lease_id ?? '') ?? ctx.leases?.get(inv.vehicle_id ?? '') ?? null },
  )
  return p?.by === 'cost' ? p.parts : null
}
