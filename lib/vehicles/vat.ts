import { findRegistrationInText, formatRegistration } from './core'
import { guessGroup } from './costs'
import { fuelLines } from './fuel-kind'

/**
 * Odliczenie VAT od paliwa i kosztów auta (gniazdo3):
 * – osobowy: 50% VAT (kategoria „Pojazd mieszany”), 100% dopiero po zgłoszeniu VAT-26 (vat26_date),
 * – ciężarowy / specjalny (homologacja N1 itd.): 100% VAT.
 * Auto rozpoznajemy po przypisaniu faktury do auta albo po numerze rejestracyjnym w treści faktury z KSeF.
 */
export const VAT_CLASSES = ['passenger', 'truck'] as const
export type VatClass = (typeof VAT_CLASSES)[number]
export const VAT_CLASS_LABEL: Record<VatClass, string> = {
  passenger: 'Osobowy (50% VAT, 100% po VAT-26)',
  truck: 'Ciężarowy / specjalny (100% VAT)',
}

export type VatVehicle = { id: string; registration: string; vat_class?: string | null; vat26_date?: string | null }

/** 25. dzień miesiąca następującego po miesiącu daty (termin VAT-26, art. 86a ust. 12 ustawy o VAT). */
function vat26Deadline(expenseDate: string): string {
  const y = Number(expenseDate.slice(0, 4))
  const m = Number(expenseDate.slice(5, 7))
  return m === 12 ? `${y + 1}-01-25` : `${y}-${String(m + 1).padStart(2, '0')}-25`
}

/**
 * Kategoria kosztu auta. Osobowe z VAT-26: 100% VAT dla wydatków od 1. dnia miesiąca złożenia VAT-26
 * (spóźnione zgłoszenie, art. 86a ust. 13), a wcześniejszy wydatek – tylko gdy VAT-26 złożono do 25. dnia miesiąca
 * po miesiącu tego wydatku (art. 86a ust. 12; termin liczy się od pierwszego wydatku – przy starszych wydatkach
 * sprawdź z księgową). Bez daty wydatku – jak dotąd (100% po VAT-26).
 */
export function vehicleCostCategory(
  v: Pick<VatVehicle, 'vat_class' | 'vat26_date'>,
  expenseDate?: string | null,
): 'car_business' | 'car_mixed' {
  if (v.vat_class === 'truck') return 'car_business'
  if (!v.vat26_date) return 'car_mixed'
  const vat26 = v.vat26_date.slice(0, 10)
  const day = expenseDate ? String(expenseDate).slice(0, 10) : ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{4}-\d{2}-\d{2}$/.test(vat26)) return 'car_business'
  if (day >= `${vat26.slice(0, 7)}-01`) return 'car_business'
  return vat26 <= vat26Deadline(day) ? 'car_business' : 'car_mixed'
}

/** Sposób rozliczenia auta w karcie auta (Pojazdy): to samo, co program stosuje przy księgowaniu paliwa i kosztów auta. */
export function vehicleVatSummary(
  v: Pick<VatVehicle, 'vat_class' | 'vat26_date'> & { usage_kind?: string | null },
): string {
  if (v.usage_kind === 'private') return 'Auto prywatne – koszty bez odliczenia z firmy'
  if (v.vat_class === 'truck') return 'Ciężarowe – 100% VAT, 100% koszt'
  if (v.vat26_date)
    return `Osobowe z VAT-26 (od ${v.vat26_date.split('-').reverse().join('.')}) – 100% VAT, kilometrówka`
  return 'Osobowe, użytek mieszany – 50% VAT, 75% koszt'
}

const FUEL_IN_TEXT = /paliw|olej nap|diesel|benzyn|\bON\b|\bPB ?9[58]\b|\bLPG\b|adblue/i

export type VehicleSuggestion = {
  vehicle_id: string | null
  registration: string | null
  category: 'car_business' | 'car_mixed'
  /** true = paliwo bez rozpoznanego auta: ostrożnie 50% */
  noVehicle: boolean
  fuel: boolean
  /** Paliwo rozpoznane tylko po pozycjach faktury (sprzedawca nie wygląda na stację) */
  byLines?: boolean
}

/** Podpowiedź księgowania faktury zakupowej związanej z autem (null = nie dotyczy auta). */
export function suggestVehicleBooking<V extends VatVehicle>(
  inv: {
    vehicle_id?: string | null
    seller_name?: string | null
    xml_content?: string | null
    issue_date?: string | null
  },
  vehicles: V[],
): VehicleSuggestion | null {
  const assigned = inv.vehicle_id ? (vehicles.find(v => v.id === inv.vehicle_id) ?? null) : null
  const found = assigned ?? findRegistrationInText(inv.xml_content ?? null, vehicles)
  const fuel = guessGroup(inv.seller_name) === 'fuel' || FUEL_IN_TEXT.test(inv.xml_content ?? '')
  if (found) {
    return {
      vehicle_id: found.id,
      registration: formatRegistration(found.registration),
      category: vehicleCostCategory(found, inv.issue_date),
      noVehicle: false,
      fuel,
    }
  }
  if (fuel && guessGroup(inv.seller_name) === 'fuel')
    return { vehicle_id: null, registration: null, category: 'car_mixed', noVehicle: true, fuel }
  // Sprzedawca bez „stacji” w nazwie (np. „Jan Nowak Sp.j.”), ale na fakturze jest benzyna, diesel, LPG albo AdBlue
  // i to paliwo jest większością faktury: 10 l AdBlue przy zakupie maszyny nie robi z niej kosztu auta
  const lines = fuelLines(inv.xml_content)
  const fuelNet = Math.abs(lines?.parts.reduce((s, p) => s + p.net, 0) ?? 0)
  const otherNet = lines?.other.reduce((s, o) => s + Math.abs(o.net), 0) ?? 0
  if (lines?.parts.length && fuelNet > otherNet)
    return { vehicle_id: null, registration: null, category: 'car_mixed', noVehicle: true, fuel: true, byLines: true }
  return null
}

/** Kategorie ogólne: przy fakturze za paliwo / auto program sam zamienia je na kategorię auta. Wybór wprost (auto, bez VAT, ŚT…) zostaje. */
export const GENERIC_COST_CATEGORIES = ['goods', 'purchase_side_costs', 'other_expenses']

export function resolveVehicleCategory(
  chosen: string,
  s: VehicleSuggestion | null,
): { category: string; vehicle_id: string | null } {
  // Towar handlowy (np. stacja kupuje paliwo do odsprzedaży): samo paliwo w pozycjach nie zmienia wyboru
  if (s?.byLines && chosen === 'goods') return { category: chosen, vehicle_id: null }
  if (s && GENERIC_COST_CATEGORIES.includes(chosen)) return { category: s.category, vehicle_id: s.vehicle_id }
  return { category: chosen, vehicle_id: s?.vehicle_id ?? null }
}
