'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { Download, Loader2, RefreshCw, Send, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'

interface Submission {
  id: string
  label: string | null
  env: 'prod' | 'test'
  method: 'auth' | 'signature'
  status: 'prepared' | 'sending' | 'unknown' | 'sent' | 'done' | 'rejected' | 'error'
  reference_number: string | null
  status_code: number | null
  status_text: string | null
  error: string | null
  created_at: string
}

const STATUS: Record<
  Submission['status'],
  { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline' }
> = {
  prepared: { label: 'czeka na podpis', variant: 'outline' },
  sending: { label: 'wysyłanie…', variant: 'outline' },
  unknown: { label: 'wynik nieznany', variant: 'destructive' },
  sent: { label: 'wysłano, czeka na UPO', variant: 'secondary' },
  done: { label: 'UPO odebrane', variant: 'default' },
  rejected: { label: 'odrzucony', variant: 'destructive' },
  error: { label: 'błąd wysyłki', variant: 'destructive' },
}

/** Wysyłka pliku JPK do MF z programu: dane autoryzujące (osoba fizyczna) albo podpis kwalifikowany / zaufany. */
export function SendToMfDialog({
  companyId,
  source,
  sourceId,
  title,
  owner,
  defaultMethod = 'auth',
  triggerLabel,
  note,
  gateway = 'jpk',
  fields,
  signatureOnly,
  onChanged,
}: {
  companyId: string
  source: string
  sourceId: string
  title: string
  owner?: { nip?: string; firstName?: string; lastName?: string; birthDate?: string }
  defaultMethod?: 'auth' | 'signature'
  /** Przycisk z napisem zamiast samej ikony */
  triggerLabel?: string
  /** Dodatkowa uwaga w oknie (np. o pliku tworzonym z księgi na żywo) */
  note?: string
  /** jpk – bramka e-dokumenty (JPK), edek – bramka e-Deklaracje (PIT-4R, PIT-11, CIT-8, zeznania roczne PIT) */
  gateway?: 'jpk' | 'edek'
  /** dodatkowe pola wysyłane jako params (np. urząd skarbowy pracownika, strata do CIT-8/O) */
  fields?: {
    key: string
    label: string
    placeholder?: string
    defaultValue?: string
    inputMode?: 'numeric' | 'decimal'
  }[]
  /** tylko podpis kwalifikowany (CIT-8 spółki) */
  signatureOnly?: boolean
  /** po wysyłce, podpisie albo sprawdzeniu statusu (np. odświeżenie statusu na ekranie) */
  onChanged?: () => void
}) {
  const edek = gateway === 'edek'
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<Submission[]>([])
  const [ready, setReady] = useState(true)
  const [method, setMethod] = useState<'auth' | 'signature'>(signatureOnly ? 'signature' : defaultMethod)
  const [params, setParams] = useState<Record<string, string>>(() =>
    Object.fromEntries((fields ?? []).map(f => [f.key, f.defaultValue ?? ''])),
  )
  const [test, setTest] = useState(false)
  // JPK i zeznania roczne wybierają korektę na swoim ekranie; te deklaracje liczą się dopiero w chwili wysyłki
  const hasCorrection = ['pit4r', 'pit11', 'cit8'].includes(source)
  const [correction, setCorrection] = useState(false)
  const [auth, setAuth] = useState({
    nip: owner?.nip ?? '',
    firstName: owner?.firstName ?? '',
    lastName: owner?.lastName ?? '',
    birthDate: owner?.birthDate ?? '',
    amount: '',
  })
  const [refs, setRefs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(
    async (refresh = false) => {
      const res = await fetch(
        `/api/mf/wysylka?company_id=${companyId}&source=${source}&source_id=${sourceId}${refresh ? '&refresh=1' : ''}`,
        {
          cache: 'no-store',
        },
      )
      const j = await res.json()
      setReady(j.ready !== false)
      setList(j.submissions ?? [])
    },
    [companyId, source, sourceId],
  )
  useEffect(() => {
    if (open) load(true)
  }, [open, load])

  const post = async (payload: Record<string, unknown>, key: string) => {
    setBusy(key)
    try {
      const res = await fetch('/api/mf/wysylka', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: companyId, ...payload }),
      })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || 'Nie udało się')
      onChanged?.()
      return j
    } catch (e) {
      toast.error((e as Error).message, { duration: 12000 })
      return null
    } finally {
      setBusy(null)
      load()
    }
  }

  const warn = (j: { warnings?: string[] }) => {
    for (const w of j.warnings ?? []) toast.warning(w, { duration: 15000 })
  }

  const send = async () => {
    const j = await post(
      {
        action: 'send',
        source,
        source_id: sourceId,
        env: test ? 'test' : 'prod',
        method,
        auth: method === 'auth' ? auth : undefined,
        params: { ...params, ...(hasCorrection ? { correction } : {}) },
      },
      'send',
    )
    if (!j) return
    warn(j)
    if (j.status === 'prepared')
      toast.success(
        edek
          ? 'Pobierz deklarację, podpisz ją i wgraj podpisany plik poniżej'
          : 'Pobierz plik metadanych, podpisz go i wgraj podpisany plik poniżej',
      )
    else toast.success(`Wysłano do MF. Numer referencyjny: ${j.reference}`)
  }

  const uploadSigned = async (id: string, file: File) => {
    const signed = await file.text()
    const j = await post({ action: 'signed', id, signed }, 'signed' + id)
    if (!j) return
    warn(j)
    toast.success(`Wysłano do MF. Numer referencyjny: ${j.reference}`)
  }

  const reconcile = async (id: string) => {
    const j = await post({ action: 'reconcile', id, reference: refs[id] ?? '' }, 'reconcile' + id)
    if (j) toast.success('Uzgodniono: UPO odebrane')
  }

  const notDelivered = async (id: string) => {
    if (!window.confirm('Czy deklaracji na pewno nie ma w urzędzie? Po potwierdzeniu będzie można wysłać ją ponownie.'))
      return
    const j = await post({ action: 'not_delivered', id, confirm: true }, 'undelivered' + id)
    if (j) toast.success('Zapisano. Deklarację można wysłać ponownie.')
  }

  const status = async (id: string) => {
    const j = await post({ action: 'status', id }, 'status' + id)
    if (j) toast[j.status === 'rejected' || j.status === 'error' ? 'error' : 'success'](`${j.code}: ${j.description}`)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {triggerLabel ? (
          <Button size="sm" variant="outline" title="Wyślij do MF">
            <Send className="mr-2 h-4 w-4" /> {triggerLabel}
          </Button>
        ) : (
          <Button variant="ghost" size="icon" title="Wyślij do MF">
            <Send className="h-4 w-4" />
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Wyślij do Ministerstwa Finansów: {title}</DialogTitle>
          <DialogDescription>
            {edek
              ? 'Deklaracja liczy się z programu w chwili wysyłki i trafia do bramki e-Deklaracje MF. Po kilku minutach sprawdź status i pobierz UPO.'
              : 'Plik jest pakowany, szyfrowany i wysyłany do bramki e-dokumenty.mf.gov.pl. Po kilku minutach sprawdź status i pobierz UPO.'}
          </DialogDescription>
        </DialogHeader>
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
        {!ready && <p className="text-sm text-amber-700">Najpierw uruchom skrypt SQL 154-wysylka-mf.sql w Supabase.</p>}
        <div className="space-y-3">
          {!!fields?.length && (
            <div className="grid gap-2 sm:grid-cols-2">
              {fields.map(f => (
                <div key={f.key}>
                  <Label className="text-xs">{f.label}</Label>
                  <Input
                    aria-label={f.label}
                    value={params[f.key] ?? ''}
                    placeholder={f.placeholder}
                    inputMode={f.inputMode}
                    onChange={e => setParams({ ...params, [f.key]: e.target.value })}
                  />
                </div>
              ))}
            </div>
          )}
          {hasCorrection && (
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={correction} onCheckedChange={setCorrection} /> Korekta deklaracji przyjętej już przez
              urząd
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            {!signatureOnly && (
              <Button size="sm" variant={method === 'auth' ? 'default' : 'outline'} onClick={() => setMethod('auth')}>
                Dane autoryzujące (osoba fizyczna)
              </Button>
            )}
            <Button
              size="sm"
              variant={method === 'signature' ? 'default' : 'outline'}
              onClick={() => setMethod('signature')}
            >
              {edek ? 'Podpis kwalifikowany' : 'Podpis kwalifikowany / zaufany'}
            </Button>
          </div>
          {method === 'auth' ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <Label className="text-xs">NIP podatnika</Label>
                <Input
                  aria-label="NIP podatnika"
                  value={auth.nip}
                  onChange={e => setAuth({ ...auth, nip: e.target.value })}
                />
              </div>
              <div>
                <Label className="text-xs">Data urodzenia</Label>
                <Input
                  aria-label="Data urodzenia"
                  type="date"
                  value={auth.birthDate}
                  onChange={e => setAuth({ ...auth, birthDate: e.target.value })}
                />
              </div>
              <div>
                <Label className="text-xs">Pierwsze imię</Label>
                <Input
                  aria-label="Pierwsze imię"
                  value={auth.firstName}
                  onChange={e => setAuth({ ...auth, firstName: e.target.value })}
                />
              </div>
              <div>
                <Label className="text-xs">Nazwisko</Label>
                <Input
                  aria-label="Nazwisko"
                  value={auth.lastName}
                  onChange={e => setAuth({ ...auth, lastName: e.target.value })}
                />
              </div>
              <div className="sm:col-span-2">
                <Label className="text-xs">
                  Kwota przychodu z zeznania rocznego sprzed dwóch lat (0, jeśli nie było)
                </Label>
                <Input
                  aria-label="Kwota przychodu z zeznania rocznego sprzed dwóch lat (0, jeśli nie było)"
                  inputMode="decimal"
                  value={auth.amount}
                  onChange={e => setAuth({ ...auth, amount: e.target.value })}
                />
              </div>
              <p className="text-xs text-muted-foreground sm:col-span-2">
                Dla jednoosobowej działalności. Dane autoryzujące nie są zapisywane w programie. Spółki podpisują
                podpisem kwalifikowanym.
              </p>
            </div>
          ) : edek ? (
            <p className="text-sm text-muted-foreground">
              Kliknij „Przygotuj do podpisu”, pobierz deklarację („Plik do podpisu”), podpisz cały plik podpisem
              kwalifikowanym (XAdES otoczony) w aplikacji do podpisu i wgraj podpisany plik przy tej wysyłce.
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Kliknij „Przygotuj”, pobierz plik metadanych, podpisz go podpisem kwalifikowanym albo zaufanym (format
              XAdES, otoczony albo otaczający, np. w aplikacji do podpisu albo na podpis.gov.pl) i wgraj podpisany plik
              przy tej wysyłce.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={test} onCheckedChange={setTest} /> środowisko testowe MF (bez skutków prawnych)
            </label>
            <Button onClick={send} disabled={!!busy || !ready}>
              {busy === 'send' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}{' '}
              {method === 'auth' ? (test ? 'Wyślij testowo' : 'Wyślij do MF') : 'Przygotuj do podpisu'}
            </Button>
          </div>
        </div>

        {list.length > 0 && (
          <div className="mt-2 space-y-2">
            <p className="text-sm font-medium">Wysyłki tego pliku</p>
            {list.map(s => (
              <div key={s.id} className="rounded-md border p-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={STATUS[s.status].variant}>{STATUS[s.status].label}</Badge>
                  {s.env === 'test' && <Badge variant="outline">test</Badge>}
                  <span className="text-xs text-muted-foreground">
                    {new Date(s.created_at).toLocaleString(APP_LOCALE)}
                  </span>
                  {s.reference_number && <span className="font-mono text-xs">{s.reference_number}</span>}
                </div>
                {(s.status_text || s.error) && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {s.status_code ? `${s.status_code}: ` : ''}
                    {s.error || s.status_text}
                  </p>
                )}
                {s.status === 'unknown' && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Input
                      className="h-9 w-full sm:w-72"
                      aria-label="Numer referencyjny z UPO"
                      placeholder="Numer referencyjny z UPO"
                      value={refs[s.id] ?? ''}
                      onChange={e => setRefs({ ...refs, [s.id]: e.target.value })}
                    />
                    <Button size="sm" onClick={() => reconcile(s.id)} disabled={!!busy || !refs[s.id]?.trim()}>
                      Mam numer referencyjny
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => notDelivered(s.id)} disabled={!!busy}>
                      Nie dotarła
                    </Button>
                  </div>
                )}
                <div className="mt-1 flex flex-wrap gap-2">
                  {s.status === 'prepared' && (
                    <>
                      <Button size="sm" variant="outline" asChild>
                        <a href={`/api/mf/wysylka?company_id=${companyId}&id=${s.id}&download=init`}>
                          <Download className="mr-1 h-3 w-3" /> Plik do podpisu
                        </a>
                      </Button>
                      <Button size="sm" variant="outline" asChild disabled={busy === 'signed' + s.id}>
                        <label className="cursor-pointer">
                          <Upload className="mr-1 h-3 w-3" /> Wgraj podpisany i wyślij
                          <input
                            type="file"
                            accept=".xml,.xades"
                            className="hidden"
                            onChange={e => e.target.files?.[0] && uploadSigned(s.id, e.target.files[0])}
                          />
                        </label>
                      </Button>
                    </>
                  )}
                  {(s.status === 'sending' || s.status === 'sent' || s.status === 'rejected' || s.status === 'done') &&
                    s.reference_number && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => status(s.id)}
                        disabled={busy === 'status' + s.id}
                      >
                        <RefreshCw className="mr-1 h-3 w-3" /> Sprawdź status
                      </Button>
                    )}
                  {s.status !== 'prepared' && (
                    <Button size="sm" variant="outline" asChild>
                      <a href={`/api/mf/wysylka?company_id=${companyId}&id=${s.id}&download=xml`}>
                        <Download className="mr-1 h-3 w-3" /> Wysłany plik
                      </a>
                    </Button>
                  )}
                  {s.status === 'done' && (
                    <Button size="sm" asChild>
                      <a href={`/api/mf/wysylka?company_id=${companyId}&id=${s.id}&download=upo`}>
                        <Download className="mr-1 h-3 w-3" /> Pobierz UPO
                      </a>
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
