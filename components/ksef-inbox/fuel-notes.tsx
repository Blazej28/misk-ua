import { CAR_COST_LABEL } from '@/lib/vehicles/car-propose'
import { FUEL_KIND_LABEL } from '@/lib/vehicles/fuel-kind'
import type { FuelCategory, FuelInvoice, FuelNote, FuelVehicle } from '@/lib/vehicles/fuel-month'
import { formatRegistration } from '@/lib/vehicles/core'
import { APP_LOCALE } from '@/lib/country'

/** Odpowiedź GET /api/ksef/inbox/fuel */
export interface FuelResponse {
  month: string
  vat_payer: boolean
  /** firma na PIT: auto prywatne przedsiębiorcy to 20% kosztu */
  pit: boolean
  vehicles: FuelVehicle[]
  invoices: FuelInvoice[]
}

export const FUEL_CATEGORY_OPTIONS: { value: FuelCategory; label: string }[] = [
  { value: 'car_mixed', label: '50% VAT – auto także prywatnie' },
  { value: 'car_business', label: '100% VAT – tylko firmowo' },
  { value: 'no_vat_deduction', label: '0% – bez odliczenia VAT' },
]

export const FUEL_NOTE_TEXT: Record<FuelNote, string> = {
  to_describe: 'Faktura czeka na opis w firmie.',
  no_lines: 'Nie widać pozycji faktury, więc rodzaj paliwa sprawdź w podglądzie.',
  many_cars: 'Na fakturze jest kilka aut. Kliknij „Podziel na auta”, żeby każde miało swoje odliczenie.',
  no_vehicle: 'Nie wiadomo, do którego auta. Bez auta podpowiadamy ostrożnie 50%.',
  private_car:
    'Auto prywatne przedsiębiorcy: kosztem jest 20% wydatku. Zapisuje to „Podziel na auta” (część w kosztach 20%).',
  no_trips: '100% VAT wymaga kilometrówki, a w tym miesiącu nie ma w programie żadnego przejazdu tym autem.',
  other_lines: 'Na fakturze są też inne pozycje niż paliwo. Rozdziela je „Podziel na auta”.',
  bulk: 'Duża ilość paliwa. Sprawdź, czy to nie zakup do zbiornika, maszyn albo na sprzedaż.',
  booked_other: 'Zaksięgowana z innym odliczeniem VAT niż w tym wierszu.',
  unknown_plate: 'Na fakturze jest numer rejestracyjny, którego nie ma w Pojazdach. Dodaj auto albo zostaw w grupie.',
  split_group: 'Część faktury nie ma numeru auta. Trafia do grupy z ostrożnym odliczeniem 50%.',
  split_other: 'Część pozycji nie dotyczy auta. Sprawdź ich odliczenie VAT.',
  lease_limit:
    'Leasing: uzupełnij w Pojazdach umowę i wartość auta. Od 2026 r. limit to 100 000 грн, przy emisji poniżej 50 g CO₂/km 150 000 грн, przy elektrycznym 225 000 грн.',
  lease_75: 'Rata leasingu nie podlega limitowi 75%. Kliknij „Podziel na auta”, żeby policzyć koszt bez niego.',
  insurance: 'OC i NNW idą w koszty w całości, AC tylko w proporcji 150 000 грн do wartości auta.',
  maybe_asset: 'Duża kwota. Zakup albo wykup auta księguje się jako środek trwały, a nie koszt.',
}

export const nf = (v: number, digits = 2) =>
  v.toLocaleString(APP_LOCALE, { minimumFractionDigits: digits, maximumFractionDigits: digits })

export const fuelKindsText = (inv: FuelInvoice) =>
  inv.parts.map(p => FUEL_KIND_LABEL[p.kind] + (p.liters ? ` ${nf(p.liters)} l` : '')).join(' + ') ||
  CAR_COST_LABEL[inv.cost]

/** „WX 12345 Skoda Octavia” */
export const vehicleName = (v: FuelVehicle) =>
  [formatRegistration(v.registration), v.make, v.model].filter(Boolean).join(' ')

/** Dlaczego 50% albo 100% przy tym aucie. */
export function fuelReason(v: FuelVehicle | null | undefined, c: FuelCategory): string {
  if (!v) return 'Nie znamy auta, więc ostrożnie 50%.'
  if (v.vat_class === 'truck') return 'Auto ciężarowe lub specjalne: 100% VAT.'
  if (c === 'car_business') return 'Auto osobowe zgłoszone na VAT-26 z kilometrówką: 100% VAT.'
  if (v.vat26_date) return 'Auto ma VAT-26, ale zgłoszenie nie obejmuje daty tej faktury: 50% VAT.'
  return 'Auto osobowe bez VAT-26 i kilometrówki: 50% VAT.'
}
