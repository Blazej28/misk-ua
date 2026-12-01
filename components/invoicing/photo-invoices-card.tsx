'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, Camera, ExternalLink, FilePen, Loader2, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { SPOT_METHOD_LABEL, type SpotMethod } from '@/lib/invoicing/paid-on-spot-core'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

interface PhotoInvoiceRow {
  id: string
  created_at: string
  source: string | null
  file_url: string | null
  ai_invoice_number: string | null
  doc_date: string | null
  counterparty: string | null
  amount: number | string | null
  currency: string | null
  payment_method?: string | null
  document_type?: string | null
  purchase_ai_at?: string | null
  purchase_ai_error?: string | null
  sales_invoice: { id: string; status: string; number: string | null } | null
}

const fmtDate = (d: string | null) => (d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('pl-PL') : '—')
const money = (v: number | string | null, c: string | null) =>
  v === null || v === '' ? '—' : new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v)) + ' ' + (c || 'PLN')

/**
 * Faktury ze zdjęć (WhatsApp, „Moje dokumenty”), których nie ma jeszcze w KSeF ani wśród wystawionych:
 * - sprzedaż: szkic z oryginalnym numerem → po sprawdzeniu „Wystaw” (z wysyłką do KSeF albo bez),
 * - zakupy: zdjęcia faktur / paragonów, których AI jeszcze nie odczytało. Po odczycie (zwykle chwilę po dodaniu)
 *   trafiają na listę Zakupów jako faktury do opisania (pozycje, kategoria, projekt, płatność), jak faktury z KSeF.
 * Gdy nic nie czeka, sekcja się nie pokazuje.
 */
export function PhotoInvoicesCard({ companyId, kind }: { companyId: string; kind: 'sales' | 'cost' }) {
  const router = useRouter()
  const [rows, setRows] = useState<PhotoInvoiceRow[]>([])
  const [canInvoice, setCanInvoice] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/documents/photo-invoices?companyId=${encodeURIComponent(companyId)}&kind=${kind}`, { cache: 'no-store' })
      if (!res.ok) return setRows([])
      const j = (await res.json()) as { documents: PhotoInvoiceRow[]; canInvoice?: boolean }
      setRows(j.documents ?? [])
      setCanInvoice(!!j.canInvoice)
    } catch {
      setRows([])
    }
  }, [companyId, kind])
  useEffect(() => {
    load()
  }, [load])
  // Zakupy: AI odczytuje zdjęcia w tle – odświeżamy, aż znikną z tej sekcji (najwyżej kilka razy)
  const [polls, setPolls] = useState(0)
  useEffect(() => {
    if (kind !== 'cost' || polls >= 6 || !rows.some(r => !r.purchase_ai_error)) return
    const t = setTimeout(() => {
      setPolls(n => n + 1)
      load()
    }, 20_000)
    return () => clearTimeout(t)
  }, [rows, polls, kind, load])

  const toPurchase = async (r: PhotoInvoiceRow) => {
    setBusy(r.id)
    try {
      const res = await fetch(`/api/documents/${r.id}/to-purchase`, { method: 'POST' })
      const j = (await res.json().catch(() => ({}))) as { invoiceId?: string; error?: string }
      if (!res.ok || !j.invoiceId) {
        toast.error(j.error ?? 'Nie udało się odczytać dokumentu')
        await load()
        return
      }
      router.push(`/ksef/${j.invoiceId}?from=invoices`)
    } finally {
      setBusy(null)
    }
  }

  const toDraft = async (r: PhotoInvoiceRow) => {
    if (r.sales_invoice) return router.push(`/invoices/sales/${r.sales_invoice.id}`)
    setBusy(r.id)
    try {
      const res = await fetch(`/api/documents/${r.id}/to-invoice`, { method: 'POST' })
      const j = (await res.json().catch(() => ({}))) as { invoiceId?: string; error?: string; warnings?: string[] }
      if (!res.ok || !j.invoiceId) {
        toast.error(j.error ?? 'Nie udało się przygotować szkicu')
        await load()
        return
      }
      if (j.warnings?.length) toast.warning(j.warnings[0])
      router.push(`/invoices/sales/${j.invoiceId}`)
    } finally {
      setBusy(null)
    }
  }

  if (!rows.length) return null
  const sales = kind === 'sales'
  const failed = sales ? 0 : rows.filter(r => r.purchase_ai_error).length
  return (
    <div className="mb-6 rounded-lg border border-amber-300 bg-amber-50/60 p-4 dark:border-amber-500/40 dark:bg-amber-500/10">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 font-semibold">
            <Camera className="h-4 w-4" />
            {sales ? 'Ze zdjęć – faktury sprzedaży spoza KSeF' : 'Faktury i paragony ze zdjęć – AI odczytuje'}
            <Badge variant="secondary">{rows.length}</Badge>
          </h3>
          <p className="text-sm text-muted-foreground">
            {sales
              ? 'Faktury wysłane zdjęciem (WhatsApp, „Moje dokumenty”), których nie ma w KSeF ani na liście wystawionych. Otwórz szkic, sprawdź i wystaw – z wysyłką do KSeF albo bez (np. faktura wystawiona ręcznie).'
              : 'AI czyta pozycje, sposób zapłaty i proponuje opis (kategoria, projekt). Gotowe trafiają na listę niżej z oznaczeniem „ze zdjęcia” i opisujesz je jak faktury z KSeF. Karta: sprawdzamy wyciąg, a gdy płatności na nim nie ma – „zapłacono ze środków własnych, do zwrotu”. Gdy ta sama faktura przyjdzie z KSeF, połączy się ze zdjęciem i nie policzy się drugi raz.'}
          </p>
          {failed > 0 && (
            <p role="alert" className="mt-2 flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Nie udało się odczytać {failed === 1 ? '1 dokumentu' : `${failed} dokumentów`}. Przyczyna jest przy pozycji na czerwono –
                kliknij „Odczytaj ponownie” albo otwórz plik i wpisz dane ręcznie.
              </span>
            </p>
          )}
        </div>
      </div>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Numer</TableHead>
              <TableHead>{sales ? 'Nabywca' : 'Sprzedawca'}</TableHead>
              <TableHead>Data</TableHead>
              <TableHead className="text-right">Brutto</TableHead>
              <TableHead>Źródło</TableHead>
              <TableHead className="text-right" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(r => (
              <TableRow key={r.id}>
                <TableCell className="font-medium">{r.ai_invoice_number ?? '—'}</TableCell>
                <TableCell className="max-w-[260px] truncate">{r.counterparty ?? '—'}</TableCell>
                <TableCell>{fmtDate(r.doc_date ?? r.created_at)}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {money(r.amount, r.currency)}
                  {r.payment_method && r.payment_method in SPOT_METHOD_LABEL && (
                    <div className="text-xs text-muted-foreground">zapłacono: {SPOT_METHOD_LABEL[r.payment_method as SpotMethod]}</div>
                  )}
                </TableCell>
                <TableCell>
                  <Badge variant="outline" className="gap-1 whitespace-nowrap font-normal">
                    <Camera className="h-3 w-3" />
                    {r.document_type === 'receipt' ? 'paragon' : 'ze zdjęcia'} · {r.source === 'whatsapp' ? 'WhatsApp' : r.source === 'email' ? 'e-mail' : 'Moje dokumenty'}
                  </Badge>
                  {!sales && (
                    <div className={`mt-1 text-xs ${r.purchase_ai_error ? 'text-destructive' : 'text-muted-foreground'}`}>
                      {r.purchase_ai_error ?? (r.purchase_ai_at ? 'AI odczytuje…' : 'czeka na odczyt')}
                    </div>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-2">
                    {r.file_url && (
                      <Button asChild size="sm" variant="ghost" title="Zdjęcie faktury">
                        <a href={r.file_url} target="_blank" rel="noreferrer">
                          <ExternalLink className="h-4 w-4" />
                        </a>
                      </Button>
                    )}
                    {!sales && (
                      <Button size="sm" variant="outline" disabled={busy === r.id} onClick={() => toPurchase(r)} title={r.purchase_ai_error ?? 'Odczytaj pozycje i opisz zakup teraz'}>
                        {busy === r.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1 h-4 w-4" />}
                        {r.purchase_ai_error ? 'Odczytaj ponownie' : 'Odczytaj i opisz'}
                      </Button>
                    )}
                    {sales && canInvoice && (
                      <Button size="sm" variant={r.sales_invoice ? 'default' : 'outline'} disabled={busy === r.id} onClick={() => toDraft(r)}>
                        {busy === r.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <FilePen className="mr-1 h-4 w-4" />}
                        {r.sales_invoice ? 'Szkic – sprawdź i wystaw' : 'Przygotuj szkic'}
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
