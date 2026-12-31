'use client'

import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { fmtDate } from '@/components/historia-pojazdow/ui'
import { Choice, Field, type Shared } from '@/components/work-agency/ui'
import { api } from '@/lib/http/client'
import { FOREIGNER_MODES, legal, limits, workerName, yearReport } from '@/lib/work-agency/core'

/** Obowiązki agencji: wpis do KRAZ, cudzoziemcy, limit 18 miesięcy i informacja roczna. */
export function AgencyDuties({ d, companyId, today, busy, act }: Shared) {
  const s = d.settings
  const [f, setF] = useState({
    kraz_number: s.kraz_number ?? '',
    kraz_date: s.kraz_date ?? '',
    foreigners_from: s.foreigners_from ?? '',
    foreigners_mode: s.foreigners_mode as string,
  })
  const save = (body: object, ok: string) =>
    act(
      () =>
        api('/api/agencja-pracy/ustawienia', {
          method: 'PUT',
          body: JSON.stringify({ company_id: companyId, ...body }),
        }),
      ok,
    )
  // Oba obowiązki liczą się dla firmy, więc z ludźmi wszystkich jej agencji
  const { orders, placements } = legal(d)
  const report = yearReport(s, placements, orders, d.workers, today)
  const open = limits(placements, orders, today).filter(l => l.open)
  return (
    <>
      {!d.rest && (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Firma prowadzi też inną agencję. Informacja roczna i limit 18 miesięcy obejmują wszystkie jej agencje, a tu
          widzisz liczby tylko ze swojej. Pełne zobaczy właściciel firmy.
        </p>
      )}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Wpis do rejestru agencji (KRAZ)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Bez wpisu nie wolno kierować ludzi do pracy ani pośredniczyć w zatrudnieniu. Wpis robi marszałek
            województwa.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              id="kraz-number"
              label="Numer wpisu"
              value={f.kraz_number}
              onChange={v => setF({ ...f, kraz_number: v })}
            />
            <Field
              id="kraz-date"
              label="Data wpisu"
              type="date"
              value={f.kraz_date}
              onChange={v => setF({ ...f, kraz_date: v })}
            />
            <Field
              id="foreigners-from"
              label="Wpis obejmuje cudzoziemców od"
              type="date"
              value={f.foreigners_from}
              onChange={v => setF({ ...f, foreigners_from: v })}
            />
            <Choice
              id="foreigners-mode"
              label="Gdy agencja nie może jeszcze zatrudnić cudzoziemca"
              value={f.foreigners_mode}
              options={Object.entries(FOREIGNER_MODES)}
              onChange={v => setF({ ...f, foreigners_mode: v })}
            />
          </div>
          <p className="text-sm text-muted-foreground">
            Cudzoziemców na oświadczeniu albo zezwoleniu agencja może zatrudniać po 2 latach od wpisu i po jego zmianie.
            Datę tej zmiany wpisz w polu „Wpis obejmuje cudzoziemców od”, wtedy ostrzeżenia znikną.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={busy} onClick={() => void save(f, 'Zapisano dane wpisu.')}>
              Zapisz
            </Button>
            <a
              href="https://stor.praca.gov.pl/portal/kraz"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-sm underline"
            >
              Otwórz rejestr KRAZ <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Informacja roczna do marszałka</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {report.state === 'none' ? (
            <p>
              Za {report.year} rok nie ma obowiązku, bo agencja nie miała wtedy wpisu. Pierwszą informację złożysz do 31
              stycznia roku po wpisie.
            </p>
          ) : (
            <>
              <p className={report.state === 'overdue' ? 'text-red-700 dark:text-red-400' : ''}>
                Za {report.year} rok:{' '}
                {report.state === 'done'
                  ? 'złożona.'
                  : report.state === 'overdue'
                    ? `termin minął ${fmtDate(report.due)}.`
                    : `do ${fmtDate(report.due)}, tylko elektronicznie.`}
              </p>
              <p>
                Według programu: osób skierowanych do pracy {report.people}, w tym cudzoziemców {report.foreigners},
                firm {report.clients}.
              </p>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void save(
                    { report_year: report.state === 'done' ? report.year - 1 : report.year },
                    report.state === 'done' ? 'Cofnięto.' : 'Oznaczono jako złożoną.',
                  )
                }
              >
                {report.state === 'done' ? 'Cofnij' : 'Złożone'}
              </Button>
            </>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Limit 18 miesięcy u jednej firmy</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          <p className="text-muted-foreground">
            Pracownik tymczasowy może pracować u tej samej firmy najwyżej 18 miesięcy w ciągu 36. Program przypomni 30
            dni przed końcem. Doliczamy tylko okresy wpisane w tym module.
          </p>
          {!open.length && <p>Nikt teraz nie pracuje przez agencję.</p>}
          {open.map(l => {
            const w = d.workers.find(x => x.id === l.worker_id)
            return (
              <p
                key={`${l.worker_id}-${l.client}`}
                className={l.exceeded || l.soon ? 'text-red-700 dark:text-red-400' : ''}
              >
                {w ? workerName(w) : 'Pracownik'}, {l.client}: najpóźniej do {fmtDate(l.limit)}
              </p>
            )
          })}
        </CardContent>
      </Card>
    </>
  )
}
