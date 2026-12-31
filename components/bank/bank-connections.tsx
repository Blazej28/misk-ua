'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { AlertTriangle, History, Landmark, Link2, Loader2, RefreshCw, Unplug } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/http/client'
import { InfoTip } from '@/components/personal/info-tip'
import { prettyAccount } from '@/lib/bank/accounts'
import { EB_COUNTRIES } from '@/lib/enable-banking/countries'

interface ConnAccount {
  id: string
  iban: string | null
  name: string | null
  currency: string | null
  balance_amount: number | null
  balance_currency: string | null
  balance_at: string | null
  last_sync_at: string | null
  sync_enabled: boolean
}
interface Connection {
  id: string
  aspsp_name: string
  aspsp_country: string
  psu_type?: 'business' | 'personal' | null
  environment: 'sandbox' | 'production'
  status: 'active' | 'expired' | 'error'
  valid_until: string | null
  days_left: number | null
  expiring: boolean
  last_sync_at: string | null
  last_sync_status: string | null
  last_error: string | null
  accounts: ConnAccount[]
}
interface Bank {
  name: string
  country: string
  logo: string | null
  beta: boolean
}

const selectCls = 'h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'
const dt = (v: string | null) =>
  v ? new Date(v).toLocaleString(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short' }) : '—'
const money = (v: number, c = 'UAH') =>
  `${Number(v).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c}`

/**
 * „Połączenia z bankiem” w Ustawienia → Integracje → Bank (/integrations/bank): wybór kraju i banku (lista z Enable Banking), autoryzacja w banku,
 * salda, data ostatniej synchronizacji, wygasająca zgoda, „Odśwież teraz”, „Odnów zgodę”, „Odłącz”.
 */
export function BankConnections({ companyId, onChanged }: { companyId: string; onChanged?: () => void }) {
  const sp = useSearchParams()
  const [conns, setConns] = useState<Connection[] | null>(null)
  const [configured, setConfigured] = useState(true)
  // Łączy, odnawia i odłącza tylko właściciel / administrator firmy; księgowa widzi połączenia i „Odśwież teraz”
  const [canManage, setCanManage] = useState(false)
  // Uprawnienie „Stan konta” (Dostępy firmy): bez niego salda są ukryte
  const [canSeeBalance, setCanSeeBalance] = useState(true)
  const [env, setEnv] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [country, setCountry] = useState(EB_COUNTRIES[0].code)
  const [psuType, setPsuType] = useState<'business' | 'personal'>('business')
  const [banks, setBanks] = useState<Bank[] | null>(null)
  const [bank, setBank] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  // Firma widoczna teraz: odpowiedź dla innej firmy (użytkownik przełączył firmę w trakcie pobierania) jest pomijana,
  // żeby na ekranie nowej firmy nie pokazały się rachunki i połączenia poprzedniej.
  const current = useRef(companyId)
  current.current = companyId
  const timers = useRef<number[]>([])
  useEffect(() => {
    setConns(null)
    setLoadError(null)
    return () => {
      for (const t of timers.current) window.clearTimeout(t)
      timers.current = []
    }
  }, [companyId])

  const load = useCallback(async () => {
    const forCompany = companyId
    try {
      const r = await api<{
        configured: boolean
        can_manage?: boolean
        can_see_balance?: boolean
        environment: string | null
        connections: Connection[]
        error?: string
      }>(`/api/enable-banking/connections?company_id=${forCompany}`)
      if (current.current !== forCompany) return
      setConns(r.connections)
      setConfigured(r.configured)
      setCanManage(!!r.can_manage)
      setCanSeeBalance(r.can_see_balance !== false)
      setEnv(r.environment)
      setLoadError(r.error ?? null)
    } catch (e) {
      if (current.current !== forCompany) return
      setLoadError((e as Error).message)
      setConns([])
    }
  }, [companyId])

  useEffect(() => {
    load()
  }, [load])

  // Powrót z banku
  useEffect(() => {
    const st = sp.get('bank')
    if (!st) return
    if (st === 'connected' && sp.get('syncing')) {
      toast.success(`Połączono z bankiem: ${sp.get('accounts') ?? 0} rach.`, {
        description:
          'Operacje pobierają się w tle. Przy długiej historii trwa to do kilku minut, lista odświeży się sama.',
        duration: 15000,
      })
      // pierwsze pobranie idzie w tle: odśwież listę kilka razy
      for (const ms of [20000, 60000, 120000, 240000]) timers.current.push(window.setTimeout(() => void load(), ms))
    } else if (st === 'connected')
      toast.success(`Połączono z bankiem: ${sp.get('accounts') ?? 0} rach., nowych operacji: ${sp.get('new') ?? 0}`, {
        description: sp.get('message') ?? undefined,
        duration: 12000,
      })
    else
      toast.error('Nie udało się połączyć z bankiem', { description: sp.get('message') ?? undefined, duration: 15000 })
    window.history.replaceState(null, '', window.location.pathname)
  }, [sp, load])

  useEffect(() => {
    if (!configured || !canManage) return
    setBanks(null)
    setBank('')
    api<{ banks: Bank[]; error?: string }>(
      `/api/enable-banking/banks?company_id=${companyId}&country=${country}&psu_type=${psuType}`,
    )
      .then(r => setBanks(r.banks))
      .catch(e => {
        setBanks([])
        toast.error((e as Error).message)
      })
  }, [companyId, country, psuType, configured, canManage])

  const bankOptions = useMemo(
    () => (banks ?? []).map(b => ({ value: b.name, label: b.beta ? `${b.name} (beta)` : b.name })),
    [banks],
  )

  const connect = async (bankName: string, ctry: string, psu: 'business' | 'personal', reconnectOf?: string) => {
    setBusy(reconnectOf ?? 'new')
    try {
      const r = await api<{ url: string }>('/api/enable-banking/connect', {
        method: 'POST',
        body: JSON.stringify({
          company_id: companyId,
          country: ctry,
          bank: bankName,
          psu_type: psu,
          reconnect_of: reconnectOf,
        }),
      })
      window.location.href = r.url
    } catch (e) {
      toast.error((e as Error).message)
      setBusy(null)
    }
  }

  const sync = async (c: Connection) => {
    const forCompany = companyId
    setBusy(c.id)
    try {
      const r = await api<{ result: { new: number; duplicates: number; matched: number; warnings: string[] } }>(
        `/api/enable-banking/connections/${c.id}`,
        { method: 'POST' },
      )
      toast.success(`Pobrano nowe operacje: ${r.result.new}, dopasowane do faktur: ${r.result.matched}`, {
        description: r.result.warnings[0],
      })
      // Operacje zapisują się zawsze w firmie połączenia; ekran odświeżamy tylko, gdy nadal jest na niej otwarty
      if (current.current === forCompany) {
        await load()
        onChanged?.()
      }
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const remove = async (c: Connection) => {
    if (
      !window.confirm(
        `Odłączyć ${c.aspsp_name}? Zgoda w banku zostanie cofnięta. Pobrane operacje zostają w wyciągach.`,
      )
    )
      return
    setBusy(c.id)
    try {
      await api(`/api/enable-banking/connections/${c.id}`, { method: 'DELETE' })
      toast.success('Odłączono bank')
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Landmark className="h-4 w-4" /> Połączenia z bankiem
          <InfoTip icon="help" label="Jak to działa?">
            Logujesz się i zatwierdzasz dostęp bezpośrednio w swoim banku (Open Banking PSD2 przez Enable Banking). MiSK
            nie zna loginu ani hasła i ma dostęp tylko do odczytu: salda i historii operacji. Operacje trafiają do
            Wyciągów bankowych bez duplikatów i są dopasowywane do faktur. To historia transakcji z banku, nie oficjalny
            wyciąg bankowy. Zgoda wygasa najpóźniej po 180 dniach, potem trzeba ją odnowić.
          </InfoTip>
          {env === 'sandbox' && <Badge variant="outline">środowisko testowe</Badge>}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {loadError && <p className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm">{loadError}</p>}
        {!configured && (
          <p className="text-sm text-muted-foreground">
            Połączenie z bankiem nie jest jeszcze włączone na serwerze. Do tego czasu wgrywaj wyciągi z plików.
          </p>
        )}

        {conns === null ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          conns.map(c => (
            <div key={c.id} className="space-y-2 rounded-md border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{c.aspsp_name}</span>
                {c.status === 'active' && !c.expiring && <Badge variant="secondary">aktywne</Badge>}
                {c.status === 'active' && c.expiring && (
                  <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-400">
                    <AlertTriangle className="mr-1 h-3 w-3" /> zgoda wygasa za {c.days_left} dni
                  </Badge>
                )}
                {c.status === 'expired' && <Badge variant="destructive">zgoda wygasła</Badge>}
                {c.status === 'error' && <Badge variant="destructive">błąd</Badge>}
                <span className="text-xs text-muted-foreground">
                  Ostatnia synchronizacja: {dt(c.last_sync_at)} · zgoda do{' '}
                  {c.valid_until ? new Date(c.valid_until).toLocaleDateString(APP_LOCALE) : '—'}
                </span>
                <div className="ml-auto flex flex-wrap gap-2">
                  {c.status === 'active' && (
                    <Button size="sm" variant="outline" onClick={() => sync(c)} disabled={!!busy}>
                      {busy === c.id ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <RefreshCw className="mr-2 h-4 w-4" />
                      )}{' '}
                      Odśwież teraz
                    </Button>
                  )}
                  {canManage && c.status === 'active' && !c.expiring && (
                    <Button
                      size="sm"
                      variant="outline"
                      title="Ponowne logowanie w banku: zaraz po zgodzie MiSK pobiera całą historię, jaką udostępnia bank (bez dubli z istniejącymi operacjami)"
                      onClick={() =>
                        connect(
                          c.aspsp_name,
                          c.aspsp_country,
                          c.psu_type === 'personal' ? 'personal' : 'business',
                          c.id,
                        )
                      }
                      disabled={!!busy}
                    >
                      <History className="mr-2 h-4 w-4" /> Pobierz pełną historię
                    </Button>
                  )}
                  {canManage && (c.status !== 'active' || c.expiring) && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        connect(
                          c.aspsp_name,
                          c.aspsp_country,
                          c.psu_type === 'personal' ? 'personal' : 'business',
                          c.id,
                        )
                      }
                      disabled={!!busy}
                    >
                      <Link2 className="mr-2 h-4 w-4" /> Odnów zgodę
                    </Button>
                  )}
                  {canManage && (
                    <Button size="sm" variant="ghost" onClick={() => remove(c)} disabled={!!busy}>
                      <Unplug className="mr-2 h-4 w-4" /> Odłącz
                    </Button>
                  )}
                </div>
              </div>
              {c.last_error && <p className="text-xs text-amber-700 dark:text-amber-400">{c.last_error}</p>}
              <ul className="space-y-1 text-sm">
                {c.accounts.map(a => (
                  <li key={a.id} className="flex flex-wrap justify-between gap-2">
                    <span>
                      {a.name ? `${a.name} · ` : ''}
                      {a.iban ? prettyAccount(a.iban) : 'rachunek bez numeru IBAN'}
                    </span>
                    <span className="font-medium tabular-nums">
                      {!canSeeBalance ? (
                        <span
                          className="text-xs font-normal text-muted-foreground"
                          title="Salda widzi Właściciel i osoby z uprawnieniem „Stan konta” (Ustawienia → Dostępy firmy)"
                        >
                          saldo ukryte
                        </span>
                      ) : a.balance_amount != null ? (
                        money(a.balance_amount, a.balance_currency ?? a.currency ?? 'UAH')
                      ) : (
                        'saldo niedostępne'
                      )}
                      {a.balance_at && (
                        <span className="ml-2 text-xs font-normal text-muted-foreground">na {dt(a.balance_at)}</span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}

        {configured && !canManage && conns && (
          <p className="text-xs text-muted-foreground">
            {conns.length
              ? 'Bank łączy, odnawia zgodę i odłącza właściciel albo administrator firmy.'
              : 'Bank nie jest jeszcze połączony. Połączyć go może właściciel albo administrator firmy.'}
          </p>
        )}
        {configured && canManage && (
          <div className="grid gap-3 md:grid-cols-[1fr_1fr_2fr_auto] md:items-end">
            <div className="space-y-1">
              <Label htmlFor="eb-country">Kraj banku</Label>
              <select
                id="eb-country"
                className={`${selectCls} w-full`}
                value={country}
                onChange={e => setCountry(e.target.value)}
              >
                {EB_COUNTRIES.map(c => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="eb-psu">Rodzaj bankowości</Label>
              <select
                id="eb-psu"
                className={`${selectCls} w-full`}
                value={psuType}
                onChange={e => setPsuType(e.target.value === 'personal' ? 'personal' : 'business')}
                title="Wybierz „Osobista / JDG”, gdy rachunki firmy masz w zwykłej bankowości (logujesz się tym samym loginem co do konta prywatnego)."
              >
                <option value="business">Firmowa (np. iPKO biznes)</option>
                <option value="personal">Osobista / JDG (np. iPKO)</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label>Bank</Label>
              <SearchableSelect
                aria-label="Bank"
                className="w-full"
                options={bankOptions}
                value={bank}
                onChange={v => setBank(v)}
                disabled={!banks || !banks.length}
                placeholder={banks === null ? 'Wczytuję listę banków…' : banks.length ? 'Wybierz bank' : 'Brak banków'}
                searchPlaceholder="Szukaj banku…"
                emptyText="Nie znaleziono banku"
              />
            </div>
            <Button onClick={() => connect(bank, country, psuType)} disabled={!bank || !!busy}>
              {busy === 'new' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Link2 className="mr-2 h-4 w-4" />}{' '}
              Połącz z bankiem
            </Button>
          </div>
        )}
        {configured && (
          <p className="text-xs text-muted-foreground">
            Rachunku VAT (podzielona płatność) nie da się połączyć z bankiem: nie jest rachunkiem płatniczym w
            rozumieniu PSD2, więc banki nie udostępniają go przez Open Banking i nie ma go na liście rachunków do wyboru
            w banku. Operacje z rachunku VAT wgrywaj z pliku wyciągu. Planowana dyrektywa PSD3 prawdopodobnie rozszerzy
            dostęp o inne rachunki firmowe.
          </p>
        )}
      </CardContent>
    </Card>
  )
}
