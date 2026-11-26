import { generateText } from '@/lib/ai/private'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { recordAiTokens } from '@/lib/billing/usage'
import { refreshCompanyPkd, type PkdCode } from '@/lib/registry/pkd'

/**
 * Sprawdzenie AI, czy usługi i towary sprzedawane przez firmę (pozycje faktur sprzedaży z aplikacji
 * i z KSeF z ostatnich 12 miesięcy) mieszczą się w kodach PKD zgłoszonych w CEIDG / KRS.
 * Wynik zapisujemy w pkd_checks. Uruchamia księgowa ręcznie albo cron raz w miesiącu.
 */

const MODEL = process.env.PKD_CHECK_MODEL || process.env.TAX_ADVISOR_MODEL || 'anthropic/claude-sonnet-5.5'
const MAX_SERVICES = 60

export interface PkdCheckItem {
  service: string
  net: number
  count: number
  /** pasujący kod PKD z listy firmy, null gdy żaden */
  pkd: string | null
  fits: boolean
  /** kod PKD, który należałoby dopisać (gdy nie pasuje) */
  suggestedPkd: string | null
  comment: string | null
}

export interface PkdCheckResult {
  id?: string
  checkedAt: string
  trigger: 'manual' | 'cron'
  periodFrom: string
  periodTo: string
  codes: PkdCode[]
  items: PkdCheckItem[]
  summary: string | null
  issues: number
  error: string | null
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim()
/** Klucz do grupowania podobnych nazw (bez liczb, dat i numerów). */
const key = (s: string) => clean(s).toLowerCase().replace(/[0-9]+([.,/-][0-9]+)*/g, '#').replace(/[^\p{L}# ]/gu, '').slice(0, 80)

function decodeXml(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
}

/** Usługi sprzedane w okresie: nazwa, liczba pozycji, wartość netto. */
export async function collectServices(companyId: string, nip: string | null, from: string, to: string) {
  const supabase = createServiceRoleClient()
  const groups = new Map<string, { service: string; net: number; count: number }>()
  const add = (name: string, net: number) => {
    const n = clean(name)
    if (!n) return
    const k = key(n)
    const g = groups.get(k) ?? { service: n.slice(0, 160), net: 0, count: 0 }
    g.net += Number.isFinite(net) ? net : 0
    g.count += 1
    groups.set(k, g)
  }

  const { data: invoices } = await supabase
    .from('sales_invoices')
    .select('id')
    .eq('company_id', companyId)
    .gte('issue_date', from)
    .lte('issue_date', to)
    .limit(2000)
  const ids = (invoices ?? []).map(i => i.id)
  for (let i = 0; i < ids.length; i += 200) {
    const { data: items } = await supabase.from('sales_invoice_items').select('name, net').in('invoice_id', ids.slice(i, i + 200))
    for (const it of items ?? []) add(String(it.name ?? ''), Number(it.net ?? 0))
  }

  // Faktury sprzedaży z KSeF (wystawione poza aplikacją): nazwy pozycji z XML (P_7) i wartość netto (P_11)
  const cleanNip = (nip ?? '').replace(/\D/g, '')
  if (cleanNip.length === 10) {
    const { data: ksef } = await supabase
      .from('ksef_imported_invoices')
      .select('xml_content, net_amount')
      .eq('company_id', companyId)
      .eq('seller_nip', cleanNip)
      .gte('issue_date', from)
      .lte('issue_date', to)
      .not('xml_content', 'is', null)
      .limit(300)
    for (const inv of ksef ?? []) {
      const xml = String(inv.xml_content ?? '')
      const rows = xml.match(/<(?:\w+:)?FaWiersz>[\s\S]*?<\/(?:\w+:)?FaWiersz>/g) ?? []
      for (const row of rows) {
        const name = row.match(/<(?:\w+:)?P_7>([\s\S]*?)<\/(?:\w+:)?P_7>/)?.[1]
        const net = Number(row.match(/<(?:\w+:)?P_11>([\s\S]*?)<\/(?:\w+:)?P_11>/)?.[1] ?? 0)
        if (name) add(decodeXml(name), net)
      }
    }
  }

  return [...groups.values()].sort((a, b) => b.net - a.net).slice(0, MAX_SERVICES).map(g => ({ ...g, net: Math.round(g.net * 100) / 100 }))
}

const SYSTEM = `Jesteś polskim doradcą podatkowym i ekspertem od klasyfikacji PKD 2007 (oraz PKD 2025).
Dostajesz listę kodów PKD zgłoszonych przez firmę w CEIDG/KRS i listę usług/towarów z jej faktur sprzedaży.
Dla każdej usługi oceń, czy mieści się w którymś ze zgłoszonych kodów. Bądź rzeczowy: drobne różnice nazw nie są problemem,
liczy się rodzaj działalności. Jeśli usługa nie pasuje do żadnego kodu, zaproponuj kod PKD do dopisania.
Odpowiedz WYŁĄCZNIE poprawnym JSON (bez komentarzy i bez bloku kodu) w formacie:
{"items":[{"i":0,"pkd":"43.33.Z"|null,"fits":true|false,"suggested":"43.39.Z"|null,"comment":"krótko po polsku"|null}],
 "summary":"2–4 zdania po polsku dla księgowej: czy działalność zgadza się z PKD, co dopisać w rejestrze, czy ma to wpływ na stawkę ryczałtu lub VAT"}
Pole "i" to numer usługi z listy. comment podawaj tylko przy niepasujących albo wątpliwych pozycjach.`

function parseAi(text: string): { items: { i: number; pkd: string | null; fits: boolean; suggested: string | null; comment: string | null }[]; summary: string | null } | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const d = JSON.parse(text.slice(start, end + 1)) as { items?: unknown[]; summary?: unknown }
    const items = (Array.isArray(d.items) ? d.items : []).map(x => {
      const o = (x ?? {}) as Record<string, unknown>
      return {
        i: Number(o.i),
        pkd: typeof o.pkd === 'string' && o.pkd ? o.pkd : null,
        fits: o.fits === true,
        suggested: typeof o.suggested === 'string' && o.suggested ? o.suggested : null,
        comment: typeof o.comment === 'string' && o.comment ? o.comment.slice(0, 300) : null,
      }
    })
    return { items, summary: typeof d.summary === 'string' ? d.summary.slice(0, 1500) : null }
  } catch {
    return null
  }
}

/** Pełne sprawdzenie dla firmy. Gdy firma nie ma jeszcze kodów PKD, najpierw pobiera je z rejestru. */
export async function runPkdCheck(companyId: string, opts: { trigger: 'manual' | 'cron'; userId?: string | null }): Promise<PkdCheckResult> {
  const supabase = createServiceRoleClient()
  const to = new Date()
  const from = new Date(to)
  from.setFullYear(from.getFullYear() - 1)
  const periodFrom = from.toISOString().slice(0, 10)
  const periodTo = to.toISOString().slice(0, 10)
  const base: PkdCheckResult = { checkedAt: to.toISOString(), trigger: opts.trigger, periodFrom, periodTo, codes: [], items: [], summary: null, issues: 0, error: null }

  let { data: c } = await supabase.from('companies').select('id, name, nip, pkd_codes, pkd_main').eq('id', companyId).maybeSingle()
  if (!c) return { ...base, error: 'Nie znaleziono firmy' }
  let codes = (Array.isArray(c.pkd_codes) ? c.pkd_codes : []) as PkdCode[]
  if (codes.length === 0) {
    const r = await refreshCompanyPkd(companyId)
    codes = r.codes
    if (!codes.length && c.pkd_main) codes = [{ code: c.pkd_main, name: null, main: true, source: 'manual' }]
    if (!codes.length) return { ...base, error: r.error ?? 'Brak kodów PKD firmy' }
  }

  const services = await collectServices(companyId, c.nip, periodFrom, periodTo)
  if (services.length === 0) return save({ ...base, codes, summary: 'Brak faktur sprzedaży z ostatnich 12 miesięcy – nie ma czego sprawdzać.' })

  try {
    const prompt = [
      `Firma: ${c.name}`,
      'Zgłoszone kody PKD:',
      ...codes.map(k => `- ${k.code}${k.main ? ' (przeważająca)' : ''}${k.name ? ` – ${k.name}` : ''}`),
      '',
      'Usługi i towary z faktur sprzedaży (ostatnie 12 miesięcy):',
      ...services.map((s, i) => `${i}. ${s.service} (pozycji: ${s.count}, netto: ${Math.round(s.net)} zł)`),
    ].join('\n')
    const { text, usage } = await generateText({ model: MODEL, system: SYSTEM, prompt, maxOutputTokens: 4000, abortSignal: AbortSignal.timeout(55_000) })
    await recordAiTokens({ companyId, userId: opts.userId ?? null, source: 'pkd_check', model: MODEL, usage })
    const ai = parseAi(text)
    if (!ai) return save({ ...base, codes, error: 'AI zwróciło nieczytelną odpowiedź, spróbuj ponownie' })
    const byIdx = new Map(ai.items.map(x => [x.i, x]))
    const items: PkdCheckItem[] = services.map((s, i) => {
      const a = byIdx.get(i)
      return { ...s, pkd: a?.pkd ?? null, fits: a ? a.fits : true, suggestedPkd: a?.suggested ?? null, comment: a?.comment ?? null }
    })
    return save({ ...base, codes, items, summary: ai.summary, issues: items.filter(x => !x.fits).length })
  } catch (e) {
    console.error('[pkd-check] AI error', e instanceof Error ? e.message : e)
    return { ...base, codes, error: 'Nie udało się przeprowadzić analizy AI. Spróbuj ponownie za chwilę.' }
  }

  async function save(r: PkdCheckResult): Promise<PkdCheckResult> {
    const { data } = await supabase
      .from('pkd_checks')
      .insert({
        company_id: companyId,
        trigger: r.trigger,
        checked_by: opts.userId ?? null,
        period_from: r.periodFrom,
        period_to: r.periodTo,
        services_count: r.items.length,
        issues_count: r.issues,
        result: { codes: r.codes, items: r.items, summary: r.summary, error: r.error },
      })
      .select('id')
      .maybeSingle()
    return { ...r, id: data?.id }
  }
}

/** Ostatnie sprawdzenie firmy (do panelu). */
export async function lastPkdCheck(companyId: string): Promise<PkdCheckResult | null> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('pkd_checks')
    .select('id, checked_at, trigger, period_from, period_to, issues_count, result')
    .eq('company_id', companyId)
    .order('checked_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error || !data) return null
  const r = (data.result ?? {}) as { codes?: PkdCode[]; items?: PkdCheckItem[]; summary?: string | null; error?: string | null }
  return {
    id: data.id,
    checkedAt: data.checked_at,
    trigger: data.trigger,
    periodFrom: data.period_from,
    periodTo: data.period_to,
    codes: r.codes ?? [],
    items: r.items ?? [],
    summary: r.summary ?? null,
    issues: data.issues_count ?? 0,
    error: r.error ?? null,
  }
}

/**
 * Comiesięczne odświeżenie PKD z rejestrów i sprawdzenie (cron codzienny): firmy z kodami PKD, których ostatnie sprawdzenie jest starsze niż 30 dni
 * i które mają faktury sprzedaży. Najwyżej 2 firmy na uruchomienie, żeby zmieścić się w czasie crona.
 */
export async function runMonthlyPkdChecks(deadline: number) {
  const supabase = createServiceRoleClient()
  // 1) Odświeżenie PKD z CEIDG / KRS: firmy bez pobranych kodów albo pobranych ponad 30 dni temu (do 10 na raz)
  let refreshed = 0
  const stale = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const { data: toRefresh } = await supabase
    .from('companies')
    .select('id, nip')
    .is('deleted_at', null)
    .or(`pkd_updated_at.is.null,pkd_updated_at.lt.${stale}`)
    .not('nip', 'is', null)
    .order('pkd_updated_at', { ascending: true, nullsFirst: true })
    .limit(10)
  for (const c of toRefresh ?? []) {
    if (Date.now() > deadline - 120_000) break
    const r = await refreshCompanyPkd(c.id)
    if (!r.saved) {
      // Nie próbujemy codziennie firmy, której nie ma w rejestrze: zapisujemy datę próby
      await supabase.from('companies').update({ pkd_updated_at: new Date().toISOString() }).eq('id', c.id)
    } else refreshed++
  }

  // 2) Sprawdzenie AI usług z faktur
  const { data: companies, error } = await supabase
    .from('companies')
    .select('id, pkd_codes')
    .is('deleted_at', null)
    .neq('pkd_codes', '[]')
    .limit(500)
  if (error) return { error: error.message }
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const { data: recent } = await supabase.from('pkd_checks').select('company_id').gte('checked_at', since)
  const done = new Set((recent ?? []).map(r => r.company_id))
  const yearAgo = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10)
  let checked = 0
  for (const c of companies ?? []) {
    if (checked >= 2 || Date.now() > deadline - 55_000) break
    if (done.has(c.id)) continue
    const { count } = await supabase.from('sales_invoices').select('id', { count: 'exact', head: true }).eq('company_id', c.id).gte('issue_date', yearAgo)
    const { count: ksef } = await supabase.from('ksef_imported_invoices').select('id', { count: 'exact', head: true }).eq('company_id', c.id).gte('issue_date', yearAgo)
    if (!count && !ksef) continue
    await runPkdCheck(c.id, { trigger: 'cron' })
    checked++
  }
  return { refreshed, checked }
}
