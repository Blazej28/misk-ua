'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Globe2, Loader2, Lock, MapPin, ShieldCheck, UserCheck, Users, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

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
  const load = useCallback(async () => {
    const res = await fetch('/api/konto-prywatne/ksiegowe', { cache: 'no-store' })
    if (res.ok) setData(await res.json())
  }, [])
  useEffect(() => {
    load()
  }, [load])
  return { data, load }
}

/** Klienci, którzy dali mi (księgowej) dostęp do swojego konta prywatnego. */
export function AdvisorClients({ clients }: { clients: Client[] }) {
  if (!clients.length) return null
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base"><Users className="h-4 w-4" /> Klienci, którzy dali Ci dostęp do PIT</CardTitle>
        <CardDescription>Widzisz tylko ich prywatne dokumenty i zeznania. Właściciel może cofnąć dostęp w każdej chwili.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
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

export function AccountantAccess({ isSuperAdmin }: { isSuperAdmin?: boolean }) {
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
      toast.success(r.already ? 'Ta księgowa ma już dostęp' : r.mailed ? `${ok} Wysłaliśmy jej e-mail z zaproszeniem.` : ok)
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
    <div className="space-y-4">
      <AdvisorClients clients={data.clients} />

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base"><ShieldCheck className="h-4 w-4" /> Kto ma dostęp do Twojego PIT</CardTitle>
          <CardDescription className="flex items-start gap-1.5"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Domyślnie nikt. Księgowa, której dasz dostęp, widzi tylko Twoje prywatne dokumenty i zeznania (nie widzi rozmów z MiSKĄ ani konta firmowego). Możesz cofnąć dostęp jednym kliknięciem.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {!active.length && <p className="text-sm text-muted-foreground">Nikt nie ma dostępu do Twojego konta prywatnego.</p>}
          {active.map(g => (
            <div key={g.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2 text-sm">
              <span><UserCheck className="mr-1.5 inline h-4 w-4 text-primary" /><strong>{g.advisor_name || g.advisor_email}</strong>{g.advisor_name && <span className="text-muted-foreground"> · {g.advisor_email}</span>} <span className="text-xs text-muted-foreground">od {date(g.created_at)}</span></span>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => confirm('Cofnąć dostęp tej księgowej?') && run({ action: 'revoke', id: g.id }, 'Dostęp cofnięty.')}>
                <X className="mr-1 h-3.5 w-3.5" /> Cofnij dostęp
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Masz swoją księgową?</CardTitle>
            <CardDescription>Podaj jej e-mail. Wyślemy zaproszenie, a po zalogowaniu na ten adres zobaczy Twoje rozliczenie.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1"><Label className="text-xs">E-mail księgowej</Label><Input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="ksiegowa@biuro.pl" /></div>
            <div className="space-y-1"><Label className="text-xs">Imię i nazwisko (opcjonalnie)</Label><Input value={name} onChange={e => setName(e.target.value)} /></div>
            <Button disabled={busy || !email.trim()} onClick={async () => { if (await run({ action: 'grant', email, name }, 'Dostęp nadany.')) { setEmail(''); setName('') } }}>
              Daj dostęp
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Nie masz księgowej? Wybierz jedną z naszych</CardTitle>
            <CardDescription>Współpracujące z nami księgowe. Większość pracuje online, ale możesz wybrać kogoś ze swojego miasta.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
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
              <div key={a.id} className="space-y-1 rounded border p-3 text-sm">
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

      {isSuperAdmin && <AdvisorsAdmin list={data.admin ?? []} onSaved={load} />}
    </div>
  )
}

/** Superadmin: dodawanie i edycja naszych księgowych na liście. */
function AdvisorsAdmin({ list, onSaved }: { list: Advisor[]; onSaved: () => void }) {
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
    <Card className="border-dashed">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Lista naszych księgowych (widzi tylko superadmin)</CardTitle>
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
