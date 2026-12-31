'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { BillingAdmin } from '@/components/client-comm/billing-admin'
import { CLIENT_COMM_ENABLED } from '@/lib/client-comm/enabled'

interface Row {
  id: string
  company_id: string
  company_name: string
  channel: 'whatsapp' | 'sms'
  mode: string
  provider: string
  status: 'active' | 'pending' | 'off'
  sender_number: string | null
  sender_name: string | null
  provider_ref: string | null
  waba_id: string | null
  account_ref: string | null
  request_note: string | null
  requested_at: string | null
  number_cost: number | null
  number_cost_currency: string | null
  number_price: number | null
}

/**
 * Superadmin: numery od MiSK dla firm (komunikacja firm z ich klientami). Firma prosi w Ustawienia → Komunikacja
 * z klientami → „Numer dostarczony przez MiSK”; tu przydzielasz kupiony numer (Meta: Phone Number ID w WABA MiSK,
 * SMSAPI: pole nadawcy). Jeden numer = jedna firma. Nigdy numer MiSKi.
 */
export default function NimdaClientCommPage() {
  if (!CLIENT_COMM_ENABLED) return <ModuleHidden />
  return <NimdaClientComm />
}

function ModuleHidden() {
  return (
    <div className="min-h-screen bg-zinc-950 p-4 text-zinc-100 md:p-8">
      <Link href="/nimda" className="mb-4 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-white">
        <ArrowLeft className="h-4 w-4" /> Panel
      </Link>
      <p className="text-sm text-zinc-400">Moduł schowany (NEXT_PUBLIC_CLIENT_COMM_ENABLED).</p>
    </div>
  )
}

function NimdaClientComm() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [view, setView] = useState<'numbers' | 'billing'>(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('tab') === 'rozliczenia'
      ? 'billing'
      : 'numbers',
  )
  const load = useCallback(() => {
    fetch('/api/nimda/client-comm', { cache: 'no-store' })
      .then(r => r.json())
      .then(j => setRows(j.rows ?? []))
      .catch(() => setRows([]))
  }, [])
  useEffect(load, [load])
  return (
    <div className="min-h-screen bg-zinc-950 p-4 text-zinc-100 md:p-8">
      <Link href="/nimda" className="mb-4 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-white">
        <ArrowLeft className="h-4 w-4" /> Panel
      </Link>
      <h1 className="mb-1 text-2xl font-bold">Komunikacja firm z klientami</h1>
      <div className="mb-4 flex gap-2">
        <Button
          size="sm"
          variant={view === 'numbers' ? 'default' : 'outline'}
          className={view === 'numbers' ? '' : 'border-zinc-700 bg-transparent'}
          onClick={() => setView('numbers')}
        >
          Numery
        </Button>
        <Button
          size="sm"
          variant={view === 'billing' ? 'default' : 'outline'}
          className={view === 'billing' ? '' : 'border-zinc-700 bg-transparent'}
          onClick={() => setView('billing')}
        >
          Rozliczenia SMS i WhatsApp
        </Button>
      </div>
      {view === 'billing' ? (
        <BillingAdmin />
      ) : (
        <>
          <p className="mb-6 max-w-3xl text-sm text-zinc-400">
            Prośby firm o numer od MiSK (WhatsApp / SMS do ich klientów) i numery już przydzielone. Numer musi być
            kupiony wcześniej (koszt MiSK). Numer MiSKi jest zablokowany.
          </p>
          {rows === null ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : rows.length === 0 ? (
            <p className="text-sm text-zinc-400">Brak próśb.</p>
          ) : (
            <div className="space-y-3">
              {rows.map(r => (
                <RowEditor key={r.id} row={r} onSaved={load} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function RowEditor({ row, onSaved }: { row: Row; onSaved: () => void }) {
  const [f, setF] = useState({
    provider: row.provider,
    sender_number: row.sender_number ?? '',
    sender_name: row.sender_name ?? '',
    provider_ref: row.provider_ref ?? '',
    waba_id: row.waba_id ?? '',
    account_ref: row.account_ref ?? '',
    number_cost: row.number_cost == null ? '' : String(row.number_cost),
    number_cost_currency: row.number_cost_currency ?? 'USD',
    number_price: row.number_price == null ? '' : String(row.number_price),
  })
  const save = async (status: string) => {
    const res = await fetch('/api/nimda/client-comm', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: row.id, status, ...f }),
    })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) return toast.error(j.error ?? 'Błąd')
    toast.success('Zapisano')
    onSaved()
  }
  const inp = (k: keyof typeof f, ph: string) => (
    <Input
      className="border-zinc-700 bg-zinc-900"
      placeholder={ph}
      value={f[k]}
      onChange={e => setF({ ...f, [k]: e.target.value })}
    />
  )
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        <b>{row.company_name || row.company_id}</b>
        <Badge variant="outline">{row.channel === 'sms' ? 'SMS' : 'WhatsApp'}</Badge>
        <Badge>{row.status}</Badge>
        {row.requested_at && (
          <span className="text-xs text-zinc-400">prośba {new Date(row.requested_at).toLocaleString(APP_LOCALE)}</span>
        )}
      </div>
      {row.request_note && <p className="mb-2 text-xs text-zinc-300">„{row.request_note}”</p>}
      <div className="grid gap-2 md:grid-cols-3">
        <select
          className="h-9 rounded-md border border-zinc-700 bg-zinc-900 px-2 text-sm"
          value={f.provider}
          onChange={e => setF({ ...f, provider: e.target.value })}
        >
          {row.channel === 'whatsapp' && <option value="meta">Meta (WABA MiSK)</option>}
          {row.channel === 'sms' && <option value="smsapi">SMSAPI (konto MiSK)</option>}
        </select>
        {inp('sender_number', 'Numer nadawcy +…')}
        {inp('sender_name', 'Nazwa / pole nadawcy SMS')}
        {f.provider === 'meta' && inp('provider_ref', 'Phone Number ID')}
        {f.provider === 'meta' && inp('waba_id', 'WABA ID')}
        {inp('number_cost', 'Koszt numeru u dostawcy / mies.')}
        {inp('number_cost_currency', 'Waluta kosztu (USD, EUR…)')}
        {inp('number_price', 'Opłata dla firmy / mies. (puste = z wariantu)')}
      </div>
      <div className="mt-3 flex gap-2">
        <Button size="sm" onClick={() => save('active')}>
          Przydziel i włącz
        </Button>
        <Button size="sm" variant="outline" className="border-zinc-700 bg-transparent" onClick={() => save('pending')}>
          Zostaw w oczekujących
        </Button>
        <Button size="sm" variant="ghost" onClick={() => save('off')}>
          Wyłącz
        </Button>
      </div>
    </div>
  )
}
