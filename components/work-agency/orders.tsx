'use client'

import { useState } from 'react'
import { Pencil, Trash2, UserPlus } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { fmtDate, fmtMoney } from '@/components/historia-pojazdow/ui'
import { selectCls } from '@/components/zlecenia/ui'
import { PlacementForm } from '@/components/work-agency/placement-form'
import { Choice, Field, type Shared } from '@/components/work-agency/ui'
import { api } from '@/lib/http/client'
import {
  ORDER_STATUS,
  orderMissing,
  EMPLOYER_PCT,
  hourCost,
  SERVICES,
  takesWorkers,
  type AgencyProject,
  type HourCost,
  type Order,
  type OrderStatus,
} from '@/lib/work-agency/core'
import { agencyProjects, mainProject, sameClient } from '@/lib/work-agency/projects'

const TEXTS = [
  'client_name',
  'client_nip',
  'contact_name',
  'phone',
  'email',
  'service',
  'job',
  'city',
  'headcount',
  'start_date',
  'end_date',
  'worker_rate',
  'client_rate',
  'terms_on',
  'project_id',
  'employer_pct',
  'extra_cost',
  'notes',
] as const
type Text = (typeof TEXTS)[number]
export type OrderForm = Record<Text, string> & { id: string }
/** Firma i miejsce z projektu: zamówienie zawsze zgadza się z firmą, z którą jest umowa. */
const fromProject = (p: AgencyProject) => ({
  project_id: p.id,
  ...(p.buyer_name ? { client_name: p.buyer_name, client_nip: p.buyer_nip ?? '' } : {}),
  ...(p.site_address ? { city: p.site_address } : {}),
})
export const orderForm = (o?: Order, p?: AgencyProject): OrderForm => ({
  ...(Object.fromEntries(TEXTS.map(k => [k, String(o?.[k] ?? '')])) as Record<Text, string>),
  ...(o ? {} : { service: 'temp', headcount: '1' }),
  ...(p ? fromProject(p) : {}),
  id: o?.id ?? '',
})

const TONE: Record<OrderStatus, string> = {
  new: 'bg-sky-100 text-sky-900',
  active: 'bg-emerald-100 text-emerald-900',
  closed: 'bg-slate-200 text-slate-800',
  lost: 'bg-slate-200 text-slate-800',
}

const NEW_PLACE = 'new'

/** Pełny koszt godziny: co dostaje pracownik, ile dopłaca agencja i co jej zostaje. */
function HourCostLine({ c }: { c: HourCost }) {
  return (
    <p className="text-sm text-muted-foreground" data-testid="koszt-godziny">
      Godzina kosztuje Cię {fmtMoney(c.total)}: pracownik {fmtMoney(c.worker)} brutto, składki pracodawcy około{' '}
      {fmtMoney(c.employer)}
      {c.extra > 0 && `, nocleg i dojazd ${fmtMoney(c.extra)}`}.
      {c.left !== null && (
        <span className={`font-medium ${c.left > 0 ? 'text-foreground' : 'text-red-700 dark:text-red-400'}`}>
          {' '}
          {c.left > 0 ? 'Zostaje' : 'Brakuje'} {fmtMoney(Math.abs(c.left))} z godziny
          {c.left > 0 && c.margin !== null && ` (${String(c.margin).replace('.', ',')}%)`}.
        </span>
      )}
    </p>
  )
}

export function OrderEditor({
  form,
  setForm,
  d,
  companyId,
  busy,
  act,
}: Shared & { form: OrderForm; setForm: (f: OrderForm | null) => void }) {
  const field = (k: Text, label: string, type?: string, placeholder?: string) => (
    <Field
      id={k}
      label={label}
      type={type}
      placeholder={placeholder}
      value={form[k]}
      onChange={v => setForm({ ...form, [k]: v })}
    />
  )
  const save = async () => {
    const { id, ...body } = form
    const ok = await act(async () => {
      if (body.project_id === NEW_PLACE) {
        const project = await api<{ id: string }>('/api/agencja-pracy/projekty', {
          method: 'POST',
          body: JSON.stringify({
            company_id: companyId,
            agency: d.agency,
            name: [form.client_name.trim(), form.city.trim()].filter(Boolean).join(', '),
            kind: 'workplace',
            buyer_name: own ? '' : form.client_name,
            buyer_nip: own ? '' : form.client_nip,
            site_address: form.city,
          }),
        })
        // Gdyby zapis zamówienia się nie udał, druga próba nie założy projektu jeszcze raz
        body.project_id = project.id
        setForm({ ...form, project_id: project.id })
      }
      await api(id ? `/api/agencja-pracy/zamowienia/${id}` : '/api/agencja-pracy/zamowienia', {
        method: id ? 'PATCH' : 'POST',
        body: JSON.stringify({ company_id: companyId, agency: d.agency, ...body }),
      })
    }, 'Zapisano zamówienie.')
    if (ok) setForm(null)
  }
  const temp = form.service === 'temp'
  const own = form.service === 'own'
  const main = mainProject(d)
  const projects = agencyProjects(d).filter(p => p.status === 'active' || p.id === form.project_id)
  const picked = projects.find(p => p.id === form.project_id)
  const otherClient = !own && !!picked?.buyer_name && !!form.client_name.trim() && !sameClient(form, picked)
  const n = (v: string) => (v.trim() ? Number(v.replace(',', '.')) : null)
  const rates = [form.worker_rate, form.client_rate, form.employer_pct, form.extra_cost].map(n)
  const cost = rates.some(Number.isNaN)
    ? null
    : hourCost({
        worker_rate: rates[0],
        client_rate: own ? null : rates[1],
        employer_pct: rates[2],
        extra_cost: rates[3],
      })
  return (
    <Card className="border-primary">
      <CardHeader>
        <CardTitle className="text-base">{form.id ? 'Zmiana zamówienia' : 'Nowe zamówienie'}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          {main && (
            <Choice
              id="project_id"
              label="Projekt"
              value={form.project_id}
              empty="wybierz projekt"
              options={[...projects.map(p => [p.id, p.name] as const), [NEW_PLACE, '+ nowy projekt z tego zamówienia']]}
              onChange={v => {
                const p = projects.find(x => x.id === v)
                setForm({ ...form, ...(p ? fromProject(p) : { project_id: v }) })
              }}
            />
          )}
          {field('client_name', own ? 'Nazwa budowy, magazynu albo działu' : 'Nazwa firmy')}
          {!own && field('client_nip', 'NIP')}
          {field('contact_name', 'Osoba kontaktowa')}
          {field('phone', 'Telefon')}
          {field('email', 'E-mail')}
          <Choice
            id="service"
            label="Rodzaj usługi"
            value={form.service}
            options={Object.entries(SERVICES)}
            onChange={v => setForm({ ...form, service: v })}
          />
          {field('job', 'Stanowisko albo rodzaj pracy')}
          {field('headcount', 'Ile osób', 'number')}
          {field('city', 'Miejsce pracy')}
          {field('start_date', 'Od kiedy', 'date')}
          {field('end_date', 'Do kiedy', 'date')}
          {temp && field('terms_on', 'Pisemne uzgodnienia z firmą z dnia', 'date')}
          {(temp || own) && field('worker_rate', 'Stawka pracownika brutto za godzinę (грн)', 'number')}
          {temp && field('client_rate', 'Stawka dla firmy netto za godzinę (грн)', 'number')}
          {(temp || own) &&
            field('employer_pct', 'Składki pracodawcy (% stawki brutto)', 'number', String(EMPLOYER_PCT))}
          {(temp || own) && field('extra_cost', 'Nocleg, dojazd, odzież na godzinę (грн)', 'number')}
          <div className="sm:col-span-3">{field('notes', 'Notatki')}</div>
        </div>
        {otherClient && (
          <p className="text-sm text-amber-700 dark:text-amber-400">
            Projekt {picked.name} jest dla firmy {picked.buyer_name}. Dla innej firmy załóż osobny projekt, bo ma inną
            umowę i warunki.
          </p>
        )}
        {cost && <HourCostLine c={cost} />}
        {temp && (
          <p className="text-sm text-muted-foreground">
            Przed umową z pracownikiem uzgodnij z firmą na piśmie: rodzaj pracy, kwalifikacje, okres, godziny, miejsce,
            wynagrodzenie i warunki BHP (art. 9 ustawy o zatrudnianiu pracowników tymczasowych).
          </p>
        )}
        <div className="flex gap-2">
          <Button disabled={busy || !form.client_name.trim() || !form.job.trim()} onClick={() => void save()}>
            Zapisz zamówienie
          </Button>
          <Button variant="ghost" onClick={() => setForm(null)}>
            Anuluj
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

export function OrderList(props: Shared & { onEdit: (o: Order) => void }) {
  const { d, today, busy, act, onEdit } = props
  const [all, setAll] = useState(false)
  const [assign, setAssign] = useState('')
  if (!d.orders.length)
    return (
      <EmptyState
        title="Nie ma jeszcze zamówień"
        hint="Kliknij „Nowe zamówienie” i wpisz firmę, która szuka ludzi: ile osób, gdzie, od kiedy i za ile."
      />
    )
  const open = (o: Order) => o.status === 'new' || o.status === 'active'
  const rows = d.orders.filter(o => all || open(o))
  const closed = d.orders.length - d.orders.filter(open).length
  return (
    <>
      {rows.map(o => {
        const people = d.placements.filter(p => p.order_id === o.id && (!p.end_date || p.end_date >= today)).length
        const waiting = d.candidates.filter(c => c.order_id === o.id && !c.worker_id && c.stage !== 'rejected').length
        const missing = open(o) ? orderMissing(o) : []
        const cost = takesWorkers(o) ? hourCost(o) : null
        const place = d.projects.find(p => p.id === o.project_id)
        return (
          <Card key={o.id} data-testid="zamowienie">
            <CardContent className="flex flex-wrap items-center gap-3">
              <div className="mr-auto min-w-0 space-y-0.5">
                <p className="font-medium">
                  {o.client_name}: {o.job}{' '}
                  <Badge variant="secondary" className={TONE[o.status]}>
                    {ORDER_STATUS[o.status]}
                  </Badge>
                </p>
                <p className="text-sm">
                  {takesWorkers(o) ? `Pracuje ${people} z ${o.headcount} osób` : `Potrzeba osób: ${o.headcount}`}
                  {waiting > 0 && ` · kandydaci w rozmowach: ${waiting}`}
                </p>
                <p className="text-sm text-muted-foreground">
                  {[
                    place && `projekt ${place.name}`,
                    o.city,
                    o.start_date && `od ${fmtDate(o.start_date)}`,
                    o.end_date && `do ${fmtDate(o.end_date)}`,
                    o.contact_name,
                    o.phone,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {cost && <HourCostLine c={cost} />}
                {missing.length > 0 && (
                  <p className="text-sm text-amber-700 dark:text-amber-400">Brakuje: {missing.join(', ')}</p>
                )}
                {o.notes && <p className="text-sm">{o.notes}</p>}
              </div>
              <select
                aria-label={`Status: ${o.client_name}, ${o.job}`}
                className={`${selectCls} !w-auto`}
                disabled={busy}
                value={o.status}
                onChange={e =>
                  void act(
                    () =>
                      api(`/api/agencja-pracy/zamowienia/${o.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ status: e.target.value }),
                      }),
                    'Zmieniono status.',
                  )
                }
              >
                {Object.entries(ORDER_STATUS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
              {takesWorkers(o) && open(o) && (
                <Button size="sm" onClick={() => setAssign(assign === o.id ? '' : o.id)}>
                  <UserPlus className="mr-1.5 h-4 w-4" /> Skieruj pracownika
                </Button>
              )}
              <Button size="sm" variant="outline" aria-label={`Edytuj: ${o.client_name}`} onClick={() => onEdit(o)}>
                <Pencil className="h-4 w-4" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                aria-label={`Usuń: ${o.client_name}, ${o.job}`}
                onClick={() => {
                  if (window.confirm(`Usunąć zamówienie: ${o.client_name}, ${o.job}?`))
                    void act(
                      () => api(`/api/agencja-pracy/zamowienia/${o.id}`, { method: 'DELETE' }),
                      'Usunięto zamówienie.',
                    )
                }}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
              {assign === o.id && <PlacementForm {...props} order={o} onClose={() => setAssign('')} />}
            </CardContent>
          </Card>
        )
      })}
      {closed > 0 && (
        <Button variant="link" className="px-0" onClick={() => setAll(!all)}>
          {all ? 'Ukryj zakończone' : `Pokaż zakończone (${closed})`}
        </Button>
      )}
    </>
  )
}
