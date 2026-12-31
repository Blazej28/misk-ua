import { MODULE_KEYS, moduleLabel, type ModuleKey } from '@/lib/modules'
import {
  ADDON_MIN_NOTICE_DAYS,
  ADDON_REMIND_DAYS,
  addonDays,
  addonPaidFrom,
  addonsPrice,
  addonState,
  addonTrialUntil,
  isAddonFor,
  type AddonRow,
  type AddonState,
} from '@/lib/modules/addons'
import { needsHigherPackage, type ModulePlans } from '@/lib/modules/plans'
import { getModulePlans } from '@/lib/modules/plans-server'
import { officeCompanyIds } from '@/lib/office-commission/server'
import { MISK_PLATFORM_COMPANY_ID } from '@/lib/platform/misk-company'
import {
  effectivePackage,
  FREE_PACKAGE,
  withFreeTrial,
  type CompanyPackage,
  type CompanyPromotion,
} from '@/lib/service-panel/core'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { allRows } from '@/lib/supabase/fetch-all'

/** Dodatkowe moduły firmy: darmowy okres, zgoda na opłatę, wyłączanie po terminie (migracja 514). */

type Db = ReturnType<typeof createServiceRoleClient>
const COLUMNS = 'module_key, trial_until, accepted_at, paid_from, ended_at'
const missing = (m: string) => /does not exist|Could not find the table|schema cache/i.test(m)
const todayUtc = () => new Date().toISOString().slice(0, 10)

/** Wpisy wszystkich firm do faktur. Błąd odczytu przerywa (szkic bez modułów byłby za niski); brak tabeli = brak modułów. */
export async function allAddons(): Promise<Map<string, AddonRow[]>> {
  const { data, error } = await allRows(
    createServiceRoleClient().from('misk_company_addons').select(`company_id, ${COLUMNS}`),
    { key: ['company_id', 'module_key'] },
  )
  if (error && !missing(error.message)) throw new Error(error.message)
  const out = new Map<string, AddonRow[]>()
  for (const r of (data ?? []) as unknown as (AddonRow & { company_id: string })[])
    out.set(r.company_id, [...(out.get(r.company_id) ?? []), r])
  return out
}

interface Context {
  /** Pakiet, z którym porównujemy moduły: wybrany przez firmę (także od przyszłej daty) albo Start. */
  packageCode: string
  /** Trwa okres próbny całego programu (wszystkie moduły do sprawdzenia). */
  trial: boolean
  freeUntil: string | null
  /** Firma, która nie płaci za pakiet: demo, biuro rachunkowe (Premium za 0 zł), operator programu. */
  exempt: boolean
}

async function companyContext(db: Db, companyId: string, today: string): Promise<Context> {
  const [company, cp, promo, offices] = await Promise.all([
    db.from('companies').select('created_at, is_demo').eq('id', companyId).maybeSingle(),
    db.from('misk_company_packages').select('package_code, since').eq('company_id', companyId).maybeSingle(),
    db
      .from('misk_company_promotions')
      .select('code, free_until, discount_pct, discount_until')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    officeCompanyIds(db, [companyId]),
  ])
  const failed = company.error ?? cp.error ?? promo.error
  if (failed) throw new Error(failed.message)
  const promotion = withFreeTrial(
    (promo.data as CompanyPromotion | null) ?? null,
    (company.data?.created_at as string | null) ?? null,
  )
  const current = effectivePackage(
    today,
    (cp.data as Pick<CompanyPackage, 'package_code' | 'since'> | null) ?? null,
    promotion,
  )
  return {
    packageCode: current.chosen ?? FREE_PACKAGE,
    trial: !!current.trial_until,
    freeUntil: current.trial_until,
    exempt: company.data?.is_demo === true || companyId === MISK_PLATFORM_COMPANY_ID || offices.has(companyId),
  }
}

async function rowsOf(db: Db, companyId: string): Promise<AddonRow[]> {
  const { data, error } = await db.from('misk_company_addons').select(COLUMNS).eq('company_id', companyId)
  if (error) throw new Error(error.message)
  return (data ?? []) as AddonRow[]
}

/** Modułu nie można dokupić w obecnym pakiecie firmy (superadmin: „Można kupić osobno” wyłączone). */
const isLocked = (key: string, ctx: Context, plans: ModulePlans) =>
  !ctx.exempt && !ctx.trial && needsHigherPackage(key, ctx.packageCode, plans)

/**
 * Których z włączanych modułów firma nie może teraz włączyć sama: `consent` – najpierw zgoda na opłatę (darmowy okres
 * już był), `locked` – potrzebny wyższy pakiet. Błąd odczytu niczego nie blokuje – włączenie modułu nie może zależeć
 * od rozliczeń.
 */
export async function blockedAddons(
  companyId: string,
  turnedOn: ModuleKey[],
): Promise<{ consent: ModuleKey[]; locked: ModuleKey[] }> {
  const none = { consent: [], locked: [] }
  if (!turnedOn.length) return none
  try {
    const db = createServiceRoleClient()
    const today = todayUtc()
    const [rows, plans] = await Promise.all([rowsOf(db, companyId), getModulePlans(db)])
    const used = turnedOn.filter(k => rows.some(r => r.module_key === k && r.ended_at && r.trial_until <= today))
    if (!used.length && !turnedOn.some(k => plans[k]?.solo === false)) return none
    const ctx = await companyContext(db, companyId, today)
    if (ctx.exempt) return none
    const locked = turnedOn.filter(k => isLocked(k, ctx, plans))
    return { locked, consent: used.filter(k => !locked.includes(k) && isAddonFor(k, ctx.packageCode, plans)) }
  } catch (e) {
    console.error('[dodatkowe-moduly] zgoda:', (e as Error).message)
    return none
  }
}

/**
 * Po zmianie modułów: włączony moduł spoza pakietu dostaje 2 darmowe miesiące (tylko raz), wyłączony – datę końca.
 * Nigdy nie rzuca: gdy zapis się nie uda, firma ma moduł za darmo.
 */
export async function syncAddons(companyId: string, turnedOn: ModuleKey[], turnedOff: ModuleKey[]): Promise<void> {
  if (!turnedOn.length && !turnedOff.length) return
  try {
    const db = createServiceRoleClient()
    const today = todayUtc()
    if (turnedOff.length) {
      const { error } = await db
        .from('misk_company_addons')
        .update({ ended_at: today, updated_at: new Date().toISOString() })
        .eq('company_id', companyId)
        .in('module_key', turnedOff)
        .is('ended_at', null)
      if (error) throw new Error(error.message)
    }
    if (!turnedOn.length) return
    const [ctx, plans] = await Promise.all([companyContext(db, companyId, today), getModulePlans(db)])
    const addons = turnedOn.filter(k => isAddonFor(k, ctx.packageCode, plans))
    if (ctx.exempt || !addons.length) return
    const { error } = await db.from('misk_company_addons').upsert(
      addons.map(k => ({
        company_id: companyId,
        module_key: k,
        started_at: today,
        trial_until: addonTrialUntil(today, ctx.freeUntil),
      })),
      { onConflict: 'company_id,module_key', ignoreDuplicates: true },
    )
    if (error) throw new Error(error.message)
    // Włączony ponownie w trakcie darmowego okresu: ten sam termin, a zgoda na opłatę od nowa (nic bez kliknięcia)
    const { error: again } = await db
      .from('misk_company_addons')
      .update({
        ended_at: null,
        accepted_at: null,
        accepted_by: null,
        paid_from: null,
        reminded_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq('company_id', companyId)
      .in('module_key', addons)
      .gt('trial_until', today)
      .not('ended_at', 'is', null)
    if (again) throw new Error(again.message)
  } catch (e) {
    console.error('[dodatkowe-moduly] zapis:', (e as Error).message)
  }
}

export interface AddonItem {
  key: string
  label: string
  state: AddonState
  trial_until: string
  paid_from: string | null
  /** Moduł jest w cenie wybranego pakietu, więc nic za niego nie doliczamy. */
  included: boolean
}
export interface AddonsView {
  items: AddonItem[]
  /** Moduły, które w pakiecie tej firmy są dodatkowe (do podpisów na liście modułów i w kreatorze). */
  offered: string[]
  /** Z nich te, których w obecnym pakiecie nie można dokupić (potrzebny wyższy pakiet). */
  locked: string[]
  /** Netto miesięcznie za moduły, na które firma się zgodziła. */
  monthly: number
  /** Odczyt się nie udał: nie wiadomo, co firma ma w cenie. */
  failed?: true
}

/** Dodatkowe moduły z punktu widzenia firmy. Przed migracją albo przy błędzie: bez oferty i bez cen. */
export async function companyAddonsView(companyId: string): Promise<AddonsView> {
  try {
    const db = createServiceRoleClient()
    const today = todayUtc()
    const [rows, ctx, plans] = await Promise.all([
      rowsOf(db, companyId),
      companyContext(db, companyId, today),
      getModulePlans(db),
    ])
    const offered = ctx.exempt ? [] : MODULE_KEYS.filter(k => isAddonFor(k, ctx.packageCode, plans))
    const items = rows
      .map(r => ({
        key: r.module_key,
        label: moduleLabel(r.module_key as ModuleKey),
        state: addonState(r, today),
        trial_until: r.trial_until,
        paid_from: r.paid_from,
        included: !isAddonFor(r.module_key, ctx.packageCode, plans),
      }))
      .sort((a, b) => a.label.localeCompare(b.label, 'pl'))
    return {
      items,
      offered,
      locked: offered.filter(k => isLocked(k, ctx, plans)),
      monthly: addonsPrice(items.filter(i => !i.included && (i.state === 'accepted' || i.state === 'paid')).length),
    }
  } catch (e) {
    console.error('[dodatkowe-moduly] odczyt:', (e as Error).message)
    return { items: [], offered: [], locked: [], monthly: 0, failed: true }
  }
}

export const higherPackageText = (key: ModuleKey) =>
  `Modułu „${moduleLabel(key)}” nie można dokupić do pakietu Start. Wybierz wyższy pakiet w Ustawienia → Pakiet MiSK.`

/** „Zostaję z modułem”: zgoda właściciela na opłatę po darmowym okresie. Moduł włącza wywołujący. */
export async function acceptAddon(
  companyId: string,
  key: ModuleKey,
  userId: string,
): Promise<{ error: string } | { paid_from: string }> {
  const db = createServiceRoleClient()
  const today = todayUtc()
  const row = (await rowsOf(db, companyId)).find(r => r.module_key === key)
  if (!row) return { error: 'Ten moduł nie ma darmowego okresu. Włącz go najpierw na liście modułów.' }
  if (row.accepted_at && row.paid_from && !row.ended_at) return { paid_from: row.paid_from }
  // Opłata zaczyna się po okresie próbnym programu, więc liczy się pakiet, a nie to, że próba jeszcze trwa
  const [ctx, plans] = await Promise.all([companyContext(db, companyId, today), getModulePlans(db)])
  if (!ctx.exempt && needsHigherPackage(key, ctx.packageCode, plans)) return { error: higherPackageText(key) }
  // Wyłączony i włączony w tym samym miesiącu: opłata bez przerwy
  const keep = row.paid_from && row.ended_at && row.ended_at.slice(0, 7) === today.slice(0, 7)
  const paid_from = keep ? row.paid_from! : addonPaidFrom(row.trial_until, today)
  const { error } = await db
    .from('misk_company_addons')
    .update({
      accepted_at: new Date().toISOString(),
      accepted_by: userId,
      paid_from,
      ended_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq('company_id', companyId)
    .eq('module_key', key)
  if (error) return { error: error.message }
  return { paid_from }
}

const pl = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`

/**
 * Codziennie: 14 dni przed końcem darmowego okresu przypomnienie w dzwonku, a po jego końcu moduł bez zgody
 * się wyłącza (dane zostają). Nigdy bez przypomnienia wysłanego co najmniej 7 dni wcześniej.
 */
export async function runAddonTrials(
  deadline: number,
  turnOff: (companyId: string, key: ModuleKey) => Promise<boolean>,
  today = todayUtc(),
) {
  const db = createServiceRoleClient()
  const out = { reminded: 0, ended: 0 }
  const { data, error } = await db
    .from('misk_company_addons')
    .select(`company_id, reminded_at, ${COLUMNS}`)
    .is('accepted_at', null)
    .is('ended_at', null)
    .lte('trial_until', addonDays(today, ADDON_REMIND_DAYS))
    .order('trial_until')
    .limit(500)
  if (error) {
    if (missing(error.message)) return out
    throw new Error(error.message)
  }
  if (!data?.length) return out
  const plans = await getModulePlans(db)
  for (const r of data as unknown as (AddonRow & { company_id: string; reminded_at: string | null })[]) {
    if (Date.now() > deadline) return out
    const key = r.module_key as ModuleKey
    const ctx = await companyContext(db, r.company_id, today)
    // Firma wybrała w międzyczasie pakiet z tym modułem: nic nie wyłączamy
    if (ctx.exempt || !isAddonFor(key, ctx.packageCode, plans)) continue
    const notify = (title: string, body: string, kind: string) =>
      db.from('client_notifications').insert({
        company_id: r.company_id,
        title,
        body,
        type: 'reminder',
        status: 'unread',
        metadata: { module_key: `dodatkowy-modul:${kind}:${key}:${r.trial_until}`, link: '/settings/pakiet' },
      })
    const mark = (patch: Record<string, unknown>) =>
      db
        .from('misk_company_addons')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('company_id', r.company_id)
        .eq('module_key', key)
        .is('accepted_at', null)
        .is('ended_at', null)
    if (!r.reminded_at) {
      const until =
        r.trial_until > addonDays(today, ADDON_MIN_NOTICE_DAYS)
          ? r.trial_until
          : addonDays(today, ADDON_MIN_NOTICE_DAYS)
      const { error: e } = await notify(
        `Moduł „${moduleLabel(key)}”: darmowy okres do ${pl(until)}`,
        needsHigherPackage(key, ctx.packageCode, plans)
          ? 'Podoba Ci się? Wybierz wyższy pakiet w Ustawienia → Pakiet MiSK, bo do pakietu Start nie można go dokupić. Jeśli nic nie zrobisz, moduł się wyłączy, dane zostaną i nic nie zapłacisz.'
          : 'Podoba Ci się? Kliknij „Zostaję z modułem” w Ustawienia → Pakiet MiSK. Jeśli nic nie zrobisz, moduł się wyłączy, dane zostaną i nic nie zapłacisz.',
        'koniec',
      )
      if (e) throw new Error(e.message)
      const { error: m } = await mark({ reminded_at: today, trial_until: until })
      if (m) throw new Error(m.message)
      out.reminded++
    } else if (r.trial_until <= today && addonDays(r.reminded_at, ADDON_MIN_NOTICE_DAYS) <= today) {
      if (!(await turnOff(r.company_id, key))) continue
      const { error: m } = await mark({ ended_at: today })
      if (m) throw new Error(m.message)
      await notify(
        `Moduł „${moduleLabel(key)}” został wyłączony`,
        'Darmowy okres się skończył. Dane zostały. Moduł włączysz z powrotem w Ustawienia → Pakiet MiSK.',
        'wylaczony',
      )
      out.ended++
    }
  }
  return out
}
