'use client'

import { useEffect, useRef, useState } from 'react'
import { FileSearch, Loader2, Sparkles, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { appendUploadFile } from '@/lib/storage/staged-upload'
import type { ExtraItem, InspectionTemplate, NoticeProposal } from '@/lib/inspections/core'
import { IT, ITEMS } from '@/lib/inspections/texts'

/** Wgrywa plik do Moich dokumentów (rodzaj „Inne”) i zwraca id dokumentu (także gdy plik już był). */
export async function uploadToDocuments(companyId: string, file: File): Promise<string | null> {
  const fd = new FormData()
  fd.append('companyId', companyId)
  fd.append('documentType', 'other')
  await appendUploadFile(fd, companyId, file)
  const r = await fetch('/api/documents/upload', { method: 'POST', body: fd })
  const j = (await r.json().catch(() => ({}))) as {
    document?: { id?: string } | null
    error?: string
    message?: string
  }
  if (!r.ok) throw new Error(j.error || IT.errLoad)
  return j.document?.id ?? null
}

const yearStart = () => `${new Date().getFullYear() - 1}-01-01`
const yearEnd = () => `${new Date().getFullYear() - 1}-12-31`

/**
 * „Nowa kontrola”: rodzaj z szablonu + okres od–do, albo pismo / mail o kontroli (plik, dokument z Moich dokumentów
 * – ?z_dokumentu=…, wklejona treść) → MiSKa wypełnia rodzaj, okres, termin i dodatkowe dokumenty.
 * Plik identyczny w PL, SK i UA (teksty w lib/inspections/texts.ts).
 */
export function NewInspectionDialog(p: {
  open: boolean
  onOpenChange: (v: boolean) => void
  companyId: string
  templates: InspectionTemplate[]
  /** Dokument z Moich dokumentów do odczytu od razu (z „Co z tym zrobić?”) */
  noticeDocumentId?: string | null
  /** Od razu sekcja pisma (przycisk „Wgraj pismo lub maila”) */
  startWithNotice?: boolean
  /** Od razu wybrany rodzaj (np. eksport_danych z przycisku „Eksport danych firmy”) */
  initialKind?: string
  onCreated: (id: string) => void
}) {
  const [kind, setKind] = useState(p.initialKind ?? p.templates[0]?.key ?? '')
  const [title, setTitle] = useState('')
  const [authority, setAuthority] = useState('')
  const [from, setFrom] = useState(yearStart())
  const [to, setTo] = useState(yearEnd())
  const [deadline, setDeadline] = useState('')
  const [notice, setNotice] = useState(!!p.startWithNotice || !!p.noticeDocumentId)
  const [text, setText] = useState('')
  const [docId, setDocId] = useState<string | null>(p.noticeDocumentId ?? null)
  const [summary, setSummary] = useState<string | null>(null)
  const [extra, setExtra] = useState<ExtraItem[]>([])
  const [onlyItems, setOnlyItems] = useState<string[] | null>(null)
  const [busy, setBusy] = useState<'analyze' | 'create' | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const autoRan = useRef(false)

  useEffect(() => {
    if (!p.open) return
    setNotice(!!p.startWithNotice || !!p.noticeDocumentId)
    setDocId(p.noticeDocumentId ?? null)
  }, [p.open, p.startWithNotice, p.noticeDocumentId])

  const apply = (pr: NoticeProposal) => {
    setKind(pr.kind)
    if (pr.title) setTitle(pr.title)
    if (pr.authority) setAuthority(pr.authority)
    if (pr.from) setFrom(pr.from)
    if (pr.to) setTo(pr.to)
    if (pr.deadline) setDeadline(pr.deadline)
    setSummary(pr.summary)
    setExtra(pr.extra)
    setOnlyItems(pr.items.length ? pr.items : null)
  }

  const analyze = async (documentId: string | null, pasted: string) => {
    setBusy('analyze')
    try {
      const r = await fetch('/api/kontrole/analiza', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: p.companyId, document_id: documentId, text: pasted }),
      })
      const j = (await r.json().catch(() => ({}))) as { proposal?: NoticeProposal; ai?: boolean; error?: string }
      if (!r.ok || !j.proposal) throw new Error(j.error || IT.errLoad)
      apply(j.proposal)
      toast.success(IT.analyzed)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  useEffect(() => {
    if (p.open && p.noticeDocumentId && !autoRan.current) {
      autoRan.current = true
      void analyze(p.noticeDocumentId, '')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.open, p.noticeDocumentId])

  const onFile = async (f: File | undefined) => {
    if (!f) return
    setBusy('analyze')
    try {
      const id = await uploadToDocuments(p.companyId, f)
      setDocId(id)
      setBusy(null)
      await analyze(id, text)
    } catch (e) {
      toast.error((e as Error).message)
      setBusy(null)
    }
  }

  const create = async () => {
    if (!kind) return toast.error(IT.kindMissing)
    if (!from || !to) return toast.error(IT.periodMissing)
    if (to < from) return toast.error(IT.periodBad)
    setBusy('create')
    try {
      const r = await fetch('/api/kontrole', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: p.companyId,
          kind,
          title,
          authority,
          from,
          to,
          deadline: deadline || null,
          notice_document_id: docId,
          notice_summary: summary,
          extra,
          only_items: onlyItems,
        }),
      })
      const j = (await r.json().catch(() => ({}))) as { inspection?: { id: string }; error?: string }
      if (!r.ok || !j.inspection) throw new Error(j.error || IT.errLoad)
      p.onCreated(j.inspection.id)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const tpl = p.templates.find(t => t.key === kind)
  // Eksport danych firmy: bez pisma, urzędu i terminu – tylko okres
  const isExport = kind === 'eksport_danych'

  return (
    <Dialog open={p.open} onOpenChange={p.onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{isExport ? IT.exportData : IT.newInspection}</DialogTitle>
        </DialogHeader>

        <div className={isExport ? 'hidden' : 'rounded-md border border-dashed p-3'}>
          {!notice ? (
            <Button variant="outline" size="sm" onClick={() => setNotice(true)}>
              <FileSearch className="mr-1.5 h-4 w-4" />
              {IT.fromNotice}
            </Button>
          ) : (
            <div className="space-y-2">
              <p className="text-sm font-medium">{IT.noticeTitle}</p>
              <p className="text-xs text-muted-foreground">{IT.noticeHint}</p>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept="application/pdf,image/*,.eml"
                  className="hidden"
                  onChange={e => void onFile(e.target.files?.[0])}
                />
                <Button variant="outline" size="sm" disabled={!!busy} onClick={() => fileRef.current?.click()}>
                  <Upload className="mr-1.5 h-4 w-4" />
                  {IT.chooseFile}
                </Button>
                {docId && <span className="text-xs text-emerald-700">✓ {IT.notice}</span>}
              </div>
              <Textarea
                rows={3}
                placeholder={IT.pasteText}
                value={text}
                onChange={e => setText(e.target.value)}
                className="text-sm"
              />
              <Button size="sm" disabled={!!busy || (!text.trim() && !docId)} onClick={() => void analyze(docId, text)}>
                {busy === 'analyze' ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="mr-1.5 h-4 w-4" />
                )}
                {busy === 'analyze' ? IT.analyzing : IT.analyze}
              </Button>
              {summary && (
                <div className="rounded bg-violet-50 p-2 text-xs text-violet-900 dark:bg-violet-950/40 dark:text-violet-200">
                  <b>{IT.summary}:</b> {summary}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="grid gap-3">
          <div>
            <Label>{IT.kind}</Label>
            <Select value={kind} onValueChange={setKind}>
              <SelectTrigger aria-label={IT.kind}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {p.templates.map(t => (
                  <SelectItem key={t.key} value={t.key}>
                    {t.label} – {t.authority}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {tpl && <p className="mt-1 text-xs text-muted-foreground">{tpl.description}</p>}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>{IT.periodFrom}</Label>
              <Input aria-label={IT.periodFrom} type="date" value={from} onChange={e => setFrom(e.target.value)} />
            </div>
            <div>
              <Label>{IT.periodTo}</Label>
              <Input aria-label={IT.periodTo} type="date" value={to} onChange={e => setTo(e.target.value)} />
            </div>
          </div>
          <div>
            <Label>{IT.titleField}</Label>
            <Input
              aria-label={IT.titleField}
              value={title}
              placeholder={IT.titlePlaceholder}
              onChange={e => setTitle(e.target.value)}
            />
          </div>
          <div className={isExport ? 'hidden' : 'grid grid-cols-2 gap-2'}>
            <div>
              <Label>{IT.authority}</Label>
              <Input
                aria-label={IT.authority}
                value={authority}
                placeholder={tpl?.authority}
                onChange={e => setAuthority(e.target.value)}
              />
            </div>
            <div>
              <Label>{IT.deadline}</Label>
              <Input
                aria-label={IT.deadline}
                type="date"
                value={deadline}
                onChange={e => setDeadline(e.target.value)}
              />
            </div>
          </div>
          {(onlyItems?.length || extra.length > 0) && (
            <div className="rounded bg-muted/60 p-2 text-xs">
              <b>{IT.requiredDocs}:</b>{' '}
              {[...(onlyItems ?? []).map(k => ITEMS[k]?.label).filter(Boolean), ...extra.map(e => e.label)].join('; ')}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => p.onOpenChange(false)}>
            {IT.cancel}
          </Button>
          <Button disabled={!!busy} onClick={() => void create()}>
            {busy === 'create' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            {busy === 'create' ? IT.creating : isExport ? IT.exportCreate : IT.create}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
