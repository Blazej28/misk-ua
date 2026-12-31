'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, Loader2, RefreshCw, SearchCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/http/client'
import { money } from '@/components/bank/accounts-shared'

interface Conn {
  id: string
  aspsp_name: string
  status: 'active' | 'expired' | 'error'
  accounts: { bank_account_id: string | null; sync_enabled: boolean; last_sync_at: string | null }[]
}

const T = {
  done: (n: number, m: number) => `Pobrano nowe operacje: ${n}, dopasowane do faktur: ${m}`,
  failed: 'Nie udało się odświeżyć rachunku',
  refresh: 'Odśwież teraz',
  title: 'Pobiera od razu saldo i nowe operacje tego rachunku z banku',
  state: 'stan na',
  expired: 'Zgoda banku wygasła – odnów',
  locale: APP_LOCALE,
  verify: 'Zweryfikuj z bankiem',
  verifyTitle: 'Sprawdza operacje tego rachunku z ostatnich 3 miesięcy i dopisuje brakujące',
  verifyFailed: 'Nie udało się zweryfikować rachunku',
  agrees: 'Saldo zgadza się z bankiem',
  found: (n: number) => `Dopisane brakujące operacje: ${n}`,
  nothing: 'Bank nie pokazuje brakującej operacji',
  nothingWhy: (from: string | null) =>
    `${from ? `Sprawdzono od ${day(from)}. ` : ''}Jeśli przelew był dziś albo wczoraj, bank zmienił już saldo, a operację udostępnia zwykle w ciągu kilku godzin – MiSK pobierze ją sama. Starszą różnicę wyjaśni wgranie wyciągu z banku.`,
}

interface VerifyResult {
  new: number
  diff: number | null
  checked_from: string | null
  warnings: string[]
  found: { date: string; amount: number; currency: string; name: string | null }[]
}

const day = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`
const dt = (v: string) => new Date(v).toLocaleString(T.locale, { dateStyle: 'short', timeStyle: 'short' })

/** Połączenie z bankiem, które pobiera ten rachunek, i „Odśwież teraz” tylko dla niego. */
export function useAccountRefresh(companyId: string | undefined, bankAccountId: string, onChanged?: () => void) {
  const [conn, setConn] = useState<Conn | null>(null)
  const [busy, setBusy] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const current = useRef(companyId)
  current.current = companyId

  const load = useCallback(async () => {
    const forCompany = companyId
    if (!forCompany) return
    try {
      const r = await api<{ configured: boolean; connections: Conn[] }>(
        `/api/enable-banking/connections?company_id=${forCompany}`,
      )
      const all = r.configured ? r.connections : []
      const mine = all.filter(c => c.accounts?.some(a => a.bank_account_id === bankAccountId && a.sync_enabled))
      if (current.current === forCompany) setConn(mine.find(c => c.status === 'active') ?? mine[0] ?? null)
    } catch {
      if (current.current === forCompany) setConn(null)
    }
  }, [companyId, bankAccountId])

  useEffect(() => {
    setConn(null)
    load()
  }, [load])

  const refresh = async () => {
    if (!conn || conn.status !== 'active') return
    const forCompany = companyId
    setBusy(true)
    try {
      const r = await api<{ result: { new: number; matched: number; warnings?: string[] } }>(
        `/api/enable-banking/connections/${conn.id}?account=${encodeURIComponent(bankAccountId)}`,
        { method: 'POST' },
      )
      toast.success(T.done(r.result.new, r.result.matched))
      const w = r.result.warnings ?? []
      if (w.length) toast.warning(w.join(' · '), { duration: 15000 })
    } catch (e) {
      toast.error(T.failed, { description: (e as Error).message, duration: 15000 })
    } finally {
      setBusy(false)
    }
    if (current.current === forCompany) {
      await load()
      onChanged?.()
    }
  }

  /** „Zweryfikuj z bankiem”: operacje z ok. 3 miesięcy jeszcze raz, brakujące są dopisywane */
  const verify = async () => {
    if (!conn || conn.status !== 'active') return
    const forCompany = companyId
    setVerifying(true)
    try {
      const { result: r } = await api<{ result: VerifyResult }>(
        `/api/enable-banking/connections/${conn.id}?account=${encodeURIComponent(bankAccountId)}&verify=1`,
        { method: 'POST' },
      )
      const list = r.found.slice(0, 5).map(f => `${day(f.date)} ${money(f.amount, f.currency)} ${f.name ?? ''}`.trim())
      const ok = r.diff !== null && Math.abs(r.diff) < 0.005
      const description = list.join(' · ') || undefined
      if (ok) toast.success(r.new ? `${T.agrees}. ${T.found(r.new)}` : T.agrees, { description, duration: 15000 })
      else if (r.new)
        toast.warning(T.found(r.new), { description: [...list, ...r.warnings].join(' · '), duration: 20000 })
      else if (r.diff === null)
        toast.error(T.verifyFailed, { description: r.warnings.join(' · ') || undefined, duration: 15000 })
      else toast.warning(T.nothing, { description: T.nothingWhy(r.checked_from), duration: 20000 })
    } catch (e) {
      toast.error(T.verifyFailed, { description: (e as Error).message, duration: 15000 })
    } finally {
      setVerifying(false)
    }
    if (current.current === forCompany) {
      await load()
      onChanged?.()
    }
  }

  const lastSync = conn?.accounts.find(a => a.bank_account_id === bankAccountId)?.last_sync_at ?? null
  return { conn, busy, refresh, verifying, verify, lastSync }
}

/** Przycisk „Odśwież teraz” jednego rachunku (pusty, gdy rachunek nie jest połączony z bankiem). */
export function AccountRefreshButton({
  r,
  compact,
  showState,
}: {
  r: ReturnType<typeof useAccountRefresh>
  compact?: boolean
  showState?: boolean
}) {
  if (!r.conn) return null
  if (r.conn.status !== 'active') {
    return (
      <Link
        href="/integrations/bank"
        className="inline-flex items-center gap-1 text-xs text-amber-700 hover:underline dark:text-amber-400"
      >
        <AlertTriangle className="h-3.5 w-3.5" /> {T.expired}
      </Link>
    )
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        variant="outline"
        className={compact ? 'h-7 border-red-300 bg-white px-2.5 text-xs text-red-800 hover:bg-red-100' : undefined}
        onClick={r.refresh}
        disabled={r.busy || r.verifying}
        title={T.title}
      >
        {r.busy ? (
          <Loader2 className={compact ? 'mr-1.5 h-3.5 w-3.5 animate-spin' : 'mr-2 h-4 w-4 animate-spin'} />
        ) : (
          <RefreshCw className={compact ? 'mr-1.5 h-3.5 w-3.5' : 'mr-2 h-4 w-4'} />
        )}
        {T.refresh}
      </Button>
      {showState && r.lastSync && (
        <span className="text-xs text-muted-foreground">
          {T.state} {dt(r.lastSync)}
        </span>
      )}
    </span>
  )
}

/** Przycisk „Zweryfikuj z bankiem” przy niezgodnym saldzie (pusty, gdy rachunek nie ma aktywnego połączenia z bankiem). */
export function AccountVerifyButton({ r }: { r: ReturnType<typeof useAccountRefresh> }) {
  if (r.conn?.status !== 'active') return null
  return (
    <Button
      size="sm"
      variant="outline"
      className="h-7 border-red-300 bg-white px-2.5 text-xs text-red-800 hover:bg-red-100"
      onClick={r.verify}
      disabled={r.busy || r.verifying}
      title={T.verifyTitle}
    >
      {r.verifying ? (
        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
      ) : (
        <SearchCheck className="mr-1.5 h-3.5 w-3.5" />
      )}
      {T.verify}
    </Button>
  )
}

/** To samo na kafelku Rachunków firmy (sam szuka połączenia tego rachunku). */
export function VerifyAccount(p: { companyId: string; bankAccountId: string; onChanged?: () => void }) {
  return <AccountVerifyButton r={useAccountRefresh(p.companyId, p.bankAccountId, p.onChanged)} />
}
