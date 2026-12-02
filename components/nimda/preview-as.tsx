'use client'

import { useCallback, useEffect, useState } from 'react'
import { Eye, EyeOff, Loader2, Lock, UserCog, Users } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/lib/auth'
import { useApp } from '@/lib/context'
import { refreshCompanyAccess, useCompanyAccess } from '@/lib/use-company-access'
import { PERMISSIONS, type Permission, type ViewArea } from '@/lib/team'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

/**
 * Superadmin: „Podgląd jako użytkownik”.
 * - okno z osobami wybranej firmy: rola, uprawnienia i części programu, które widzą,
 * - przycisk „Podgląd jako ta osoba”: menu, ekrany i dane jak u niej, tylko do odczytu,
 * - żółty pasek u góry z przełączaniem osób i „Zakończ podgląd”.
 * Okno otwiera też pozycja „Podgląd jako użytkownik…” w przełączniku firm (zdarzenie OPEN_EVENT).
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

async function endPreview() {
  await fetch('/api/nimda/podglad', { method: 'DELETE' }).catch(() => undefined)
}

export function PreviewAsBar() {
  const { currentUser: authUser } = useAuth()
  const { activeCompany, setViewMode } = useApp()
  const isSuperAdmin = authUser?.role === 'super_admin'
  const companyId = isSuperAdmin ? activeCompany?.id ?? null : null
  const access = useCompanyAccess(companyId)
  const preview = access?.preview ?? null

  const [open, setOpen] = useState(false)
  const [members, setMembers] = useState<Member[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!companyId) return
    const r = await fetch(`/api/nimda/podglad?companyId=${encodeURIComponent(companyId)}`, { cache: 'no-store' }).catch(() => null)
    const d = r && r.ok ? await r.json().catch(() => null) : null
    if (!d?.success) return
    setMembers(d.members as Member[])
    // Podgląd ustawiony dla innej firmy niż wybrana: kończymy go, żeby nie blokował zapisu w tej firmie
    const p = d.preview as { companyId: string; userId: string } | null
    if (p && p.companyId !== companyId) {
      await endPreview()
      refreshCompanyAccess(companyId)
      toast.info('Podgląd jako użytkownik zakończony po zmianie firmy')
    }
  }, [companyId])

  useEffect(() => {
    setMembers(null)
    void load()
  }, [load])

  useEffect(() => {
    if (!isSuperAdmin) return
    const onOpen = () => {
      setOpen(true)
      void load()
    }
    window.addEventListener(PREVIEW_OPEN_EVENT, onOpen)
    return () => window.removeEventListener(PREVIEW_OPEN_EVENT, onOpen)
  }, [isSuperAdmin, load])

  if (!isSuperAdmin || !activeCompany) return null

  const start = async (m: Member) => {
    setBusy(m.userId)
    const r = await fetch('/api/nimda/podglad', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId: activeCompany.id, userId: m.userId }),
    }).catch(() => null)
    const d = r ? await r.json().catch(() => null) : null
    if (!r?.ok || !d?.success) {
      setBusy(null)
      toast.error(d?.error || 'Nie udało się włączyć podglądu')
      return
    }
    // Ekrany jak u tej osoby: tryb użytkownika i świeże dane na każdej stronie
    setViewMode('client')
    window.location.reload()
  }

  const stop = async () => {
    setBusy('stop')
    await endPreview()
    window.location.reload()
  }

  const current = preview ? members?.find(m => m.userId === preview.userId) : undefined

  return (
    <>
      {preview && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/60 dark:bg-amber-500/10 dark:text-amber-100 print:hidden">
          <Eye className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1">
            Podgląd jako <strong>{preview.name}</strong>
            {current ? ` (${current.roleLabel})` : ''} w firmie <strong>{activeCompany.name}</strong>.{' '}
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <Lock className="h-3 w-3" /> Tylko odczyt
            </span>
          </span>
          <Button size="sm" variant="outline" className="h-8 bg-background" onClick={() => setOpen(true)}>
            <Users className="mr-1.5 h-4 w-4" />
            Zmień osobę
          </Button>
          <Button size="sm" className="h-8" onClick={stop} disabled={busy === 'stop'}>
            {busy === 'stop' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <EyeOff className="mr-1.5 h-4 w-4" />}
            Zakończ podgląd
          </Button>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserCog className="h-5 w-5" />
              Podgląd jako użytkownik
            </DialogTitle>
            <DialogDescription>
              Osoby w firmie {activeCompany.name}: rola, uprawnienia i części programu, które widzą. „Podgląd jako ta osoba” pokazuje
              menu i ekrany dokładnie tak, jak u niej, tylko do odczytu. Każde wejście jest zapisane w dzienniku.
            </DialogDescription>
          </DialogHeader>

          {!members ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : members.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Ta firma nie ma jeszcze żadnych osób.</p>
          ) : (
            <ul className="space-y-3">
              {members.map(m => {
                const active = preview?.userId === m.userId
                return (
                  <li key={m.userId} className={`rounded-lg border p-3 ${active ? 'border-amber-400 bg-amber-50/60 dark:bg-amber-500/10' : ''}`}>
                    <div className="flex flex-wrap items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="font-medium">{m.name}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {m.email}
                          {m.lastLoginAt ? ` · ostatnio ${new Date(m.lastLoginAt).toLocaleDateString('pl-PL')}` : ' · jeszcze się nie logował(a)'}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          <Badge>{m.roleLabel}</Badge>
                          {m.otherRoles.map(r => (
                            <Badge key={r} variant="outline">też: {r}</Badge>
                          ))}
                          {m.ownOnly && <Badge variant="outline">widzi tylko to, co sam dodał</Badge>}
                        </div>
                      </div>
                      <Button size="sm" variant={active ? 'secondary' : 'default'} disabled={active || !!busy} onClick={() => start(m)}>
                        {busy === m.userId ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Eye className="mr-1.5 h-4 w-4" />}
                        {active ? 'Oglądasz teraz' : 'Podgląd jako ta osoba'}
                      </Button>
                    </div>
                    <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
                      <div>
                        <div className="mb-1 font-medium text-muted-foreground">Uprawnienia</div>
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
          {preview && (
            <Button variant="outline" onClick={stop} disabled={busy === 'stop'}>
              <EyeOff className="mr-1.5 h-4 w-4" />
              Zakończ podgląd i wróć do widoku superadmina
            </Button>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
