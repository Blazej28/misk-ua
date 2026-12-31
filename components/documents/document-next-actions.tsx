'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  BadgeCheck,
  Briefcase,
  Calculator,
  Check,
  ClipboardCheck,
  ExternalLink,
  FileText,
  Trash2,
  X,
  FolderOpen,
  Forward,
  Loader2,
  Receipt,
  Send,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Stamp,
  UserPlus,
  Landmark,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { ProjectSelect, type ProjectChoice } from '@/components/invoicing/project-select'
import { AddToWorkerDialog, type ToWorkerSource } from '@/components/documents/add-to-worker-dialog'
import { MoveToProtocolsDialog, invoiceFromDocument } from '@/components/documents/protocol-actions'
import { DocumentFolderDialog, useDocumentFolders } from '@/components/documents/document-folders'
import { StampPdfDialog, type StampSource } from '@/components/stamps/stamp-pdf-dialog'
import { DocThumb } from '@/components/documents/doc-thumb'
import { availableActions, rankActions, type DocAction, type DocKind } from '@/lib/documents/next-actions-core'
import { NA, NA_LOCALE, NA_SRV } from '@/lib/documents/next-actions-texts'
import { applyLearned } from '@/lib/documents/doc-decisions'
import { LT } from '@/lib/licenses/texts'

interface Target {
  id: string
  label: string
}

export interface NextActionsInfo {
  id: string
  name: string
  mime: string
  fileUrl: string | null
  documentType: string
  kind: DocKind
  confident: boolean
  done: {
    purchase: string | null
    sales: string | null
    policy: Target | null
    project: Target | null
    /** Nazwa licencji, gdy dokument jest już w Moje dokumenty → Licencje */
    license?: string | null
  }
  suggest: { policy?: Target; worker?: Target; project?: Target }
  /** Tak ta firma robiła z podobnymi dokumentami (2 zgodne decyzje) */
  learned?: DocAction | null
}

interface Can {
  policies: boolean
  licenses?: boolean
  hr: boolean
  invoices: boolean
  protocols: boolean
  folders: boolean
  projects: boolean
}

/** Kontekst Poczty: temat i nadawca do rozpoznania, przesłanie dalej mailem i okno protokołu z odpowiedzią. */
export interface NextActionsMail {
  texts: string[]
  onMail: (docIds: string[]) => void
  onProtocol?: (docId: string) => void
}

const ICONS: Record<DocAction, typeof FileText> = {
  save: Check,
  purchase: ShoppingCart,
  invoice: Receipt,
  protocol: ClipboardCheck,
  policy: ShieldCheck,
  license: BadgeCheck,
  worker: UserPlus,
  contract: FolderOpen,
  project: Briefcase,
  coworker: Send,
  mail: Forward,
  sign: Stamp,
  tax: Calculator,
  inspection: Landmark,
}

/** Akcje z oknem dla jednego pliku (przy kilku dokumentach trzeba wybrać, którego). */
const SINGLE: DocAction[] = ['invoice', 'protocol', 'sign', 'contract', 'inspection']
const READABLE = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp']
const isPdf = (d: NextActionsInfo) => d.mime === 'application/pdf' || /\.pdf$/i.test(d.name)
const isReadable = (d: NextActionsInfo) => READABLE.includes(d.mime) || /\.(pdf|jpe?g|png|webp)$/i.test(d.name)

async function postJson<T>(url: string, body: unknown, method = 'POST'): Promise<T> {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const j = await res.json().catch(() => ({}))
  if (!res.ok || j.success === false) throw new Error(j.error || NA.errGeneric)
  return j as T
}

/**
 * „Co z tym zrobić?” – po zapisie pliku w Moich dokumentach MiSKa mówi, co to jest, i proponuje akcje
 * (Zakupy, polisa, kartoteka pracownika, protokół, projekt, umowa, współpracownik, mail, podpis, Podatki).
 * Przy kilku dokumentach naraz jedna akcja dla wszystkich. Okno zostaje otwarte – można zrobić kilka rzeczy.
 */
export function DocumentNextActions({
  companyId,
  docIds,
  mail,
  preselect,
  suspended = false,
  onDeleted,
  onClose,
}: {
  companyId: string
  docIds: string[]
  mail?: NextActionsMail
  /** Akcja wybrana od razu (np. polecenie dla MiSKi w czacie) */
  preselect?: DocAction | null
  /** Okno chowa się na chwilę (np. otwarte okno protokołu), stan zostaje */
  suspended?: boolean
  /** Dokument usunięty z Moich dokumentów z poziomu okna */
  onDeleted?: (id: string) => void
  onClose: () => void
}) {
  const open = docIds.length > 0
  const [docs, setDocs] = useState<NextActionsInfo[] | null>(null)
  const [can, setCan] = useState<Can | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<DocAction | null>(null)
  const [done, setDone] = useState<Partial<Record<DocAction, string>>>({})
  const [pick, setPick] = useState<DocAction | null>(null)
  const [dialog, setDialog] = useState<{ action: DocAction; ids: string[] } | null>(null)
  // kilka dokumentów: zaznaczenie, usunięte z listy, co zrobiono z którym plikiem
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [removed, setRemoved] = useState<Set<string>>(new Set())
  const [docDone, setDocDone] = useState<Record<string, string[]>>({})
  const [confirmDel, setConfirmDel] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [hover, setHover] = useState<{ id: string; top: number } | null>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const key = docIds.join(',')

  useEffect(() => {
    if (!key) return
    setDocs(null)
    setCan(null)
    setError(null)
    setDone({})
    setPick(null)
    setDialog(null)
    setRemoved(new Set())
    setDocDone({})
    setConfirmDel(null)
    setHover(null)
    let cancelled = false
    postJson<{ documents: NextActionsInfo[]; can: Can }>('/api/documents/next-actions', {
      companyId,
      ids: key.split(','),
      texts: mail?.texts ?? [],
    })
      .then(r => {
        if (cancelled) return
        setDocs(r.documents)
        setCan(r.can)
        setSel(new Set(r.documents.map(d => d.id)))
      })
      .catch(e => !cancelled && setError((e as Error).message))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, companyId])

  const list = useMemo(() => (docs ?? []).filter(d => !removed.has(d.id)), [docs, removed])
  const chosen = useMemo(() => list.filter(d => sel.has(d.id)), [list, sel])
  const many = list.length > 1
  const manyChosen = chosen.length > 1
  const actions = useMemo(() => {
    if (!docs || !can) return { top: [] as DocAction[], rest: [] as DocAction[], learned: null as DocAction | null }
    const base = chosen.length ? chosen : list
    const avail = availableActions({
      canInvoice: can.invoices,
      canProtocols: can.protocols,
      canHr: can.hr,
      canPolicies: can.policies,
      canLicenses: !!can.licenses,
      canFolders: can.folders,
      canProjects: can.projects,
      inMail: !!mail,
      allPdf: base.length > 1 ? base.some(isPdf) : base.every(isPdf),
      allReadable: base.length > 1 ? base.some(isReadable) : base.every(isReadable),
      many: base.length > 1,
    })
    // MiSKa pamięta, co ta firma robi z takimi dokumentami – ta akcja na pierwszym miejscu
    return applyLearned(
      rankActions(base, avail),
      base.map(d => d.learned ?? null),
    )
  }, [docs, can, mail, chosen, list])

  // polecenie z czatu MiSKi: od razu właściwa akcja
  useEffect(() => {
    if (preselect && docs && can && [...actions.top, ...actions.rest].includes(preselect)) void run(preselect)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preselect, docs, can])

  /** Zrobione: znaczek przy akcji i przy każdym pliku; przy kilku plikach odznaczamy zrobione, żeby od razu wybrać kolejne. */
  const mark = (a: DocAction, note: string, ids?: string[]) => {
    setDone(d => ({ ...d, [a]: note }))
    // MiSKa zapamiętuje wybór (w tle, błąd niczego nie blokuje)
    if (ids?.length)
      void fetch('/api/documents/next-actions/learn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, ids, action: a, texts: mail?.texts ?? [] }),
      }).catch(() => {})
    if (!ids?.length) return
    const label = note ? `${NA.doneAction[a]}: ${note}` : NA.doneAction[a]
    setDocDone(m => {
      const next = { ...m }
      for (const id of ids) next[id] = [...(next[id] ?? []).filter(x => x !== label), label]
      return next
    })
    if (list.length > 1) {
      setSel(prev => {
        const left = new Set([...prev].filter(id => !ids.includes(id)))
        if (left.size) return left
        // wszystko zaznaczone zrobione → zaznacz pliki, z którymi jeszcze nic się nie stało
        return new Set(list.filter(d => !ids.includes(d.id) && !docDone[d.id]?.length).map(d => d.id))
      })
    }
  }
  const eligible = (a: DocAction) =>
    chosen.filter(d =>
      a === 'sign' ? isPdf(d) : a === 'invoice' || a === 'protocol' || a === 'purchase' ? isReadable(d) : true,
    )

  const run = async (a: DocAction, only?: string) => {
    if (!docs) return
    const targets = only ? list.filter(d => d.id === only) : eligible(a)
    if (!targets.length) return
    if (SINGLE.includes(a) && targets.length > 1) return setPick(a)
    setPick(null)
    const ids = targets.map(d => d.id)
    switch (a) {
      case 'save':
        toast.success(ids.length > 1 ? NA.savedNoteMany(ids.length) : NA.savedNote, {
          action: { label: NA.openDocuments, onClick: () => window.open(`/client/documents?doc=${ids[0]}`, '_blank') },
        })
        if (!many) return onClose()
        return mark(a, '', ids)
      case 'mail':
        mail?.onMail(ids)
        return mark(a, '', ids)
      case 'inspection':
        // Мої документи → «Перевірка від держоргану»: MiSKA читає лист і пропонує перевірку (вид, період, документи)
        window.open(`/client/kontrole?z_dokumentu=${ids[0]}`, '_blank')
        return mark(a, '', ids)
      case 'purchase': {
        setBusy(a)
        const tid = toast.loading(NA.purchaseBusy)
        let ok = 0
        let last: string | null = null
        const okIds: string[] = []
        for (const d of targets) {
          try {
            const r = await postJson<{ invoiceId?: string }>(`/api/documents/${d.id}/action`, { action: 'to_cost' })
            ok++
            okIds.push(d.id)
            last = r.invoiceId ?? last
          } catch (e) {
            toast.error(`${d.name}: ${(e as Error).message}`)
          }
        }
        setBusy(null)
        if (!ok) return toast.dismiss(tid)
        toast.success(targets.length > 1 ? `${NA.purchaseDone}. ${NA.partial(ok, targets.length)}` : NA.purchaseDone, {
          id: tid,
          action: last
            ? { label: NA.purchaseOpen, onClick: () => window.open(`/ksef/${last}?from=invoices`, '_blank') }
            : undefined,
          duration: 8000,
        })
        return mark(a, '', okIds)
      }
      case 'invoice': {
        setBusy(a)
        const tid = toast.loading(NA.invoiceBusy)
        try {
          const r = await invoiceFromDocument(ids[0])
          toast.success(NA.invoiceDone, { id: tid })
          window.open(`/invoices/sales/${r.invoiceId}`, '_blank')
          mark(a, '', ids)
        } catch (e) {
          toast.error((e as Error).message, { id: tid, duration: 10000 })
        } finally {
          setBusy(null)
        }
        return
      }
      case 'license': {
        setBusy(a)
        const tid = toast.loading(LT.reading)
        const okIds: string[] = []
        let last = ''
        for (const d of targets) {
          try {
            const r = await postJson<{ message: string; license: { name: string } }>('/api/licencje', {
              company_id: companyId,
              document_id: d.id,
            })
            okIds.push(d.id)
            last = r.message
          } catch (e) {
            toast.error(`${d.name}: ${(e as Error).message}`)
          }
        }
        setBusy(null)
        if (!okIds.length) return toast.dismiss(tid)
        toast.success(targets.length > 1 ? `${last} ${NA.partial(okIds.length, targets.length)}` : last, {
          id: tid,
          action: { label: LT.title, onClick: () => window.open('/client/licenses', '_blank') },
          duration: 8000,
        })
        return mark(a, '', okIds)
      }
      case 'protocol':
        if (mail?.onProtocol) {
          // okno protokołu z Poczty; to okno chowa się na ten czas i wraca z resztą dokumentów
          mail.onProtocol(ids[0])
          if (!many) return onClose()
          return mark(a, '', ids)
        }
        return setDialog({ action: a, ids })
      default:
        return setDialog({ action: a, ids })
    }
  }

  const docName = (id: string) => docs?.find(d => d.id === id)?.name ?? ''
  const suggestFor = (a: DocAction): Target | undefined => {
    const s = (chosen.length ? chosen : list)
      .map(d =>
        a === 'policy'
          ? d.suggest.policy
          : a === 'worker'
            ? d.suggest.worker
            : a === 'project'
              ? d.suggest.project
              : undefined,
      )
      .find(Boolean)
    return s
  }
  const targetLine = (a: DocAction) => {
    const t = suggestFor(a)
    if (!t) return null
    return a === 'policy'
      ? NA.target.policy(t.label)
      : a === 'worker'
        ? NA.target.worker(t.label)
        : a === 'project'
          ? NA.target.project(t.label)
          : null
  }

  const card = (a: DocAction, big: boolean) => {
    const Icon = ICONS[a]
    const isDone = done[a] !== undefined
    const target = targetLine(a)
    const n = eligible(a).length
    return (
      <button
        key={a}
        type="button"
        disabled={!!busy || !chosen.length}
        onClick={() => run(a)}
        className={`group flex w-full items-start gap-3 rounded-xl border text-left transition hover:border-primary/50 hover:bg-primary/[0.03] disabled:opacity-60 ${
          big ? 'bg-gradient-to-br from-primary/[0.06] to-transparent p-3 shadow-sm' : 'p-2.5'
        } ${isDone ? 'border-emerald-300 bg-emerald-50/60 dark:bg-emerald-950/20' : ''}`}
      >
        <span
          className={`flex shrink-0 items-center justify-center rounded-lg ${big ? 'h-9 w-9 bg-primary/10 text-primary' : 'h-7 w-7 bg-muted text-muted-foreground'}`}
        >
          {busy === a ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : isDone ? (
            <Check className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
          ) : (
            <Icon className="h-4 w-4" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block font-medium leading-tight ${big ? 'text-[14px]' : 'text-[13px]'}`}>
            {a === 'protocol' && !mail ? NA.action.protocolMove : NA.action[a]}
            {manyChosen && n > 1 && !SINGLE.includes(a) && a !== 'save' && (
              <span className="font-normal text-muted-foreground"> · {NA.forAll(n)}</span>
            )}
          </span>
          {target && <span className="mt-0.5 block truncate text-[12px] font-medium text-primary">→ {target}</span>}
          {big && (
            <span className="mt-0.5 block text-[12px] leading-snug text-muted-foreground">
              {a === 'protocol' && !mail ? NA.actionHint.protocolMove : NA.actionHint[a]}
            </span>
          )}
          {big && actions.learned === a && (
            <span className="mt-0.5 block text-[12px] font-medium text-emerald-700">★ {NA.learnedHint}</span>
          )}
          {isDone && done[a] && <span className="mt-0.5 block text-[12px] text-emerald-700">✓ {done[a]}</span>}
        </span>
      </button>
    )
  }

  const kindsLine = () => {
    if (!list.length) return null
    if (!many) {
      const d = list[0]
      return d.confident && d.kind !== 'other' ? NA.looksLike(NA.kind[d.kind] ?? d.kind) : NA.unsure
    }
    return null
  }

  const doneChips = (d: NextActionsInfo) => {
    const chips: string[] = []
    if (d.done.purchase || (['cost_invoice', 'receipt'].includes(d.documentType) && d.kind !== 'policy'))
      chips.push(NA.doneLabel.purchase)
    if (d.done.sales) chips.push(NA.doneLabel.sales)
    if (d.done.license) chips.push(`${NA.doneLabel.license}: ${d.done.license}`)
    if (d.done.policy) chips.push(`${NA.doneLabel.policy}${d.done.policy.label ? `: ${d.done.policy.label}` : ''}`)
    if (d.done.project?.label) chips.push(d.done.project.label)
    for (const c of docDone[d.id] ?? []) if (!chips.includes(c)) chips.push(c)
    return chips
  }

  const toggle = (id: string) =>
    setSel(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const dropFromList = (id: string) => {
    setRemoved(r => new Set(r).add(id))
    setSel(prev => {
      const next = new Set(prev)
      next.delete(id)
      return next
    })
    setHover(null)
  }
  const deleteDoc = async (id: string) => {
    setDeleting(id)
    try {
      const res = await fetch(`/api/documents/${id}`, { method: 'DELETE' })
      const j = await res.json().catch(() => ({}))
      if (!res.ok || j.success === false) throw new Error(j.error || NA.errGeneric)
      toast.success(NA.deleted(docName(id)))
      onDeleted?.(id)
      dropFromList(id)
      if (list.length <= 1) onClose()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setDeleting(null)
      setConfirmDel(null)
    }
  }
  const showPreview = (id: string, el: HTMLElement) => {
    if (typeof window === 'undefined' || window.innerWidth < 1024) return
    setHover({ id, top: el.getBoundingClientRect().top })
  }
  const hoverDoc = hover ? list.find(d => d.id === hover.id) : undefined
  const previewPos = (() => {
    const box = contentRef.current?.getBoundingClientRect()
    if (!box || !hover || typeof window === 'undefined') return null
    const w = 360
    const left =
      box.right + 16 + w <= window.innerWidth ? box.right + 16 : box.left - 16 - w >= 0 ? box.left - 16 - w : null
    if (left === null) return null
    const top = Math.max(16, Math.min(hover.top - 40, window.innerHeight - 520))
    return { left, top, w }
  })()

  const docRow = (d: NextActionsInfo) => {
    const chips = doneChips(d)
    const checked = sel.has(d.id)
    return (
      <div
        key={d.id}
        onMouseEnter={e => showPreview(d.id, e.currentTarget)}
        onMouseLeave={() => setHover(h => (h?.id === d.id ? null : h))}
        className={`group flex items-center gap-2.5 rounded-lg border bg-background p-2 transition ${many && checked ? 'border-primary/50 ring-1 ring-primary/20' : ''} ${many && !checked ? 'opacity-70' : ''}`}
      >
        {many && (
          <input
            type="checkbox"
            checked={checked}
            onChange={() => toggle(d.id)}
            aria-label={NA.selectDoc}
            className="h-4 w-4 shrink-0 cursor-pointer accent-primary"
          />
        )}
        <button
          type="button"
          title={NA.openFile}
          onClick={() => d.fileUrl && window.open(d.fileUrl, '_blank')}
          className="shrink-0"
        >
          <DocThumb doc={d} width={44} className="h-[58px] w-[44px]" />
        </button>
        <div className="min-w-0 flex-1 cursor-default" onClick={() => many && toggle(d.id)}>
          <p className="truncate text-[13px] font-medium">{d.name}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-1">
            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
              {d.confident ? NA.kind[d.kind] : NA.kind.other}
            </span>
            {chips.map(c => (
              <span
                key={c}
                className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200"
              >
                ✓ {c}
              </span>
            ))}
          </div>
        </div>
        {confirmDel === d.id ? (
          <div className="flex shrink-0 items-center gap-1">
            <span className="hidden text-[12px] text-red-700 sm:inline">{NA.deleteConfirm}</span>
            <Button
              size="sm"
              variant="destructive"
              className="h-7 px-2 text-xs"
              disabled={deleting === d.id}
              onClick={() => deleteDoc(d.id)}
            >
              {deleting === d.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : NA.deleteYes}
            </Button>
            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setConfirmDel(null)}>
              {NA.deleteNo}
            </Button>
          </div>
        ) : (
          <div className="flex shrink-0 items-center gap-0.5 sm:opacity-60 sm:group-hover:opacity-100">
            {d.fileUrl && (
              <button
                type="button"
                title={NA.openFile}
                onClick={() => window.open(d.fileUrl as string, '_blank')}
                className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              title={NA.deleteDoc}
              onClick={() => setConfirmDel(d.id)}
              className="rounded p-1.5 text-muted-foreground hover:bg-red-50 hover:text-red-600"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
            {many && (
              <button
                type="button"
                title={NA.removeFromList}
                onClick={() => dropFromList(d.id)}
                className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      </div>
    )
  }

  const sub = dialog
  const firstSub = sub ? docs?.find(d => d.id === sub.ids[0]) : undefined

  return (
    <>
      <Dialog open={open && !sub && !suspended} onOpenChange={o => !o && !busy && onClose()}>
        <DialogContent ref={contentRef} className="max-h-[90dvh] overflow-y-auto sm:max-w-xl [&>*]:min-w-0">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-fuchsia-500 to-indigo-500 text-white shadow">
                <Sparkles className="h-4 w-4" />
              </span>
              {many ? NA.titleMany(list.length) : NA.title}
            </DialogTitle>
            <DialogDescription className="break-words">
              {many ? NA.savedNoteMany(list.length) : NA.savedNote}
            </DialogDescription>
          </DialogHeader>

          {error ? (
            <p className="text-sm text-red-600">{error}</p>
          ) : !docs || !can ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              {NA.thinking}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Co rozpoznała MiSKa: miniaturki, zaznaczanie, podgląd po najechaniu, usuwanie */}
              <div className="space-y-1.5 rounded-xl bg-muted/50 p-2.5 text-sm">
                {kindsLine() && <p className="px-0.5 font-medium">{kindsLine()}</p>}
                {many && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                    <p className="font-medium">{NA.selectedOf(chosen.length, list.length)}</p>
                    <div className="flex gap-1 text-[12px]">
                      <button
                        type="button"
                        className="rounded px-1.5 py-0.5 text-primary hover:bg-primary/10"
                        onClick={() => setSel(new Set(list.map(d => d.id)))}
                      >
                        {NA.selectAll}
                      </button>
                      <button
                        type="button"
                        className="rounded px-1.5 py-0.5 text-primary hover:bg-primary/10"
                        onClick={() => setSel(new Set(list.filter(d => !doneChips(d).length).map(d => d.id)))}
                      >
                        {NA.selectNotDone}
                      </button>
                      <button
                        type="button"
                        className="rounded px-1.5 py-0.5 text-muted-foreground hover:bg-muted"
                        onClick={() => setSel(new Set())}
                      >
                        {NA.selectNone}
                      </button>
                    </div>
                  </div>
                )}
                <div className="max-h-[260px] space-y-1.5 overflow-y-auto">{list.map(docRow)}</div>
                {many && (
                  <p className="px-0.5 text-[12px] text-muted-foreground">
                    {chosen.length ? NA.multiHint : NA.noneSelected}
                  </p>
                )}
              </div>

              {pick ? (
                <div className="space-y-2">
                  <p className="text-sm font-medium">
                    {NA.action[pick]}: {NA.perDocHint}
                  </p>
                  {eligible(pick).map(d => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => run(pick, d.id)}
                      className="flex w-full items-center gap-2 rounded-lg border p-2 text-left text-sm hover:border-primary/50"
                    >
                      <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="truncate">{d.name}</span>
                    </button>
                  ))}
                  <Button size="sm" variant="ghost" onClick={() => setPick(null)}>
                    {NA.close}
                  </Button>
                </div>
              ) : (
                <>
                  {!!actions.top.length && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        {NA.proposeHead}
                      </p>
                      <div className="grid gap-2">{actions.top.map(a => card(a, true))}</div>
                    </div>
                  )}
                  <div className="space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {actions.top.length ? NA.otherHead : NA.allHead}
                    </p>
                    <div className="grid gap-1.5 sm:grid-cols-2">
                      {actions.rest.map(a => card(a, !actions.top.length))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => window.open(`/client/documents${docIds[0] ? `?doc=${docIds[0]}` : ''}`, '_blank')}
            >
              {NA.openDocuments}
            </Button>
            <Button onClick={onClose} disabled={!!busy}>
              {NA.done}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Okna akcji (istniejące okna Moich dokumentów + polisa, projekt, współpracownik, Podatki) */}
      {sub?.action === 'policy' && (
        <PolicyDialog
          companyId={companyId}
          ids={sub.ids}
          suggested={suggestFor('policy') ?? null}
          onClose={() => setDialog(null)}
          onDone={label => {
            mark('policy', label, sub.ids)
            setDialog(null)
          }}
        />
      )}
      {sub?.action === 'project' && (
        <ProjectDialog
          companyId={companyId}
          ids={sub.ids}
          suggested={suggestFor('project')?.id ?? null}
          onClose={() => setDialog(null)}
          onDone={label => {
            mark('project', label, sub.ids)
            setDialog(null)
          }}
        />
      )}
      {sub?.action === 'coworker' && (
        <CoworkerDialog
          ids={sub.ids}
          onClose={() => setDialog(null)}
          onDone={label => {
            mark('coworker', label, sub.ids)
            setDialog(null)
          }}
        />
      )}
      {sub?.action === 'tax' && (
        <TaxDialog
          ids={sub.ids}
          onClose={() => setDialog(null)}
          onDone={label => {
            mark('tax', label, sub.ids)
            setDialog(null)
          }}
        />
      )}
      <AddToWorkerDialog
        companyId={companyId}
        source={
          sub?.action === 'worker'
            ? ({
                id: sub.ids[0],
                name: sub.ids.length > 1 ? sub.ids.map(docName).join(', ') : docName(sub.ids[0]),
                ids: sub.ids,
                suggestWorkerId: suggestFor('worker')?.id,
              } satisfies ToWorkerSource)
            : null
        }
        onSaved={who => sub && mark('worker', who, sub.ids)}
        onClose={() => setDialog(null)}
      />
      <MoveToProtocolsDialog
        doc={sub?.action === 'protocol' && firstSub ? { id: firstSub.id, name: firstSub.name } : null}
        companyId={companyId}
        onClose={() => setDialog(null)}
        onDone={r => {
          toast.success(`${NA.doneLabel.protocol}: ${r.number}`, {
            action: {
              label: NA.open,
              onClick: () => window.open(`/invoices/protokoly-robot/${r.protocolId}`, '_blank'),
            },
          })
          mark('protocol', r.number, sub?.ids)
          setDialog(null)
        }}
      />
      {sub?.action === 'sign' && firstSub && (
        <StampPdfDialog
          companyId={companyId}
          source={{ kind: 'document', id: firstSub.id, name: firstSub.name } satisfies StampSource}
          onClose={() => setDialog(null)}
          onDone={() => mark('sign', '', [firstSub.id])}
        />
      )}
      {hoverDoc &&
        previewPos &&
        open &&
        !sub &&
        !suspended &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="pointer-events-none fixed z-[60] rounded-xl border bg-background p-2 shadow-2xl"
            style={{ left: previewPos.left, top: previewPos.top, width: previewPos.w }}
          >
            <DocThumb doc={hoverDoc} width={previewPos.w - 16} className="max-h-[480px] w-full" />
            <p className="mt-1.5 truncate px-0.5 text-[12px] text-muted-foreground">{hoverDoc.name}</p>
          </div>,
          document.body,
        )}
      {sub?.action === 'contract' && firstSub && (
        <FolderStep
          companyId={companyId}
          doc={firstSub}
          onClose={() => setDialog(null)}
          onDone={() => mark('contract', '', [firstSub.id])}
        />
      )}
    </>
  )
}

function FolderStep({
  companyId,
  doc,
  onClose,
  onDone,
}: {
  companyId: string
  doc: NextActionsInfo
  onClose: () => void
  onDone: () => void
}) {
  const f = useDocumentFolders(companyId)
  return (
    <DocumentFolderDialog
      companyId={companyId}
      doc={{ id: doc.id, name: doc.name, folderKey: null, autoFolder: null, contractId: null }}
      folders={f.folders}
      contracts={f.contracts}
      onClose={onClose}
      onSaved={() => {
        onDone()
        onClose()
      }}
      onFolderCreated={x => f.setFolders(list => [...list, x])}
    />
  )
}

interface PolicyRow {
  id: string
  policy_number: string
  insurer_name: string | null
  insured_object: string | null
  end_date: string
  status: string
}

function PolicyDialog({
  companyId,
  ids,
  suggested,
  onClose,
  onDone,
}: {
  companyId: string
  ids: string[]
  suggested: Target | null
  onClose: () => void
  onDone: (label: string) => void
}) {
  const [list, setList] = useState<PolicyRow[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [policyId, setPolicyId] = useState(suggested?.id ?? '')
  const [busy, setBusy] = useState<'link' | 'auto' | null>(null)
  useEffect(() => {
    fetch(`/api/insurance-policies?company_id=${encodeURIComponent(companyId)}`)
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(r.status === 403 ? NA.policyNoAccess : j.error || NA.errGeneric)
        setList((j.policies ?? []) as PolicyRow[])
      })
      .catch(e => setErr((e as Error).message))
  }, [companyId])
  const fmt = (d: string) => new Date(d).toLocaleDateString(NA_LOCALE)
  const options = (list ?? []).map(p => ({
    value: p.id,
    label: `${NA_SRV.policyLabel(p.insurer_name, p.policy_number, p.insured_object)} · ${NA.policyUntil(fmt(p.end_date))}${p.id === suggested?.id ? ` (${NA.policySuggested})` : ''}`,
    keywords: `${p.policy_number} ${p.insurer_name ?? ''} ${p.insured_object ?? ''}`,
    muted: p.status === 'expired',
  }))
  const go = async (mode: 'link' | 'auto') => {
    setBusy(mode)
    let label = ''
    let ok = 0
    try {
      for (const id of ids) {
        const r = await postJson<{ label: string; message: string; expired?: boolean }>(
          `/api/documents/${id}/to-policy`,
          mode === 'link' ? { policyId } : { auto: true },
        )
        label = r.label || label
        ok++
        if (mode === 'auto' || ids.length === 1)
          (r.expired ? toast.warning : toast.success)(r.message, {
            duration: 9000,
            action: { label: NA.policyOpen, onClick: () => window.open('/client/insurance', '_blank') },
          })
      }
      if (mode === 'link' && ids.length > 1)
        toast.success(NA.policyLinked(label), {
          action: { label: NA.policyOpen, onClick: () => window.open('/client/insurance', '_blank') },
        })
      onDone(label)
    } catch (e) {
      toast.error((e as Error).message, { duration: 10000 })
      if (ok) onDone(label)
    } finally {
      setBusy(null)
    }
  }
  return (
    <Dialog open onOpenChange={o => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle>{NA.policyTitle}</DialogTitle>
          <DialogDescription>{NA.policyIntro}</DialogDescription>
        </DialogHeader>
        {err ? (
          <p className="text-sm text-red-600">{err}</p>
        ) : !list ? (
          <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />
        ) : (
          <div className="space-y-3">
            <Button className="w-full" variant="secondary" disabled={!!busy} onClick={() => go('auto')}>
              {busy === 'auto' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="mr-2 h-4 w-4" />
              )}
              {busy === 'auto' ? NA.policyAutoBusy : NA.policyAuto}
            </Button>
            {list.length ? (
              <div className="space-y-1.5">
                <Label>{NA.policyPick}</Label>
                <SearchableSelect
                  aria-label={NA.policyPick}
                  options={options}
                  value={policyId}
                  onChange={setPolicyId}
                  placeholder={NA.policyPickPlaceholder}
                  searchPlaceholder={NA.policyPickPlaceholder}
                />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{NA.policyNone}</p>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={!!busy}>
            {NA.close}
          </Button>
          <Button onClick={() => go('link')} disabled={!policyId || !!busy || !!err}>
            {busy === 'link' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {NA.policyLink}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ProjectDialog({
  companyId,
  ids,
  suggested,
  onClose,
  onDone,
}: {
  companyId: string
  ids: string[]
  suggested: string | null
  onClose: () => void
  onDone: (label: string) => void
}) {
  const [projects, setProjects] = useState<ProjectChoice[] | null>(null)
  const [value, setValue] = useState<string | null>(suggested)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    fetch(`/api/projects?company_id=${encodeURIComponent(companyId)}`)
      .then(r => (r.ok ? r.json() : { projects: [] }))
      .then(j =>
        setProjects(
          ((j.projects ?? []) as ProjectChoice[]).map(p => ({
            id: p.id,
            name: p.name,
            status: p.status,
            kind: p.kind,
            contract_number: p.contract_number,
          })),
        ),
      )
      .catch(() => setProjects([]))
  }, [companyId])
  const create = async (name: string) => {
    const j = await postJson<{ project: { id: string; name: string } }>('/api/projects', {
      company_id: companyId,
      name,
    })
    const p = { id: j.project.id, name: j.project.name }
    setProjects(l => [p, ...(l ?? [])])
    setValue(p.id)
    return p
  }
  const save = async () => {
    if (!value) return
    setBusy(true)
    try {
      for (const id of ids) await postJson(`/api/documents/${id}`, { project_id: value }, 'PATCH')
      const name = projects?.find(p => p.id === value)?.name ?? ''
      toast.success(NA.projectDone(name))
      onDone(name)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={o => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle>{NA.projectTitle}</DialogTitle>
          <DialogDescription>{NA.actionHint.project}</DialogDescription>
        </DialogHeader>
        {!projects ? (
          <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />
        ) : (
          <ProjectSelect projects={projects} value={value} onChange={v => setValue(v)} onCreate={create} />
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {NA.close}
          </Button>
          <Button onClick={save} disabled={!value || busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {NA.projectSave}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function CoworkerDialog({
  ids,
  onClose,
  onDone,
}: {
  ids: string[]
  onClose: () => void
  onDone: (label: string) => void
}) {
  const [people, setPeople] = useState<{ id: string; name: string; role: string }[] | null>(null)
  const [userId, setUserId] = useState('')
  const [note, setNote] = useState('')
  const [sign, setSign] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    fetch(`/api/documents/${ids[0]}/action`)
      .then(r => (r.ok ? r.json() : { people: [] }))
      .then(j => setPeople(j.people ?? []))
      .catch(() => setPeople([]))
  }, [ids])
  const send = async () => {
    setBusy(true)
    try {
      // Jedna rozmowa w Wiadomościach ze wszystkimi plikami (widać ją w „Wiadomościach” u obu osób)
      const r = await postJson<{ threadId?: string }>(`/api/documents/${ids[0]}/action`, {
        action: 'message',
        ids,
        userId,
        note,
        sign,
      })
      const name = people?.find(p => p.id === userId)?.name ?? ''
      toast.success(
        NA.coworkerDone(name),
        r?.threadId
          ? {
              action: {
                label: NA.coworkerOpen,
                onClick: () => window.open(`/messages?rozmowa=${r.threadId}`, '_blank'),
              },
              duration: 8000,
            }
          : undefined,
      )
      onDone(name)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={o => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle>{NA.coworkerTitle}</DialogTitle>
          <DialogDescription>{NA.coworkerIntro}</DialogDescription>
        </DialogHeader>
        {!people ? (
          <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />
        ) : !people.length ? (
          <p className="text-sm text-muted-foreground">{NA.coworkerNone}</p>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>{NA.coworkerPerson}</Label>
              <SearchableSelect
                aria-label={NA.coworkerPerson}
                options={people.map(p => ({
                  value: p.id,
                  label: `${p.name}${p.role ? ` · ${p.role}` : ''}`,
                  keywords: p.name,
                }))}
                value={userId}
                onChange={setUserId}
                placeholder={NA.coworkerPlaceholder}
                searchPlaceholder={NA.coworkerPlaceholder}
              />
            </div>
            <div className="space-y-1.5">
              <Label>{NA.coworkerNote}</Label>
              <Textarea
                aria-label={NA.coworkerNote}
                value={note}
                onChange={e => setNote(e.target.value)}
                rows={2}
                placeholder={NA.coworkerNotePlaceholder}
                maxLength={1000}
              />
            </div>
            <label className="flex items-start gap-2 text-sm">
              <Checkbox checked={sign} onCheckedChange={v => setSign(v === true)} className="mt-0.5" />
              <span>{NA.coworkerSign}</span>
            </label>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {NA.close}
          </Button>
          <Button onClick={send} disabled={!userId || busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {NA.coworkerSend}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function TaxDialog({ ids, onClose, onDone }: { ids: string[]; onClose: () => void; onDone: (label: string) => void }) {
  const [busy, setBusy] = useState(false)
  const go = async (a: 'zus' | 'us') => {
    setBusy(true)
    try {
      for (const id of ids) await postJson(`/api/documents/${id}`, { tax_authority: a }, 'PATCH')
      toast.success(NA.taxDone)
      onDone(a === 'zus' ? NA.taxZus : NA.taxUs)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={o => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{NA.action.tax}</DialogTitle>
          <DialogDescription>{NA.actionHint.tax}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" disabled={busy} onClick={() => go('zus')}>
            {NA.taxZus}
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => go('us')}>
            {NA.taxUs}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
