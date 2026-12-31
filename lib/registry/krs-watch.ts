import { createServiceRoleClient } from '@/lib/supabase/server'
import { notifyCompanyPeople, saveRegistryChange } from '@/lib/registry/registry-history'
import { todayInPoland } from '@/lib/insurance/reminders'
import { safeErrorText } from '@/lib/security/safe-error'
import {
  diffKrs,
  fetchKrsBulletin,
  fetchKrsCompany,
  normalizeKrs,
  type KrsChange,
  type KrsCompany,
} from '@/lib/registry/krs'

/**
 * Zmiany w KRS u klientów. Zapisany odpis (company_krs_watch) porównujemy z nowym, gdy:
 *  - biuletyn KRS z ostatnich dni ma numer KRS firmy (cron /api/cron/krs-zmiany, raz dziennie),
 *  - ktoś kliknie „Odśwież z KRS” na karcie firmy.
 * Zmiany (zarząd, reprezentacja, adres, nazwa, kapitał, PKD, likwidacja, upadłość, wykreślenie) trafiają
 * dzwonkiem i e-mailem do księgowych firmy (gdy firma nie ma księgowej – do właściciela i administratora).
 */

export const KRS_CARD_LINK = (companyId: string) => `/companies/${companyId}#krs`

export interface KrsWatchRow {
  company_id: string
  krs: string
  snapshot: KrsCompany
  last_entry_no: number | null
  last_entry_date: string | null
  checked_at: string
  changed_at: string | null
  last_changes: KrsChange[]
}

export async function getKrsWatch(companyId: string): Promise<KrsWatchRow | null> {
  const { data, error } = await createServiceRoleClient()
    .from('company_krs_watch')
    .select('company_id, krs, snapshot, last_entry_no, last_entry_date, checked_at, changed_at, last_changes')
    .eq('company_id', companyId)
    .maybeSingle()
  if (error) {
    if (/company_krs_watch|does not exist|schema cache/i.test(error.message)) return null
    throw new Error(error.message)
  }
  return (data as KrsWatchRow | null) ?? null
}

interface Company {
  id: string
  name: string | null
  krs: string | null
}

/** Treść powiadomienia o zmianach (dzwonek i e-mail). */
export function krsChangeMessage(companyName: string, krs: string, data: KrsCompany, changes: KrsChange[]) {
  const important = changes.some(c => c.important)
  const title = important ? `Ważna zmiana w KRS: ${companyName}` : `Zmiana w KRS u klienta: ${companyName}`
  const entry = data.lastEntryNo
    ? ` (wpis nr ${data.lastEntryNo}${data.lastEntryDate ? ` z ${data.lastEntryDate.split('-').reverse().join('.')}` : ''})`
    : ''
  const lines = changes.map(c => `• ${c.text}`)
  const body = `W KRS ${krs}${entry} zmieniło się:\n${lines.join('\n')}\n\nSzczegóły: Moi klienci → karta firmy → „Dane z KRS”. Sprawdź, czy trzeba poprawić dane firmy w MiSK (Edytuj dane) albo porozmawiać z klientem.`
  return { title, body, important }
}

async function notifyKrsChanges(company: Company, krs: string, data: KrsCompany, changes: KrsChange[]) {
  const { title, body, important } = krsChangeMessage(company.name || data.name, krs, data, changes)
  return notifyCompanyPeople(company.id, {
    title,
    body,
    link: KRS_CARD_LINK(company.id),
    button: 'Otwórz dane z KRS',
    metadata: { kind: 'krs_change', krs, important, fields: changes.map(c => c.field) },
  })
}

export type KrsRefreshResult =
  | { ok: true; data: KrsCompany; changes: KrsChange[]; firstCheck: boolean; notified: number }
  | { ok: false; status: 'no_krs' | 'invalid' | 'not_found' | 'unavailable'; error: string }

/**
 * Pobiera odpis KRS firmy, porównuje z zapisanym i zapisuje nowy. Gdy notify, a coś się zmieniło – powiadamia.
 * Pierwsze pobranie (albo nowy numer KRS) tylko zapisuje stan wyjściowy.
 */
export async function refreshCompanyKrs(
  company: Company,
  opts: { notify: boolean; prev?: KrsWatchRow | null },
): Promise<KrsRefreshResult> {
  const krs = normalizeKrs(company.krs)
  if (!krs) return { ok: false, status: 'no_krs', error: 'Firma nie ma numeru KRS (wpisz go w „Edytuj dane”).' }
  const r = await fetchKrsCompany(krs)
  if (!r.ok) return r
  const prev = opts.prev !== undefined ? opts.prev : await getKrsWatch(company.id)
  const firstCheck = !prev || normalizeKrs(prev.krs) !== krs || !prev.snapshot
  const changes = firstCheck ? [] : diffKrs(prev.snapshot, r.data)
  if (changes.length) await saveRegistryChange(company.id, 'krs', changes)
  const now = new Date().toISOString()
  const { error } = await createServiceRoleClient()
    .from('company_krs_watch')
    .upsert(
      {
        company_id: company.id,
        krs,
        snapshot: r.data,
        last_entry_no: r.data.lastEntryNo,
        last_entry_date: r.data.lastEntryDate,
        checked_at: now,
        ...(changes.length ? { changed_at: now, last_changes: changes } : {}),
      },
      { onConflict: 'company_id' },
    )
  if (error) throw new Error(error.message)
  let notified = 0
  if (opts.notify && changes.length) notified = (await notifyKrsChanges(company, krs, r.data, changes)).notified
  return { ok: true, data: r.data, changes, firstCheck, notified }
}

function daysBack(today: string, n: number): string[] {
  const out: string[] = []
  const d = new Date(`${today}T12:00:00Z`)
  for (let i = 1; i <= n; i++) {
    const x = new Date(d.getTime() - i * 86_400_000)
    out.push(x.toISOString().slice(0, 10))
  }
  return out
}

/**
 * Cron dzienny: biuletyny KRS z 3 ostatnich dni (zapas na dzień bez przebiegu) → firmy klientów z wpisem →
 * nowy odpis, porównanie i powiadomienie. Firmy z numerem KRS bez zapisanego odpisu dostają stan wyjściowy
 * (najwyżej `baseline` na przebieg, bez powiadomień).
 */
export async function runKrsWatch(deadline: number, opts: { today?: string; baseline?: number } = {}) {
  const today = opts.today ?? todayInPoland()
  const db = createServiceRoleClient()
  const out = { companies: 0, inBulletin: 0, checked: 0, changed: 0, notified: 0, baseline: 0, errors: 0 }
  const companies: Company[] = []
  for (let from = 0; from < 20_000; from += 1000) {
    const { data, error } = await db
      .from('companies')
      .select('id, name, krs')
      .not('krs', 'is', null)
      .is('deleted_at', null)
      .eq('is_demo', false)
      .order('id')
      .range(from, from + 999)
    if (error) return { ...out, error: safeErrorText(error.message) }
    companies.push(...((data ?? []) as Company[]))
    if ((data ?? []).length < 1000) break
  }
  const list = companies.filter(c => normalizeKrs(c.krs))
  out.companies = list.length
  if (!list.length) return out

  const watch = new Map<string, KrsWatchRow>()
  for (let i = 0; i < list.length; i += 200) {
    const { data, error: wErr } = await db
      .from('company_krs_watch')
      .select('company_id, krs, snapshot, last_entry_no, last_entry_date, checked_at, changed_at, last_changes')
      .in(
        'company_id',
        list.slice(i, i + 200).map(c => c.id),
      )
    if (wErr) return { ...out, error: safeErrorText(wErr.message) }
    for (const w of (data ?? []) as KrsWatchRow[]) watch.set(w.company_id, w)
  }

  const changed = new Set<string>()
  let bulletinOk = 0
  for (const day of daysBack(today, 3)) {
    const b = await fetchKrsBulletin(day)
    if (!b) continue
    bulletinOk++
    for (const k of b) changed.add(k)
  }

  const due: { c: Company; prev: KrsWatchRow | null; notify: boolean }[] = []
  let baseline = 0
  for (const c of list) {
    const krs = normalizeKrs(c.krs)!
    const prev = watch.get(c.id) ?? null
    if (!prev || normalizeKrs(prev.krs) !== krs) {
      if (baseline < (opts.baseline ?? 40)) {
        baseline++
        due.push({ c, prev, notify: false })
      }
      continue
    }
    if (!changed.has(krs)) continue
    out.inBulletin++
    // Sprawdzone w ciągu ostatnich 20 h (np. po „Odśwież z KRS”) – biuletyn z wczoraj już tego nie zmieni
    if (Date.now() - new Date(prev.checked_at).getTime() < 20 * 3_600_000) continue
    due.unshift({ c, prev, notify: true })
  }

  for (const d of due) {
    if (Date.now() > deadline) break
    try {
      const r = await refreshCompanyKrs(d.c, { notify: d.notify, prev: d.prev })
      if (!r.ok) {
        out.errors++
        continue
      }
      if (d.notify) out.checked++
      else out.baseline++
      if (r.changes.length) {
        out.changed++
        out.notified += r.notified
      }
    } catch (e) {
      out.errors++
      console.error('[krs-watch]', d.c.id, safeErrorText(e))
    }
  }
  return { ...out, bulletinDays: bulletinOk }
}
