'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { Eye, EyeOff, Loader2, PencilLine, Search, UserCog, Users } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/lib/auth'
import { useApp } from '@/lib/context'
import { useCompanyAccess } from '@/lib/use-company-access'
import { readViewMode, writeViewMode, type ViewMode } from '@/lib/view-mode'
import { PERMISSIONS, roleLabel, type Permission, type ViewArea } from '@/lib/team'
import { SUPPORT_ACCESS_CHOICES, SUPPORT_ACCESS_REASONS, type SupportAccessReason } from '@/lib/support-access'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

/**
 * Superadmin: „Widok jako użytkownik”.
 * - okno z osobami wybranej firmy (rola, uprawnienia, części programu, które widzą) i wyszukiwarką
 *   osób w całym programie (użytkownicy i księgowe),
 * - „Zobacz jako ta osoba”: cały program jak u niej (jej firmy, Panel księgowej, menu, uprawnienia),
 *   nic więcej; zmiany są dozwolone, wejście trafia do dziennika dostępu jej firm,
 * - żółty pasek u góry z „Zmień osobę” i „Zakończ widok”.
 * Okno otwiera też pozycja „Widok jako użytkownik…” w przełączniku firm (zdarzenie OPEN_EVENT).
 */

export const PREVIEW_OPEN_EVENT = 'sk-open-preview-as'

export function openPreviewAsDialog() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(PREVIEW_OPEN_EVENT))
}

const AREA_LABELS: Record<ViewArea, string> = {
  accounting: 'Panel klienta i księgowość',
  invoices: 'Faktury, oferty, magazyn',
  documents: 'Dokumenty',
  finance: 'Podatki, VAT i JPK',
  fleet: 'Polisy, pojazdy, leasingi',
  bank: 'Bank i rachunki',
  reports: 'Zestawienia',
  hr: 'Kadry i płace',
  site_workers: 'Pracownicy na budowach',
  timesheets: 'Табелі годин (бригадири)',
  team: 'Dostępy firmy (zespół)',
}

const PERMISSION_LABELS = Object.fromEntries(PERMISSIONS.map(p => [p.key, p.label])) as Record<Permission, string>

interface Member {
  userId: string
  name: string
  email: string | null
  lastLoginAt: string | null
  role: string
  roleLabel: string
  otherRoles: string[]
  permissions: Permission[]
  ownOnly: boolean
  view: Record<ViewArea, boolean>
}

const PREV_MODE_KEY = 'sk_preview_prev_mode'
const ACCOUNTANT_ROLES = new Set(['accountant', 'accountant_admin'])

interface FoundUser {
  userId: string
  name: string
  email: string | null
  lastLoginAt: string | null
  accountLabel: string
  accountant: boolean
  companies: number
}

async function endPreview() {
  await fetch('/api/nimda/podglad', { method: 'DELETE' }).catch(() => undefined)
}

function lastLogin(at: string | null) {
  return at ? `ostatnio ${new Date(at).toLocaleDateString(APP_LOCALE)}` : 'jeszcze się nie logował(a)'
}

export function PreviewAsBar() {
  const { currentUser: authUser } = useAuth()
  const { activeCompany } = useApp()
  const previewBy = authUser?.preview_by ?? null
  // W trakcie widoku konto to oglądana osoba; superadminem jest ten, kto jest naprawdę zalogowany
  const isSuperAdmin = authUser?.role === 'super_admin' || !!previewBy
  const companyId = isSuperAdmin ? (activeCompany?.id ?? null) : null
  const access = useCompanyAccess(previewBy ? companyId : null)

  const [open, setOpen] = useState(false)
  const [members, setMembers] = useState<Member[] | null>(null)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<FoundUser[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  // Powód wejścia (regulamin § 10a) – obowiązkowy, trafia do dziennika dostępu firm tej osoby
  const [reason, setReason] = useState<SupportAccessReason | ''>('')
  const [note, setNote] = useState('')

  const load = useCallback(async () => {
    if (!companyId) {
      setMembers([])
      return
    }
    const r = await fetch(`/api/nimda/podglad?companyId=${encodeURIComponent(companyId)}`, { cache: 'no-store' }).catch(
      () => null,
    )
    const d = r && r.ok ? await r.json().catch(() => null) : null
    setMembers(d?.success ? (d.members as Member[]) : [])
  }, [companyId])

  useEffect(() => {
    if (!isSuperAdmin) return
    const onOpen = () => {
      setOpen(true)
      setMembers(null)
      void load()
    }
    window.addEventListener(PREVIEW_OPEN_EVENT, onOpen)
    return () => window.removeEventListener(PREVIEW_OPEN_EVENT, onOpen)
  }, [isSuperAdmin, load])

  // Wyszukiwarka osób w całym programie
  useEffect(() => {
    if (!open) return
    const q = query.trim()
    if (q.length < 2) {
      setFound(null)
      return
    }
    const t = setTimeout(async () => {
      const r = await fetch(`/api/nimda/podglad?q=${encodeURIComponent(q)}`, { cache: 'no-store' }).catch(() => null)
      const d = r && r.ok ? await r.json().catch(() => null) : null
      setFound(d?.success ? (d.users as FoundUser[]) : [])
    }, 300)
    return () => clearTimeout(t)
  }, [query, open])

  if (!isSuperAdmin) return null

  const start = async (userId: string, accountant: boolean) => {
    if (!reason) {
      toast.error('Najpierw wybierz powód wejścia – zapisze się w dzienniku dostępu firmy')
      return
    }
    setBusy(userId)
    const r = await fetch('/api/nimda/podglad', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, companyId: activeCompany?.id, reason, note }),
    }).catch(() => null)
    const d = r ? await r.json().catch(() => null) : null
    if (!r?.ok || !d?.success) {
      setBusy(null)
      toast.error(d?.error || 'Nie udało się włączyć widoku')
      return
    }
    // Tryb jak u tej osoby (księgowa: Panel księgowej, użytkownik: tryb użytkownika); własny tryb wraca po zakończeniu
    try {
      if (!previewBy) window.sessionStorage.setItem(PREV_MODE_KEY, readViewMode() ?? '')
    } catch {
      /* prywatne okno */
    }
    // Zapis pod kontem oglądanej osoby (tryb pamiętany osobno dla każdego konta)
    writeViewMode(accountant ? 'accountant' : 'client', userId)
    window.location.href = '/'
  }

  const stop = async () => {
    setBusy('stop')
    await endPreview()
    try {
      const prev = window.sessionStorage.getItem(PREV_MODE_KEY)
      window.sessionStorage.removeItem(PREV_MODE_KEY)
      // Własny tryb superadmina wraca pod jego kontem
      if (prev === 'accountant' || prev === 'client') writeViewMode(prev as ViewMode, previewBy?.id)
    } catch {
      /* prywatne okno */
    }
    window.location.href = '/'
  }

  const viewedId = authUser?.id

  return (
    <>
      {previewBy && authUser && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/60 dark:bg-amber-500/10 dark:text-amber-100 print:hidden">
          <Eye className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1">
            Widok jako <strong>{authUser.name || authUser.email}</strong>
            {activeCompany && access?.role ? ` (${roleLabel(access.role)} w firmie ${activeCompany.name})` : ''}.{' '}
            Widzisz tylko to, co ta osoba.{' '}
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <PencilLine className="h-3 w-3" /> Zmiany zapisują się jak u niej
            </span>
          </span>
          <Button
            size="sm"
            variant="outline"
            className="h-8 bg-background"
            onClick={() => {
              setOpen(true)
              setMembers(null)
              void load()
            }}
          >
            <Users className="mr-1.5 h-4 w-4" />
            Zmień osobę
          </Button>
          <Button size="sm" className="h-8" onClick={stop} disabled={busy === 'stop'}>
            {busy === 'stop' ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : (
              <EyeOff className="mr-1.5 h-4 w-4" />
            )}
            Zakończ widok
          </Button>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserCog className="h-5 w-5" />
              Widok jako użytkownik
            </DialogTitle>
            <DialogDescription>
              „Zobacz jako ta osoba” pokazuje cały program dokładnie tak, jak u niej: jej firmy, Panel księgowej, menu i
              uprawnienia. Nie zobaczysz nic więcej niż ona, ale możesz wprowadzać zmiany. Każde wejście jest zapisane w
              dzienniku dostępu jej firm.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 rounded-lg border p-3">
            <label htmlFor="preview-reason" className="text-sm font-medium">
              Powód wejścia (obowiązkowy)
            </label>
            <select
              id="preview-reason"
              value={reason}
              onChange={e => setReason(e.target.value as SupportAccessReason | '')}
              className="h-9 w-full rounded-md border bg-background px-2 text-sm"
            >
              <option value="">Wybierz powód…</option>
              {SUPPORT_ACCESS_CHOICES.map(r => (
                <option key={r} value={r}>
                  {SUPPORT_ACCESS_REASONS[r]}
                </option>
              ))}
            </select>
            <Input
              value={note}
              onChange={e => setNote(e.target.value.slice(0, 300))}
              placeholder="Notatka, np. numer zgłoszenia (opcjonalnie)"
              aria-label="Notatka do wpisu w dzienniku"
            />
            <p className="text-xs text-muted-foreground">
              Powód i notatka trafią do dziennika dostępu każdej firmy tej osoby (Dostępy firmy → „Dziennik dostępu
              obsługi MiSK”).
            </p>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Szukaj osoby w całym programie (imię, nazwisko, e-mail)"
              className="pl-8"
            />
          </div>

          {found !== null &&
            (found.length === 0 ? (
              <p className="py-2 text-center text-sm text-muted-foreground">Nikogo nie znaleziono.</p>
            ) : (
              <ul className="space-y-2">
                {found.map(u => {
                  const active = viewedId === u.userId && !!previewBy
                  return (
                    <li
                      key={u.userId}
                      className={`flex flex-wrap items-center gap-2 rounded-lg border p-3 ${active ? 'border-amber-400 bg-amber-50/60 dark:bg-amber-500/10' : ''}`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-medium">{u.name}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {u.email} · {lastLogin(u.lastLoginAt)}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          <Badge variant={u.accountant ? 'default' : 'secondary'}>{u.accountLabel}</Badge>
                          <Badge variant="outline">{u.companies === 1 ? '1 firma' : `${u.companies} firm`}</Badge>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant={active ? 'secondary' : 'default'}
                        disabled={active || !!busy}
                        onClick={() => start(u.userId, u.accountant)}
                      >
                        {busy === u.userId ? (
                          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                        ) : (
                          <Eye className="mr-1.5 h-4 w-4" />
                        )}
                        {active ? 'Oglądasz teraz' : 'Zobacz jako ta osoba'}
                      </Button>
                    </li>
                  )
                })}
              </ul>
            ))}

          {activeCompany && (
            <div className="text-sm font-medium text-muted-foreground">Osoby w firmie {activeCompany.name}</div>
          )}
          {!activeCompany ? null : !members ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : members.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Ta firma nie ma jeszcze żadnych osób.</p>
          ) : (
            <ul className="space-y-3">
              {members.map(m => {
                const active = !!previewBy && viewedId === m.userId
                return (
                  <li
                    key={m.userId}
                    className={`rounded-lg border p-3 ${active ? 'border-amber-400 bg-amber-50/60 dark:bg-amber-500/10' : ''}`}
                  >
                    <div className="flex flex-wrap items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="font-medium">{m.name}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {m.email} · {lastLogin(m.lastLoginAt)}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          <Badge>{m.roleLabel}</Badge>
                          {m.otherRoles.map(r => (
                            <Badge key={r} variant="outline">
                              też: {r}
                            </Badge>
                          ))}
                          {m.ownOnly && <Badge variant="outline">widzi tylko to, co sam dodał</Badge>}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant={active ? 'secondary' : 'default'}
                        disabled={active || !!busy}
                        onClick={() => start(m.userId, ACCOUNTANT_ROLES.has(m.role))}
                      >
                        {busy === m.userId ? (
                          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                        ) : (
                          <Eye className="mr-1.5 h-4 w-4" />
                        )}
                        {active ? 'Oglądasz teraz' : 'Zobacz jako ta osoba'}
                      </Button>
                    </div>
                    <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
                      <div>
                        <div className="mb-1 font-medium text-muted-foreground">Uprawnienia w tej firmie</div>
                        {m.permissions.length === 0 ? (
                          <span className="text-muted-foreground">brak (tylko przegląda)</span>
                        ) : (
                          <ul className="list-disc space-y-0.5 pl-4">
                            {m.permissions.map(p => (
                              <li key={p}>{PERMISSION_LABELS[p] ?? p}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <div>
                        <div className="mb-1 font-medium text-muted-foreground">Widzi w menu</div>
                        <div className="flex flex-wrap gap-1">
                          {(Object.keys(AREA_LABELS) as ViewArea[]).map(a => (
                            <span
                              key={a}
                              className={`rounded px-1.5 py-0.5 ${m.view[a] ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300' : 'bg-muted text-muted-foreground line-through'}`}
                            >
                              {AREA_LABELS[a]}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
          {previewBy && (
            <Button variant="outline" onClick={stop} disabled={busy === 'stop'}>
              <EyeOff className="mr-1.5 h-4 w-4" />
              Zakończ widok i wróć do konta superadmina
            </Button>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
