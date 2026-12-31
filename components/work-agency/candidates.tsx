'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Pencil, Trash2, UserCheck } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { fmtDate, fmtMoney } from '@/components/historia-pojazdow/ui'
import { selectCls } from '@/components/zlecenia/ui'
import { Choice, CitizenshipFields, Field, ForeignerNote, type Shared } from '@/components/work-agency/ui'
import { countryByCode } from '@/lib/hr/legalization/data'
import { api } from '@/lib/http/client'
import { matchesQuery } from '@/lib/vehicle-history/core'
import {
  CONTACT_VIA,
  foreignerCheck,
  hiringBlocked,
  isStale,
  splitName,
  STAGES,
  takesWorkers,
  type Candidate,
  type Stage,
} from '@/lib/work-agency/core'

const TEXTS = [
  'name',
  'phone',
  'email',
  'contact_via',
  'citizenship',
  'stay_basis',
  'stay_valid_until',
  'job',
  'city',
  'available_from',
  'source',
  'consent_on',
  'order_id',
  'notes',
] as const
type Text = (typeof TEXTS)[number]
export type CandidateForm = Record<Text, string> & { id: string }
export const candidateForm = (c?: Candidate): CandidateForm => ({
  ...(Object.fromEntries(TEXTS.map(k => [k, c?.[k] ?? ''])) as Record<Text, string>),
  id: c?.id ?? '',
})

const TONE: Record<Stage, string> = {
  new: 'bg-sky-100 text-sky-900',
  contact: 'bg-amber-100 text-amber-900',
  offered: 'bg-violet-100 text-violet-900',
  hired: 'bg-emerald-100 text-emerald-900',
  rejected: 'bg-slate-200 text-slate-800',
}
const countryName = (code: string | null) => (code === 'PL' ? 'Polska' : (countryByCode(code)?.name ?? code))

export function CandidateEditor({
  form,
  setForm,
  d,
  companyId,
  today,
  busy,
  act,
}: Shared & { form: CandidateForm; setForm: (f: CandidateForm | null) => void }) {
  const set = (p: Partial<CandidateForm>) => setForm({ ...form, ...p })
  const field = (k: Text, label: string, type?: string, placeholder?: string) => (
    <Field
      id={k}
      label={label}
      type={type}
      placeholder={placeholder}
      value={form[k]}
      onChange={v => set({ [k]: v } as Partial<CandidateForm>)}
    />
  )
  const save = async () => {
    const { id, ...body } = form
    const ok = await act(
      () =>
        api(id ? `/api/agencja-pracy/kandydaci/${id}` : '/api/agencja-pracy/kandydaci', {
          method: id ? 'PATCH' : 'POST',
          body: JSON.stringify({ company_id: companyId, agency: d.agency, ...body }),
        }),
      'Zapisano kandydata.',
    )
    if (ok) setForm(null)
  }
  return (
    <Card className="border-primary">
      <CardHeader>
        <CardTitle className="text-base">{form.id ? `Kandydat: ${form.name}` : 'Nowy kandydat'}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          {field('name', 'Imię i nazwisko')}
          {field('phone', 'Telefon', undefined, '+380')}
          <Choice
            id="via"
            label="Jak się kontaktować"
            value={form.contact_via}
            empty="nie wiadomo"
            options={Object.entries(CONTACT_VIA)}
            onChange={v => set({ contact_via: v })}
          />
          <CitizenshipFields
            citizenship={form.citizenship}
            stay={form.stay_basis}
            until={form.stay_valid_until}
            onChange={p => set(p)}
          />
          {field('job', 'Jaka praca', undefined, 'np. magazyn, budowa')}
          {field('city', 'Miejscowość')}
          {field('available_from', 'Może zacząć od', 'date')}
          <Choice
            id="order"
            label="Zamówienie firmy"
            value={form.order_id}
            empty="jeszcze nie wybrano"
            options={d.orders
              .filter(o => o.status === 'new' || o.status === 'active' || o.id === form.order_id)
              .map(o => [o.id, `${o.client_name}: ${o.job}`] as const)}
            onChange={v => set({ order_id: v })}
          />
          {field('email', 'E-mail')}
          {field('source', 'Skąd się zgłosił', undefined, 'np. strona, polecenie')}
          {field('consent_on', 'Zgoda na użycie danych z dnia', 'date')}
          <div className="sm:col-span-3">{field('notes', 'Notatki')}</div>
        </div>
        {form.citizenship && (
          <ForeignerNote
            person={{ citizenship: form.citizenship, stay_basis: form.stay_basis || null }}
            d={d}
            today={today}
          />
        )}
        <div className="flex gap-2">
          <Button disabled={busy || !form.name.trim()} onClick={() => void save()}>
            Zapisz kandydata
          </Button>
          <Button variant="ghost" onClick={() => setForm(null)}>
            Anuluj
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

/** Okno „Zatrudnij”: dane do kartoteki Kadr; umowę robi się potem z szablonu w Kadrach. */
function HireForm({ c, d, today, busy, act, onClose }: Shared & { c: Candidate; onClose: () => void }) {
  const orders = d.orders.filter(o => takesWorkers(o) && (o.status === 'new' || o.status === 'active'))
  const first = orders.find(o => o.id === c.order_id)
  const [f, setF] = useState({
    ...splitName(c.name),
    pesel: '',
    order_id: first?.id ?? '',
    position: first?.job ?? c.job ?? '',
    contract_type: 'civil_law',
    hourly_rate: first?.worker_rate != null ? String(first.worker_rate) : '',
    start_date: first?.start_date && first.start_date >= today ? first.start_date : today,
    end_date: first?.end_date ?? '',
  })
  const set = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }))
  const check = foreignerCheck(c, d.settings, today)
  const blocked = hiringBlocked(check, d.settings)
  const save = async () => {
    if (
      check.level === 'stop' &&
      !window.confirm(`${check.text}\n\nZatrudnić mimo to? Zrób to tylko, gdy masz potwierdzoną inną podstawę pracy.`)
    )
      return
    const ok = await act(
      () => api(`/api/agencja-pracy/kandydaci/${c.id}/zatrudnij`, { method: 'POST', body: JSON.stringify(f) }),
      'Osoba jest w Kadrach. Teraz przygotuj umowę.',
    )
    if (ok) onClose()
  }
  return (
    <div className="w-full space-y-3 rounded-lg border p-3" data-testid="zatrudnij">
      <p className="text-sm text-muted-foreground">
        Osoba trafi do Kadr bez przepisywania danych. Umowę przygotujesz potem z szablonu w zakładce „Pracownicy”.
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field id="h-first" label="Imię" value={f.first_name} onChange={v => set({ first_name: v })} />
        <Field id="h-last" label="Nazwisko" value={f.last_name} onChange={v => set({ last_name: v })} />
        <Field id="h-pesel" label="PESEL (gdy ma)" value={f.pesel} onChange={v => set({ pesel: v })} />
        <Choice
          id="h-order"
          label="Do której firmy"
          value={f.order_id}
          empty="na razie bez firmy"
          options={orders.map(o => [o.id, `${o.client_name}: ${o.job}`] as const)}
          onChange={v => {
            const o = orders.find(x => x.id === v)
            set({
              order_id: v,
              ...(o
                ? {
                    position: o.job,
                    end_date: o.end_date ?? '',
                    ...(o.worker_rate !== null ? { hourly_rate: String(o.worker_rate) } : {}),
                  }
                : {}),
            })
          }}
        />
        <Field id="h-position" label="Stanowisko" value={f.position} onChange={v => set({ position: v })} />
        <Choice
          id="h-type"
          label="Rodzaj umowy"
          value={f.contract_type}
          options={[
            ['civil_law', 'Umowa zlecenia'],
            ['employment_contract', 'Umowa o pracę'],
          ]}
          onChange={v => set({ contract_type: v })}
        />
        <Field
          id="h-rate"
          label="Stawka brutto za godzinę (грн)"
          type="number"
          placeholder="puste = minimalna"
          value={f.hourly_rate}
          onChange={v => set({ hourly_rate: v })}
        />
        <Field
          id="h-start"
          label="Początek pracy"
          type="date"
          value={f.start_date}
          onChange={v => set({ start_date: v })}
        />
        <Field id="h-end" label="Koniec pracy" type="date" value={f.end_date} onChange={v => set({ end_date: v })} />
      </div>
      <ForeignerNote person={c} d={d} today={today} />
      <div className="flex gap-2">
        <Button
          disabled={busy || blocked || !f.first_name.trim() || !f.last_name.trim() || !f.start_date}
          onClick={() => void save()}
        >
          Przenieś do Kadr
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Anuluj
        </Button>
      </div>
    </div>
  )
}

/** Rekruter: do jakiej pracy szukamy ludzi i ilu jeszcze brakuje (bez stawek dla firmy). */
export function Vacancies({ d, today }: Shared) {
  const open = d.orders.map(o => {
    const taken = d.placements.filter(p => p.order_id === o.id && (!p.end_date || p.end_date >= today)).length
    return { o, left: o.headcount - taken }
  })
  const wanted = open.filter(x => x.left > 0)
  return (
    <Card data-testid="wolne-miejsca">
      <CardHeader>
        <CardTitle className="text-base">Kogo szukamy</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1 text-sm">
        {!wanted.length && (
          <p className="text-muted-foreground">Teraz nie ma wolnych miejsc. Dopisuj ludzi na zapas.</p>
        )}
        {wanted.map(({ o, left }) => (
          <p key={o.id}>
            <span className="font-medium">
              {o.job}: {left} os.
            </span>{' '}
            <span className="text-muted-foreground">
              {[
                d.projects.find(p => p.id === o.project_id)?.name ?? o.client_name,
                o.city,
                o.start_date && `od ${fmtDate(o.start_date)}`,
                o.worker_rate !== null && `${fmtMoney(o.worker_rate)} brutto za godzinę`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </p>
        ))}
      </CardContent>
    </Card>
  )
}

export function CandidateList(props: Shared & { onEdit: (c: Candidate) => void }) {
  const { d, today, busy, act, onEdit } = props
  const [query, setQuery] = useState('')
  const [stage, setStage] = useState<Stage | ''>('')
  const [hiring, setHiring] = useState('')
  const rows = useMemo(
    () =>
      d.candidates.filter(
        c =>
          (stage ? c.stage === stage : c.stage !== 'rejected') &&
          matchesQuery([c.name, c.phone, c.job, c.city, countryName(c.citizenship)], query),
      ),
    [d.candidates, query, stage],
  )
  if (!d.candidates.length)
    return (
      <EmptyState
        title="Nie ma jeszcze kandydatów"
        hint="Kliknij „Nowy kandydat” i wpisz osobę, która szuka pracy. Wystarczy imię i telefon."
      />
    )
  const orderName = (id: string | null) => {
    const o = d.orders.find(x => x.id === id)
    return o && `${o.client_name}: ${o.job}`
  }
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Input
          aria-label="Szukaj kandydata"
          placeholder="Nazwisko, telefon, praca albo kraj"
          className="max-w-xs"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
        <select
          aria-label="Etap"
          className={`${selectCls} max-w-xs`}
          value={stage}
          onChange={e => setStage(e.target.value as Stage | '')}
        >
          <option value="">Wszystkie etapy (bez odrzuconych)</option>
          {Object.entries(STAGES).map(([k, label]) => (
            <option key={k} value={k}>
              {label} ({d.candidates.filter(c => c.stage === k).length})
            </option>
          ))}
        </select>
      </div>
      {!rows.length && <EmptyState title="Nie ma takiego kandydata" />}
      {rows.slice(0, 200).map(c => (
        <Card key={c.id} data-testid="kandydat">
          <CardContent className="flex flex-wrap items-center gap-3">
            <div className="mr-auto min-w-0 space-y-0.5">
              <p className="font-medium">
                {c.name}{' '}
                <Badge variant="secondary" className={TONE[c.stage]}>
                  {STAGES[c.stage]}
                </Badge>
              </p>
              <p className="text-sm text-muted-foreground">
                {[
                  c.phone && `${c.phone}${c.contact_via ? ` (${CONTACT_VIA[c.contact_via]})` : ''}`,
                  countryName(c.citizenship),
                  c.job,
                  c.city,
                  c.available_from && `od ${fmtDate(c.available_from)}`,
                  orderName(c.order_id),
                  c.added_by && `dopisuje: ${c.added_by}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {c.notes && <p className="text-sm">{c.notes}</p>}
              {!c.worker_id && c.stage !== 'rejected' && hiring !== c.id && (
                <ForeignerNote person={c} d={d} today={today} />
              )}
              {isStale(c, today) && (
                <p className="text-sm text-amber-700 dark:text-amber-400">
                  Bez zmian od roku. Usuń dane albo zapytaj, czy ta osoba nadal szuka pracy.
                </p>
              )}
            </div>
            {c.worker_id ? (
              !d.only && (
                <Button size="sm" variant="outline" asChild>
                  <Link href={`/hr/attendance?tab=workers&edit=${c.worker_id}`}>Otwórz w Kadrach</Link>
                </Button>
              )
            ) : (
              <>
                <select
                  aria-label={`Etap: ${c.name}`}
                  className={`${selectCls} !w-auto`}
                  disabled={busy}
                  value={c.stage}
                  onChange={e =>
                    void act(
                      () =>
                        api(`/api/agencja-pracy/kandydaci/${c.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ stage: e.target.value }),
                        }),
                      'Zmieniono etap.',
                    )
                  }
                >
                  {Object.entries(STAGES)
                    .filter(([k]) => k !== 'hired' || c.stage === 'hired')
                    .map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                </select>
                {c.stage !== 'rejected' && d.role !== 'recruiter' && (
                  <Button size="sm" onClick={() => setHiring(hiring === c.id ? '' : c.id)}>
                    <UserCheck className="mr-1.5 h-4 w-4" /> Zatrudnij
                  </Button>
                )}
              </>
            )}
            <Button size="sm" variant="outline" aria-label={`Edytuj: ${c.name}`} onClick={() => onEdit(c)}>
              <Pencil className="h-4 w-4" />
            </Button>
            {d.role !== 'recruiter' && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                aria-label={`Usuń: ${c.name}`}
                onClick={() => {
                  if (
                    window.confirm(
                      `Usunąć dane kandydata: ${c.name}?${c.worker_id ? ' Osoba w Kadrach i jej umowy zostają.' : ''}`,
                    )
                  )
                    void act(
                      () => api(`/api/agencja-pracy/kandydaci/${c.id}`, { method: 'DELETE' }),
                      'Usunięto kandydata.',
                    )
                }}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
            {hiring === c.id && !c.worker_id && <HireForm {...props} c={c} onClose={() => setHiring('')} />}
          </CardContent>
        </Card>
      ))}
      {rows.length > 200 && (
        <p className="text-sm text-muted-foreground">Pokazujemy 200 osób. Resztę znajdziesz wyszukiwarką.</p>
      )}
    </>
  )
}
