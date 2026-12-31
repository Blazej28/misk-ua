import type { createServiceRoleClient } from '@/lib/supabase/server'
import type { AnnualInput } from '@/lib/pit/annual'
import { digits, type DeclarationOut } from './forms'
import { buildAnnual, missingAnnual, unsupportedAnnual } from './annual'

type Supa = ReturnType<typeof createServiceRoleClient>

export const ANNUAL_SOURCE = 'pit_roczny'
export type AnnualLoad = { ok: true; decl: DeclarationOut } | { ok: false; error: string }

export interface AnnualLoadOptions {
  env: 'prod' | 'test'
  /** dane autoryzujące, gdy zeznanie idzie bez podpisu – muszą należeć do podatnika z zeznania */
  auth: { nip: string; firstName: string; lastName: string; birthDate: string } | null
  now?: Date
}

const fold = (s: string) => s.trim().replace(/\s+/g, ' ').toUpperCase()

/** Zapisane zeznanie roczne (tax_returns.id) → plik dla urzędu. Kwoty liczą się od nowa z zapisanych danych. */
export async function loadAnnualDeclaration(
  supabase: Supa,
  companyId: string,
  id: string,
  opts: AnnualLoadOptions,
): Promise<AnnualLoad> {
  const { data: row, error } = await supabase
    .from('tax_returns')
    .select('id, year, form, input')
    .eq('id', id)
    .eq('company_id', companyId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!row) return { ok: false, error: 'Nie znaleziono zapisanego zeznania' }
  const [{ data: company }, { data: pit }] = await Promise.all([
    supabase.from('companies').select('nip').eq('id', companyId).maybeSingle(),
    supabase.from('pit_settings').select('income_share').eq('company_id', companyId).eq('year', row.year).maybeSingle(),
  ])
  const input = { ...(row.input as AnnualInput), form: row.form, year: Number(row.year) } as AnnualInput
  const d = { nip: String(company?.nip ?? ''), input, incomeShare: Number(pit?.income_share ?? 100) }

  const no = unsupportedAnnual(d)
  if (no) return { ok: false, error: `${no} Złóż to zeznanie w e-Urzędzie Skarbowym.` }
  const missing = missingAnnual(d)
  if (missing.length)
    return { ok: false, error: `Uzupełnij w „Danych do wysyłki do urzędu” i zapisz zeznanie: ${missing.join(', ')}.` }
  const f = input.filing!
  if (opts.auth) {
    const a = opts.auth
    if (
      digits(a.nip) !== digits(d.nip) ||
      fold(a.firstName) !== fold(f.firstName) ||
      fold(a.lastName) !== fold(f.lastName) ||
      a.birthDate !== f.birthDate
    )
      return {
        ok: false,
        error:
          'Dane autoryzujące (NIP, imię, nazwisko, data urodzenia) muszą być danymi podatnika z zeznania. Popraw je w oknie albo w zeznaniu.',
      }
  }
  if (opts.env === 'prod') {
    if ((opts.now ?? new Date()).toISOString().slice(0, 10) <= `${input.year}-12-31`)
      return {
        ok: false,
        error: `Rok ${input.year} jeszcze trwa. Zeznanie składa się od 15 lutego do 30 kwietnia ${input.year + 1} r.; do tego czasu możesz wysłać je do środowiska testowego MF.`,
      }
    if (!f.correction) {
      const { data: done, error: e } = await supabase
        .from('mf_submissions')
        .select('id')
        .eq('company_id', companyId)
        .eq('source', ANNUAL_SOURCE)
        .eq('source_id', id)
        .eq('env', 'prod')
        .eq('status', 'done')
        .limit(1)
      if (e) throw new Error(e.message)
      if (done?.length)
        return {
          ok: false,
          error:
            'To zeznanie jest już w urzędzie (jest UPO). Aby je poprawić, zaznacz w zeznaniu „Korekta zeznania”, zapisz i wyślij jeszcze raz.',
        }
    }
  }
  try {
    return { ok: true, decl: buildAnnual(d) }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

/** Zeznania, których nie wolno usunąć: są w urzędzie, w drodze albo z nieznanym wynikiem. */
export async function annualIsFiled(supabase: Supa, companyId: string, id: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('mf_submissions')
    .select('id')
    .eq('company_id', companyId)
    .eq('source', ANNUAL_SOURCE)
    .eq('source_id', id)
    .eq('env', 'prod')
    .in('status', ['sending', 'sent', 'unknown', 'done'])
    .limit(1)
  if (error) throw new Error(error.message)
  return !!data?.length
}

/** Wynik wysyłki do urzędu → status zapisanego zeznania („Wysłane”, „Przyjęte (UPO)”). Środowisko testowe go nie zmienia. */
export async function syncAnnualReturn(supabase: Supa, submissionId: string) {
  const { data: s } = await supabase
    .from('mf_submissions')
    .select('company_id, source, source_id, env, status, reference_number')
    .eq('id', submissionId)
    .maybeSingle()
  if (!s || s.source !== ANNUAL_SOURCE || s.env !== 'prod') return
  const now = new Date().toISOString()
  const row =
    s.status === 'done'
      ? { status: 'accepted', upo_number: s.reference_number, updated_at: now }
      : s.status === 'sent'
        ? { status: 'sent', sent_at: now, updated_at: now }
        : s.status === 'rejected' || s.status === 'error'
          ? { status: 'ready', sent_at: null, updated_at: now }
          : null
  if (!row) return
  let q = supabase.from('tax_returns').update(row).eq('id', s.source_id).eq('company_id', s.company_id)
  // Odrzucona korekta nie cofa zeznania, które urząd już przyjął; ponowne sprawdzenie nie przesuwa daty wysyłki
  if (row.status === 'ready') q = q.eq('status', 'sent')
  if (row.status === 'sent') q = q.neq('status', 'sent')
  const { error } = await q
  if (error) console.error('[zeznanie roczne] status po wysyłce:', error.message)
}
