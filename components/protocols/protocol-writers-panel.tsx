'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, FolderKanban, Pencil, Loader2, RefreshCw, UserMinus, UserPlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { api } from '@/lib/http/client'
import { BuyerSearch } from '@/components/invoicing/buyer-search'

interface Writer {
  id: string
  name: string
  email: string | null
  defaults: Record<string, string>
  status: 'invited' | 'active'
  invite_url: string | null
  users: { email: string; name: string } | null
  project_ids: string[]
}
interface Project {
  id: string
  name: string
  buyer_name: string | null
  status: string
}
interface Request {
  id: string
  writer_id: string
  project_name: string
  note: string | null
  created_at: string
}

const EMPTY_FORM = {
  name: '',
  email: '',
  client_name: '',
  client_nip: '',
  client_address: '',
  client_representative: '',
  site: '',
  contract_number: '',
  sole_writer: '',
  show_invoices: '',
}

/** Lista projektów firmy do zaznaczenia (do których protokolant może sporządzać protokoły). */
function ProjectChecklist({
  projects,
  value,
  onChange,
}: {
  projects: Project[]
  value: string[]
  onChange: (ids: string[]) => void
}) {
  if (!projects.length)
    return (
      <p className="text-sm text-muted-foreground">
        Firma nie ma jeszcze projektów. Protokolant wpisze budowę ręcznie.
      </p>
    )
  return (
    <div className="max-h-56 space-y-1 overflow-y-auto rounded-md border p-2">
      {projects.map(p => (
        <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-muted">
          <input
            type="checkbox"
            className="h-4 w-4"
            checked={value.includes(p.id)}
            onChange={e => onChange(e.target.checked ? [...value, p.id] : value.filter(x => x !== p.id))}
          />
          <span className="min-w-0 flex-1 truncate">
            {p.name}
            {p.buyer_name ? <span className="text-muted-foreground"> · {p.buyer_name}</span> : null}
          </span>
          {p.status !== 'active' && <span className="text-xs text-muted-foreground">zakończony</span>}
        </label>
      ))}
    </div>
  )
}

const sameName = (a: string, b: string) => {
  const n = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9ąćęłńóśźż]+/g, ' ')
      .trim()
  return !!n(a) && !!n(b) && (n(a).startsWith(n(b)) || n(b).startsWith(n(a)))
}

/** Gotowa wiadomość do protokolanta z linkiem zaproszenia. */
export const inviteMessage = (name: string, url: string, client?: string) =>
  `Добрий день${name.trim() ? `, ${name.trim().split(/\s+/)[0]}` : ''}!

Від сьогодні прошу надсилати акти/протоколи приймання робіт через наш застосунок MiSK замість e-mail.${client ? ` Протоколи для ${client.trim()} заповнюються там у готовому шаблоні.` : ''}

1. Відкрийте посилання: ${url}
2. Створіть обліковий запис (або увійдіть) з e-mail, на який прийшло запрошення.
3. Натисніть «Новий протокол», виберіть об’єкт (або «Додати проєкт», якщо його немає), впишіть роботи й обсяги, а потім «Надіслати на затвердження».

Наступні протоколи можна починати з попереднього («Почати з»), щоб не переписувати дані.

Дякую, з повагою`

const copy = async (url: string) => {
  await navigator.clipboard.writeText(url).catch(() => undefined)
  toast.success('Skopiowano link zaproszenia', { description: url })
}

/** Protokolanci firmy: zaproszenie linkiem, nowy link, odebranie dostępu. */
export function ProtocolWritersPanel({ companyId, companyName }: { companyId: string; companyName?: string | null }) {
  const [writers, setWriters] = useState<Writer[] | null>(null)
  const [projects, setProjects] = useState<Project[]>([])
  const [requests, setRequests] = useState<Request[]>([])
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState(EMPTY_FORM)
  const [formProjects, setFormProjects] = useState<string[]>([])
  const [editing, setEditing] = useState<{ writer: Writer; ids: string[] } | null>(null)
  const [pick, setPick] = useState<Record<string, string>>({})
  // Po utworzeniu linku: gotowa wiadomość do wysłania protokolantowi
  const [sent, setSent] = useState<{ name: string; url: string; text: string } | null>(null)
  // „Dane” przy protokolancie: to samo okno co zaproszenie, zapis zmian (bez nowego linku)
  const [editWriter, setEditWriter] = useState<Writer | null>(null)
  const openEdit = (w: Writer) => {
    setEditWriter(w)
    setForm({ ...EMPTY_FORM, ...w.defaults, name: w.name, email: w.users?.email ?? w.email ?? '' })
    setOpen(true)
  }
  const saveWriter = async () => {
    if (!editWriter) return
    setBusy(true)
    try {
      const { name, email: _e, ...defaults } = form
      await api(`/api/invoicing/protocol-writers/${editWriter.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name, defaults }),
      })
      toast.success('Zapisano dane protokolanta')
      setOpen(false)
      setEditWriter(null)
      setForm(EMPTY_FORM)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const load = useCallback(() => {
    api<{ writers: Writer[]; projects: Project[]; requests: Request[] }>(
      `/api/invoicing/protocol-writers?company_id=${companyId}`,
    )
      .then(r => {
        setWriters(r.writers)
        setProjects(r.projects ?? [])
        setRequests(r.requests ?? [])
      })
      .catch(e => {
        toast.error((e as Error).message)
        setWriters([])
      })
  }, [companyId])
  const projectName = (id: string) => projects.find(p => p.id === id)?.name ?? ''

  const saveProjects = async () => {
    if (!editing) return
    setBusy(true)
    try {
      await api(`/api/invoicing/protocol-writers/${editing.writer.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ project_ids: editing.ids }),
      })
      toast.success('Zapisano projekty protokolanta')
      setEditing(null)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const decide = async (r: Request, body: Record<string, unknown>) => {
    try {
      await api(`/api/invoicing/protocol-writers/requests/${r.id}`, { method: 'POST', body: JSON.stringify(body) })
      toast.success(body.decision === 'reject' ? 'Prośba odrzucona' : 'Dostęp do projektu przyznany')
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  useEffect(load, [load])

  const invite = async () => {
    setBusy(true)
    try {
      const { name, email, ...rest } = form
      // Przedstawiciel zleceniodawcy na protokole to zwykle sam protokolant
      const defaults = { ...rest, client_representative: rest.client_representative.trim() || name.trim() }
      const r = await api<{ invite_url: string }>('/api/invoicing/protocol-writers', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, name, email, defaults, project_ids: formProjects }),
      })
      await copy(r.invite_url)
      setSent({
        name: form.name.trim(),
        url: r.invite_url,
        text: inviteMessage(form.name, r.invite_url, form.client_name),
      })
      setOpen(false)
      setForm(EMPTY_FORM)
      setFormProjects([])
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const newLink = async (w: Writer) => {
    try {
      const r = await api<{ invite_url: string }>(`/api/invoicing/protocol-writers/${w.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action: 'new_link' }),
      })
      await copy(r.invite_url)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const revoke = async (w: Writer) => {
    if (
      !window.confirm(
        `Odebrać dostęp osobie ${w.name}? Jej protokoły zostaną w firmie, ale nie będzie mogła ich już oglądać ani wystawiać nowych.`,
      )
    )
      return
    try {
      await api(`/api/invoicing/protocol-writers/${w.id}`, { method: 'DELETE' })
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  // autoComplete="off": przeglądarka nie podstawia tu danych właściciela (np. nazwy własnej firmy jako zleceniodawcy)
  const f = (k: keyof typeof form, label: string, placeholder?: string, className?: string) => (
    <div className={`space-y-1.5 ${className ?? ''}`}>
      <Label>{label}</Label>
      <Input
        aria-label={label}
        value={form[k]}
        placeholder={placeholder}
        autoComplete="off"
        name={`pw-${k}`}
        onChange={e => setForm({ ...form, [k]: e.target.value })}
      />
    </div>
  )

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="text-base">Protokolanci</CardTitle>
          <CardDescription>
            Osoba z linkiem zakłada konto (albo loguje się swoim) i widzi tylko formularz protokołu, swoje protokoły i
            faktury do nich. Nie widzi żadnych innych danych firmy.
          </CardDescription>
        </div>
        <Button onClick={() => setOpen(true)}>
          <UserPlus className="mr-1.5 h-4 w-4" /> Zaproś protokolanta
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {requests.length > 0 && (
          <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/30">
            <div className="text-sm font-semibold">Prośby o dostęp do projektu</div>
            {requests.map(r => {
              const w = writers?.find(x => x.id === r.writer_id)
              const chosen = pick[r.id] ?? ''
              return (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center gap-2 border-t pt-2 text-sm first:border-t-0 first:pt-0"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-medium">{w?.name ?? 'Protokolant'}</span> prosi o projekt{' '}
                    <span className="font-medium">„{r.project_name}”</span>
                    {r.note && <div className="text-xs text-muted-foreground">{r.note}</div>}
                  </div>
                  <select
                    className="h-8 max-w-[14rem] rounded-md border border-input bg-background px-2 text-sm"
                    value={chosen}
                    onChange={e => setPick({ ...pick, [r.id]: e.target.value })}
                  >
                    <option value="">Załóż nowy projekt „{r.project_name}”</option>
                    {projects.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <Button
                    size="sm"
                    onClick={() =>
                      decide(
                        r,
                        chosen ? { decision: 'approve', project_id: chosen } : { decision: 'approve', create: true },
                      )
                    }
                  >
                    <Check className="mr-1 h-4 w-4" /> Przyznaj
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => decide(r, { decision: 'reject' })} title="Odrzuć">
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              )
            })}
          </div>
        )}
        {!writers ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : !writers.length ? (
          <p className="text-sm text-muted-foreground">Nie ma jeszcze protokolantów.</p>
        ) : (
          <ul className="divide-y">
            {writers.map(w => (
              <li key={w.id} className="flex flex-wrap items-center gap-2 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{w.name}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {w.users?.email ?? w.email ?? ''}
                    {w.defaults?.client_name ? ` · ${w.defaults.client_name}` : ''}
                  </div>
                  {w.defaults?.sole_writer === '1' && (
                    <Badge variant="secondary" className="mt-1 font-normal">
                      Jedyny protokolant tego zleceniodawcy
                    </Badge>
                  )}
                  {w.defaults?.show_invoices && (
                    <Badge variant="secondary" className="ml-1 mt-1 font-normal">
                      {w.defaults.show_invoices === 'all'
                        ? 'Widzi wszystkie faktury'
                        : 'Widzi faktury swoich projektów'}
                    </Badge>
                  )}
                  <div className="mt-1 flex flex-wrap gap-1">
                    {w.project_ids.length ? (
                      w.project_ids.map(id => (
                        <Badge key={id} variant="outline" className="font-normal">
                          {projectName(id)}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        Bez przypisanych projektów (budowę wpisuje ręcznie)
                      </span>
                    )}
                  </div>
                </div>
                {w.status === 'active' ? <Badge>Aktywny</Badge> : <Badge variant="secondary">Zaproszony</Badge>}
                {w.status === 'invited' && w.invite_url && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setSent({
                        name: w.name,
                        url: w.invite_url!,
                        text: inviteMessage(w.name, w.invite_url!, w.defaults?.client_name),
                      })
                    }
                  >
                    <Copy className="mr-1 h-4 w-4" /> Link i wiadomość
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={() => openEdit(w)}>
                  <Pencil className="mr-1 h-4 w-4" /> Dane
                </Button>
                {w.status === 'invited' && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => newLink(w)}
                    title="Nowy link (stary przestanie działać)"
                  >
                    <RefreshCw className="h-4 w-4" />
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={() => setEditing({ writer: w, ids: w.project_ids })}>
                  <FolderKanban className="mr-1 h-4 w-4" /> Projekty
                </Button>
                <Button variant="ghost" size="sm" onClick={() => revoke(w)} title="Odbierz dostęp">
                  <UserMinus className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      <Dialog
        open={open}
        onOpenChange={v => {
          setOpen(v)
          if (!v && editWriter) {
            setEditWriter(null)
            setForm(EMPTY_FORM)
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editWriter ? `Dane protokolanta · ${editWriter.name}` : 'Zaproś protokolanta'}</DialogTitle>
            <DialogDescription>
              Protokolant to osoba (np. z biura Twojego zleceniodawcy), która wypełnia protokoły odbioru w aplikacji. Ty
              je zatwierdzasz i robisz z nich faktury. Dostaniesz link do wysłania tej osobie (SMS, e-mail, WhatsApp).
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[65vh] space-y-4 overflow-y-auto pr-1">
            <section className="space-y-3 rounded-lg border p-3">
              <div>
                <div className="text-sm font-semibold">1. Osoba – protokolant</div>
                <p className="text-xs text-muted-foreground">Kto będzie wypełniał protokoły.</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {f('name', 'Imię i nazwisko', 'np. Anna Nowak')}
                {editWriter ? (
                  <div className="space-y-1.5">
                    <Label>Jej / jego e-mail</Label>
                    <Input aria-label="Jej / jego e-mail" value={form.email} disabled />
                  </div>
                ) : (
                  f('email', 'Jej / jego e-mail', 'np. anna.nowak@firma.pl')
                )}
              </div>
              <p className="text-xs text-muted-foreground">Na ten e-mail osoba zaloguje się i zobaczy zaproszenie.</p>
            </section>
            <section className="space-y-3 rounded-lg border p-3">
              <div>
                <div className="text-sm font-semibold">2. Zleceniodawca – firma, dla której wystawisz fakturę</div>
                <p className="text-xs text-muted-foreground">
                  Firma, w imieniu której protokolant podpisuje protokoły (nabywca faktury). To nie jest Twoja firma.
                  Protokolant zobaczy tylko projekty tego zleceniodawcy i będzie mógł dodać nowe.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label>Wybierz z kontrahentów (wypełni nazwę, NIP i adres)</Label>
                <BuyerSearch
                  companyId={companyId}
                  onPick={b =>
                    setForm(prev => ({
                      ...prev,
                      client_name: b.name,
                      client_nip: b.nip ?? '',
                      client_address: [b.address, [b.postal_code, b.city].filter(Boolean).join(' ')]
                        .filter(Boolean)
                        .join(', '),
                    }))
                  }
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {f('client_name', 'Nazwa zleceniodawcy', 'np. Przykład Usługi Budowlane', 'sm:col-span-2')}
                {f('client_nip', 'NIP zleceniodawcy', '10 cyfr')}
                {f('contract_number', 'Umowa nr (opcjonalnie)')}
                {f('client_address', 'Adres zleceniodawcy', undefined, 'sm:col-span-2')}
                {f(
                  'client_representative',
                  'Przedstawiciel zleceniodawcy na protokole',
                  'zwykle ta sama osoba co protokolant',
                  'sm:col-span-2',
                )}
              </div>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4"
                  checked={form.sole_writer === '1'}
                  disabled={!form.client_nip.trim()}
                  onChange={e => setForm(prev => ({ ...prev, sole_writer: e.target.checked ? '1' : '' }))}
                />
                <span>
                  Jedyny protokolant tego zleceniodawcy
                  <span className="block text-xs text-muted-foreground">
                    Wszystkie protokoły tego zleceniodawcy (także stare, przeniesione z Moich dokumentów) trafią
                    automatycznie do tej osoby. Nowe projekty z tym NIP-em widzi od razu. Wymaga NIP-u zleceniodawcy.
                  </span>
                </span>
              </label>
              <div className="space-y-1.5">
                <Label htmlFor="writer-invoices">Wystawione faktury</Label>
                <select
                  id="writer-invoices"
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={form.show_invoices}
                  disabled={!form.client_nip.trim()}
                  onChange={e => setForm(prev => ({ ...prev, show_invoices: e.target.value }))}
                >
                  <option value="">Tylko faktury do protokołów, które widzi</option>
                  <option value="projects">Także wcześniejsze, z przypisanych mu projektów</option>
                  <option value="all">Wszystkie faktury tego zleceniodawcy</option>
                </select>
                <p className="text-xs text-muted-foreground">
                  Zawsze tylko faktury z NIP-em zleceniodawcy z punktu 2 (także pobrane z KSeF). Na podstawie faktury
                  protokolant może zacząć nowy protokół. Projekty przypisujesz przyciskiem „Projekty” przy osobie.
                </p>
              </div>
              {companyName && form.client_name && sameName(form.client_name, companyName) && (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  To nazwa Twojej firmy. Zleceniodawca to firma, dla której wystawiasz fakturę – popraw nazwę.
                </p>
              )}
            </section>
            {!editWriter && (
              <div className="space-y-1.5">
                <Label>3. Projekty, do których może sporządzać protokoły (opcjonalnie)</Label>
                <ProjectChecklist projects={projects} value={formProjects} onChange={setFormProjects} />
                <p className="text-xs text-muted-foreground">
                  Projekty z NIP-em zleceniodawcy z punktu 2 protokolant widzi i tak. Zaznacz tu tylko projekty innych
                  zleceniodawców, jeśli też ma do nich pisać.
                </p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button
              disabled={busy || !form.name.trim() || (!!companyName && sameName(form.client_name, companyName))}
              onClick={editWriter ? saveWriter : invite}
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{' '}
              {editWriter ? 'Zapisz' : 'Utwórz link i skopiuj'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!sent} onOpenChange={v => !v && setSent(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Wyślij zaproszenie · {sent?.name}</DialogTitle>
            <DialogDescription>
              Link jest już skopiowany. Możesz też skopiować gotową wiadomość i wysłać ją e-mailem, SMS-em albo na
              WhatsAppie.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            rows={9}
            value={sent?.text ?? ''}
            onChange={e => sent && setSent({ ...sent, text: e.target.value })}
          />
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => sent && copy(sent.url)}>
              <Copy className="mr-1 h-4 w-4" /> Kopiuj sam link
            </Button>
            <Button
              onClick={async () => {
                if (!sent) return
                await navigator.clipboard.writeText(sent.text).catch(() => undefined)
                toast.success('Skopiowano wiadomość do protokolanta')
              }}
            >
              <Copy className="mr-1 h-4 w-4" /> Kopiuj wiadomość
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!editing} onOpenChange={v => !v && setEditing(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Projekty · {editing?.writer.name}</DialogTitle>
            <DialogDescription>
              Protokolant zobaczy tylko zaznaczone projekty i tylko do nich sporządzi protokół.
            </DialogDescription>
          </DialogHeader>
          {editing && (
            <ProjectChecklist
              projects={projects}
              value={editing.ids}
              onChange={ids => setEditing({ ...editing, ids })}
            />
          )}
          <DialogFooter>
            <Button disabled={busy} onClick={saveProjects}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
