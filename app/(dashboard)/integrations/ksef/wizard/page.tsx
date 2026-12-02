'use client'

/**
 * Konfiguracja KSeF (Integracje → KSeF → „Ustaw zakres pobierania”).
 * Jedna strona: prawdziwy stan połączenia z bazy, „Połącz z KSeF” (Profil Zaufany / podpis /
 * token / certyfikat, uprawnienia nadają się same), link dla klienta, zakres pobierania
 * i – schowane – ręczne nadanie uprawnień w portalu KSeF.
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Link2,
  Loader2,
  PlugZap,
  RefreshCw,
  Send,
  XCircle,
} from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { useApp } from '@/lib/context'
import { KSEF_ENTITY_ACTIVE, KSEF_ENTITY_TARGET, KSEF_GRANT_TARGET, KSEF_PORTAL_URL } from '@/lib/ksef/grant-target'
import { KSEF_SUBJECTS, KSEF_SUBJECT_LABEL, type KsefSubject } from '@/lib/ksef/subjects'
import { KsefConnectDialog } from '@/components/ksef/ksef-connect-panel'

const KSEF_FIRST_DAY = '2026-02-01'
const todayIso = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' })
const monthStartIso = () => `${todayIso().slice(0, 8)}01`

const SUBJECT_HINT: Record<KsefSubject, string> = {
  Subject1: 'Faktury wystawione przez firmę',
  Subject2: 'Faktury kosztowe, w których firma jest nabywcą',
  Subject3: 'Firma jest na fakturze jako np. odbiorca, płatnik albo członek grupy VAT – nie liczy się sama jako koszt',
  SubjectAuthorized: 'Firma jest upoważniona do faktury (np. przedstawiciel) – nie liczy się sama jako koszt',
}

/** Komu nadać uprawnienia ręcznie: podmiot (NIP V-Task), gdy skonfigurowany, inaczej osoba (PESEL) */
const GRANTEE = KSEF_ENTITY_ACTIVE
  ? { name: KSEF_ENTITY_TARGET.name, idLabel: 'NIP', id: KSEF_ENTITY_TARGET.nip, kind: '„Podmiotowi” (uprawnienia do obsługi faktur)' }
  : { name: KSEF_GRANT_TARGET.name, idLabel: 'PESEL', id: KSEF_GRANT_TARGET.pesel, kind: '„Osobie fizycznej do pracy w KSeF”' }

type Integration = {
  id?: string
  connection_status?: string | null
  can_receive_invoices?: boolean | null
  can_send_invoices?: boolean | null
  last_verified_at?: string | null
  last_sync_at?: string | null
  last_error?: string | null
  sync_subject_types?: KsefSubject[] | null
  sync_start_date?: string | null
}

type View = 'connected' | 'no_permission' | 'error' | 'not_connected'

function viewOf(i: Integration | null): View {
  if (!i?.id) return 'not_connected'
  const s = i.connection_status
  if (s === 'connected' && (i.can_receive_invoices || i.can_send_invoices)) return 'connected'
  if (s === 'no_permission' || s === 'connected') return 'no_permission'
  if (s === 'auth_error' || s === 'sync_error' || s === 'disconnected') return 'error'
  return 'not_connected'
}

const VIEW: Record<View, { label: string; hint: string; tone: string; Icon: typeof CheckCircle2 }> = {
  connected: { label: 'Połączono z KSeF', hint: 'Faktury pobierają się same każdego ranka.', tone: 'border-green-500/40 bg-green-500/5', Icon: CheckCircle2 },
  no_permission: {
    label: 'Brak uprawnień w KSeF',
    hint: 'Firma nie dała biuru dostępu albo go odebrała. Połącz ją z KSeF – uprawnienia nadadzą się same.',
    tone: 'border-amber-500/40 bg-amber-500/5',
    Icon: AlertTriangle,
  },
  error: { label: 'Błąd połączenia', hint: 'Sprawdź połączenie jeszcze raz. Jeśli błąd się powtarza, połącz firmę od nowa.', tone: 'border-red-500/40 bg-red-500/5', Icon: XCircle },
  not_connected: { label: 'Nie połączono', hint: 'Połącz firmę z KSeF – zajmie to kilka minut.', tone: 'border-border', Icon: PlugZap },
}

const fmt = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'

async function copyText(text: string, ok: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(ok)
  } catch {
    toast.error('Nie udało się skopiować – zaznacz i skopiuj ręcznie')
  }
}

export default function KsefConfigWizardPage() {
  const { activeCompany } = useApp()
  const [integration, setIntegration] = useState<Integration | null>(null)
  const [loading, setLoading] = useState(true)
  const [checking, setChecking] = useState(false)
  const [checkResult, setCheckResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [connectOpen, setConnectOpen] = useState(false)
  const [linkLoading, setLinkLoading] = useState(false)
  const [clientLink, setClientLink] = useState<string | null>(null)
  const [subjects, setSubjects] = useState<KsefSubject[]>([...KSEF_SUBJECTS])
  const [startMode, setStartMode] = useState<'all' | 'month' | 'date'>('all')
  const [startDate, setStartDate] = useState(monthStartIso())
  const [savingSettings, setSavingSettings] = useState(false)

  // /integrations/ksef/wizard?polacz=1 – od razu okno „Połącz z KSeF”
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('polacz') === '1') setConnectOpen(true)
  }, [])

  const load = useCallback(async () => {
    if (!activeCompany?.id) return
    setLoading(true)
    try {
      const res = await fetch(`/api/integrations/ksef?company_id=${activeCompany.id}`)
      const data = res.ok ? await res.json() : null
      const i: Integration | null = data?.integration ?? null
      setIntegration(i)
      const saved = i?.sync_subject_types
      setSubjects(saved?.length ? KSEF_SUBJECTS.filter(x => saved.includes(x)) : [...KSEF_SUBJECTS])
      const sd = i?.sync_start_date
      if (!sd) setStartMode('all')
      else {
        setStartMode(sd === monthStartIso() ? 'month' : 'date')
        setStartDate(sd)
      }
    } finally {
      setLoading(false)
    }
  }, [activeCompany?.id])

  useEffect(() => {
    setIntegration(null)
    setCheckResult(null)
    setClientLink(null)
    load()
  }, [load])

  const checkConnection = async () => {
    if (!activeCompany?.id) return
    setChecking(true)
    setCheckResult(null)
    try {
      const res = await fetch('/api/integrations/ksef', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: activeCompany.id, action: 'test_connection' }),
      })
      const data = await res.json().catch(() => ({}))
      setCheckResult({ ok: !!data.success, message: data.message || data.error || (data.success ? 'Połączono' : 'Błąd połączenia') })
    } catch {
      setCheckResult({ ok: false, message: 'Błąd sieci – spróbuj ponownie' })
    } finally {
      setChecking(false)
      load()
    }
  }

  const makeClientLink = async () => {
    if (!activeCompany?.id) return
    setLinkLoading(true)
    try {
      const res = await fetch('/api/ksef/auth/generate-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: activeCompany.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.authUrl) throw new Error(data.error || 'Nie udało się utworzyć linku')
      setClientLink(data.authUrl)
      await copyText(data.authUrl, 'Link skopiowany – wyślij go klientowi (ważny 24 godziny)')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLinkLoading(false)
    }
  }

  const toggleSubject = (x: KsefSubject) =>
    setSubjects(prev => (prev.includes(x) ? prev.filter(y => y !== x) : KSEF_SUBJECTS.filter(y => y === x || prev.includes(y))))

  const view = viewOf(integration)

  const saveSyncSettings = async () => {
    if (!activeCompany?.id) return
    if (!subjects.length) {
      toast.error('Zaznacz co najmniej jeden typ faktur')
      return
    }
    const start = startMode === 'all' ? null : startMode === 'month' ? monthStartIso() : startDate
    setSavingSettings(true)
    try {
      const res = await fetch('/api/integrations/ksef', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: activeCompany.id,
          action: 'save_sync_settings',
          sync_subject_types: subjects.length === KSEF_SUBJECTS.length ? null : subjects,
          sync_start_date: start,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Nie udało się zapisać ustawień')
      toast.success('Ustawienia pobierania zapisane')
      if (view === 'connected') {
        const sync = await fetch('/api/ksef/inbox/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ company_id: activeCompany.id, mode: 'recent' }),
        })
        const r = await sync.json().catch(() => ({}))
        if (sync.ok) toast.success(`Pobrano z KSeF: ${r.fetched ?? 0}, nowych ${r.created ?? 0}`)
        else toast.warning(r.message || r.error || 'Pobieranie z KSeF nie powiodło się – spróbuj później')
      }
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSavingSettings(false)
    }
  }

  if (!activeCompany) {
    return (
      <Alert>
        <AlertTriangle className="h-4 w-4" />
        <AlertDescription>Wybierz firmę, aby skonfigurować KSeF.</AlertDescription>
      </Alert>
    )
  }

  const v = VIEW[view]
  const noNip = !activeCompany.nip

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-6">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-2 mb-2">
          <Link href="/integrations/ksef">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Integracja KSeF
          </Link>
        </Button>
        <h1 className="text-2xl font-bold">Konfiguracja KSeF</h1>
        <p className="text-sm text-muted-foreground mt-1">
          {activeCompany.name} · NIP <span className="font-mono">{activeCompany.nip || 'nie podano'}</span>
        </p>
      </div>

      {/* Stan połączenia */}
      <Card className={v.tone}>
        <CardContent className="p-5 space-y-4">
          {loading && !integration ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Sprawdzam stan połączenia…
            </div>
          ) : (
            <>
              <div className="flex items-start gap-3">
                <v.Icon className={`h-6 w-6 shrink-0 mt-0.5 ${view === 'connected' ? 'text-green-600' : view === 'error' ? 'text-red-600' : view === 'no_permission' ? 'text-amber-500' : 'text-muted-foreground'}`} />
                <div className="min-w-0">
                  <p className="text-lg font-semibold">{v.label}</p>
                  <p className="text-sm text-muted-foreground">{v.hint}</p>
                </div>
              </div>

              {integration?.id && (
                <div className="grid gap-2 sm:grid-cols-3 text-sm">
                  <div className="rounded-md border bg-background/60 p-2">
                    <p className="text-xs text-muted-foreground">Uprawnienia</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      <Badge variant={integration.can_receive_invoices ? 'default' : 'outline'}>{integration.can_receive_invoices ? '✓' : '✗'} pobieranie</Badge>
                      <Badge variant={integration.can_send_invoices ? 'default' : 'outline'}>{integration.can_send_invoices ? '✓' : '✗'} wystawianie</Badge>
                    </div>
                  </div>
                  <div className="rounded-md border bg-background/60 p-2">
                    <p className="text-xs text-muted-foreground">Ostatnie sprawdzenie</p>
                    <p className="mt-1">{fmt(integration.last_verified_at)}</p>
                  </div>
                  <div className="rounded-md border bg-background/60 p-2">
                    <p className="text-xs text-muted-foreground">Ostatnie pobranie faktur</p>
                    <p className="mt-1">{fmt(integration.last_sync_at)}</p>
                  </div>
                </div>
              )}

              {checkResult ? (
                <Alert variant={checkResult.ok ? 'default' : 'destructive'}>
                  {checkResult.ok ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                  <AlertDescription>{checkResult.message}</AlertDescription>
                </Alert>
              ) : (
                view !== 'connected' &&
                integration?.last_error && <p className="text-xs text-muted-foreground break-words">Ostatni błąd: {integration.last_error}</p>
              )}

              <div className="grid gap-2 sm:grid-cols-3">
                <Button onClick={() => setConnectOpen(true)} disabled={noNip} variant={view === 'connected' ? 'outline' : 'default'}>
                  <Link2 className="h-4 w-4 mr-2" />
                  {view === 'connected' ? 'Połącz ponownie' : 'Połącz z KSeF'}
                </Button>
                <Button onClick={checkConnection} disabled={checking || noNip} variant="outline">
                  {checking ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
                  Sprawdź połączenie
                </Button>
                <Button onClick={makeClientLink} disabled={linkLoading || noNip} variant="outline">
                  {linkLoading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Send className="h-4 w-4 mr-2" />}
                  Wyślij link klientowi
                </Button>
              </div>
              {noNip && <p className="text-xs text-red-600">Uzupełnij NIP firmy, żeby połączyć ją z KSeF.</p>}
              {clientLink && (
                <div className="rounded-md border bg-background/60 p-3 text-xs space-y-2">
                  <p className="text-muted-foreground">
                    Link dla klienta, ważny 24 godziny. Klient otwiera go bez logowania do aplikacji i łączy firmę z KSeF Profilem Zaufanym.
                  </p>
                  <div className="flex items-center gap-2">
                    <p className="font-mono break-all flex-1">{clientLink}</p>
                    <Button size="sm" variant="ghost" onClick={() => copyText(clientLink, 'Link skopiowany')} aria-label="Skopiuj link">
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              )}
              {view === 'connected' && (
                <Button asChild variant="link" className="h-auto p-0">
                  <Link href="/ksef">
                    <Download className="h-4 w-4 mr-1" />
                    Zobacz faktury z KSeF
                  </Link>
                </Button>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <KsefConnectDialog
        open={connectOpen}
        onOpenChange={setConnectOpen}
        companyId={activeCompany.id}
        companyName={activeCompany.name}
        nip={activeCompany.nip || ''}
        onConnected={r => {
          if (r.connected) toast.success('Firma połączona z KSeF')
          setCheckResult(null)
          load()
        }}
      />

      {/* Zakres pobierania */}
      <Card>
        <CardContent className="p-5 space-y-3">
          <div>
            <h2 className="text-lg font-semibold">Zakres pobierania</h2>
            <p className="text-sm text-muted-foreground">Które faktury pobierać z KSeF i od kiedy.</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {KSEF_SUBJECTS.map(x => (
              <label key={x} className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer ${subjects.includes(x) ? 'border-primary/50 bg-primary/5' : ''}`}>
                <input type="checkbox" checked={subjects.includes(x)} onChange={() => toggleSubject(x)} className="mt-1" />
                <div>
                  <p className="font-medium text-sm">{x === 'Subject1' ? 'Sprzedażowe' : x === 'Subject2' ? 'Zakupowe' : KSEF_SUBJECT_LABEL[x]}</p>
                  <p className="text-xs text-muted-foreground">{SUBJECT_HINT[x]}</p>
                </div>
              </label>
            ))}
          </div>
          <p className="text-sm font-medium pt-1">Data startu pobierania</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {([
              ['all', 'Wszystkie (od 1.02.2026)'],
              ['month', 'Od początku miesiąca'],
              ['date', 'Od wskazanej daty'],
            ] as const).map(([val, label]) => (
              <label key={val} className={`flex items-center gap-2 rounded-lg border p-3 cursor-pointer ${startMode === val ? 'border-primary bg-primary/5' : ''}`}>
                <input type="radio" name="ksef-start" checked={startMode === val} onChange={() => setStartMode(val)} />
                <span className="text-sm">{label}</span>
              </label>
            ))}
          </div>
          {startMode === 'date' && (
            <input
              type="date"
              value={startDate}
              min={KSEF_FIRST_DAY}
              max={todayIso()}
              onChange={e => setStartDate(e.target.value)}
              className="h-9 rounded-md border bg-background px-3 text-sm"
            />
          )}
          <p className="text-xs text-muted-foreground">
            Starszych faktur aplikacja nie pobierze sama. Można je pobrać później ręcznie w Fakturach (pobieranie za wybrany okres).
          </p>
          <Button onClick={saveSyncSettings} disabled={savingSettings || !integration?.id} className="w-full sm:w-auto">
            {savingSettings ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}
            {view === 'connected' ? 'Zapisz i pobierz faktury' : 'Zapisz ustawienia'}
          </Button>
          {!integration?.id && <p className="text-xs text-muted-foreground">Ustawienia zapiszesz po połączeniu firmy z KSeF.</p>}
        </CardContent>
      </Card>

      {/* Ręcznie w portalu KSeF */}
      <details className="rounded-xl border bg-card p-5 text-sm">
        <summary className="cursor-pointer font-medium">Wolisz nadać uprawnienia ręcznie w portalu KSeF?</summary>
        <div className="mt-3 space-y-3">
          <div className="rounded-md border bg-muted/40 p-3">
            <p className="text-xs text-muted-foreground">Dane biura do nadania uprawnień</p>
            <p className="font-medium">{GRANTEE.name}</p>
            <p className="font-mono">
              {GRANTEE.idLabel}: {GRANTEE.id}
            </p>
            <Button
              size="sm"
              variant="outline"
              className="mt-2"
              onClick={() => copyText(`${GRANTEE.name}\n${GRANTEE.idLabel}: ${GRANTEE.id}`, 'Dane biura skopiowane')}
            >
              <Copy className="h-4 w-4 mr-2" />
              Skopiuj dane biura
            </Button>
          </div>
          <ol className="list-decimal list-inside space-y-1 text-muted-foreground">
            <li>
              Zaloguj się do{' '}
              <a href={KSEF_PORTAL_URL} target="_blank" rel="noopener noreferrer" className="underline">
                portalu KSeF <ExternalLink className="inline h-3 w-3" />
              </a>{' '}
              i wybierz firmę (NIP {activeCompany.nip || '…'}).
            </li>
            <li>
              „Uprawnienia → Nadaj uprawnienie” → {GRANTEE.kind}, {GRANTEE.idLabel} {GRANTEE.id}.
            </li>
            <li>Zaznacz wystawianie faktur i przeglądanie faktur, zapisz.</li>
            <li>Wróć tutaj i kliknij „Sprawdź połączenie”.</li>
          </ol>
        </div>
      </details>
    </div>
  )
}
