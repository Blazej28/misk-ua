'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, CheckCircle2, Clock, KeyRound, Loader2, RefreshCw, ShieldCheck, Trash2, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { KsefConnectDialog } from '@/components/ksef/ksef-connect-panel'

export interface KsefAccessRow {
  id: string | null
  source: 'company_token' | 'accountant_cert' | 'user_token' | 'platform'
  who: string
  read: boolean | null
  write: boolean | null
  checked: boolean
  permissions: string[]
  checkedAt: string | null
  validUntil: string | null
  addedBy: string | null
  addedAt: string | null
  error: string | null
  note: string
  canRemove: boolean
}

export interface KsefAccess {
  rows: KsefAccessRow[]
  canDownload: boolean
  downloadVia: string | null
  canSend: boolean
  sendVia: string | null
  sendMissing: boolean
  sendOwnTokenOnly: boolean
  me: { isAccountant: boolean; hasCert: boolean; canManageToken: boolean; hasOwnToken: boolean; ownTokenCanSend: boolean; sendPassUntil?: string | null; authorOfCompanyToken?: boolean }
  sendPasses?: KsefSendPass[]
  members?: { userId: string; name: string; hasOwnToken: boolean }[]
}

export interface KsefSendPass {
  id: string
  userId: string
  userName: string | null
  grantedByName: string | null
  reason: string | null
  validUntil: string
  createdAt: string
  revokedAt: string | null
  revokedByName: string | null
  usedCount: number
  lastUsedAt: string | null
  active: boolean
}

const PASS_HOURS: { hours: number; label: string }[] = [
  { hours: 1, label: '1 godzina' },
  { hours: 4, label: '4 godziny' },
  { hours: 8, label: '8 godzin' },
  { hours: 24, label: '1 dzień' },
  { hours: 72, label: '3 dni' },
]

const fmtTime = (d: string | null) => (d ? new Date(d).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) : '–')

const PERM_PL: Record<string, string> = {
  Owner: 'właściciel (pełny dostęp)',
  InvoiceRead: 'przeglądanie faktur',
  InvoiceWrite: 'wystawianie faktur',
  CredentialsManage: 'zarządzanie uprawnieniami (dalsze nadawanie)',
  CredentialsRead: 'przeglądanie uprawnień',
  Introspection: 'historia sesji (UPO)',
  SubunitManage: 'jednostki podrzędne',
  EnforcementOperations: 'egzekucja',
}

const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString('pl-PL') : '–')

export const SEND_OWN_MISSING_TEXT =
  'Brak Twojej integracji z KSeF na wysyłanie faktur. W tej firmie każda osoba wysyła faktury własnym tokenem KSeF – dodaj go w Integracje → KSeF → „Mój token KSeF” albo poproś właściciela o tymczasową zgodę na wysyłkę tokenem firmy.'

export const SEND_MISSING_TEXT =
  'Brak integracji z KSeF na wysyłanie faktur. Pobieranie może działać przez certyfikat księgowej, ale wysłać fakturę z tej firmy można dopiero po wklejeniu jej własnego tokenu KSeF z uprawnieniem do wystawiania faktur.'

async function api(method: string, url: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data?.success === false) throw new Error(data?.error || 'Błąd')
  return data as KsefAccess & { read?: boolean; write?: boolean }
}

function Mark({ v }: { v: boolean | null }) {
  if (v === null) return <span className="text-muted-foreground">nie sprawdzono</span>
  return v ? (
    <span className="inline-flex items-center gap-1 text-green-700 dark:text-green-400"><CheckCircle2 className="h-4 w-4" /> tak</span>
  ) : (
    <span className="inline-flex items-center gap-1 text-red-600"><XCircle className="h-4 w-4" /> nie</span>
  )
}

const readFile = (f: File | undefined) => (f ? f.text() : Promise.resolve(''))

/** Integracje → KSeF: „Kto ma jaki dostęp do KSeF”, wklejenie tokenu firmy, certyfikat księgowej. */
export function KsefAccessCard({ companyId, companyName, nip }: { companyId?: string; companyName?: string; nip?: string | null }) {
  const [data, setData] = useState<KsefAccess | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [token, setToken] = useState('')
  const [certFile, setCertFile] = useState<File>()
  const [keyFile, setKeyFile] = useState<File>()
  const [password, setPassword] = useState('')
  const [consent, setConsent] = useState(true)
  const [myToken, setMyToken] = useState('')
  const [myConnectOpen, setMyConnectOpen] = useState(false)
  const [passUser, setPassUser] = useState('')
  const [passHours, setPassHours] = useState(4)
  const [passReason, setPassReason] = useState('')

  const load = useCallback(async () => {
    if (!companyId) return
    try {
      setData(await api('GET', `/api/ksef/credentials?companyId=${encodeURIComponent(companyId)}`))
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [companyId])

  useEffect(() => {
    setData(null)
    load()
  }, [load])

  const run = async (key: string, fn: () => Promise<KsefAccess & { read?: boolean; write?: boolean }>, ok: (d: KsefAccess & { read?: boolean; write?: boolean }) => string) => {
    setBusy(key)
    try {
      const d = await fn()
      setData(d)
      toast.success(ok(d))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  if (!companyId) return null

  const saveToken = () =>
    run('token', () => api('POST', '/api/ksef/credentials', { companyId, action: 'company_token', token }), d => {
      setToken('')
      return `Token zapisany: pobieranie ${d.read ? 'tak' : 'nie'}, wysyłka ${d.write ? 'tak' : 'nie'}`
    })

  const saveMyToken = () =>
    run('mytoken', () => api('POST', '/api/ksef/credentials', { companyId, action: 'user_token', token: myToken }), d => {
      setMyToken('')
      return `Twój token zapisany: wysyłka ${d.write ? 'tak' : 'nie (brak uprawnienia do wystawiania faktur)'}`
    })

  const setOwnOnly = (v: boolean) =>
    run('ownonly', () => api('POST', '/api/ksef/credentials', { companyId, action: 'settings', sendOwnTokenOnly: v }), () =>
      v ? 'Od teraz każdy wysyła faktury do KSeF własnym tokenem' : 'Wysyłka także tokenem firmy',
    )

  const givePass = () =>
    run('pass', () => api('POST', '/api/ksef/credentials', { companyId, action: 'send_pass', userId: passUser, hours: passHours, reason: passReason }), () => {
      setPassUser('')
      setPassReason('')
      return 'Zgoda dana – ta osoba może teraz wysyłać faktury tokenem firmy'
    })

  const sendText = data?.sendOwnTokenOnly ? SEND_OWN_MISSING_TEXT : SEND_MISSING_TEXT

  const saveCert = async () => {
    const [certPem, keyPem] = await Promise.all([readFile(certFile), readFile(keyFile)])
    await run('cert', () => api('POST', '/api/ksef/credentials', { companyId, action: 'accountant_cert', certPem, keyPem, password, consent }), d => {
      setPassword('')
      return `Certyfikat zapisany: w tej firmie pobieranie ${d.read ? 'tak' : 'nie'}, wysyłka ${d.write ? 'tak' : 'nie'}`
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <ShieldCheck className="h-5 w-5" /> Kto ma jaki dostęp do KSeF
        </CardTitle>
        <CardDescription>
          Firma łączy się z KSeF swoim tokenem, każda osoba może mieć własny token, a księgowa swój certyfikat. MiSK nie jest pośrednikiem w KSeF.
          Przy każdej wysyłce i pobraniu program loguje się do KSeF na nowo i sprawdza aktualne uprawnienia.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {error && <p className="text-sm text-destructive">{error}</p>}
        {!data && !error && (
          <p className="flex items-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Wczytywanie…</p>
        )}
        {data && (
          <>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className={`rounded-lg border p-3 text-sm ${data.canDownload ? 'border-green-300 bg-green-50 dark:bg-green-950/20' : 'border-amber-300 bg-amber-50 dark:bg-amber-950/20'}`}>
                <p className="font-medium">Pobieranie faktur: {data.canDownload ? 'działa' : 'brak'}</p>
                <p className="text-muted-foreground">{data.downloadVia ?? 'Wklej token KSeF firmy albo poproś księgową o podłączenie certyfikatu.'}</p>
              </div>
              <div className={`rounded-lg border p-3 text-sm ${data.canSend ? 'border-green-300 bg-green-50 dark:bg-green-950/20' : 'border-red-300 bg-red-50 text-red-800 dark:bg-red-950/20 dark:text-red-300'}`}>
                <p className="font-medium">Wysyłanie faktur: {data.canSend ? 'działa' : 'brak integracji'}</p>
                <p>{data.canSend ? `${data.sendVia}${data.sendOwnTokenOnly ? ' (Twój własny dostęp)' : ''}` : sendText}</p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="text-left text-muted-foreground">
                  <tr className="border-b">
                    <th className="py-2 pr-3 font-medium">Kto</th>
                    <th className="py-2 pr-3 font-medium">Pobieranie</th>
                    <th className="py-2 pr-3 font-medium">Wysyłanie</th>
                    <th className="py-2 pr-3 font-medium">Uprawnienia w KSeF</th>
                    <th className="py-2 pr-3 font-medium">Ważny do</th>
                    <th className="py-2 pr-3 font-medium">Sprawdzono</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.rows.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-3 text-muted-foreground">Ta firma nie ma jeszcze żadnego połączenia z KSeF.</td>
                    </tr>
                  )}
                  {data.rows.map((r, i) => (
                    <tr key={r.id ?? `p-${i}`} className="align-top">
                      <td className="py-2 pr-3">
                        <p className="font-medium">{r.who}</p>
                        <p className="text-xs text-muted-foreground">{r.note}</p>
                        {r.error && <p className="text-xs text-red-600">Ostatni błąd: {r.error}</p>}
                      </td>
                      <td className="py-2 pr-3"><Mark v={r.read} /></td>
                      <td className="py-2 pr-3"><Mark v={r.write} /></td>
                      <td className="py-2 pr-3 text-xs">{r.permissions.length ? r.permissions.map(p => PERM_PL[p] ?? p).join(', ') : '–'}</td>
                      <td className="py-2 pr-3">{r.validUntil ? fmt(r.validUntil) : r.source === 'company_token' || r.source === 'user_token' ? 'nieznana' : '–'}</td>
                      <td className="py-2 pr-3">{fmt(r.checkedAt)}</td>
                      <td className="py-2 text-right">
                        {r.canRemove && r.id && (
                          <Button
                            size="icon"
                            variant="ghost"
                            title="Usuń to połączenie z MiSK"
                            disabled={!!busy}
                            onClick={() => run(`del-${r.id}`, () => api('DELETE', `/api/ksef/credentials?companyId=${encodeURIComponent(companyId)}&id=${r.id}`), () => 'Połączenie usunięte z MiSK')}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Button size="sm" variant="outline" disabled={!!busy} onClick={() => run('check', () => api('POST', '/api/ksef/credentials', { companyId, action: 'check' }), () => 'Dostępy sprawdzone w KSeF')}>
              {busy === 'check' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />} Sprawdź dostępy w KSeF
            </Button>

            {data.me.canManageToken && (
              <label className="flex items-start gap-2 rounded-lg border p-3 text-sm">
                <Checkbox checked={data.sendOwnTokenOnly} disabled={!!busy} onCheckedChange={v => setOwnOnly(v === true)} className="mt-0.5" />
                <span>
                  <span className="font-medium">Wysyłka tylko własnym tokenem</span>
                  <span className="block text-muted-foreground">
                    Każda osoba wysyła faktury do KSeF swoim tokenem („Mój token KSeF”), a KSeF zapisuje ją jako wysyłającą. Osoba bez własnego tokena
                    z prawem wystawiania nie wyśle faktury i zobaczy czerwony komunikat (chyba że dasz jej tymczasową zgodę). Token firmy dalej służy do pobierania faktur, a wysyła nim tylko osoba, która go dodała (jego autor w KSeF).
                  </span>
                </span>
              </label>
            )}

            {data.me.canManageToken && data.sendOwnTokenOnly && (
              <div className="space-y-2 rounded-lg border p-3">
                <p className="flex items-center gap-2 font-medium"><Clock className="h-4 w-4" /> Tymczasowa zgoda na wysyłkę tokenem firmy</p>
                <p className="text-sm text-muted-foreground">
                  W pilnej sytuacji pozwól osobie bez własnego tokena KSeF wysyłać faktury tokenem firmy przez wybrany czas. W KSeF te wysyłki
                  będą zapisane na autora tokena firmy. Każda zgoda zostaje w historii poniżej: kto dał, komu, do kiedy i ile razy jej użyto.
                </p>
                <div className="grid gap-2 sm:grid-cols-[1fr_auto_1fr_auto]">
                  <select
                    aria-label="Osoba"
                    className="h-9 min-w-0 rounded-md border bg-background px-2 text-sm"
                    value={passUser}
                    onChange={e => setPassUser(e.target.value)}
                  >
                    <option value="">Wybierz osobę…</option>
                    {(data.members ?? []).map(m => (
                      <option key={m.userId} value={m.userId}>
                        {m.name}
                        {m.hasOwnToken ? ' (ma własny token)' : ''}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Na jak długo"
                    className="h-9 rounded-md border bg-background px-2 text-sm"
                    value={passHours}
                    onChange={e => setPassHours(Number(e.target.value))}
                  >
                    {PASS_HOURS.map(h => (
                      <option key={h.hours} value={h.hours}>{h.label}</option>
                    ))}
                  </select>
                  <Input value={passReason} onChange={e => setPassReason(e.target.value)} placeholder="Powód (opcjonalnie)" />
                  <Button disabled={!!busy || !passUser} onClick={givePass}>
                    {busy === 'pass' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Daj zgodę
                  </Button>
                </div>
                {(data.sendPasses ?? []).length > 0 && (
                  <ul className="divide-y text-sm">
                    {(data.sendPasses ?? []).map(p => (
                      <li key={p.id} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between">
                        <span className="min-w-0 break-words">
                          <span className="font-medium">{p.userName ?? 'Osoba'}</span>{' '}
                          {p.active ? (
                            <span className="text-green-700 dark:text-green-400">ważna do {fmtTime(p.validUntil)}</span>
                          ) : p.revokedAt ? (
                            <span className="text-muted-foreground">cofnięta {fmtTime(p.revokedAt)}{p.revokedByName ? ` (${p.revokedByName})` : ''}</span>
                          ) : (
                            <span className="text-muted-foreground">wygasła {fmtTime(p.validUntil)}</span>
                          )}
                          <span className="block text-xs text-muted-foreground">
                            Dał(a): {p.grantedByName ?? '–'}, {fmtTime(p.createdAt)}
                            {p.reason ? ` · Powód: ${p.reason}` : ''} · Użyto: {p.usedCount}
                            {p.lastUsedAt ? ` (ostatnio ${fmtTime(p.lastUsedAt)})` : ''}
                          </span>
                        </span>
                        {p.active && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!!busy}
                            onClick={() => run(`unpass-${p.id}`, () => api('POST', '/api/ksef/credentials', { companyId, action: 'send_pass_revoke', id: p.id }), () => 'Zgoda cofnięta')}
                          >
                            Cofnij zgodę
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="space-y-2 rounded-lg border p-3">
              <p className="flex items-center gap-2 font-medium"><KeyRound className="h-4 w-4" /> Mój token KSeF</p>
              {data.me.authorOfCompanyToken && !data.me.ownTokenCanSend && (
                <p className="text-sm text-green-700 dark:text-green-400">
                  Token firmy dodałeś(-aś) Ty, więc w KSeF jesteś jego autorem. Wysyłasz nim faktury jak własnym tokenem – także przy „Wysyłka tylko własnym tokenem”.
                  Osobny „Mój token KSeF” nie jest Ci potrzebny.
                </p>
              )}
              {data.me.sendPassUntil && !data.me.ownTokenCanSend && (
                <p className="text-sm text-green-700 dark:text-green-400">
                  Masz tymczasową zgodę właściciela na wysyłkę tokenem firmy do {fmtTime(data.me.sendPassUntil)}.
                </p>
              )}
              <p className="text-sm text-muted-foreground">
                {data.me.hasOwnToken
                  ? data.me.ownTokenCanSend
                    ? 'Masz własny token w tej firmie. Faktury, które wyślesz, KSeF zapisze na Ciebie. Nowy token zastąpi obecny.'
                    : 'Masz własny token, ale bez prawa wystawiania faktur albo z błędem (szczegóły w tabeli). Poproś właściciela o uprawnienie w KSeF i dodaj token jeszcze raz.'
                  : 'Własny token sprawia, że faktury, które wysyłasz, KSeF zapisuje na Ciebie. Właściciel musi wcześniej nadać Ci w KSeF uprawnienia (Uprawnienia → Nadaj uprawnienie → osobie, Twój PESEL: przeglądanie i wystawianie faktur).'}
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button variant="outline" disabled={!!busy || !nip} onClick={() => setMyConnectOpen(true)}>
                  <ShieldCheck className="mr-2 h-4 w-4" /> Utwórz przez Profil Zaufany
                </Button>
                <Input value={myToken} onChange={e => setMyToken(e.target.value)} placeholder="albo wklej swój token KSeF" autoComplete="off" />
                <Button disabled={!!busy || myToken.trim().length < 20} onClick={saveMyToken}>
                  {busy === 'mytoken' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz mój token
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Token wklejany generujesz w Aplikacji Podatnika KSeF po zalogowaniu się swoim Profilem Zaufanym, w kontekście NIP tej firmy: „Tokeny” → „Generuj token”.
                MiSK sprawdza go w KSeF i zapisuje zaszyfrowany.
              </p>
            </div>
            <KsefConnectDialog
              open={myConnectOpen}
              onOpenChange={setMyConnectOpen}
              companyId={companyId}
              companyName={companyName ?? ''}
              nip={nip ?? ''}
              forMe
              onConnected={() => load()}
            />

            {data.me.canManageToken && (
              <div className="space-y-2 rounded-lg border p-3">
                <p className="flex items-center gap-2 font-medium"><KeyRound className="h-4 w-4" /> Wklej token KSeF firmy</p>
                <ol className="list-decimal space-y-0.5 pl-5 text-sm text-muted-foreground">
                  <li>Zaloguj się do <a className="underline" href="https://ap.ksef.mf.gov.pl/web/" target="_blank" rel="noopener noreferrer">Aplikacji Podatnika KSeF</a> jako firma (Profil Zaufany właściciela albo podpis).</li>
                  <li>„Tokeny” → „Generuj token”, zaznacz „przeglądanie faktur” i „wystawianie faktur”, nazwij go np. „MiSK”.</li>
                  <li>Skopiuj token (KSeF pokazuje go tylko raz) i wklej poniżej.</li>
                </ol>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input value={token} onChange={e => setToken(e.target.value)} placeholder="Token KSeF" autoComplete="off" />
                  <Button disabled={!!busy || token.trim().length < 20} onClick={saveToken}>
                    {busy === 'token' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz token
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">MiSK sprawdza token w KSeF i zapisuje go zaszyfrowany. Token z samym przeglądaniem faktur daje tylko pobieranie.</p>
              </div>
            )}

            {data.me.isAccountant && (
              <div className="space-y-2 rounded-lg border p-3">
                <p className="flex items-center gap-2 font-medium"><KeyRound className="h-4 w-4" /> Mój certyfikat KSeF (księgowa)</p>
                <p className="text-sm text-muted-foreground">
                  {data.me.hasCert
                    ? 'Masz już zapisany certyfikat. Wgranie nowego zastąpi poprzedni (np. po odnowieniu).'
                    : 'Wgraj swój certyfikat KSeF (typ 1, uwierzytelnianie): osobisty albo biura na NIP. Klienci, którzy dali Ci uprawnienia w KSeF, nie muszą nic nadawać ponownie.'}
                </p>
                <div className="grid gap-2 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label htmlFor="ksef-cert">Certyfikat (.crt / .pem)</Label>
                    <Input id="ksef-cert" type="file" accept=".crt,.pem,.cer" onChange={e => setCertFile(e.target.files?.[0])} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="ksef-key">Klucz prywatny (.key / .pem)</Label>
                    <Input id="ksef-key" type="file" accept=".key,.pem" onChange={e => setKeyFile(e.target.files?.[0])} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="ksef-pass">Hasło do klucza</Label>
                    <Input id="ksef-pass" type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="off" />
                  </div>
                </div>
                <label className="flex items-start gap-2 text-sm">
                  <Checkbox checked={consent} onCheckedChange={v => setConsent(v === true)} className="mt-0.5" />
                  <span>Używaj mojego certyfikatu do pobierania faktur moich klientów w MiSK. W KSeF te pobrania są widoczne jako moje logowania. Wysyłka faktur tym certyfikatem tylko wtedy, gdy sama kliknę „Wyślij”.</span>
                </label>
                <Button disabled={!!busy || !certFile || !keyFile} onClick={saveCert}>
                  {busy === 'cert' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz certyfikat
                </Button>
                <p className="text-xs text-muted-foreground">Certyfikat osobisty może wgrać i używać tylko jego właścicielka. MiSK zapisuje go zaszyfrowany; możesz go usunąć w każdej chwili.</p>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}

/** Czerwony pasek nad listą sprzedaży: firma nie ma czym wysyłać faktur do KSeF. */
export function KsefSendMissingBanner({ companyId }: { companyId?: string }) {
  const [missing, setMissing] = useState<string | null>(null)
  useEffect(() => {
    if (!companyId) return
    let alive = true
    fetch(`/api/ksef/credentials?companyId=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => alive && setMissing(d?.success && d.sendMissing ? (d.sendOwnTokenOnly ? SEND_OWN_MISSING_TEXT : SEND_MISSING_TEXT) : null))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [companyId])
  if (!missing) return null
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between dark:bg-red-950/20 dark:text-red-300">
      <p className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {missing}</p>
      <Button asChild size="sm" variant="outline" className="shrink-0">
        <Link href="/integrations/ksef">Zintegruj z KSeF</Link>
      </Button>
    </div>
  )
}
