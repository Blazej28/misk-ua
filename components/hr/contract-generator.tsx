'use client'

import { APP_TIME_ZONE } from '@/lib/country'
import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  AlertTriangle,
  BadgeCheck,
  ChevronDown,
  Eye,
  FilePen,
  FileSignature,
  Loader2,
  RotateCcw,
  Save,
  Scale,
  Trash2,
} from 'lucide-react'
import { RT } from '@/lib/hr/contracts/register-texts'
import { toast } from 'sonner'
import type { Worker } from '@/lib/hr/attendance/types'
import { api } from '@/lib/http/client'
import { openWorkerFile } from '@/components/hr/worker-documents'
import { ZusStatementFields, initialStatement } from '@/components/hr/zus-statement'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SearchableSelect } from '@/components/ui/searchable-select'
import {
  BUILTIN_TEMPLATES,
  DEFAULT_WORK_TIME,
  EMPLOYMENT_KIND_LABELS,
  TEMPLATE_FIELDS,
  TEMPLATE_KIND_LABELS,
  contractValues,
  fillTemplate,
  missingFields,
  parseContract,
  withStatement,
  isFemale,
  trialTooLong,
  unknownFields,
  type ContractTemplate,
  type EmploymentKind,
  type TemplateKind,
  type ZusStatement,
} from '@/lib/hr/contracts/templates'

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: APP_TIME_ZONE }).format(new Date())
const repKey = (companyId: string) => `contract-generator:${companyId}`

interface Remembered {
  representative?: string
  payment?: 'cash' | 'transfer'
  payment_days?: string
  template?: Partial<Record<TemplateKind, string>>
}

function remembered(companyId: string): Remembered {
  try {
    return JSON.parse(localStorage.getItem(repKey(companyId)) ?? '{}')
  } catch {
    return {}
  }
}

interface Hints {
  numbers: Record<TemplateKind, string>
  place: string
  subject: string
  company: { name: string; address: string; nip: string | null; regon?: string | null } | null
  templates: ContractTemplate[]
}

/**
 * Generator umów z szablonów: umowa zlecenie albo umowa o pracę (wzór programu albo własny szablon firmy).
 * Dane firmy i osoby program bierze z kartoteki i wstawia w pola {{…}}. Treść można zmienić przed wydrukiem
 * i zapisać jako własny szablon firmy. Pod umową klauzula RODO z osobnym miejscem na podpis.
 * „Zapisz jako projekt” zapisuje umowę w rejestrze do późniejszego zatwierdzenia; „Zatwierdź do podpisu i pobierz” zapisuje PDF w dokumentach osoby ze stanem „do podpisania”. Podpisaną umowa staje się dopiero po wgraniu skanu.
 */
export function ContractGenerator({
  companyId,
  workers,
  workerId,
  onClose,
  onSaved,
}: {
  companyId: string
  workers: Worker[]
  workerId: string
  onClose: () => void
  onSaved: (documentId?: string) => void
}) {
  // oświadczenie ZUS tylko w wersji polskiej
  const zus = RT.zusStatement
  const [id, setId] = useState(workerId)
  const w = workers.find(x => x.id === id)
  const mem = useMemo(() => remembered(companyId), [companyId])
  const initialKind: TemplateKind =
    workers.find(x => x.id === workerId)?.contract_type === 'employment_contract' ? 'employment_contract' : 'civil_law'
  const [kind, setKind] = useState<TemplateKind>(initialKind)
  const [form, setForm] = useState({
    number: '',
    contract_date: today(),
    place: '',
    representative: mem.representative ?? '',
    start: today(),
    end: '',
    payment: mem.payment ?? ('cash' as 'cash' | 'transfer'),
    // zlecenie
    subject: '',
    rate_mode: 'minimum' as 'minimum' | 'amount',
    hourly_rate: '',
    payment_days: mem.payment_days ?? '7',
    // umowa o pracę
    employment_kind: 'indefinite' as EmploymentKind,
    position: '',
    work_time: DEFAULT_WORK_TIME,
    workplace: '',
    salary: '',
  })
  const [hints, setHints] = useState<Hints | null>(null)
  const [own, setOwn] = useState<ContractTemplate[]>([])
  const [templateId, setTemplateId] = useState<string>(`builtin:${initialKind}`)
  const [text, setText] = useState(BUILTIN_TEMPLATES.find(t => t.kind === initialKind)!.body)
  const [busy, setBusy] = useState<'preview' | 'save' | 'draft' | 'template' | null>(null)
  const [saveAs, setSaveAs] = useState<string | null>(null)
  const [showFields, setShowFields] = useState(false)
  /** contract = umowa z danymi (podgląd), edit = ręczna zmiana gotowej treści, template = szablon z polami {{…}} */
  const [mode, setMode] = useState<'contract' | 'edit' | 'template'>('contract')
  /** Ręcznie zmieniona gotowa treść umowy; null = treść liczona na bieżąco z szablonu i danych. */
  const [filledEdit, setFilledEdit] = useState<string | null>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const [statement, setStatement] = useState<ZusStatement>(() => initialStatement(workers.find(x => x.id === workerId)))
  // inna osoba → oświadczenie od nowa, wstępnie z jej kartoteki
  useEffect(() => {
    setStatement(initialStatement(workers.find(x => x.id === id)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const templates = useMemo(() => [...BUILTIN_TEMPLATES, ...own].filter(t => t.kind === kind), [own, kind])
  const current = [...BUILTIN_TEMPLATES, ...own].find(t => t.id === templateId)
  const edited = !!current && current.body.trim() !== text.trim()

  const pickTemplate = (t: ContractTemplate | undefined) => {
    if (!t) return
    setTemplateId(t.id)
    setText(t.body)
    setFilledEdit(null)
  }

  useEffect(() => {
    api<Hints>(`/api/hr/contracts/generate?companyId=${encodeURIComponent(companyId)}`)
      .then(r => {
        setHints(r)
        const list = (r.templates ?? []).map(t => ({ ...t, builtin: false }))
        setOwn(list)
        setForm(f => ({
          ...f,
          number: f.number || r.numbers?.[initialKind] || '',
          place: f.place || r.place,
          subject: f.subject || r.subject,
        }))
        const remId = mem.template?.[initialKind]
        const rem = list.find(t => t.id === remId && t.kind === initialKind)
        if (rem) pickTemplate(rem)
      })
      .catch(e => toast.error((e as Error).message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId])

  useEffect(() => {
    if (w?.hourly_rate) setForm(f => ({ ...f, hourly_rate: String(w.hourly_rate) }))
    if (w?.position) setForm(f => ({ ...f, position: f.position || w.position || '' }))
  }, [w])

  const changeKind = (k: TemplateKind) => {
    if (k === kind) return
    setKind(k)
    setForm(f => ({
      ...f,
      number: !f.number || f.number === hints?.numbers?.[kind] ? (hints?.numbers?.[k] ?? f.number) : f.number,
    }))
    const remId = mem.template?.[k]
    pickTemplate(own.find(t => t.id === remId && t.kind === k) ?? BUILTIN_TEMPLATES.find(t => t.kind === k))
  }

  const sorted = useMemo(
    () =>
      [...workers]
        .filter(x => x.active || x.id === workerId)
        .sort((a, b) => a.last_name.localeCompare(b.last_name, 'pl') || a.first_name.localeCompare(b.first_name, 'pl')),
    [workers, workerId],
  )
  const missing = w ? [!w.pesel && 'PESEL', !w.address && 'adres'].filter(Boolean) : []
  const unknown = useMemo(() => unknownFields(text), [text])

  const num = (v: string) => Number(v.replace(/\s/g, '').replace(',', '.'))
  const employment = kind === 'employment_contract'
  const end = employment && form.employment_kind === 'indefinite' ? '' : form.end

  const values = useMemo(() => {
    return contractValues({
      kind,
      number: form.number,
      contract_date: form.contract_date,
      place: form.place,
      company: {
        name: hints?.company?.name ?? '',
        address: hints?.company?.address ?? '',
        nip: hints?.company?.nip ?? null,
        representative: form.representative,
      },
      worker: {
        first_name: w?.first_name ?? '',
        last_name: w?.last_name ?? '',
        address: w?.address ?? null,
        pesel: w?.pesel ?? null,
      },
      start: form.start,
      end: end || null,
      payment: form.payment,
      subject: form.subject,
      hourly_rate: form.rate_mode === 'amount' ? num(form.hourly_rate) || null : null,
      payment_days: Number(form.payment_days) || 7,
      employment_kind: form.employment_kind,
      position: form.position,
      work_time: form.work_time,
      workplace: form.workplace,
      salary: num(form.salary) || null,
    })
  }, [w, kind, form, end, hints])

  const female = isFemale(w?.pesel)
  // gotowa umowa: szablon + oświadczenie ZUS (przy zleceniu) z wstawionymi danymi – to samo trafia do PDF
  const fullTemplate = useMemo(
    () => withStatement(text, kind, zus && kind === 'civil_law' ? statement : null),
    [text, kind, statement],
  )
  // treść samej umowy (bez oświadczenia) – tę część można zmienić ręcznie w „Zmień treść tej umowy”
  const contractText = useMemo(
    () => filledEdit ?? fillTemplate(text, values, female),
    [filledEdit, text, values, female],
  )
  // oświadczenie ZUS dokleja się zawsze na bieżąco, także po ręcznej zmianie treści umowy
  const finalText = useMemo(
    () =>
      fillTemplate(withStatement(contractText, kind, zus && kind === 'civil_law' ? statement : null), values, female),
    [contractText, kind, statement, values, female],
  )
  const missingData = useMemo(() => missingFields(fullTemplate, values), [fullTemplate, values])

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }))

  const insert = (key: string) => {
    const el = area.current
    const tag = `{{${key}}}`
    if (!el) return setText(t => t + tag)
    const s = el.selectionStart ?? text.length
    const e = el.selectionEnd ?? s
    setText(text.slice(0, s) + tag + text.slice(e))
    setFilledEdit(null)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(s + tag.length, s + tag.length)
    })
  }

  const body = (action: 'preview' | 'save' | 'draft') =>
    JSON.stringify({
      company_id: companyId,
      worker_id: id,
      action,
      kind,
      text: finalText,
      filled: true,
      number: form.number,
      contract_date: form.contract_date,
      place: form.place,
      representative: form.representative,
      start: form.start,
      end: end || null,
      payment: form.payment,
      subject: form.subject,
      hourly_rate: form.rate_mode === 'amount' ? num(form.hourly_rate) || null : null,
      payment_days: Number(form.payment_days) || 7,
      employment_kind: form.employment_kind,
      position: form.position,
      work_time: form.work_time,
      workplace: form.workplace,
      salary: num(form.salary) || null,
      statement: zus && kind === 'civil_law' ? statement : null,
      template_id: templateId,
      template_name: current?.name,
      template_text: fullTemplate,
      manual: filledEdit !== null,
    })

  const check = () => {
    if (!w) return 'Wybierz osobę'
    if (!form.number.trim()) return 'Wpisz numer umowy'
    if (!form.place.trim()) return 'Wpisz miejscowość'
    if (!finalText.trim()) return 'Treść umowy jest pusta'
    if (end && end < form.start) return 'Koniec umowy jest przed jej początkiem'
    if (employment) {
      if (form.employment_kind !== 'indefinite' && !form.end) return 'Wpisz, do kiedy obowiązuje umowa'
      if (form.employment_kind === 'trial' && form.end && trialTooLong(form.start, form.end))
        return 'Okres próbny może trwać najwyżej 3 miesiące'
      if (!form.position.trim()) return 'Wpisz stanowisko'
      if (!(num(form.salary) > 0)) return 'Wpisz wynagrodzenie miesięczne'
    } else if (form.rate_mode === 'amount' && !(num(form.hourly_rate) > 0)) return 'Wpisz stawkę za godzinę'
    return null
  }

  const preview = async () => {
    const err = check()
    if (err) return toast.error(err)
    setBusy('preview')
    try {
      const res = await fetch('/api/hr/contracts/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body('preview'),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Nie udało się przygotować podglądu')
      const url = URL.createObjectURL(await res.blob())
      window.open(url, '_blank')
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const remember = (extra: Partial<Remembered> = {}) => {
    try {
      const prev = remembered(companyId)
      localStorage.setItem(
        repKey(companyId),
        JSON.stringify({
          ...prev,
          representative: form.representative,
          payment: form.payment,
          payment_days: form.payment_days,
          ...extra,
          template: { ...prev.template, ...extra.template },
        }),
      )
    } catch {}
  }

  const ownUnapproved = !!current && !current.builtin && !current.approved_at

  /** Projekt w rejestrze umów – bez PDF w dokumentach i bez zmian w kartotece; brakujące dane można uzupełnić później. */
  const saveDraft = async () => {
    if (!w) return toast.error('Wybierz osobę')
    setBusy('draft')
    try {
      await api<{ register_id: string }>('/api/hr/contracts/generate', { method: 'POST', body: body('draft') })
      remember({ template: { [kind]: templateId } })
      toast.success(RT.draftSaved)
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const approveTemplate = async () => {
    if (!current || current.builtin) return
    if (edited) return toast.error('Najpierw zapisz zmiany w szablonie')
    setBusy('template')
    try {
      const r = await api<{ template: ContractTemplate }>('/api/hr/contracts/templates', {
        method: 'PATCH',
        body: JSON.stringify({ company_id: companyId, id: current.id, approved: true }),
      })
      setOwn(o => o.map(t => (t.id === r.template.id ? { ...r.template, builtin: false } : t)))
      toast.success(RT.templateApprovedToast)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const save = async () => {
    const err = check()
    if (err) return toast.error(err)
    if (ownUnapproved) return toast.error(RT.templateNeedsApproval)
    setBusy('save')
    try {
      const r = await api<{ document_id: string }>('/api/hr/contracts/generate', { method: 'POST', body: body('save') })
      remember({ template: { [kind]: templateId } })
      toast.success(RT.approved)
      await openWorkerFile(r.document_id).catch(() => {})
      onSaved(r.document_id)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const saveTemplate = async (asNew: boolean) => {
    if (!text.trim()) return toast.error('Treść szablonu jest pusta')
    setBusy('template')
    try {
      if (asNew) {
        const name = (saveAs ?? '').trim()
        if (!name) return toast.error('Wpisz nazwę szablonu')
        const r = await api<{ template: ContractTemplate }>('/api/hr/contracts/templates', {
          method: 'POST',
          body: JSON.stringify({ company_id: companyId, name, kind, body: text }),
        })
        setOwn(o => [...o, r.template].sort((a, b) => a.name.localeCompare(b.name, 'pl')))
        setTemplateId(r.template.id)
        remember({ template: { [kind]: r.template.id } })
        setSaveAs(null)
        toast.success(`Zapisano szablon „${r.template.name}”. Będzie do wyboru przy kolejnych umowach.`)
      } else if (current && !current.builtin) {
        const r = await api<{ template: ContractTemplate }>('/api/hr/contracts/templates', {
          method: 'PATCH',
          body: JSON.stringify({ company_id: companyId, id: current.id, body: text }),
        })
        setOwn(o => o.map(t => (t.id === r.template.id ? r.template : t)))
        toast.success('Zapisano zmiany w szablonie')
      }
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const deleteTemplate = async () => {
    if (!current || current.builtin) return
    if (!window.confirm(`Usunąć szablon „${current.name}”? Zapisane już umowy zostają.`)) return
    setBusy('template')
    try {
      await api(`/api/hr/contracts/templates?companyId=${encodeURIComponent(companyId)}&id=${current.id}`, {
        method: 'DELETE',
      })
      setOwn(o => o.filter(t => t.id !== current.id))
      pickTemplate(BUILTIN_TEMPLATES.find(t => t.kind === kind))
      toast.success('Usunięto szablon')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const fields = TEMPLATE_FIELDS.filter(f => !f.kinds || f.kinds.includes(kind))

  return (
    <Dialog open onOpenChange={o => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Wygeneruj umowę z szablonu</DialogTitle>
          <DialogDescription>
            Wybierz rodzaj umowy i szablon. Umowa od razu ma wstawione dane firmy, osoby i umowy (brakujące są
            podświetlone), a jej treść możesz zmienić przed wydrukiem. Pod umową jest klauzula RODO z osobnym miejscem
            na podpis, a przy umowie zlecenia także oświadczenie zleceniobiorcy do celów ZUS. Po zapisaniu umowa trafia
            do dokumentów osoby ze stanem „do podpisu”.
          </DialogDescription>
        </DialogHeader>
        {!hints ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : (
          <div className="min-w-0 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Rodzaj umowy</Label>
                <Select value={kind} onValueChange={v => changeKind(v as TemplateKind)}>
                  <SelectTrigger aria-label="Rodzaj umowy">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(TEMPLATE_KIND_LABELS) as TemplateKind[]).map(k => (
                      <SelectItem key={k} value={k}>
                        {TEMPLATE_KIND_LABELS[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Szablon</Label>
                <Select value={templateId} onValueChange={v => pickTemplate(templates.find(t => t.id === v))}>
                  <SelectTrigger aria-label="Szablon">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {templates.map(t => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.builtin ? t.name : `${t.name} (szablon firmy${t.approved_at ? '' : ' – niezatwierdzony'})`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {current?.builtin ? (
                  <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                    <Scale className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {RT.legalReview}
                  </p>
                ) : current?.approved_at ? (
                  <p className="flex items-center gap-1.5 text-xs text-green-700 dark:text-green-400">
                    <BadgeCheck className="h-3.5 w-3.5 shrink-0" /> {RT.templateApproved}
                  </p>
                ) : current ? (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-amber-700 dark:text-amber-400">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> {RT.templateNotApproved}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7"
                      onClick={approveTemplate}
                      disabled={!!busy}
                    >
                      <BadgeCheck className="mr-1 h-3.5 w-3.5" /> {RT.approveTemplate}
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>{employment ? 'Pracownik' : 'Zleceniobiorca'}</Label>
              <SearchableSelect
                aria-label={employment ? 'Pracownik' : 'Zleceniobiorca'}
                value={id}
                onChange={setId}
                placeholder="Wybierz osobę z kartoteki"
                searchPlaceholder="Szukaj po imieniu lub nazwisku…"
                emptyText="Brak osoby o takim nazwisku"
                className={id ? '' : 'text-muted-foreground'}
                options={sorted.map(x => ({ value: x.id, label: `${x.last_name} ${x.first_name}` }))}
              />
              {missing.length > 0 && (
                <p className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> W kartotece brakuje: {missing.join(' i ')}. Umowa
                  będzie miała puste miejsce do wpisania ręcznie albo{' '}
                  <Link className="underline" href={`/hr/attendance?tab=workers&edit=${id}`}>
                    uzupełnij kartotekę
                  </Link>
                  .
                </p>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Numer umowy</Label>
                <Input aria-label="Numer umowy" value={form.number} onChange={set('number')} />
              </div>
              <div className="space-y-1.5">
                <Label>Data zawarcia</Label>
                <Input
                  aria-label="Data zawarcia"
                  type="date"
                  value={form.contract_date}
                  onChange={set('contract_date')}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Miejscowość</Label>
                <Input aria-label="Miejscowość" value={form.place} onChange={set('place')} />
              </div>
              {employment && (
                <div className="space-y-1.5">
                  <Label>Umowa</Label>
                  <Select
                    value={form.employment_kind}
                    onValueChange={v => setForm(f => ({ ...f, employment_kind: v as EmploymentKind }))}
                  >
                    <SelectTrigger aria-label="Umowa">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(EMPLOYMENT_KIND_LABELS) as EmploymentKind[]).map(k => (
                        <SelectItem key={k} value={k}>
                          {EMPLOYMENT_KIND_LABELS[k]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="space-y-1.5">
                <Label>{employment ? 'Obowiązuje od (rozpoczęcie pracy)' : 'Obowiązuje od'}</Label>
                <Input
                  aria-label={employment ? 'Obowiązuje od (rozpoczęcie pracy)' : 'Obowiązuje od'}
                  type="date"
                  value={form.start}
                  onChange={set('start')}
                />
              </div>
              {!(employment && form.employment_kind === 'indefinite') && (
                <div className="space-y-1.5">
                  <Label>Obowiązuje do</Label>
                  <Input aria-label="Obowiązuje do" type="date" value={form.end} onChange={set('end')} />
                  <p className="text-xs text-muted-foreground">
                    {employment
                      ? form.employment_kind === 'trial'
                        ? 'okres próbny najwyżej 3 miesiące'
                        : 'wymagane'
                      : 'puste = na czas nieokreślony'}
                  </p>
                </div>
              )}
              <div className="space-y-1.5">
                <Label>Firmę reprezentuje</Label>
                <Input
                  aria-label="Firmę reprezentuje"
                  value={form.representative}
                  onChange={set('representative')}
                  placeholder="np. imię i nazwisko właściciela"
                />
              </div>
            </div>

            {employment ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Stanowisko</Label>
                  <Input
                    aria-label="Stanowisko"
                    value={form.position}
                    onChange={set('position')}
                    placeholder="np. pomocnik budowlany"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Wymiar czasu pracy</Label>
                  <Input
                    aria-label="Wymiar czasu pracy"
                    value={form.work_time}
                    onChange={set('work_time')}
                    placeholder="np. pełny etat (1/1), 1/2 etatu"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Miejsce wykonywania pracy</Label>
                  <Input
                    aria-label="Miejsce wykonywania pracy"
                    value={form.workplace}
                    onChange={set('workplace')}
                    placeholder="puste = adres firmy"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Wynagrodzenie zasadnicze</Label>
                  <div className="flex items-center gap-2">
                    <Input
                      aria-label="Wynagrodzenie zasadnicze"
                      className="w-36"
                      inputMode="decimal"
                      value={form.salary}
                      onChange={set('salary')}
                    />
                    <span className="text-sm text-muted-foreground">грн brutto / miesiąc</span>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label>Wypłata</Label>
                  <Select
                    value={form.payment}
                    onValueChange={v => setForm(f => ({ ...f, payment: v as 'cash' | 'transfer' }))}
                  >
                    <SelectTrigger aria-label="Wypłata">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="transfer">Na konto pracownika</SelectItem>
                      <SelectItem value="cash">Do rąk własnych (na wniosek pracownika)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <Label>Przedmiot umowy (§ 1)</Label>
                  <Textarea
                    aria-label="Przedmiot umowy (§ 1)"
                    rows={2}
                    value={form.subject}
                    onChange={set('subject')}
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Wynagrodzenie (§ 3)</Label>
                    <Select
                      value={form.rate_mode}
                      onValueChange={v => setForm(f => ({ ...f, rate_mode: v as 'minimum' | 'amount' }))}
                    >
                      <SelectTrigger aria-label="Wynagrodzenie">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="minimum">Minimalna stawka godzinowa</SelectItem>
                        <SelectItem value="amount">Kwota za godzinę</SelectItem>
                      </SelectContent>
                    </Select>
                    {form.rate_mode === 'amount' && (
                      <div className="flex items-center gap-2">
                        <Input
                          className="w-28"
                          inputMode="decimal"
                          value={form.hourly_rate}
                          onChange={set('hourly_rate')}
                        />
                        <span className="text-sm text-muted-foreground">грн brutto / h</span>
                      </div>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label>Wypłata</Label>
                    <div className="flex gap-2">
                      <Select
                        value={form.payment}
                        onValueChange={v => setForm(f => ({ ...f, payment: v as 'cash' | 'transfer' }))}
                      >
                        <SelectTrigger aria-label="Wypłata">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="cash">Gotówką</SelectItem>
                          <SelectItem value="transfer">Przelewem</SelectItem>
                        </SelectContent>
                      </Select>
                      <Input
                        className="w-20"
                        inputMode="numeric"
                        value={form.payment_days}
                        onChange={set('payment_days')}
                      />
                      <span className="self-center whitespace-nowrap text-sm text-muted-foreground">
                        dni od rachunku
                      </span>
                    </div>
                  </div>
                </div>
                {zus && <ZusStatementFields value={statement} onChange={setStatement} />}
              </>
            )}

            <div className="space-y-2 rounded-lg border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="text-base">Treść umowy</Label>
                <div
                  className="flex flex-wrap gap-1 rounded-md bg-muted p-0.5"
                  role="tablist"
                  aria-label="Widok treści umowy"
                >
                  {(
                    [
                      ['contract', 'Umowa z danymi'],
                      ['edit', 'Zmień treść tej umowy'],
                      ['template', 'Szablon (pola {{…}})'],
                    ] as const
                  ).map(([m, l]) => (
                    <button
                      key={m}
                      type="button"
                      role="tab"
                      aria-selected={mode === m}
                      onClick={() => setMode(m)}
                      className={`rounded px-2.5 py-1 text-xs font-medium ${mode === m ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              </div>
              {missingData.length > 0 && (
                <p className="flex items-start gap-1.5 rounded-md bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    Brakuje danych: <b>{missingData.join(', ')}</b>. W umowie zostanie podświetlone miejsce „……” do
                    wpisania ręcznie. Uzupełnij pola powyżej albo{' '}
                    {w ? (
                      <Link className="underline" href={`/hr/attendance?tab=workers&edit=${id}`}>
                        kartotekę osoby
                      </Link>
                    ) : (
                      'wybierz osobę'
                    )}
                    .
                  </span>
                </p>
              )}
              {filledEdit !== null && (
                <p className="flex flex-wrap items-center gap-2 text-xs text-amber-700 dark:text-amber-400">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> Treść tej umowy zmieniona ręcznie – zmiany w polach
                  powyżej już się do niej nie wstawiają (oświadczenie zleceniobiorcy zmienia się dalej).
                  <Button type="button" variant="ghost" size="sm" className="h-7" onClick={() => setFilledEdit(null)}>
                    <RotateCcw className="mr-1 h-3.5 w-3.5" /> Wstaw dane od nowa
                  </Button>
                </p>
              )}
              {mode === 'contract' && <ContractPreview text={finalText} />}
              {mode === 'edit' && (
                <>
                  <Textarea
                    aria-label="Treść tej umowy"
                    rows={18}
                    className="font-mono text-xs leading-relaxed"
                    value={contractText}
                    onChange={e => setFilledEdit(e.target.value)}
                    spellCheck
                  />
                  <p className="text-xs text-muted-foreground">
                    Zmiana dotyczy tylko tej umowy. Miejsca „……” to brakujące dane.
                    {kind === 'civil_law' && statement.mode !== 'none'
                      ? ' Oświadczenie zleceniobiorcy zmieniasz w ramce „Oświadczenie zleceniobiorcy (ZUS)” – w podglądzie jest za umową.'
                      : ''}{' '}
                    Żeby zmienić wzór na kolejne umowy, przejdź do „Szablon (pola {'{{…}}'})”.
                  </p>
                </>
              )}
              {mode === 'template' && (
                <>
                  <div className="flex flex-wrap items-center justify-end gap-1">
                    {edited && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => current && pickTemplate(current)}
                        disabled={!!busy}
                      >
                        <RotateCcw className="mr-1 h-4 w-4" /> Przywróć treść szablonu
                      </Button>
                    )}
                    {current && !current.builtin && edited && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => saveTemplate(false)}
                        disabled={!!busy}
                      >
                        <Save className="mr-1 h-4 w-4" /> Zapisz zmiany w szablonie
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setSaveAs(s => (s === null ? '' : null))}
                      disabled={!!busy}
                    >
                      <Save className="mr-1 h-4 w-4" /> Zapisz jako szablon firmy
                    </Button>
                    {current && !current.builtin && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-destructive"
                        onClick={deleteTemplate}
                        disabled={!!busy}
                      >
                        <Trash2 className="mr-1 h-4 w-4" /> Usuń szablon
                      </Button>
                    )}
                  </div>
                  {saveAs !== null && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        className="max-w-xs"
                        autoFocus
                        value={saveAs}
                        onChange={e => setSaveAs(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && saveTemplate(true)}
                        placeholder={`np. ${TEMPLATE_KIND_LABELS[kind]} – budowa`}
                        aria-label="Nazwa szablonu"
                      />
                      <Button type="button" size="sm" onClick={() => saveTemplate(true)} disabled={!!busy}>
                        {busy === 'template' && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Zapisz szablon
                      </Button>
                    </div>
                  )}
                  <Textarea
                    id="contract-text"
                    ref={area}
                    rows={16}
                    className="font-mono text-xs leading-relaxed"
                    value={text}
                    onChange={e => {
                      setText(e.target.value)
                      setFilledEdit(null)
                    }}
                    spellCheck
                  />
                  {unknown.length > 0 && (
                    <p className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> Program nie zna pól:{' '}
                      {unknown.map(u => `{{${u}}}`).join(', ')}. Zostaną w umowie tak, jak są wpisane.
                    </p>
                  )}
                  <button
                    type="button"
                    className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
                    onClick={() => setShowFields(v => !v)}
                  >
                    <ChevronDown className={`h-4 w-4 transition-transform ${showFields ? 'rotate-180' : ''}`} /> Pola do
                    wstawienia i jak pisać treść
                  </button>
                  {showFields && (
                    <div className="space-y-2 text-xs">
                      <p className="text-muted-foreground">
                        Kliknij pole, aby wstawić je w miejscu kursora. W umowie pojawi się wartość z prawej.
                      </p>
                      <div className="grid gap-1 sm:grid-cols-2">
                        {fields.map(f => (
                          <button
                            key={f.key}
                            type="button"
                            onClick={() => insert(f.key)}
                            className="flex items-baseline gap-2 rounded px-1.5 py-1 text-left hover:bg-muted"
                            title={f.label}
                          >
                            <code className="shrink-0 text-primary">{`{{${f.key}}}`}</code>
                            <span className="truncate text-muted-foreground">
                              {f.key === 'Panem/Panią'
                                ? w
                                  ? female
                                    ? 'Panią'
                                    : 'Panem'
                                  : f.label
                                : (values[f.key.toLowerCase()] ?? f.label)}
                            </span>
                          </button>
                        ))}
                      </div>
                      <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">
                        <li>
                          „# tekst” – tytuł, „## tekst” – nagłówek paragrafu, „1. tekst” – punkt, „**tekst**” –
                          pogrubienie.
                        </li>
                        <li>„&gt; tekst” – drobny druk (np. klauzula RODO).</li>
                        <li>
                          „[PODPISY: Pracownik | Pracodawca]” – miejsca na podpisy obu stron, „[PODPIS: Pracownik]” –
                          jedno miejsce na podpis.
                        </li>
                        <li>
                          „[NOWA STRONA]” – reszta od nowej strony. Forma zależna od płci: np.{' '}
                          {'{{zamieszkałym/zamieszkałą}}'}.
                        </li>
                      </ul>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={!!busy}>
            Anuluj
          </Button>
          <Button variant="outline" onClick={preview} disabled={!!busy || !w || !hints}>
            {busy === 'preview' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Eye className="mr-2 h-4 w-4" />}{' '}
            Podgląd PDF
          </Button>
          <Button variant="outline" onClick={saveDraft} disabled={!!busy || !w || !hints}>
            {busy === 'draft' ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <FilePen className="mr-2 h-4 w-4" />
            )}{' '}
            {RT.saveDraft}
          </Button>
          <Button
            onClick={save}
            disabled={!!busy || !w || !hints || ownUnapproved}
            title={ownUnapproved ? RT.templateNeedsApproval : undefined}
          >
            {busy === 'save' ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <FileSignature className="mr-2 h-4 w-4" />
            )}{' '}
            {RT.approveAndDownload}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** „ala …… kot” → brakujące dane podświetlone na żółto. */
function Marked({ t }: { t: string }) {
  const parts = t.split(/(…{3,})/)
  return (
    <>
      {parts.map((p, i) =>
        /^…{3,}$/.test(p) ? (
          <mark
            key={i}
            title="Brak danych – do wpisania ręcznie"
            className="rounded bg-amber-200 px-0.5 text-amber-900 dark:bg-amber-700/60 dark:text-amber-50"
          >
            {p}
          </mark>
        ) : (
          p
        ),
      )}
    </>
  )
}

/** Podgląd gotowej umowy w oknie (jak w PDF): tytuły, paragrafy, punkty, podpisy, brakujące dane podświetlone. */
function ContractPreview({ text }: { text: string }) {
  const blocks = useMemo(() => parseContract(text), [text])
  const segs = (ss: { t: string; b?: boolean }[]) =>
    ss.map((x, i) =>
      x.b ? (
        <b key={i}>
          <Marked t={x.t} />
        </b>
      ) : (
        <Marked key={i} t={x.t} />
      ),
    )
  return (
    <div
      className="max-h-[28rem] overflow-y-auto rounded-md border bg-white p-4 text-[13px] leading-relaxed text-neutral-900 dark:bg-neutral-50"
      aria-label="Podgląd umowy z danymi"
    >
      {blocks.map((b, i) => {
        switch (b.kind) {
          case 'title':
            return (
              <p key={i} className="text-center text-base font-bold">
                {<Marked t={b.text} />}
              </p>
            )
          case 'heading':
            return (
              <p key={i} className="mt-2 text-center font-bold">
                {<Marked t={b.text} />}
              </p>
            )
          case 'gap':
            return <div key={i} className="h-2" />
          case 'page':
            return (
              <div
                key={i}
                className="my-4 border-t-2 border-dashed border-neutral-300 pt-1 text-center text-[10px] uppercase tracking-wide text-neutral-400"
              >
                nowa strona
              </div>
            )
          case 'para':
            return (
              <p key={i} className={b.small ? 'text-[11px]' : ''}>
                {segs(b.segs)}
              </p>
            )
          case 'item':
            return (
              <p key={i} className={`flex gap-1.5 pl-2 ${b.small ? 'text-[11px]' : ''}`}>
                <span className="shrink-0">{b.label}</span>
                <span>{segs(b.segs)}</span>
              </p>
            )
          case 'signatures':
            return (
              <div key={i} className="mt-8 mb-2 flex justify-between gap-4 text-[10px] text-neutral-500">
                <div className="w-48 min-w-0 max-w-[45%] border-t border-neutral-700 pt-1 text-center">{b.left}</div>
                {b.right !== undefined && (
                  <div className="w-48 min-w-0 max-w-[45%] border-t border-neutral-700 pt-1 text-center">{b.right}</div>
                )}
              </div>
            )
        }
      })}
    </div>
  )
}
