'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ExternalLink, Loader2, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ProjectSelect, type ProjectChoice } from '@/components/invoicing/project-select'
import { api } from '@/components/invoicing/api'
import { createCompanyProject } from '@/components/invoicing/purchase-project-picker'
import { WZ_T as T } from '@/lib/purchases/wz-texts'

export interface WzEditLine {
  name: string
  quantity: string
  unit: string
  project_id: string | null
}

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
  lines: { line_no: number; name: string; quantity: number | null; unit: string | null; project_id: string | null }[]
  invoice: { id: string; invoice_number: string; wz_applied_at: string | null } | null
  projects: ProjectChoice[]
  canCreateProject: boolean
}

/** Okno edycji WZ od dostawcy: nagłówek, plik i pozycje z projektami. */
export function WzEditor({ noteId, onClose, onSaved }: { noteId: string | null; onClose: () => void; onSaved: () => void }) {
  const [data, setData] = useState<NoteData | null>(null)
  const [head, setHead] = useState({ number: '', issue_date: '', supplier_name: '', supplier_nip: '', notes: '' })
  const [lines, setLines] = useState<WzEditLine[]>([])
  const [projects, setProjects] = useState<ProjectChoice[]>([])
  const [busy, setBusy] = useState(false)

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
        setLines(d.lines.map(l => ({ name: l.name, quantity: l.quantity == null ? '' : String(l.quantity), unit: l.unit ?? '', project_id: l.project_id })))
      })
      .catch(e => {
        toast.error((e as Error).message)
        onClose()
      })
    return () => {
      off = true
    }
  }, [noteId, onClose])

  const setLine = (i: number, patch: Partial<WzEditLine>) => setLines(ls => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)))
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
                <Input value={head.number} maxLength={80} onChange={e => setHead(h => ({ ...h, number: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label>{T.fDate}</Label>
                <Input type="date" value={head.issue_date} onChange={e => setHead(h => ({ ...h, issue_date: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label>{T.fSupplier}</Label>
                <Input value={head.supplier_name} maxLength={300} onChange={e => setHead(h => ({ ...h, supplier_name: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label>{T.fSupplierNip}</Label>
                <Input value={head.supplier_nip} maxLength={20} onChange={e => setHead(h => ({ ...h, supplier_nip: e.target.value }))} />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>{T.fNotes}</Label>
                <Textarea rows={2} value={head.notes} maxLength={2000} onChange={e => setHead(h => ({ ...h, notes: e.target.value }))} />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              {data.note.file_url && (
                <a href={data.note.file_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                  <ExternalLink className="h-3.5 w-3.5" /> {T.openFile}
                  {data.note.file_name ? `: ${data.note.file_name}` : ''}
                </a>
              )}
              {data.invoice ? (
                <Link href={`/ksef/${data.invoice.id}`} className="text-primary hover:underline">
                  {T.invoiceLinked(data.invoice.invoice_number)}
                  {data.invoice.wz_applied_at ? ` · ${T.invoiceApplied}` : ''}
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
                  <span className="w-[13rem]">{T.lProject}</span>
                  <span className="w-8" />
                </div>
                {lines.map((l, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2 px-2 py-1.5">
                    <Input className="h-8 min-w-[12rem] flex-1 text-sm" value={l.name} maxLength={500} onChange={e => setLine(i, { name: e.target.value })} />
                    <Input className="h-8 w-20 text-sm" inputMode="decimal" value={l.quantity} onChange={e => setLine(i, { quantity: e.target.value })} />
                    <Input className="h-8 w-16 text-sm" value={l.unit} maxLength={20} onChange={e => setLine(i, { unit: e.target.value })} />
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
                    <Button type="button" size="icon" variant="ghost" className="h-8 w-8" title={T.removeLine} onClick={() => setLines(ls => ls.filter((_, j) => j !== i))}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
              <Button type="button" size="sm" variant="outline" onClick={() => setLines(ls => [...ls, { name: '', quantity: '', unit: '', project_id: null }])}>
                <Plus className="mr-1 h-4 w-4" /> {T.addLine}
              </Button>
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
