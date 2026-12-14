import { tool } from 'ai'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { todayInPoland } from '@/lib/insurance/reminders'
import { moduleDisabledMessage } from '@/lib/modules/server'
import { escapeData } from '@/lib/si-msk/scope'
import { bankData, consumptionData, offersData, recurringData, retentionData, salesData, warehouseData } from '@/lib/si-msk/modules-extra'
import { licensesForAssistant } from '@/lib/licenses/store'
import { inspectionsForAssistant } from '@/lib/equipment/store'
import { SI_MODULE_APP_KEY, SI_MODULE_LABELS, SI_MODULES, type SiModule } from '@/lib/si-msk/modules-core'

type Row = Record<string, unknown>
const MAX_ROWS = 60
const s = (v: unknown) => escapeData(v ?? '').trim()
const n = (v: unknown) => Number(v) || 0
const money = (v: unknown, cur = 'UAH') => `${n(v).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur || 'UAH'}`
const date = (v: unknown) => (typeof v === 'string' && v ? v.slice(0, 10).split('-').reverse().join('.') : '—')
const match = (q: string | null | undefined, ...fields: unknown[]) => {
  const t = (q ?? '').trim().toLowerCase()
  return !t || fields.some(f => String(f ?? '').toLowerCase().includes(t))
}

async function policies(sb: SupabaseClient, companyId: string, q: string | null, activeOnly: boolean): Promise<string> {
  const today = todayInPoland()
  const { data, error } = await sb
    .from('insurance_policies')
    .select('policy_number, policy_type, status, insurer_name, insured_object, start_date, end_date, premium_amount, premium_frequency, next_payment_date, next_payment_amount, payment_due_date, payment_confirmed_at, agent_name, agent_phone, vehicle_id')
    .eq('company_id', companyId)
    .order('end_date', { ascending: true })
    .limit(500)
  if (error) throw new Error(error.message)
  const rows = ((data ?? []) as Row[]).filter(p => match(q, p.policy_type, p.insurer_name, p.insured_object, p.policy_number))
  const current = rows.filter(p => !p.end_date || String(p.end_date) >= today)
  const list = activeOnly ? current : rows
  if (!list.length) return rows.length ? `Brak aktualnych polis (wygasłe: ${rows.length}).` : 'W module Polisy nie ma polis tej firmy.'
  const lines = list.slice(0, MAX_ROWS).map(p => {
    const pay = p.next_payment_date ? `, najbliższa płatność ${money(p.next_payment_amount)} do ${date(p.next_payment_date)}` : ''
    const prem = p.premium_amount ? `, składka ${money(p.premium_amount)}${p.premium_frequency ? ` (${s(p.premium_frequency)})` : ''}` : ''
    const end = String(p.end_date ?? '') < today ? ' [WYGASŁA]' : ''
    return `- ${s(p.policy_type) || 'polisa'}${p.insured_object ? ` – ${s(p.insured_object)}` : ''}: ${s(p.insurer_name) || 'ubezpieczyciel ?'}, nr ${s(p.policy_number) || '—'}, ${date(p.start_date)}–${date(p.end_date)}${end}${prem}${pay}${p.agent_name ? `, agent ${s(p.agent_name)}${p.agent_phone ? ` tel. ${s(p.agent_phone)}` : ''}` : ''}`
  })
  return `Polisy (${activeOnly ? 'aktualne' : 'wszystkie'}): ${list.length}${activeOnly && rows.length > current.length ? `, wygasłych pominiętych: ${rows.length - current.length}` : ''}\n${lines.join('\n')}${list.length > MAX_ROWS ? `\n… i ${list.length - MAX_ROWS} kolejnych` : ''}`
}

async function vehicles(sb: SupabaseClient, companyId: string, q: string | null, activeOnly: boolean): Promise<string> {
  const today = todayInPoland()
  const [{ data, error }, pol] = await Promise.all([
    sb
      .from('vehicles')
      .select('id, registration, make, model, production_year, fuel_type, driver_name, inspection_due_date, last_oil_change_date, last_oil_change_km, oil_interval_km, archived_at')
      .eq('company_id', companyId)
      .order('registration')
      .limit(500),
    sb.from('insurance_policies').select('vehicle_id, policy_type, insurer_name, end_date').eq('company_id', companyId).not('vehicle_id', 'is', null).limit(1000),
  ])
  if (error) throw new Error(error.message)
  const rows = ((data ?? []) as Row[]).filter(v => (!activeOnly || !v.archived_at) && match(q, v.registration, v.make, v.model, v.driver_name))
  if (!rows.length) return 'W module Pojazdy nie ma pasujących pojazdów.'
  const byCar = new Map<string, Row[]>()
  for (const p of (pol.data ?? []) as Row[]) {
    if (String(p.end_date ?? '') < today) continue
    const k = String(p.vehicle_id)
    byCar.set(k, [...(byCar.get(k) ?? []), p])
  }
  const lines = rows.slice(0, MAX_ROWS).map(v => {
    const ins = (byCar.get(String(v.id)) ?? []).map(p => `${s(p.policy_type)} ${s(p.insurer_name)} do ${date(p.end_date)}`).join('; ')
    const insp = v.inspection_due_date ? `, przegląd do ${date(v.inspection_due_date)}${String(v.inspection_due_date) < today ? ' [PO TERMINIE]' : ''}` : ''
    const oil = v.last_oil_change_date ? `, olej wymieniony ${date(v.last_oil_change_date)}${v.last_oil_change_km ? ` przy ${n(v.last_oil_change_km).toLocaleString('pl-PL')} km` : ''}` : ''
    return `- ${s(v.registration)}: ${s(v.make)} ${s(v.model)}${v.production_year ? ` (${v.production_year})` : ''}${v.driver_name ? `, kierowca ${s(v.driver_name)}` : ''}${insp}${oil}${ins ? `, polisy: ${ins}` : ''}${v.archived_at ? ' [ARCHIWUM]' : ''}`
  })
  return `Pojazdy: ${rows.length}\n${lines.join('\n')}`
}

async function projects(sb: SupabaseClient, companyId: string, q: string | null, activeOnly: boolean): Promise<string> {
  let query = sb.from('projects').select('id, name, buyer_name, contract_number, start_date, end_date, status').eq('company_id', companyId).order('created_at', { ascending: false }).limit(1000)
  if (activeOnly) query = query.neq('status', 'settled')
  const { data, error } = await query
  if (error) throw new Error(error.message)
  const rows = ((data ?? []) as Row[]).filter(p => match(q, p.name, p.buyer_name, p.contract_number))
  if (!rows.length) return 'Brak pasujących projektów.'
  const ids = rows.slice(0, MAX_ROWS).map(p => String(p.id))
  const [sales, buys] = await Promise.all([
    sb.from('sales_invoices').select('project_id, net_pln').eq('company_id', companyId).eq('status', 'issued').in('project_id', ids).limit(10000),
    sb.from('ksef_imported_invoices').select('project_id, net_pln').eq('company_id', companyId).eq('subject_type', 'Subject2').in('project_id', ids).limit(20000),
  ])
  const sum = (list: Row[] | null, key: string) => {
    const m = new Map<string, number>()
    for (const r of list ?? []) m.set(String(r.project_id), (m.get(String(r.project_id)) ?? 0) + n(r[key]))
    return m
  }
  const sold = sum((sales.data ?? null) as Row[] | null, 'net_pln')
  const bought = sum((buys.data ?? null) as Row[] | null, 'net_pln')
  const lines = rows.slice(0, MAX_ROWS).map(p => {
    const id = String(p.id)
    return `- ${s(p.name)}${p.buyer_name ? ` (zleceniodawca ${s(p.buyer_name)})` : ''}${p.contract_number ? `, umowa ${s(p.contract_number)}` : ''}, ${date(p.start_date)}–${date(p.end_date)}, status ${p.status === 'settled' ? 'rozliczony' : 'w toku'}; sprzedaż netto ${money(sold.get(id) ?? 0)} (faktury z aplikacji), zakupy netto ${money(bought.get(id) ?? 0)}`
  })
  return `Projekty${activeOnly ? ' w toku' : ''}: ${rows.length}\n${lines.join('\n')}${rows.length > MAX_ROWS ? `\n… i ${rows.length - MAX_ROWS} kolejnych` : ''}`
}

/** Pozostało do zapłaty w PLN (wpłaty w walucie przeliczone kursem faktury). */
function plnLeft(gross: unknown, grossPln: unknown, paid: unknown): number {
  const g = n(gross)
  const fx = g && grossPln != null ? n(grossPln) / g : 1
  return (g - n(paid)) * fx
}

async function unpaid(sb: SupabaseClient, companyId: string, q: string | null, kind: 'sales' | 'purchases'): Promise<string> {
  const today = todayInPoland()
  type Inv = { number: string; party: string; date: string | null; due: string | null; left: number; leftPln: number; currency: string; src: string }
  const out: Inv[] = []
  if (kind === 'sales') {
    const { data, error } = await sb
      .from('sales_invoices')
      .select('number, buyer_name, issue_date, due_date, gross_total, gross_pln, paid_amount, currency, payment_status')
      .eq('company_id', companyId)
      .eq('status', 'issued')
      .in('payment_status', ['unpaid', 'partial'])
      .limit(5000)
    if (error) throw new Error(error.message)
    for (const r of (data ?? []) as Row[])
      out.push({ number: s(r.number), party: s(r.buyer_name), date: r.issue_date as string, due: r.due_date as string, left: n(r.gross_total) - n(r.paid_amount), leftPln: plnLeft(r.gross_total, r.gross_pln, r.paid_amount), currency: String(r.currency || 'UAH'), src: 'aplikacja' })
  }
  const { data: k, error: kErr } = await sb
    .from('ksef_imported_invoices')
    .select('invoice_number, seller_name, buyer_name, issue_date, due_date, gross_amount, gross_pln, paid_amount, currency')
    .eq('company_id', companyId)
    .eq('subject_type', kind === 'sales' ? 'Subject1' : 'Subject2')
    .in('payment_status', ['unpaid', 'partial'])
    .order('due_date', { ascending: true, nullsFirst: false })
    .limit(5000)
  if (kErr) throw new Error(kErr.message)
  const known = new Set(out.map(o => o.number))
  for (const r of (k ?? []) as Row[]) {
    const number = s(r.invoice_number)
    if (known.has(number)) continue
    out.push({ number, party: s(kind === 'sales' ? r.buyer_name : r.seller_name), date: r.issue_date as string, due: r.due_date as string, left: n(r.gross_amount) - n(r.paid_amount), leftPln: plnLeft(r.gross_amount, r.gross_pln, r.paid_amount), currency: String(r.currency || 'UAH'), src: 'KSeF' })
  }
  const list = out.filter(i => i.left > 0.01 && match(q, i.party, i.number)).sort((a, b) => String(a.due ?? '9999').localeCompare(String(b.due ?? '9999')))
  if (!list.length) return kind === 'sales' ? 'Brak niezapłaconych faktur sprzedaży.' : 'Brak niezapłaconych faktur zakupowych.'
  const overdue = list.filter(i => i.due && i.due < today)
  // Sumy w PLN: faktury walutowe po kursie NBP z dnia roboczego przed wystawieniem
  const total = (l: Inv[]) => money(l.reduce((a, i) => a + i.leftPln, 0))
  const byParty = new Map<string, number>()
  for (const i of list) byParty.set(i.party, (byParty.get(i.party) ?? 0) + i.leftPln)
  const top = [...byParty.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([p, v]) => `${p}: ${money(v)}`)
  const lines = list.slice(0, 40).map(i => `- ${i.number} (${i.src}), ${i.party}, wystawiona ${date(i.date)}, termin ${date(i.due)}${i.due && i.due < today ? ' [PO TERMINIE]' : ''}, do zapłaty ${money(i.left, i.currency)}`)
  return [
    `${kind === 'sales' ? 'Należności (niezapłacone faktury sprzedaży)' : 'Zobowiązania (niezapłacone faktury zakupowe)'}: ${list.length} faktur, razem ${total(list)} brutto (PLN), po terminie ${overdue.length} na ${total(overdue)}.`,
    `Uwaga: status zapłaty jest taki, jak oznaczono w aplikacji (z wyciągów bankowych lub ręcznie) – faktury bez dopasowanej płatności mogą być w rzeczywistości zapłacone.`,
    `Największe kwoty: ${top.join('; ')}`,
    ...lines,
    ...(list.length > 40 ? [`… i ${list.length - 40} kolejnych`] : []),
  ].join('\n')
}

/**
 * Narzędzie MiSKI „dane_modulu”: odczyt modułów aplikacji (polisy, pojazdy, projekty, należności, zobowiązania).
 * Firma zawsze z sesji, lista modułów z uprawnień roli – model nie może sięgnąć po moduł spoza `allowed`.
 */
export function moduleDataTool(supabase: SupabaseClient, companyId: string, allowed: SiModule[], missing: string[], role: string | null = null) {
  const names = allowed.map(m => `${m} – ${SI_MODULE_LABELS[m]}`).join('; ')
  return tool({
    description:
      `Odczytuje dane tej firmy z modułów aplikacji. Dostępne moduły: ${names}. ` +
      'Użyj zawsze, gdy użytkownik pyta o polisy, auta, projekty / budowy, kto nam zalega, komu zalegamy, niezapłacone faktury, magazyn (pozycje, stany, remanent, wydania na budowy), sprzedaż netto lub za dowolny rok / nabywcę, oferty i ich pozycje (podaj numer oferty w szukaj, np. OF/2/2026), zużycie materiałów / zestawy / materiał pomocniczy, kaucje, faktury cykliczne, bank i wyciągi, licencje / koncesje / zezwolenia firmy i ich ważność (moduł licencje), ОТК, огляди устаткування, тахографи (moduł badania_sprzetu) – zanim powiesz, że nie masz danych.',
    inputSchema: z.object({
      modul: z.enum(SI_MODULES).describe('Który moduł odczytać'),
      szukaj: z.string().max(100).optional().nullable().describe('Fragment nazwy do zawężenia (np. ubezpieczyciel, rejestracja, nazwa budowy, kontrahent, nazwa towaru w magazynie, numer oferty, nazwa zestawu lub materiału). Puste = wszystko.'),
      tylko_aktualne: z.boolean().optional().nullable().describe('true (domyślnie) = tylko aktualne polisy / pojazdy w użyciu / projekty w toku; false = także wygasłe i rozliczone'),
    }),
    execute: async ({ modul, szukaj, tylko_aktualne }) => {
      if (!allowed.includes(modul)) return `Ta rola nie ma dostępu do modułu „${modul}”. Uprawnienia nadaje Właściciel w „Dostępy firmy”.`
      const appKey = SI_MODULE_APP_KEY[modul]
      if (appKey) {
        const off = await moduleDisabledMessage(companyId, appKey).catch(() => null)
        if (off) return `Moduł jest wyłączony w tej firmie: ${off}`
      }
      const active = tylko_aktualne !== false
      try {
        switch (modul) {
          case 'polisy':
            return await policies(supabase, companyId, szukaj ?? null, active)
          case 'pojazdy':
            return await vehicles(supabase, companyId, szukaj ?? null, active)
          case 'projekty':
            return await projects(supabase, companyId, szukaj ?? null, active)
          case 'naleznosci':
            return await unpaid(supabase, companyId, szukaj ?? null, 'sales')
          case 'zobowiazania':
            return await unpaid(supabase, companyId, szukaj ?? null, 'purchases')
          case 'magazyn':
            return await warehouseData(supabase, companyId, szukaj ?? null)
          case 'sprzedaz':
            return await salesData(supabase, companyId, szukaj ?? null)
          case 'oferty':
            return await offersData(supabase, companyId, szukaj ?? null)
          case 'zuzycie':
            return await consumptionData(companyId, szukaj ?? null)
          case 'kaucje':
            return await retentionData(supabase, companyId, szukaj ?? null)
          case 'cykliczne':
            return await recurringData(supabase, companyId, szukaj ?? null)
          case 'bank':
            return await bankData(supabase, companyId, szukaj ?? null, role)
          case 'licencje':
            return await licensesForAssistant(supabase, companyId, szukaj ?? null, active, s)
          case 'badania_sprzetu':
            return await inspectionsForAssistant(supabase, companyId, szukaj ?? null, s)
        }
      } catch (e) {
        missing.push(`Moduł ${modul}: ${(e as Error)?.message?.slice(0, 120) ?? 'błąd'}`)
        return `brak danych – nie udało się odczytać modułu ${modul}`
      }
    },
  })
}
