'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { FolderKanban } from 'lucide-react'
import { toast } from 'sonner'
import { api } from './api'
import { ProjectSelect, type ProjectChoice } from './project-select'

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
export function PurchaseProjectPicker({ invoiceId, companyId, initial }: { invoiceId: string; companyId: string; initial: string | null }) {
  const [projects, setProjects] = useState<ProjectChoice[]>([])
  const [value, setValue] = useState<string | null>(initial)
  const [busy, setBusy] = useState(false)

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
      toast.success(`Utworzono projekt „${p.name}” i przypisano koszt`)
    } catch (e) {
      toast.error((e as Error).message)
      throw e
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3 print:hidden">
      <span className="flex items-center gap-2 text-sm font-medium">
        <FolderKanban className="h-4 w-4 text-muted-foreground" /> Projekt
      </span>
      <div className="w-full sm:w-[20rem]">
        <ProjectSelect projects={projects} value={value} onChange={change} onCreate={create} emptyLabel="Koszt ogólny (bez projektu)" disabled={busy} />
      </div>
      {value && (
        <Link href={`/invoices/projects/${value}`} className="text-xs text-primary hover:underline">
          Otwórz projekt
        </Link>
      )}
    </div>
  )
}
