'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState } from 'react'
import { AlertTriangle, Loader2, ShieldCheck, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { KsefConnectDialog } from '@/components/ksef/ksef-connect-panel'

interface GrantItem {
  id: string
  scope: string
  scopePl: string
  canDelegate: boolean
  startDate: string | null
  description: string | null
}
interface MiskRef {
  userId: string
  name: string
  role: string
  roleLabel: string
  invoices: boolean
  ksef: boolean
}
interface Group {
  key: string
  kind: 'person' | 'entity'
  name: string
  idType: string
  idMasked: string
  permissions: GrantItem[]
  misk: MiskRef | null
}
interface Member extends MiskRef {
  inKsef: boolean
}
interface Data {
  needsLogin: boolean
  groups: Group[]
  members: Member[]
  /** kiedy lista została pobrana z KSeF (zapisana w bazie); brak = jeszcze nie pobrano */
  fetchedAt?: string | null
  source?: 'token' | 'login' | 'auto'
}

async function api(method: string, url: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data?.success === false) throw new Error(data?.error || 'Błąd')
  return data
}

/** Rozbieżności między KSeF a MiSK dla jednej osoby */
function mismatch(g: Group): string[] {
  const out: string[] = []
  const has = (s: string) => g.permissions.some(p => p.scope === s)
  if (g.kind === 'entity') return out
  if (!g.misk) {
    out.push('Ma uprawnienia w KSeF, ale nie ma konta w tej firmie w MiSK (albo inne imię i nazwisko).')
    return out
  }
  if (has('InvoiceWrite') && !g.misk.invoices)
    out.push('W KSeF może wystawiać faktury, w MiSK nie ma „Wystawiania faktur”.')
  if (!has('InvoiceWrite') && g.misk.invoices)
    out.push('W MiSK wystawia faktury, ale w KSeF nie ma „Wystawiania faktur” – nie wyśle faktury własnym tokenem.')
  if (!has('InvoiceRead') && g.misk.ksef) out.push('W MiSK ma KSeF, a w KSeF nie ma „Przeglądania faktur”.')
  return out
}

const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString(APP_LOCALE) : '')
const fmtAt = (d: string) =>
  new Date(d).toLocaleString(APP_LOCALE, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

/** Nowa odpowiedź bez listy (trzeba się zalogować) nie kasuje zapisanej listy – zostaje z ostrzeżeniem */
const merge = (prev: Data | null, next: Data): Data =>
  next.needsLogin && prev?.fetchedAt ? { ...prev, needsLogin: true } : next

/** Konfiguracja KSeF: „Uprawnienia w KSeF i w MiSK” – kto ma co w KSeF, kto co w programie, odebranie uprawnień w KSeF. */
export function KsefPermissionsCard({
  companyId,
  companyName,
  nip,
}: {
  companyId?: string
  companyName?: string
  nip?: string | null
}) {
  const [data, setData] = useState<Data | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loginOpen, setLoginOpen] = useState(false)
  const [revokeIds, setRevokeIds] = useState<string[]>([])
  const [confirm, setConfirm] = useState<{ title: string; ids: string[] } | null>(null)

  // Po wejściu od razu ostatnia lista zapisana w bazie (bez łączenia z KSeF)
  useEffect(() => {
    if (!companyId) return
    let alive = true
    setData(null)
    fetch(`/api/ksef/permissions?companyId=${encodeURIComponent(companyId)}&saved=1`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (alive && d?.saved) setData(prev => prev ?? d)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [companyId])

  if (!companyId) return null

  const load = async () => {
    setBusy(true)
    setError(null)
    try {
      const d = await api('GET', `/api/ksef/permissions?companyId=${encodeURIComponent(companyId)}`)
      setData(prev => merge(prev, d))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const fromLogin = async (r: { grants?: unknown[]; message?: string; tokenSaved?: boolean }) => {
    setLoginOpen(false)
    setRevokeIds([])
    if (r?.tokenSaved) window.dispatchEvent(new CustomEvent('ksef-connection-changed'))
    if (!Array.isArray(r?.grants)) return
    try {
      setData(await api('POST', '/api/ksef/permissions', { companyId, action: 'compare', grants: r.grants }))
      if (r.message) toast.success(r.message)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const revoke = async (ids: string[]) => {
    setConfirm(null)
    setBusy(true)
    try {
      const d = await api('POST', '/api/ksef/permissions', { companyId, action: 'revoke', ids })
      if (d.needsLogin) {
        // Zapisany token firmy nie może zarządzać uprawnieniami – logowanie właściciela
        setRevokeIds(ids)
        setLoginOpen(true)
        return
      }
      setData(prev => merge(prev, d))
      const n = d.revoked?.removed?.length ?? 0
      const f = d.revoked?.failed ?? []
      if (f.length) toast.error(`Odebrano ${n}, nie udało się ${f.length}: ${f[0].error}`)
      else toast.success(`Odebrano w KSeF ${n} uprawnienie(a)`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const askRevoke = (title: string, ids: string[]) => setConfirm({ title, ids })

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Users className="h-4 w-4" /> Uprawnienia w KSeF i w MiSK
        </CardTitle>
        <CardDescription className="text-xs">
          Kto ma jakie uprawnienia w KSeF na NIP tej firmy (osoby i podmioty, np. biuro rachunkowe) i jaki ma dostęp w
          programie. Rozbieżności są zaznaczone. Uprawnienie w KSeF możesz tu odebrać.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={busy} onClick={load}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-2 h-4 w-4" />}{' '}
            {data?.fetchedAt ? 'Odśwież z KSeF' : 'Pobierz uprawnienia z KSeF'}
          </Button>
          {data?.needsLogin && (
            <Button
              disabled={busy || !nip}
              onClick={() => {
                setRevokeIds([])
                setLoginOpen(true)
              }}
            >
              Zaloguj się jako właściciel (Profil Zaufany)
            </Button>
          )}
        </div>
        {data?.fetchedAt && (
          <p className="text-xs text-muted-foreground">
            Pobrano z KSeF: {fmtAt(data.fetchedAt)}
            {data.source === 'auto' ? ' (automatycznie, odświeżamy raz na dobę)' : ''}
          </p>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        {data?.needsLogin && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            {data.fetchedAt ? 'Poniżej ostatnia zapisana lista – nie udało się jej teraz odświeżyć. ' : ''}Zapisany
            token firmy nie ma w KSeF prawa „Przeglądanie uprawnień”. Zaloguj się jako właściciel (Profil Zaufany, token
            albo certyfikat) – jeśli firma nie ma jeszcze połączenia z KSeF, przy okazji zapiszemy token firmy. Na
            stałe: połącz firmę jeszcze raz przez „Połącz z KSeF” (nowy token ma już to prawo).
          </p>
        )}

        {data && (!data.needsLogin || data.fetchedAt) && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-left text-muted-foreground">
                <tr className="border-b">
                  <th className="py-2 pr-3 font-medium">Kto (KSeF)</th>
                  <th className="py-2 pr-3 font-medium">Uprawnienia w KSeF</th>
                  <th className="py-2 pr-3 font-medium">W MiSK</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.groups.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-3 text-muted-foreground">
                      W KSeF nikt nie ma nadanych uprawnień na NIP tej firmy (właściciel JDG ma pełne prawa bez
                      nadawania).
                    </td>
                  </tr>
                )}
                {data.groups.map(g => {
                  const warn = mismatch(g)
                  return (
                    <tr key={g.key} className="align-top">
                      <td className="py-2 pr-3">
                        <p className="font-medium">{g.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {g.kind === 'entity' ? 'Podmiot' : 'Osoba'} · {g.idMasked}
                        </p>
                      </td>
                      <td className="py-2 pr-3">
                        <div className="flex flex-wrap gap-1">
                          {g.permissions.map(p => (
                            <Badge
                              key={p.id}
                              variant="secondary"
                              className="gap-1 font-normal"
                              title={[p.description, p.startDate ? `od ${fmt(p.startDate)}` : '']
                                .filter(Boolean)
                                .join(' · ')}
                            >
                              {p.scopePl}
                              {p.canDelegate && ' (może przekazać dalej)'}
                              <button
                                type="button"
                                className="ml-1 text-muted-foreground hover:text-destructive"
                                aria-label={`Odbierz: ${p.scopePl}`}
                                disabled={busy}
                                onClick={() => askRevoke(`Odebrać „${p.scopePl}” – ${g.name}?`, [p.id])}
                              >
                                ×
                              </button>
                            </Badge>
                          ))}
                        </div>
                        {warn.map(w => (
                          <p key={w} className="mt-1 flex items-start gap-1 text-xs text-amber-700 dark:text-amber-400">
                            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {w}
                          </p>
                        ))}
                      </td>
                      <td className="py-2 pr-3 text-xs">
                        {g.misk ? (
                          <>
                            <p className="font-medium">{g.misk.roleLabel}</p>
                            <p className="text-muted-foreground">
                              Faktury: {g.misk.invoices ? 'tak' : 'nie'} · KSeF: {g.misk.ksef ? 'tak' : 'nie'}
                            </p>
                          </>
                        ) : (
                          <span className="text-muted-foreground">
                            {g.kind === 'entity' ? '–' : 'brak konta w MiSK'}
                          </span>
                        )}
                      </td>
                      <td className="py-2 text-right">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive"
                          disabled={busy}
                          onClick={() =>
                            askRevoke(
                              `Odebrać wszystkie uprawnienia w KSeF – ${g.name}?`,
                              g.permissions.map(p => p.id),
                            )
                          }
                        >
                          Usuń z KSeF
                        </Button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {data && data.members.some(m => !m.inKsef) && (!data.needsLogin || data.fetchedAt) && (
          <div className="rounded-lg border p-3 text-sm">
            <p className="font-medium">W MiSK, bez uprawnień w KSeF</p>
            <ul className="mt-1 space-y-0.5 text-muted-foreground">
              {data.members
                .filter(m => !m.inKsef)
                .map(m => (
                  <li key={m.userId}>
                    {m.name} – {m.roleLabel}
                    {m.invoices
                      ? ' (wystawia faktury w MiSK; do wysyłki własnym tokenem potrzebuje w KSeF „Wystawiania faktur”)'
                      : ''}
                  </li>
                ))}
            </ul>
            <p className="mt-1 text-xs text-muted-foreground">
              Właściciel JDG ma w KSeF pełne prawa bez nadawania, więc może tu nie występować. Osoby łączymy po imieniu
              i nazwisku.
            </p>
          </div>
        )}
      </CardContent>

      <AlertDialog open={!!confirm} onOpenChange={o => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.title}</AlertDialogTitle>
            <AlertDialogDescription>
              Uprawnienie zostanie odebrane w KSeF od razu. Tego nie da się cofnąć – żeby przywrócić dostęp, trzeba go
              nadać od nowa w Aplikacji Podatnika KSeF. Jeśli zapisany token nie może zarządzać uprawnieniami, poprosimy
              o zalogowanie się jako właściciel.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Anuluj</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => confirm && revoke(confirm.ids)}
            >
              Odbierz w KSeF
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <KsefConnectDialog
        open={loginOpen}
        onOpenChange={setLoginOpen}
        companyId={companyId}
        companyName={companyName ?? ''}
        nip={nip ?? ''}
        manage
        revokeIds={revokeIds}
        onResult={fromLogin}
      />
    </Card>
  )
}
