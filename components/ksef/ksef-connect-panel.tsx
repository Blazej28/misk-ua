'use client'

/**
 * Okno „Połącz z KSeF”: firma loguje się do KSeF (Profil Zaufany / podpis kwalifikowany,
 * token KSeF albo certyfikat KSeF), a aplikacja tworzy w jej imieniu token KSeF firmy (lib/ksef/client-connect.ts).
 * MiSK nie dostaje w KSeF żadnych uprawnień.
 * Używane w kreatorze (Integracje → KSeF) i na linku dla klienta (/ksef/auth/[sessionId]).
 */
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSignature,
  KeyRound,
  Loader2,
  ShieldCheck,
  Upload,
} from 'lucide-react'
import { KSEF_PORTAL_URL } from '@/lib/ksef/grant-target'
import { PODPIS_ZAUFANY_URL, openSigner } from '@/lib/gov/open-signer'

type Phase = 'idle' | 'sending' | 'waiting' | 'done' | 'error'

export interface KsefConnectPanelProps {
  /** zalogowany użytkownik: id firmy; link dla klienta: identyfikator sesji z linku */
  companyId?: string
  linkSessionId?: string
  companyName: string
  nip: string
  onConnected?: (r: { connected: boolean; canReceiveInvoices?: boolean; canSendInvoices?: boolean }) => void
  /** „Mój token KSeF”: token tej osoby (wysyłka na jej nazwisko), a nie token firmy */
  forMe?: boolean
  /** „Uprawnienia w KSeF”: logowanie właściciela tylko po to, żeby pobrać (i ewentualnie odebrać) uprawnienia */
  manage?: boolean
  /** id uprawnień do odebrania w KSeF po zalogowaniu (tylko manage) */
  revokeIds?: string[]
  /** pełna odpowiedź po zakończeniu (manage: lista uprawnień z KSeF) */
  onResult?: (r: any) => void
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

export function KsefConnectPanel({
  companyId,
  linkSessionId,
  companyName,
  nip,
  onConnected,
  forMe,
  manage,
  revokeIds,
  onResult,
}: KsefConnectPanelProps) {
  const [tab, setTab] = useState('signature')
  const [phase, setPhase] = useState<Phase>('idle')
  const [message, setMessage] = useState('')
  const [result, setResult] = useState<{ connected: boolean; message: string } | null>(null)
  // plik do podpisu
  const [challengeState, setChallengeState] = useState<string | null>(null)
  const [expiresAt, setExpiresAt] = useState<number | null>(null)
  const [now, setNow] = useState(Date.now())
  const [signedFile, setSignedFile] = useState<File | null>(null)
  const [preparing, setPreparing] = useState(false)
  // token / certyfikat
  const [token, setToken] = useState('')
  const [certFile, setCertFile] = useState<File | null>(null)
  const [keyFile, setKeyFile] = useState<File | null>(null)
  const [password, setPassword] = useState('')
  const cancelled = useRef(false)

  useEffect(() => {
    cancelled.current = false
    return () => {
      cancelled.current = true
    }
  }, [])
  useEffect(() => {
    if (!expiresAt) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [expiresAt])

  const call = async (payload: Record<string, unknown>) => {
    const url = linkSessionId ? `/api/ksef/auth/link/${encodeURIComponent(linkSessionId)}` : '/api/ksef/auth/connect'
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        linkSessionId
          ? payload
          : { company_id: companyId, ...(forMe ? { for: 'me' } : manage ? { for: 'manage' } : {}), ...payload },
      ),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || 'Nie udało się połączyć z KSeF')
    return data
  }

  const fail = (e: unknown) => {
    setPhase('error')
    setMessage((e as Error).message)
  }

  const start = async () => {
    const r = await call({ action: 'start' })
    setChallengeState(r.state)
    setExpiresAt(Date.parse(r.expiresAt))
    setNow(Date.now())
    return r as { state: string; xml: string; fileName: string }
  }

  const downloadFile = async (thenSign: boolean) => {
    setPreparing(true)
    setPhase('idle')
    setMessage('')
    setSignedFile(null)
    try {
      const r = await start()
      const blob = new Blob([r.xml], { type: 'application/xml' })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = r.fileName
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(a.href), 5000)
      if (thenSign) openSigner()
    } catch (e) {
      fail(e)
    } finally {
      setPreparing(false)
    }
  }

  const poll = async (state: string) => {
    setPhase('waiting')
    setMessage('KSeF sprawdza logowanie…')
    const deadline = Date.now() + 15 * 60 * 1000
    while (!cancelled.current && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 3000))
      const r = await call({
        action: 'status',
        state,
        ...(manage && revokeIds?.length ? { revoke_ids: revokeIds } : {}),
      })
      if (r.done) {
        setPhase('done')
        setResult({ connected: !!r.connected, message: r.message })
        onConnected?.({
          connected: !!r.connected,
          canReceiveInvoices: r.canReceiveInvoices,
          canSendInvoices: r.canSendInvoices,
        })
        onResult?.(r)
        return
      }
      setMessage(r.message || 'KSeF sprawdza logowanie…')
    }
    if (!cancelled.current) throw new Error('KSeF nie odpowiedział na czas. Spróbuj ponownie.')
  }

  const submit = async (build: (state: string) => Promise<Record<string, unknown>>, needsFreshChallenge: boolean) => {
    setPhase('sending')
    setMessage('Wysyłamy do KSeF…')
    try {
      let state = challengeState
      if (needsFreshChallenge || !state) state = (await start()).state
      const r = await call(await build(state!))
      setChallengeState(null)
      setExpiresAt(null)
      setMessage(
        manage
          ? 'Po zalogowaniu pobierzemy uprawnienia z KSeF…'
          : forMe
            ? 'Po zalogowaniu utworzymy Twój token KSeF w tej firmie…'
            : 'Po zalogowaniu utworzymy token KSeF firmy i sprawdzimy połączenie…',
      )
      await poll(r.state)
    } catch (e) {
      fail(e)
    }
  }

  const submitSigned = (file: File | null) => {
    if (!file) return
    if (!challengeState || Date.now() >= (expiresAt ?? 0))
      return fail(new Error('Plik do podpisu wygasł. Pobierz nowy i podpisz go jeszcze raz.'))
    submit(async state => ({ action: 'submit_signed', state, file_base64: toBase64(await file.arrayBuffer()) }), false)
  }
  /** Po wybraniu pliku łączymy od razu; przy odbieraniu uprawnień (nieodwracalne) czekamy na kliknięcie. */
  const pickSigned = (file: File | null) => {
    setSignedFile(file)
    if (file && !revokeIds?.length) submitSigned(file)
  }
  const submitToken = () => submit(async state => ({ action: 'submit_token', state, token: token.trim() }), true)
  const submitCert = () => {
    if (!certFile || !keyFile) return
    submit(
      async state => ({
        action: 'submit_certificate',
        state,
        certificate: await certFile.text(),
        private_key: await keyFile.text(),
        password,
      }),
      true,
    )
  }

  const left = expiresAt ? Math.max(0, Math.floor((expiresAt - now) / 1000)) : 0
  const expired = !!expiresAt && left === 0
  const busy = phase === 'sending' || phase === 'waiting'

  if (phase === 'done' && result) {
    return (
      <div className="space-y-4 text-center py-4">
        {result.connected ? (
          <CheckCircle2 className="h-12 w-12 text-green-700 dark:text-green-400 mx-auto" />
        ) : (
          <AlertTriangle className="h-12 w-12 text-amber-700 dark:text-amber-400 mx-auto" />
        )}
        <p className="font-semibold">
          {result.connected
            ? manage
              ? 'Gotowe'
              : forMe
                ? 'Masz własny token KSeF'
                : 'Połączono z KSeF'
            : 'Prawie gotowe'}
        </p>
        <p className="text-sm text-muted-foreground">{result.message}</p>
      </div>
    )
  }

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 p-3">
        <div className="min-w-0 flex-1 basis-48">
          <p className="font-medium break-words">{companyName}</p>
          <p className="text-sm text-muted-foreground font-mono">NIP {nip}</p>
        </div>
        <Badge variant="outline" className="border-green-600 text-green-700">
          Środowisko produkcyjne
        </Badge>
      </div>
      {manage && (
        <Alert>
          <ShieldCheck className="h-4 w-4" />
          <AlertDescription>
            {revokeIds?.length
              ? `Zaloguj się jako właściciel (albo osoba z prawem zarządzania uprawnieniami w KSeF). Po zalogowaniu odbierzemy w KSeF ${revokeIds.length} uprawnienie(a) i pokażemy aktualną listę. Tego nie da się cofnąć – tej osobie trzeba będzie nadać uprawnienie od nowa.`
              : 'Zaloguj się jako właściciel (albo osoba z prawem przeglądania uprawnień w KSeF). Pobierzemy listę uprawnień z KSeF. Nic nie zapisujemy.'}
          </AlertDescription>
        </Alert>
      )}
      {forMe && (
        <Alert>
          <ShieldCheck className="h-4 w-4" />
          <AlertDescription>
            Tworzysz własny token KSeF w tej firmie. Zaloguj się swoim Profilem Zaufanym (PESEL) albo swoim tokenem.
            Właściciel musi wcześniej nadać Ci w KSeF uprawnienie „Wystawianie faktur” (do wysyłki) i „Przeglądanie
            faktur”. Faktury, które wyślesz, KSeF zapisze na Ciebie.
          </AlertDescription>
        </Alert>
      )}

      <Tabs
        value={tab}
        onValueChange={v => {
          if (!busy) {
            setTab(v)
            setPhase('idle')
            setMessage('')
          }
        }}
      >
        <TabsList className="grid w-full grid-cols-3 h-auto">
          <TabsTrigger value="signature" className="text-xs sm:text-sm whitespace-normal">
            Profil Zaufany / podpis
          </TabsTrigger>
          <TabsTrigger value="token" className="text-xs sm:text-sm whitespace-normal">
            Token KSeF
          </TabsTrigger>
          <TabsTrigger value="certificate" className="text-xs sm:text-sm whitespace-normal">
            Certyfikat KSeF
          </TabsTrigger>
        </TabsList>

        <TabsContent value="signature" className="space-y-3 pt-2">
          <p className="text-sm text-muted-foreground">
            Bezpłatnie, przez gov.pl. Podpisujesz krótki plik logowania do KSeF, a my tworzymy token KSeF Twojej firmy
            do pobierania i wysyłania faktur.
          </p>
          <div className="space-y-3">
            <div className="rounded-lg border p-3 space-y-2">
              <p className="text-sm font-medium">1. Podpisz plik logowania</p>
              <p className="text-sm text-muted-foreground">
                Jeden przycisk pobierze plik i otworzy podpis.gov.pl. Tam przeciągnij pobrany plik na stronę, podpisz i
                pobierz podpisany.
              </p>
              <Button
                onClick={() => downloadFile(true)}
                disabled={preparing || busy}
                className="w-full h-auto min-h-9 whitespace-normal py-2"
              >
                {preparing ? (
                  <Loader2 className="h-4 w-4 mr-2 shrink-0 animate-spin" />
                ) : (
                  <FileSignature className="h-4 w-4 mr-2 shrink-0" />
                )}
                {challengeState ? 'Pobierz nowy plik i otwórz gov.pl' : 'Podpisz Profilem Zaufanym'}
              </Button>
              {challengeState && (
                <>
                  <p className={`text-xs ${expired ? 'text-red-600' : 'text-muted-foreground'}`}>
                    {expired
                      ? 'Plik wygasł – pobierz nowy.'
                      : `Na podpis i wgranie masz ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} min (limit KSeF).`}
                  </p>
                  <a
                    href={PODPIS_ZAUFANY_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center text-sm underline"
                  >
                    Strona gov.pl się nie otworzyła? Otwórz ją tutaj
                    <ExternalLink className="h-3 w-3 ml-1 shrink-0" />
                  </a>
                </>
              )}
              <div className="border-t pt-2">
                <p className="text-xs text-muted-foreground">
                  Masz podpis kwalifikowany? Pobierz sam plik i podpisz go w swoim programie w formacie XAdES (podpis
                  wewnątrz pliku).
                </p>
                <Button
                  onClick={() => downloadFile(false)}
                  disabled={preparing || busy}
                  variant="ghost"
                  size="sm"
                  className="mt-1"
                >
                  <Download className="h-4 w-4 mr-2" /> Pobierz sam plik
                </Button>
              </div>
            </div>
            <div className="rounded-lg border p-3 space-y-2">
              <p className="text-sm font-medium">2. Wgraj podpisany plik</p>
              {!revokeIds?.length && (
                <p className="text-sm text-muted-foreground">Po wybraniu pliku połączymy się z KSeF od razu.</p>
              )}
              <Input
                key={challengeState ?? 'brak'}
                aria-label="Podpisany plik XML"
                type="file"
                accept=".xml,application/xml,text/xml"
                disabled={busy}
                onChange={e => pickSigned(e.target.files?.[0] ?? null)}
              />
              <Button
                onClick={() => submitSigned(signedFile)}
                disabled={!signedFile || !challengeState || expired || busy}
                className="w-full"
              >
                {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Upload className="h-4 w-4 mr-2" />}
                Połącz z KSeF
              </Button>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="token" className="space-y-3 pt-2">
          <p className="text-sm text-muted-foreground">
            Token wygenerujesz w portalu KSeF w „Tokeny → Generuj token”. Zaznacz uprawnienia: przeglądanie faktur i
            wystawianie faktur. Token zapiszemy zaszyfrowany jako token Twojej firmy.
          </p>
          <div className="space-y-1">
            <Label htmlFor="ksef-token">Token KSeF</Label>
            <Input
              id="ksef-token"
              value={token}
              onChange={e => setToken(e.target.value)}
              autoComplete="off"
              placeholder="Wklej token"
              disabled={busy}
            />
          </div>
          <Button onClick={submitToken} disabled={token.trim().length < 20 || busy} className="w-full">
            {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <KeyRound className="h-4 w-4 mr-2" />}
            Połącz z KSeF
          </Button>
        </TabsContent>

        <TabsContent value="certificate" className="space-y-3 pt-2">
          <p className="text-sm text-muted-foreground">
            Certyfikat KSeF (uwierzytelniający) pobrany z portalu KSeF: plik certyfikatu, plik klucza prywatnego i hasło
            do klucza.{' '}
            {manage
              ? 'Używamy ich tylko do tego jednego logowania i nie zapisujemy.'
              : 'Zapisujemy certyfikat, klucz i hasło zaszyfrowane i łączymy się nimi z KSeF do końca ważności certyfikatu – bez tworzenia tokena i bez odnawiania co kilka miesięcy. Możesz je w każdej chwili usunąć w Integracje → KSeF.'}
          </p>
          <div className="space-y-1">
            <Label>Certyfikat (.crt / .pem)</Label>
            <Input
              aria-label="Certyfikat (.crt / .pem)"
              type="file"
              accept=".crt,.pem,.cer"
              disabled={busy}
              onChange={e => setCertFile(e.target.files?.[0] ?? null)}
            />
          </div>
          <div className="space-y-1">
            <Label>Klucz prywatny (.key / .pem)</Label>
            <Input
              aria-label="Klucz prywatny (.key / .pem)"
              type="file"
              accept=".key,.pem"
              disabled={busy}
              onChange={e => setKeyFile(e.target.files?.[0] ?? null)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ksef-key-pass">Hasło do klucza</Label>
            <Input
              id="ksef-key-pass"
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              autoComplete="off"
              disabled={busy}
            />
          </div>
          <Button onClick={submitCert} disabled={!certFile || !keyFile || busy} className="w-full">
            {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <ShieldCheck className="h-4 w-4 mr-2" />}
            Połącz z KSeF
          </Button>
        </TabsContent>
      </Tabs>

      {busy && (
        <Alert>
          <Loader2 className="h-4 w-4 animate-spin" />
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}
      {phase === 'error' && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}

      {!forMe && !manage && (
        <>
          <details className="rounded-lg border p-3 text-sm">
            <summary className="cursor-pointer font-medium">Jednoosobowa działalność (JDG)</summary>
            <div className="mt-2 space-y-1 text-muted-foreground">
              <p>
                Podpisz plik swoim Profilem Zaufanym. KSeF rozpozna Cię jako właściciela firmy po PESEL i NIP, więc nic
                więcej nie trzeba.
              </p>
            </div>
          </details>
          <details className="rounded-lg border p-3 text-sm">
            <summary className="cursor-pointer font-medium">Spółka (z o.o., jawna, komandytowa i inne)</summary>
            <ol className="mt-2 space-y-1 list-decimal list-inside text-muted-foreground">
              <li>
                Spółka bez pieczęci kwalifikowanej: złóż w urzędzie skarbowym formularz ZAW-FA, wskazując osobę (np.
                członka zarządu), która będzie zarządzać uprawnieniami w KSeF.
              </li>
              <li>Po przyjęciu ZAW-FA ta osoba podpisuje plik swoim Profilem Zaufanym albo podpisem kwalifikowanym.</li>
              <li>
                Albo: podpisz plik kwalifikowaną pieczęcią spółki (z NIP spółki) – wtedy ZAW-FA nie jest potrzebny.
              </li>
              <li>Po zalogowaniu aplikacja sama utworzy token KSeF spółki.</li>
            </ol>
          </details>
        </>
      )}
      <details className="rounded-lg border p-3 text-sm">
        <summary className="cursor-pointer font-medium">Wolisz wygenerować token sam?</summary>
        <p className="mt-2 text-muted-foreground">
          W{' '}
          <a href={KSEF_PORTAL_URL} target="_blank" rel="noopener noreferrer" className="underline">
            portalu KSeF
          </a>
          : „Tokeny → Generuj token”, uprawnienia: przeglądanie i wystawianie faktur. Potem wklej go w zakładce „Token
          KSeF”.
        </p>
      </details>
      {manage ? (
        <p className="text-xs text-muted-foreground">
          Nie zapisujemy Twojego podpisu, certyfikatu, hasła ani tokena. Logowanie służy tylko do tej jednej operacji.
        </p>
      ) : forMe ? (
        <p className="text-xs text-muted-foreground">
          Nie zapisujemy Twojego podpisu, certyfikatu ani hasła. Zapisujemy tylko Twój token KSeF, zaszyfrowany, i
          używamy go tylko wtedy, gdy Ty wysyłasz fakturę z tej firmy. Token możesz usunąć w Integracje → KSeF albo
          unieważnić w portalu KSeF („Tokeny”).
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          Nie zapisujemy Twojego podpisu, certyfikatu ani hasła. Zapisujemy tylko token KSeF firmy, zaszyfrowany, i
          używamy go wyłącznie do pobierania i wysyłania faktur tej firmy. MiSK nie dostaje w KSeF żadnych uprawnień.
          Token możesz w każdej chwili unieważnić w portalu KSeF („Tokeny”) albo usunąć w Integracje → KSeF. Stare
          uprawnienia nadane kiedyś przez MiSK usuwamy przy połączeniu.
        </p>
      )}
    </div>
  )
}

export function KsefConnectDialog({
  open,
  onOpenChange,
  ...panel
}: KsefConnectPanelProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto overflow-x-hidden [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle>
            {panel.manage ? 'Uprawnienia w KSeF' : panel.forMe ? 'Mój token KSeF' : 'Połącz z KSeF'}
          </DialogTitle>
          <DialogDescription>
            {panel.manage
              ? 'Zaloguj się do KSeF jako właściciel firmy.'
              : panel.forMe
                ? 'Zaloguj się do KSeF, a aplikacja utworzy Twój własny token w tej firmie.'
                : 'Zaloguj się do KSeF, a aplikacja utworzy token KSeF Twojej firmy.'}
          </DialogDescription>
        </DialogHeader>
        {open && <KsefConnectPanel {...panel} />}
      </DialogContent>
    </Dialog>
  )
}
