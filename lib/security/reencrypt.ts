import { createClient as createRawClient } from '@supabase/supabase-js'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { PII_COLUMNS, PII_PREFIX, openPii, piiIsCurrent, sealPii } from '@/lib/security/pii-at-rest'
import { DATA_KEY_ENV, type Sealer } from '@/lib/security/data-key'
import { mailSealer } from '@/lib/mail/secret'
import { ksefCredentialSealer } from '@/lib/ksef/credentials'
import { ksefTokenSealer } from '@/lib/ksef/token-at-rest'
import { shopSealer } from '@/lib/ecommerce/secret'
import { clientCommSealer } from '@/lib/client-comm/secret'
import { totpSealer } from '@/lib/auth/totp'

/**
 * Przeszyfrowanie danych w bazie bieżącym kluczem (MISK_DATA_KEY) – /nimda/klucze-szyfrowania.
 * Po przeszyfrowaniu wszystkich wierszy można bezpiecznie zmienić SESSION_SECRET / klucz Supabase.
 * Wartości nigdy nie są zwracane ani logowane – tylko liczby.
 */

interface Target {
  table: string
  pk: string
  column: string
  sealer: Sealer
  prefix: string
  /** Wartość bez prefiksu to stary jawny zapis – zaszyfruj ją (tokeny sesji KSeF). */
  sealPlain?: boolean
}

const T = (table: string, column: string, sealer: Sealer, extra: Partial<Target> = {}): Target => ({ table, pk: 'id', column, sealer, prefix: 'v1.', ...extra })

export const REENCRYPT_TARGETS: Target[] = [
  T('ksef_credentials', 'encrypted', ksefCredentialSealer),
  T('ksef_integrations', 'access_token', ksefTokenSealer, { prefix: 'kt1.', sealPlain: true }),
  T('ksef_integrations', 'refresh_token', ksefTokenSealer, { prefix: 'kt1.', sealPlain: true }),
  T('mail_accounts', 'secret_sealed', mailSealer),
  T('mail_accounts', 'access_sealed', mailSealer),
  T('calendar_connections', 'secret_sealed', mailSealer),
  T('calendar_connections', 'access_sealed', mailSealer),
  T('shop_connections', 'access_token_enc', shopSealer),
  T('shop_connections', 'refresh_token_enc', shopSealer),
  T('shop_connections', 'client_secret_enc', shopSealer),
  T('customer_comm_channels', 'secret_sealed', clientCommSealer),
  T('users', 'totp_secret_enc', totpSealer),
  T('users', 'totp_pending_enc', totpSealer),
]

export interface ColumnReport {
  table: string
  column: string
  total: number
  current: number
  old: number
  plain: number
  unreadable: number
  updated: number
  missing?: boolean
}

export function dataKeyConfigured(): boolean {
  return !!process.env[DATA_KEY_ENV]?.trim()
}

/** Sprawdza (apply=false) albo przeszyfrowuje (apply=true) wszystkie znane kolumny. */
export async function reencryptAll(apply: boolean): Promise<ColumnReport[]> {
  const supabase = createServiceRoleClient()
  const out: ColumnReport[] = []
  for (const t of REENCRYPT_TARGETS) {
    const rep: ColumnReport = { table: t.table, column: t.column, total: 0, current: 0, old: 0, plain: 0, unreadable: 0, updated: 0 }
    const { data, error } = await supabase.from(t.table).select(`${t.pk}, ${t.column}`).not(t.column, 'is', null).limit(5000)
    if (error) {
      out.push({ ...rep, missing: true })
      continue
    }
    for (const row of (data ?? []) as unknown as Record<string, string | null>[]) {
      const v = row[t.column]
      if (!v) continue
      rep.total++
      let plain: string | null = null
      if (!v.startsWith(t.prefix)) {
        if (!t.sealPlain) {
          rep.unreadable++
          continue
        }
        rep.plain++
        plain = v
      } else if (t.sealer.isCurrent(v)) {
        rep.current++
        continue
      } else {
        try {
          plain = t.sealer.open(v)
          rep.old++
        } catch {
          rep.unreadable++
          continue
        }
      }
      if (apply && plain !== null) {
        const { error: upErr } = await supabase.from(t.table).update({ [t.column]: t.sealer.seal(plain) }).eq(t.pk, row[t.pk] as string)
        if (!upErr) rep.updated++
      }
    }
    out.push(rep)
  }
  out.push(...(await reencryptPii(apply)))
  return out
}

/** Klient bez warstwy PII (widzi wartości tak, jak leżą w bazie) – tylko do przeszyfrowania. */
function rawClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
  return createRawClient(url, key, { auth: { persistSession: false } })
}

/** PESEL i podobne (lib/security/pii-at-rest.ts): jawne → zaszyfrowane, starym kluczem → bieżącym. */
async function reencryptPii(apply: boolean): Promise<ColumnReport[]> {
  const db = rawClient()
  const out: ColumnReport[] = []
  const PK: Record<string, string> = { personal_accounts: 'user_id', zus_client_settings: 'company_id' }
  for (const [table, cols] of Object.entries(PII_COLUMNS)) {
    const pk = PK[table] ?? 'id'
    for (const column of cols) {
      const rep: ColumnReport = { table, column, total: 0, current: 0, old: 0, plain: 0, unreadable: 0, updated: 0 }
      const { data, error } = await db.from(table).select(`${pk}, ${column}`).not(column, 'is', null).neq(column, '').limit(10000)
      if (error) {
        out.push({ ...rep, missing: true })
        continue
      }
      for (const row of (data ?? []) as unknown as Record<string, string | null>[]) {
        const v = row[column]
        if (!v) continue
        rep.total++
        let plain: string
        if (!v.startsWith(PII_PREFIX)) {
          rep.plain++
          plain = v
        } else if (piiIsCurrent(v)) {
          rep.current++
          continue
        } else {
          const o = openPii(v)
          if (o === v) {
            rep.unreadable++
            continue
          }
          rep.old++
          plain = o
        }
        if (apply) {
          const { error: upErr } = await db.from(table).update({ [column]: sealPii(plain) }).eq(pk, row[pk] as string)
          if (!upErr) rep.updated++
        }
      }
      out.push(rep)
    }
  }
  return out
}
