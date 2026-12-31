import { readChecked } from '@/lib/supabase/checked'
import { ksefApiBase } from '@/lib/ksef/environment'
import crypto from 'crypto'
import { ksefHttp } from '@/lib/ksef/http'
import { unzipSync, strFromU8 } from 'fflate'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getToken } from '@/lib/ksef/sync-company'
import { encryptionData, getMfKey } from '@/lib/ksef/send-invoices'
import { KSEF_START_DATE } from '@/lib/ksef/metadata'
import { KSEF_NUMBER_PATTERN, XML_MAX_ATTEMPTS } from '@/lib/ksef/xml-backfill'
import { extractDueDate } from '@/lib/invoicing/purchase-due'
import { applyPaidOnSpotToInvoice } from '@/lib/invoicing/paid-on-spot'
import { sleep } from '@/lib/utils'

/**
 * Hurtowe pobieranie treści (XML) faktur zakupowych, a potem sprzedażowych, przez eksport KSeF (POST /invoices/exports).
 * Pojedyncze GET /invoices/ksef/{nr} ma limit 16/min i 64/h na firmę, więc 4 tys. faktur schodziłyby dziesiątki godzin.
 * Eksport zwraca zaszyfrowaną paczkę ZIP z XML do 10 tys. faktur z okresu do 100 dni (limit 20 eksportów/h).
 * Stan (okno dat, numer eksportu, klucz AES) trzyma przebieg w ksef_xml_runs.companies[firma].export,
 * więc kolejna partia (funkcja Vercela trwa najwyżej 300 s) kontynuuje od miejsca, w którym skończyła poprzednia.
 */
const KSEF_BASE = ksefApiBase()
const WINDOW_DAYS = 99
const KSEF_NO = /\d{10}-\d{8}-[0-9A-F]{6,}-[0-9A-F]{2}/i

export interface ExportState {
  /** Początek następnego okna (data trwałego zapisu w KSeF, ISO) */
  cursor: string
  /** Bieżący eksport: numer, koniec okna, klucz i IV (base64) */
  ref?: string | null
  to?: string | null
  key?: string | null
  iv?: string | null
  done?: boolean
  error?: string | null
  /** Ile faktur było w paczkach (łącznie z już pobranymi wcześniej) */
  packaged?: number
  /** Które faktury: Subject2 = zakupowe (najpierw), Subject1 = sprzedażowe */
  subject?: 'Subject1' | 'Subject2'
}

export interface ExportCallbacks {
  /** Zapisz stan i postęp; zwrócenie false przerywa (np. „Zatrzymaj”). */
  save: (state: ExportState, info: { downloaded: number; note: string }) => Promise<boolean>
}

export class ExportRateLimit extends Error {
  constructor(public retryAfter: number) {
    super(`Limit KSeF dla eksportu, ponów za ${retryAfter} s`)
  }
}

export function newExportState(): ExportState {
  return { cursor: new Date(`${KSEF_START_DATE}T00:00:00Z`).toISOString(), packaged: 0 }
}

async function auth(companyId: string) {
  const supabase = createServiceRoleClient()
  const [{ data: company }, { data: integration }] = await Promise.all([
    supabase.from('companies').select('nip').eq('id', companyId).maybeSingle(),
    supabase
      .from('ksef_integrations')
      .select('access_token, refresh_token, token_valid_until')
      .eq('company_id', companyId)
      .maybeSingle(),
  ])
  if (!company?.nip || !integration) throw new Error('Brak NIP firmy albo integracji KSeF')
  const token = await getToken(supabase, companyId, company.nip, integration as Record<string, string | null>)
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
}

function ksefError(e: unknown): Error {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const err = e as any
  const status = err?.response?.status
  if (status === 429) return new ExportRateLimit(Number(err?.response?.headers?.['retry-after']) || 60)
  const data = err?.response?.data
  const detail =
    data?.exception?.exceptionDetailList?.[0]?.exceptionDescription ??
    data?.status?.description ??
    (typeof data === 'string' ? data.slice(0, 200) : null)
  return new Error(`${status ? `HTTP ${status}: ` : ''}${detail ?? err?.message ?? 'Błąd eksportu KSeF'}`.slice(0, 400))
}

function decrypt(buf: Buffer, key: Buffer, iv: Buffer) {
  const d = crypto.createDecipheriv('aes-256-cbc', key, iv)
  return Buffer.concat([d.update(buf), d.final()])
}

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) await fn(items[i++])
    }),
  )
}

/** Faktury firmy bez treści: numer KSeF → wiersz. */
async function missingRows(companyId: string, subject: string) {
  const supabase = createServiceRoleClient()
  const map = new Map<string, { id: string; due_date: string | null }>()
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('ksef_imported_invoices')
      .select('id, ksef_number, due_date')
      .eq('company_id', companyId)
      .eq('subject_type', subject)
      .is('xml_content', null)
      .filter('ksef_number', 'match', KSEF_NUMBER_PATTERN)
      .order('id')
      .range(from, from + 999)
    if (error) throw new Error(error.message)
    for (const r of data ?? [])
      map.set(String(r.ksef_number).toUpperCase(), { id: r.id as string, due_date: r.due_date as string | null })
    if (!data || data.length < 1000) break
  }
  return map
}

/**
 * Stan eksportu od najstarszej brakującej faktury danego rodzaju (data zapisu w KSeF, z dniem zapasu),
 * albo null, gdy firmie nie brakuje treści żadnej takiej faktury.
 */
async function startFor(
  companyId: string,
  subject: 'Subject1' | 'Subject2',
  packaged: number,
): Promise<ExportState | null> {
  const { data } = await readChecked(
    createServiceRoleClient()
      .from('ksef_imported_invoices')
      .select('permanent_storage_date, issue_date')
      .eq('company_id', companyId)
      .eq('subject_type', subject)
      .is('xml_content', null)
      .filter('ksef_number', 'match', KSEF_NUMBER_PATTERN)
      .lt('xml_attempts', XML_MAX_ATTEMPTS)
      .order('permanent_storage_date', { ascending: true, nullsFirst: true })
      .limit(1),
  )
  const row = data?.[0]
  if (!row) return null
  const since = row.permanent_storage_date ?? row.issue_date
  const start = since ? new Date(Date.parse(String(since)) - 86_400_000) : new Date(`${KSEF_START_DATE}T00:00:00Z`)
  const min = new Date(`${KSEF_START_DATE}T00:00:00Z`)
  return { cursor: (start < min ? min : start).toISOString(), packaged, subject }
}

/** Po fakturach zakupowych: eksport faktur sprzedażowych od najstarszej brakującej. */
const salesStart = (companyId: string, packaged: number) => startFor(companyId, 'Subject1', packaged)

/**
 * Ponowny eksport paczkowy dla firmy, której eksport w tym przebiegu już się skończył, a doszły nowe faktury
 * (np. import z okna „Pobierz z KSeF” w trakcie przebiegu): od najstarszej brakującej, najpierw zakupowe.
 */
export async function restartExportState(companyId: string, packaged: number): Promise<ExportState | null> {
  return (await startFor(companyId, 'Subject2', packaged)) ?? (await salesStart(companyId, packaged))
}

/**
 * Jeden krok eksportu dla firmy, do `deadline`. Zwraca stan (do zapisania w przebiegu) i liczbę zapisanych faktur.
 * Rzuca ExportRateLimit przy 429.
 */
export async function runCompanyExport(
  companyId: string,
  state: ExportState,
  deadline: number,
  cb: ExportCallbacks,
): Promise<{ state: ExportState; downloaded: number; stopped: boolean }> {
  const supabase = createServiceRoleClient()
  let downloaded = 0
  let headers: Record<string, string> | null = null
  const h = async () => (headers ??= await auth(companyId))

  while (!state.done && Date.now() < deadline - 20_000) {
    const now = new Date()
    // Do teraźniejszości zostało mniej niż 15 min: nie zlecaj kolejnego eksportu (limit 20/h)
    if (now.getTime() - new Date(state.cursor).getTime() < 15 * 60_000) {
      const sales =
        (state.subject ?? 'Subject2') === 'Subject2' ? await salesStart(companyId, state.packaged ?? 0) : null
      if (sales && now.getTime() - new Date(sales.cursor).getTime() >= 15 * 60_000) {
        state = sales
        continue
      }
      state.done = true
      break
    }

    // Zakupowe już wszystkie z treścią: od razu sprzedażowe (bez przechodzenia całej historii zakupów)
    if (!state.ref && (state.subject ?? 'Subject2') === 'Subject2') {
      const { count } = await supabase
        .from('ksef_imported_invoices')
        .select('id', { count: 'exact', head: true })
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject2')
        .is('xml_content', null)
        .filter('ksef_number', 'match', KSEF_NUMBER_PATTERN)
      if (!count) {
        const sales = await salesStart(companyId, state.packaged ?? 0)
        if (!sales) {
          state.done = true
          break
        }
        state = sales
        continue
      }
    }

    // 1. Zleć eksport okna (jeśli nie ma już zleconego)
    if (!state.ref) {
      const from = new Date(state.cursor)
      const to = new Date(Math.min(now.getTime(), from.getTime() + WINDOW_DAYS * 86_400_000))
      const mf = await getMfKey()
      const enc = encryptionData(mf.certificate)
      try {
        const { data } = await ksefHttp.post(
          `${KSEF_BASE}/invoices/exports`,
          {
            encryption: { encryptedSymmetricKey: enc.encryptedKey, initializationVector: enc.ivB64 },
            filters: {
              subjectType: state.subject ?? 'Subject2',
              dateRange: { dateType: 'PermanentStorage', from: from.toISOString(), to: to.toISOString() },
            },
          },
          { headers: await h(), timeout: 25_000 },
        )
        const ref = data?.referenceNumber ?? data?.operationReferenceNumber
        if (!ref) throw new Error('KSeF nie zwrócił numeru eksportu')
        state = { ...state, ref, to: to.toISOString(), key: enc.key.toString('base64'), iv: enc.ivB64 }
      } catch (e) {
        throw ksefError(e)
      }
      const period = `${from.toISOString().slice(0, 10)} – ${to.toISOString().slice(0, 10)}`
      if (!(await cb.save(state, { downloaded, note: `KSeF przygotowuje paczkę faktur (${period})…` })))
        return { state, downloaded, stopped: true }
    }

    // 2. Czekaj na paczkę
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let pkg: any = null
    while (Date.now() < deadline - 15_000) {
      try {
        const { data } = await ksefHttp.get(`${KSEF_BASE}/invoices/exports/${state.ref}`, {
          headers: await h(),
          timeout: 20_000,
        })
        const code = Number(data?.status?.code)
        if (code === 200) {
          pkg = data.package
          break
        }
        if (code !== 100) throw new Error(`Eksport KSeF: ${data?.status?.description ?? `status ${code}`}`)
      } catch (e) {
        // Wygasły eksport (410) albo błąd statusu: zleć to okno od nowa
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        if ((e as any)?.response?.status === 410) {
          state = { ...state, ref: null, key: null, iv: null }
          break
        }
        throw e instanceof Error && !('response' in e) ? e : ksefError(e)
      }
      if (!(await cb.save(state, { downloaded, note: 'KSeF przygotowuje paczkę faktur…' })))
        return { state, downloaded, stopped: true }
      await sleep(4_000)
    }
    if (!pkg) {
      if (!state.ref) continue
      break // koniec czasu partii: następna partia dokończy ten eksport
    }

    // 3. Pobierz części, odszyfruj, rozpakuj
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const parts: any[] = [...(pkg.parts ?? [])].sort((a, b) => (a.ordinalNumber ?? 0) - (b.ordinalNumber ?? 0))
    const key = Buffer.from(state.key!, 'base64')
    const iv = Buffer.from(state.iv!, 'base64')
    let files: Record<string, Uint8Array> = {}
    if (parts.length) {
      await cb.save(state, { downloaded, note: `Pobieram paczkę (${pkg.invoiceCount ?? '?'} faktur)…` })
      const enc: Buffer[] = []
      for (const p of parts) {
        const res = await ksefHttp.get(p.url, {
          responseType: 'arraybuffer',
          timeout: 120_000,
          headers: p.headers ?? undefined,
        })
        enc.push(Buffer.from(res.data))
      }
      let zip: Buffer
      try {
        zip = decrypt(Buffer.concat(enc), key, iv)
      } catch {
        zip = Buffer.concat(enc.map(b => decrypt(b, key, iv)))
      }
      files = unzipSync(new Uint8Array(zip))
    }

    // 4. Zapisz XML faktur, których jeszcze nie mamy
    const missing = await missingRows(companyId, state.subject ?? 'Subject2')
    const todo: Array<{ id: string; due_date: string | null; xml: string }> = []
    for (const [name, bytes] of Object.entries(files)) {
      if (!name.toLowerCase().endsWith('.xml')) continue
      const no = name.match(KSEF_NO)?.[0]?.toUpperCase()
      const row = no ? missing.get(no) : undefined
      if (row) todo.push({ ...row, xml: strFromU8(bytes) })
    }
    files = {}
    let last = Date.now()
    let stopped = false
    await pool(todo, 6, async r => {
      if (stopped) return
      const now = new Date().toISOString()
      await supabase
        .from('ksef_imported_invoices')
        .update({
          xml_content: r.xml,
          xml_downloaded_at: now,
          xml_error: null,
          xml_error_at: null,
          ...(r.due_date ? {} : { due_date: extractDueDate(r.xml), due_date_checked_at: now }),
        })
        .eq('id', r.id)
        .is('xml_content', null)
      await applyPaidOnSpotToInvoice(r.id).catch(e => console.error('[xml-export] paid-on-spot:', (e as Error).message))
      downloaded++
      if (Date.now() - last > 2_500) {
        last = Date.now()
        if (!(await cb.save(state, { downloaded, note: `Zapisuję faktury z paczki (${downloaded}/${todo.length})…` })))
          stopped = true
      }
    })
    if (stopped) return { state, downloaded, stopped: true }

    // 5. Następne okno (paczka ucięta: od ostatniej daty w paczce)
    const next = pkg.isTruncated && pkg.lastPermanentStorageDate ? pkg.lastPermanentStorageDate : state.to
    const packaged = (state.packaged ?? 0) + Number(pkg.invoiceCount ?? 0)
    const subject = state.subject ?? 'Subject2'
    state = { cursor: next, packaged, subject, done: false }
    if (Date.now() - new Date(next).getTime() < 15 * 60_000) {
      // Zakupowe pobrane: przejdź do sprzedażowych (o ile jakichś brakuje)
      const sales = subject === 'Subject2' ? await salesStart(companyId, packaged) : null
      if (sales) state = sales
      else state.done = true
    }
    if (!(await cb.save(state, { downloaded, note: state.done ? 'Paczki pobrane' : 'Zlecam kolejną paczkę…' })))
      return { state, downloaded, stopped: true }
  }
  return { state, downloaded, stopped: false }
}
