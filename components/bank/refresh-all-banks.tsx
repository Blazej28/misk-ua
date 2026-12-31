'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/http/client'

interface Conn {
  id: string
  aspsp_name: string
  status: 'active' | 'expired' | 'error'
  expiring: boolean
  days_left: number | null
  last_sync_at: string | null
}

const dt = (v: string) => new Date(v).toLocaleString(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short' })

/**
 * „Odśwież teraz” obok tytułu Rachunków firmy: pobiera od razu operacje i salda ze WSZYSTKICH połączonych banków.
 * Łączenie, odnawianie zgody i odłączanie banku są w Ustawienia → Integracje → „Bank – rachunki i połączenia”.
 */
export function RefreshAllBanks({ companyId, onChanged }: { companyId: string; onChanged?: () => void }) {
  const [conns, setConns] = useState<Conn[] | null>(null)
  const [busy, setBusy] = useState(false)
  const current = useRef(companyId)
  current.current = companyId

  const load = useCallback(async () => {
    const forCompany = companyId
    try {
      const r = await api<{ configured: boolean; connections: Conn[] }>(
        `/api/enable-banking/connections?company_id=${forCompany}`,
      )
      if (current.current === forCompany) setConns(r.configured ? r.connections : [])
    } catch {
      if (current.current === forCompany) setConns([])
    }
  }, [companyId])

  useEffect(() => {
    setConns(null)
    load()
  }, [load])

  const active = (conns ?? []).filter(c => c.status === 'active')
  const lastSync =
    active
      .map(c => c.last_sync_at)
      .filter((v): v is string => !!v)
      .sort()[0] ?? null
  const attention = (conns ?? []).filter(c => c.status !== 'active' || c.expiring)

  const refresh = async () => {
    const forCompany = companyId
    setBusy(true)
    let added = 0
    let matched = 0
    const errors: string[] = []
    for (const c of active) {
      try {
        const r = await api<{ result: { new: number; matched: number } }>(`/api/enable-banking/connections/${c.id}`, {
          method: 'POST',
        })
        added += r.result.new
        matched += r.result.matched
      } catch (e) {
        errors.push(`${c.aspsp_name}: ${(e as Error).message}`)
      }
    }
    setBusy(false)
    if (errors.length)
      toast.error('Nie udało się odświeżyć części banków', { description: errors.join(' · '), duration: 15000 })
    if (errors.length < active.length)
      toast.success(`Pobrano nowe operacje: ${added}, dopasowane do faktur: ${matched}`)
    if (current.current === forCompany) {
      await load()
      onChanged?.()
    }
  }

  if (conns === null) return null
  if (!conns.length) {
    return (
      <Link
        href="/integrations/bank"
        className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
      >
        Połącz bank, żeby saldo odświeżało się samo
      </Link>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {active.length > 0 && (
        <Button
          size="sm"
          variant="outline"
          className="h-7 rounded-full px-3 text-xs"
          onClick={refresh}
          disabled={busy}
          title="Pobiera od razu operacje i salda ze wszystkich połączonych banków"
        >
          {busy ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          )}{' '}
          Odśwież teraz
        </Button>
      )}
      {lastSync && <span className="text-xs text-muted-foreground">stan na {dt(lastSync)}</span>}
      {attention.length > 0 && (
        <Link
          href="/integrations/bank"
          className="flex items-center gap-1 text-xs text-amber-700 hover:underline dark:text-amber-400"
        >
          <AlertTriangle className="h-3.5 w-3.5" />
          {attention.some(c => c.status !== 'active')
            ? 'Zgoda banku wygasła – odnów'
            : `Zgoda banku wygasa za ${Math.min(...attention.map(c => c.days_left ?? 0))} dni – odnów`}
        </Link>
      )}
    </div>
  )
}
