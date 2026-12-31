'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CheckCircle2,
  Download,
  FileSignature,
  Loader2,
  PenLine,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import Link from 'next/link'
import { browserSupabase } from '@/lib/supabase/lazy-client'
import { categoryLabel } from '@/lib/contracts/categories'
import { expectedDeductions, normalizeTerms, retentionDueDates, sumLines } from '@/lib/invoicing/contract-terms'
import { useModuleEnabled } from '@/lib/use-company-access'
import { api } from './api'
import { money } from './invoice-payments-panel'

interface CostRow {
  label: string
  mode: 'percent' | 'amount'
  value: number | string
  base: 'gross' | 'net'
}
export interface Contract {
  id: string
  counterparty_name: string | null
  counterparty_nip: string | null
  contract_number: string | null
  contract_date: string | null
  subject: string | null
  contract_value: number | null
  file_name: string | null
  storage_path: string | null
  ai_status: 'none' | 'ok' | 'to_verify' | 'failed'
  ai_note: string | null
  retention_base: 'gross' | 'net'
  retention_short_percent: number | null
  retention_short_days: number | null
  retention_short_text: string | null
  retention_short_due_date: string | null
  retention_long_percent: number | null
  retention_long_months: number | null
  retention_long_text: string | null
  deductions: CostRow[]
  payment_days: number | null
  other_terms: string | null
  status: 'draft' | 'confirmed'
  created_at: string
}

type Form = Record<
  | 'counterparty_name'
  | 'counterparty_nip'
  | 'contract_number'
  | 'contract_date'
  | 'subject'
  | 'contract_value'
  | 'retention_short_percent'
  | 'retention_short_days'
  | 'retention_long_percent'
  | 'retention_long_months'
  | 'payment_days'
  | 'other_terms',
  string
> & { retention_base: 'gross' | 'net'; deductions: CostRow[] }

const s = (v: unknown) => (v === null || v === undefined ? '' : String(v))
const toForm = (c: Contract): Form => ({
  counterparty_name: s(c.counterparty_name),
  counterparty_nip: s(c.counterparty_nip),
  contract_number: s(c.contract_number),
  contract_date: s(c.contract_date),
  subject: s(c.subject),
  contract_value: s(c.contract_value),
  retention_short_percent: s(c.retention_short_percent),
  retention_short_days: s(c.retention_short_days),
  retention_long_percent: s(c.retention_long_percent),
  retention_long_months: s(c.retention_long_months),
  payment_days: s(c.payment_days),
  other_terms: s(c.other_terms),
  retention_base: c.retention_base,
  deductions: c.deductions.map(d => ({ ...d })),
})

const AI_BADGE: Record<string, { label: string; className: string } | null> = {
  ok: { label: 'AI odczytało warunki', className: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' },
  to_verify: { label: 'AI: sprawdź warunki', className: 'bg-amber-500/10 text-amber-700 dark:text-amber-400' },
  failed: { label: 'AI nie odczytało', className: 'bg-red-500/10 text-red-700 dark:text-red-400' },
  none: null,
}

const monthsLabel = (m: number) =>
  m % 12 === 0 ? `${m / 12} ${m / 12 === 1 ? 'rok' : m / 12 < 5 ? 'lata' : 'lat'}` : `${m} mies.`

/** Umowa z kontrahentem w karcie projektu: PDF czytany przez AI, warunki kaucji i potrąceń do zatwierdzenia. */
export function ProjectContracts({
  projectId,
  companyId,
  endDate,
  onChanged,
}: {
  projectId: string
  companyId?: string | null
  endDate: string | null
  onChanged?: () => void
}) {
  const retentionOn = useModuleEnabled(companyId, 'retention')
  const [contracts, setContracts] = useState<Contract[] | null>(null)
  const [linked, setLinked] = useState<LinkedContract[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try {
      const r = await api<{ contracts: Contract[]; linked?: LinkedContract[] }>(`/api/projects/${projectId}/contracts`)
      setContracts(r.contracts)
      setLinked(r.linked ?? [])
      return r.contracts
    } catch (e) {
      toast.error((e as Error).message)
      setContracts([])
      return []
    }
  }, [projectId])
  useEffect(() => {
    load()
  }, [load])

  const upload = async (files: FileList | null) => {
    const file = files?.[0]
    if (!file) return
    if (file.size > 20 * 1024 * 1024) return toast.error('Plik może mieć najwyżej 20 MB')
    setBusy('upload')
    try {
      const prep = await api<{ path: string; token: string }>(`/api/projects/${projectId}/contracts`, {
        method: 'POST',
        body: JSON.stringify({ action: 'prepare', file_name: file.name, size: file.size }),
      })
      const { error } = await (
        await browserSupabase()
      ).storage
        .from('invoice-attachments')
        .uploadToSignedUrl(prep.path, prep.token, file, { contentType: file.type || 'application/pdf' })
      if (error) throw new Error(`Nie udało się wysłać pliku: ${error.message}`)
      const { contract } = await api<{ contract: Contract }>(`/api/projects/${projectId}/contracts`, {
        method: 'POST',
        body: JSON.stringify({
          action: 'confirm',
          path: prep.path,
          file_name: file.name,
          mime_type: file.type || 'application/pdf',
          size: file.size,
        }),
      })
      toast.success(
        contract.ai_status === 'failed'
          ? 'Dodano umowę — uzupełnij warunki ręcznie'
          : contract.ai_status === 'to_verify'
            ? 'Dodano umowę — sprawdź warunki odczytane przez AI'
            : 'AI przeczytało umowę — sprawdź i zatwierdź warunki',
      )
      await load()
      setOpenId(contract.id)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
      if (input.current) input.current.value = ''
    }
  }

  const manual = async () => {
    setBusy('manual')
    try {
      const { contract } = await api<{ contract: Contract }>(`/api/projects/${projectId}/contracts`, {
        method: 'POST',
        body: JSON.stringify({ action: 'manual' }),
      })
      await load()
      setOpenId(contract.id)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const current = contracts?.find(c => c.status === 'confirmed') ?? contracts?.[0] ?? null

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileSignature className="h-5 w-5 text-muted-foreground" />
          <h2 className="font-semibold">Umowa z kontrahentem</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            ref={input}
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={e => upload(e.target.files)}
          />
          <Button size="sm" onClick={() => input.current?.click()} disabled={!!busy}>
            {busy === 'upload' ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <Upload className="mr-1 h-4 w-4" />
            )}
            {busy === 'upload'
              ? 'AI czyta umowę…'
              : contracts?.length
                ? 'Wgraj aneks / nową umowę'
                : 'Wgraj umowę (PDF)'}
          </Button>
          {!contracts?.length && (
            <Button size="sm" variant="outline" onClick={manual} disabled={!!busy}>
              <PenLine className="mr-1 h-4 w-4" /> Wpisz warunki ręcznie
            </Button>
          )}
        </div>
      </div>

      {contracts === null ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
        </p>
      ) : contracts.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {retentionOn
            ? 'Wgraj umowę, a AI odczyta z niej kaucję krótkoterminową (należyte wykonanie), długoterminową (rękojmia) i potrącenia za koszty budowy.'
            : 'Wgraj umowę, a AI odczyta z niej potrącenia za koszty budowy.'}
          Gdy płatność za fakturę przyjdzie niższa, program rozpisze różnicę według tych warunków.
        </p>
      ) : (
        <ul className="space-y-3">
          {contracts.map(c => (
            <ContractCard
              key={c.id}
              c={c}
              projectId={projectId}
              endDate={endDate}
              retentionOn={retentionOn}
              current={c.id === current?.id}
              open={openId === c.id || (openId === null && c.id === current?.id && c.status !== 'confirmed')}
              onToggle={() => setOpenId(openId === c.id ? '' : c.id)}
              onSaved={async () => {
                await load()
                onChanged?.()
              }}
            />
          ))}
        </ul>
      )}

      {linked.length > 0 && (
        <div className="space-y-1.5 border-t pt-3">
          <p className="text-sm font-medium">Inne umowy projektu</p>
          <ul className="space-y-1">
            {linked.map(l => (
              <li key={l.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span>{l.title}</span>
                {l.counterparty_name && <span className="text-xs text-muted-foreground">{l.counterparty_name}</span>}
                <Badge variant="outline">{categoryLabel(l.category)}</Badge>
                {l.has_file && (
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                    onClick={async () => {
                      try {
                        const { url } = await api<{ url: string }>(`/api/contracts/${l.id}?download=1`)
                        window.open(url, '_blank', 'noopener')
                      } catch (e) {
                        toast.error((e as Error).message)
                      }
                    }}
                  >
                    <Download className="h-3 w-3" /> Plik
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Wszystkie umowy firmy, także te z projektów, są w{' '}
        <Link href="/client/contracts" className="text-primary hover:underline">
          Moje dokumenty → Umowy
        </Link>
        .
      </p>
    </div>
  )
}

interface LinkedContract {
  id: string
  category: string
  title: string
  counterparty_name: string | null
  contract_number: string | null
  valid_to: string | null
  file_name: string | null
  has_file: boolean
}

function ContractCard({
  c,
  projectId,
  endDate,
  retentionOn,
  current,
  open,
  onToggle,
  onSaved,
}: {
  c: Contract
  projectId: string
  endDate: string | null
  retentionOn: boolean
  current: boolean
  open: boolean
  onToggle: () => void
  onSaved: () => Promise<void>
}) {
  const [f, setF] = useState<Form>(() => toForm(c))
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => setF(toForm(c)), [c])
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF(prev => ({ ...prev, [k]: v }))
  const terms = useMemo(() => normalizeTerms(f as unknown as Record<string, unknown>), [f])
  const example = 100000
  // Bez modułu kaucji przykład i rozpisanie liczą tylko potrącenia za koszty budowy (wartości kaucji zostają w umowie).
  const lines = useMemo(
    () =>
      expectedDeductions(
        retentionOn ? terms : { ...terms, retention_short_percent: null, retention_long_percent: null },
        { gross: example, net: Math.round((example / 1.2) * 100) / 100 },
        endDate,
      ),
    [terms, endDate, retentionOn],
  )
  const due = retentionDueDates(terms, endDate)
  const ai = AI_BADGE[c.ai_status]

  const save = async (confirm: boolean) => {
    setBusy(confirm ? 'confirm' : 'save')
    try {
      await api(`/api/projects/${projectId}/contracts/${c.id}`, {
        method: 'PUT',
        body: JSON.stringify({ ...f, confirm }),
      })
      toast.success(confirm ? 'Zatwierdzono umowę. Kaucje przeniesiono do projektu.' : 'Zapisano warunki umowy')
      await onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const remove = async () => {
    if (!window.confirm('Usunąć umowę i jej plik? Rozpisania na fakturach zostaną.')) return
    setBusy('del')
    try {
      await api(`/api/projects/${projectId}/contracts/${c.id}`, { method: 'DELETE' })
      toast.success('Usunięto umowę')
      await onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const download = async () => {
    try {
      const { url } = await api<{ url: string }>(`/api/projects/${projectId}/contracts/${c.id}?download=1`)
      window.open(url, '_blank', 'noopener')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const summary = [
    retentionOn && c.retention_short_percent ? `kaucja krótka ${c.retention_short_percent}%` : null,
    retentionOn && c.retention_long_percent ? `kaucja długa ${c.retention_long_percent}%` : null,
    ...c.deductions.map(d =>
      d.mode === 'percent' ? `${d.label} ${d.value}%` : `${d.label} ${money(Number(d.value))}`,
    ),
  ].filter(Boolean)

  return (
    <li className={`rounded-md border ${current ? '' : 'opacity-80'}`}>
      <button
        type="button"
        className="flex w-full flex-wrap items-center gap-2 rounded-md p-3 text-left transition-colors hover:bg-hover"
        onClick={onToggle}
      >
        <span className="font-medium">
          {c.contract_number ? `Umowa ${c.contract_number}` : (c.file_name ?? 'Umowa')}
        </span>
        {c.contract_date && <span className="text-xs text-muted-foreground">z {c.contract_date}</span>}
        <Badge variant={c.status === 'confirmed' ? 'default' : 'outline'}>
          {c.status === 'confirmed' ? 'zatwierdzona' : 'do zatwierdzenia'}
        </Badge>
        {ai && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${ai.className}`}>{ai.label}</span>}
        <span className="w-full text-xs text-muted-foreground sm:ml-auto sm:w-auto">
          {summary.length ? summary.join(' · ') : retentionOn ? 'brak kaucji i potrąceń' : 'brak potrąceń'}
        </span>
      </button>

      {open && (
        <div className="space-y-4 border-t p-3">
          {c.ai_note && (
            <p className="flex items-start gap-1.5 rounded-md bg-muted/50 p-2 text-sm">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> {c.ai_note}
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Kontrahent" className="sm:col-span-2">
              <Input value={f.counterparty_name} onChange={e => set('counterparty_name', e.target.value)} />
            </Field>
            <Field label="NIP">
              <Input value={f.counterparty_nip} onChange={e => set('counterparty_nip', e.target.value)} />
            </Field>
            <Field label="Wartość umowy">
              <Input
                inputMode="decimal"
                value={f.contract_value}
                onChange={e => set('contract_value', e.target.value)}
              />
            </Field>
            <Field label="Numer umowy">
              <Input value={f.contract_number} onChange={e => set('contract_number', e.target.value)} />
            </Field>
            <Field label="Data zawarcia">
              <Input type="date" value={f.contract_date} onChange={e => set('contract_date', e.target.value)} />
            </Field>
            <Field label="Przedmiot" className="sm:col-span-2">
              <Input value={f.subject} onChange={e => set('subject', e.target.value)} />
            </Field>
          </div>

          {retentionOn && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-medium">Kaucje gwarancyjne</p>
                <select
                  className="h-8 rounded-md border bg-background px-2 text-xs"
                  value={f.retention_base}
                  onChange={e => set('retention_base', e.target.value as 'gross' | 'net')}
                  aria-label="Podstawa kaucji"
                >
                  <option value="gross">od brutto faktury</option>
                  <option value="net">od netto faktury</option>
                </select>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2 rounded-md bg-muted/40 p-3">
                  <p className="text-sm">Krótkoterminowa (należyte wykonanie)</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="% faktury">
                      <Input
                        inputMode="decimal"
                        value={f.retention_short_percent}
                        onChange={e => set('retention_short_percent', e.target.value)}
                        placeholder="np. 5"
                      />
                    </Field>
                    <Field label="Zwrot po (dni od odbioru)">
                      <Input
                        inputMode="numeric"
                        value={f.retention_short_days}
                        onChange={e => set('retention_short_days', e.target.value)}
                        placeholder="np. 30"
                      />
                    </Field>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {due.short
                      ? `Termin zwrotu: ${due.short}`
                      : endDate
                        ? 'Podaj liczbę dni, aby wyliczyć termin.'
                        : 'Termin wyliczy się po wpisaniu daty zakończenia projektu.'}
                  </p>
                  {c.retention_short_text && (
                    <p className="text-xs italic text-muted-foreground">„{c.retention_short_text}”</p>
                  )}
                </div>
                <div className="space-y-2 rounded-md bg-muted/40 p-3">
                  <p className="text-sm">Długoterminowa (rękojmia / gwarancja)</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="% faktury">
                      <Input
                        inputMode="decimal"
                        value={f.retention_long_percent}
                        onChange={e => set('retention_long_percent', e.target.value)}
                        placeholder="np. 5"
                      />
                    </Field>
                    <Field label="Zwrot po (miesiące)">
                      <Input
                        inputMode="numeric"
                        value={f.retention_long_months}
                        onChange={e => set('retention_long_months', e.target.value)}
                        placeholder="np. 60"
                      />
                    </Field>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {terms.retention_long_months ? `Okres: ${monthsLabel(terms.retention_long_months)}` : ''}
                    {due.long ? ` · termin zwrotu: ${due.long}` : ''}
                  </p>
                  {c.retention_long_text && (
                    <p className="text-xs italic text-muted-foreground">„{c.retention_long_text}”</p>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Potrącenia za koszty budowy (z każdej faktury)</p>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  set('deductions', [
                    ...f.deductions,
                    { label: '', mode: 'percent', value: '', base: f.retention_base },
                  ])
                }
              >
                <Plus className="mr-1 h-4 w-4" /> Dodaj
              </Button>
            </div>
            {f.deductions.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Brak. Np. media, zaplecze budowy, ochrona, ubezpieczenie budowy.
              </p>
            ) : (
              <ul className="space-y-2">
                {f.deductions.map((d, i) => {
                  const upd = (patch: Partial<CostRow>) =>
                    set(
                      'deductions',
                      f.deductions.map((x, j) => (j === i ? { ...x, ...patch } : x)),
                    )
                  return (
                    <li
                      key={i}
                      className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_7rem_8rem_2rem]"
                    >
                      <Input
                        value={d.label}
                        onChange={e => upd({ label: e.target.value })}
                        placeholder="np. media"
                        className="col-span-2 sm:col-span-1"
                      />
                      <Input
                        inputMode="decimal"
                        value={String(d.value)}
                        onChange={e => upd({ value: e.target.value })}
                        placeholder={d.mode === 'percent' ? '%' : 'грн'}
                      />
                      <select
                        className="h-9 rounded-md border bg-background px-2 text-sm"
                        value={d.mode}
                        onChange={e => upd({ mode: e.target.value as CostRow['mode'] })}
                      >
                        <option value="percent">%</option>
                        <option value="amount">грн / faktura</option>
                      </select>
                      <select
                        className="h-9 rounded-md border bg-background px-2 text-sm"
                        value={d.base}
                        disabled={d.mode === 'amount'}
                        onChange={e => upd({ base: e.target.value as CostRow['base'] })}
                      >
                        <option value="gross">od brutto</option>
                        <option value="net">od netto</option>
                      </select>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-9 w-9"
                        onClick={() =>
                          set(
                            'deductions',
                            f.deductions.filter((_, j) => j !== i),
                          )
                        }
                        aria-label="Usuń potrącenie"
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Termin płatności (dni)">
              <Input inputMode="numeric" value={f.payment_days} onChange={e => set('payment_days', e.target.value)} />
            </Field>
            <Field label="Inne warunki płatności" className="sm:col-span-3">
              <Textarea rows={2} value={f.other_terms} onChange={e => set('other_terms', e.target.value)} />
            </Field>
          </div>

          {lines.length > 0 && (
            <div className="rounded-md border border-primary/30 bg-primary/5 p-3 text-sm">
              <p className="mb-1 font-medium">Przykład: faktura na {money(example)} brutto</p>
              <ul className="space-y-0.5">
                {lines.map((l, i) => (
                  <li key={i} className="flex justify-between gap-3">
                    <span className="text-muted-foreground">{l.label}</span>
                    <span className="tabular-nums">−{money(l.amount)}</span>
                  </li>
                ))}
                <li className="flex justify-between gap-3 border-t pt-1 font-medium">
                  <span>Przelew od kontrahenta</span>
                  <span className="tabular-nums">{money(example - sumLines(lines))}</span>
                </li>
              </ul>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => save(true)} disabled={!!busy}>
              {busy === 'confirm' ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="mr-1 h-4 w-4" />
              )}
              {c.status === 'confirmed' ? 'Zapisz' : 'Zatwierdź warunki'}
            </Button>
            {c.status !== 'confirmed' && (
              <Button size="sm" variant="outline" onClick={() => save(false)} disabled={!!busy}>
                {busy === 'save' && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Zapisz szkic
              </Button>
            )}
            {c.storage_path && (
              <Button size="sm" variant="outline" onClick={download}>
                <Download className="mr-1 h-4 w-4" /> Pobierz umowę
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={remove} disabled={!!busy}>
              <Trash2 className="mr-1 h-4 w-4" /> Usuń
            </Button>
          </div>
          {retentionOn && (
            <p className="text-xs text-muted-foreground">
              Po zatwierdzeniu procent kaucji projektu = kaucja krótka + długa, a przypomnienie o zwrocie kaucji
              długoterminowej ustawia się na okres rękojmi. Przypomnienie o kaucji krótkoterminowej przyjdzie przed jej
              terminem zwrotu.
            </p>
          )}
        </div>
      )}
    </li>
  )
}

function Field({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={`space-y-1 ${className ?? ''}`}>
      <Label className="text-xs">{label}</Label>
      {children}
    </div>
  )
}
