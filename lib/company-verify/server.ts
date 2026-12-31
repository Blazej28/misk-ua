import { createServiceRoleClient } from '@/lib/supabase/server'
import { checkWhitelist } from '@/lib/bank/whitelist'
import { CV_T } from './texts'
import { digits, holderMatchesCompany, needsVerification, type VerifyMethod } from './core'

/**
 * Potwierdzenie właściciela firmy (NIP) – patrz lib/company-verify/core.ts.
 * Kolumny companies.owner_verified_at / owner_verified_method / owner_verified_note (migracja „potwierdzenie-firmy”).
 * Gdy kolumn jeszcze nie ma (przed migracją), każda firma uchodzi za potwierdzoną – nic się nie blokuje.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Supa = any

export interface CompanyVerification {
  verified: boolean
  method: string | null
  verifiedAt: string | null
  note: string | null
}

const COLS = 'id, name, nip, is_demo, owner_verified_at, owner_verified_method, owner_verified_note'

async function loadCompany(db: Supa, companyId: string) {
  const { data, error } = await db.from('companies').select(COLS).eq('id', companyId).maybeSingle()
  if (error) return { missingColumns: /owner_verified/.test(error.message ?? ''), row: null }
  return { missingColumns: false, row: data as Record<string, unknown> | null }
}

export async function companyVerification(companyId: string): Promise<CompanyVerification> {
  const { missingColumns, row } = await loadCompany(createServiceRoleClient(), companyId)
  if (missingColumns || !row) return { verified: true, method: null, verifiedAt: null, note: null }
  const verified = !needsVerification(row as never)
  return {
    verified,
    method: (row.owner_verified_method as string | null) ?? (row.is_demo ? 'demo' : null),
    verifiedAt: (row.owner_verified_at as string | null) ?? null,
    note: (row.owner_verified_note as string | null) ?? null,
  }
}

/** true = firma ma NIP i nie jest potwierdzona (np. jej faktury nie idą same do innych firm MiSK). */
export async function companyUnverified(companyId: string): Promise<boolean> {
  return !(await companyVerification(companyId)).verified
}

/**
 * Miękkie blokady niepotwierdzonej firmy: bez wysyłania faktur i wiadomości do kontrahentów
 * w imieniu firmy i bez zapraszania osób. Zwraca komunikat dla użytkownika albo null (wolno). Firmy sprzed
 * potwierdzania ('legacy'), demo i firmy bez NIP-u działają bez zmian. Superadmin (obsługa MiSK) nie jest blokowany.
 */
export async function unverifiedBlock(
  companyId: string,
  what: 'send' | 'invite',
  opts: { isSuperAdmin?: boolean } = {},
): Promise<string | null> {
  if (opts.isSuperAdmin || !CV_T.blocksActions) return null
  try {
    if (!(await companyUnverified(companyId))) return null
  } catch (e) {
    // Błąd odczytu potwierdzenia: nie blokujemy pracy firmy (jak przed migracją 312), ale zostawiamy ślad
    console.error('[company-verify] blokada:', companyId, (e as Error).message)
    return null
  }
  return what === 'send' ? CV_T.blockedSend : CV_T.blockedInvite
}

export async function markCompanyVerified(companyId: string, method: VerifyMethod, note?: string | null) {
  const { error } = await createServiceRoleClient()
    .from('companies')
    .update({
      owner_verified_at: new Date().toISOString(),
      owner_verified_method: method,
      owner_verified_note: note ?? null,
    })
    .eq('id', companyId)
    .is('owner_verified_at', null)
  if (error) throw new Error(error.message)
}

/** Szuka dowodu i zapisuje potwierdzenie. Zwraca metodę albo null (brak dowodu). Nie rzuca. */
export async function verifyCompanyNow(companyId: string): Promise<VerifyMethod | null> {
  try {
    const db = createServiceRoleClient()
    const { missingColumns, row } = await loadCompany(db, companyId)
    if (missingColumns || !row) return null
    if (!needsVerification(row as never)) return (row.owner_verified_method as VerifyMethod) ?? 'legacy'
    const nip = digits(row.nip as string)

    // 1. KSeF (PL): połączenie dla tego samego NIP-u – KSeF wpuszcza tylko z uprawnieniem tej firmy
    if (CV_T.ksefAvailable) {
      const { data: ks } = await db
        .from('ksef_integrations')
        .select('nip, connection_status, last_verified_at')
        .eq('company_id', companyId)
        .in('connection_status', ['connected', 'permissions_granted'])
        .limit(5)
      const hit = ((ks ?? []) as { nip: string | null; last_verified_at: string | null }[]).find(
        k => digits(k.nip) === nip && !!k.last_verified_at,
      )
      // albo zapisany token/certyfikat, który KSeF przyjął w kontekście tego NIP-u
      const { data: cr } = hit
        ? { data: null }
        : await db
            .from('ksef_credentials')
            .select('nip, can_read, can_write')
            .eq('company_id', companyId)
            .is('revoked_at', null)
            .limit(10)
      const credHit = (
        (cr ?? []) as {
          nip: string | null
          can_read: boolean
          can_write: boolean
        }[]
      ).some(c => digits(c.nip) === nip && (c.can_read || c.can_write))
      if (hit || credHit) {
        await markCompanyVerified(companyId, 'ksef')
        return 'ksef'
      }
    }

    // 2. Rachunki z połączenia z bankiem (Open Banking): posiadacz = ta firma albo rachunek na białej liście VAT
    const { data: accs } = await db
      .from('bank_connection_accounts')
      .select('iban, name')
      .eq('company_id', companyId)
      .limit(30)
    for (const a of (accs ?? []) as { iban: string | null; name: string | null }[]) {
      if (holderMatchesCompany(a.name, row.name as string)) {
        await markCompanyVerified(companyId, 'bank_holder', a.name)
        return 'bank_holder'
      }
    }
    if (CV_T.whitelistAvailable) {
      for (const a of ((accs ?? []) as { iban: string | null }[]).slice(0, 5)) {
        const acc = digits(a.iban).slice(-26)
        if (acc.length !== 26) continue
        const wl = await checkWhitelist(nip, acc)
        if (wl.status === 'ok') {
          await markCompanyVerified(companyId, 'bank_whitelist', wl.requestId)
          return 'bank_whitelist'
        }
      }
    }
    return null
  } catch (e) {
    console.error('[company-verify]', companyId, (e as Error).message)
    return null
  }
}

/** Codzienne sprawdzenie niepotwierdzonych firm (np. bank połączony wczoraj). */
export async function runCompanyVerificationSweep(deadline: number): Promise<{ checked: number; verified: number }> {
  const db = createServiceRoleClient()
  const { data, error } = await db
    .from('companies')
    .select('id')
    .is('owner_verified_at', null)
    .is('deleted_at', null)
    .not('nip', 'is', null)
    .limit(200)
  if (error) return { checked: 0, verified: 0 }
  let checked = 0
  let verified = 0
  for (const c of (data ?? []) as { id: string }[]) {
    if (Date.now() > deadline) break
    checked++
    if (await verifyCompanyNow(c.id)) verified++
  }
  return { checked, verified }
}
