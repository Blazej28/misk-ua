'use client'

import { useEffect, useMemo, useState } from 'react'
import { ExternalLink, Loader2, Plus, ShieldAlert, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  nextReviewDate,
  RISK_FACTORS,
  retentionUntil,
  riskScore,
  type RiskAnswers,
  type RiskLevel,
} from '@/lib/aml/core'
import { AML_COUNTRY, AML_T } from '@/lib/aml/texts'
import type { RegistryHistory } from '@/lib/registry/registry-history'
import { AML_PL_LAW } from '@/lib/country/ua/pl-only'
import { RegistryChanges } from './registry-changes'
import { amlApi, fmtDay, RiskBadge } from './aml-ui'
import { todayInCountry } from '@/lib/today'

type Person = {
  role: 'representative' | 'beneficial_owner' | 'client'
  full_name: string
  birth_date: string
  citizenship: string
  id_number: string
  id_document: string
  share_percent: string
  control_type: string
  pep: boolean
}

interface CardResponse {
  company: { id: string; name: string; nip: string | null; default_type: 'company' | 'person' }
  card: Record<string, unknown> | null
  persons: (Partial<Omit<Person, 'share_percent'>> & { share_percent?: number | null })[]
  registry: RegistryHistory | null
  events: {
    id: string
    action: string
    created_at: string
    user_name: string | null
    details: Record<string, unknown>
  }[]
}

const T = AML_T.card
const EMPTY_PERSON = (role: Person['role']): Person => ({
  role,
  full_name: '',
  birth_date: '',
  citizenship: '',
  id_number: '',
  id_document: '',
  share_percent: '',
  control_type: '',
  pep: false,
})
const s = (v: unknown) => (typeof v === 'string' ? v : '')

/** Okno „Karta AML klienta”: identyfikacja, osoby, rejestry/PEP/sankcje, ocena ryzyka, historia. */
export function AmlCardDialog({
  office,
  companyId,
  onClose,
}: {
  office: string | null
  companyId: string | null
  onClose: (changed: boolean) => void
}) {
  const [data, setData] = useState<CardResponse | null>(null)
  const [f, setF] = useState<Record<string, unknown>>({})
  const [persons, setPersons] = useState<Person[]>([])
  const [saving, setSaving] = useState(false)
  const today = todayInCountry()

  useEffect(() => {
    if (!companyId) return
    setData(null)
    amlApi<CardResponse>(
      `/api/office/aml/card?company=${encodeURIComponent(companyId)}${office ? `&office=${encodeURIComponent(office)}` : ''}`,
    )
      .then(d => {
        setData(d)
        const card = d.card ?? {}
        setF({ client_type: d.company.default_type, ...card, risk_answers: (card.risk_answers as RiskAnswers) ?? {} })
        setPersons(
          d.persons.length
            ? d.persons.map(p => ({
                ...EMPTY_PERSON((p.role as Person['role']) ?? 'beneficial_owner'),
                ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v ?? ''])),
                share_percent: p.share_percent === null || p.share_percent === undefined ? '' : String(p.share_percent),
                pep: !!p.pep,
              }))
            : [EMPTY_PERSON(d.company.default_type === 'person' ? 'client' : 'beneficial_owner')],
        )
      })
      .catch(e => {
        toast.error((e as Error).message)
        onClose(false)
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, office])

  const set = (k: string, v: unknown) => setF(prev => ({ ...prev, [k]: v }))
  const answers = (f.risk_answers ?? {}) as RiskAnswers
  const computed = useMemo(
    () =>
      riskScore({
        answers,
        anyPep: persons.some(p => p.pep && p.full_name.trim()),
        pepFound: f.pep_found === true,
        sanctionsFound: f.sanctions_found === true,
        registryDiscrepancy: f.registry_discrepancy === true,
      }),
    [answers, persons, f.pep_found, f.sanctions_found, f.registry_discrepancy],
  )
  const override = (s(f.risk_override) || '') as RiskLevel | ''
  const effective: RiskLevel = override || computed.level
  const reviewFrom = s(f.last_review_at) || s(f.identified_at) || today
  const next = nextReviewDate(reviewFrom, effective)
  const retention = retentionUntil(s(f.relationship_end) || null)
  const isCompany = f.client_type !== 'person'

  const save = async () => {
    if (!companyId) return
    setSaving(true)
    try {
      await amlApi('/api/office/aml/card', {
        method: 'PUT',
        body: JSON.stringify({ ...f, office, company_id: companyId, risk_override: override || null, persons }),
      })
      toast.success(T.saved)
      onClose(true)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const dateField = (k: string, label: string, todayBtn = false) => (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <div className="flex gap-1">
        <Input aria-label={label} type="date" value={s(f[k])} onChange={e => set(k, e.target.value)} className="h-8" />
        {todayBtn && (
          <Button type="button" variant="outline" size="sm" className="h-8" onClick={() => set(k, today)}>
            {T.today}
          </Button>
        )}
      </div>
    </div>
  )
  const check = (k: string, label: string) => (
    <label className="flex items-start gap-2 text-sm">
      <Checkbox checked={f[k] === true} onCheckedChange={v => set(k, v === true)} className="mt-0.5" />
      <span>{label}</span>
    </label>
  )

  return (
    <Dialog open={!!companyId} onOpenChange={o => !o && onClose(false)}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {T.title}
            {data ? `: ${data.company.name}` : ''}
          </DialogTitle>
        </DialogHeader>
        {!data ? (
          <Loader2 className="mx-auto my-10 h-6 w-6 animate-spin text-muted-foreground" />
        ) : (
          <div className="space-y-6 text-sm">
            {data.company.nip && (
              <p className="-mt-3 text-muted-foreground">
                {AML_T.taxId} {data.company.nip}
              </p>
            )}

            {/* 1. Identyfikacja */}
            <section className="space-y-3">
              <h3 className="font-semibold">{T.sectionId}</h3>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs text-muted-foreground">{T.clientType}</span>
                {(['company', 'person'] as const).map(t => (
                  <label key={t} className="flex items-center gap-1.5">
                    <input
                      type="radio"
                      name="aml-type"
                      checked={(f.client_type ?? 'company') === t}
                      onChange={() => set('client_type', t)}
                    />
                    {T.clientTypes[t]}
                  </label>
                ))}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {dateField('identified_at', T.identifiedAt, true)}
                <div className="space-y-1">
                  <Label className="text-xs">{T.method}</Label>
                  <select
                    aria-label={T.method}
                    className="h-8 w-full rounded-md border bg-background px-2"
                    value={s(f.identification_method)}
                    onChange={e => set('identification_method', e.target.value || null)}
                  >
                    <option value="">—</option>
                    {Object.entries(T.methods).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                {dateField('relationship_start', T.start)}
                {dateField('relationship_end', T.end)}
              </div>
              <div className="space-y-1">
                <Label className="text-xs">{T.purpose}</Label>
                <Input
                  aria-label={T.purpose}
                  value={s(f.relationship_purpose)}
                  placeholder={T.purposePh}
                  onChange={e => set('relationship_purpose', e.target.value)}
                  className="h-8"
                />
              </div>
              <p className="text-xs text-muted-foreground">{retention ? T.retention(fmtDay(retention)) : T.endHint}</p>
            </section>

            {/* 2. Osoby */}
            <section className="space-y-3">
              <h3 className="font-semibold">{T.sectionPersons}</h3>
              <p className="text-xs text-muted-foreground">{T.personsHint}</p>
              {persons.map((p, i) => {
                const upd = (patch: Partial<Person>) =>
                  setPersons(prev => prev.map((x, j) => (j === i ? { ...x, ...patch } : x)))
                return (
                  <div key={i} className="space-y-2 rounded-md border p-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        className="h-8 rounded-md border bg-background px-2"
                        value={p.role}
                        onChange={e => upd({ role: e.target.value as Person['role'] })}
                      >
                        {Object.entries(T.roles).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                      <Input
                        value={p.full_name}
                        placeholder={T.fullName}
                        onChange={e => upd({ full_name: e.target.value })}
                        className="h-8 min-w-48 flex-1"
                      />
                      <label className="flex items-center gap-1.5">
                        <Checkbox checked={p.pep} onCheckedChange={v => upd({ pep: v === true })} /> {T.pep}
                      </label>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        aria-label={T.remove}
                        onClick={() => setPersons(prev => prev.filter((_, j) => j !== i))}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-3">
                      <Input
                        type="date"
                        title={T.birthDate}
                        value={p.birth_date}
                        onChange={e => upd({ birth_date: e.target.value })}
                        className="h-8"
                      />
                      <Input
                        value={p.citizenship}
                        placeholder={T.citizenship}
                        onChange={e => upd({ citizenship: e.target.value })}
                        className="h-8"
                      />
                      <Input
                        value={p.id_number}
                        placeholder={T.idNumber}
                        onChange={e => upd({ id_number: e.target.value })}
                        className="h-8"
                      />
                      <Input
                        value={p.id_document}
                        placeholder={T.idDocument}
                        onChange={e => upd({ id_document: e.target.value })}
                        className="h-8"
                      />
                      {p.role === 'beneficial_owner' && (
                        <>
                          <Input
                            type="number"
                            min={0}
                            max={100}
                            value={p.share_percent}
                            placeholder={T.share}
                            onChange={e => upd({ share_percent: e.target.value })}
                            className="h-8"
                          />
                          <Input
                            value={p.control_type}
                            placeholder={T.control}
                            onChange={e => upd({ control_type: e.target.value })}
                            className="h-8"
                          />
                        </>
                      )}
                    </div>
                  </div>
                )
              })}
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setPersons(prev => [...prev, EMPTY_PERSON(isCompany ? 'beneficial_owner' : 'client')])}
                >
                  <Plus className="mr-1 h-4 w-4" /> {T.addPerson}
                </Button>
                <span className="text-xs text-muted-foreground">{T.encrypted}</span>
              </div>
            </section>

            {/* 3. Rejestry, PEP, sankcje */}
            <section className="space-y-3">
              <h3 className="font-semibold">{T.sectionChecks}</h3>
              <div className="flex flex-wrap gap-2">
                {isCompany && (
                  <Button asChild variant="outline" size="sm">
                    <a href={AML_COUNTRY.registry.url} target="_blank" rel="noreferrer">
                      {T.openRegistry} <ExternalLink className="ml-1 h-3.5 w-3.5" />
                    </a>
                  </Button>
                )}
                {AML_COUNTRY.sanctions.map(l => (
                  <Button key={l.url} asChild variant="outline" size="sm">
                    <a href={l.url} target="_blank" rel="noreferrer">
                      {l.name} <ExternalLink className="ml-1 h-3.5 w-3.5" />
                    </a>
                  </Button>
                ))}
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                {isCompany && dateField('registry_checked_at', T.registryChecked, true)}
                {dateField('pep_checked_at', T.pepChecked, true)}
                {dateField('sanctions_checked_at', T.sanctionsChecked, true)}
              </div>
              {isCompany && check('registry_discrepancy', T.registryDiscrepancy)}
              {isCompany && f.registry_discrepancy === true && (
                <Textarea
                  rows={2}
                  placeholder={T.registryNote}
                  value={s(f.registry_note)}
                  onChange={e => set('registry_note', e.target.value)}
                />
              )}
              {check('pep_found', T.pepFound)}
              {check('sanctions_found', T.sanctionsFound)}
              {f.sanctions_found === true && (
                <p className="flex items-start gap-2 rounded-md border border-red-500/40 bg-red-500/10 p-2 text-red-700 dark:text-red-300">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" /> {T.sanctionsStop}
                </p>
              )}
            </section>

            {AML_PL_LAW && <RegistryChanges registry={data.registry} />}

            {/* 4. Ryzyko */}
            <section className="space-y-3">
              <h3 className="font-semibold">{T.sectionRisk}</h3>
              <p className="text-xs text-muted-foreground">{T.riskHint}</p>
              <div className="space-y-1.5">
                {RISK_FACTORS.map(r => (
                  <label key={r.key} className="flex items-start gap-2">
                    <Checkbox
                      checked={answers[r.key] === true}
                      onCheckedChange={v => set('risk_answers', { ...answers, [r.key]: v === true })}
                      className="mt-0.5"
                    />
                    <span>{AML_T.factors[r.key]}</span>
                  </label>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3 rounded-md bg-muted/50 p-2">
                <span>
                  {T.computed}: <RiskBadge level={computed.level} />
                </span>
                <label className="flex items-center gap-1.5">
                  {T.override}
                  <select
                    className="h-8 rounded-md border bg-background px-2"
                    value={override}
                    onChange={e => set('risk_override', e.target.value || null)}
                  >
                    <option value="">{T.noOverride}</option>
                    {(['low', 'standard', 'high'] as const).map(l => (
                      <option key={l} value={l}>
                        {AML_T.risk[l]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {override && override !== computed.level && (
                <Textarea
                  rows={2}
                  placeholder={T.overrideReason}
                  value={s(f.risk_override_reason)}
                  onChange={e => set('risk_override_reason', e.target.value)}
                />
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                {dateField('last_review_at', T.reviewAt, true)}
                <div className="space-y-1">
                  <Label className="text-xs">{T.nextReview}</Label>
                  <p className="flex h-8 items-center gap-2">
                    <b>{next ? fmtDay(next) : '—'}</b> <RiskBadge level={effective} />
                  </p>
                </div>
              </div>
              <Textarea
                rows={2}
                placeholder={T.notes}
                value={s(f.notes)}
                onChange={e => set('notes', e.target.value)}
              />
            </section>

            <div className="flex justify-end">
              <Button onClick={save} disabled={saving}>
                {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                {T.save}
              </Button>
            </div>

            <section className="space-y-1 border-t pt-3">
              <h3 className="font-semibold">{T.history}</h3>
              {data.events.length === 0 ? (
                <p className="text-xs text-muted-foreground">{T.noHistory}</p>
              ) : (
                <ul className="space-y-0.5 text-xs text-muted-foreground">
                  {data.events.map(e => (
                    <li key={e.id}>
                      {new Date(e.created_at).toLocaleString(AML_COUNTRY.locale)} · {e.user_name ?? '—'} ·{' '}
                      {AML_T.events[e.action] ?? e.action}
                      {typeof e.details?.risk === 'string' && (
                        <Badge variant="outline" className="ml-1 h-4 px-1 text-[10px]">
                          {AML_T.risk[e.details.risk as RiskLevel]}
                        </Badge>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
