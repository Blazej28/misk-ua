import type { SupabaseClient } from '@supabase/supabase-js'
import { localToUtc } from '@/lib/si-msk/reminders-core'
import {
  dmy,
  guessLicenseType,
  licenseStatus,
  reminderDates,
  sortLicenses,
  type CompanyLicense,
  type LicenseData,
  type LicenseDocument,
  type LicenseManual,
  type LicenseType,
} from './core'
import { LICENSE_COUNTRY, LICENSE_WORDS, LT } from './texts'

/**
 * Licencje firmy – zapis i odczyt (tabela company_licenses, migracja PL 307 / SK 114 / UA 271).
 * Plik licencji to zwykły dokument z Moich dokumentów (document_type 'license'); tu są numer, wydawca i ważność.
 * Wspólne dla zakładki Licencje, „Dodaj dokument”, „Co z tym zrobić?”, WhatsAppa i MiSKI. Plik identyczny w PL, SK i UA.
 */
export const LICENSES_PATH = '/client/licenses'
const COLS =
  'id, name, license_type, number, issuer, valid_from, valid_until, notes, document_id, document_ids, reminder_ids, created_at, documents:document_id (file_name, file_url)'

type Row = {
  id: string
  name: string
  license_type: string
  number: string | null
  issuer: string | null
  valid_from: string | null
  valid_until: string | null
  notes: string | null
  document_id: string | null
  document_ids: string[] | null
  reminder_ids: string[] | null
  created_at: string
  documents: { file_name: string | null; file_url: string | null } | null
}

const day = (v: string | null) => (v ? String(v).slice(0, 10) : null)

const toLicense = (r: Row): CompanyLicense => ({
  id: r.id,
  name: r.name,
  type: (r.license_type as LicenseType) ?? 'other',
  number: r.number,
  issuer: r.issuer,
  validFrom: day(r.valid_from),
  validUntil: day(r.valid_until),
  notes: r.notes,
  documentId: r.document_id,
  fileName: r.documents?.file_name ?? null,
  fileUrl: r.documents?.file_url ?? null,
  createdAt: r.created_at,
})

/** Dzisiejsza data w strefie kraju wersji (RRRR-MM-DD). */
export function todayLocal(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: LICENSE_COUNTRY.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

export async function listLicenses(
  db: SupabaseClient,
  companyId: string,
): Promise<{ licenses: CompanyLicense[]; documents: LicenseDocument[] }> {
  const [lic, docs] = await Promise.all([
    db.from('company_licenses').select(COLS).eq('company_id', companyId).limit(500),
    db
      .from('documents')
      .select('id, file_name, file_url, created_at')
      .eq('company_id', companyId)
      .eq('document_type', 'license')
      .order('created_at', { ascending: false })
      .limit(200),
  ])
  if (lic.error) throw new Error(lic.error.message)
  const rows = (lic.data ?? []) as unknown as Row[]
  const licenses = sortLicenses(rows.map(toLicense))
  // pliki z rodzajem „Licencja” bez wpisu (np. „Zmień rodzaj”) – do uzupełnienia; starsze pliki odnowionych licencji pomijamy
  const linked = new Set(rows.flatMap(r => [r.document_id, ...(r.document_ids ?? [])]).filter(Boolean))
  const documents = (
    (docs.data ?? []) as { id: string; file_name: string; file_url: string | null; created_at: string }[]
  )
    .filter(d => !linked.has(d.id))
    .map(d => ({ id: d.id, fileName: d.file_name, fileUrl: d.file_url, createdAt: d.created_at }))
  return { licenses, documents }
}

async function getRow(db: SupabaseClient, companyId: string, id: string): Promise<Row | null> {
  const { data } = await db.from('company_licenses').select(COLS).eq('company_id', companyId).eq('id', id).maybeSingle()
  return (data as unknown as Row | null) ?? null
}

async function cancelReminders(db: SupabaseClient, ids: string[] | null | undefined) {
  if (ids?.length)
    await db.from('miska_reminders').update({ status: 'cancelled' }).in('id', ids).eq('status', 'pending')
}

/**
 * Przypomnienia MiSKI 60, 30 i 7 dni przed końcem ważności o 8:00 (dzwonek, e-mail / WhatsApp wg ustawień osoby):
 * osobie, która dodała licencję, i właścicielom / administratorom firmy. Stare przypomnienia licencji są odwoływane.
 */
async function scheduleReminders(
  db: SupabaseClient,
  r: {
    id: string
    companyId: string
    name: string
    number: string | null
    validUntil: string | null
    userId: string | null
    old?: string[] | null
  },
): Promise<boolean> {
  await cancelReminders(db, r.old)
  const dates = reminderDates(r.validUntil, todayLocal())
  const slots = dates
    .map(d => ({ at: localToUtc(d.date, '08:00', LICENSE_COUNTRY.timeZone), days: d.days }))
    .filter((s): s is { at: Date; days: number } => !!s.at && s.at.getTime() > Date.now())
  let ids: string[] = []
  if (slots.length && r.validUntil) {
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
        text: LT.reminder(r.name, r.number, dmy(r.validUntil), s.days).slice(0, 300),
        remind_at: s.at.toISOString(),
        link: LICENSES_PATH,
      })),
    )
    if (rows.length) {
      const { data } = await db.from('miska_reminders').insert(rows).select('id')
      ids = (data ?? []).map(x => String(x.id))
    }
  }
  await db.from('company_licenses').update({ reminder_ids: ids }).eq('id', r.id)
  return ids.length > 0
}

export interface LicenseInput {
  name: string
  type: LicenseType
  number: string | null
  issuer: string | null
  validFrom: string | null
  validUntil: string | null
  notes?: string | null
}

export async function createLicense(
  db: SupabaseClient,
  r: { companyId: string; input: LicenseInput; documentId?: string | null; createdBy: string | null },
): Promise<{ license: CompanyLicense; reminded: boolean }> {
  const { data, error } = await db
    .from('company_licenses')
    .insert({
      company_id: r.companyId,
      name: r.input.name,
      license_type: r.input.type,
      number: r.input.number,
      issuer: r.input.issuer,
      valid_from: r.input.validFrom,
      valid_until: r.input.validUntil,
      notes: r.input.notes ?? null,
      document_id: r.documentId ?? null,
      document_ids: r.documentId ? [r.documentId] : [],
      created_by: r.createdBy,
    })
    .select('id')
    .single()
  if (error) throw new Error(error.message)
  const reminded = await scheduleReminders(db, {
    id: String(data.id),
    companyId: r.companyId,
    name: r.input.name,
    number: r.input.number,
    validUntil: r.input.validUntil,
    userId: r.createdBy,
  })
  const row = await getRow(db, r.companyId, String(data.id))
  return { license: toLicense(row!), reminded }
}

/** Zmiana danych (i opcjonalnie pliku). Zmiana daty końca albo nazwy ustawia przypomnienia od nowa. */
export async function updateLicense(
  db: SupabaseClient,
  companyId: string,
  id: string,
  input: LicenseInput,
  opts: { documentId?: string | null; userId: string | null },
): Promise<{ license: CompanyLicense; reminded: boolean } | 'not_found'> {
  const old = await getRow(db, companyId, id)
  if (!old) return 'not_found'
  const patch: Record<string, unknown> = {
    name: input.name,
    license_type: input.type,
    number: input.number,
    issuer: input.issuer,
    valid_from: input.validFrom,
    valid_until: input.validUntil,
    notes: input.notes ?? null,
    updated_at: new Date().toISOString(),
  }
  if (opts.documentId !== undefined && opts.documentId !== old.document_id) {
    patch.document_id = opts.documentId
    if (opts.documentId) patch.document_ids = await withDocument(db, id, opts.documentId)
  }
  const { error } = await db.from('company_licenses').update(patch).eq('id', id).eq('company_id', companyId)
  if (error) throw new Error(error.message)
  let reminded = (old.reminder_ids ?? []).length > 0
  if (day(old.valid_until) !== input.validUntil || old.name !== input.name || old.number !== input.number)
    reminded = await scheduleReminders(db, {
      id,
      companyId,
      name: input.name,
      number: input.number,
      validUntil: input.validUntil,
      userId: opts.userId,
      old: old.reminder_ids,
    })
  const row = await getRow(db, companyId, id)
  return { license: toLicense(row!), reminded }
}

async function withDocument(db: SupabaseClient, id: string, documentId: string): Promise<string[]> {
  const { data } = await db.from('company_licenses').select('document_ids').eq('id', id).maybeSingle()
  const ids = ((data?.document_ids as string[] | null) ?? []).filter(x => x !== documentId)
  return [...ids, documentId].slice(-50)
}

/** Usuwa licencję (plik zostaje w Moich dokumentach) i odwołuje jej przypomnienia. */
export async function deleteLicense(db: SupabaseClient, companyId: string, id: string): Promise<boolean> {
  const old = await getRow(db, companyId, id)
  if (!old) return false
  const { error } = await db.from('company_licenses').delete().eq('id', id).eq('company_id', companyId)
  if (error) throw new Error(error.message)
  await cancelReminders(db, old.reminder_ids)
  return true
}

const sameNumber = (a: string | null, b: string | null) =>
  !!a && !!b && a.toUpperCase().replace(/[^A-Z0-9А-ЯІЇЄҐ]/g, '') === b.toUpperCase().replace(/[^A-Z0-9А-ЯІЇЄҐ]/g, '')

/**
 * Dokument z rodzajem „Licencja” → wpis w zakładce Licencje. Pola wpisane ręcznie mają pierwszeństwo przed odczytem AI.
 * licenseId – nowy plik istniejącej licencji (np. po odnowieniu); ta sama licencja (numer) – też przypięcie i nowe daty
 * zamiast drugiego wpisu. Dokument już przypięty – nic się nie dzieje.
 */
export async function licenseFromDocument(
  db: SupabaseClient,
  r: {
    companyId: string
    documentId: string
    fileName: string
    ai: LicenseData | null
    manual?: LicenseManual
    licenseId?: string | null
    userId: string | null
  },
): Promise<{ license: CompanyLicense; message: string; created: boolean } | null> {
  const { data: already } = await db
    .from('company_licenses')
    .select('id')
    .eq('company_id', r.companyId)
    .eq('document_id', r.documentId)
    .limit(1)
    .maybeSingle()
  if (already) {
    const row = await getRow(db, r.companyId, String(already.id))
    return row ? { license: toLicense(row), message: LT.linkedToExisting(row.name), created: false } : null
  }
  const pick = <K extends keyof LicenseInput>(k: K, ai: LicenseInput[K] | null | undefined) => {
    const m = r.manual?.[k]
    return (m !== undefined && m !== null && m !== '' ? m : (ai ?? null)) as LicenseInput[K] | null
  }
  // nazwa pliku jako nazwa licencji – ale nie techniczna nazwa z WhatsAppa / maila („whatsapp-2026-12-14-…”)
  const base = r.fileName
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[_]+/g, ' ')
    .trim()
  const fileBase = /^(whatsapp|email)-\d{4}-/i.test(base) ? '' : base
  const typeFromText = guessLicenseType(
    [r.manual?.name, r.ai?.name, r.ai?.issuer, fileBase].filter(Boolean).join(' '),
    LICENSE_WORDS.types,
  )
  const type: LicenseType =
    (r.manual?.type ?? (r.ai?.type && r.ai.type !== 'other' ? r.ai.type : typeFromText)) || 'other'
  const input: LicenseInput = {
    name: pick('name', r.ai?.name) || fileBase.slice(0, 200) || LT.fallbackName(type),
    type,
    number: pick('number', r.ai?.number),
    issuer: pick('issuer', r.ai?.issuer),
    validFrom: pick('validFrom', r.ai?.validFrom),
    validUntil: pick('validUntil', r.ai?.validUntil),
    notes: r.manual?.notes ?? null,
  }

  // ta sama licencja: wybrana w formularzu albo ten sam numer (odnowienie, nowy wypis)
  let target: Row | null = r.licenseId ? await getRow(db, r.companyId, r.licenseId) : null
  if (!target && input.number) {
    const { data } = await db.from('company_licenses').select(COLS).eq('company_id', r.companyId).limit(500)
    target = ((data ?? []) as unknown as Row[]).find(x => sameNumber(x.number, input.number)) ?? null
  }
  if (target) {
    const cur = toLicense(target)
    // nowszy dokument przejmuje daty; brakujące pola uzupełniamy, reszta zostaje
    const newer = !!input.validUntil && (!cur.validUntil || input.validUntil >= cur.validUntil)
    const merged: LicenseInput = {
      name: r.manual?.name || cur.name,
      type: r.manual?.type ?? cur.type,
      number: cur.number ?? input.number,
      issuer: r.manual?.issuer || cur.issuer || input.issuer,
      validFrom: newer ? (input.validFrom ?? cur.validFrom) : cur.validFrom,
      validUntil: newer ? input.validUntil : cur.validUntil,
      notes: r.manual?.notes ?? cur.notes,
    }
    // plik wgrany świadomie do tej licencji (formularz) albo nowszy dokument staje się jej głównym plikiem
    const main = !!r.licenseId || newer || !cur.documentId
    const res = await updateLicense(db, r.companyId, cur.id, merged, {
      documentId: main ? r.documentId : undefined,
      userId: r.userId,
    })
    if (res === 'not_found') return null
    if (!main) {
      await db
        .from('company_licenses')
        .update({ document_ids: await withDocument(db, cur.id, r.documentId) })
        .eq('id', cur.id)
    }
    return { license: res.license, message: LT.linkedToExisting(res.license.name), created: false }
  }

  const { license } = await createLicense(db, {
    companyId: r.companyId,
    input,
    documentId: r.documentId,
    createdBy: r.userId,
  })
  return {
    license,
    message: LT.createdFromDoc(license.name, license.validUntil ? dmy(license.validUntil) : null),
    created: true,
  }
}

/** Licencje dla MiSKI (narzędzie dane_modulu, moduł „licencje”). */
export async function licensesForAssistant(
  db: SupabaseClient,
  companyId: string,
  q: string | null,
  activeOnly: boolean,
  clean: (v: unknown) => string,
): Promise<string> {
  const { licenses } = await listLicenses(db, companyId)
  const today = todayLocal()
  const t = (q ?? '').trim().toLowerCase()
  const rows = licenses.filter(
    l =>
      !t ||
      [l.name, l.number, l.issuer, LT.types[l.type]].some(f =>
        String(f ?? '')
          .toLowerCase()
          .includes(t),
      ),
  )
  const list = activeOnly ? rows.filter(l => licenseStatus(l.validUntil, today) !== 'expired') : rows
  if (!list.length) return `${LT.title}: 0`
  const lines = list.slice(0, 60).map(l => {
    const st = LT.status[licenseStatus(l.validUntil, today)]
    const dates = [l.validFrom ? LT.from(dmy(l.validFrom)) : '', l.validUntil ? LT.until(dmy(l.validUntil)) : '']
      .filter(Boolean)
      .join(' ')
    return `- ${clean(l.name)} (${LT.types[l.type]}), nr ${clean(l.number) || '—'}, ${clean(l.issuer) || '—'}, ${dates || '—'} [${st}]`
  })
  return `${LT.title}: ${list.length}\n${lines.join('\n')}`
}
