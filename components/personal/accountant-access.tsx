'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Copy, Globe2, Loader2, Lock, MapPin, MessageSquare, ShieldCheck, UserCheck, Users, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { InfoTip } from '@/components/personal/info-tip'

interface Grant { id: string; advisor_email: string; advisor_name: string | null; advisor_id: string | null; status: string; created_at: string; revoked_at: string | null }
interface Advisor { id: string; name: string; city: string | null; online: boolean; bio: string | null; email?: string; active?: boolean }
interface Client { owner: string; name: string; since: string }
interface Data { ready: boolean; grants: Grant[]; advisors: Advisor[]; clients: Client[]; admin?: Advisor[] }

const selectCls = 'h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'
const date = (s: string) => new Date(s).toLocaleDateString('pl-PL')

async function call(payload: Record<string, unknown>) {
  const res = await fetch('/api/konto-prywatne/ksiegowe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || 'Nie udało się')
  return json
}

export function useAccountantData() {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/konto-prywatne/ksiegowe', { cache: 'no-store' })
      const body = await res.json().catch(() => null)
      if (res.ok && body) {
        setData(body)
        setError(null)
      } else setError(body?.error || 'Nie udało się wczytać listy księgowych.')
    } catch {
      setError('Nie udało się wczytać listy księgowych.')
    }
  }, [])
  useEffect(() => {
    load()
  }, [load])
  return { data, load, error }
}

/** Klienci, którzy dali mi (księgowej) dostęp do swojego konta prywatnego. */
export function AdvisorClients({ clients }: { clients: Client[] }) {
  if (!clients.length) return null
  return (
    <Card>
      <CardHeader className="p-3 pb-1.5">
        <CardTitle className="flex items-center gap-2 text-sm"><Users className="h-4 w-4" /> Klienci, którzy dali Ci dostęp do PIT <InfoTip>Widzisz tylko ich prywatne dokumenty i zeznania. Właściciel może cofnąć dostęp w każdej chwili.</InfoTip></CardTitle>
      </CardHeader>
      <CardContent className="space-y-1.5 p-3 pt-0">
        {clients.map(c => (
          <div key={c.owner} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2 text-sm">
            <span><UserCheck className="mr-1.5 inline h-4 w-4 text-primary" /><strong>{c.name}</strong> <span className="text-xs text-muted-foreground">od {date(c.since)}</span></span>
            <Button asChild size="sm"><Link href={`/prywatne?klient=${encodeURIComponent(c.owner)}`}>Otwórz rozliczenie</Link></Button>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

export function AccountantAccess() {
  const { data, load } = useAccountantData()
  const [busy, setBusy] = useState(false)
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [city, setCity] = useState('')
  const [onlineOnly, setOnlineOnly] = useState(false)

  const active = (data?.grants ?? []).filter(g => g.status === 'active')
  const cities = useMemo(() => Array.from(new Set((data?.advisors ?? []).map(a => a.city).filter(Boolean) as string[])).sort((a, b) => a.localeCompare(b, 'pl')), [data])
  const advisors = (data?.advisors ?? []).filter(a => (!city || a.city === city) && (!onlineOnly || a.online))
  const grantedIds = new Set(active.map(g => g.advisor_id).filter(Boolean))

  const run = async (payload: Record<string, unknown>, ok: string) => {
    setBusy(true)
    try {
      const r = await call(payload)
      if (r.already) toast.success('Ta księgowa ma już dostęp')
      else if (r.mailed) toast.success(`${ok ? `${ok} ` : ''}Zaproszenie wysłane e-mailem${r.from ? ` z adresu ${r.from}` : ''}. Jeśli nie dotrze, niech sprawdzi spam.`)
      else if ('mailed' in r) toast.warning(`${ok ? `${ok} ` : ''}E-maila nie udało się wysłać (${r.mail_error}). Przekaż księgowej link: ${r.link}`, { duration: 15000 })
      else toast.success(ok)
      await load()
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setBusy(false)
    }
  }

  if (!data) return <div className="flex h-40 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
  if (!data.ready) return <p className="text-sm text-muted-foreground">Dostęp dla księgowej włączy się za chwilę (trwa aktualizacja bazy).</p>

  return (
    <div className="space-y-3">
      <AdvisorClients clients={data.clients} />

      <Card>
        <CardHeader className="p-3 pb-1.5">
          <CardTitle className="flex items-center gap-2 text-sm"><ShieldCheck className="h-4 w-4" /> Kto ma dostęp do Twojego PIT <InfoTip><Lock className="mr-1 inline h-3 w-3" />Domyślnie nikt. Księgowa, której dasz dostęp, widzi tylko Twoje prywatne dokumenty i zeznania (nie widzi rozmów z MiSKĄ ani konta firmowego). Możesz cofnąć dostęp jednym kliknięciem.</InfoTip></CardTitle>
        </CardHeader>
        <CardContent className="space-y-1.5 p-3 pt-0">
          {!active.length && <p className="text-sm text-muted-foreground">Nikt nie ma dostępu do Twojego konta prywatnego.</p>}
          {active.map(g => (
            <div key={g.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2 text-sm">
              <span className="min-w-0"><UserCheck className="mr-1.5 inline h-4 w-4 text-primary" /><strong>{g.advisor_name || g.advisor_email}</strong>{g.advisor_name && <span className="text-muted-foreground"> · {g.advisor_email}</span>} <span className="text-xs text-muted-foreground">od {date(g.created_at)}</span></span>
              <span className="flex shrink-0 flex-wrap items-center gap-1">
              <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={busy} onClick={() => run({ action: 'resend', id: g.id }, '')}>Wyślij e-mail ponownie</Button>
              <SmsInvite grantId={g.id} />
              <Button size="sm" variant="outline" className="h-7 shrink-0 border-red-300 text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950" disabled={busy} onClick={() => confirm('Cofnąć dostęp tej księgowej?') && run({ action: 'revoke', id: g.id }, 'Dostęp cofnięty.')}>
                <X className="mr-1 h-3.5 w-3.5" /> Cofnij dostęp
              </Button>
              </span>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card>
          <CardHeader className="p-3 pb-1.5">
            <CardTitle className="flex items-center gap-2 text-sm">Masz swoją księgową? <InfoTip>Podaj jej e-mail. Wyślemy zaproszenie, a po zalogowaniu na ten adres zobaczy Twoje rozliczenie.</InfoTip></CardTitle>
          </CardHeader>
          <CardContent className="grid items-end gap-2 p-3 pt-0 sm:grid-cols-[1fr_1fr_auto]">
            <div className="space-y-1"><Label className="text-xs">E-mail księgowej</Label><Input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="ksiegowa@biuro.pl" /></div>
            <div className="space-y-1"><Label className="text-xs">Imię i nazwisko (opcjonalnie)</Label><Input value={name} onChange={e => setName(e.target.value)} /></div>
            <Button disabled={busy || !email.trim()} onClick={async () => { if (await run({ action: 'grant', email, name }, 'Dostęp nadany.')) { setEmail(''); setName('') } }}>
              Daj dostęp
            </Button>
            <p className="text-[11px] text-muted-foreground sm:col-span-3">„Daj dostęp” wysyła księgowej zaproszenie e-mailem. Po zalogowaniu na ten adres zobaczy Twoje prywatne zeznania i dokumenty (bez rozmów z MiSKĄ i konta firmowego) i może przygotować rozliczenie. Link możesz też wysłać SMS-em albo przez WhatsApp (przycisk „SMS / WhatsApp” przy dostępie). Dostęp cofasz przyciskiem „Cofnij dostęp”.</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-3 pb-1.5">
            <CardTitle className="flex items-center gap-2 text-sm">Nie masz księgowej? Wybierz jedną z naszych <InfoTip>Współpracujące z nami księgowe. Większość pracuje online, ale możesz wybrać kogoś ze swojego miasta.</InfoTip></CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 p-3 pt-0">
            <div className="flex flex-wrap items-center gap-3">
              <select className={selectCls} value={city} onChange={e => setCity(e.target.value)}>
                <option value="">Wszystkie miasta</option>
                {cities.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
              <label className="flex items-center gap-2 text-sm"><Switch checked={onlineOnly} onCheckedChange={setOnlineOnly} /> Tylko online</label>
            </div>
            {!data.advisors.length && <p className="text-sm text-muted-foreground">Lista naszych księgowych pojawi się wkrótce.</p>}
            {data.advisors.length > 0 && !advisors.length && <p className="text-sm text-muted-foreground">Brak księgowych dla tego wyboru.</p>}
            {advisors.map(a => (
              <div key={a.id} className="space-y-1 rounded border p-2 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong>{a.name}</strong>
                  <div className="flex flex-wrap gap-1">
                    {a.city && <Badge variant="outline"><MapPin className="mr-1 h-3 w-3" />{a.city}</Badge>}
                    {a.online && <Badge variant="secondary"><Globe2 className="mr-1 h-3 w-3" />online</Badge>}
                  </div>
                </div>
                {a.bio && <p className="text-xs text-muted-foreground">{a.bio}</p>}
                {grantedIds.has(a.id)
                  ? <p className="text-xs text-primary">Ma dostęp do Twojego PIT</p>
                  : <Button size="sm" variant="outline" disabled={busy} onClick={() => confirm(`Dać dostęp do Twojego PIT: ${a.name}?`) && run({ action: 'grant', advisor_id: a.id }, 'Dostęp nadany.')}>Wybierz i daj dostęp</Button>}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

    </div>
  )
}

/** Superadmin: dodawanie i edycja naszych księgowych na liście. */
export function AdvisorsAdmin({ list, onSaved }: { list: Advisor[]; onSaved: () => void }) {
  const empty = { id: '', name: '', email: '', city: '', online: true, bio: '', active: true }
  const [f, setF] = useState(empty)
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      await call({ action: 'advisor_save', ...f, id: f.id || undefined })
      toast.success('Zapisano')
      setF(empty)
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Nasze księgowe dla kont prywatnych</CardTitle>
        <CardDescription>Klienci widzą imię, miasto, opis i oznaczenie online. E-mail służy do nadania dostępu i nie jest pokazywany.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-2">
          <Input placeholder="Imię i nazwisko" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} />
          <Input placeholder="E-mail (konto w aplikacji)" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} />
          <Input placeholder="Miasto" value={f.city} onChange={e => setF({ ...f, city: e.target.value })} />
          <Input placeholder="Krótki opis (np. PIT-28, najem, giełda)" value={f.bio} onChange={e => setF({ ...f, bio: e.target.value })} />
          <label className="flex items-center gap-2 text-sm"><Switch checked={f.online} onCheckedChange={v => setF({ ...f, online: v })} /> Pracuje online</label>
          <label className="flex items-center gap-2 text-sm"><Switch checked={f.active} onCheckedChange={v => setF({ ...f, active: v })} /> Widoczna na liście</label>
        </div>
        <div className="flex gap-2">
          <Button size="sm" disabled={busy} onClick={save}>{f.id ? 'Zapisz zmiany' : 'Dodaj księgową'}</Button>
          {f.id && <Button size="sm" variant="ghost" onClick={() => setF(empty)}>Anuluj</Button>}
        </div>
        {list.map(a => (
          <button key={a.id} type="button" className="flex w-full flex-wrap items-center justify-between gap-2 rounded border p-2 text-left text-sm hover:border-primary"
            onClick={() => setF({ id: a.id, name: a.name, email: a.email ?? '', city: a.city ?? '', online: a.online, bio: a.bio ?? '', active: a.active !== false })}>
            <span><strong>{a.name}</strong> · {a.email} · {a.city ?? 'bez miasta'}{a.online ? ' · online' : ''}</span>
            {a.active === false && <Badge variant="outline">ukryta</Badge>}
          </button>
        ))}
      </CardContent>
    </Card>
  )
}

/** Zaproszenie SMS-em: przez Twilio, gdy jest skonfigurowane, a w przeciwnym razie otwiera SMS w telefonie z gotową treścią. */
function SmsInvite({ grantId }: { grantId: string }) {
  const [open, setOpen] = useState(false)
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const get = async () => {
    setBusy(true)
    try {
      return (await call({ action: 'sms', id: grantId, phone })) as { sent: boolean; error?: string | null; text: string; phone: string | null }
    } catch (e) {
      toast.error((e as Error).message)
      return null
    } finally {
      setBusy(false)
    }
  }
  const sms = async () => {
    const r = await get()
    if (!r) return
    if (r.sent) {
      toast.success(`SMS wysłany na ${r.phone}.`)
      setOpen(false)
      return
    }
    // iOS i Android rozumieją „?body=” i „?&body=”; ten drugi zapis działa w obu.
    window.location.href = `sms:${r.phone ?? ''}?&body=${encodeURIComponent(r.text)}`
    setOpen(false)
  }
  const whatsapp = async () => {
    // Okno otwieramy od razu po kliknięciu, inaczej przeglądarka może je zablokować.
    const w = window.open('', '_blank')
    const r = await get()
    if (!r) return w?.close()
    const num = (r.phone ?? '').replace(/\D/g, '')
    const url = `https://wa.me/${num}?text=${encodeURIComponent(r.text)}`
    if (w) w.location.href = url
    else window.location.href = url
    setOpen(false)
  }
  const copy = async () => {
    const r = await get()
    if (!r) return
    try {
      await navigator.clipboard.writeText(r.text)
      toast.success('Skopiowane. Wklej w SMS-ie albo komunikatorze.')
    } catch {
      toast.message(r.text, { duration: 20000 })
    }
  }
  if (!open) return <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setOpen(true)}><MessageSquare className="mr-1 h-3.5 w-3.5" /> SMS / WhatsApp</Button>
  return (
    <span className="flex items-center gap-1">
      <Input className="h-7 w-36 text-xs" type="tel" inputMode="tel" placeholder="Telefon (opcjonalnie)" value={phone} onChange={e => setPhone(e.target.value)} />
      <Button size="sm" className="h-7 text-xs" disabled={busy} onClick={sms}>Wyślij SMS</Button>
      <Button size="sm" variant="outline" className="h-7 border-emerald-300 text-xs text-emerald-700 dark:border-emerald-800 dark:text-emerald-400" disabled={busy} onClick={whatsapp}>WhatsApp</Button>
      <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy} onClick={copy}><Copy className="mr-1 h-3.5 w-3.5" /> Kopiuj</Button>
      <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setOpen(false)} title="Zamknij"><X className="h-3.5 w-3.5" /></Button>
    </span>
  )
}
