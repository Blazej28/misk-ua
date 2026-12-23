'use client'

import { hasTaxIdLength } from '@/lib/country/ua/ids'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ArrowUpRight, Download, FileSignature, Loader2, Paperclip, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { DocumentsPageTabs } from '@/components/nav/page-tabs'
import { browserSupabase } from '@/lib/supabase/lazy-client'
import { api } from '@/components/invoicing/api'
import { InfoTip } from '@/components/personal/info-tip'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SearchableSelect } from '@/components/ui/searchable-select'
import {
  CONTRACT_CATEGORIES,
  OWN_CATEGORY_KEYS,
  PERIODS,
  SOURCE_LABELS,
  UTILITIES,
  categoryLabel,
  daysToEnd,
  periodLabel,
  utilityLabel,
  type ContractRow,
} from '@/lib/contracts/categories'
import { customFolderKey, folderLabel, type CustomFolder } from '@/lib/contracts/folders'

type Project = { id: string; name: string; status: string }
type Bill = {
  id: string
  invoice_number: string | null
  issue_date: string | null
  due_date: string | null
  gross_amount: number | null
  paid_amount: number | null
  currency: string | null
  payment_status: string | null
}

const money = (n: number | null | undefined) =>
  n === null || n === undefined ? '' : n.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' грн'
const d = (iso: string | null | undefined) => (iso ? iso.split('-').reverse().join('.') : '')
const localToday = () => {
  const n = new Date()
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`
}

type FormState = {
  category: string
  utility: string
  title: string
  counterparty_name: string
  counterparty_nip: string
  contract_number: string
  contract_date: string
  valid_from: string
  valid_to: string
  amount: string
  amount_period: string
  project_id: string
  notes: string
}
const emptyForm = (category = 'supplier'): FormState => ({
  category,
  utility: '',
  title: '',
  counterparty_name: '',
  counterparty_nip: '',
  contract_number: '',
  contract_date: '',
  valid_from: '',
  valid_to: '',
  amount: '',
  amount_period: '',
  project_id: '',
  notes: '',
})
const toForm = (c: ContractRow): FormState => ({
  category: c.category,
  utility: c.utility ?? '',
  title: c.title,
  counterparty_name: c.counterparty_name ?? '',
  counterparty_nip: c.counterparty_nip ?? '',
  contract_number: c.contract_number ?? '',
  contract_date: c.contract_date ?? '',
  valid_from: c.valid_from ?? '',
  valid_to: c.valid_to ?? '',
  amount: c.amount === null ? '' : String(c.amount),
  amount_period: c.amount_period ?? '',
  project_id: c.project_id ?? '',
  notes: c.notes ?? '',
})

/** Moje dokumenty → Umowy: wszystkie umowy firmy w jednym miejscu, z kategoriami. */
export default function ContractsPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [rows, setRows] = useState<ContractRow[] | null>(null)
  const [projects, setProjects] = useState<Project[]>([])
  const [folders, setFolders] = useState<CustomFolder[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [cat, setCat] = useState<string>('all')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<ContractRow | 'new' | null>(null)

  const load = useCallback(async () => {
    if (!companyId) return
    try {
      const r = await api<{ contracts: ContractRow[]; projects: Project[]; folders?: CustomFolder[]; ready: boolean; message: string | null }>(
        `/api/contracts?company_id=${encodeURIComponent(companyId)}`,
      )
      setRows(r.contracts)
      setProjects(r.projects)
      setFolders(r.folders ?? [])
      setMessage(r.ready ? null : r.message)
    } catch (e) {
      toast.error((e as Error).message)
      setRows([])
    }
  }, [companyId])
  useEffect(() => {
    setRows(null)
    load()
  }, [load])

  const today = localToday()
  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of rows ?? []) m.set(r.category, (m.get(r.category) ?? 0) + 1)
    return m
  }, [rows])
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (rows ?? []).filter(
      r =>
        (cat === 'all' || r.category === cat) &&
        (!q ||
          [r.title, r.counterparty_name, r.counterparty_nip, r.contract_number, r.project_name, r.notes, utilityLabel(r.utility)]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
            .includes(q)),
    )
  }, [rows, cat, query])
  const ending = (rows ?? []).filter(r => {
    const days = daysToEnd(r.valid_to, today)
    return days !== null && days >= 0 && days <= 30
  }).length

  const openFile = async (r: ContractRow) => {
    if (r.file_url) return void window.open(r.file_url, '_blank', 'noopener')
    try {
      const url =
        r.source === 'own'
          ? `/api/contracts/${r.id}?download=1`
          : r.source === 'project' && r.project_id
            ? `/api/projects/${r.project_id}/contracts/${r.id}?download=1`
            : null
      if (!url) return
      const { url: signed } = await api<{ url: string }>(url)
      window.open(signed, '_blank', 'noopener')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (!activeCompany || rows === null) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <DocumentsPageTabs />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <FileSignature className="h-6 w-6" /> Umowy
          <InfoTip icon="help" label="Co tu widać?">
            Wszystkie umowy firmy w jednym miejscu: najem i leasing, umowy z klientami (także te z kart projektów), dostawcy i media
            (prąd, woda, śmieci, telefon), umowy z pracownikami z Kadr i dokumenty własne. Umowy z projektów, Kadr i Leasingów
            edytuje się w ich miejscu – tu są widoczne z linkiem. Są tu też polisy i dokumenty, które w „Moje dokumenty” trafiły do
            teczki (kolumna „Teczka”). Przy umowie z NIP dostawcy widać jego rachunki (faktury zakupowe).
          </InfoTip>
        </h1>
        <Button onClick={() => setEditing('new')} disabled={!!message}>
          <Plus className="mr-1 h-4 w-4" /> Dodaj umowę
        </Button>
      </div>

      {message && (
        <p className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0" /> {message}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <CatChip active={cat === 'all'} onClick={() => setCat('all')} label="Wszystkie" count={rows.length} />
        {CONTRACT_CATEGORIES.map(c => (
          <CatChip key={c.key} active={cat === c.key} onClick={() => setCat(c.key)} label={c.label} count={counts.get(c.key) ?? 0} title={c.hint} />
        ))}
        <CatChip active={cat === 'policy'} onClick={() => setCat('policy')} label="Polisy" count={counts.get('policy') ?? 0} title="Polisy z Firma → Moje polisy i dokumenty z teczki „Polisy”" />
        {folders.map(f => (
          <CatChip key={f.id} active={cat === customFolderKey(f.id)} onClick={() => setCat(customFolderKey(f.id))} label={f.name} count={counts.get(customFolderKey(f.id)) ?? 0} title="Własna teczka z „Moje dokumenty”" />
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Szukaj: nazwa, kontrahent, NIP, numer, projekt" className="pl-8" />
        </div>
        {ending > 0 && (
          <span className="text-sm text-amber-700 dark:text-amber-400">
            {ending} {ending === 1 ? 'umowa kończy się' : 'umowy kończą się'} w ciągu 30 dni
          </span>
        )}
      </div>

      {shown.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            {rows.length === 0 ? 'Nie ma jeszcze żadnych umów. Kliknij „Dodaj umowę”.' : 'Brak umów w tej kategorii.'}
          </CardContent>
        </Card>
      ) : (
        <ul className="space-y-2">
          {shown.map(r => {
            const days = daysToEnd(r.valid_to, today)
            return (
              <li key={`${r.source}-${r.id}`} className="rounded-lg border bg-card p-3">
                <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      className="text-left font-medium hover:underline"
                      onClick={() => (r.source === 'own' ? setEditing(r) : undefined)}
                      disabled={r.source !== 'own'}
                    >
                      {r.title}
                    </button>
                    <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                      {r.counterparty_name && <span>{r.counterparty_name}</span>}
                      {r.counterparty_nip && <span>NIP {r.counterparty_nip}</span>}
                      {r.contract_number && <span>nr {r.contract_number}</span>}
                      {r.contract_date && <span>z {d(r.contract_date)}</span>}
                      {r.amount !== null && (
                        <span>
                          {money(r.amount)} {periodLabel(r.amount_period) ?? ''}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="secondary">{folderLabel(r.category, folders) ?? categoryLabel(r.category)}</Badge>
                    {r.source === 'document' && <Badge variant="outline">dokument</Badge>}
                    {!!r.documents?.length && (
                      <Badge variant="outline" className="gap-1">
                        <Paperclip className="h-3 w-3" /> {r.documents.length} dok.
                      </Badge>
                    )}
                    {r.utility && <Badge variant="outline">{utilityLabel(r.utility)}</Badge>}
                    {r.project_name && r.project_id && (
                      <Link href={`/invoices/projects/${r.project_id}`}>
                        <Badge variant="outline" className="hover:bg-muted">
                          Projekt: {r.project_name}
                        </Badge>
                      </Link>
                    )}
                    {r.valid_to && (
                      <Badge
                        variant="outline"
                        className={
                          days !== null && days < 0
                            ? 'border-muted-foreground/40 text-muted-foreground'
                            : days !== null && days <= 30
                              ? 'border-amber-400 text-amber-700 dark:text-amber-400'
                              : ''
                        }
                      >
                        {days !== null && days < 0 ? `zakończona ${d(r.valid_to)}` : `do ${d(r.valid_to)}`}
                      </Badge>
                    )}
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {r.has_file && (r.source === 'own' || r.source === 'project' || !!r.file_url) && (
                    <Button size="sm" variant="outline" onClick={() => openFile(r)}>
                      <Download className="mr-1 h-3.5 w-3.5" /> Otwórz plik
                    </Button>
                  )}
                  {r.source === 'own' ? (
                    <Button size="sm" variant="ghost" onClick={() => setEditing(r)}>
                      <Pencil className="mr-1 h-3.5 w-3.5" /> Szczegóły
                    </Button>
                  ) : (
                    r.href && (
                      <Button size="sm" variant="ghost" asChild>
                        <Link href={r.href}>
                          <ArrowUpRight className="mr-1 h-3.5 w-3.5" /> {r.source === 'project' ? 'Otwórz projekt' : `Otwórz w „${SOURCE_LABELS[r.source]}”`}
                        </Link>
                      </Button>
                    )
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {editing && companyId && (
        <ContractDialog
          companyId={companyId}
          contract={editing === 'new' ? null : editing}
          defaultCategory={(OWN_CATEGORY_KEYS as string[]).includes(cat) ? cat : 'supplier'}
          projects={projects}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null)
            await load()
          }}
        />
      )}
    </div>
  )
}

function CatChip({ active, onClick, label, count, title }: { active: boolean; onClick: () => void; label: string; count: number; title?: string }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`rounded-full border px-3 py-1 text-sm transition-colors ${active ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
    >
      {label} <span className={active ? 'opacity-80' : 'text-muted-foreground'}>{count}</span>
    </button>
  )
}

function ContractDialog({
  companyId,
  contract,
  defaultCategory,
  projects,
  onClose,
  onSaved,
}: {
  companyId: string
  contract: ContractRow | null
  defaultCategory: string
  projects: Project[]
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [f, setF] = useState<FormState>(() => (contract ? toForm(contract) : emptyForm(defaultCategory)))
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [bills, setBills] = useState<Bill[] | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const set = (k: keyof FormState, v: string) => setF(p => ({ ...p, [k]: v }))
  const nip = f.counterparty_nip.replace(/\D/g, '')

  // Rachunki od kontrahenta (po NIP) – np. faktury za prąd przy umowie z dostawcą prądu
  useEffect(() => {
    if (!hasTaxIdLength(nip)) {
      setBills(null)
      return
    }
    let stop = false
    const t = setTimeout(async () => {
      try {
        const r = await api<{ bills: Bill[] }>(`/api/contracts/bills?company_id=${encodeURIComponent(companyId)}&nip=${nip}`)
        if (!stop) setBills(r.bills)
      } catch {
        if (!stop) setBills([])
      }
    }, 400)
    return () => {
      stop = true
      clearTimeout(t)
    }
  }, [nip, companyId])

  const save = async () => {
    if (!f.title.trim()) return toast.error('Wpisz nazwę umowy')
    setBusy('save')
    try {
      let upload: Record<string, unknown> = {}
      if (file) {
        if (file.size > 20 * 1024 * 1024) throw new Error('Plik może mieć najwyżej 20 MB')
        const prep = await api<{ path: string; token: string }>('/api/contracts', {
          method: 'POST',
          body: JSON.stringify({ action: 'prepare', company_id: companyId, file_name: file.name, size: file.size }),
        })
        const { error } = await (await browserSupabase())
          .storage.from('invoice-attachments')
          .uploadToSignedUrl(prep.path, prep.token, file, { contentType: file.type || 'application/pdf' })
        if (error) throw new Error(`Nie udało się wysłać pliku: ${error.message}`)
        upload = { path: prep.path, file_name: file.name, mime_type: file.type || 'application/pdf', size: file.size }
      }
      const body = { ...f, utility: f.category === 'supplier' ? f.utility || null : null, project_id: f.project_id || null, ...upload }
      if (contract) await api(`/api/contracts/${contract.id}`, { method: 'PATCH', body: JSON.stringify(body) })
      else await api('/api/contracts', { method: 'POST', body: JSON.stringify({ ...body, company_id: companyId }) })
      toast.success(contract ? 'Zapisano umowę' : 'Dodano umowę')
      await onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const remove = async () => {
    if (!contract || !window.confirm('Usunąć tę umowę razem z plikiem?')) return
    setBusy('del')
    try {
      await api(`/api/contracts/${contract.id}`, { method: 'DELETE' })
      toast.success('Usunięto umowę')
      await onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const openFile = async () => {
    if (!contract) return
    try {
      const { url } = await api<{ url: string }>(`/api/contracts/${contract.id}?download=1`)
      window.open(url, '_blank', 'noopener')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const year = new Date().getFullYear()
  const billsYear = (bills ?? []).filter(b => (b.issue_date ?? '').startsWith(String(year)))
  const yearSum = billsYear.reduce((s, b) => s + (b.gross_amount ?? 0), 0)

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{contract ? 'Umowa' : 'Dodaj umowę'}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>Kategoria</Label>
            <Select value={f.category} onValueChange={v => set('category', v)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {OWN_CATEGORY_KEYS.map(k => (
                  <SelectItem key={k} value={k}>
                    {categoryLabel(k)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {f.category === 'supplier' ? (
            <div className="space-y-1">
              <Label>Rodzaj</Label>
              <Select value={f.utility || 'none'} onValueChange={v => set('utility', v === 'none' ? '' : v)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">— bez rodzaju —</SelectItem>
                  {UTILITIES.map(u => (
                    <SelectItem key={u.key} value={u.key}>
                      {u.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <div />
          )}
          <div className="space-y-1 sm:col-span-2">
            <Label>Nazwa umowy</Label>
            <Input
              value={f.title}
              onChange={e => set('title', e.target.value)}
              placeholder={f.category === 'supplier' ? 'np. Prąd – biuro ul. Polna 5' : f.category === 'lease' ? 'np. Najem lokalu ul. Polna 5' : 'np. Umowa ramowa'}
            />
          </div>
          <div className="space-y-1">
            <Label>Kontrahent</Label>
            <Input value={f.counterparty_name} onChange={e => set('counterparty_name', e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>NIP kontrahenta</Label>
            <Input value={f.counterparty_nip} onChange={e => set('counterparty_nip', e.target.value)} inputMode="numeric" />
          </div>
          <div className="space-y-1">
            <Label>Numer umowy</Label>
            <Input value={f.contract_number} onChange={e => set('contract_number', e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Data zawarcia</Label>
            <Input type="date" value={f.contract_date} onChange={e => set('contract_date', e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Obowiązuje od</Label>
            <Input type="date" value={f.valid_from} onChange={e => set('valid_from', e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Obowiązuje do (puste = na czas nieokreślony)</Label>
            <Input type="date" value={f.valid_to} onChange={e => set('valid_to', e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Kwota brutto</Label>
            <Input value={f.amount} onChange={e => set('amount', e.target.value)} inputMode="decimal" />
          </div>
          <div className="space-y-1">
            <Label>Płatna</Label>
            <Select value={f.amount_period || 'none'} onValueChange={v => set('amount_period', v === 'none' ? '' : v)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">—</SelectItem>
                {PERIODS.map(p => (
                  <SelectItem key={p.key} value={p.key}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>Projekt (umowa będzie widoczna też w karcie projektu)</Label>
            <SearchableSelect
              value={f.project_id || 'none'}
              onChange={v => set('project_id', v === 'none' ? '' : v)}
              options={[{ value: 'none', label: '— bez projektu —', pinned: true }, ...projects.map(p => ({ value: p.id, label: p.name }))]}
              placeholder="— bez projektu —"
              searchPlaceholder="Szukaj projektu…"
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>Uwagi (np. okres wypowiedzenia, numer licznika)</Label>
            <Textarea rows={2} value={f.notes} onChange={e => set('notes', e.target.value)} />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>Plik umowy</Label>
            <div className="flex flex-wrap items-center gap-2">
              <input ref={input} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="hidden" onChange={e => setFile(e.target.files?.[0] ?? null)} />
              <Button type="button" size="sm" variant="outline" onClick={() => input.current?.click()}>
                <Upload className="mr-1 h-3.5 w-3.5" /> {contract?.has_file || file ? 'Zmień plik' : 'Dodaj plik (PDF lub zdjęcie)'}
              </Button>
              {file ? (
                <span className="flex items-center gap-1 text-sm">
                  <Paperclip className="h-3.5 w-3.5" /> {file.name}
                </span>
              ) : (
                contract?.has_file && (
                  <button type="button" className="flex items-center gap-1 text-sm text-primary hover:underline" onClick={openFile}>
                    <Paperclip className="h-3.5 w-3.5" /> {contract.file_name ?? 'plik umowy'}
                  </button>
                )
              )}
            </div>
          </div>
        </div>

        {!!contract?.documents?.length && (
          <div className="space-y-1.5 rounded-md border p-3">
            <p className="text-sm font-medium">Dokumenty przypięte do umowy (z „Moje dokumenty”)</p>
            <ul className="space-y-1 text-sm">
              {contract.documents.map(doc => (
                <li key={doc.id} className="flex flex-wrap items-center gap-2">
                  <Paperclip className="h-3.5 w-3.5 text-muted-foreground" />
                  {doc.file_url ? (
                    <a href={doc.file_url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                      {doc.file_name}
                    </a>
                  ) : (
                    <span>{doc.file_name}</span>
                  )}
                  <Link href={`/client/documents?doc=${doc.id}`} className="text-xs text-muted-foreground hover:underline">
                    w Moich dokumentach
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {bills !== null && (
          <div className="space-y-2 rounded-md border p-3">
            <p className="text-sm font-medium">
              Rachunki od tego kontrahenta{' '}
              <span className="font-normal text-muted-foreground">
                ({bills.length ? `w ${year}: ${billsYear.length}, razem ${money(yearSum)}` : 'brak faktur zakupowych z tym NIP'})
              </span>
            </p>
            {bills.length > 0 && (
              <ul className="max-h-56 space-y-1 overflow-y-auto text-sm">
                {bills.slice(0, 24).map(b => (
                  <li key={b.id} className="flex flex-wrap items-center gap-x-3">
                    <Link href={`/ksef/${b.id}?from=invoices&back=${encodeURIComponent('/client/contracts')}`} className="text-primary hover:underline">
                      {b.invoice_number ?? 'faktura'}
                    </Link>
                    <span className="text-muted-foreground">{d(b.issue_date)}</span>
                    <span className="ml-auto">{money(b.gross_amount)}</span>
                    <span className={`text-xs ${b.payment_status === 'paid' ? 'text-green-700 dark:text-green-400' : 'text-amber-700 dark:text-amber-400'}`}>
                      {b.payment_status === 'paid' ? 'zapłacona' : 'do zapłaty'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          {contract ? (
            <Button variant="ghost" className="text-destructive" onClick={remove} disabled={!!busy}>
              <Trash2 className="mr-1 h-4 w-4" /> Usuń
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={!!busy}>
              Anuluj
            </Button>
            <Button onClick={save} disabled={!!busy}>
              {busy === 'save' && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Zapisz
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
