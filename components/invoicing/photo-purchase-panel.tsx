'use client'

import { useState } from 'react'
import { APP_LOCALE, SIMPLE_VAT_RATES } from '@/lib/country'
import { Camera, ExternalLink, Loader2, Pencil, Plus, Sparkles, Trash2, Undo2, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { REFUND_NOTE, NO_STATEMENT_NOTE } from '@/lib/invoicing/paid-on-spot-core'
import type { FaInvoice } from '@/lib/ksef/fa-xml'
import { RefundPersonSelect, useRefundPeople } from '@/components/invoicing/refund-person-select'
import { DocHoverPreview } from '@/components/documents/doc-hover-preview'

export interface PhotoMeta {
  id: string
  invoice_number: string
  issue_date: string | null
  seller_name?: string | null
  seller_nip: string | null
  gross_amount?: number | string | null
  currency?: string | null
  payment_status?: string | null
  payment_method?: string | null
  refund_status?: string | null
  refund_to?: string | null
  refunded_at?: string | null
  submitted_by?: string | null
  company_id?: string | null
  ai_description?: string | null
  category_ai?: boolean | null
  project_ai?: boolean | null
  kpir_category?: string | null
}

export interface PhotoFile {
  file_url: string | null
  mime_type: string | null
  source: string | null
}

const METHODS: { key: 'cash' | 'card' | 'mobile' | 'transfer'; label: string }[] = [
  { key: 'cash', label: 'Gotówka' },
  { key: 'card', label: 'Karta' },
  { key: 'mobile', label: 'BLIK' },
  { key: 'transfer', label: 'Przelew' },
]
const METHOD_LABEL: Record<string, string> = {
  cash: 'gotówka',
  card: 'karta',
  mobile: 'BLIK / mobilna',
  transfer: 'przelew',
  user: 'przelew',
}

interface EditRow {
  name: string
  unit: string
  quantity: string
  rate: string
  value: string
}

const plNum = (v: number | string | null | undefined) =>
  v === null || v === undefined || v === '' ? '' : String(v).replace('.', ',')
const money = (v: number | string | null | undefined, c?: string | null) =>
  `${Number(v ?? 0).toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c || 'UAH'}`

/**
 * Faktura / paragon dodany zdjęciem (poza KSeF): opis AI, sposób zapłaty (karta sprawdzana na wyciągu,
 * brak → „zapłacono ze środków własnych, do zwrotu”) i poprawianie odczytu (numer, sprzedawca, pozycje).
 */
export function PhotoPurchasePanel({
  meta,
  photo,
  fa,
  onChange,
}: {
  meta: PhotoMeta
  photo: PhotoFile | null
  fa: FaInvoice | null
  onChange: (invoice?: Record<string, unknown>) => void
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [head, setHead] = useState({ number: '', issueDate: '', sellerName: '', sellerNip: '' })
  const [rows, setRows] = useState<EditRow[]>([])

  const startEdit = () => {
    setHead({
      number: meta.invoice_number ?? '',
      issueDate: meta.issue_date ?? '',
      sellerName: meta.seller_name ?? '',
      sellerNip: meta.seller_nip ?? '',
    })
    setRows(
      (fa?.lines ?? []).map(l => ({
        name: l.name,
        unit: l.unit ?? 'szt.',
        quantity: plNum(l.qty ?? '1'),
        rate: l.rate ?? '20',
        value: plNum(l.gross ?? l.net ?? ''),
      })),
    )
    setEditing(true)
  }

  const call = async (key: string, url: string, init: RequestInit) => {
    setBusy(key)
    try {
      const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json' } })
      const j = (await res.json().catch(() => ({}))) as {
        error?: string
        invoice?: Record<string, unknown>
        refund?: string | null
      }
      if (!res.ok) {
        toast.error(j.error ?? 'Nie udało się zapisać')
        return null
      }
      return j
    } finally {
      setBusy(null)
    }
  }

  const setMethod = async (m: (typeof METHODS)[number]['key']) => {
    const j = await call(m, `/api/ksef/inbox/${meta.id}/photo`, {
      method: 'POST',
      body: JSON.stringify({ payment_method: m }),
    })
    if (!j) return
    if (j.refund === 'to_refund')
      toast.warning('Na wyciągu firmy nie ma tej płatności – oznaczono „zapłacono ze środków własnych, do zwrotu”.')
    else toast.success('Zapisano sposób zapłaty')
    onChange(j.invoice)
  }

  const setRefund = async (refund: 'refunded' | 'to_refund' | null) => {
    const j = await call('refund', `/api/ksef/inbox/${meta.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ refund_status: refund }),
    })
    if (j) onChange()
  }
  const people = useRefundPeople(meta.company_id, !!meta.refund_status)
  const [refundTo, setRefundToState] = useState(meta.refund_to ?? null)
  const setRefundTo = async (key: string | null) => {
    const before = refundTo
    setRefundToState(key)
    const j = await call('refund_to', `/api/ksef/inbox/${meta.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ refund_to: key }),
    })
    if (!j) setRefundToState(before)
    else toast.success('Zapisano, komu zwrócić')
  }
  const whoSelect = meta.refund_status && meta.company_id && (
    <label className="flex flex-wrap items-center gap-2 text-sm">
      <span>Komu zwrócić:</span>
      <RefundPersonSelect
        people={people}
        value={refundTo}
        submittedBy={meta.submitted_by}
        onChange={setRefundTo}
        disabled={!!busy}
        className="h-8 rounded-md border border-input bg-background px-2 text-sm text-foreground"
      />
    </label>
  )

  const save = async () => {
    const lines = rows
      .filter(r => r.name.trim() && r.value.trim())
      .map(r => ({
        name: r.name,
        unit: r.unit || 'szt.',
        quantity: r.quantity || '1',
        rate: r.rate,
        value: r.value,
        prices: 'gross',
      }))
    if (!lines.length) return toast.error('Dodaj co najmniej jedną pozycję z kwotą')
    const j = await call('save', `/api/ksef/inbox/${meta.id}/photo`, {
      method: 'PUT',
      body: JSON.stringify({ ...head, lines }),
    })
    if (!j) return
    toast.success('Zapisano poprawki – kwoty przeliczone z pozycji')
    setEditing(false)
    onChange(j.invoice)
  }

  const set = (i: number, k: keyof EditRow, v: string) =>
    setRows(rs => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  const method = meta.payment_method && METHOD_LABEL[meta.payment_method]
  const paid = meta.payment_status === 'paid'
  const total = rows.reduce((s, r) => s + (Number(r.value.replace(/\s/g, '').replace(',', '.')) || 0), 0)

  return (
    <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50/60 p-4 text-sm dark:border-amber-500/40 dark:bg-amber-500/10">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <p className="flex items-center gap-2 font-semibold">
            <Camera className="h-4 w-4" />
            {meta.kpir_category === 'no_vat_deduction' ? 'Paragon ze zdjęcia' : 'Faktura ze zdjęcia'} (poza KSeF)
          </p>
          <p className="text-muted-foreground">
            Pozycje i kwoty odczytało AI ze zdjęcia
            {photo?.source === 'whatsapp' ? ' z WhatsAppa' : photo?.source === 'email' ? ' z załącznika maila' : ''}.
            Opisz ją jak fakturę z KSeF: kategoria, projekt, pozycje.
            {meta.kpir_category === 'no_vat_deduction' && ' Paragon bez NIP-u firmy: koszt bez odliczenia VAT.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {photo?.file_url && (
            <DocHoverPreview
              doc={{ name: photo.file_url.split('?')[0], mime: photo.mime_type ?? '', fileUrl: photo.file_url }}
              label="Oryginał faktury – kliknij, żeby otworzyć"
            >
              <Button asChild size="sm" variant="outline">
                <a href={photo.file_url} target="_blank" rel="noreferrer">
                  <ExternalLink className="mr-1 h-4 w-4" /> Zdjęcie
                </a>
              </Button>
            </DocHoverPreview>
          )}
          {!editing && (
            <Button size="sm" variant="outline" onClick={startEdit} disabled={!fa}>
              <Pencil className="mr-1 h-4 w-4" /> Popraw odczyt
            </Button>
          )}
        </div>
      </div>

      {meta.ai_description && (
        <div className="flex items-start gap-2 rounded-md bg-background/70 px-3 py-2">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-violet-500" />
          <div className="space-y-0.5 whitespace-pre-line">
            {meta.ai_description}
            {(meta.category_ai || meta.project_ai) && (
              <p className="text-xs text-muted-foreground">
                {[meta.category_ai && 'kategorię', meta.project_ai && 'projekt'].filter(Boolean).join(' i ')}{' '}
                zaproponowało AI – zmień niżej, jeśli trzeba.
              </p>
            )}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Wallet className="h-4 w-4 text-muted-foreground" />
        <span>
          Zapłata: {method ? <b>{method}</b> : <span className="text-muted-foreground">nie odczytano</span>}
          {paid ? ' · zapłacona' : ' · do zapłaty'}
        </span>
        <div className="flex flex-wrap gap-1">
          {METHODS.map(m => (
            <Button
              key={m.key}
              size="sm"
              variant={
                meta.payment_method === m.key || (m.key === 'transfer' && meta.payment_method === 'user')
                  ? 'default'
                  : 'outline'
              }
              className="h-7 px-2 text-xs"
              disabled={!!busy}
              onClick={() => setMethod(m.key)}
            >
              {busy === m.key && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
              {m.label}
            </Button>
          ))}
        </div>
      </div>
      {meta.refund_status === 'to_refund' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200">
          <span>
            <b>Zapłacono ze środków własnych – do zwrotu.</b> {REFUND_NOTE}
          </span>
          <Button size="sm" variant="outline" disabled={!!busy} onClick={() => setRefund('refunded')}>
            Zwrócono płacącemu
          </Button>
          {whoSelect}
          <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => setRefund(null)}>
            Nie do zwrotu (zapłacono z firmy)
          </Button>
        </div>
      )}
      {meta.refund_status === 'refunded' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-background/70 px-3 py-2">
          <span>
            Zapłacono ze środków własnych – zwrócono płacącemu
            {meta.refunded_at ? ` ${meta.refunded_at.split('-').reverse().join('.')}` : ''}.
          </span>
          {whoSelect}
          <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => setRefund('to_refund')}>
            <Undo2 className="mr-1 h-4 w-4" /> Cofnij
          </Button>
        </div>
      )}
      {meta.refund_status === 'no_statement' && (
        <div className="space-y-2">
          <p className="text-muted-foreground">{NO_STATEMENT_NOTE}</p>
          {whoSelect}
        </div>
      )}
      {paid && !meta.refund_status && (
        <Button
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-xs"
          disabled={!!busy}
          onClick={() => setRefund('to_refund')}
        >
          Zapłacił pracownik prywatnie – do zwrotu
        </Button>
      )}

      {editing && (
        <div className="space-y-3 rounded-md border bg-background p-3">
          <div className="grid gap-2 sm:grid-cols-4">
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">Numer</span>
              <Input value={head.number} onChange={e => setHead(h => ({ ...h, number: e.target.value }))} />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">Data</span>
              <Input
                type="date"
                value={head.issueDate}
                onChange={e => setHead(h => ({ ...h, issueDate: e.target.value }))}
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">Sprzedawca</span>
              <Input value={head.sellerName} onChange={e => setHead(h => ({ ...h, sellerName: e.target.value }))} />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">NIP sprzedawcy</span>
              <Input
                value={head.sellerNip}
                inputMode="numeric"
                onChange={e => setHead(h => ({ ...h, sellerNip: e.target.value }))}
              />
            </label>
          </div>
          <div className="space-y-2">
            <div className="hidden grid-cols-[1fr_5rem_5rem_5rem_7rem_2rem] gap-2 text-xs text-muted-foreground sm:grid">
              <span>Nazwa</span>
              <span>Ilość</span>
              <span>J.m.</span>
              <span>VAT</span>
              <span className="text-right">Wartość brutto</span>
              <span />
            </div>
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_5rem_5rem_5rem_7rem_2rem]">
                <Input
                  value={r.name}
                  onChange={e => set(i, 'name', e.target.value)}
                  placeholder="Nazwa"
                  className="col-span-2 sm:col-span-1"
                />
                <Input
                  value={r.quantity}
                  inputMode="decimal"
                  onChange={e => set(i, 'quantity', e.target.value)}
                  placeholder="Ilość"
                />
                <Input value={r.unit} onChange={e => set(i, 'unit', e.target.value)} placeholder="J.m." />
                <select
                  value={r.rate}
                  onChange={e => set(i, 'rate', e.target.value)}
                  className="h-9 rounded-md border bg-background px-2 text-sm"
                  aria-label="Stawka VAT"
                >
                  {[...SIMPLE_VAT_RATES, 'np'].map(v => (
                    <option key={v} value={v}>
                      {v === 'zw' || v === 'np' ? v : `${v}%`}
                    </option>
                  ))}
                </select>
                <Input
                  value={r.value}
                  inputMode="decimal"
                  onChange={e => set(i, 'value', e.target.value)}
                  placeholder="Brutto"
                  className="text-right"
                />
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-9 w-9"
                  onClick={() => setRows(rs => rs.filter((_, j) => j !== i))}
                  title="Usuń pozycję"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setRows(rs => [...rs, { name: '', unit: 'szt.', quantity: '1', rate: '20', value: '' }])}
            >
              <Plus className="mr-1 h-4 w-4" /> Pozycja
            </Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-muted-foreground">
              Razem brutto: <b className="text-foreground">{money(total, meta.currency)}</b>
              {meta.gross_amount != null &&
                Math.abs(total - Number(meta.gross_amount)) >= 0.01 &&
                ` (było ${money(meta.gross_amount, meta.currency)})`}
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)} disabled={busy === 'save'}>
                Anuluj
              </Button>
              <Button size="sm" onClick={save} disabled={busy === 'save'}>
                {busy === 'save' && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
                Zapisz poprawki
              </Button>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Kwoty netto i VAT przeliczą się z pozycji. Podział faktury na pozycje (projekty) trzeba będzie ustawić od
            nowa.
          </p>
        </div>
      )}
    </div>
  )
}
