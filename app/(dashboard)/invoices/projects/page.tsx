'use client'

import { useApp } from '@/lib/context'
import { ProjectsList } from '@/components/invoicing/projects-list'

export default function ProjectsPage() {
  const { activeCompany } = useApp()
  return (
    <div className="mx-auto max-w-7xl px-4 pt-2 pb-8 sm:px-6 lg:px-8">
      {activeCompany ? (
        <ProjectsList companyId={activeCompany.id} />
      ) : (
        <p className="text-muted-foreground">Wybierz firmę.</p>
      )}
    </div>
  )
}
