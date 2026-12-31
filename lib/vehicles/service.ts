import { allRows, rowsIn } from '@/lib/supabase/fetch-all'
import { APP_LOCALE } from '@/lib/country'
import { insertDocuments } from '@/lib/documents/store'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { moduleDisabledMessage } from '@/lib/modules/server'
import {
  consumption,
  formatRegistration,
  lastOdometer,
  matchVehicle,
  normalizeRegistration,
  type Vehicle,
  type VehicleEvent,
} from './core'
import { EMPTY_READING, mergeReadings, readFuelFiles, type FuelReading } from './ai'
import { round2 } from '@/lib/utils'
import { todayInCountry } from '@/lib/today'

/**
 * Tankowanie z AI — wspólne dla uploadu w aplikacji i WhatsAppa:
 * odczyt zdjęć → dopasowanie auta → dopasowanie faktury z KSeF (albo paragon do „Moje dokumenty”) → zapis → spalanie.
 */

type DB = ReturnType<typeof createServiceRoleClient>

export interface FuelFile {
  bytes: Uint8Array
  mime: string
  name: string
  /** Adres pliku w aplikacji (/api/files/...) */
  url: string
  /** Rola pliku, gdy wiadomo (osobne pola w formularzu); auto = rozpozna AI */
  role: 'odometer' | 'receipt' | 'auto'
}

export interface VehicleWithOdo extends Vehicle {
  lastOdometer: number
}

/** Aktywne auta firmy z ostatnim przebiegiem. */
export async function vehiclesWithOdometer(supabase: DB, companyId: string): Promise<VehicleWithOdo[]> {
  const { data: vs } = await supabase
    .from('vehicles')
    .select('*')
    .eq('company_id', companyId)
    .is('archived_at', null)
    .order('registration')
  const list = (vs ?? []) as Vehicle[]
  if (list.length === 0) return []
  const { data: evs } = await rowsIn(
    list.map(v => v.id),
    part =>
      supabase
        .from('vehicle_events')
        .select('vehicle_id, odometer, status')
        .in('vehicle_id', part)
        .not('odometer', 'is', null),
  )
  const byVehicle = new Map<string, { odometer: number | null; status: 'draft' | 'done' }[]>()
  for (const e of (evs ?? []) as { vehicle_id: string; odometer: number | null; status: 'draft' | 'done' }[]) {
    const arr = byVehicle.get(e.vehicle_id) ?? []
    arr.push(e)
    byVehicle.set(e.vehicle_id, arr)
  }
  return list.map(v => ({ ...v, lastOdometer: lastOdometer(v, byVehicle.get(v.id) ?? []) }))
}

/** Firma ma auta w kartotece i włączony moduł Pojazdy (wtedy WhatsApp rozpoznaje tankowania). */
export async function companyHasVehicles(companyId: string): Promise<boolean> {
  if (await moduleDisabledMessage(companyId, 'vehicles')) return false
  const { count } = await createServiceRoleClient()
    .from('vehicles')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .is('archived_at', null)
  return (count ?? 0) > 0
}

/** Faktura zakupowa z KSeF pasująca do paragonu: ta sama kwota (±0,05 zł), data ±7 dni, zgodny NIP sprzedawcy, jeśli znany. */
export async function findKsefInvoice(
  supabase: DB,
  companyId: string,
  r: Pick<FuelReading, 'amount' | 'date' | 'sellerNip' | 'invoiceNumber'>,
) {
  if (r.amount === null) return null
  const date = r.date ?? todayInCountry()
  const from = new Date(Date.parse(date) - 7 * 86_400_000).toISOString().slice(0, 10)
  const to = new Date(Date.parse(date) + 7 * 86_400_000).toISOString().slice(0, 10)
  const { data } = await supabase
    .from('ksef_imported_invoices')
    .select('id, invoice_number, seller_nip, seller_name, gross_amount, issue_date, vehicle_id')
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject2')
    .gte('issue_date', from)
    .lte('issue_date', to)
    .gte('gross_amount', r.amount - 0.05)
    .lte('gross_amount', r.amount + 0.05)
    .limit(10)
  const rows = (data ?? []) as {
    id: string
    invoice_number: string | null
    seller_nip: string | null
    seller_name: string | null
    gross_amount: number
    issue_date: string
    vehicle_id: string | null
  }[]
  const nipOk = rows.filter(x => !r.sellerNip || (x.seller_nip ?? '').replace(/\D/g, '') === r.sellerNip)
  const byNumber = r.invoiceNumber
    ? nipOk.find(x => (x.invoice_number ?? '').replace(/\s/g, '') === r.invoiceNumber!.replace(/\s/g, ''))
    : null
  return byNumber ?? (nipOk.length === 1 ? nipOk[0] : null)
}

function readingFromEvent(e: VehicleEvent): FuelReading {
  return {
    ...EMPTY_READING,
    hasOdometer: e.odometer !== null,
    hasDocument: !!e.receipt_url || e.amount !== null,
    odometer: e.odometer,
    liters: e.liters === null ? null : Number(e.liters),
    amount: e.amount === null ? null : Number(e.amount),
    currency: e.currency,
    date: e.event_date,
    station: e.station,
    sellerNip: e.seller_nip,
    invoiceNumber: e.invoice_number,
  }
}

/** Rola pliku bez wskazania w formularzu: jedno zdjęcie z paragonem = paragon, inaczej licznik; kilka plików: pierwszy licznik, reszta paragon. */
function autoRole(r: FuelReading, count: number, odometerUrl: string | null): 'odometer' | 'receipt' {
  if (count === 1) return r.hasDocument ? 'receipt' : 'odometer'
  return r.hasOdometer && !odometerUrl ? 'odometer' : 'receipt'
}

export interface RefuelResult {
  /** false = to nie było zdjęcie licznika ani paragonu za paliwo */
  handled: boolean
  event: VehicleEvent | null
  vehicle: VehicleWithOdo | null
  complete: boolean
  reading: FuelReading
  /** Spalanie l/100 km na ostatnim odcinku (gdy policzone) */
  per100: number | null
  message: string
}

const fmtNum = (n: number, d = 0) =>
  n.toLocaleString(APP_LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d })

export function refuelSummary(r: {
  vehicle: { registration: string } | null
  reading: FuelReading
  per100: number | null
  complete: boolean
  extra?: string[]
}): string {
  const parts: string[] = []
  if (r.reading.odometer !== null) parts.push(`${fmtNum(r.reading.odometer)} km`)
  if (r.reading.liters !== null) parts.push(`${fmtNum(r.reading.liters, 2)} l`)
  if (r.reading.amount !== null)
    parts.push(`${fmtNum(r.reading.amount, 2)} ${r.reading.currency === 'UAH' ? 'грн' : r.reading.currency}`)
  if (r.per100 !== null) parts.push(`spalanie ${fmtNum(r.per100, 1)} l/100 km`)
  const head = r.vehicle ? `Tankowanie ${formatRegistration(r.vehicle.registration)}` : 'Tankowanie (auto do wybrania)'
  let msg = `${head}: ${parts.join(', ') || 'brak odczytanych danych'}.`
  if (!r.complete) {
    if (!r.reading.hasOdometer) msg += ' Wyślij jeszcze zdjęcie licznika z przebiegiem.'
    else if (!r.reading.hasDocument) msg += ' Wyślij jeszcze paragon albo fakturę za paliwo.'
  }
  for (const e of r.extra ?? []) msg += ` ${e}`
  return msg
}

/**
 * Zapisuje tankowanie. Dla WhatsAppa łączy zdjęcia wysłane osobno w ciągu 30 minut (szkic → komplet).
 */
export async function recordRefuel(opts: {
  companyId: string
  userId: string | null
  source: 'upload' | 'whatsapp'
  files: FuelFile[]
  vehicleId?: string | null
  phone?: string | null
  /** Ręczne poprawki z formularza (nadpisują odczyt AI) */
  manual?: Partial<Pick<FuelReading, 'odometer' | 'liters' | 'amount' | 'date'>> & {
    fullTank?: boolean
    notes?: string | null
  }
  /** Wiadomość wprost mówi o tankowaniu (WhatsApp): zapisujemy, nawet gdy AI nie jest pewne */
  forced?: boolean
}): Promise<RefuelResult> {
  const supabase = createServiceRoleClient()
  const fileReading = await readFuelFiles(opts.files, opts.companyId, opts.userId)
  let reading = fileReading
  const empty = (msg: string): RefuelResult => ({
    handled: false,
    event: null,
    vehicle: null,
    complete: false,
    reading,
    per100: null,
    message: msg,
  })

  // Szkic z WhatsAppa z ostatnich 30 minut (licznik albo paragon przyszedł wcześniej)
  let draft: VehicleEvent | null = null
  if (opts.source === 'whatsapp' && opts.phone) {
    const since = new Date(Date.now() - 30 * 60_000).toISOString()
    const { data } = await supabase
      .from('vehicle_events')
      .select('*')
      .eq('company_id', opts.companyId)
      .eq('whatsapp_phone', opts.phone)
      .eq('status', 'draft')
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(1)
    draft = ((data ?? [])[0] as VehicleEvent | undefined) ?? null
  }

  // Zdjęcie bez licznika i bez paragonu za paliwo to nie tankowanie (chyba że wiadomość wprost o nim mówi)
  if (!reading.hasOdometer && !reading.hasDocument && !opts.forced && opts.source === 'whatsapp') {
    return empty('')
  }
  // Paragon za paliwo, a w szkicu już jest paragon → nowe tankowanie, nie łączymy
  if (draft && reading.hasDocument && draft.receipt_url && !reading.hasOdometer) draft = null
  if (draft && reading.hasOdometer && draft.odometer !== null && !reading.hasDocument) draft = null
  if (draft) reading = mergeReadings(readingFromEvent(draft), reading)

  const m = opts.manual ?? {}
  if (m.odometer !== undefined && m.odometer !== null) reading = { ...reading, odometer: m.odometer, hasOdometer: true }
  if (m.liters !== undefined && m.liters !== null) reading = { ...reading, liters: m.liters }
  if (m.amount !== undefined && m.amount !== null) reading = { ...reading, amount: m.amount, hasDocument: true }
  if (m.date) reading = { ...reading, date: m.date }

  // Auto
  const vehicles = await vehiclesWithOdometer(supabase, opts.companyId)
  let vehicle: VehicleWithOdo | null = null
  const extra: string[] = []
  if (opts.vehicleId) {
    vehicle = vehicles.find(v => v.id === opts.vehicleId) ?? null
    if (!vehicle) throw new Error('Nie znaleziono auta w tej firmie')
  } else if (draft?.vehicle_id) {
    vehicle = vehicles.find(v => v.id === draft!.vehicle_id) ?? null
  }
  if (!vehicle) {
    vehicle = matchVehicle(vehicles, { registration: reading.registration, odometer: reading.odometer }).vehicle
    if (!vehicle && vehicles.length > 1) {
      extra.push(
        `Nie rozpoznałem auta — odpisz numerem rejestracyjnym (${vehicles.map(v => formatRegistration(v.registration)).join(', ')}) albo wybierz je w aplikacji.`,
      )
    }
  }
  if (vehicle && reading.odometer !== null && reading.odometer < vehicle.lastOdometer && !draft?.odometer) {
    extra.push(
      `Uwaga: przebieg jest niższy niż ostatni zapisany (${fmtNum(vehicle.lastOdometer)} km) — sprawdź zdjęcie.`,
    )
  }

  // Pliki: rola wg formularza albo wg odczytu AI
  let odometerUrl = draft?.odometer_photo_url ?? null
  let receiptUrl = draft?.receipt_url ?? null
  let receiptName = draft?.receipt_name ?? null
  let receiptFile: FuelFile | null = null
  for (const f of opts.files) {
    const role = f.role !== 'auto' ? f.role : autoRole(fileReading, opts.files.length, odometerUrl)
    if (role === 'odometer' && !odometerUrl) odometerUrl = f.url
    else if (!receiptUrl) {
      receiptUrl = f.url
      receiptName = f.name
      receiptFile = f
    }
  }

  const complete = reading.odometer !== null && (reading.amount !== null || reading.liters !== null)
  const status: 'draft' | 'done' = opts.source === 'whatsapp' && !complete ? 'draft' : 'done'
  const eventDate = reading.date ?? todayInCountry()

  // Faktura z KSeF (gdy już przyszła) — wtedy paragon nie trafia osobno do „Moje dokumenty”
  let ksefId = draft?.ksef_invoice_id ?? null
  let documentId = draft?.document_id ?? null
  if (!ksefId && reading.amount !== null) {
    const inv = await findKsefInvoice(supabase, opts.companyId, reading)
    if (inv) {
      ksefId = inv.id
      if (vehicle && !inv.vehicle_id)
        await supabase.from('ksef_imported_invoices').update({ vehicle_id: vehicle.id }).eq('id', inv.id)
      extra.push(`Połączyłem z fakturą ${inv.invoice_number ?? ''} z KSeF.`.replace('  ', ' '))
    }
  }
  if (!ksefId && !documentId && receiptFile && reading.hasDocument) {
    const { data: doc } = await insertDocuments(supabase, {
      company_id: opts.companyId,
      file_name: `Paliwo ${vehicle ? formatRegistration(vehicle.registration) + ' ' : ''}${eventDate}`,
      original_file_name: receiptFile.name,
      document_type: reading.documentKind === 'invoice' ? 'cost_invoice' : 'receipt',
      description: 'Tankowanie (dodane z modułu Pojazdy)',
      file_path: receiptFile.url.replace(/^\/api\/files\//, ''),
      file_url: receiptFile.url,
      mime_type: receiptFile.mime,
      file_size: receiptFile.bytes.length,
      status: 'received',
      source: opts.source === 'whatsapp' ? 'whatsapp' : 'upload',
      uploaded_by: opts.userId,
      month: eventDate.slice(0, 7),
      amount: reading.amount,
      currency: reading.amount === null ? null : reading.currency,
      doc_date: reading.date,
      counterparty: reading.station,
      ai_invoice_number: reading.invoiceNumber,
      ai_issue_date: reading.date,
      ai_contractor_nip: reading.sellerNip,
      ai_contractor_name: reading.station,
      ai_gross_amount: reading.amount,
      ai_currency: reading.currency,
      vehicle_id: vehicle?.id ?? null,
      is_test_data: false,
    })
      .select('id')
      .single()
    documentId = doc?.id ?? null
  }

  const row = {
    company_id: opts.companyId,
    vehicle_id: vehicle?.id ?? null,
    kind: 'fuel' as const,
    status,
    event_date: eventDate,
    odometer: reading.odometer,
    liters: reading.liters,
    amount: reading.amount,
    currency: reading.currency,
    full_tank: m.fullTank ?? true,
    station: reading.station,
    seller_nip: reading.sellerNip,
    invoice_number: reading.invoiceNumber,
    notes: m.notes ?? draft?.notes ?? null,
    odometer_photo_url: odometerUrl,
    receipt_url: receiptUrl,
    receipt_name: receiptName,
    document_id: documentId,
    ksef_invoice_id: ksefId,
    source: opts.source,
    whatsapp_phone: opts.phone ?? null,
    ai_note: reading.note,
    updated_at: new Date().toISOString(),
  }
  const saved = draft
    ? await supabase.from('vehicle_events').update(row).eq('id', draft.id).select('*').single()
    : await supabase
        .from('vehicle_events')
        .insert({ ...row, created_by: opts.userId })
        .select('*')
        .single()
  if (saved.error) throw new Error(saved.error.message)
  const event = saved.data as VehicleEvent
  if (documentId && vehicle)
    await supabase.from('documents').update({ vehicle_id: vehicle.id }).eq('id', documentId).is('vehicle_id', null)

  // Spalanie na odcinku zakończonym tym tankowaniem
  let per100: number | null = null
  if (vehicle && status === 'done') {
    const { data: fuel } = await allRows(
      supabase
        .from('vehicle_events')
        .select('id, kind, status, event_date, odometer, liters, full_tank')
        .eq('vehicle_id', vehicle.id)
        .eq('kind', 'fuel'),
    )
    const c = consumption((fuel ?? []) as VehicleEvent[])
    per100 = c.points.find(p => p.eventId === event.id)?.per100 ?? null
  }

  const result = { handled: true, event, vehicle, complete, reading, per100 }
  return { ...result, message: refuelSummary({ ...result, extra }) }
}

/** Odpowiedź „WX 12345” na pytanie o auto: przypina ostatni szkic / tankowanie bez auta z tego numeru. */
export async function assignVehicleByReply(companyId: string, phone: string, body: string): Promise<string | null> {
  const reg = normalizeRegistration(body)
  if (reg.length < 4 || reg.length > 9) return null
  const supabase = createServiceRoleClient()
  const vehicles = await vehiclesWithOdometer(supabase, companyId)
  const v = vehicles.find(x => normalizeRegistration(x.registration) === reg)
  if (!v) return null
  const since = new Date(Date.now() - 2 * 3600_000).toISOString()
  const { data } = await supabase
    .from('vehicle_events')
    .select('id, document_id, ksef_invoice_id')
    .eq('company_id', companyId)
    .eq('whatsapp_phone', phone)
    .is('vehicle_id', null)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(1)
  const e = data?.[0] as { id: string; document_id: string | null; ksef_invoice_id: string | null } | undefined
  if (!e) return null
  await supabase
    .from('vehicle_events')
    .update({ vehicle_id: v.id, updated_at: new Date().toISOString() })
    .eq('id', e.id)
  if (e.document_id)
    await supabase.from('documents').update({ vehicle_id: v.id }).eq('id', e.document_id).is('vehicle_id', null)
  if (e.ksef_invoice_id)
    await supabase
      .from('ksef_imported_invoices')
      .update({ vehicle_id: v.id })
      .eq('id', e.ksef_invoice_id)
      .is('vehicle_id', null)
  return `Przypisałem tankowanie do ${formatRegistration(v.registration)}.`
}
