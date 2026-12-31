/**
 * Zeznania roczne z konta prywatnego („Moje podatki”) do bramki e-Deklaracje MF.
 * Te same wzory i ten sam generator co zeznania firmowe (lib/edeklaracje/annual.ts); różnica: właścicielem wysyłki
 * jest osoba (mf_submissions.user_id), a NIP i dane podatnika pochodzą z konta prywatnego i zapisanego zeznania.
 * Dane autoryzujące (PESEL/NIP, data urodzenia, kwota przychodu) idą tylko w żądaniu wysyłki – nie zapisujemy ich.
 */
import type { createServiceRoleClient } from '@/lib/supabase/server'
import type { AnnualInput } from '@/lib/pit/annual'
import { digits, type DeclarationOut } from './forms'
import { buildAnnual, missingAnnual, taxpayerId, unsupportedAnnual } from './annual'

type Supa = ReturnType<typeof createServiceRoleClient>

export const PERSONAL_SOURCE = 'pit_prywatny'

/** Produkcja (prawdziwe złożenie zeznania) dla kont prywatnych włącza się zmienną środowiskową po decyzji właściciela. */
export const personalProdEnabled = () => process.env.EDEK_PERSONAL_PROD === '1'

export interface PersonalAuth {
  /** NIP albo PESEL – ten sam identyfikator co w zeznaniu */
  id: string
  firstName: string
  lastName: string
  birthDate: string
  amount: number
}

const fold = (s: string) => s.trim().replace(/\s+/g, ' ').toUpperCase()

export type PersonalLoad =
  { ok: true; decl: DeclarationOut; id: { nip?: string; pesel?: string } } | { ok: false; error: string }

/** Zapisane zeznanie z konta prywatnego → plik dla urzędu (bez danych autoryzujących). */
export async function loadPersonalDeclaration(
  supabase: Supa,
  ownerId: string,
  id: string,
  opts: { env: 'prod' | 'test'; auth: PersonalAuth | null; now?: Date },
): Promise<PersonalLoad> {
  const [{ data: row, error }, { data: account }] = await Promise.all([
    supabase
      .from('tax_returns')
      .select('id, year, form, input')
      .eq('id', id)
      .eq('user_id', ownerId)
      .is('company_id', null)
      .maybeSingle(),
    supabase.from('personal_accounts').select('nip, pesel').eq('user_id', ownerId).maybeSingle(),
  ])
  if (error) throw new Error(error.message)
  if (!row) return { ok: false, error: 'Nie znaleziono zapisanego zeznania' }
  const input = { ...(row.input as AnnualInput), form: row.form, year: Number(row.year) } as AnnualInput
  // najem prywatny (PIT-28) osoby z PESEL: identyfikatorem jest PESEL; działalność (PIT-36, PIT-28 firmy) – NIP
  const d = { nip: digits(account?.nip), pesel: digits(account?.pesel), input, incomeShare: 100 }
  const taxId = taxpayerId(d)

  const no = unsupportedAnnual(d)
  if (no) return { ok: false, error: `${no} Złóż to zeznanie w e-Urzędzie Skarbowym (Twój e-PIT).` }
  const missing = missingAnnual(d).map(m =>
    m === 'NIP firmy'
      ? 'PESEL albo NIP (w ustawieniach konta prywatnego)'
      : m === 'PESEL podatnika'
        ? 'poprawny PESEL (w ustawieniach konta prywatnego)'
        : m,
  )
  if (missing.length)
    return { ok: false, error: `Uzupełnij w „Danych do wysyłki do urzędu” i zapisz zeznanie: ${missing.join(', ')}.` }
  const f = input.filing!
  if (opts.auth) {
    const a = opts.auth
    if (
      // dane autoryzujące muszą mieć ten sam identyfikator co zeznanie
      digits(a.id) !== (taxId.pesel ?? taxId.nip) ||
      fold(a.firstName) !== fold(f.firstName) ||
      fold(a.lastName) !== fold(f.lastName) ||
      a.birthDate !== f.birthDate
    )
      return {
        ok: false,
        error:
          'Dane autoryzujące (NIP albo PESEL, imię, nazwisko, data urodzenia) muszą być danymi podatnika z zeznania. Popraw je w oknie albo w zeznaniu.',
      }
  }
  if (opts.env === 'prod') {
    if (!personalProdEnabled())
      return {
        ok: false,
        error:
          'Prawdziwa wysyłka do urzędu z konta prywatnego nie jest jeszcze włączona. Wyślij do środowiska testowego MF.',
      }
    if ((opts.now ?? new Date()).toISOString().slice(0, 10) <= `${input.year}-12-31`)
      return {
        ok: false,
        error: `Rok ${input.year} jeszcze trwa. Zeznanie składa się od 15 lutego do 30 kwietnia ${input.year + 1} r.; do tego czasu możesz wysłać je do środowiska testowego MF.`,
      }
    if (!f.correction) {
      const { data: done, error: e } = await supabase
        .from('mf_submissions')
        .select('id')
        .eq('user_id', ownerId)
        .is('company_id', null)
        .eq('source', PERSONAL_SOURCE)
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
    return { ok: true, decl: buildAnnual(d), id: taxId }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

/** Wynik wysyłki z konta prywatnego → status zeznania w „Moich podatkach”. Środowisko testowe go nie zmienia. */
export async function syncPersonalReturn(supabase: Supa, submissionId: string) {
  const { data: s } = await supabase
    .from('mf_submissions')
    .select('user_id, source, source_id, env, status, reference_number')
    .eq('id', submissionId)
    .maybeSingle()
  if (!s || s.source !== PERSONAL_SOURCE || s.env !== 'prod' || !s.user_id) return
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
  let q = supabase.from('tax_returns').update(row).eq('id', s.source_id).eq('user_id', s.user_id).is('company_id', null)
  if (row.status === 'ready') q = q.eq('status', 'sent')
  if (row.status === 'sent') q = q.neq('status', 'sent')
  const { error } = await q
  if (error) console.error('[zeznanie prywatne] status po wysyłce:', error.message)
}
