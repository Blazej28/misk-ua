'use client'

import { useState } from 'react'
import Link from 'next/link'
import { FileSignature, FolderOpen, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { WorkerDocuments } from '@/components/hr/worker-documents'
import { fmtDate } from '@/components/historia-pojazdow/ui'
import type { Shared } from '@/components/work-agency/ui'
import { api } from '@/lib/http/client'
import { matchesQuery } from '@/lib/vehicle-history/core'
import { agencyPeople, legal, limits, workerName, workerProblems, type Placement } from '@/lib/work-agency/core'

function PlacementRow({ p, d, today, busy, act }: Shared & { p: Placement }) {
  const o = d.orders.find(x => x.id === p.order_id)
  const project = d.projects.find(x => x.id === o?.project_id)
  const [end, setEnd] = useState(p.end_date ?? '')
  const now = p.start_date <= today && (!p.end_date || p.end_date >= today)
  return (
    <li className="flex flex-wrap items-center gap-2 text-sm">
      <span className="mr-auto">
        {project && <span className="font-medium">{project.name}: </span>}
        {o ? `${o.client_name}, ${o.job}` : 'Zamówienie'}, od {fmtDate(p.start_date)}{' '}
        {now && (
          <Badge variant="secondary" className="bg-emerald-100 text-emerald-900">
            pracuje
          </Badge>
        )}
      </span>
      <label className="flex items-center gap-1.5">
        do
        <Input
          type="date"
          aria-label={`Koniec pracy: ${o?.client_name ?? ''}`}
          className="h-8 w-40"
          value={end}
          onChange={e => setEnd(e.target.value)}
        />
      </label>
      {end !== (p.end_date ?? '') && (
        <Button
          size="sm"
          disabled={busy}
          onClick={() =>
            void act(
              () =>
                api(`/api/agencja-pracy/przydzialy/${p.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify({ end_date: end }),
                }),
              'Zapisano koniec pracy.',
            )
          }
        >
          Zapisz
        </Button>
      )}
      <Button
        size="sm"
        variant="ghost"
        disabled={busy}
        aria-label={`Usuń skierowanie: ${o?.client_name ?? ''}`}
        onClick={() => {
          if (window.confirm('Usunąć to skierowanie? Rób tak tylko przy pomyłce. Gdy praca się skończyła, wpisz datę.'))
            void act(() => api(`/api/agencja-pracy/przydzialy/${p.id}`, { method: 'DELETE' }), 'Usunięto skierowanie.')
        }}
      >
        <Trash2 className="h-4 w-4" />
      </Button>
    </li>
  )
}

export function WorkerList(props: Shared) {
  const { d, today } = props
  const [query, setQuery] = useState('')
  const [files, setFiles] = useState('')
  const people = agencyPeople(d)
  const limit = limits(legal(d).placements, legal(d).orders, today)
  if (!people.length)
    return (
      <EmptyState
        title="Nikt jeszcze nie pracuje przez agencję"
        hint="Przy kandydacie kliknij „Zatrudnij” albo przy zamówieniu „Skieruj pracownika”, gdy osoba jest już w Kadrach."
      />
    )
  return (
    <>
      <Input
        aria-label="Szukaj pracownika"
        placeholder="Nazwisko albo telefon"
        className="max-w-xs"
        value={query}
        onChange={e => setQuery(e.target.value)}
      />
      {people
        .filter(w => matchesQuery([workerName(w), w.phone], query))
        .map(w => {
          const problems = workerProblems(w, today)
          const mine = d.placements.filter(p => p.worker_id === w.id)
          return (
            <Card key={w.id} data-testid="pracownik-agencji">
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="mr-auto min-w-0">
                    <p className="font-medium">
                      {workerName(w)} {!w.active && <Badge variant="secondary">nieaktywny</Badge>}
                    </p>
                    <p
                      className={`text-sm ${problems.length ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}`}
                    >
                      {problems.length ? `Do załatwienia: ${problems.join(', ')}` : 'Dokumenty w porządku'}
                    </p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setFiles(files === w.id ? '' : w.id)}>
                    <FolderOpen className="mr-1.5 h-4 w-4" /> Dokumenty ({w.documents})
                  </Button>
                  {!d.only && (
                    <>
                      <Button size="sm" variant="outline" asChild>
                        <Link href="/hr/contracts">
                          <FileSignature className="mr-1.5 h-4 w-4" /> Umowa
                        </Link>
                      </Button>
                      <Button size="sm" variant="outline" asChild>
                        <Link href={`/hr/attendance?tab=workers&edit=${w.id}`}>Dane w Kadrach</Link>
                      </Button>
                    </>
                  )}
                </div>
                {mine.length > 0 && (
                  <ul className="space-y-1.5">
                    {mine.map(p => (
                      <PlacementRow key={`${p.id}-${p.end_date}`} {...props} p={p} />
                    ))}
                  </ul>
                )}
                {limit
                  .filter(l => l.worker_id === w.id && l.open)
                  .map(l => (
                    <p
                      key={l.client}
                      className={`text-sm ${l.exceeded || l.soon ? 'text-red-700 dark:text-red-400' : 'text-muted-foreground'}`}
                    >
                      {l.client}: może tu pracować najpóźniej do {fmtDate(l.limit)} (limit 18 miesięcy)
                      {l.exceeded && '. Praca wychodzi poza ten limit.'}
                    </p>
                  ))}
                {files === w.id && <WorkerDocuments workerId={w.id} />}
              </CardContent>
            </Card>
          )
        })}
    </>
  )
}
