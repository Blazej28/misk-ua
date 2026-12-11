'use client'

import { useEffect, useState } from 'react'
import { Copy, Inbox, Loader2, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { EmailInboxCard } from '@/components/invoicing/email-inbox-card'
import { MT } from '@/lib/mail/texts'
import { mailApi } from './mail-api'
import type { MiskInboxInfo } from './mail-nav-store'

interface Person {
  user_id: string
  name: string
  email: string
  fixed: boolean
  byDefault: boolean
  allowed: boolean
  custom: boolean
}

/** Ikona skrzynki „Adres MiSK firmy” (zamiast awatara nadawcy). */
export function MiskAvatar({ size = 28 }: { size?: number }) {
  return (
    <span className="flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary to-primary/70 text-primary-foreground shadow-sm" style={{ width: size, height: size }}>
      <Inbox style={{ width: size * 0.55, height: size * 0.55 }} />
    </span>
  )
}

/** Wczytanie informacji o adresie MiSK firmy (null = osoba nie ma dostępu). */
export async function loadMiskInbox(companyId: string | null | undefined): Promise<MiskInboxInfo | null> {
  if (!companyId) return null
  try {
    const r = await mailApi<{ available: boolean; address?: string; open?: number; canManage?: boolean }>(`/api/poczta/misk-inbox?companyId=${encodeURIComponent(companyId)}`)
    return r.available && r.address ? { address: r.address, open: r.open ?? 0, canManage: !!r.canManage } : null
  } catch {
    return null
  }
}

/** Widok skrzynki „Adres MiSK firmy” w Poczcie: adres, lista maili z plikami (jak „Ostatnie maile”) i dostęp. */
export function MiskInboxPanel({ companyId, info, reloadKey, hasOwnAccounts }: { companyId: string; info: MiskInboxInfo; reloadKey: number; hasOwnAccounts: boolean }) {
  const [accessOpen, setAccessOpen] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(info.address)
      toast.success(MT.miskCopied)
    } catch {
      /* pomijamy */
    }
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-4xl space-y-3 pb-6">
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-gradient-to-br from-primary/10 via-card to-card p-4 shadow-sm">
          <MiskAvatar size={40} />
          <div className="min-w-0 flex-1">
            <div className="truncate font-mono text-[15px] font-semibold">{info.address}</div>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{MT.miskIntro}</p>
            {!hasOwnAccounts && <p className="mt-1 text-xs text-muted-foreground">{MT.miskAddOwn}</p>}
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" className="rounded-lg" onClick={copy}>
              <Copy className="mr-1.5 h-4 w-4" />
              {MT.miskCopy}
            </Button>
            {info.canManage && (
              <Button size="sm" variant="outline" className="rounded-lg" onClick={() => setAccessOpen(true)}>
                <Users className="mr-1.5 h-4 w-4" />
                {MT.miskAccess}
              </Button>
            )}
          </div>
        </div>
        <EmailInboxCard key={`${companyId}-${reloadKey}`} companyId={companyId} className="" hideAddress />
      </div>
      {info.canManage && <MiskAccessDialog open={accessOpen} onOpenChange={setAccessOpen} companyId={companyId} />}
    </div>
  )
}

function MiskAccessDialog({ open, onOpenChange, companyId }: { open: boolean; onOpenChange: (v: boolean) => void; companyId: string }) {
  const [people, setPeople] = useState<Person[] | null>(null)
  const [want, setWant] = useState<Record<string, boolean | null>>({})
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setPeople(null)
    setWant({})
    mailApi<{ people?: Person[] }>(`/api/poczta/misk-inbox?companyId=${encodeURIComponent(companyId)}&people=1`)
      .then(r => setPeople(r.people ?? []))
      .catch(e => {
        toast.error((e as Error).message)
        setPeople([])
      })
  }, [open, companyId])

  const value = (p: Person) => (p.user_id in want ? (want[p.user_id] ?? p.byDefault) : p.allowed)
  const save = async () => {
    const changes = Object.entries(want).map(([userId, allowed]) => ({ userId, allowed }))
    if (!changes.length) return onOpenChange(false)
    setBusy(true)
    try {
      const r = await mailApi<{ people: Person[] }>('/api/poczta/misk-inbox', { method: 'PUT', body: JSON.stringify({ companyId, changes }) })
      setPeople(r.people)
      setWant({})
      toast.success(MT.miskSaved)
      onOpenChange(false)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{MT.miskAccess}</DialogTitle>
          <DialogDescription>{MT.miskAccessHint}</DialogDescription>
        </DialogHeader>
        {people === null ? (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        ) : (
          <div className="max-h-[50vh] space-y-1 overflow-y-auto">
            {people.map(p => {
              const on = value(p)
              const custom = p.user_id in want ? want[p.user_id] !== null && want[p.user_id] !== p.byDefault : p.custom
              return (
                <label key={p.user_id} className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm ${p.fixed ? '' : 'cursor-pointer hover:bg-muted'}`}>
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={on}
                    disabled={p.fixed}
                    onChange={e => setWant(w => ({ ...w, [p.user_id]: e.target.checked }))}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{p.name || p.email}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {p.fixed ? MT.miskOwnerAlways : custom ? MT.miskCustom : MT.miskByRole(p.byDefault)}
                      {p.name && p.email ? ` · ${p.email}` : ''}
                    </span>
                  </span>
                  {!p.fixed && custom && (
                    <button type="button" className="shrink-0 text-[11px] text-primary underline" onClick={e => (e.preventDefault(), setWant(w => ({ ...w, [p.user_id]: null })))}>
                      {MT.miskReset}
                    </button>
                  )}
                </label>
              )
            })}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {MT.back}
          </Button>
          <Button onClick={save} disabled={busy || people === null}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {MT.save}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
