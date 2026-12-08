'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { OC_HOME_CURRENCY } from '@/lib/office-commission/texts'
import { MissingOfficeInvoices } from './missing-invoices'

interface Settings {
  enabled: boolean
  pct: number
  startDate: string
  vatRate: string
}
interface Office {
  companyId: string
  name: string
  nip: string | null
  enabled: boolean
  pct: number | null
  clients: number
  month: number
  total: number
}
interface Row {
  id: string
  createdAt: string
  office: string
  client: string | null
  sourceNumber: string | null
  reason: string
  baseNet: number
  pct: number
  amount: number
  currency: string
  invoice: { number: string | null; kind: string; status: string } | null
  invoiceId: string | null
  status: string
  error: string | null
}

const money = (n: number, c = OC_HOME_CURRENCY) => new Intl.NumberFormat('pl-PL', { style: 'currency', currency: c }).format(n || 0)
const STATUS: Record<string, string> = { issued: 'Wystawiona', draft: 'Szkic', error: 'Błąd', pending: 'W toku', skipped: 'Bez zmiany' }

/** Panel superadmina → „Prowizja od biur”: MiSK zatrzymuje % od faktur biur dla obsługiwanych klientów. */
export default function NimdaOfficeCommissionPage() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [offices, setOffices] = useState<Office[]>([])
  const [rows, setRows] = useState<Row[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [nip, setNip] = useState('')

  const load = useCallback(async () => {
    setError(null)
    try {
      const r = await fetch('/api/nimda/prowizja-biur', { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok) throw new Error(d?.error || 'Błąd')
      setSettings(d.settings)
      setOffices(d.offices)
      setRows(d.commissions)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const call = async (method: string, body?: unknown, ok = 'Zapisano') => {
    setBusy(true)
    const r = await fetch('/api/nimda/prowizja-biur', { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    const d = await r.json().catch(() => ({}))
    setBusy(false)
    if (!r.ok) {
      toast.error(d?.error || 'Nie udało się zapisać')
      return false
    }
    toast.success(method === 'POST' ? `Przeliczono: ${d.processed ?? 0} faktur, ${d.cancelled ?? 0} anulowań` : ok)
    void load()
    return true
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link href="/nimda">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-xl font-semibold text-white">Prowizja od biur</h1>
            <p className="text-sm text-zinc-400">
              Od każdej faktury, którą biuro wystawi klientowi obsługiwanemu w MiSK, MiSK zatrzymuje procent netto i od razu wystawia biuru fakturę prowizyjną
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void call('POST')}>
          <RefreshCw className="mr-1 h-4 w-4" /> Przelicz teraz
        </Button>
      </div>

      {error && <p className="text-sm text-red-400">{error}</p>}

      {settings ? (
        <div className="rounded-lg border border-zinc-800 p-4">
          <p className="mb-3 font-medium text-white">Ustawienia ogólne</p>
          <div className="grid gap-3 sm:grid-cols-4">
            <label className="space-y-1 text-sm text-zinc-300">
              Prowizja (% netto)
              <Input type="number" step="0.1" value={settings.pct} onChange={e => setSettings({ ...settings, pct: Number(e.target.value) })} />
            </label>
            <label className="space-y-1 text-sm text-zinc-300">
              Faktury biur od
              <Input type="date" value={settings.startDate} onChange={e => setSettings({ ...settings, startDate: e.target.value })} />
            </label>
            <label className="space-y-1 text-sm text-zinc-300">
              Stawka VAT faktury prowizyjnej
              <Input value={settings.vatRate} onChange={e => setSettings({ ...settings, vatRate: e.target.value })} />
            </label>
            <label className="flex items-end gap-2 pb-2 text-sm text-zinc-300">
              <input type="checkbox" checked={settings.enabled} onChange={e => setSettings({ ...settings, enabled: e.target.checked })} />
              Prowizja włączona
            </label>
          </div>
          <p className="mt-2 text-xs text-zinc-500">
            Liczy się tylko dla biur włączonych niżej i tylko od faktur dla firm, w których osoba z biura ma w MiSK rolę księgowej. Korekta faktury biura zmienia prowizję (korekta faktury prowizyjnej), anulowanie ją cofa. Faktury prowizyjne wystawia firma MiSK; idą jak inne faktury MiSK.
          </p>
          <Button className="mt-3" size="sm" disabled={busy} onClick={() => void call('PUT', settings)}>
            Zapisz ustawienia
          </Button>
        </div>
      ) : (
        !error && <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
      )}

      <div className="rounded-lg border border-zinc-800">
        <div className="flex flex-wrap items-end justify-between gap-2 p-4">
          <p className="font-medium text-white">Biura</p>
          <div className="flex items-end gap-2">
            <Input className="w-48" placeholder="Kod ЄДРПОУ/РНОКПП biura" value={nip} onChange={e => setNip(e.target.value)} />
            <Button
              size="sm"
              disabled={busy || !nip.trim()}
              onClick={async () => {
                if (await call('PATCH', { nip, enabled: true }, 'Biuro włączone')) setNip('')
              }}
            >
              Dodaj biuro
            </Button>
          </div>
        </div>
        <table className="w-full text-sm text-zinc-300">
          <thead className="text-left text-xs text-zinc-500">
            <tr>
              <th className="p-2">Biuro</th>
              <th className="p-2">Klienci w MiSK</th>
              <th className="p-2">Procent (puste = ogólny)</th>
              <th className="p-2 text-right">Ten miesiąc</th>
              <th className="p-2 text-right">Razem</th>
              <th className="p-2" />
            </tr>
          </thead>
          <tbody>
            {offices.map(o => (
              <OfficeLine key={o.companyId} row={o} general={settings?.pct ?? 0} busy={busy} onSave={b => void call('PATCH', { companyId: o.companyId, ...b })} />
            ))}
            {!offices.length && (
              <tr>
                <td colSpan={6} className="p-4 text-center text-zinc-500">
                  Brak biur
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <MissingOfficeInvoices />

      <div className="overflow-x-auto rounded-lg border border-zinc-800">
        <p className="p-4 font-medium text-white">Ostatnie prowizje</p>
        <table className="w-full text-sm text-zinc-300">
          <thead className="text-left text-xs text-zinc-500">
            <tr>
              <th className="p-2">Data</th>
              <th className="p-2">Biuro</th>
              <th className="p-2">Faktura biura / klient</th>
              <th className="p-2 text-right">Podstawa</th>
              <th className="p-2 text-right">Prowizja</th>
              <th className="p-2">Faktura MiSK</th>
              <th className="p-2">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.id} className="border-t border-zinc-800">
                <td className="p-2 whitespace-nowrap">{r.createdAt.slice(0, 10)}</td>
                <td className="p-2">{r.office}</td>
                <td className="p-2">
                  {r.sourceNumber ?? '—'}
                  {r.reason === 'cancel' && <span className="ml-1 text-xs text-amber-400">anulowana</span>}
                  <div className="text-xs text-zinc-500">{r.client}</div>
                </td>
                <td className="p-2 text-right whitespace-nowrap">{r.reason === 'cancel' ? '—' : `${money(r.baseNet, r.currency)} × ${r.pct}%`}</td>
                <td className="p-2 text-right whitespace-nowrap font-medium text-white">{money(r.amount, r.currency)}</td>
                <td className="p-2">
                  {r.invoiceId ? (
                    <Link className="text-emerald-400 hover:underline" href={`/invoices/${r.invoiceId}`} target="_blank">
                      {r.invoice?.number ?? 'szkic'}
                      {r.invoice?.kind === 'KOR' ? ' (korekta)' : ''}
                      {r.invoice?.status === 'cancelled' ? ' (anulowana)' : ''}
                    </Link>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="p-2">
                  <Badge variant={r.status === 'issued' ? 'secondary' : r.status === 'error' ? 'destructive' : 'outline'}>{STATUS[r.status] ?? r.status}</Badge>
                  {r.error && <div className="max-w-xs text-xs text-red-400">{r.error}</div>}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={7} className="p-4 text-center text-zinc-500">
                  Brak prowizji
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function OfficeLine({ row, general, busy, onSave }: { row: Office; general: number; busy: boolean; onSave: (b: Record<string, unknown>) => void }) {
  const [pct, setPct] = useState(row.pct === null ? '' : String(row.pct))
  const dirty = pct !== (row.pct === null ? '' : String(row.pct))
  return (
    <tr className="border-t border-zinc-800">
      <td className="p-2">
        {row.name}
        <div className="text-xs text-zinc-500">{row.nip ? `Kod ${row.nip}` : ''}</div>
      </td>
      <td className="p-2">{row.clients}</td>
      <td className="p-2">
        <div className="flex items-center gap-1">
          <Input className="h-8 w-20" placeholder={String(general)} value={pct} onChange={e => setPct(e.target.value)} />
          {dirty && (
            <Button size="sm" className="h-8" disabled={busy} onClick={() => onSave({ pct })}>
              Zapisz
            </Button>
          )}
        </div>
      </td>
      <td className="p-2 text-right whitespace-nowrap">{money(row.month)}</td>
      <td className="p-2 text-right whitespace-nowrap">{money(row.total)}</td>
      <td className="p-2">
        <Button size="sm" variant={row.enabled ? 'outline' : 'default'} disabled={busy} onClick={() => onSave({ enabled: !row.enabled })}>
          {row.enabled ? 'Wyłącz' : 'Włącz prowizję'}
        </Button>
      </td>
    </tr>
  )
}
