'use client'

import { Suspense, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Loader2, Megaphone, Plus, UserSearch } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Page } from '@/components/historia-pojazdow/ui'
import {
  CandidateEditor,
  CandidateList,
  candidateForm,
  Vacancies,
  type CandidateForm,
} from '@/components/work-agency/candidates'
import { AgencyBoard } from '@/components/work-agency/board'
import { AgencyHeading } from '@/components/work-agency/brand'
import { AgencyDocuments } from '@/components/work-agency/documents'
import { AgencyDuties } from '@/components/work-agency/duties'
import { AgencyHours } from '@/components/work-agency/hours'
import { OrderEditor, OrderList, orderForm, type OrderForm } from '@/components/work-agency/orders'
import { AgencyProjects } from '@/components/work-agency/projects'
import { AgencyStart } from '@/components/work-agency/start'
import { AgencyTeam } from '@/components/work-agency/team'
import { AgencyWebsite } from '@/components/work-agency/website'
import { WorkerList } from '@/components/work-agency/workers'
import { useApp } from '@/lib/context'
import { api } from '@/lib/http/client'
import { todayLocal } from '@/lib/vehicle-history/core'
import { useCompanyAccess } from '@/lib/use-company-access'
import type { AgencyData, AgencyProject } from '@/lib/work-agency/core'
import { AGENCY_TABS, ROLE_TABS, type AgencyTab } from '@/lib/work-agency/tabs'

const STORE = 'misk-agencja:'
const remembered = (companyId: string) => {
  try {
    return localStorage.getItem(STORE + companyId) ?? ''
  } catch {
    return ''
  }
}

/** Agencja pracy: kandydaci, zamówienia firm, pracownicy u klientów, dokumenty i obowiązki agencji. */
export default function WorkAgencyPage() {
  return (
    <Suspense>
      <WorkAgency />
    </Suspense>
  )
}

function WorkAgency() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const router = useRouter()
  const path = usePathname()
  const query = useSearchParams()
  const wanted = query.get('tab')
  // Firma może mieć kilka agencji: z linku (powiadomienie), ostatnio otwarta albo pierwsza
  const asked = query.get('agencja')
  const [picked, setPicked] = useState<Record<string, string>>({})
  const agency = companyId ? (asked ?? picked[companyId] ?? remembered(companyId)) : ''
  const pick = useCallback(
    (key: string) => {
      if (!companyId) return
      setPicked(old => ({ ...old, [companyId]: key }))
      try {
        localStorage.setItem(STORE + companyId, key)
      } catch {
        // bez pamięci przeglądarki wybór działa do odświeżenia strony
      }
    },
    [companyId],
  )
  useEffect(() => {
    if (asked) pick(asked)
  }, [asked, pick])
  const [d, setD] = useState<AgencyData | null>(null)
  const canTeam = !!useCompanyAccess(companyId)?.view.team
  // Brygadzista widzi tylko godziny, rekruter tylko kandydatów (serwer daje im tylko te dane)
  const tabs = AGENCY_TABS.filter(([k]) => (d?.role ? ROLE_TABS[d.role].includes(k) : k !== 'zespol' || canTeam))
  // Nowa agencja (bez wpisu i bez kandydatów) zaczyna od listy kroków
  const tab: AgencyTab =
    tabs.find(([k]) => k === wanted)?.[0] ??
    (d?.role ? ROLE_TABS[d.role][0] : d && !d.settings.kraz_number && !d.candidates.length ? 'start' : 'projekty')
  const [failed, setFailed] = useState('')
  const [person, setPerson] = useState<CandidateForm | null>(null)
  const [order, setOrder] = useState<OrderForm | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(
    async (current: () => boolean = () => true) => {
      if (!companyId) return
      try {
        const q = new URLSearchParams({ company_id: companyId, agency })
        const r = await api<AgencyData>(`/api/agencja-pracy?${q}`)
        if (!current()) return
        setD(r)
        setFailed('')
      } catch (e) {
        if (current()) setFailed((e as Error).message)
      }
    },
    [companyId, agency],
  )
  useEffect(() => {
    let active = true
    setD(null)
    setPerson(null)
    setOrder(null)
    void load(() => active)
    return () => {
      active = false
    }
  }, [load])

  async function act(fn: () => Promise<unknown>, ok: string): Promise<boolean> {
    setBusy(true)
    try {
      await fn()
      await load()
      toast.success(ok)
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setBusy(false)
    }
  }
  const top = () => window.scrollTo({ top: 0 })
  const openAgency = (key: string) => {
    pick(key)
    if (asked) router.replace(`${path}?tab=${tab}`, { scroll: false })
  }

  if (!companyId) return <p className="p-6 text-muted-foreground">Wybierz firmę.</p>
  const count: Partial<Record<AgencyTab, number>> = d
    ? {
        kandydaci: d.candidates.filter(c => c.stage === 'new').length,
        zamowienia: d.orders.filter(o => o.status === 'new').length,
        godziny: d.submitted,
      }
    : {}

  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {d ? (
          <AgencyHeading brand={d.brand} companyId={companyId} agency={d.agency} />
        ) : (
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <UserSearch className="h-6 w-6 text-primary" /> Agencja pracy
          </h1>
        )}
        <div className="flex flex-wrap gap-2">
          {d && !d.only && (
            <Button asChild variant="outline">
              <Link href="/poczta/mailing">
                <Megaphone className="mr-1.5 h-4 w-4" /> Lista mailingowa
              </Link>
            </Button>
          )}
          {tab === 'kandydaci' && d && (
            <Button
              onClick={() => {
                setPerson(candidateForm())
                top()
              }}
            >
              <Plus className="mr-1.5 h-4 w-4" /> Nowy kandydat
            </Button>
          )}
          {tab === 'zamowienia' && d && (
            <Button
              onClick={() => {
                setOrder(orderForm())
                top()
              }}
            >
              <Plus className="mr-1.5 h-4 w-4" /> Nowe zamówienie
            </Button>
          )}
        </div>
      </div>
      {d && d.agencies.length > 1 && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Agencja" data-testid="agencje">
          <span className="text-sm text-muted-foreground">Agencja:</span>
          {d.agencies.map(a => (
            <Button
              key={a.key}
              size="sm"
              variant={a.key === d.agency ? 'secondary' : 'ghost'}
              aria-pressed={a.key === d.agency}
              onClick={() => openAgency(a.key)}
            >
              {a.name}
            </Button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {(tabs.length > 1 ? tabs : []).map(([k, label]) => (
          <Button
            key={k}
            size="sm"
            variant={tab === k ? 'default' : 'outline'}
            onClick={() => router.replace(`${path}?tab=${k}`, { scroll: false })}
          >
            {label}
            {!!count[k] && ` (${count[k]})`}
          </Button>
        ))}
      </div>
      {failed && <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{failed}</p>}
      {!d && !failed && <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />}
      {d && !d.role && !d.settings.kraz_number && tab !== 'obowiazki' && tab !== 'start' && (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Nie wpisano numeru KRAZ. Bez wpisu do rejestru agencji nie wolno kierować ludzi do pracy. Numer i datę wpisz w
          zakładce „Obowiązki agencji”.
        </p>
      )}
      {d && (
        <Content
          key={d.agency}
          {...{ d, companyId, busy, act, tab, person, setPerson, order, setOrder, top }}
          onAgency={openAgency}
          onOrder={p => {
            setOrder(orderForm(undefined, p))
            router.replace(`${path}?tab=zamowienia`, { scroll: false })
            top()
          }}
        />
      )}
    </Page>
  )
}

function Content({
  tab,
  person,
  setPerson,
  order,
  setOrder,
  top,
  onOrder,
  onAgency,
  ...rest
}: {
  d: AgencyData
  companyId: string
  busy: boolean
  act: (fn: () => Promise<unknown>, ok: string) => Promise<boolean>
  tab: AgencyTab
  person: CandidateForm | null
  setPerson: (f: CandidateForm | null) => void
  order: OrderForm | null
  setOrder: (f: OrderForm | null) => void
  top: () => void
  onOrder: (p: AgencyProject) => void
  onAgency: (key: string) => void
}) {
  const shared = { ...rest, today: todayLocal() }
  if (tab === 'start') return <AgencyStart {...shared} />
  if (tab === 'kandydaci')
    return (
      <>
        {rest.d.role === 'recruiter' && !person && <Vacancies {...shared} />}
        {person && <CandidateEditor {...shared} form={person} setForm={setPerson} />}
        <CandidateList
          {...shared}
          onEdit={c => {
            setPerson(candidateForm(c))
            top()
          }}
        />
      </>
    )
  if (tab === 'zamowienia')
    return (
      <>
        {order && <OrderEditor {...shared} form={order} setForm={setOrder} />}
        <OrderList
          {...shared}
          onEdit={o => {
            setOrder(orderForm(o))
            top()
          }}
        />
      </>
    )
  if (tab === 'tablica') return <AgencyBoard {...shared} />
  if (tab === 'godziny') return <AgencyHours {...shared} />
  if (tab === 'projekty') return <AgencyProjects {...shared} onOrder={onOrder} onAgency={onAgency} />
  if (tab === 'pracownicy') return <WorkerList {...shared} />
  if (tab === 'dokumenty') return <AgencyDocuments {...shared} />
  if (tab === 'zespol') return <AgencyTeam {...shared} />
  if (tab === 'strona') return <AgencyWebsite {...shared} />
  return <AgencyDuties {...shared} />
}
