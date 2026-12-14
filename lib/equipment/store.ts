import type { SupabaseClient } from '@supabase/supabase-js'
import { localToUtc } from '@/lib/si-msk/reminders-core'
import {
  OPERATOR_DOC_KINDS,
  dmy,
  inspectionStatus,
  isSupervision,
  nameKey,
  operatorMatches,
  reminderDates,
  sortInspections,
  type DeviceCategory,
  type EquipmentInspection,
  type EquipmentSubject,
  type InspectionInput,
  type InspectionKind,
  type QualifiedOperator,
  type SubjectKind,
} from './core'
import { EQUIPMENT_COUNTRY, EQUIPMENT_WORDS, ET } from './texts'

/**
 * Badania i dozór sprzętu – zapis i odczyt (tabela equipment_inspections, migracja PL 319 / SK 125 / UA 281).
 * Przypomnienia 30/14/7 dni przed terminem to przypomnienia MiSKI (miska_reminders, jak przy Licencjach).
 * Plik identyczny w PL, SK i UA (narzędzia z kodami QR są tylko w PL – brak tabeli tools jest pomijany).
 */
export const EQUIPMENT_PATH = '/client/badania-sprzetu'
const COLS =
  'id, subject_kind, subject_id, subject_name, kind, device_category, registry_number, inspector, last_date, due_date, notes, document_id, reminder_ids, created_at, documents:document_id (file_name, file_url)'

type Row = {
  id: string
  subject_kind: string
  subject_id: string | null
  subject_name: string
  kind: string
  device_category: string | null
  registry_number: string | null
  inspector: string | null
  last_date: string | null
  due_date: string | null
  notes: string | null
  document_id: string | null
  reminder_ids: string[] | null
  created_at: string
  documents: { file_name: string | null; file_url: string | null } | null
}

const day = (v: string | null) => (v ? String(v).slice(0, 10) : null)

const toInspection = (r: Row): EquipmentInspection => ({
  id: r.id,
  subjectKind: r.subject_kind as SubjectKind,
  subjectId: r.subject_id,
  subjectName: r.subject_name,
  kind: r.kind as InspectionKind,
  deviceCategory: (r.device_category as DeviceCategory | null) ?? null,
  registryNumber: r.registry_number,
  inspector: r.inspector,
  lastDate: day(r.last_date),
  dueDate: day(r.due_date),
  notes: r.notes,
  documentId: r.document_id,
  fileName: r.documents?.file_name ?? null,
  fileUrl: r.documents?.file_url ?? null,
  createdAt: r.created_at,
})

/** Dzisiejsza data w strefie kraju wersji (RRRR-MM-DD). */
export function todayLocal(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: EQUIPMENT_COUNTRY.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

export async function listInspections(
  db: SupabaseClient,
  companyId: string,
  subject?: { kind: SubjectKind; id: string } | null,
): Promise<EquipmentInspection[]> {
  let q = db.from('equipment_inspections').select(COLS).eq('company_id', companyId)
  if (subject) q = q.eq('subject_kind', subject.kind).eq('subject_id', subject.id)
  const { data, error } = await q.limit(1000)
  if (error) throw new Error(error.message)
  return sortInspections(((data ?? []) as unknown as Row[]).map(toInspection))
}

async function getRow(db: SupabaseClient, companyId: string, id: string): Promise<Row | null> {
  const { data } = await db
    .from('equipment_inspections')
    .select(COLS)
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  return (data as unknown as Row | null) ?? null
}

/** Sprzęt firmy do wyboru: auta (Pojazdy), narzędzia i maszyny (Narzędzia, gdy są), przedmioty leasingu (nie auta). */
export async function listSubjects(db: SupabaseClient, companyId: string): Promise<EquipmentSubject[]> {
  const [veh, tools, leases] = await Promise.all([
    db
      .from('vehicles')
      .select('id, registration, make, model')
      .eq('company_id', companyId)
      .is('archived_at', null)
      .limit(500),
    db
      .from('tools')
      .select('id, code, name, manufacturer, model, status')
      .eq('company_id', companyId)
      .not('status', 'in', '(unassigned,retired)')
      .limit(3000),
    db
      .from('leases')
      .select('id, subject_name, subject_kind, lessor_name, contract_number')
      .eq('company_id', companyId)
      .neq('subject_kind', 'vehicle')
      .limit(500),
  ])
  const out: EquipmentSubject[] = []
  for (const v of (veh.data ?? []) as { id: string; registration: string; make: string | null; model: string | null }[])
    out.push({ kind: 'vehicle', id: v.id, name: [v.registration, v.make, v.model].filter(Boolean).join(' ') })
  for (const t of (tools.error ? [] : (tools.data ?? [])) as {
    id: string
    code: string
    name: string | null
    manufacturer: string | null
    model: string | null
  }[])
    out.push({
      kind: 'tool',
      id: t.id,
      name: [t.code, t.name || [t.manufacturer, t.model].filter(Boolean).join(' ')].filter(Boolean).join(' – '),
    })
  for (const l of (leases.data ?? []) as {
    id: string
    subject_name: string | null
    lessor_name: string
    contract_number: string | null
  }[])
    out.push({
      kind: 'lease',
      id: l.id,
      name: l.subject_name || [l.lessor_name, l.contract_number].filter(Boolean).join(' '),
    })
  return out
}

async function cancelReminders(db: SupabaseClient, ids: string[] | null | undefined) {
  if (ids?.length)
    await db.from('miska_reminders').update({ status: 'cancelled' }).in('id', ids).eq('status', 'pending')
}

/**
 * Przypomnienia MiSKI 30, 14 i 7 dni przed terminem o 8:00: osobie, która dodała badanie, i właścicielom /
 * administratorom firmy. Stare przypomnienia tego badania są odwoływane.
 */
async function scheduleReminders(
  db: SupabaseClient,
  r: {
    id: string
    companyId: string
    kind: InspectionKind
    subjectName: string
    dueDate: string | null
    userId: string | null
    old?: string[] | null
  },
): Promise<boolean> {
  await cancelReminders(db, r.old)
  const slots = reminderDates(r.dueDate, todayLocal())
    .map(d => ({ at: localToUtc(d.date, '08:00', EQUIPMENT_COUNTRY.timeZone), days: d.days }))
    .filter((s): s is { at: Date; days: number } => !!s.at && s.at.getTime() > Date.now())
  let ids: string[] = []
  if (slots.length && r.dueDate) {
    const { data: owners } = await db
      .from('company_users')
      .select('user_id')
      .eq('company_id', r.companyId)
      .in('role', ['company_owner', 'company_admin'])
      .limit(10)
    const who = [...new Set([r.userId, ...(owners ?? []).map(o => String(o.user_id))].filter(Boolean) as string[])]
    const rows = slots.flatMap(s =>
      who.map(u => ({
        user_id: u,
        company_id: r.companyId,
        text: ET.reminder(r.kind, r.subjectName, dmy(r.dueDate), s.days).slice(0, 300),
        remind_at: s.at.toISOString(),
        link: EQUIPMENT_PATH,
      })),
    )
    if (rows.length) {
      const { data } = await db.from('miska_reminders').insert(rows).select('id')
      ids = (data ?? []).map(x => String(x.id))
    }
  }
  await db.from('equipment_inspections').update({ reminder_ids: ids }).eq('id', r.id)
  return ids.length > 0
}

const toDb = (i: InspectionInput) => ({
  subject_kind: i.subjectKind,
  subject_id: i.subjectId,
  subject_name: i.subjectName,
  kind: i.kind,
  device_category: i.deviceCategory,
  registry_number: i.registryNumber,
  inspector: i.inspector,
  last_date: i.lastDate,
  due_date: i.dueDate,
  notes: i.notes,
})

/** Sprzęt wybrany z listy musi należeć do tej firmy (nazwa z bazy, nie z formularza). */
async function verifySubject(
  db: SupabaseClient,
  companyId: string,
  i: InspectionInput,
): Promise<InspectionInput | null> {
  if (i.subjectKind === 'other' || !i.subjectId) return { ...i, subjectId: null }
  const found = (await listSubjects(db, companyId)).find(s => s.kind === i.subjectKind && s.id === i.subjectId)
  return found ? { ...i, subjectName: found.name } : null
}

export async function createInspection(
  db: SupabaseClient,
  r: { companyId: string; input: InspectionInput; documentId?: string | null; createdBy: string | null },
): Promise<{ inspection: EquipmentInspection; reminded: boolean } | 'bad_subject'> {
  const input = await verifySubject(db, r.companyId, r.input)
  if (!input) return 'bad_subject'
  const { data, error } = await db
    .from('equipment_inspections')
    .insert({ company_id: r.companyId, ...toDb(input), document_id: r.documentId ?? null, created_by: r.createdBy })
    .select('id')
    .single()
  if (error) throw new Error(error.message)
  const reminded = await scheduleReminders(db, {
    id: String(data.id),
    companyId: r.companyId,
    kind: input.kind,
    subjectName: input.subjectName,
    dueDate: input.dueDate,
    userId: r.createdBy,
  })
  const row = await getRow(db, r.companyId, String(data.id))
  return { inspection: toInspection(row!), reminded }
}

/** Zmiana danych (i opcjonalnie pliku). Zmiana terminu, rodzaju albo sprzętu ustawia przypomnienia od nowa. */
export async function updateInspection(
  db: SupabaseClient,
  companyId: string,
  id: string,
  raw: InspectionInput,
  opts: { documentId?: string | null; userId: string | null },
): Promise<{ inspection: EquipmentInspection; reminded: boolean } | 'not_found' | 'bad_subject'> {
  const old = await getRow(db, companyId, id)
  if (!old) return 'not_found'
  const input = await verifySubject(db, companyId, raw)
  if (!input) return 'bad_subject'
  const patch: Record<string, unknown> = { ...toDb(input), updated_at: new Date().toISOString() }
  if (opts.documentId !== undefined) patch.document_id = opts.documentId
  const { error } = await db.from('equipment_inspections').update(patch).eq('id', id).eq('company_id', companyId)
  if (error) throw new Error(error.message)
  let reminded = (old.reminder_ids ?? []).length > 0
  if (day(old.due_date) !== input.dueDate || old.kind !== input.kind || old.subject_name !== input.subjectName)
    reminded = await scheduleReminders(db, {
      id,
      companyId,
      kind: input.kind,
      subjectName: input.subjectName,
      dueDate: input.dueDate,
      userId: opts.userId,
      old: old.reminder_ids,
    })
  const row = await getRow(db, companyId, id)
  return { inspection: toInspection(row!), reminded }
}

/** Usuwa badanie (plik zostaje w Moich dokumentach) i odwołuje jego przypomnienia. */
export async function deleteInspection(db: SupabaseClient, companyId: string, id: string): Promise<boolean> {
  const old = await getRow(db, companyId, id)
  if (!old) return false
  const { error } = await db.from('equipment_inspections').delete().eq('id', id).eq('company_id', companyId)
  if (error) throw new Error(error.message)
  await cancelReminders(db, old.reminder_ids)
  return true
}

type OperatorDoc = {
  worker_id: string
  kind: string
  title: string | null
  notes: string | null
  valid_until: string | null
  attendance_workers: { first_name: string | null; last_name: string | null; archived_at: string | null } | null
}

/** Ważne dziś uprawnienia operatorów w firmie (zaświadczenia UDT, upoważnienia pracodawcy) – zatwierdzone. */
async function operatorDocs(db: SupabaseClient, companyId: string): Promise<OperatorDoc[]> {
  const today = todayLocal()
  const { data } = await db
    .from('attendance_worker_documents')
    .select(
      'worker_id, kind, title, notes, valid_until, review_status, replaced_by, attendance_workers:worker_id (first_name, last_name, archived_at)',
    )
    .eq('company_id', companyId)
    .in('kind', [...OPERATOR_DOC_KINDS])
    .limit(2000)
  return ((data ?? []) as unknown as (OperatorDoc & { review_status: string | null; replaced_by: string | null })[])
    .filter(d => d.review_status !== 'pending' && d.review_status !== 'rejected' && !d.replaced_by)
    .filter(d => !d.valid_until || String(d.valid_until).slice(0, 10) >= today)
    .filter(d => !d.attendance_workers?.archived_at)
}

/** Osoby z ważnym uprawnieniem do obsługi urządzenia danego rodzaju (albo tego konkretnego sprzętu). */
export async function qualifiedOperators(
  db: SupabaseClient,
  companyId: string,
  category: DeviceCategory | null,
  subjectName: string,
): Promise<QualifiedOperator[]> {
  const docs = await operatorDocs(db, companyId)
  const seen = new Set<string>()
  const out: QualifiedOperator[] = []
  for (const d of docs) {
    if (!operatorMatches(d, category, subjectName, EQUIPMENT_WORDS.categories)) continue
    const key = `${d.worker_id}:${d.kind}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      workerId: d.worker_id,
      name: [d.attendance_workers?.first_name, d.attendance_workers?.last_name].filter(Boolean).join(' '),
      docKind: d.kind,
      title: d.title,
      validUntil: day(d.valid_until),
    })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * Ostrzeżenie przy wydaniu narzędzia / maszyny (Narzędzia → „Pobierz”, „Przenieś”): gdy sprzęt ma badanie UDT,
 * a osoby, które go dostają, nie mają w kartotece ważnego zaświadczenia UDT ani upoważnienia. Nie blokuje ruchu.
 * Osoby spoza kartoteki (np. podwykonawca) też dostają ostrzeżenie – nie da się sprawdzić ich uprawnień.
 */
export async function operatorWarning(
  db: SupabaseClient,
  companyId: string,
  subject: { kind: SubjectKind; id: string },
  people: (string | null | undefined)[],
): Promise<string | null> {
  const names = [...new Set(people.map(p => (p ?? '').trim()).filter(Boolean))]
  if (!names.length) return null
  const { data, error } = await db
    .from('equipment_inspections')
    .select('kind, device_category, subject_name')
    .eq('company_id', companyId)
    .eq('subject_kind', subject.kind)
    .eq('subject_id', subject.id)
    .limit(50)
  if (error || !data?.length) return null
  const udt = (data as { kind: string; device_category: string | null; subject_name: string }[]).find(r =>
    isSupervision(r.kind as InspectionKind),
  )
  if (!udt) return null
  const ok = await qualifiedOperators(db, companyId, udt.device_category as DeviceCategory | null, udt.subject_name)
  const keys = new Set(ok.map(o => nameKey(o.name)))
  const missing = names.filter(n => !keys.has(nameKey(n)))
  return missing.length ? ET.noOperatorWarning(missing.join(', '), udt.subject_name) : null
}

/** Badania sprzętu dla MiSKI (narzędzie dane_modulu, moduł „badania_sprzetu”). */
export async function inspectionsForAssistant(
  db: SupabaseClient,
  companyId: string,
  q: string | null,
  clean: (v: unknown) => string,
): Promise<string> {
  const list = await listInspections(db, companyId)
  const today = todayLocal()
  const t = (q ?? '').trim().toLowerCase()
  const rows = list.filter(
    i =>
      !t ||
      [i.subjectName, i.registryNumber, i.inspector, ET.kinds[i.kind]].some(f =>
        String(f ?? '')
          .toLowerCase()
          .includes(t),
      ),
  )
  if (!rows.length) return `${ET.title}: 0`
  const lines = rows.slice(0, 80).map(i => {
    const st = ET.status[inspectionStatus(i.dueDate, today)]
    return `- ${clean(i.subjectName)}: ${ET.kinds[i.kind]}${i.registryNumber ? `, nr ${clean(i.registryNumber)}` : ''}, ${
      i.lastDate ? ET.lastOn(dmy(i.lastDate)) : '—'
    }, ${i.dueDate ? ET.until(dmy(i.dueDate)) : '—'} [${st}]`
  })
  return `${ET.title}: ${rows.length}\n${lines.join('\n')}`
}
