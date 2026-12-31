'use client'

import { useState, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, ChevronDown, Pencil, Plus } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { fmtDate, fmtMoney } from '@/components/historia-pojazdow/ui'
import { ProjectParts } from '@/components/projects/project-parts'
import { DocList, DocUpload } from '@/components/work-agency/doc-upload'
import { Choice, Field, type Shared } from '@/components/work-agency/ui'
import { api } from '@/lib/http/client'
import { moduleOn, useCompanyAccess } from '@/lib/use-company-access'
import { FIRST_AGENCY } from '@/lib/team'
import { ORDER_STATUS, type AgencyProject } from '@/lib/work-agency/core'
import {
  AGENCY_PROJECT_KINDS,
  agencyProjects,
  leftPerHour,
  mainProject,
  projectState,
  type ProjectState,
} from '@/lib/work-agency/projects'
import { PROVIDED, PROVIDERS, TERM_TEXTS } from '@/lib/work-agency/terms'

const BASIC = ['name', 'kind', 'buyer_name', 'buyer_nip', 'site_address', 'start_date', 'end_date', 'status'] as const
const TERMS = ['payment_days', 'lodging', 'transport', 'clothing', 'hours', 'notice', 'requirements', 'notes'] as const
type Key = (typeof BASIC)[number] | (typeof TERMS)[number]
type Form = Record<Key, string> & { id: string }
const projectForm = (p?: AgencyProject): Form =>
  ({
    ...Object.fromEntries(BASIC.map(k => [k, String(p?.[k] ?? '')])),
    ...Object.fromEntries(TERMS.map(k => [k, String(p?.terms?.[k] ?? '')])),
    ...(p ? {} : { kind: 'workplace', status: 'active' }),
    id: p?.id ?? '',
  }) as Form

function ProjectEditor({
  d,
  form,
  setForm,
  companyId,
  busy,
  act,
}: Shared & { form: Form; setForm: (f: Form | null) => void }) {
  const field = (k: Key, label: string, type?: string, placeholder?: string) => (
    <Field
      id={`p-${k}`}
      label={label}
      type={type}
      placeholder={placeholder}
      value={form[k]}
      onChange={v => setForm({ ...form, [k]: v })}
    />
  )
  const save = async () => {
    const { id, ...body } = form
    const ok = await act(
      () =>
        api(id ? `/api/agencja-pracy/projekty/${id}` : '/api/agencja-pracy/projekty', {
          method: id ? 'PATCH' : 'POST',
          body: JSON.stringify({ company_id: companyId, agency: d.agency, ...body }),
        }),
      'Zapisano projekt.',
    )
    if (ok) setForm(null)
  }
  return (
    <Card className="border-primary">
      <CardContent className="space-y-5">
        <div className="space-y-3">
          <h2 className="font-semibold">{form.id ? 'Zmiana projektu' : 'Nowy projekt'}</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            {field('name', 'Nazwa projektu', undefined, 'np. Stocznia Gdańsk')}
            <Choice
              id="p-kind"
              label="Rodzaj"
              value={form.kind}
              options={Object.entries(AGENCY_PROJECT_KINDS)}
              onChange={v => setForm({ ...form, kind: v })}
            />
            {field('site_address', 'Adres miejsca pracy')}
            {field('buyer_name', 'Firma, dla której pracujemy', undefined, 'puste, gdy to własna praca')}
            {field('buyer_nip', 'NIP firmy')}
            {form.id && (
              <Choice
                id="p-status"
                label="Status"
                value={form.status === 'active' ? 'active' : 'finished'}
                options={[
                  ['active', 'Trwa'],
                  ['finished', 'Zakończony'],
                ]}
                onChange={v => setForm({ ...form, status: v })}
              />
            )}
            {field('start_date', 'Od kiedy', 'date')}
            {field('end_date', 'Do kiedy', 'date')}
          </div>
        </div>
        <div className="space-y-3">
          <div>
            <h3 className="font-semibold">Warunki z tą firmą</h3>
            <p className="text-sm text-muted-foreground">
              Każdy projekt ma swoje. Program przypomni o nich, gdy przenosisz osobę z innego projektu.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            {field('payment_days', 'Termin płatności (dni)', 'number')}
            {(Object.keys(PROVIDED) as (keyof typeof PROVIDED)[]).map(k => (
              <Choice
                key={k}
                id={`p-${k}`}
                label={`${PROVIDED[k]}: kto zapewnia`}
                value={form[k]}
                empty="nie ustalono"
                options={Object.entries(PROVIDERS)}
                onChange={v => setForm({ ...form, [k]: v })}
              />
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {(Object.keys(TERM_TEXTS) as (keyof typeof TERM_TEXTS)[]).map(k => (
              <div key={k} className="space-y-1">
                <Label htmlFor={`ap-p-${k}`}>{TERM_TEXTS[k]}</Label>
                <Textarea
                  id={`ap-p-${k}`}
                  rows={2}
                  value={form[k]}
                  onChange={e => setForm({ ...form, [k]: e.target.value })}
                />
              </div>
            ))}
          </div>
        </div>
        <div className="flex gap-2">
          <Button disabled={busy || !form.name.trim()} onClick={() => void save()}>
            Zapisz projekt
          </Button>
          <Button variant="ghost" onClick={() => setForm(null)}>
            Anuluj
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

/** Kolejna agencja tej samej firmy: własna nazwa, logo, strona, projekty i ludzie. */
function NewAgency({ d, companyId, busy, act, onDone }: Shared & { onDone: (key?: string) => void }) {
  const [id, setId] = useState('')
  const [name, setName] = useState('')
  const free = d.projects.filter(p => !p.parent_id && p.status === 'active' && p.id !== d.settings.project_id)
  const save = async () => {
    let made = ''
    const ok = await act(async () => {
      const r = await api<{ id: string }>('/api/agencja-pracy/agencje', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, ...(id ? { project_id: id } : { name }) }),
      })
      made = r.id
    }, 'Dodano agencję.')
    if (ok) onDone(made)
  }
  return (
    <Card className="border-primary">
      <CardContent className="space-y-4">
        <div>
          <h2 className="font-semibold">Kolejna agencja</h2>
          <p className="text-sm text-muted-foreground">
            Ma osobną nazwę, logo, podłączoną stronę, projekty, kandydatów i zamówienia. Umowy, faktury i wpis do KRAZ
            zostają na tej samej firmie.
          </p>
        </div>
        <div className="grid items-end gap-3 sm:grid-cols-3">
          {!id && (
            <Field id="more-name" label="Nazwa agencji" placeholder="np. Baltic Work" value={name} onChange={setName} />
          )}
          {free.length > 0 && (
            <Choice
              id="more-project"
              label="Projekt agencji"
              value={id}
              empty="nowy projekt"
              options={free.map(p => [p.id, p.name] as const)}
              onChange={setId}
            />
          )}
          <div className="flex gap-2">
            <Button disabled={busy || (!id && !name.trim())} onClick={() => void save()}>
              Dodaj
            </Button>
            <Button variant="ghost" onClick={() => onDone()}>
              Anuluj
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

/** Wybór projektu głównego: na niego idą faktury agencji, a w środku są jej projekty. */
function MainProject({ d, companyId, busy, act, onDone }: Shared & { onDone?: () => void }) {
  const current = mainProject(d)
  const [id, setId] = useState(current?.id ?? '')
  const [name, setName] = useState('')
  const tops = d.projects.filter(p => !p.parent_id && (p.status === 'active' || p.id === current?.id))
  if (d.only)
    return (
      <EmptyState
        title="Projekt agencji nie jest jeszcze wybrany"
        hint="Zrobi to właściciel firmy w tej zakładce. Potem dodasz tu budowy, zakłady i ich warunki."
      />
    )
  return (
    <Card>
      <CardContent className="space-y-4">
        <div>
          <h2 className="font-semibold">Pod jakim projektem prowadzisz agencję?</h2>
          <p className="text-sm text-muted-foreground">
            Na niego przypisujesz faktury agencji. W środku założysz jej projekty, na przykład budowę, kopalnię i
            stocznię, każdy z inną firmą, umową i warunkami. Inne projekty firmy zostają osobno.
          </p>
        </div>
        <div className="grid items-end gap-3 sm:grid-cols-3">
          <Choice
            id="main-project"
            label="Projekt agencji"
            value={id}
            empty="nowy projekt"
            options={tops.map(p => [p.id, p.name] as const)}
            onChange={setId}
          />
          {!id && (
            <Field
              id="main-name"
              label="Nazwa nowego projektu"
              placeholder="np. nazwa Twojej agencji"
              value={name}
              onChange={setName}
            />
          )}
          <div className="flex gap-2">
            <Button
              disabled={busy || (!id && !name.trim())}
              onClick={async () => {
                const send = (path: string, method: string, body: object) =>
                  api(path, { method, body: JSON.stringify({ company_id: companyId, agency: d.agency, ...body }) })
                const ok = await act(
                  () =>
                    id
                      ? send('/api/agencja-pracy/ustawienia', 'PUT', { project_id: id })
                      : send('/api/agencja-pracy/projekty', 'POST', { name, kind: 'project', main: true }),
                  'Zapisano projekt agencji.',
                )
                if (ok) onDone?.()
              }}
            >
              Zapisz
            </Button>
            {onDone && (
              <Button variant="ghost" onClick={onDone}>
                Anuluj
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="space-y-2 border-t pt-3">
    <h3 className="text-sm font-semibold">{title}</h3>
    {children}
  </section>
)

function Details({ x, onOrder, ...s }: Shared & { x: ProjectState; onOrder: (p: AgencyProject) => void }) {
  const t = x.project.terms
  const facts: [string, string][] = t
    ? [
        ...(t.payment_days === null ? [] : [['Termin płatności', `${t.payment_days} dni`] as [string, string]]),
        ...(Object.keys(PROVIDED) as (keyof typeof PROVIDED)[]).flatMap(k =>
          t[k] ? [[PROVIDED[k], `zapewnia ${PROVIDERS[t[k]!].toLowerCase()}`] as [string, string]] : [],
        ),
        ...(Object.keys(TERM_TEXTS) as (keyof typeof TERM_TEXTS)[]).flatMap(k =>
          t[k] ? [[TERM_TEXTS[k], t[k]!] as [string, string]] : [],
        ),
      ]
    : []
  return (
    <div className="space-y-3">
      <Part title="Warunki z firmą">
        {facts.length ? (
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd className="whitespace-pre-line">{v}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">Nie wpisano jeszcze warunków. Kliknij „Edytuj”.</p>
        )}
      </Part>
      <Part title="Stanowiska i stawki">
        <ul className="space-y-1 text-sm">
          {x.orders.map(o => (
            <li key={o.id}>
              <span className="font-medium">{o.job}</span>, {o.headcount} os.
              {o.worker_rate !== null && `, pracownik ${fmtMoney(o.worker_rate)} brutto`}
              {o.client_rate !== null && `, firma ${fmtMoney(o.client_rate)} netto`}{' '}
              <span className="text-muted-foreground">({ORDER_STATUS[o.status].toLowerCase()})</span>
            </li>
          ))}
        </ul>
        <Button size="sm" variant="outline" onClick={() => onOrder(x.project)}>
          <Plus className="mr-1.5 h-4 w-4" /> Dodaj stanowisko
        </Button>
      </Part>
      <Part title={`Ludzie (${x.people.length})`}>
        {x.people.length ? (
          <ul className="space-y-1 text-sm">
            {x.people.map(p => (
              <li key={`${p.id}-${p.start}`}>
                <span className="font-medium">{p.name}</span>, {p.order.job}, {p.start > s.today ? 'zacznie' : 'od'}{' '}
                {fmtDate(p.start)}
                {p.end && ` do ${fmtDate(p.end)}`}
                {p.missing.length > 0 && (
                  <span className="text-amber-700 dark:text-amber-400"> · {p.missing.join(', ')}</span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nikt tu jeszcze nie pracuje.</p>
        )}
      </Part>
      <Part title="Umowy i dokumenty projektu">
        <DocList {...s} items={x.documents} />
        <DocUpload {...s} projectId={x.project.id} />
      </Part>
    </div>
  )
}

/** Projekty agencji (budowa, kopalnia, stocznia): osobna firma, umowa, warunki, dokumenty, stanowiska i ludzie. */
export function AgencyProjects({
  onOrder,
  onAgency,
  ...s
}: Shared & { onOrder: (p: AgencyProject) => void; onAgency: (key: string) => void }) {
  const { d, companyId, today, busy, act } = s
  const main = mainProject(d)
  const access = useCompanyAccess(companyId)
  const [change, setChange] = useState(false)
  const [more, setMore] = useState(false)
  const [form, setForm] = useState<Form | null>(null)
  const [open, setOpen] = useState('')
  if (!main || change) return <MainProject {...s} onDone={change ? () => setChange(false) : undefined} />
  const projects = agencyProjects(d)
  const edit = (p?: AgencyProject) => {
    setForm(projectForm(p))
    window.scrollTo({ top: 0 })
  }
  // Koszty to faktury firmy: tylko dla osób, które widzą jej faktury i projekty
  const money = !d.only && !!access?.view.invoices && moduleOn(access, 'projects')
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">
          Projekt agencji: <span className="font-medium">{main.name}</span>{' '}
          {!d.only && d.agency === FIRST_AGENCY && (
            <Button variant="link" className="h-auto p-0" onClick={() => setChange(true)}>
              Zmień
            </Button>
          )}
          {!d.only && d.agency !== FIRST_AGENCY && !projects.length && !d.orders.length && !d.candidates.length && (
            <Button
              variant="link"
              className="h-auto p-0"
              disabled={busy}
              onClick={async () => {
                if (!window.confirm(`Usunąć agencję ${d.brand.name}? Jej projekt zostanie w „Projektach”.`)) return
                const ok = await act(
                  () =>
                    api(`/api/agencja-pracy/agencje/${d.agency}?company_id=${encodeURIComponent(companyId)}`, {
                      method: 'DELETE',
                    }),
                  'Usunięto agencję.',
                )
                if (ok) onAgency(FIRST_AGENCY)
              }}
            >
              Usuń agencję
            </Button>
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          {!d.only && (
            <Button variant="outline" onClick={() => setMore(true)}>
              <Plus className="mr-1.5 h-4 w-4" /> Kolejna agencja
            </Button>
          )}
          <Button onClick={() => edit()}>
            <Plus className="mr-1.5 h-4 w-4" /> Nowy projekt
          </Button>
        </div>
      </div>
      {more && (
        <NewAgency
          {...s}
          onDone={key => {
            setMore(false)
            if (key) onAgency(key)
          }}
        />
      )}
      {form && <ProjectEditor key={form.id} {...s} form={form} setForm={setForm} />}
      {!projects.length && !form && (
        <EmptyState
          title="Dodaj pierwszy projekt agencji"
          hint="Projekt to na przykład budowa, kopalnia albo stocznia, do której wysyłasz ludzi. Każdy ma swoją firmę, umowę, warunki i dokumenty."
        />
      )}
      {projects.map(p => {
        const x = projectState(d, p, today)
        const working = x.people.filter(w => w.start <= today).length
        const left = leftPerHour(x.orders)
        const shown = open === p.id
        return (
          <Card key={p.id} data-testid="projekt-agencji">
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-start gap-2">
                <div className="min-w-0 flex-1 basis-64 space-y-0.5">
                  <p className="font-medium">
                    {p.name} {p.status !== 'active' && <Badge variant="secondary">zakończony</Badge>}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {[
                      p.buyer_name
                        ? `${p.buyer_name}${p.buyer_nip ? `, NIP ${p.buyer_nip}` : ''}`
                        : x.own && 'praca u nas',
                      p.site_address,
                      p.start_date && `od ${fmtDate(p.start_date)}`,
                      p.end_date && `do ${fmtDate(p.end_date)}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <p className="text-sm">
                    Pracuje {working}
                    {x.needed > 0 && ` z ${x.needed}`} os.
                    {x.people.length > working && ` · zaczną później: ${x.people.length - working}`}
                    {left !== null &&
                      ` · średnio ${left < 0 ? 'brakuje' : 'zostaje'} ${fmtMoney(Math.abs(left))} z godziny`}
                  </p>
                  {p.status === 'active' &&
                    (x.missing.length ? (
                      <p className="flex items-start gap-1.5 text-sm text-amber-700 dark:text-amber-400">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>Brakuje: {x.missing.join('; ')}</span>
                      </p>
                    ) : (
                      <p className="flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-4 w-4" /> Umowa, warunki i dokumenty są w porządku
                      </p>
                    ))}
                </div>
                <Button size="sm" variant="outline" aria-label={`Edytuj projekt: ${p.name}`} onClick={() => edit(p)}>
                  <Pencil className="mr-1.5 h-4 w-4" /> Edytuj
                </Button>
                <Button
                  size="sm"
                  aria-expanded={shown}
                  aria-label={`${shown ? 'Zwiń' : 'Otwórz'} projekt: ${p.name}`}
                  onClick={() => setOpen(shown ? '' : p.id)}
                >
                  <ChevronDown className={`mr-1.5 h-4 w-4 transition-transform ${shown ? 'rotate-180' : ''}`} />
                  {shown ? 'Zwiń' : 'Otwórz'}
                </Button>
              </div>
              {shown && <Details {...s} x={x} onOrder={onOrder} />}
            </CardContent>
          </Card>
        )
      })}
      {money && <ProjectParts key={projects.length} projectId={main.id} companyId={companyId} agency />}
    </>
  )
}
