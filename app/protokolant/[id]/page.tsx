'use client'

import { use, useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AlertTriangle, ArrowLeft, FileText, Loader2, Pencil, Send, Trash2 } from 'lucide-react'
import { PrintPdfButtons } from '@/components/invoicing/print-pdf-buttons'
import { safeFilePart } from '@/lib/invoicing/print-name'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { api } from '@/lib/http/client'
import { SiteProtocolDocument } from '@/components/protocols/site-protocol-document'
import {
  emptyProtocolForm,
  protocolPayload,
  SiteProtocolForm,
  type ProtocolProject,
  type SiteProtocolFormValues,
} from '@/components/protocols/site-protocol-form'
import { ProjectRequestDialog } from '@/components/protocols/project-request-dialog'
import { SignedFileUpload } from '@/components/protocols/signed-file-upload'
import { SiteProtocolStatusBadge } from '@/components/protocols/status-badge'
import { fmtMoney, writerCanEdit, type SiteProtocol } from '@/lib/invoicing/site-protocols'

interface Data {
  protocol: SiteProtocol
  company_name: string
  contractor_rep?: { name: string | null; fixed: boolean; suggestions: string[] }
  invoice: {
    number: string | null
    gross_total: number | null
    currency: string | null
    from_ksef?: boolean
    ksef_number?: string | null
    other_numbers?: string[]
    refs?: { id: string; number: string | null; correction: boolean }[]
  } | null
}

/** Własny protokół protokolanta: podgląd, wydruk, poprawki (do zatwierdzenia przez firmę) i faktura. */
export default function ProtocolistProtocolPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const docRef = useRef<HTMLDivElement>(null)
  const router = useRouter()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [projects, setProjects] = useState<ProtocolProject[]>([])
  const [asking, setAsking] = useState(false)

  const load = useCallback(() => {
    api<Data>(`/api/protokolant/protocols/${id}`)
      .then(d => {
        setData(d)
        if (d.protocol.status === 'draft') setEditing(true)
      })
      .catch(e => setError((e as Error).message))
  }, [id])
  useEffect(load, [load])
  // Projekty przypisane protokolantowi w firmie tego protokołu (do wyboru przy poprawkach)
  const companyId = data?.protocol.company_id
  useEffect(() => {
    if (!companyId) return
    api<{ companies: { company_id: string; projects: ProtocolProject[] }[] }>('/api/protokolant')
      .then(r => setProjects(r.companies.find(c => c.company_id === companyId)?.projects ?? []))
      .catch(() => undefined)
  }, [companyId])

  if (error) return <div className="py-10 text-center text-muted-foreground">{error}</div>
  if (!data) return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
  const p = data.protocol
  // Po zatwierdzeniu z podpisanym skanem protokolant widzi tylko podpisany oryginał
  const signedOnly = p.status === 'approved' && !!p.signed_file
  const editable = writerCanEdit(p.status)

  const save = async (v: SiteProtocolFormValues, submit: boolean) => {
    setBusy(true)
    try {
      const r = await api<{ status?: string }>(`/api/protokolant/protocols/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ ...protocolPayload(v), submit }),
      })
      toast.success(
        r.status === 'approved'
          ? 'Protokół zatwierdzony – możesz wystawić fakturę w firmie'
          : submit
            ? 'Protokół wysłany do zatwierdzenia'
            : 'Zapisano',
      )
      setEditing(false)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const submit = async () => {
    setBusy(true)
    try {
      const r = await api<{ status?: string }>(`/api/protokolant/protocols/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ submit: true }),
      })
      toast.success(
        r.status === 'approved'
          ? 'Protokół zatwierdzony – możesz wystawić fakturę w firmie'
          : 'Protokół wysłany do zatwierdzenia',
      )
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!window.confirm(`Usunąć protokół ${data?.protocol.number ?? ''}? Tego nie da się cofnąć.`)) return
    try {
      await api(`/api/protokolant/protocols/${id}`, { method: 'DELETE' })
      router.replace('/protokolant')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/protokolant">
            <ArrowLeft className="mr-1.5 h-4 w-4" /> Moje protokoły
          </Link>
        </Button>
        <h1 className="text-xl font-semibold">Protokół {p.number}</h1>
        <SiteProtocolStatusBadge status={p.status} invoiced={!!data.invoice} />
        <span className="text-sm text-muted-foreground">dla {data.company_name}</span>
        <div className="ml-auto flex flex-wrap gap-2">
          {data.invoice?.refs?.map(x => (
            <Button key={x.id} variant="outline" asChild>
              <Link href={`/protokolant/${id}/faktura?f=${x.id}`}>
                <FileText className="mr-1.5 h-4 w-4" /> {x.correction ? `Korekta ${x.number}` : `Faktura ${x.number}`}
              </Link>
            </Button>
          ))}
          {data.invoice && (
            <Button asChild>
              <Link href={`/protokolant/${id}/faktura`}>
                <FileText className="mr-1.5 h-4 w-4" /> Faktura {data.invoice.number}
                {data.invoice.gross_total !== null && (
                  <span className="ml-1 opacity-80">({fmtMoney(Number(data.invoice.gross_total))} грн brutto)</span>
                )}
              </Link>
            </Button>
          )}
          {!editing && !signedOnly && (
            <PrintPdfButtons target={docRef} fileName={`Protokol_${safeFilePart(p.number)}`} primary="print" />
          )}
          {editable && !editing && (
            <Button variant="outline" onClick={() => setEditing(true)}>
              <Pencil className="mr-1.5 h-4 w-4" /> Popraw
            </Button>
          )}
          {(p.status === 'draft' || p.status === 'rejected') && !editing && (
            <Button disabled={busy} onClick={submit}>
              <Send className="mr-1.5 h-4 w-4" /> Wyślij do zatwierdzenia
            </Button>
          )}
          {p.status !== 'approved' && !data.invoice && (
            <Button variant="outline" onClick={remove}>
              <Trash2 className="mr-1.5 h-4 w-4" /> Usuń protokół
            </Button>
          )}
        </div>
      </div>

      {p.status === 'rejected' && (
        <Alert variant="destructive" className="print:hidden">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            Firma odesłała protokół do poprawy{p.reject_reason ? `: ${p.reject_reason}` : '.'} Popraw go i wyślij
            ponownie.
          </AlertDescription>
        </Alert>
      )}
      {p.status === 'submitted' && (
        <p className="text-sm text-muted-foreground print:hidden">
          Protokół czeka na zatwierdzenie przez firmę. Do tego czasu możesz go jeszcze poprawić.
        </p>
      )}
      {p.status === 'approved' && !data.invoice && (
        <p className="text-sm text-muted-foreground print:hidden">
          Protokół zatwierdzony. Faktura pojawi się tutaj, gdy firma ją wystawi.
        </p>
      )}

      <div className="print:hidden">
        <SignedFileUpload protocolId={id} file={p.signed_file} editable={editable} onChange={load} />
      </div>

      {editing ? (
        <>
          <SiteProtocolForm
            key={p.updated_at}
            number={p.number}
            busy={busy}
            onSave={save}
            projects={projects}
            onRequestProject={() => setAsking(true)}
            initial={emptyProtocolForm(p as unknown as Record<string, unknown>)}
            contractorRep={data.contractor_rep}
          />
          <ProjectRequestDialog
            companyId={p.company_id}
            companyName={data.company_name}
            open={asking}
            onOpenChange={setAsking}
          />
        </>
      ) : signedOnly ? (
        // Po zatwierdzeniu protokolant widzi tylko wersję podpisaną (skan), nie swój roboczy wydruk
        p.signed_file?.mime?.startsWith('image/') ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/api/protokolant/protocols/${id}/file`}
            alt={`Protokół ${p.number} – podpisany`}
            className="mx-auto w-full max-w-[210mm] border bg-white"
          />
        ) : (
          <iframe
            src={`/api/protokolant/protocols/${id}/file`}
            title={`Protokół ${p.number} – podpisany`}
            className="h-[297mm] max-h-[85vh] w-full rounded border bg-white"
          />
        )
      ) : (
        <div ref={docRef}>
          <SiteProtocolDocument p={p} />
        </div>
      )}
    </div>
  )
}
