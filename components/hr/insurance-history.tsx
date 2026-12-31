'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Copy, FileUp, Loader2, Plus, Send, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  SENIORITY_DOCUMENTS,
  SENIORITY_KINDS,
  SENIORITY_PRIVATE_FROM,
  SENIORITY_PROOF_MONTHS,
  toYmd,
  ymdLabel,
} from '@/lib/hr/seniority'

interface Period {
  id?: string
  date_from: string
  date_to: string | null
  payer: string | null
  source?: string
  kind?: string | null
  document?: string | null
}
interface Data {
  periods: Period[]
  waiting_exempt: string | null
  hire_date: string | null
  paid_from: string | null
  request: { created_at: string; expires_at: string; completed_at: string | null } | null
  email: string | null
  kinds_ready?: boolean
  seniority?: { totalDays: number; employmentDays: number; addedByNewRules: number; byKind: Record<string, number> }
}

const fmt = (d: string | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '')
const SOURCE: Record<string, string> = { manual: 'wpisane', file: 'z pliku', employee: 'od pracownika' }

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body?.error || 'Coś poszło nie tak')
  return body as T
}

/** Kartoteka pracownika → „Historia ubezpieczeń”: okresy do okresu wyczekiwania przy L4 i prośba do pracownika linkiem. */
export function InsuranceHistory({ companyId, employeeId }: { companyId: string; employeeId: string }) {
  const [data, setData] = useState<Data | null>(null)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [payer, setPayer] = useState('')
  const [kind, setKind] = useState('employment')
  const [doc, setDoc] = useState('')
  const [email, setEmail] = useState('')
  const [read, setRead] = useState<{ from: string; to: string | null; payer: string | null }[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [link, setLink] = useState<{ url: string; message: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try {
      const d = await call<Data>(`/api/hr/insurance-history?companyId=${companyId}&employeeId=${employeeId}`)
      setData(d)
      setEmail(e => e || d.email || '')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [companyId, employeeId])
  useEffect(() => {
    load()
  }, [load])

  const post = async (action: string, extra: Record<string, unknown>) => {
    setBusy(action)
    try {
      const r = await call<Record<string, unknown>>('/api/hr/insurance-history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: companyId, employee_id: employeeId, action, ...extra }),
      })
      await load()
      return r
    } catch (e) {
      toast.error((e as Error).message)
      return null
    } finally {
      setBusy(null)
    }
  }

  const readFile = async (file: File) => {
    setBusy('read')
    try {
      const fd = new FormData()
      fd.append('company_id', companyId)
      fd.append('file', file)
      const r = await call<{ periods: { from: string; to: string | null; payer: string | null }[] }>(
        '/api/hr/insurance-history/read',
        { method: 'POST', body: fd },
      )
      setRead(r.periods)
      if (!r.periods.length) toast.error('Nie znaleziono okresów w pliku')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  if (!data) return null
  const exempt = data.waiting_exempt ?? 'none'

  return (
    <Card>
      <CardHeader>
        <CardTitle>Historia ubezpieczeń i staż pracy</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="text-muted-foreground">
          {!data.hire_date
            ? 'Uzupełnij datę zatrudnienia – od niej liczy się okres wyczekiwania.'
            : exempt !== 'none'
              ? 'Bez okresu wyczekiwania – świadczenia od pierwszego dnia choroby.'
              : data.paid_from
                ? `Wynagrodzenie chorobowe i zasiłek przysługują od ${fmt(data.paid_from)} (30 dni ubezpieczenia${data.periods.length ? ' z wcześniejszymi okresami' : ''}).`
                : 'Okres wyczekiwania spełniony – świadczenia od pierwszego dnia choroby.'}
        </p>
        {data.periods.length > 0 && (
          <div className="space-y-1">
            {data.periods.map(p => (
              <div key={p.id} className="flex items-center justify-between gap-2 border-b pb-1 last:border-0">
                <span className="min-w-0 truncate">
                  {fmt(p.date_from)} – {p.date_to ? fmt(p.date_to) : 'trwa'} {p.payer ? `· ${p.payer}` : ''}{' '}
                  <span className="text-xs text-muted-foreground">
                    (
                    {[
                      p.kind && p.kind !== 'employment' ? SENIORITY_KINDS[p.kind] : null,
                      p.document,
                      SOURCE[p.source ?? 'manual'] ?? p.source,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                    )
                  </span>
                </span>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Usuń okres"
                  onClick={() => post('delete', { id: p.id })}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
        )}
        <div className="grid gap-2 sm:grid-cols-4">
          <Input type="date" aria-label="Od" value={from} onChange={e => setFrom(e.target.value)} />
          <Input type="date" aria-label="Do" value={to} onChange={e => setTo(e.target.value)} />
          <Input
            placeholder="Płatnik / zleceniodawca (opcjonalnie)"
            value={payer}
            onChange={e => setPayer(e.target.value)}
          />
          <Select value={kind} onValueChange={setKind}>
            <SelectTrigger aria-label="Rodzaj okresu">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(SENIORITY_KINDS).map(([k, l]) => (
                <SelectItem key={k} value={k}>
                  {l}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            list="seniority-docs"
            className="sm:col-span-3"
            placeholder="Dokument potwierdzający (np. zaświadczenie z ZUS US-7)"
            value={doc}
            onChange={e => setDoc(e.target.value)}
          />
          <datalist id="seniority-docs">
            {SENIORITY_DOCUMENTS.map(d => (
              <option key={d} value={d} />
            ))}
          </datalist>
          <Button
            variant="outline"
            disabled={!from || !!busy}
            onClick={async () => {
              if (await post('add', { periods: [{ from, to: to || null, payer }], kind, document: doc })) {
                setFrom('')
                setTo('')
                setPayer('')
                setDoc('')
                setKind('employment')
              }
            }}
          >
            <Plus className="mr-2 h-4 w-4" /> Dodaj okres
          </Button>
        </div>
        {data.seniority && data.seniority.totalDays > 0 && (
          <div className="space-y-1 rounded border bg-muted/30 p-3">
            <p className="font-medium">Staż pracy (zasady od 2026): {ymdLabel(toYmd(data.seniority.totalDays))}</p>
            {data.seniority.addedByNewRules > 0 && (
              <p className="text-xs">
                w tym {ymdLabel(toYmd(data.seniority.addedByNewRules))} z nowych okresów (
                {Object.entries(data.seniority.byKind)
                  .filter(([k]) => k !== 'employment')
                  .map(([k, d]) => `${SENIORITY_KINDS[k]}: ${ymdLabel(toYmd(d))}`)
                  .join('; ')}
                )
              </p>
            )}
            <p className="text-[11px] italic text-muted-foreground">
              Okresy nakładające się liczone raz, z bieżącym zatrudnieniem od daty zatrudnienia. Do stażu wliczają się
              też umowy zlecenia, działalność gospodarcza z opłaconymi składkami, praca za granicą i w gospodarstwie
              rolnym. Pracodawcy prywatni stosują to od {fmt(SENIORITY_PRIVATE_FROM)}, pracownik ma{' '}
              {SENIORITY_PROOF_MONTHS} miesiące na dostarczenie dokumentów. Staż wpływa na wymiar urlopu, dodatek
              stażowy, nagrody jubileuszowe i odprawy; okresy dodane tylko do stażu nie skracają okresu wyczekiwania
              przy L4.
            </p>
            {data.kinds_ready === false && (
              <p className="text-xs text-amber-700">
                Rodzaje okresów (zlecenie, JDG, zagranica) będą dostępne po uruchomieniu skryptu bazy 160.
              </p>
            )}
          </div>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={e => {
            const f = e.target.files?.[0]
            if (f) readFile(f)
            e.target.value = ''
          }}
        />
        <Button variant="outline" size="sm" disabled={!!busy} onClick={() => fileRef.current?.click()}>
          {busy === 'read' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileUp className="mr-2 h-4 w-4" />}{' '}
          Wczytaj wydruk z eZUS lub świadectwo pracy
        </Button>
        {read && read.length > 0 && (
          <div className="space-y-2 rounded border p-2">
            <p className="font-medium">Odczytane okresy – sprawdź i zapisz</p>
            {read.map((p, n) => (
              <p key={n}>
                {fmt(p.from)} – {p.to ? fmt(p.to) : 'trwa'} {p.payer ? `· ${p.payer}` : ''}
              </p>
            ))}
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={!!busy}
                onClick={async () => (await post('add', { periods: read, source: 'file' })) && setRead(null)}
              >
                Zapisz okresy
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setRead(null)}>
                Odrzuć
              </Button>
            </div>
          </div>
        )}
        <div className="space-y-2 rounded border p-3">
          <p className="font-medium">Poproś pracownika o historię</p>
          <p className="text-xs text-muted-foreground">
            Pracownik dostaje link (ważny 30 dni), wgrywa wydruk z eZUS albo zdjęcie świadectw pracy, a okresy same
            trafiają do kartoteki – raz na zawsze. Przekazanie jest dobrowolne, plik nie jest zapisywany.
            {data.request
              ? ` Ostatnia prośba: ${fmt(data.request.created_at.slice(0, 10))}${data.request.completed_at ? `, odesłana ${fmt(data.request.completed_at.slice(0, 10))}` : ', czeka na odpowiedź'}.`
              : ''}
          </p>
          <div className="flex flex-wrap gap-2">
            <Input
              className="max-w-xs"
              type="email"
              placeholder="E-mail pracownika"
              value={email}
              onChange={e => setEmail(e.target.value)}
            />
            <Button
              size="sm"
              disabled={!!busy || !email}
              onClick={async () => {
                const r = (await post('request', { email })) as { url: string; message: string } | null
                if (r) {
                  setLink(r)
                  toast.success('Wysłano prośbę e-mailem')
                }
              }}
            >
              <Send className="mr-2 h-4 w-4" /> Wyślij e-mailem
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!!busy}
              onClick={async () => {
                const r = (await post('request', {})) as { url: string; message: string } | null
                if (r) {
                  setLink(r)
                  await navigator.clipboard?.writeText(r.message).catch(() => {})
                  toast.success('Skopiowano wiadomość z linkiem')
                }
              }}
            >
              <Copy className="mr-2 h-4 w-4" /> Kopiuj link
            </Button>
          </div>
          {link && <p className="break-all text-xs text-muted-foreground">{link.url}</p>}
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Zwolnienie z okresu wyczekiwania</Label>
          <Select value={exempt} onValueChange={v => post('exempt', { value: v === 'none' ? null : v })}>
            <SelectTrigger aria-label="Zwolnienie z okresu wyczekiwania" className="max-w-md">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">brak – liczy się 30 dni ubezpieczenia</SelectItem>
              <SelectItem value="graduate">absolwent zgłoszony do 90 dni od ukończenia szkoły lub uczelni</SelectItem>
              <SelectItem value="ten_years">co najmniej 10 lat obowiązkowego ubezpieczenia chorobowego</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-[11px] italic text-muted-foreground">
            Wyliczone przez aplikację: 30 dni nieprzerwanego ubezpieczenia od daty zatrudnienia, z wcześniejszymi
            okresami, gdy przerwa nie przekroczyła 30 dni. Wypadek w drodze do lub z pracy i wypadek przy pracy – bez
            okresu wyczekiwania.
          </p>
        </div>
      </CardContent>
    </Card>
  )
}
