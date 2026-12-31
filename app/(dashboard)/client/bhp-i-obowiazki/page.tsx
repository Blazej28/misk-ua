'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ClipboardCheck, Loader2, Pencil, Printer } from 'lucide-react'
import { toast } from 'sonner'
import { DutyRow } from '@/components/business-duties/duty-row'
import { ProfileForm } from '@/components/business-duties/profile-form'
import { fmtDate, Page } from '@/components/historia-pojazdow/ui'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Progress } from '@/components/ui/progress'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DUTIES, DUTIES_CHECKED_AT } from '@/lib/business-duties/content'
import { buildChecklist, progress, type Bucket, type DutyMark, type DutyProfile } from '@/lib/business-duties/core'
import { useApp } from '@/lib/context'
import { api } from '@/lib/http/client'
import { INDUSTRIES } from '@/lib/onboarding/rules'
import { todayLocal } from '@/lib/vehicle-history/core'

interface State {
  profile: DutyProfile
  saved: boolean
  marks: Record<string, DutyMark>
}

const BUCKETS: { key: Bucket; label: string; empty: string }[] = [
  {
    key: 'todo',
    label: 'Do przygotowania',
    empty: 'Wszystko przygotowane. Program przypomni, gdy skończy się ważność.',
  },
  { key: 'watch', label: 'Na co uważać', empty: 'Dla tego profilu nie ma dodatkowych zasad.' },
  { key: 'have', label: 'Mam', empty: 'Nic jeszcze nie jest odhaczone. Kliknij „Mam to” przy punkcie z listy.' },
  { key: 'na', label: 'Nie dotyczy', empty: 'Punkty oznaczone „Nie dotyczy” pojawią się tutaj.' },
]
const GROUPS = [
  { key: 'bhp', label: 'Bezpieczeństwo pracy (BHP)' },
  { key: 'firma', label: 'Pozwolenia, rejestry i dokumenty' },
] as const

/** BHP i obowiązki: lista dobrana do branży, z odhaczaniem i terminami ważności. */
export default function DutiesPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  // Inna firma = osobny ekran: bez danych i odpowiedzi poprzedniej
  return companyId ? <Duties key={companyId} companyId={companyId} /> : <p className="p-6">Wybierz firmę.</p>
}

function Duties({ companyId }: { companyId: string }) {
  const [state, setState] = useState<State | null>(null)
  const [draft, setDraft] = useState<DutyProfile | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [bucket, setBucket] = useState<Bucket>('todo')
  const [saving, setSaving] = useState(false)
  const [marking, setMarking] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const s = await api<State>(`/api/bhp-i-obowiazki?company_id=${encodeURIComponent(companyId)}`)
      setState(s)
      setDraft(s.saved ? null : s.profile)
      setFailed(null)
    } catch (e) {
      setFailed((e as Error).message)
    }
  }, [companyId])
  useEffect(() => {
    void load()
  }, [load])

  const profile = draft ?? state?.profile
  const rows = useMemo(
    () => (state && profile ? buildChecklist(DUTIES, profile, state.marks, todayLocal()) : []),
    [state, profile],
  )
  const p = progress(rows)

  async function saveProfile() {
    if (!draft) return
    setSaving(true)
    try {
      await api('/api/bhp-i-obowiazki', {
        method: 'PUT',
        body: JSON.stringify({ company_id: companyId, profile: draft }),
      })
      setState(s => s && { ...s, profile: draft, saved: true })
      setDraft(null)
      toast.success('Profil zapisany. Lista jest dopasowana do Twojej firmy.')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function mark(item: string, next: DutyMark | null) {
    setMarking(item)
    try {
      await api('/api/bhp-i-obowiazki', {
        method: 'PATCH',
        body: JSON.stringify({
          company_id: companyId,
          item,
          status: next?.status ?? null,
          valid_until: next?.valid_until,
        }),
      })
      setState(s => {
        if (!s) return s
        const marks = { ...s.marks }
        if (next) marks[item] = next
        else delete marks[item]
        return { ...s, marks }
      })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setMarking(null)
    }
  }

  const view = rows.filter(r => r.bucket === bucket)
  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <ClipboardCheck className="h-6 w-6 text-primary print:hidden" /> BHP i obowiązki
        </h1>
        <div className="flex gap-2 print:hidden">
          {state && !draft && (
            <Button variant="outline" onClick={() => setDraft(state.profile)}>
              <Pencil className="mr-1.5 h-4 w-4" /> Zmień profil
            </Button>
          )}
          <Button variant="outline" disabled={!rows.length} onClick={() => window.print()}>
            <Printer className="mr-1.5 h-4 w-4" /> Drukuj listę
          </Button>
        </div>
      </div>
      <p className="max-w-3xl text-muted-foreground print:hidden">
        Wybierz branżę i zaznacz, co robisz. Zobaczysz, co trzeba przygotować i na co uważać. Odhacz to, co już masz.
      </p>
      {failed ? (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{failed}</p>
      ) : !state || !profile ? (
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
      ) : (
        <>
          {draft && <ProfileForm value={draft} onChange={setDraft} onSave={saveProfile} busy={saving} />}
          <div className="space-y-2" data-tour="duties-progress">
            <p className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span className="font-medium">{INDUSTRIES[profile.industry]}</span>
              <span className="text-muted-foreground">
                <span>Przygotowane:</span> <span className="tabular-nums">{`${p.have} / ${p.total}`}</span>
              </span>
            </p>
            <Progress value={p.percent} aria-label="Postęp" className="print:hidden" />
          </div>
          <div className="space-y-4 print:hidden">
            <Tabs value={bucket} onValueChange={v => setBucket(v as Bucket)} data-tour="duties-tabs">
              <TabsList>
                {BUCKETS.map(b => (
                  <TabsTrigger key={b.key} value={b.key}>
                    {`${b.label} (${rows.filter(r => r.bucket === b.key).length})`}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            {!view.length && <EmptyState title={BUCKETS.find(b => b.key === bucket)!.empty} />}
            {GROUPS.map(g => {
              const list = view.filter(r => r.duty.group === g.key)
              if (!list.length) return null
              return (
                <Card key={g.key}>
                  <CardHeader>
                    <CardTitle className="text-base">{g.label}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ul className="divide-y">
                      {list.map(r => (
                        <DutyRow
                          key={r.duty.id}
                          row={r}
                          busy={marking === r.duty.id}
                          onMark={m => mark(r.duty.id, m)}
                        />
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              )
            })}
          </div>
          {/* Wydruk: cała lista z kratkami, niezależnie od otwartej zakładki */}
          <div className="hidden space-y-4 text-sm text-black print:block">
            {BUCKETS.filter(b => b.key !== 'na').map(b => (
              <section key={b.key} className="space-y-2">
                <h2 className="text-base font-semibold">{b.label}</h2>
                {rows
                  .filter(r => r.bucket === b.key)
                  .map(r => (
                    <div key={r.duty.id} className="break-inside-avoid">
                      <p className="font-medium">
                        {b.key === 'watch' ? '• ' : b.key === 'have' ? '☑ ' : '☐ '}
                        <span>{r.duty.title}</span>
                        {r.mark?.valid_until && ` (${fmtDate(r.mark.valid_until)})`}
                      </p>
                      <p>{r.duty.text}</p>
                    </div>
                  ))}
              </section>
            ))}
          </div>
          <p className="max-w-3xl text-xs text-muted-foreground">
            <span>
              To przewodnik po najważniejszych obowiązkach, a nie pełna lista ani porada prawna. Szczegóły ustal ze
              specjalistą BHP albo z urzędem. Przepisy sprawdzone:
            </span>{' '}
            {fmtDate(DUTIES_CHECKED_AT)}
          </p>
        </>
      )}
    </Page>
  )
}
