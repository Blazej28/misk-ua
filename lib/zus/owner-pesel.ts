import type { SupabaseClient } from '@supabase/supabase-js'
import { peselChecksumOk } from '@/lib/hr/pesel'

export type OwnerPeselSource = 'zus' | 'konto_prywatne' | 'zakladanie_firmy'

export type OwnerIdentity = {
  pesel: string | null
  firstName: string | null
  lastName: string | null
  source: OwnerPeselSource | null
}

const okPesel = (v: unknown): string | null => {
  const p = String(v ?? '').replace(/\D/g, '')
  return p.length === 11 && peselChecksumOk(p) ? p : null
}
const txt = (v: unknown): string | null => String(v ?? '').trim() || null

/**
 * PESEL (i imię, nazwisko) właściciela JDG do ZUS: najpierw zapamiętany u klienta (zus_client_settings.owner_pesel –
 * jedno miejsce, wpisywane w oknie KEDU albo w „KPiR i zaliczki PIT” → ustawienia), a gdy go brak –
 * z konta prywatnego właściciela z tym samym NIP albo z wniosku „Załóż firmę” powiązanego z firmą.
 * Konto prywatne liczy się tylko wtedy, gdy jego właściciel jest Właścicielem tej firmy w company_users –
 * sam NIP nie wystarcza (każdy może założyć firmę z cudzym NIP-em, P10).
 * Rejestry (CEIDG, REGON) nie udostępniają PESEL, więc stamtąd go nie pobieramy.
 */
export async function resolveOwnerIdentity(
  supabase: SupabaseClient,
  company: { id: string; nip: string | null },
  savedPesel: string | null | undefined,
): Promise<OwnerIdentity> {
  const saved = okPesel(savedPesel)
  if (saved) return { pesel: saved, firstName: null, lastName: null, source: 'zus' }
  const nip = String(company.nip ?? '').replace(/\D/g, '')
  const { data: ownerRows } =
    nip.length === 10
      ? await supabase.from('company_users').select('user_id').eq('company_id', company.id).eq('role', 'company_owner')
      : { data: [] as unknown[] }
  const ownerIds = [
    ...new Set(((ownerRows ?? []) as { user_id?: string | null }[]).map(r => r.user_id).filter(Boolean)),
  ] as string[]
  const acc = await (ownerIds.length
    ? supabase
        .from('personal_accounts')
        .select('pesel, first_name, last_name')
        .eq('nip', nip)
        .in('user_id', ownerIds)
        .not('pesel', 'is', null)
        .limit(2)
    : Promise.resolve({ data: [] as unknown[] }))
  // jedno konto prywatne z tym NIP – przy kilku nie zgadujemy
  const accounts = ((acc as { data: unknown[] | null }).data ?? []) as {
    pesel?: string | null
    first_name?: string | null
    last_name?: string | null
  }[]
  if (accounts.length === 1) {
    const p = okPesel(accounts[0].pesel)
    if (p)
      return {
        pesel: p,
        firstName: txt(accounts[0].first_name),
        lastName: txt(accounts[0].last_name),
        source: 'konto_prywatne',
      }
  }
  return { pesel: null, firstName: null, lastName: null, source: null }
}

export const OWNER_PESEL_SOURCE_LABEL: Record<OwnerPeselSource, string> = {
  zus: 'zapamiętany u klienta',
  konto_prywatne: 'z konta prywatnego Właściciela firmy (ten sam NIP)',
  zakladanie_firmy: 'z wniosku „Załóż firmę”',
}
