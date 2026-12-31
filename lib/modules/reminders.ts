import { createServiceRoleClient } from '@/lib/supabase/server'
import { chunks } from '@/lib/supabase/fetch-all'
import { companiesWithModuleDisabled } from '@/lib/modules/server'
import { isPlOnlyPath } from '@/lib/country/ua/pl-only'
import type { ModuleKey } from '@/lib/modules'
import { todayLocal } from '@/lib/vehicle-history/core'
import { complaintReminders } from '@/lib/complaints/server'
import { dutyReminders } from '@/lib/business-duties/server'
import { rentalReminders } from '@/lib/equipment-rental/server'
import { rentReminders } from '@/lib/premises-rental/server'
import { passReminders } from '@/lib/service-passes/server'
import { agencyDueReminders } from '@/lib/work-agency/server'

/** Przypomnienie z modułu branżowego: dzwonek w aplikacji, każde raz (klucz w metadata.module_key). */
export interface ModuleReminder {
  company_id: string
  key: string
  title: string
  body: string
  link: string
}

/** Moduły z przypomnieniami o terminach. Nowy moduł: wpis tutaj. */
const SOURCES: Partial<Record<ModuleKey, (today: string) => Promise<ModuleReminder[]>>> = {
  complaints: complaintReminders,
  equipment_rental: rentalReminders,
  rentals: rentReminders,
  passes: passReminders,
  ...(isPlOnlyPath('/agencja-pracy') ? {} : { work_agency: agencyDueReminders }),
}

/** Funkcje dostępne w każdej firmie (bez modułu do wyłączenia). */
const CORE_SOURCES: Record<string, (today: string) => Promise<ModuleReminder[]>> = {
  ...(isPlOnlyPath('/client/bhp-i-obowiazki') ? {} : { bhp_i_obowiazki: dutyReminders }),
}

/** Zapisuje przypomnienia, których firma jeszcze nie dostała; zwraca ich liczbę. */
async function send(due: ModuleReminder[]): Promise<number> {
  const db = createServiceRoleClient()
  let count = 0
  for (const part of chunks(due, 50)) {
    const { data, error } = await db
      .from('client_notifications')
      .select('metadata->>module_key')
      .in(
        'metadata->>module_key',
        part.map(r => r.key),
      )
    if (error) throw new Error(error.message)
    const sent = new Set((data ?? []).map(n => (n as { module_key?: string }).module_key))
    const rows = part
      .filter(r => !sent.has(r.key))
      .map(r => ({
        company_id: r.company_id,
        title: r.title,
        body: r.body,
        type: 'reminder',
        status: 'unread',
        metadata: { module_key: r.key, link: r.link },
      }))
    if (!rows.length) continue
    const { error: e } = await db.from('client_notifications').insert(rows)
    if (e) throw new Error(e.message)
    count += rows.length
  }
  return count
}

/** Codzienny cron: terminy z modułów branżowych. Firmy z wyłączonym modułem nic nie dostają. */
export async function runModuleReminders(deadline: number, today = todayLocal()) {
  const out: Record<string, number> = {}
  for (const [module, load] of Object.entries(SOURCES) as [ModuleKey, (t: string) => Promise<ModuleReminder[]>][]) {
    if (Date.now() > deadline) return out
    const all = await load(today)
    const off = await companiesWithModuleDisabled([...new Set(all.map(r => r.company_id))], module)
    out[module] = await send(all.filter(r => !off.has(r.company_id)))
  }
  for (const [name, load] of Object.entries(CORE_SOURCES)) {
    if (Date.now() > deadline) return out
    out[name] = await send(await load(today))
  }
  return out
}
