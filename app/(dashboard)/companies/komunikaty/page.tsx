'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronDown, ChevronRight, Loader2, Megaphone, Paperclip, Save, Send, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { InfoTip } from '@/components/personal/info-tip'
import { useApp } from '@/lib/context'
import { COMPANY_TAX_FORM_LABELS, LEGAL_FORM_LABELS, type CompanyTaxForm, type LegalForm } from '@/lib/tax-forms'
import {
  BROADCAST_ROLES,
  BROADCAST_ROLE_LABELS,
  CLIENT_GROUPS,
  CLIENT_GROUP_LABELS,
  DEFAULT_BROADCAST_ROLES,
  DUPLICATE_WINDOW_DAYS,
  fillVars,
  matchesClient,
  type BroadcastRole,
  type ClientGroup,
} from '@/lib/office/broadcast-core'

interface Client {
  id: string
  name: string
  nip: string | null
  legal_form: string | null
  tax_form: string | null
  vat_payer: boolean | null
  accountant_user_id: string | null
  people: Record<string, number>
}
interface Template {
  id: string
  name: string
  subject: string
  body: string
  own: boolean
}
interface HistoryItem {
  id: string
  subject: string
  body: string
  send_email: boolean
  company_count: number
  recipient_count: number
  email_count: number
  skipped_count: number
  attachment_count: number
  status: string
  created_at: string
  targets: { company_id: string; name: string; status: string; thread_id: string | null; replied: boolean }[]
}
interface Preview {
  companies: number
  recipients: number
  emails: number
  duplicates: string[]
  noRecipients: string[]
  sample: string[]
  demo: boolean
}

const ALL = '__all__'
// jak w Wiadomościach (lib/messages/access.ts): do 5 plików po 4 MB, całe żądanie do ok. 4,4 MB (limit Vercel)
const MESSAGE_MAX_FILES = 5
const MESSAGE_FILE_MAX_BYTES = 4 * 1024 * 1024
const MESSAGE_REQUEST_MAX_BYTES = Math.floor(4.4 * 1024 * 1024)
const TARGET_LABEL: Record<string, string> = {
  sent: 'wysłano',
  skipped_duplicate: `pominięto – ten temat już był (${DUPLICATE_WINDOW_DAYS} dni)`,
  no_recipients: 'brak osób z kontem w wybranych rolach',
  failed: 'błąd',
}
const dt = (iso: string) =>
  new Date(iso).toLocaleString(APP_LOCALE, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

export default function OfficeBroadcastPage() {
  const router = useRouter()
  const { userCompanies, setActiveCompany } = useApp()
  const [loading, setLoading] = useState(true)
  const [me, setMe] = useState('')
  const [clients, setClients] = useState<Client[]>([])
  const [templates, setTemplates] = useState<Template[]>([])
  const [history, setHistory] = useState<HistoryItem[]>([])
  const [migrationMissing, setMigrationMissing] = useState(false)

  const [templateId, setTemplateId] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [roles, setRoles] = useState<BroadcastRole[]>(DEFAULT_BROADCAST_ROLES)
  const [sendEmail, setSendEmail] = useState(true)

  const [group, setGroup] = useState<ClientGroup>('all')
  const [legalForm, setLegalForm] = useState(ALL)
  const [taxForm, setTaxForm] = useState(ALL)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())

  const [preview, setPreview] = useState<Preview | null>(null)
  const [busy, setBusy] = useState<'' | 'check' | 'send' | 'tpl'>('')
  const [openHist, setOpenHist] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/office/broadcast', { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Błąd')
      setMe(d.me)
      setClients(d.clients ?? [])
      setTemplates(d.templates ?? [])
      setHistory(d.history ?? [])
      setMigrationMissing(!!d.migrationMissing)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    load()
  }, [load])

  const visible = useMemo(
    () =>
      clients.filter(c =>
        matchesClient(
          { ...c },
          { group, legalForm: legalForm === ALL ? null : legalForm, taxForm: taxForm === ALL ? null : taxForm, search },
          me,
        ),
      ),
    [clients, group, legalForm, taxForm, search, me],
  )
  const legalForms = useMemo(
    () => [...new Set(clients.map(c => c.legal_form).filter((x): x is string => !!x))],
    [clients],
  )
  const taxForms = useMemo(() => [...new Set(clients.map(c => c.tax_form).filter((x): x is string => !!x))], [clients])
  const peopleFor = (c: Client) => roles.reduce((s, r) => s + (c.people[r] ?? 0), 0)
  const selectedClients = clients.filter(c => selected.has(c.id))
  const withoutPeople = selectedClients.filter(c => !peopleFor(c)).length

  const applyTemplate = (id: string) => {
    const t = templates.find(x => x.id === id)
    if (!t) return
    if ((subject || body) && !confirm('Zastąpić wpisany temat i treść szablonem?')) return
    setTemplateId(id)
    setSubject(t.subject)
    setBody(t.body)
  }
  const currentTpl = templates.find(t => t.id === templateId)

  const saveTemplate = async () => {
    if (!subject.trim() || !body.trim()) return toast.error('Najpierw wpisz temat i treść')
    const own = currentTpl?.own ? currentTpl : null
    const name = prompt('Nazwa szablonu', own?.name ?? subject.slice(0, 80))
    if (!name?.trim()) return
    setBusy('tpl')
    try {
      const r = await fetch('/api/office/broadcast/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: own?.id, name, subject, body }),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Błąd')
      toast.success('Szablon zapisany')
      await load()
      setTemplateId(d.id)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy('')
    }
  }
  const deleteTemplate = async () => {
    if (!currentTpl?.own || !confirm(`Usunąć szablon „${currentTpl.name}”?`)) return
    const r = await fetch(`/api/office/broadcast/templates?id=${currentTpl.id}`, { method: 'DELETE' })
    if (!r.ok) return toast.error('Nie udało się usunąć szablonu')
    setTemplateId('')
    toast.success('Szablon usunięty')
    load()
  }

  const addFiles = (list: FileList | null) => {
    if (!list) return
    const next = [...files, ...Array.from(list)].slice(0, MESSAGE_MAX_FILES)
    const big = next.find(f => f.size > MESSAGE_FILE_MAX_BYTES)
    if (big) return toast.error(`Plik „${big.name}” jest za duży (do 4 MB)`)
    if (next.reduce((n, f) => n + f.size, 0) > MESSAGE_REQUEST_MAX_BYTES)
      return toast.error('Załączniki razem mogą mieć najwyżej ok. 4 MB')
    setFiles(next)
  }

  const form = (dryRun: boolean) => {
    const fd = new FormData()
    fd.set('subject', subject)
    fd.set('body', body)
    fd.set('companyIds', JSON.stringify([...selected]))
    fd.set('roles', JSON.stringify(roles))
    fd.set('sendEmail', String(sendEmail))
    if (dryRun) fd.set('dryRun', 'true')
    else files.forEach(f => fd.append('files', f))
    return fd
  }

  const check = async () => {
    setBusy('check')
    try {
      const r = await fetch('/api/office/broadcast', { method: 'POST', body: form(true) })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Błąd')
      setPreview(d)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  const send = async () => {
    setBusy('send')
    try {
      const r = await fetch('/api/office/broadcast', { method: 'POST', body: form(false) })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Błąd')
      const parts = [`Wysłano do ${d.sent} firm (${d.recipients} osób)`]
      if (sendEmail) parts.push(`e-maile: ${d.emails}`)
      if (d.skippedDuplicate?.length) parts.push(`pominięto ${d.skippedDuplicate.length} (ten temat już był)`)
      if (d.failed?.length) parts.push(`błąd: ${d.failed.join(', ')}`)
      toast.success(parts.join(' · '))
      if (d.emailErrors?.length) toast.warning(`E-maile: ${d.emailErrors[0]}`)
      setPreview(null)
      setSelected(new Set())
      setFiles([])
      setOpenHist(d.broadcastId)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  const openThread = (companyId: string, threadId: string) => {
    const c = userCompanies.find(x => x.id === companyId)
    if (c) setActiveCompany(c)
    router.push(`/messages?rozmowa=${threadId}`)
  }

  const first = selectedClients[0]
  const canCheck = !!subject.trim() && !!body.trim() && selected.size > 0 && roles.length > 0 && !migrationMissing

  if (loading)
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 pt-2 pb-8 sm:px-6">
      <h1 className="flex items-center gap-2 text-2xl font-bold">
        <Megaphone className="h-6 w-6 text-primary" />
        Komunikaty do klientów
        <InfoTip icon="help" label="Co tu widać?">
          Jedna informacja do wielu klientów naraz, np. o zmianie przepisów albo terminie. Każdy klient dostaje ją w
          aplikacji w Wiadomościach jako osobną rozmowę z Tobą (inni klienci jej nie widzą) i – jeśli zaznaczysz –
          e-mailem. Odpowiedź klienta trafia tylko do Ciebie, jak zwykła sprawa klienta.
        </InfoTip>
      </h1>

      {migrationMissing && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          Funkcja czeka na aktualizację bazy danych. Spróbuj za kilka minut.
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">1. Treść komunikatu</CardTitle>
            <CardDescription>Wybierz szablon albo napisz od zera. Zapisane szablony są tylko Twoje.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[220px] flex-1 space-y-1">
                <Label>Szablon</Label>
                <Select value={templateId} onValueChange={applyTemplate}>
                  <SelectTrigger aria-label="Szablon">
                    <SelectValue placeholder="Wybierz szablon…" />
                  </SelectTrigger>
                  <SelectContent>
                    {templates.map(t => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name}
                        {t.own ? ' (mój)' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button variant="outline" onClick={saveTemplate} disabled={busy === 'tpl' || migrationMissing}>
                <Save className="mr-1.5 h-4 w-4" />
                {currentTpl?.own ? 'Zapisz zmiany szablonu' : 'Zapisz jako szablon'}
              </Button>
              {currentTpl?.own && (
                <Button variant="ghost" size="icon" title="Usuń szablon" onClick={deleteTemplate}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
            <div className="space-y-1">
              <Label>Temat</Label>
              <Input aria-label="Temat" value={subject} maxLength={200} onChange={e => setSubject(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Treść</Label>
              <Textarea
                aria-label="Treść"
                rows={14}
                value={body}
                maxLength={10000}
                onChange={e => setBody(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Możesz wstawić <code>{'{{firma}}'}</code> (nazwa firmy klienta) i <code>{'{{nip}}'}</code> – każdy
                klient zobaczy swoje dane.
              </p>
            </div>
            <div className="space-y-2">
              <Label className="flex cursor-pointer items-center gap-1.5 text-sm font-normal text-primary">
                <Paperclip className="h-4 w-4" /> Dodaj załącznik (do {MESSAGE_MAX_FILES} plików, razem do 4 MB)
                <input type="file" multiple className="hidden" onChange={e => addFiles(e.target.files)} />
              </Label>
              {files.map((f, i) => (
                <div key={i} className="flex items-center gap-2 text-sm">
                  <span className="truncate">{f.name}</span>
                  <Button
                    aria-label="Zamknij"
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6"
                    onClick={() => setFiles(files.filter((_, k) => k !== i))}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">2. Do kogo</CardTitle>
            <CardDescription>Zaznacz klientów i osoby w ich firmach.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {CLIENT_GROUPS.map(g => (
                <Button key={g} size="sm" variant={group === g ? 'default' : 'outline'} onClick={() => setGroup(g)}>
                  {CLIENT_GROUP_LABELS[g]}
                </Button>
              ))}
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <Select value={legalForm} onValueChange={setLegalForm}>
                <SelectTrigger>
                  <SelectValue placeholder="Forma prawna" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Każda forma prawna</SelectItem>
                  {legalForms.map(l => (
                    <SelectItem key={l} value={l}>
                      {LEGAL_FORM_LABELS[l as LegalForm] ?? l}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={taxForm} onValueChange={setTaxForm}>
                <SelectTrigger>
                  <SelectValue placeholder="Opodatkowanie" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Każde opodatkowanie</SelectItem>
                  {taxForms.map(t => (
                    <SelectItem key={t} value={t}>
                      {COMPANY_TAX_FORM_LABELS[t as CompanyTaxForm] ?? t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input placeholder="Szukaj firmy lub NIP…" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setSelected(new Set([...selected, ...visible.map(c => c.id)]))}
              >
                Zaznacz widocznych ({visible.length})
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                Odznacz wszystkich
              </Button>
              <span className="ml-auto font-medium">Zaznaczeni: {selected.size}</span>
            </div>
            <div className="max-h-[320px] divide-y overflow-y-auto rounded-md border">
              {visible.map(c => (
                <label key={c.id} className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-muted/50">
                  <Checkbox
                    checked={selected.has(c.id)}
                    onCheckedChange={v => {
                      const n = new Set(selected)
                      if (v) n.add(c.id)
                      else n.delete(c.id)
                      setSelected(n)
                    }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{c.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {c.nip ? `NIP ${c.nip} · ` : ''}
                      {peopleFor(c) ? `${peopleFor(c)} os. w wybranych rolach` : 'brak osób w wybranych rolach'}
                    </span>
                  </span>
                </label>
              ))}
              {!visible.length && (
                <p className="p-4 text-center text-sm text-muted-foreground">Brak klientów w tym widoku.</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Osoby w firmie klienta</Label>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                {BROADCAST_ROLES.map(r => (
                  <label key={r} className="flex items-center gap-1.5 text-sm">
                    <Checkbox
                      checked={roles.includes(r)}
                      onCheckedChange={v => setRoles(v ? [...roles, r] : roles.filter(x => x !== r))}
                    />
                    {BROADCAST_ROLE_LABELS[r]}
                  </label>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={sendEmail} onCheckedChange={v => setSendEmail(!!v)} />
              Wyślij też e-mailem (jeden e-mail na osobę, odpowiedź wraca na Twój adres)
            </label>
            {withoutPeople > 0 && (
              <p className="text-xs text-amber-700 dark:text-amber-300">
                {withoutPeople} z zaznaczonych firm nie ma osób z kontem w wybranych rolach – te firmy zostaną
                pominięte.
              </p>
            )}
            <Button className="w-full" disabled={!canCheck || !!busy} onClick={check}>
              {busy === 'check' ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <Send className="mr-1.5 h-4 w-4" />
              )}
              Sprawdź i wyślij
            </Button>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Wysłane komunikaty</CardTitle>
          <CardDescription>Do kogo poszło, kto odpowiedział. Klik w firmę otwiera rozmowę.</CardDescription>
        </CardHeader>
        <CardContent className="divide-y p-0">
          {!history.length && <p className="p-6 text-center text-sm text-muted-foreground">Jeszcze nic nie wysłano.</p>}
          {history.map(h => {
            const open = openHist === h.id
            const replied = h.targets.filter(t => t.replied).length
            return (
              <div key={h.id}>
                <button
                  className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/50"
                  onClick={() => setOpenHist(open ? null : h.id)}
                >
                  {open ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{h.subject}</span>
                    <span className="block text-xs text-muted-foreground">
                      {dt(h.created_at)} · {h.company_count} firm · {h.recipient_count} osób
                      {h.send_email ? ` · ${h.email_count} e-maili` : ''}
                      {h.skipped_count ? ` · pominięto ${h.skipped_count}` : ''}
                    </span>
                  </span>
                  {replied > 0 && <Badge variant="secondary">odpowiedzi: {replied}</Badge>}
                  {h.status === 'partial' && <Badge variant="outline">częściowo</Badge>}
                  {h.status === 'failed' && <Badge variant="destructive">błąd</Badge>}
                </button>
                {open && (
                  <div className="space-y-1 px-11 pb-4 text-sm">
                    {h.targets.map(t => (
                      <div key={t.company_id} className="flex flex-wrap items-center gap-2">
                        {t.thread_id ? (
                          <button
                            className="text-primary hover:underline"
                            onClick={() => openThread(t.company_id, t.thread_id!)}
                          >
                            {t.name}
                          </button>
                        ) : (
                          <span>{t.name}</span>
                        )}
                        <span className="text-xs text-muted-foreground">{TARGET_LABEL[t.status] ?? t.status}</span>
                        {t.replied && <Badge variant="secondary">jest odpowiedź</Badge>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </CardContent>
      </Card>

      <Dialog open={!!preview} onOpenChange={o => !o && busy !== 'send' && setPreview(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Wysłać komunikat?</DialogTitle>
            <DialogDescription>Sprawdź, do kogo pójdzie. Wysłanego komunikatu nie da się cofnąć.</DialogDescription>
          </DialogHeader>
          {preview && (
            <div className="space-y-3 text-sm">
              <p className="text-base font-medium">
                {preview.companies} firm · {preview.recipients} osób w aplikacji
                {sendEmail ? ` · ${preview.emails} e-maili` : ''}
              </p>
              {!!preview.sample.length && (
                <p className="text-muted-foreground">
                  m.in. {preview.sample.join(', ')}
                  {preview.companies > preview.sample.length ? '…' : ''}
                </p>
              )}
              {!!preview.duplicates.length && (
                <p className="text-amber-700 dark:text-amber-300">
                  Pominięte – ten temat dostały w ostatnich {DUPLICATE_WINDOW_DAYS} dniach:{' '}
                  {preview.duplicates.join(', ')}
                </p>
              )}
              {!!preview.noRecipients.length && (
                <p className="text-amber-700 dark:text-amber-300">
                  Pominięte – brak osób z kontem w wybranych rolach: {preview.noRecipients.join(', ')}
                </p>
              )}
              {preview.demo && <p className="text-muted-foreground">Konto demo: e-maile nie wyjdą naprawdę.</p>}
              {first && (
                <div className="max-h-56 overflow-y-auto rounded-md border bg-muted/40 p-3">
                  <p className="mb-1 text-xs text-muted-foreground">Podgląd dla: {first.name}</p>
                  <p className="font-medium">{fillVars(subject, first)}</p>
                  <p className="mt-1 whitespace-pre-wrap">{fillVars(body, first)}</p>
                  {!!files.length && <p className="mt-2 text-xs">Załączniki: {files.map(f => f.name).join(', ')}</p>}
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={busy === 'send'} onClick={() => setPreview(null)}>
              Wróć
            </Button>
            <Button disabled={busy === 'send' || !preview?.companies} onClick={send}>
              {busy === 'send' ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <Send className="mr-1.5 h-4 w-4" />
              )}
              Wyślij do {preview?.companies ?? 0} firm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
