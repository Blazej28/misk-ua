'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Copy, Loader2, MessageCircle, Pencil, Trash2, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { EmptyState } from '@/components/ui/empty-state'
import { Choice, Field, type Shared } from '@/components/work-agency/ui'
import { api } from '@/lib/http/client'
import {
  AGENCY_ROLE_LABELS,
  agencyKeys,
  agencyOfTokens,
  agencyRole,
  agencyTokens,
  isAgencyOnly,
  type AgencyRole,
} from '@/lib/team'
import { inviteWhatsAppUrl } from '@/lib/team-invite-text'
import { agencyProjects } from '@/lib/work-agency/projects'

type Kind = AgencyRole | 'all'
const KINDS: Record<Kind, [string, string]> = {
  foreman: [
    AGENCY_ROLE_LABELS.foreman,
    'Wpisuje godziny ludzi ze swoich projektów i wysyła je do sprawdzenia. Nie widzi stawek ani innych projektów.',
  ],
  recruiter: [
    AGENCY_ROLE_LABELS.recruiter,
    'Dopisuje kandydatów i widzi, kogo szukasz. Nie widzi stawek dla firm, umów ani godzin.',
  ],
  all: ['Prowadzi całą agencję', 'Widzi i zmienia wszystko w agencji: projekty, ludzi, stawki i godziny.'],
}

interface Person {
  id: string
  who: string
  email: string
  kind: Kind
  projects: string[]
  /** Agencje firmy, które ta osoba widzi (brygadzista: te od swoich projektów) */
  agencies: string[]
  /** Zaproszenie, którego osoba jeszcze nie przyjęła */
  invite?: { link: string | null; expired: boolean }
}
interface TeamData {
  members: {
    id: string
    name: string
    email: string
    role: string
    agency: { role: AgencyRole; projects: string[] } | null
    agencies: string[]
    permissions: string[]
    modules: Record<string, string>
  }[]
  invitations: {
    id: string
    email: string
    role: string
    permissions: string[]
    link: string | null
    expired: boolean
  }[]
}
const kindOf = (role: string, saved: string[]): Pick<Person, 'kind' | 'projects'> | null => {
  const a = agencyRole(role, saved)
  return a ? { kind: a.role, projects: a.projects } : isAgencyOnly(role, saved) ? { kind: 'all', projects: [] } : null
}
const grant = ({ kind, projects, agencies }: Pick<Person, 'kind' | 'projects' | 'agencies'>) => ({
  role: 'invoicer',
  permissions: [
    ...(kind === 'all' ? ['module:work_agency:full'] : agencyTokens(kind, projects)),
    ...(kind === 'foreman' ? [] : agencyOfTokens(agencies)),
  ],
})
const empty = { email: '', phone: '', kind: 'foreman' as Kind, projects: [] as string[], agencies: [] as string[] }

/** „Zespół”: brygadziści, rekruterzy i osoby od całej agencji; zapis przez Dostępy firmy. */
export function AgencyTeam({ d, companyId, busy, act }: Shared) {
  const [people, setPeople] = useState<Person[] | null>(null)
  const [failed, setFailed] = useState('')
  const [form, setForm] = useState<(typeof empty & { id?: string }) | null>(null)
  const load = useCallback(
    async (current: () => boolean = () => true) => {
      try {
        const r = await api<TeamData>(`/api/team?companyId=${encodeURIComponent(companyId)}`)
        if (!current()) return
        setPeople([
          ...r.members.flatMap(m => {
            const k = m.agency
              ? { kind: m.agency.role as Kind, projects: m.agency.projects }
              : kindOf(m.role, [...m.permissions, ...Object.entries(m.modules).map(([x, l]) => `module:${x}:${l}`)])
            return k ? [{ id: m.id, who: m.name || m.email, email: m.email, agencies: m.agencies, ...k }] : []
          }),
          ...r.invitations.flatMap(i => {
            const k = kindOf(i.role, i.permissions)
            return k
              ? [
                  {
                    id: i.id,
                    who: i.email,
                    email: i.email,
                    agencies: agencyKeys(i.permissions),
                    ...k,
                    invite: { link: i.link, expired: i.expired },
                  },
                ]
              : []
          }),
        ])
        setFailed('')
      } catch (e) {
        if (current()) setFailed((e as Error).message)
      }
    },
    [companyId],
  )
  useEffect(() => {
    let active = true
    void load(() => active)
    return () => {
      active = false
    }
  }, [load])

  const projects = agencyProjects(d)
  const run: Shared['act'] = (fn, ok) =>
    act(async () => {
      await fn()
      await load()
    }, ok)
  const whatsApp = (p: { email: string; kind: Kind; link: string; phone?: string }) =>
    inviteWhatsAppUrl({ ...p, who: d.brand.name || d.brand.company, role: KINDS[p.kind][0].toLowerCase() })
  const save = async (byWhatsApp = false) => {
    if (!form) return
    const { id, email, phone, kind } = form
    // Okno od razu po kliknięciu, inaczej przeglądarka je zablokuje
    const w = byWhatsApp ? window.open('', '_blank') : null
    let link = ''
    const ok = await run(
      () =>
        id
          ? api(`/api/team/members/${id}`, { method: 'PATCH', body: JSON.stringify(grant(form)) })
          : api<{ link?: string }>('/api/team/invitations', {
              method: 'POST',
              body: JSON.stringify({ companyId, email, ...grant(form) }),
            }).then(r => {
              link = r.link ?? ''
              if (w && link) w.location.href = whatsApp({ email: email.trim(), kind, link, phone })
            }),
      id
        ? 'Zapisano rolę.'
        : byWhatsApp
          ? 'Zaproszenie gotowe. Wyślij wiadomość w WhatsAppie.'
          : 'Wysłano zaproszenie na e-mail.',
    )
    if (!link) w?.close()
    if (ok) setForm(null)
  }
  const copy = async (link: string) => {
    await navigator.clipboard.writeText(link).catch(() => null)
    toast.success('Skopiowano link do zaproszenia.')
  }

  const blocked =
    busy ||
    !form ||
    (!form.id && !form.email.trim()) ||
    !(form.kind === 'foreman' ? form.projects : form.agencies).length

  if (failed)
    return <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{failed}</p>
  if (!people) return <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Każda osoba loguje się swoim adresem e-mail i widzi tylko swoją część agencji, bez reszty firmy.
        </p>
        {!form && (
          <Button onClick={() => setForm({ ...empty, agencies: [d.agency] })}>
            <UserPlus className="mr-1.5 h-4 w-4" /> Dodaj osobę
          </Button>
        )}
      </div>
      {form && (
        <Card className="border-primary">
          <CardHeader>
            <CardTitle className="text-base">{form.id ? `Rola: ${form.email}` : 'Nowa osoba w zespole'}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              {!form.id && (
                <Field
                  id="t-email"
                  label="E-mail"
                  type="email"
                  value={form.email}
                  onChange={v => setForm({ ...form, email: v })}
                />
              )}
              {!form.id && (
                <Field
                  id="t-phone"
                  label="Telefon do WhatsAppa (możesz pominąć)"
                  type="tel"
                  value={form.phone}
                  onChange={v => setForm({ ...form, phone: v })}
                />
              )}
              <Choice
                id="t-kind"
                label="Rola"
                value={form.kind}
                options={(Object.keys(KINDS) as Kind[]).map(k => [k, KINDS[k][0]] as const)}
                onChange={v => setForm({ ...form, kind: v as Kind })}
              />
            </div>
            <p className="text-sm text-muted-foreground">{KINDS[form.kind][1]}</p>
            {form.kind === 'foreman' && (
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Projekty tej osoby</legend>
                {!projects.length && (
                  <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                    Brygadzista widzi tylko swoje projekty, a ta agencja nie ma jeszcze żadnego.{' '}
                    <Link className="font-medium underline" href="/agencja-pracy?tab=projekty">
                      Dodaj projekt
                    </Link>
                    , a potem wróć tutaj i go zaznacz.
                  </p>
                )}
                {projects.map(p => (
                  <label key={p.id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={form.projects.includes(p.id)}
                      onCheckedChange={c =>
                        setForm({
                          ...form,
                          projects: c === true ? [...form.projects, p.id] : form.projects.filter(x => x !== p.id),
                        })
                      }
                    />
                    {p.name}
                  </label>
                ))}
              </fieldset>
            )}
            {form.kind !== 'foreman' && d.agencies.length > 1 && (
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Agencje tej osoby</legend>
                {d.agencies.map(a => (
                  <label key={a.key} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={form.agencies.includes(a.key)}
                      onCheckedChange={c =>
                        setForm({
                          ...form,
                          agencies: c === true ? [...form.agencies, a.key] : form.agencies.filter(x => x !== a.key),
                        })
                      }
                    />
                    {a.name}
                  </label>
                ))}
              </fieldset>
            )}
            {form.kind === 'foreman' && projects.length > 0 && !form.projects.length && (
              <p className="text-sm text-amber-700 dark:text-amber-400">Zaznacz co najmniej jeden projekt.</p>
            )}
            {!form.id && (
              <p className="text-sm text-muted-foreground">
                „Wyślij na WhatsApp” otwiera gotową wiadomość z linkiem, a kopia idzie na e-mail. E-mail jest potrzebny,
                bo tym adresem osoba się loguje.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {!form.id && (
                <Button disabled={blocked} onClick={() => void save(true)}>
                  <MessageCircle className="mr-1.5 h-4 w-4" /> Wyślij na WhatsApp
                </Button>
              )}
              <Button variant={form.id ? 'default' : 'outline'} disabled={blocked} onClick={() => void save()}>
                {form.id ? 'Zapisz rolę' : 'Wyślij tylko e-mail'}
              </Button>
              <Button variant="ghost" onClick={() => setForm(null)}>
                Anuluj
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
      {!people.length && !form && (
        <EmptyState
          title="Nikt jeszcze nie pracuje z Tobą w agencji"
          hint="Dodaj brygadzistę, który wyśle godziny ze swojego projektu, albo rekrutera, który dopisze ludzi."
        />
      )}
      {people.map(p => (
        <Card key={p.id} data-testid="osoba-w-zespole">
          <CardContent className="flex flex-wrap items-center gap-3">
            <div className="mr-auto min-w-0 space-y-0.5">
              <p className="font-medium">
                {p.who} <Badge variant="secondary">{KINDS[p.kind][0]}</Badge>{' '}
                {p.invite && (
                  <Badge variant="outline">{p.invite.expired ? 'zaproszenie wygasło' : 'czeka na przyjęcie'}</Badge>
                )}
              </p>
              <p className="text-sm text-muted-foreground">
                {[
                  p.who !== p.email && p.email,
                  p.kind === 'foreman' &&
                    (p.projects
                      .map(id => d.projects.find(x => x.id === id)?.name ?? 'projekt poza tą agencją')
                      .filter((x, i, all) => all.indexOf(x) === i)
                      .join(', ') ||
                      'brak projektu'),
                  p.kind !== 'foreman' &&
                    d.agencies.length > 1 &&
                    (p.agencies.flatMap(k => d.agencies.find(a => a.key === k)?.name ?? []).join(', ') ||
                      'brak agencji'),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            {p.invite?.link && !p.invite.expired && (
              <>
                <Button size="sm" variant="outline" asChild>
                  <a
                    href={whatsApp({ email: p.email, kind: p.kind, link: p.invite.link })}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <MessageCircle className="mr-1.5 h-4 w-4" /> WhatsApp
                  </a>
                </Button>
                <Button size="sm" variant="outline" onClick={() => void copy(p.invite!.link!)}>
                  <Copy className="mr-1.5 h-4 w-4" /> Kopiuj link
                </Button>
              </>
            )}
            {!p.invite && (
              <Button
                size="sm"
                variant="outline"
                aria-label={`Zmień rolę: ${p.who}`}
                onClick={() =>
                  setForm({
                    ...empty,
                    id: p.id,
                    email: p.who,
                    kind: p.kind,
                    projects: p.projects,
                    agencies: p.agencies,
                  })
                }
              >
                <Pencil className="h-4 w-4" />
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              aria-label={`Usuń z zespołu: ${p.who}`}
              onClick={() => {
                if (window.confirm(p.invite ? `Anulować zaproszenie: ${p.who}?` : `Odebrać dostęp: ${p.who}?`))
                  void run(
                    () => api(`/api/team/${p.invite ? 'invitations' : 'members'}/${p.id}`, { method: 'DELETE' }),
                    p.invite ? 'Anulowano zaproszenie.' : 'Odebrano dostęp.',
                  )
              }}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </CardContent>
        </Card>
      ))}
      <p className="text-sm text-muted-foreground">
        Osoby z szerszym dostępem do firmy są w{' '}
        <Link className="underline" href="/client/my-accountants">
          Dostępach firmy
        </Link>
        .
      </p>
    </>
  )
}
