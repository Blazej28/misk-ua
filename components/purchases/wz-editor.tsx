'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ExternalLink, Loader2, Plus, Split, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ProjectSelect, type ProjectChoice } from '@/components/invoicing/project-select'
import { api } from '@/lib/http/client'
import { createCompanyProject } from '@/components/invoicing/purchase-project-picker'
import { WZ_T as T } from '@/lib/purchases/wz-texts'
import { splitWzLine, toNumber } from '@/lib/purchases/wz-core'

export interface WzEditLine {
  name: string
  quantity: string
  unit: string
  unit_price: string
  net_amount: string
  project_id: string | null
}

const numStr = (v: number | null | undefined) => (v == null ? '' : String(v).replace('.', ','))

interface NoteData {
  note: {
    id: string
    company_id: string
    number: string
    issue_date: string | null
    supplier_name: string | null
    supplier_nip: string | null
    notes: string | null
    file_url: string | null
    file_name: string | null
  }
  lines: {
    line_no: number
    name: string
    quantity: number | null
    unit: string | null
    project_id: string | null
    unit_price: number | null
    net_amount: number | null
  }[]
  invoice: { id: string; invoice_number: string; wz_applied_at: string | null; wz_status: string | null } | null
  projects: ProjectChoice[]
  canCreateProject: boolean
}

/** Okno edycji WZ od dostawcy: nagłówek, plik i pozycje z projektami. */
export function WzEditor({
  noteId,
  onClose,
  onSaved,
}: {
  noteId: string | null
  onClose: () => void
  onSaved: () => void
}) {
  const [data, setData] = useState<NoteData | null>(null)
  const [head, setHead] = useState({ number: '', issue_date: '', supplier_name: '', supplier_nip: '', notes: '' })
  const [lines, setLines] = useState<WzEditLine[]>([])
  const [projects, setProjects] = useState<ProjectChoice[]>([])
  const [busy, setBusy] = useState(false)
  // Podział na projekty: numer pozycji albo 'all' (cała WZ)
  const [splitOf, setSplitOf] = useState<number | 'all' | null>(null)
  const [shares, setShares] = useState<{ project_id: string | null; percent: string }[]>([])

  useEffect(() => {
    if (!noteId) return
    let off = false
    setData(null)
    api<NoteData>(`/api/purchases/wz/${noteId}`)
      .then(d => {
        if (off) return
        setData(d)
        setProjects(d.projects)
        setHead({
          number: d.note.number ?? '',
          issue_date: d.note.issue_date ?? '',
          supplier_name: d.note.supplier_name ?? '',
          supplier_nip: d.note.supplier_nip ?? '',
          notes: d.note.notes ?? '',
        })
        setLines(
          d.lines.map(l => ({
            name: l.name,
            quantity: numStr(l.quantity),
            unit: l.unit ?? '',
            unit_price: numStr(l.unit_price),
            net_amount: numStr(l.net_amount),
            project_id: l.project_id,
          })),
        )
      })
      .catch(e => {
        toast.error((e as Error).message)
        onClose()
      })
    return () => {
      off = true
    }
  }, [noteId, onClose])

  const setLine = (i: number, patch: Partial<WzEditLine>) =>
    setLines(ls => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)))
  const createProject = async (name: string) => {
    if (!data) throw new Error('')
    try {
      const p = await createCompanyProject(data.note.company_id, name)
      setProjects(ps => [...ps, p])
      toast.success(T.projectCreated(p.name))
      return p
    } catch (e) {
      toast.error((e as Error).message)
      throw e
    }
  }

  const openSplit = (target: number | 'all') => {
    const current = target === 'all' ? null : (lines[target]?.project_id ?? null)
    setShares([
      { project_id: current, percent: '50' },
      { project_id: null, percent: '50' },
    ])
    setSplitOf(target)
  }
  const applySplit = () => {
    const parsed = shares
      .map(x => ({ project_id: x.project_id, percent: toNumber(x.percent) ?? 0 }))
      .filter(x => x.project_id && x.percent > 0)
    if (!parsed.length) {
      toast.error(T.splitErr)
      return
    }
    setLines(ls => ls.flatMap((l, i) => (splitOf === 'all' || splitOf === i ? splitWzLine(l, parsed) : [l])))
    setSplitOf(null)
  }
  const shareSum = shares.reduce((a, x) => a + (toNumber(x.percent) ?? 0), 0)

  const save = async () => {
    if (!noteId) return
    if (!head.number.trim()) {
      toast.error(T.errNumber)
      return
    }
    setBusy(true)
    try {
      const r = await api<{ linked: number; applied: number }>(`/api/purchases/wz/${noteId}`, {
        method: 'PATCH',
        body: JSON.stringify({ ...head, lines }),
      })
      toast.success(T.saved)
      const info = T.linkedInfo(r.linked, r.applied)
      if (info) toast.success(info)
      onSaved()
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!noteId || !window.confirm(T.confirmDelete(head.number || T.noNumber))) return
    setBusy(true)
    try {
      await api(`/api/purchases/wz/${noteId}`, { method: 'DELETE' })
      toast.success(T.deleted)
      onSaved()
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={!!noteId} onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{T.editTitle}</DialogTitle>
        </DialogHeader>
        {!data ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>{T.fNumber}</Label>
                <Input
                  aria-label={T.fNumber}
                  value={head.number}
                  maxLength={80}
                  onChange={e => setHead(h => ({ ...h, number: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label>{T.fDate}</Label>
                <Input
                  aria-label={T.fDate}
                  type="date"
                  value={head.issue_date}
                  onChange={e => setHead(h => ({ ...h, issue_date: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label>{T.fSupplier}</Label>
                <Input
                  aria-label={T.fSupplier}
                  value={head.supplier_name}
                  maxLength={300}
                  onChange={e => setHead(h => ({ ...h, supplier_name: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label>{T.fSupplierNip}</Label>
                <Input
                  aria-label={T.fSupplierNip}
                  value={head.supplier_nip}
                  maxLength={20}
                  onChange={e => setHead(h => ({ ...h, supplier_nip: e.target.value }))}
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>{T.fNotes}</Label>
                <Textarea
                  aria-label={T.fNotes}
                  rows={2}
                  value={head.notes}
                  maxLength={2000}
                  onChange={e => setHead(h => ({ ...h, notes: e.target.value }))}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              {data.note.file_url && (
                <a
                  href={data.note.file_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-primary hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> {T.openFile}
                  {data.note.file_name ? `: ${data.note.file_name}` : ''}
                </a>
              )}
              {data.invoice ? (
                <Link href={`/ksef/${data.invoice.id}`} className="text-primary hover:underline">
                  {T.invoiceLinked(data.invoice.invoice_number)}
                  {data.invoice.wz_applied_at ? ` · ${T.invoiceApplied}` : ''}
                  {data.invoice.wz_status === 'approved' ? ` · ${T.invoiceSettled}` : ` · ${T.invoiceToApprove}`}
                </Link>
              ) : (
                <span className="text-muted-foreground">{T.invoiceWaiting}</span>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium">
                  {T.lines} ({lines.length})
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">{T.setAll}</span>
                  <div className="w-[13rem]">
                    <ProjectSelect
                      compact
                      projects={projects}
                      value={null}
                      emptyLabel={T.noProject}
                      onChange={pid => setLines(ls => ls.map(l => ({ ...l, project_id: pid })))}
                      onCreate={
                        data.canCreateProject
                          ? async name => {
                              const p = await createProject(name)
                              setLines(ls => ls.map(l => ({ ...l, project_id: p.id })))
                            }
                          : undefined
                      }
                    />
                  </div>
                </div>
              </div>
              <div className="divide-y rounded-md border">
                <div className="hidden gap-2 px-2 py-1 text-xs text-muted-foreground sm:flex">
                  <span className="flex-1">{T.lName}</span>
                  <span className="w-20">{T.lQty}</span>
                  <span className="w-16">{T.lUnit}</span>
                  <span className="w-24">{T.lPrice}</span>
                  <span className="w-24">{T.lValue}</span>
                  <span className="w-[13rem]">{T.lProject}</span>
                  <span className="w-16" />
                </div>
                {lines.map((l, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2 px-2 py-1.5">
                    <Input
                      className="h-8 min-w-[12rem] flex-1 text-sm"
                      value={l.name}
                      maxLength={500}
                      onChange={e => setLine(i, { name: e.target.value })}
                    />
                    <Input
                      className="h-8 w-20 text-sm"
                      inputMode="decimal"
                      value={l.quantity}
                      onChange={e => setLine(i, { quantity: e.target.value })}
                    />
                    <Input
                      className="h-8 w-16 text-sm"
                      value={l.unit}
                      maxLength={20}
                      onChange={e => setLine(i, { unit: e.target.value })}
                    />
                    <Input
                      className="h-8 w-24 text-sm"
                      inputMode="decimal"
                      placeholder={T.lPrice}
                      value={l.unit_price}
                      onChange={e => setLine(i, { unit_price: e.target.value })}
                    />
                    <Input
                      className="h-8 w-24 text-sm"
                      inputMode="decimal"
                      placeholder={(() => {
                        const q = toNumber(l.quantity)
                        const p = toNumber(l.unit_price)
                        return q != null && p != null
                          ? String(Math.round(q * p * 100) / 100).replace('.', ',')
                          : T.lValue
                      })()}
                      value={l.net_amount}
                      onChange={e => setLine(i, { net_amount: e.target.value })}
                    />
                    <div className="w-[13rem]">
                      <ProjectSelect
                        compact
                        projects={projects}
                        value={l.project_id}
                        emptyLabel={T.noProject}
                        onChange={pid => setLine(i, { project_id: pid })}
                        onCreate={
                          data.canCreateProject
                            ? async name => {
                                const p = await createProject(name)
                                setLine(i, { project_id: p.id })
                              }
                            : undefined
                        }
                      />
                    </div>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8"
                      title={T.splitLine}
                      onClick={() => openSplit(i)}
                    >
                      <Split className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8"
                      title={T.removeLine}
                      onClick={() => setLines(ls => ls.filter((_, j) => j !== i))}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setLines(ls => [
                      ...ls,
                      { name: '', quantity: '', unit: '', unit_price: '', net_amount: '', project_id: null },
                    ])
                  }
                >
                  <Plus className="mr-1 h-4 w-4" /> {T.addLine}
                </Button>
                {lines.length > 0 && (
                  <Button type="button" size="sm" variant="outline" onClick={() => openSplit('all')}>
                    <Split className="mr-1 h-4 w-4" /> {T.splitWhole}
                  </Button>
                )}
              </div>
              {splitOf !== null && (
                <div className="space-y-2 rounded-md border border-primary/40 bg-muted/30 p-3">
                  <div className="text-sm font-medium">
                    {splitOf === 'all' ? T.splitWholeTitle : T.splitTitle(lines[splitOf]?.name ?? '')}
                  </div>
                  <p className="text-xs text-muted-foreground">{T.splitDesc}</p>
                  {shares.map((sh, k) => (
                    <div key={k} className="flex items-center gap-2">
                      <div className="w-[15rem]">
                        <ProjectSelect
                          compact
                          projects={projects}
                          value={sh.project_id}
                          emptyLabel={T.noProject}
                          onChange={pid => setShares(xs => xs.map((x, j) => (j === k ? { ...x, project_id: pid } : x)))}
                        />
                      </div>
                      <Input
                        className="h-8 w-20 text-sm"
                        inputMode="decimal"
                        value={sh.percent}
                        onChange={e =>
                          setShares(xs => xs.map((x, j) => (j === k ? { ...x, percent: e.target.value } : x)))
                        }
                      />
                      <span className="text-sm">{T.splitPercent}</span>
                      <Button
                        aria-label="Usuń"
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        onClick={() => setShares(xs => xs.filter((_, j) => j !== k))}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setShares(xs => [...xs, { project_id: null, percent: '' }])}
                    >
                      <Plus className="mr-1 h-4 w-4" /> {T.splitAddProject}
                    </Button>
                    <span
                      className={`text-xs ${Math.abs(shareSum - 100) > 0.01 ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}`}
                    >
                      {T.splitSum(Math.round(shareSum * 100) / 100)}
                    </span>
                    <div className="ml-auto flex gap-2">
                      <Button type="button" size="sm" variant="outline" onClick={() => setSplitOf(null)}>
                        {T.cancel}
                      </Button>
                      <Button type="button" size="sm" onClick={applySplit}>
                        {T.splitApply}
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
        <DialogFooter className="gap-2 sm:justify-between">
          <Button type="button" variant="ghost" className="text-destructive" disabled={busy || !data} onClick={remove}>
            <Trash2 className="mr-1 h-4 w-4" /> {T.delete}
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {T.cancel}
            </Button>
            <Button type="button" disabled={busy || !data} onClick={save}>
              {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} {T.save}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
