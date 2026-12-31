import { APP_LOCALE } from '@/lib/country'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getCompanyModules } from '@/lib/modules/server'
import { matchCompanyInText } from '@/lib/whatsapp/company-match'
import type { WaMedia, WaResult } from '@/lib/whatsapp/router'
import {
  describeFromText,
  findPlate,
  isHelpRequest,
  KIND_LABEL,
  kindFromText,
  mileageFromText,
  stageFromText,
  STAGE_LABEL,
  workerHelp,
  type Stage,
} from './core'
import {
  createEntry,
  db,
  ensureVehicle,
  knownPlates,
  PHOTO_EXT,
  recentWhatsAppEntry,
  savePhoto,
  todaysEntryFor,
  updateEntry,
  workersByPhone,
  type Actor,
  type EntryRow,
} from './server'

/**
 * Historia pojazdów na WhatsAppie.
 *  – Pracownik BEZ konta (Historia pojazdów → Pracownicy, numer telefonu): każda jego wiadomość trafia tutaj.
 *    Pracownik tylko wysyła; historii aut nie widzi (widzi ją firma w programie).
 *  – Osoba z kontem: akcja „vehicle_history” w routerze, tylko gdy wiadomość wyraźnie dotyczy auta
 *    (numer rejestracyjny + usługa albo „przed”/„po”), żeby nie przejmować zwykłych dokumentów do księgowania.
 * „WX12345 mycie przed” + zdjęcia → wpis „Mycie” z dzisiejszą datą i zdjęciami „Przed”; kolejne zdjęcia bez podpisu
 * (do 3 godzin) trafiają do tego samego wpisu; „po” przełącza oznaczenie następnych zdjęć.
 */

export const FOLLOW_UP_MINUTES = 180
/** Ile czekać na wpis z pierwszego zdjęcia (z podpisem), gdy kolejne zdjęcie bez podpisu przyszło równocześnie. */
const SIBLING_WAIT_MS = 5000
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const FILE_TYPES = Object.keys(PHOTO_EXT)

export interface VhWho {
  workerId?: string | null
  userId?: string | null
}

function filesOf(media: WaMedia[]) {
  return media.filter(m => m.bytes && FILE_TYPES.includes(m.contentType))
}

async function plateOf(entry: EntryRow): Promise<string | null> {
  if (!entry.vehicle_id) return null
  const { data } = await db().from('vehicle_history_vehicles').select('plate').eq('id', entry.vehicle_id).maybeSingle()
  return (data?.plate as string | undefined) ?? null
}

const photosWord = (n: number) => (n === 1 ? 'zdjęcie' : n < 5 ? `${n} zdjęcia` : `${n} zdjęć`)

const stageOnly = (text: string) =>
  /^(przed|po|uszkodzenia|faktura|rachunek|paragon|efekt|gotowe|koniec)[.!]?$/i.test(text.trim())

/** Obsługa wiadomości w firmie, w której moduł jest włączony. */
export async function handleVehicleHistory(opts: {
  companyId: string
  companyName: string
  actor: Actor
  who: VhWho
  text: string
  media: WaMedia[]
  messageId: string | null
}): Promise<WaResult> {
  const { companyId, actor, who } = opts
  const text = opts.text.trim()
  const files = filesOf(opts.media)
  const plates = await knownPlates(companyId)
  const plate = findPlate(text, plates)
  const kind = kindFromText(text)
  const stage = stageFromText(text)
  const mileage = mileageFromText(text)
  const description = stageOnly(text) ? null : describeFromText(text, plate)

  if (!files.length && (isHelpRequest(text) || !text)) {
    return { intent: 'vehicle_history_help', reply: workerHelp(opts.companyName) }
  }

  let recent = await recentWhatsAppEntry(companyId, who, FOLLOW_UP_MINUTES)
  const extra = { source: 'whatsapp' as const, whatsapp_message_id: opts.messageId }

  /** Wpis, do którego trafi wiadomość: auto z numeru, ostatni wpis tej osoby albo nowy wpis bez auta. */
  async function targetEntry(): Promise<
    { entry: EntryRow; plate: string | null; created: boolean } | { error: string }
  > {
    if (plate) {
      const v = await ensureVehicle(companyId, plate, actor)
      if ('error' in v) return v
      // ostatni wpis tej osoby bez auta (zdjęcia wysłane przed numerem) → przypinamy do auta
      if (recent && !recent.vehicle_id) {
        const r = await updateEntry(companyId, recent.id, {
          vehicle_id: v.id,
          ...(kind && recent.kind === 'other' ? { kind } : {}),
        })
        if ('error' in r) return r
        return { entry: r, plate: v.plate, created: false }
      }
      const today = await todaysEntryFor(companyId, v.id, kind)
      if (today) return { entry: today, plate: v.plate, created: false }
      const c = await createEntry(companyId, { vehicle_id: v.id, kind: kind ?? 'other', mileage, description }, actor, {
        ...extra,
        current_stage: stage ?? 'other',
      })
      if ('error' in c) return c
      return { entry: c, plate: v.plate, created: true }
    }
    // Kilka zdjęć wysłanych razem przychodzi osobnymi wiadomościami (podpis zwykle tylko przy pierwszym):
    // chwilę czekamy, aż pierwsze założy wpis, zamiast tworzyć wpis bez auta
    if (!recent && files.length) {
      await sleep(SIBLING_WAIT_MS)
      recent = await recentWhatsAppEntry(companyId, who, FOLLOW_UP_MINUTES)
    }
    if (recent) return { entry: recent, plate: await plateOf(recent), created: false }
    const c = await createEntry(companyId, { vehicle_id: null, kind: kind ?? 'other', mileage, description }, actor, {
      ...extra,
      current_stage: stage ?? 'other',
    })
    if ('error' in c) return c
    return { entry: c, plate: null, created: true }
  }

  /** Dopisuje do istniejącego wpisu rodzaj, przebieg, opis i oznaczenie kolejnych zdjęć. */
  async function enrich(entry: EntryRow, created: boolean): Promise<EntryRow> {
    if (created) return entry
    const patch: Record<string, unknown> = {}
    if (kind && entry.kind === 'other') patch.kind = kind
    if (mileage !== null) patch.mileage = mileage
    if (description && !(entry.description ?? '').includes(description))
      patch.description = [entry.description, description].filter(Boolean).join('\n')
    const r = await updateEntry(companyId, entry.id, patch, stage ? { current_stage: stage } : {})
    return 'error' in r ? entry : r
  }

  const noPlateHint = '\nOdpisz samym numerem rejestracyjnym (np. „WX12345”), a przypiszę je do auta.'

  if (files.length) {
    return {
      intent: 'vehicle_history_photo',
      reply: '',
      background: async () => {
        const t = await targetEntry()
        if ('error' in t) {
          console.error('[whatsapp/vehicle-history]', t.error)
          return 'Nie udało się zapisać zdjęć. Spróbuj ponownie za chwilę.'
        }
        const entry = await enrich(t.entry, t.created)
        const st: Stage = stage ?? entry.current_stage ?? 'other'
        let saved = 0
        for (const f of files.slice(0, 10)) {
          const r = await savePhoto(companyId, entry.id, { bytes: f.bytes!, mime: f.contentType }, st, actor)
          if ('error' in r) console.error('[whatsapp/vehicle-history] zdjęcie:', r.error)
          else saved++
        }
        if (!saved) return 'Nie udało się zapisać zdjęć. Spróbuj ponownie za chwilę.'
        const what = `${photosWord(saved)}${st !== 'other' ? ` „${STAGE_LABEL[st]}”` : ''}`
        if (!t.plate) return `📷 Zapisane ${what}, ale bez numeru rejestracyjnego.${noPlateHint}`
        return `✅ ${t.plate}: zapisane ${what} – ${KIND_LABEL[entry.kind]}.${
          st === 'before' ? '\nPo usłudze wyślij zdjęcia z podpisem „po”.' : ''
        }`
      },
    }
  }

  // Sam tekst
  if (plate || !recent) {
    if (!plate)
      return {
        intent: 'vehicle_history_help',
        reply: `❓ Nie widzę numeru rejestracyjnego.\n\n${workerHelp(opts.companyName)}`,
      }
    const t = await targetEntry()
    if ('error' in t)
      return { intent: 'vehicle_history_error', reply: 'Nie udało się zapisać wpisu. Spróbuj ponownie za chwilę.' }
    const entry = await enrich(t.entry, t.created)
    const parts = [
      KIND_LABEL[entry.kind],
      entry.mileage !== null ? `przebieg ${entry.mileage.toLocaleString(APP_LOCALE)} km` : null,
    ]
      .filter(Boolean)
      .join(', ')
    return {
      intent: 'vehicle_history_entry',
      reply: `✅ ${t.plate}: ${t.created ? 'nowy wpis' : 'zapisane'} – ${parts}.\nWysyłaj zdjęcia (z podpisem „przed” albo „po”), trafią do tego auta.`,
    }
  }

  // Tekst bez numeru, a jest świeży wpis tej osoby: dopisujemy do niego
  const entry = await enrich(recent as EntryRow, false)
  const p = await plateOf(entry)
  if (stage && stageOnly(text))
    return {
      intent: 'vehicle_history_stage',
      reply: `👍 Kolejne zdjęcia${p ? ` ${p}` : ''} zapiszę jako „${STAGE_LABEL[stage]}”.`,
    }
  return {
    intent: 'vehicle_history_note',
    reply: `📝 Dopisane${p ? ` do ${p}` : ''} (${KIND_LABEL[entry.kind]}).${p ? '' : noPlateHint}`,
  }
}

async function moduleOn(companyId: string): Promise<boolean> {
  return (await getCompanyModules(companyId)).vehicle_history
}

/**
 * Pracownik bez konta w programie: numer z listy „Pracownicy” w Historii pojazdów (aktywny, moduł włączony).
 * Przy kilku firmach firma musi wynikać z wiadomości (znany numer auta tylko jednej z nich albo nazwa firmy).
 */
export async function prepareVehicleWorker(opts: { phone: string; text: string; media: WaMedia[] }): Promise<{
  company: { id: string; name: string } | null
  run: (messageId: string | null) => Promise<WaResult>
} | null> {
  const workers = await workersByPhone(opts.phone).catch(() => [])
  if (!workers.length) return null
  const ids = [...new Set(workers.map(w => w.company_id))]
  const { data: companies } = await createServiceRoleClient()
    .from('companies')
    .select('id, name, deleted_at')
    .in('id', ids)
  const ok: { id: string; name: string }[] = []
  for (const c of companies ?? []) {
    if (c.deleted_at) continue
    if (await moduleOn(c.id as string)) ok.push({ id: c.id as string, name: c.name as string })
  }
  if (!ok.length) return null
  let company: { id: string; name: string } | null = ok.length === 1 ? ok[0] : null
  if (!company) {
    company = matchCompanyInText(opts.text, ok)
    if (!company) {
      const hits: { id: string; name: string }[] = []
      for (const c of ok) {
        const plate = findPlate(opts.text, await knownPlates(c.id))
        if (plate && (await knownPlates(c.id)).includes(plate)) hits.push(c)
      }
      if (hits.length === 1) company = hits[0]
    }
  }
  if (!company) {
    return {
      company: null,
      run: async () => ({
        intent: 'vehicle_history_company',
        reply: `❓ Ten numer jest zapisany w kilku firmach: ${ok.map(c => c.name).join(', ')}. Nic nie zapisałam. Wyślij jeszcze raz z nazwą firmy, np. „${ok[0].name} WX12345 mycie”.`,
      }),
    }
  }
  const chosen = company
  const worker = workers.find(w => w.company_id === chosen.id)!
  return {
    company: chosen,
    run: messageId =>
      handleVehicleHistory({
        companyId: chosen.id,
        companyName: chosen.name,
        actor: { id: null, name: worker.name, workerId: worker.id },
        who: { workerId: worker.id },
        text: opts.text,
        media: opts.media,
        messageId,
      }),
  }
}

/**
 * Czy wiadomość osoby Z KONTEM dotyczy historii auta. Tylko wyraźne przypadki, żeby nie przejmować dokumentów:
 *  – numer rejestracyjny + rodzaj usługi albo „przed”/„po”/„uszkodzenia” (z plikami albo bez),
 *  – zdjęcia bez podpisu albo samo „po” do 10 minut po jej wpisie z WhatsAppa.
 */
export async function userMessageIsVehicleHistory(opts: {
  companyId: string
  userId: string
  text: string
  media: WaMedia[]
}): Promise<boolean> {
  const text = opts.text.trim()
  const files = filesOf(opts.media)
  const stage = stageFromText(text)
  const kind = kindFromText(text)
  if (text) {
    const plate = findPlate(text, await knownPlates(opts.companyId))
    if (plate && (kind || (stage && stage !== 'document'))) return true
  }
  if ((files.length && !text) || (!files.length && stageOnly(text) && stage !== 'document')) {
    if (await recentWhatsAppEntry(opts.companyId, { userId: opts.userId }, 10)) return true
    if (!files.length) return false
    // zdjęcie bez podpisu wysłane razem z pierwszym (z numerem auta): chwilę czekamy na jego wpis
    await sleep(SIBLING_WAIT_MS)
    return !!(await recentWhatsAppEntry(opts.companyId, { userId: opts.userId }, 10))
  }
  return false
}

export { moduleOn as vehicleHistoryModuleOn }
