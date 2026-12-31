'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState } from 'react'
import { Download, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { prettyAccount } from '@/lib/bank/accounts'

interface Acc {
  id: string
  name: string | null
  bank_name: string | null
  account_number: string
}

interface Info {
  count: number
  opening: number
  closing: number
  balance_source: 'bank' | 'none' | 'hidden'
  balance_at: string | null
}

type Format = 'mt940' | 'pdf' | 'txt'
const FORMATS: { id: Format; label: string; hint: string }[] = [
  { id: 'mt940', label: 'MT940', hint: 'plik .sta do importu w programie księgowym' },
  { id: 'pdf', label: 'PDF', hint: 'cały wyciąg do wydruku i akt' },
  { id: 'txt', label: 'TXT', hint: 'cały wyciąg jako zwykły tekst' },
]

const selectCls = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'
const money = (v: number) => v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Poprzedni miesiąc (księgowa zwykle księguje miesiąc wstecz) */
function lastMonth() {
  const now = new Date()
  const first = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  const last = new Date(now.getFullYear(), now.getMonth(), 0)
  return { from: iso(first), to: iso(last) }
}

/**
 * „Wyciąg MT940 / PDF / TXT” na Wyciągach bankowych: plik MT940, PDF albo TXT za okres z operacji zapisanych w MiSK
 * (z połączenia z bankiem i z wgranych wyciągów) – do importu w programie księgowym, bez pobierania z banku.
 */
export function Mt940ExportDialog({
  companyId,
  accounts,
  defaultAccountId,
  open,
  onOpenChange,
}: {
  companyId: string
  accounts: Acc[]
  defaultAccountId: string
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const [accountId, setAccountId] = useState(defaultAccountId)
  const [{ from, to }, setRange] = useState(lastMonth)
  const [info, setInfo] = useState<Info | null>(null)
  const [loading, setLoading] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [format, setFormat] = useState<Format>('mt940')

  useEffect(() => {
    if (open) setAccountId(a => (accounts.some(x => x.id === a) ? a : defaultAccountId || accounts[0]?.id || ''))
  }, [open, defaultAccountId, accounts])

  const query = `company_id=${encodeURIComponent(companyId)}&bank_account_id=${encodeURIComponent(accountId)}&from=${from}&to=${to}`
  useEffect(() => {
    if (!open || !accountId || !from || !to || from > to) return setInfo(null)
    let off = false
    setLoading(true)
    fetch(`/api/invoicing/bank/mt940?${query}&info=1`)
      .then(r => (r.ok ? r.json() : null))
      .then(j => !off && setInfo(j))
      .catch(() => !off && setInfo(null))
      .finally(() => !off && setLoading(false))
    return () => {
      off = true
    }
  }, [open, query, accountId, from, to])

  const setMonth = (ym: string) => {
    if (!/^\d{4}-\d{2}$/.test(ym)) return
    const [y, m] = ym.split('-').map(Number)
    setRange({ from: `${ym}-01`, to: iso(new Date(y, m, 0)) })
  }

  const download = async () => {
    setDownloading(true)
    try {
      const r = await fetch(`/api/invoicing/bank/mt940?${query}&format=${format}`)
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? 'Nie udało się przygotować pliku')
      const blob = await r.blob()
      const name =
        /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') ?? '')?.[1] ??
        `wyciag-${from}-${to}.${format === 'mt940' ? 'sta' : format}`
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = name
      a.click()
      URL.revokeObjectURL(a.href)
      toast.success(`Pobrano wyciąg ${FORMATS.find(f => f.id === format)?.label}: ${name}`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setDownloading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Pobierz wyciąg</DialogTitle>
          <DialogDescription>
            Wyciąg z operacji, które są w MiSK (z połączenia z bankiem i z wgranych wyciągów), bez logowania do banku:
            MT940 do importu w programie księgowym albo cały wyciąg w PDF lub TXT.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="space-y-1">
            <Label>Rachunek</Label>
            <select
              aria-label="Rachunek"
              className={selectCls}
              value={accountId}
              onChange={e => setAccountId(e.target.value)}
            >
              {accounts.map(a => (
                <option key={a.id} value={a.id}>
                  {(a.name || a.bank_name || 'Rachunek') + ' · ' + prettyAccount(a.account_number)}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label>Format</Label>
            <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Format">
              {FORMATS.map(f => (
                <button
                  key={f.id}
                  type="button"
                  role="radio"
                  aria-checked={format === f.id}
                  onClick={() => setFormat(f.id)}
                  className={`rounded-md border px-2 py-1.5 text-sm font-medium transition-colors ${
                    format === f.id ? 'border-primary bg-primary/10 text-primary' : 'hover:bg-muted'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{FORMATS.find(f => f.id === format)?.hint}</p>
          </div>
          <div className="space-y-1">
            <Label>Miesiąc</Label>
            <Input
              aria-label="Miesiąc"
              type="month"
              value={from.slice(0, 7) === to.slice(0, 7) ? from.slice(0, 7) : ''}
              onChange={e => setMonth(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label>Od</Label>
              <Input
                aria-label="Od"
                type="date"
                value={from}
                onChange={e => e.target.value && setRange(r => ({ ...r, from: e.target.value }))}
              />
            </div>
            <div className="space-y-1">
              <Label>Do</Label>
              <Input
                aria-label="Do"
                type="date"
                value={to}
                onChange={e => e.target.value && setRange(r => ({ ...r, to: e.target.value }))}
              />
            </div>
          </div>
          <div className="rounded-md border p-3 text-sm">
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : info ? (
              <div className="space-y-1">
                <p>
                  Operacji: <b>{info.count}</b>
                </p>
                {info.balance_source !== 'hidden' && (
                  <p>
                    Saldo początkowe: <b>{money(info.opening)}</b> · końcowe: <b>{money(info.closing)}</b>
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  {info.balance_source === 'hidden'
                    ? format === 'mt940'
                      ? 'Nie masz uprawnienia „Stan konta”, więc salda w pliku to 0,00 (operacje są pełne).'
                      : 'Nie masz uprawnienia „Stan konta”, więc wyciąg jest bez sald (operacje są pełne).'
                    : info.balance_source === 'bank'
                      ? `Salda wyliczone od salda z połączonego banku z ${info.balance_at}.`
                      : format === 'mt940'
                        ? 'Rachunek nie jest połączony z bankiem, więc saldo początkowe w pliku to 0,00 (operacje są pełne).'
                        : 'Rachunek nie jest połączony z bankiem, więc wyciąg jest bez sald (operacje są pełne).'}
                </p>
              </div>
            ) : (
              <p className="text-muted-foreground">Wybierz rachunek i okres.</p>
            )}
          </div>
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Zamknij
          </Button>
          <Button onClick={download} disabled={!accountId || downloading || !info}>
            {downloading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}{' '}
            Pobierz {FORMATS.find(f => f.id === format)?.label}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
