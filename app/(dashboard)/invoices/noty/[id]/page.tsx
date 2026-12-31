'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { ArrowLeft, CheckCircle2, Undo2, XCircle } from 'lucide-react'
import { RecordLoading } from '@/components/ui/record-loading'
import { recordCompany, useFollowCompany } from '@/lib/use-follow-company'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { PrintPdfButtons } from '@/components/invoicing/print-pdf-buttons'
import { api } from '@/lib/http/client'
import { safeFilePart } from '@/lib/invoicing/print-name'
import { amountInWords, NOTE_KINDS, NOTE_REASONS, type NoteItem, type NoteKind } from '@/lib/notes/core'

interface Note {
  id: string
  kind: NoteKind
  number: string
  issue_date: string
  due_date: string | null
  place: string | null
  counterparty_name: string
  counterparty_nip: string | null
  counterparty_address: string | null
  reason: string
  title: string
  items: NoteItem[]
  total: number
  currency: string
  related_document: string | null
  bank_account: string | null
  notes: string | null
  status: 'issued' | 'paid' | 'cancelled'
  paid_at: string | null
}
interface Issuer {
  name: string
  nip: string
  address: string
  postal_code: string
  city: string
}

const fmt = (v: number) => v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const pl = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')

export default function NotePage() {
  const { id } = useParams<{ id: string }>()
  const docRef = useRef<HTMLDivElement>(null)
  const [data, setData] = useState<{ note: Note; issuer: Issuer } | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Zmiana firmy w nagłówku zamyka kartę poprzedniej firmy
  const { mismatch } = useFollowCompany(recordCompany(data?.note), '/invoices/noty')

  const load = useCallback(() => {
    api<{ note: Note; issuer: Issuer }>(`/api/notes/${id}`)
      .then(setData)
      .catch(e => {
        toast.error((e as Error).message)
        setLoadError((e as Error).message)
      })
  }, [id])
  useEffect(load, [load])

  const act = async (action: 'paid' | 'unpaid' | 'cancel') => {
    if (action === 'cancel' && !window.confirm('Anulować notę? Zostanie na liście jako anulowana.')) return
    setBusy(true)
    try {
      await api(`/api/notes/${id}`, { method: 'PATCH', body: JSON.stringify({ action }) })
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (mismatch) return <p className="p-6 text-sm text-muted-foreground">Przełączam firmę…</p>
  if (!data) return <RecordLoading error={loadError} backHref="/invoices/noty" />
  const { note, issuer } = data
  const cur = note.currency === 'UAH' ? 'грн' : note.currency
  const reason = NOTE_REASONS.find(r => r.key === note.reason)?.label

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 pt-2 pb-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" asChild>
            <Link aria-label="Wstecz" href="/invoices/noty">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <h1 className="text-2xl font-bold">
            {NOTE_KINDS[note.kind].label} {note.number}
          </h1>
          {note.status === 'paid' ? (
            <Badge className="bg-green-100 text-green-800">zapłacona {pl(note.paid_at)}</Badge>
          ) : note.status === 'cancelled' ? (
            <Badge variant="secondary">anulowana</Badge>
          ) : (
            <Badge variant="outline">do zapłaty</Badge>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {note.status === 'issued' && (
            <Button variant="outline" disabled={busy} onClick={() => act('paid')}>
              <CheckCircle2 className="mr-1.5 h-4 w-4" /> Zapłacona
            </Button>
          )}
          {note.status === 'paid' && (
            <Button variant="outline" disabled={busy} onClick={() => act('unpaid')}>
              <Undo2 className="mr-1.5 h-4 w-4" /> Cofnij zapłatę
            </Button>
          )}
          {note.status !== 'cancelled' && (
            <Button variant="outline" disabled={busy} onClick={() => act('cancel')}>
              <XCircle className="mr-1.5 h-4 w-4" /> Anuluj
            </Button>
          )}
          <PrintPdfButtons target={docRef} fileName={`Nota_${safeFilePart(note.number)}`} />
        </div>
      </div>

      <div
        ref={docRef}
        className="invoice-sheet mx-auto max-w-[210mm] bg-white p-10 text-[13px] leading-relaxed text-neutral-900 shadow-sm print:max-w-none print:p-0 print:shadow-none"
      >
        <div className="flex justify-between gap-6">
          <div>
            <div className="text-xs uppercase text-neutral-500">Wystawca</div>
            <div className="font-semibold">{issuer.name}</div>
            <div>{issuer.address}</div>
            <div>
              {issuer.postal_code} {issuer.city}
            </div>
            {issuer.nip && <div>NIP: {issuer.nip}</div>}
          </div>
          <div className="text-right">
            <div>
              {note.place ? `${note.place}, ` : ''}
              {pl(note.issue_date)}
            </div>
          </div>
        </div>

        <div className="mt-8 text-center">
          <div className="text-xl font-bold tracking-wide">{NOTE_KINDS[note.kind].title}</div>
          <div className="text-base">nr {note.number}</div>
          {note.status === 'cancelled' && <div className="mt-1 font-semibold text-red-600">ANULOWANA</div>}
        </div>

        <div className="mt-8">
          <div className="text-xs uppercase text-neutral-500">{note.kind === 'debit' ? 'Obciążamy' : 'Uznajemy'}</div>
          <div className="font-semibold">{note.counterparty_name}</div>
          {note.counterparty_address && <div>{note.counterparty_address}</div>}
          {note.counterparty_nip && <div>NIP: {note.counterparty_nip}</div>}
        </div>

        <div className="mt-6">
          <span className="font-semibold">Tytułem:</span> {note.title}
          {reason && note.reason !== 'other' && <span className="text-neutral-500"> ({reason.toLowerCase()})</span>}
          {note.related_document && (
            <div>
              <span className="font-semibold">Dotyczy:</span> {note.related_document}
            </div>
          )}
        </div>

        <table className="mt-6 w-full border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-neutral-400 text-left">
              <th className="w-10 py-1.5">Lp.</th>
              <th className="py-1.5">Opis</th>
              <th className="py-1.5 text-right">Kwota ({cur})</th>
            </tr>
          </thead>
          <tbody>
            {note.items.map((it, i) => (
              <tr key={i} className="border-b border-neutral-200">
                <td className="py-1.5">{i + 1}</td>
                <td className="py-1.5">{it.description}</td>
                <td className="py-1.5 text-right">{fmt(Number(it.amount))}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td />
              <td className="py-2 text-right font-semibold">Razem:</td>
              <td className="py-2 text-right text-base font-bold">{fmt(Number(note.total))}</td>
            </tr>
          </tfoot>
        </table>
        <div className="mt-1">Słownie: {amountInWords(Number(note.total), note.currency)}</div>

        <div className="mt-6 space-y-1">
          {note.kind === 'debit' ? (
            <div>
              Prosimy o zapłatę kwoty {fmt(Number(note.total))} {cur}
              {note.due_date ? ` do dnia ${pl(note.due_date)}` : ''}
              {note.bank_account ? ` na rachunek ${note.bank_account}` : ''}.
            </div>
          ) : (
            <div>
              Kwotę {fmt(Number(note.total))} {cur} zwrócimy{note.due_date ? ` do dnia ${pl(note.due_date)}` : ''} albo
              potrącimy z najbliższą płatnością.
            </div>
          )}
          <div className="text-neutral-500">Nota księgowa nie jest fakturą VAT i nie podlega wysłaniu do KSeF.</div>
          {note.notes && <div className="whitespace-pre-line">{note.notes}</div>}
        </div>

        <div className="mt-16 flex justify-between text-center text-xs text-neutral-500">
          <div className="w-56 border-t border-neutral-400 pt-1">podpis osoby upoważnionej do odbioru</div>
          <div className="w-56 border-t border-neutral-400 pt-1">podpis osoby upoważnionej do wystawienia</div>
        </div>
      </div>
    </div>
  )
}
