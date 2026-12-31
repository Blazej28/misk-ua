'use client'

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { DocList, DocUpload } from '@/components/work-agency/doc-upload'
import type { Shared } from '@/components/work-agency/ui'
import { agencyProjects, projectState } from '@/lib/work-agency/projects'

/** Dokumenty agencji ułożone projektami: każda firma ma swoje umowy w jednym miejscu. */
export function AgencyDocuments(s: Shared) {
  const { d, today } = s
  const projects = agencyProjects(d)
  const inProject = new Set(projects.map(p => p.id))
  const loose = d.documents.filter(x => !x.project_id || !inProject.has(x.project_id))
  const agency = loose.filter(x => x.category !== 'client')
  const clients = loose.filter(x => x.category === 'client')
  const kraz = agency.some(x => /kraz/i.test(x.title))
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Dodaj dokument</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <DocUpload {...s} />
          <p className="text-sm text-muted-foreground">
            {!d.only && 'Te same pliki widać w „Moje dokumenty” → „Umowy”. '}Dokumenty pracowników są w zakładce
            „Pracownicy” pod przyciskiem „Dokumenty”.
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Dokumenty całej agencji</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {!kraz && <p className="text-sm text-amber-700 dark:text-amber-400">Nie ma jeszcze certyfikatu KRAZ.</p>}
          <DocList {...s} items={agency} />
        </CardContent>
      </Card>
      {clients.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Umowy bez projektu</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <p className="text-sm text-muted-foreground">Wybierz przy każdej projekt, którego dotyczy.</p>
            <DocList {...s} items={clients} />
          </CardContent>
        </Card>
      )}
      {projects.map(p => {
        const x = projectState(d, p, today)
        return (
          <Card key={p.id} data-testid="dokumenty-projektu">
            <CardHeader>
              <CardTitle className="text-base">
                {p.name}
                {p.buyer_name && <span className="font-normal text-muted-foreground"> · {p.buyer_name}</span>}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {!x.own && !x.contract && p.status === 'active' && (
                <p className="text-sm text-amber-700 dark:text-amber-400">Brak ważnej umowy z firmą.</p>
              )}
              <DocList {...s} items={x.documents} />
            </CardContent>
          </Card>
        )
      })}
    </>
  )
}
