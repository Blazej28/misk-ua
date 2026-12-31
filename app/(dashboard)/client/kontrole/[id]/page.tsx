'use client'

import { use, useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowLeft,
  CheckCircle2,
  CircleDashed,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  Loader2,
  MailQuestion,
  MinusCircle,
  Paperclip,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { recordCompany, useFollowCompany } from '@/lib/use-follow-company'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { DocumentsPageTabs } from '@/components/nav/page-tabs'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { uploadToDocuments } from '@/components/inspections/new-inspection-dialog'
import { INSPECTION_STATUSES, dateLabel, periodLabel, type ItemState, type LinkedRecord } from '@/lib/inspections/core'
import type { InspectionView, ItemView } from '@/lib/inspections/store'
import { IT, LOCALE } from '@/lib/inspections/texts'
import { cn } from '@/lib/utils'

const money = (n: number | null | undefined, cur?: string | null) =>
  n == null
    ? ''
    : `${n.toLocaleString(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${cur ? ` ${cur}` : ''}`

const STATUS_STYLE: Record<string, string> = {
  ok: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  missing: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300',
  requested: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  na: 'bg-muted text-muted-foreground',
}

/**
 * Moje dokumenty → „Kontrola z urzędu” → kontrola: lista wymaganych dokumentów z oznaczeniem „jest / brakuje”,
 * linki do dokumentów w programie (bez kopiowania), dołączanie plików, wzory oświadczeń, prośba o brakujące
 * i paczka ZIP. Plik identyczny w PL, SK i UA.
 */
export default function InspectionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const { activeCompany } = useApp()
  const router = useRouter()
  const [data, setData] = useState<{
    inspection: InspectionView
    notice: { id: string; name: string; url: string | null } | null
    canEdit: boolean
  } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picker, setPicker] = useState<string | null>(null)
  const [request, setRequest] = useState(false)
  const [zip, setZip] = useState(false)
  // Zmiana firmy w nagłówku zamyka kartę poprzedniej firmy
  const { mismatch } = useFollowCompany(recordCompany(data?.inspection), '/client/kontrole')

  const load = useCallback(async () => {
    const r = await fetch(`/api/kontrole/${id}`).catch(() => null)
    const j = await r?.json().catch(() => null)
    if (!r?.ok) return setError(j?.error ?? IT.errLoad)
    setData(j)
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  const patch = async (body: Record<string, unknown>) => {
    const r = await fetch(`/api/kontrole/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null)
    const j = await r?.json().catch(() => null)
    if (!r?.ok) return toast.error(j?.error ?? IT.errLoad)
    await load()
  }

  const setItem = (it: ItemView, state: ItemState) => patch({ item: { key: it.key, state } })

  const remove = async () => {
    if (!confirm(IT.deleteConfirm)) return
    const r = await fetch(`/api/kontrole/${id}`, { method: 'DELETE' }).catch(() => null)
    if (!r?.ok) return toast.error(IT.errLoad)
    toast.success(IT.deleted)
    router.push('/client/kontrole')
  }

  const exportZip = async () => {
    setZip(true)
    try {
      const r = await fetch(`/api/kontrole/${id}/paczka`, { method: 'POST' })
      const j = (await r.json().catch(() => ({}))) as { url?: string; error?: string }
      if (!r.ok || !j.url) throw new Error(j.error || IT.errLoad)
      window.location.href = `${j.url}?oryginal=1`
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setZip(false)
    }
  }

  if (mismatch) return <p className="p-6 text-sm text-muted-foreground">Przełączam firmę…</p>
  if (error) return <p className="p-6 text-sm text-red-600">{error}</p>
  if (!data)
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> {IT.loading}
      </div>
    )
  const k = data.inspection
  const { canEdit } = data
  const s = k.summary

  return (
    <div className="space-y-4">
      <DocumentsPageTabs />
      <Link href="/client/kontrole" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
        <ArrowLeft className="h-4 w-4" /> {IT.back}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold">{k.title}</h1>
          <p className="text-sm text-muted-foreground">
            {k.authority} · {k.templateLabel} · {periodLabel(k.period_from, k.period_to)}
            {k.deadline ? ` · ${IT.deadlineLabel(dateLabel(k.deadline))}` : ''} · {IT.source[k.source] ?? ''}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
            <span className={cn('rounded px-2 py-0.5', STATUS_STYLE.ok)}>
              {IT.itemStatus.ok}: {s.ok}
            </span>
            <span className={cn('rounded px-2 py-0.5', STATUS_STYLE.missing)}>
              {IT.itemStatus.missing}: {s.missing}
            </span>
            {s.requested > 0 && (
              <span className={cn('rounded px-2 py-0.5', STATUS_STYLE.requested)}>
                {IT.itemStatus.requested}: {s.requested}
              </span>
            )}
            {s.na > 0 && (
              <span className={cn('rounded px-2 py-0.5', STATUS_STYLE.na)}>
                {IT.itemStatus.na}: {s.na}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <Select value={k.status} onValueChange={v => void patch({ status: v })}>
              <SelectTrigger className="h-9 w-[210px]" aria-label={IT.setStatus}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {INSPECTION_STATUSES.map(st => (
                  <SelectItem key={st} value={st}>
                    {IT.statusLabel[st]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {canEdit && s.missing + s.requested > 0 && (
            <Button variant="outline" onClick={() => setRequest(true)}>
              <MailQuestion className="mr-1.5 h-4 w-4" /> {IT.requestMissing}
            </Button>
          )}
          <Button onClick={() => void exportZip()} disabled={zip} title={IT.exportHint}>
            {zip ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}
            {zip ? IT.exporting : IT.exportZip}
          </Button>
          {canEdit && (
            <Button variant="ghost" size="icon" onClick={() => void remove()} title={IT.delete} aria-label={IT.delete}>
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      {(data.notice || k.notice_summary) && (
        <Card>
          <CardContent className="space-y-1 p-4 text-sm">
            {data.notice && (
              <p>
                <FileText className="mr-1 inline h-4 w-4" />
                <b>{IT.notice}:</b>{' '}
                <Link href={`/client/documents?doc=${data.notice.id}`} className="text-primary hover:underline">
                  {data.notice.name || IT.open}
                </Link>
              </p>
            )}
            {k.notice_summary && (
              <p className="text-muted-foreground">
                <b>{IT.summary}:</b> {k.notice_summary}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      <h2 className="text-base font-semibold">{IT.requiredDocs}</h2>
      <div className="grid gap-2">
        {k.items.map(it => (
          <ItemCard
            key={it.key}
            it={it}
            canEdit={canEdit}
            inspectionId={id}
            companyId={activeCompany?.id ?? k.company_id}
            onState={st => void setItem(it, st)}
            onPick={() => setPicker(it.key)}
            onAdded={async docId => {
              await patch({ add_docs: { key: it.key, ids: [docId] } })
            }}
          />
        ))}
      </div>

      {picker && (
        <DocPicker
          companyId={k.company_id}
          onClose={() => setPicker(null)}
          onPick={async ids => {
            await patch({ add_docs: { key: picker, ids } })
            setPicker(null)
          }}
        />
      )}
      {request && (
        <RequestDialog
          inspectionId={id}
          missing={k.items.filter(i => i.status === 'missing' || i.status === 'requested').map(i => i.label)}
          onClose={async sent => {
            setRequest(false)
            if (sent) await load()
          }}
        />
      )}
    </div>
  )
}

function ItemCard(p: {
  it: ItemView
  canEdit: boolean
  inspectionId: string
  companyId: string
  onState: (s: ItemState) => void
  onPick: () => void
  onAdded: (docId: string) => Promise<void>
}) {
  const { it } = p
  const [open, setOpen] = useState(false)
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const Icon = it.status === 'ok' ? CheckCircle2 : it.status === 'na' ? MinusCircle : CircleDashed
  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    setUploading(true)
    try {
      for (const f of Array.from(files)) {
        const id = await uploadToDocuments(p.companyId, f)
        if (id) await p.onAdded(id)
      }
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setUploading(false)
    }
  }
  const records: LinkedRecord[] = it.records
  return (
    <Card className={cn(it.status === 'na' && 'opacity-60')}>
      <CardContent className="space-y-2 p-3">
        <div className="flex flex-wrap items-start gap-2">
          <Icon
            className={cn(
              'mt-0.5 h-5 w-5 shrink-0',
              it.status === 'ok'
                ? 'text-emerald-700 dark:text-emerald-400'
                : it.status === 'na'
                  ? 'text-muted-foreground'
                  : 'text-red-500',
            )}
          />
          <div className="min-w-0 flex-1">
            <p className="font-medium leading-tight">
              {it.label}{' '}
              <span className={cn('ml-1 rounded px-1.5 py-0.5 text-xs font-normal', STATUS_STYLE[it.status])}>
                {IT.itemStatus[it.status]}
                {it.status === 'ok' && it.found + it.manual.length > 0
                  ? ` · ${IT.found(it.found + it.manual.length)}`
                  : ''}
              </span>
            </p>
            {it.hint && <p className="text-xs text-muted-foreground">{it.hint}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {it.statement && (
              <Button asChild variant="outline" size="sm" className="h-8">
                <a
                  href={`/api/kontrole/${p.inspectionId}/oswiadczenie?item=${it.key}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <FileText className="mr-1 h-3.5 w-3.5" /> {IT.statementPdf}
                </a>
              </Button>
            )}
            {p.canEdit && it.status !== 'na' && (
              <>
                <input
                  ref={fileRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={e => void upload(e.target.files)}
                />
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                >
                  {uploading ? (
                    <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="mr-1 h-3.5 w-3.5" />
                  )}
                  {IT.addFile}
                </Button>
                <Button variant="ghost" size="sm" className="h-8" onClick={p.onPick}>
                  <Paperclip className="mr-1 h-3.5 w-3.5" /> {IT.pickDoc}
                </Button>
              </>
            )}
            {p.canEdit && (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 text-xs"
                onClick={() => p.onState({ ...it.state, na: !it.state.na })}
              >
                {it.state.na ? IT.applicable : IT.notApplicable}
              </Button>
            )}
          </div>
        </div>
        {(records.length > 0 || it.manual.length > 0) && it.status !== 'na' && (
          <div className="pl-7">
            {it.manual.map(r => (
              <div key={`m-${r.id}`} className="flex items-center gap-2 text-sm">
                <Link href={r.href} className="truncate text-primary hover:underline">
                  📎 {r.label}
                </Link>
                {r.date && <span className="text-xs text-muted-foreground">{dateLabel(r.date)}</span>}
                {p.canEdit && (
                  <button
                    type="button"
                    className="text-muted-foreground hover:text-red-600"
                    title={IT.removeDoc}
                    aria-label={IT.removeDoc}
                    onClick={() => p.onState({ ...it.state, docs: (it.state.docs ?? []).filter(d => d !== r.id) })}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
            {records.length > 0 && (
              <>
                <ul className="space-y-0.5">
                  {(open ? records : records.slice(0, 5)).map(r => (
                    <li key={r.id} className="flex flex-wrap items-center gap-x-2 text-sm">
                      <Link href={r.href} className="truncate text-primary hover:underline">
                        {r.label}
                      </Link>
                      {r.date && <span className="text-xs text-muted-foreground">{dateLabel(r.date)}</span>}
                      {r.amount != null && (
                        <span className="text-xs text-muted-foreground">{money(r.amount, r.currency)}</span>
                      )}
                    </li>
                  ))}
                </ul>
                <div className="mt-1 flex flex-wrap gap-3 text-xs">
                  {records.length > 5 && (
                    <button type="button" className="text-primary hover:underline" onClick={() => setOpen(o => !o)}>
                      {open ? '−' : `+${records.length - 5}`}
                    </button>
                  )}
                  {it.found > records.length && it.listHref && (
                    <Link href={it.listHref} className="text-primary hover:underline">
                      {IT.showMore(it.found - records.length)}
                    </Link>
                  )}
                  {it.listHref && (
                    <Link href={it.listHref} className="inline-flex items-center gap-1 text-primary hover:underline">
                      <FolderOpen className="h-3 w-3" /> {IT.openList} <ExternalLink className="h-3 w-3" />
                    </Link>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function DocPicker(p: { companyId: string; onClose: () => void; onPick: (ids: string[]) => Promise<void> }) {
  const [q, setQ] = useState('')
  const [list, setList] = useState<{ id: string; name: string; counterparty: string | null; date: string | null }[]>([])
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const t = setTimeout(async () => {
      const r = await fetch(
        `/api/kontrole/dokumenty?company_id=${encodeURIComponent(p.companyId)}&q=${encodeURIComponent(q)}`,
      ).catch(() => null)
      const j = await r?.json().catch(() => null)
      setList(j?.documents ?? [])
    }, 250)
    return () => clearTimeout(t)
  }, [q, p.companyId])
  return (
    <Dialog open onOpenChange={v => !v && p.onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{IT.pickDocTitle}</DialogTitle>
        </DialogHeader>
        <Input placeholder={IT.pickSearch} value={q} onChange={e => setQ(e.target.value)} autoFocus />
        <div className="max-h-[50vh] space-y-1 overflow-y-auto">
          {list.map(d => (
            <label key={d.id} className="flex cursor-pointer items-start gap-2 rounded p-1.5 text-sm hover:bg-muted/50">
              <input
                type="checkbox"
                className="mt-1"
                checked={sel.has(d.id)}
                onChange={e => {
                  const n = new Set(sel)
                  if (e.target.checked) n.add(d.id)
                  else n.delete(d.id)
                  setSel(n)
                }}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{d.name}</span>
                <span className="text-xs text-muted-foreground">
                  {[d.counterparty, d.date ? dateLabel(d.date) : null].filter(Boolean).join(' · ')}
                </span>
              </span>
            </label>
          ))}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={p.onClose}>
            {IT.cancel}
          </Button>
          <Button
            disabled={!sel.size || busy}
            onClick={async () => {
              setBusy(true)
              await p.onPick([...sel])
              setBusy(false)
            }}
          >
            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            {IT.pickSave} {sel.size ? `(${sel.size})` : ''}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function RequestDialog(p: { inspectionId: string; missing: string[]; onClose: (sent: boolean) => void }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async () => {
    setBusy(true)
    const r = await fetch(`/api/kontrole/${p.inspectionId}/prosba`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    }).catch(() => null)
    const j = await r?.json().catch(() => null)
    setBusy(false)
    if (!r?.ok) return toast.error(j?.error ?? IT.errLoad)
    toast.success(j?.count ? IT.requestSent(j.count) : IT.nothingMissing)
    p.onClose(true)
  }
  return (
    <Dialog open onOpenChange={v => !v && p.onClose(false)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{IT.requestTitle}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">{IT.requestHint}</p>
        <ul className="list-disc space-y-0.5 pl-5 text-sm">
          {p.missing.map(m => (
            <li key={m}>{m}</li>
          ))}
        </ul>
        <Textarea rows={3} placeholder={IT.requestNote} value={note} onChange={e => setNote(e.target.value)} />
        <DialogFooter>
          <Button variant="ghost" onClick={() => p.onClose(false)}>
            {IT.cancel}
          </Button>
          <Button disabled={busy} onClick={() => void send()}>
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />}
            {IT.requestSend}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
