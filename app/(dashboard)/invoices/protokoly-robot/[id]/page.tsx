'use client'

import { use, useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FileText,
  Link2,
  Loader2,
  Pencil,
  RefreshCw,
  Trash2,
  Undo2,
  Unlink,
} from 'lucide-react'
import { PrintPdfButtons } from '@/components/invoicing/print-pdf-buttons'
import { safeFilePart } from '@/lib/invoicing/print-name'
import { recordCompany, useFollowCompany } from '@/lib/use-follow-company'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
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
import { api } from '@/lib/http/client'
import { SiteProtocolDocument } from '@/components/protocols/site-protocol-document'
import { SignedFileUpload } from '@/components/protocols/signed-file-upload'
import { SiteProtocolStatusBadge } from '@/components/protocols/status-badge'
import {
  emptyProtocolForm,
  protocolPayload,
  SiteProtocolForm,
  type SiteProtocolFormValues,
} from '@/components/protocols/site-protocol-form'
import { fmtMoney, plDateShort, type SiteProtocol } from '@/lib/invoicing/site-protocols'

interface Data {
  contractor_rep?: { name: string | null; fixed: boolean; suggestions: string[] }
  protocol: SiteProtocol
  writer: { name: string; email: string | null } | null
  project?: { id: string; name: string } | null
  invoice: { number: string | null; status: string } | null
}

/** Protokół od protokolanta w firmie: podgląd, zatwierdzenie z fakturą albo odesłanie do poprawy. */
export default function SiteProtocolPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const docRef = useRef<HTMLDivElement>(null)
  const router = useRouter()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Zmiana firmy w nagłówku zamyka kartę poprzedniej firmy
  const { mismatch } = useFollowCompany(recordCompany(data?.protocol), '/invoices/protokoly-robot')
  const [rejectOpen, setRejectOpen] = useState(false)
  const [reason, setReason] = useState('')
  // „Edytuj”: firma poprawia treść protokołu (np. przedstawicieli zamiast kropek) przed wystawieniem faktury
  const [editing, setEditing] = useState(false)
  const [editNumber, setEditNumber] = useState('')
  const saveEdit = async (v: SiteProtocolFormValues) => {
    setBusy(true)
    try {
      const { project_id: _p, ...payload } = protocolPayload(v)
      await api(`/api/invoicing/site-protocols/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ ...payload, number: editNumber }),
      })
      toast.success('Zapisano zmiany w protokole')
      setEditing(false)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const load = useCallback(() => {
    api<Data>(`/api/invoicing/site-protocols/${id}`)
      .then(setData)
      .catch(e => setError((e as Error).message))
  }, [id])
  useEffect(load, [load])
  // Z listy: „Podepnij fakturę” otwiera od razu okno wyboru faktury
  const autoLinkOpened = useRef(false)

  // „Odczytaj ponownie ze skanu”: numer, przedstawiciele i uwagi jak w oryginale od zleceniodawcy
  const reread = async () => {
    setBusy(true)
    try {
      const r = await api<{ number: string }>(`/api/invoicing/site-protocols/${id}`, {
        method: 'POST',
        body: JSON.stringify({ action: 'reread' }),
      })
      toast.success(`Odczytano ze skanu – protokół ${r.number}`)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  // „Podepnij fakturę” / „Odepnij” / „Usuń protokół”
  const [linkOpen, setLinkOpen] = useState(false)
  const [cands, setCands] = useState<
    | {
        id: string
        number: string | null
        status: string
        issue_date: string | null
        net_total: number
        gross_total: number
        same_net: boolean
      }[]
    | null
  >(null)
  const openLink = async () => {
    setLinkOpen(true)
    setCands(null)
    try {
      setCands(
        (await api<{ invoices: NonNullable<typeof cands> }>(`/api/invoicing/site-protocols/${id}/invoices`)).invoices,
      )
    } catch (e) {
      toast.error((e as Error).message)
      setCands([])
    }
  }
  const linkInvoice = async (invoiceId: string | null) => {
    setBusy(true)
    try {
      await api(`/api/invoicing/site-protocols/${id}`, {
        method: 'POST',
        body: JSON.stringify(invoiceId ? { action: 'link', invoice_id: invoiceId } : { action: 'unlink' }),
      })
      toast.success(invoiceId ? 'Faktura podpięta do protokołu' : 'Faktura odpięta od protokołu')
      setLinkOpen(false)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const removeProtocol = async () => {
    if (!window.confirm(`Usunąć protokół ${data?.protocol.number ?? ''}? Tego nie da się cofnąć.`)) return
    setBusy(true)
    try {
      await api(`/api/invoicing/site-protocols/${id}`, { method: 'DELETE' })
      toast.success('Protokół usunięty')
      router.replace('/invoices/protokoly-robot')
    } catch (e) {
      toast.error((e as Error).message)
      setBusy(false)
    }
  }

  const act = async (action: 'approve' | 'invoice' | 'reject') => {
    setBusy(true)
    try {
      const r = await api<{ invoice_id?: string }>(`/api/invoicing/site-protocols/${id}`, {
        method: 'POST',
        body: JSON.stringify({ action, reason }),
      })
      if (r.invoice_id) {
        toast.success('Protokół zatwierdzony – sprawdź szkic faktury i kliknij „Wystaw”')
        router.push(`/invoices/sales/${r.invoice_id}`)
        return
      }
      toast.success('Odesłano do poprawy')
      setRejectOpen(false)
      load()
    } catch (e) {
      toast.error((e as Error).message)
      load()
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!data || autoLinkOpened.current) return
    if (new URLSearchParams(window.location.search).get('podepnij') !== '1') return
    autoLinkOpened.current = true
    if (!data.invoice || data.invoice.status === 'cancelled') void openLink()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data])

  if (mismatch) return <p className="p-6 text-sm text-muted-foreground">Przełączam firmę…</p>
  if (error) return <div className="py-10 text-center text-muted-foreground">{error}</div>
  if (!data) return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
  const p = data.protocol
  const invoiceLive = data.invoice && data.invoice.status !== 'cancelled'
  // Faktura wystawiona albo już opłacona
  const invoiceIssued = ['issued', 'paid'].includes(data.invoice?.status ?? '')
  const hasScan = !!p.signed_file
  // Podpisany skan jest oryginałem – wtedy pokazujemy tylko skan; bez skanu oryginałem jest protokół z programu
  const showScan = hasScan
  const scanUrl = `/api/invoicing/site-protocols/${id}/file`
  const scanIsImage = !!p.signed_file?.mime?.startsWith('image/')

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-4 py-6">
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/invoices/protokoly-robot">
            <ArrowLeft className="mr-1.5 h-4 w-4" /> Protokoły
          </Link>
        </Button>
        <h1 className="text-xl font-semibold">Protokół {p.number}</h1>
        <SiteProtocolStatusBadge status={p.status} invoiced={invoiceIssued} />
        {data.writer && <span className="text-sm text-muted-foreground">sporządził: {data.writer.name}</span>}
        {data.project && <span className="text-sm text-muted-foreground">projekt: {data.project.name}</span>}
        <div className="ml-auto flex flex-wrap gap-2">
          {showScan ? (
            <Button asChild>
              <a href={`/api/invoicing/site-protocols/${id}/file?download=1`}>
                <Download className="mr-1.5 h-4 w-4" /> Pobierz oryginał
              </a>
            </Button>
          ) : (
            <PrintPdfButtons target={docRef} fileName={`Protokol_${safeFilePart(p.number)}`} primary="print" />
          )}
          {!invoiceIssued && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                setEditNumber(p.number)
                setEditing(true)
              }}
            >
              <Pencil className="mr-1.5 h-4 w-4" /> Edytuj
            </Button>
          )}
          {hasScan && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void reread()}
              title="Numer, przedstawiciele i uwagi dokładnie jak w podpisanym skanie"
            >
              <RefreshCw className="mr-1.5 h-4 w-4" /> Odczytaj ponownie ze skanu
            </Button>
          )}
          {p.status === 'submitted' && (
            <>
              <Button variant="outline" disabled={busy} onClick={() => setRejectOpen(true)}>
                <Undo2 className="mr-1.5 h-4 w-4" /> Do poprawy
              </Button>
              <Button disabled={busy} onClick={() => act('approve')}>
                {busy ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="mr-1.5 h-4 w-4" />
                )}{' '}
                Zatwierdź i utwórz fakturę
              </Button>
            </>
          )}
          {p.status === 'approved' && invoiceLive && data.invoice && (
            <Button asChild>
              <Link href={`/invoices/sales/${p.invoice_id}`}>
                <FileText className="mr-1.5 h-4 w-4" />{' '}
                {data.invoice?.status === 'draft' ? 'Szkic faktury' : `Faktura ${data.invoice?.number}`}
              </Link>
            </Button>
          )}
          {p.status === 'approved' && !invoiceLive && (
            <Button disabled={busy} onClick={() => act('invoice')}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <FileText className="mr-1.5 h-4 w-4" />}{' '}
              Utwórz fakturę
            </Button>
          )}
          {!invoiceLive && (
            <Button variant="outline" disabled={busy} onClick={() => void openLink()}>
              <Link2 className="mr-1.5 h-4 w-4" /> Podepnij fakturę
            </Button>
          )}
          {p.invoice_id && (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => void linkInvoice(null)}
              title="Faktura zostaje w Sprzedaży, tylko nie jest już przy tym protokole"
            >
              <Unlink className="mr-1.5 h-4 w-4" /> Odepnij fakturę
            </Button>
          )}
          {!invoiceIssued && (
            <Button variant="ghost" disabled={busy} onClick={() => void removeProtocol()}>
              <Trash2 className="mr-1.5 h-4 w-4" /> Usuń protokół
            </Button>
          )}
        </div>
      </div>
      {p.status === 'rejected' && (
        <p className="text-sm text-muted-foreground print:hidden">
          Odesłany do poprawy{p.reject_reason ? `: ${p.reject_reason}` : ''}. Protokolant zobaczy uwagę i wyśle protokół
          ponownie.
        </p>
      )}
      <div className="print:hidden">
        <SignedFileUpload
          protocolId={id}
          apiBase={`/api/invoicing/site-protocols/${id}/file`}
          file={p.signed_file}
          editable
          onChange={load}
          emptyText="Podpisany protokół – wydrukuj, podpisz i przybij pieczątkę, a skan dodaj tutaj. Będzie oryginałem, a protokolant zobaczy tylko tę wersję."
        />
      </div>
      {showScan ? (
        scanIsImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={scanUrl}
            alt={`Protokół ${p.number} – podpisany skan`}
            className="mx-auto w-full max-w-[210mm] border bg-white"
          />
        ) : (
          <iframe
            src={scanUrl}
            title={`Protokół ${p.number} – podpisany skan`}
            className="h-[297mm] max-h-[85vh] w-full rounded border bg-white"
          />
        )
      ) : (
        <div ref={docRef}>
          <SiteProtocolDocument p={p} className="border" />
        </div>
      )}
      <Dialog open={editing} onOpenChange={v => !busy && setEditing(v)}>
        <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edytuj protokół {p.number}</DialogTitle>
            <DialogDescription>
              Popraw dowolny tekst, np. „Przedstawiciel” zleceniodawcy i „W imieniu działa” u wykonawcy zamiast kropek.
              Zmiany widać od razu na wydruku.
            </DialogDescription>
          </DialogHeader>
          {editing && (
            <div className="max-w-xs space-y-1.5">
              <Label htmlFor="protocol-number">Numer protokołu</Label>
              <Input id="protocol-number" value={editNumber} onChange={e => setEditNumber(e.target.value)} />
              <p className="text-xs text-muted-foreground">
                Przy protokole od zleceniodawcy wpisz numer taki jak na jego dokumencie.
              </p>
            </div>
          )}
          {editing && (
            <SiteProtocolForm
              initial={emptyProtocolForm({ ...p, items: p.items } as unknown as Parameters<
                typeof emptyProtocolForm
              >[0])}
              number={p.number}
              busy={busy}
              canSubmit={false}
              saveLabel="Zapisz zmiany"
              contractorRep={data.contractor_rep}
              onSave={v => void saveEdit(v)}
            />
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={linkOpen} onOpenChange={v => !busy && setLinkOpen(v)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Podepnij fakturę do protokołu {p.number}</DialogTitle>
            <DialogDescription>
              Faktury do tego samego zleceniodawcy, które nie są przy innym protokole. Na górze te z tą samą kwotą netto
              ({fmtMoney(p.net_total)} грн).
            </DialogDescription>
          </DialogHeader>
          {!cands ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          ) : cands.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nie ma faktur do tego zleceniodawcy, które można podpiąć.</p>
          ) : (
            <div className="max-h-[50vh] space-y-1 overflow-y-auto">
              {cands.map(c => (
                <button
                  key={c.id}
                  type="button"
                  disabled={busy}
                  onClick={() => void linkInvoice(c.id)}
                  className="flex w-full items-center justify-between gap-3 rounded-md border px-3 py-2 text-left text-sm hover:bg-muted"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 truncate font-medium" title={c.number ?? undefined}>
                      {c.status === 'draft' ? 'Szkic faktury' : c.number}
                    </span>
                    {c.issue_date && (
                      <span className="shrink-0 whitespace-nowrap text-muted-foreground">
                        {plDateShort(c.issue_date)}
                      </span>
                    )}
                    {c.same_net && (
                      <span className="shrink-0 whitespace-nowrap rounded bg-emerald-100 px-1.5 py-0.5 text-xs text-emerald-800">
                        ta sama kwota
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 whitespace-nowrap tabular-nums">{fmtMoney(c.net_total)} грн netto</span>
                </button>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Odesłać protokół do poprawy?</DialogTitle>
            <DialogDescription>
              Protokolant zobaczy Twoją uwagę przy protokole, poprawi go i wyśle jeszcze raz.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            rows={3}
            placeholder="Co poprawić (np. ilość m2 malowania)"
            value={reason}
            onChange={e => setReason(e.target.value)}
          />
          <DialogFooter>
            <Button disabled={busy} onClick={() => act('reject')}>
              Odeślij
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
