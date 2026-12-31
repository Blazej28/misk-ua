'use client'

import { useEffect, useMemo, useState } from 'react'
import { Eye, FileText, Loader2, Plus, Save, Send, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  cleanItem,
  fmtMoney,
  protocolNet,
  SITE_PROTOCOL_UNITS,
  type SiteProtocolItem,
} from '@/lib/invoicing/site-protocols'
import { SiteProtocolDocument } from './site-protocol-document'
import { todayInCountry } from '@/lib/today'

/** Projekt przypisany protokolantowi (z jego panelu). */
export interface ProtocolProject {
  id: string
  name: string
  buyer_name: string | null
  buyer_nip: string | null
  contract_number: string | null
  status: string
  contracts?: ProtocolContract[]
}

/** Umowa podpięta do projektu: protokolant ją ogląda, ale nie zmienia. */
export interface ProtocolContract {
  id: string
  contract_number: string | null
  contract_date: string | null
  subject: string | null
  counterparty_name: string | null
  file_name: string | null
  has_file: boolean
  status: string
}

/** Numery umów projektu (zatwierdzone pierwsze); na nich opiera się pole „Umowa nr”. */
export const projectContractNumbers = (p: ProtocolProject | null | undefined) => {
  const nums = (p?.contracts ?? []).map(c => c.contract_number).filter((n): n is string => !!n)
  if (p?.contract_number && !nums.includes(p.contract_number)) nums.push(p.contract_number)
  return [...new Set(nums)]
}

/** Lista umów projektu z podglądem pliku (bez edycji). */
export function ProjectContracts({ project }: { project: ProtocolProject }) {
  const list = project.contracts ?? []
  if (!list.length) return null
  return (
    <ul className="space-y-1 text-sm">
      {list.map(c => (
        <li key={c.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="font-medium">Umowa {c.contract_number ?? 'bez numeru'}</span>
          {c.contract_date && (
            <span className="text-muted-foreground">z {c.contract_date.split('-').reverse().join('.')}</span>
          )}
          {c.subject && <span className="min-w-0 truncate text-muted-foreground">· {c.subject}</span>}
          {c.has_file && (
            <a
              className="text-primary hover:underline"
              href={`/api/protokolant/contracts/${c.id}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Podgląd
            </a>
          )}
        </li>
      ))}
    </ul>
  )
}

export interface SiteProtocolFormValues {
  project_id: string
  protocol_date: string
  site: string
  contract_number: string
  period_from: string
  period_to: string
  client_name: string
  client_nip: string
  client_address: string
  client_representative: string
  contractor_name: string
  contractor_nip: string
  contractor_representative: string
  notes: string
  items: { name: string; unit: string; quantity: string; unit_price: string }[]
}

const today = () => todayInCountry()

export function emptyProtocolForm(
  prefill: Partial<Record<keyof SiteProtocolFormValues, unknown>> = {},
): SiteProtocolFormValues {
  const s = (k: keyof SiteProtocolFormValues, d = '') => (typeof prefill[k] === 'string' ? (prefill[k] as string) : d)
  const items = Array.isArray(prefill.items)
    ? (prefill.items as SiteProtocolItem[]).map(i => ({
        name: i.name,
        unit: i.unit,
        quantity: String(i.quantity).replace('.', ','),
        unit_price: String(i.unit_price).replace('.', ','),
      }))
    : []
  return {
    project_id: s('project_id'),
    protocol_date: s('protocol_date', today()),
    site: s('site'),
    contract_number: s('contract_number'),
    period_from: s('period_from'),
    period_to: s('period_to', today()),
    client_name: s('client_name'),
    client_nip: s('client_nip'),
    client_address: s('client_address'),
    client_representative: s('client_representative'),
    contractor_name: s('contractor_name'),
    contractor_nip: s('contractor_nip'),
    contractor_representative: s('contractor_representative'),
    notes: s('notes'),
    items: items.length ? items : [{ name: '', unit: 'm2', quantity: '', unit_price: '' }],
  }
}

/** Dane do wysłania w API (pozycje policzone tak samo jak na serwerze). */
export function protocolPayload(v: SiteProtocolFormValues) {
  const items = v.items
    .map(i => cleanItem({ name: i.name, unit: i.unit, quantity: i.quantity, unit_price: i.unit_price }))
    .filter((i): i is SiteProtocolItem => !!i)
  return {
    ...v,
    project_id: v.project_id || null,
    period_from: v.period_from || null,
    period_to: v.period_to || null,
    items,
  }
}

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`space-y-1.5 ${className ?? ''}`}>
      <Label>{label}</Label>
      {children}
    </div>
  )
}

/** Formularz protokołu odbioru robót (wzór: budowa, umowa, strony, okres, prace z obmiarem). */
export function SiteProtocolForm({
  initial,
  number,
  busy,
  onSave,
  canSubmit = true,
  projects = [],
  onRequestProject,
  requestLabel = 'Poproś o inny projekt',
  autoPick,
  itemSuggestions = [],
  representativeSuggestions = [],
  contractorRep,
  saveLabel = 'Zapisz szkic',
}: {
  initial: SiteProtocolFormValues
  number?: string
  busy: boolean
  onSave: (values: SiteProtocolFormValues, submit: boolean) => void
  canSubmit?: boolean
  /** Projekty, do których protokolant może sporządzać protokoły; gdy są, wybór projektu jest wymagany. */
  projects?: ProtocolProject[]
  onRequestProject?: () => void
  /** Napis przycisku obok projektu (np. „Dodaj projekt”, gdy protokolant może dodać budowę sam). */
  requestLabel?: string
  /** Projekt do wybrania (np. świeżo dodany przez protokolanta). */
  autoPick?: string | null
  /** Prace z wcześniejszych protokołów: wybór z listy podstawia jednostkę i stawkę. */
  itemSuggestions?: { name: string; unit: string; unit_price: number }[]
  /** Wcześniej wpisani przedstawiciele zleceniodawcy do wyboru (pole zawsze można też wpisać ręcznie) */
  representativeSuggestions?: string[]
  /** Przedstawiciel wykonawcy: przy JDG właściciel na stałe (fixed), w innych firmach wcześniej wpisane osoby do wyboru */
  contractorRep?: { name: string | null; fixed: boolean; suggestions: string[] }
  /** Napis przycisku zapisu (firma: „Zapisz zmiany”). */
  saveLabel?: string
}) {
  const [v, setV] = useState<SiteProtocolFormValues>(initial)
  const [preview, setPreview] = useState(false)
  const set = (k: keyof SiteProtocolFormValues, val: string) => setV(prev => ({ ...prev, [k]: val }))
  const setItem = (i: number, k: keyof SiteProtocolFormValues['items'][number], val: string) =>
    setV(prev => ({ ...prev, items: prev.items.map((it, j) => (j === i ? { ...it, [k]: val } : it)) }))
  // Przedstawiciel wykonawcy: przy JDG zawsze właściciel; gdzie indziej pusty = ostatnio wpisana osoba
  const repName = contractorRep?.name ?? ''
  const repFixed = !!contractorRep?.fixed
  useEffect(() => {
    if (!repName) return
    setV(prev =>
      repFixed
        ? prev.contractor_representative === repName
          ? prev
          : { ...prev, contractor_representative: repName }
        : prev.contractor_representative.trim()
          ? prev
          : { ...prev, contractor_representative: repName },
    )
  }, [repName, repFixed])
  const payload = useMemo(() => protocolPayload(v), [v])
  const project = projects.find(x => x.id === v.project_id) ?? null
  const contractNumbers = projectContractNumbers(project)
  const contractKey = contractNumbers.join('|')
  useEffect(() => {
    // Numer umowy zawsze z umów projektu (gdy projekt je ma)
    const nums = contractKey ? contractKey.split('|') : []
    if (nums.length && !nums.includes(v.contract_number)) setV(prev => ({ ...prev, contract_number: nums[0] }))
  }, [contractKey, v.contract_number])
  // Wybór projektu podpowiada budowę, umowę i zleceniodawcę z projektu (można je poprawić)
  const pickProject = (id: string) => {
    const p = projects.find(x => x.id === id)
    setV(prev => {
      // Protokolant może obsługiwać projekty różnych, niepowiązanych zleceniodawców: inny zleceniodawca w projekcie
      // = czyścimy adres i przedstawiciela poprzedniego, żeby nie trafiły na cudzy protokół
      const otherClient = !!p?.buyer_name && p.buyer_name !== prev.client_name
      return {
        ...prev,
        project_id: id,
        site: p?.name ?? prev.site,
        // Umowa podpięta do projektu podstawia się sama
        contract_number: p
          ? (projectContractNumbers(p)[0] ?? (otherClient ? '' : prev.contract_number))
          : prev.contract_number,
        client_name: p?.buyer_name || prev.client_name,
        client_nip: otherClient ? (p?.buyer_nip ?? '') : p?.buyer_nip || prev.client_nip,
        client_address: otherClient ? '' : prev.client_address,
        client_representative: otherClient ? '' : prev.client_representative,
      }
    })
  }
  useEffect(() => {
    if (autoPick && projects.some(p => p.id === autoPick)) pickProject(autoPick)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPick, projects])
  // Praca wybrana z listy wcześniejszych: jednostka i stawka jak ostatnio (gdy jeszcze puste)
  const setItemName = (i: number, name: string) => {
    const hit = itemSuggestions.find(x => x.name.toLowerCase() === name.trim().toLowerCase())
    setV(prev => ({
      ...prev,
      items: prev.items.map((it, j) =>
        j !== i
          ? it
          : {
              ...it,
              name,
              ...(hit && !it.unit_price
                ? { unit: hit.unit, unit_price: String(hit.unit_price).replace('.', ',') }
                : {}),
            },
      ),
    }))
  }
  const total = protocolNet(payload.items)

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Budowa i okres</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {(projects.length > 0 || onRequestProject) && (
            <Field label="Projekt" className="sm:col-span-2 lg:col-span-3">
              <div className="flex flex-wrap gap-2">
                <select
                  className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm"
                  value={v.project_id}
                  onChange={e => pickProject(e.target.value)}
                >
                  <option value="">
                    {projects.length
                      ? 'Wybierz projekt…'
                      : 'Brak projektów na liście – wpisz budowę niżej albo dodaj projekt'}
                  </option>
                  {projects.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.buyer_name ? ` · ${p.buyer_name}` : ''}
                      {p.status !== 'active' ? ' (zakończony)' : ''}
                    </option>
                  ))}
                </select>
                {onRequestProject && (
                  <Button type="button" variant="outline" size="sm" className="h-9" onClick={onRequestProject}>
                    {requestLabel}
                  </Button>
                )}
              </div>
              {project && <ProjectContracts project={project} />}
            </Field>
          )}
          <Field label="Budowa">
            <Input value={v.site} onChange={e => set('site', e.target.value)} placeholder="np. Osiedle Słoneczne" />
          </Field>
          <Field label="Umowa nr">
            {contractNumbers.length ? (
              // Umowy z projektu: tylko wybór, bez wpisywania (umowy zmienia firma)
              <select
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={contractNumbers.includes(v.contract_number) ? v.contract_number : contractNumbers[0]}
                onChange={e => set('contract_number', e.target.value)}
              >
                {contractNumbers.map(n => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            ) : (
              <Input
                value={v.contract_number}
                onChange={e => set('contract_number', e.target.value)}
                placeholder="np. 12/2026"
              />
            )}
          </Field>
          <Field label="Data sporządzenia">
            <Input type="date" value={v.protocol_date} onChange={e => set('protocol_date', e.target.value)} />
          </Field>
          <Field label="Prace od">
            <Input type="date" value={v.period_from} onChange={e => set('period_from', e.target.value)} />
          </Field>
          <Field label="Prace do">
            <Input type="date" value={v.period_to} onChange={e => set('period_to', e.target.value)} />
          </Field>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Zleceniodawca (nabywca faktury)</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <Field label="Nazwa" className="sm:col-span-2">
              <Input value={v.client_name} onChange={e => set('client_name', e.target.value)} />
            </Field>
            <Field label="NIP">
              <Input value={v.client_nip} onChange={e => set('client_nip', e.target.value)} inputMode="numeric" />
            </Field>
            <Field label="Przedstawiciel zleceniodawcy">
              <Input
                value={v.client_representative}
                onChange={e => set('client_representative', e.target.value)}
                list={representativeSuggestions.length ? 'site-protocol-client-reps' : undefined}
                placeholder={representativeSuggestions.length ? 'Wpisz albo wybierz z listy' : 'Imię i nazwisko'}
                autoComplete="off"
              />
              {representativeSuggestions.length > 0 && (
                <datalist id="site-protocol-client-reps">
                  {representativeSuggestions.map(r => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              )}
            </Field>
            <Field label="Adres" className="sm:col-span-2">
              <Input value={v.client_address} onChange={e => set('client_address', e.target.value)} />
            </Field>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Wykonawca (wystawia fakturę)</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <Field label="Nazwa" className="sm:col-span-2">
              <Input value={v.contractor_name} onChange={e => set('contractor_name', e.target.value)} />
            </Field>
            <Field label="NIP">
              <Input
                value={v.contractor_nip}
                onChange={e => set('contractor_nip', e.target.value)}
                inputMode="numeric"
              />
            </Field>
            <Field label="W imieniu działa (przedstawiciel wykonawcy)">
              <Input
                value={contractorRep?.fixed && contractorRep.name ? contractorRep.name : v.contractor_representative}
                onChange={e => set('contractor_representative', e.target.value)}
                readOnly={!!contractorRep?.fixed}
                title={contractorRep?.fixed ? 'Jednoosobowa działalność: zawsze właściciel firmy' : undefined}
                list={
                  contractorRep?.suggestions.length && !contractorRep.fixed
                    ? 'site-protocol-contractor-reps'
                    : undefined
                }
                autoComplete="off"
              />
              {contractorRep?.fixed ? (
                <p className="text-xs text-muted-foreground">Jednoosobowa działalność – zawsze właściciel firmy.</p>
              ) : contractorRep?.suggestions.length ? (
                <datalist id="site-protocol-contractor-reps">
                  {contractorRep.suggestions.map(r => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              ) : null}
            </Field>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Wykonane prace</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {v.items.map((it, i) => {
            const line = cleanItem(it)
            return (
              <div key={i} className="grid grid-cols-12 items-end gap-2 rounded-md border p-2 sm:border-0 sm:p-0">
                <Field label={i === 0 ? 'Nazwa elementu, robót' : ''} className="col-span-12 sm:col-span-5">
                  <Input
                    list={itemSuggestions.length ? 'site-protocol-works' : undefined}
                    value={it.name}
                    onChange={e => setItemName(i, e.target.value)}
                    placeholder={
                      itemSuggestions.length ? 'wybierz z listy albo wpisz' : 'np. malowanie mieszkań na gotowo'
                    }
                  />
                </Field>
                <Field label={i === 0 ? 'Jedn.' : ''} className="col-span-3 sm:col-span-1">
                  <Input
                    list="site-protocol-units"
                    value={it.unit}
                    onChange={e => setItem(i, 'unit', e.target.value)}
                  />
                </Field>
                <Field label={i === 0 ? 'Ilość' : ''} className="col-span-3 sm:col-span-2">
                  <Input
                    value={it.quantity}
                    inputMode="decimal"
                    onChange={e => setItem(i, 'quantity', e.target.value)}
                    placeholder="1"
                  />
                </Field>
                <Field label={i === 0 ? 'Stawka netto' : ''} className="col-span-3 sm:col-span-2">
                  <Input
                    value={it.unit_price}
                    inputMode="decimal"
                    onChange={e => setItem(i, 'unit_price', e.target.value)}
                    placeholder="0,00"
                  />
                </Field>
                <div className="col-span-2 flex h-9 items-center justify-end gap-1 sm:col-span-2">
                  <span className="truncate text-right text-sm tabular-nums">{line ? fmtMoney(line.net) : ''}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="shrink-0"
                    aria-label="Usuń pozycję"
                    onClick={() =>
                      setV(prev => ({
                        ...prev,
                        items:
                          prev.items.length > 1
                            ? prev.items.filter((_, j) => j !== i)
                            : [{ name: '', unit: 'm2', quantity: '', unit_price: '' }],
                      }))
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )
          })}
          {itemSuggestions.length > 0 && (
            <datalist id="site-protocol-works">
              {itemSuggestions.map(x => (
                <option key={x.name} value={x.name}>
                  {`${x.unit} · ${fmtMoney(x.unit_price)} грн`}
                </option>
              ))}
            </datalist>
          )}
          <datalist id="site-protocol-units">
            {SITE_PROTOCOL_UNITS.map(u => (
              <option key={u} value={u} />
            ))}
          </datalist>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setV(prev => ({
                  ...prev,
                  items: [...prev.items, { name: '', unit: 'm2', quantity: '', unit_price: '' }],
                }))
              }
            >
              <Plus className="mr-1.5 h-4 w-4" /> Dodaj pracę
            </Button>
            <div className="text-sm">
              Wartość netto: <span className="text-base font-semibold tabular-nums">{fmtMoney(total)} грн</span>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6">
          <Field label="Uwagi (opcjonalnie)">
            <Textarea rows={3} value={v.notes} onChange={e => set('notes', e.target.value)} />
          </Field>
        </CardContent>
      </Card>

      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => setPreview(true)}>
          <Eye className="mr-1.5 h-4 w-4" /> Podgląd
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => onSave(v, false)}>
          {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />} {saveLabel}
        </Button>
        {canSubmit && (
          <Button type="button" disabled={busy} onClick={() => onSave(v, true)}>
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />} Wyślij do
            zatwierdzenia
          </Button>
        )}
      </div>

      <Dialog open={preview} onOpenChange={setPreview}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Podgląd protokołu</DialogTitle>
          </DialogHeader>
          <SiteProtocolDocument
            p={{
              ...payload,
              number: number ?? '(nadany po zapisaniu)',
              site: v.site || null,
              contract_number: v.contract_number || null,
              client_name: v.client_name || null,
              client_nip: v.client_nip || null,
              client_address: v.client_address || null,
              client_representative: v.client_representative || null,
              contractor_name: v.contractor_name || null,
              contractor_nip: v.contractor_nip || null,
              contractor_representative: v.contractor_representative || null,
              notes: v.notes || null,
              net_total: total,
            }}
            className="border"
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}
