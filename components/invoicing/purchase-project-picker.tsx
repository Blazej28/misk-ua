'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { FolderKanban, Split } from 'lucide-react'
import { toast } from 'sonner'
import { api } from './api'
import { ProjectSelect, type ProjectChoice } from './project-select'
import type { CategoryRow } from './category-ui'
import { Button } from '@/components/ui/button'
import { InvoiceSplitDialog } from '@/components/it-projects/invoice-split-dialog'
import { InvoiceLinesSplit } from '@/components/ksef/invoice-lines-split'

/** Zapisuje projekt faktury zakupowej (null = koszt ogólny). */
export async function savePurchaseProject(invoiceId: string, projectId: string | null) {
  await api(`/api/ksef/inbox/${invoiceId}`, { method: 'PATCH', body: JSON.stringify({ project_id: projectId }) })
}

/** Tworzy projekt w firmie (serwer sprawdza uprawnienia i firmę). */
export async function createCompanyProject(companyId: string, name: string) {
  const { project } = await api<{ project: ProjectChoice }>('/api/projects', {
    method: 'POST',
    body: JSON.stringify({ company_id: companyId, name }),
  })
  return project
}

/** Przypisanie faktury zakupowej do projektu albo pozostawienie jej jako koszt ogólny. */
export function PurchaseProjectPicker({
  invoiceId,
  companyId,
  initial,
  split = false,
  onSplitChange,
  onProjectChange,
  onServiceSplit,
}: {
  invoiceId: string
  companyId: string
  initial: string | null
  /** Faktura podzielona na pozycje („KILKA”) */
  split?: boolean
  onSplitChange?: (split: boolean) => void
  /** Po zapisie projektu (np. odświeżenie stanu „do opisu”) */
  onProjectChange?: (projectId: string | null) => void
  /** Po „Rozbij według kosztów usług” (projekty informatyczne): odświeżenie faktury; brak = bez przycisku */
  onServiceSplit?: () => void
}) {
  const [projects, setProjects] = useState<ProjectChoice[]>([])
  const [categories, setCategories] = useState<CategoryRow[]>([])
  const [scopes, setScopes] = useState<CategoryRow[]>([])
  const [value, setValue] = useState<string | null>(initial)
  const [busy, setBusy] = useState(false)
  const [splitOpen, setSplitOpen] = useState(false)

  useEffect(() => {
    if (!split) return
    let off = false
    api<{ categories: CategoryRow[] }>(`/api/invoicing/categories?company_id=${companyId}`)
      .then(r => !off && setCategories(r.categories))
      .catch(() => {})
    api<{ categories: CategoryRow[] }>(`/api/invoicing/scopes?company_id=${companyId}`)
      .then(r => !off && setScopes(r.categories))
      .catch(() => {})
    return () => {
      off = true
    }
  }, [companyId, split])

  useEffect(() => {
    let off = false
    api<{ projects: ProjectChoice[] }>(`/api/projects?company_id=${companyId}`)
      .then(r => !off && setProjects(r.projects))
      .catch(() => {})
    return () => {
      off = true
    }
  }, [companyId])

  const change = async (pid: string | null) => {
    const prev = value
    setValue(pid)
    setBusy(true)
    try {
      await savePurchaseProject(invoiceId, pid)
      onSplitChange?.(false)
      onProjectChange?.(pid)
      toast.success(pid ? 'Przypisano koszt do projektu' : 'Ustawiono jako koszt ogólny')
    } catch (e) {
      setValue(prev)
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const create = async (name: string) => {
    try {
      const p = await createCompanyProject(companyId, name)
      setProjects(prev => [p, ...prev])
      await savePurchaseProject(invoiceId, p.id)
      setValue(p.id)
      onSplitChange?.(false)
      onProjectChange?.(p.id)
      toast.success(`Utworzono projekt „${p.name}” i przypisano koszt`)
    } catch (e) {
      toast.error((e as Error).message)
      throw e
    }
  }

  const splitNow = async () => {
    setBusy(true)
    try {
      await api(`/api/ksef/inbox/${invoiceId}/lines`, { method: 'POST' })
      setValue(null)
      onSplitChange?.(true)
      toast.success('Przypisz projekt i kategorię każdej pozycji faktury')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2 rounded-lg border p-3 print:hidden">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex items-center gap-2 text-sm font-medium">
          <FolderKanban className="h-4 w-4 text-muted-foreground" /> Projekt
        </span>
        <div className="w-full sm:w-[20rem]">
          <ProjectSelect
            projects={projects}
            value={value}
            onChange={change}
            onCreate={create}
            emptyLabel="Koszt ogólny (bez projektu)"
            disabled={busy}
            split={split}
            onSplit={onSplitChange ? splitNow : undefined}
          />
        </div>
        {value && !split && (
          <Link href={`/invoices/projects/${value}`} className="text-xs text-primary hover:underline">
            Otwórz projekt
          </Link>
        )}
        {value && !split && projects.some(p => p.parent_id === value) && (
          <Link href={`/invoices/projects/${value}#miejsca`} className="text-xs text-primary hover:underline">
            Rozdziel na miejsca w projekcie
          </Link>
        )}
        {onServiceSplit && projects.some(p => p.kind === 'it') && (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setSplitOpen(true)}>
            <Split className="mr-1 h-4 w-4" /> Rozbij według kosztów usług
          </Button>
        )}
      </div>
      {splitOpen && onServiceSplit && (
        <InvoiceSplitDialog
          companyId={companyId}
          invoiceId={invoiceId}
          onClose={() => setSplitOpen(false)}
          onSaved={onServiceSplit}
        />
      )}
      {split && (
        <InvoiceLinesSplit
          invoiceId={invoiceId}
          categories={categories}
          scopes={scopes}
          projects={projects}
          onCreateProject={async name => {
            const p = await createCompanyProject(companyId, name)
            setProjects(prev => [p, ...prev])
            return p
          }}
        />
      )}
    </div>
  )
}
