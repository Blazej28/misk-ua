'use client'

import { useEffect, useState } from 'react'
import { Copy, Inbox, Loader2, PenSquare, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { isMiskPlatformCompany } from '@/lib/platform/misk-company'
import { MT } from '@/lib/mail/texts'
import { mailApi } from './mail-api'
import { clearSavedDraft, ComposeWindow, type ComposeFields } from './compose/compose-window'
import { MiskInboxView } from './misk/misk-inbox-view'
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
    <span
      className="flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary to-primary/70 text-primary-foreground shadow-sm"
      style={{ width: size, height: size }}
    >
      <Inbox style={{ width: size * 0.55, height: size * 0.55 }} />
    </span>
  )
}

/** Wczytanie informacji o adresie MiSK firmy (null = osoba nie ma dostępu). */
export async function loadMiskInbox(companyId: string | null | undefined): Promise<MiskInboxInfo | null> {
  if (!companyId) return null
  try {
    const r = await mailApi<{ available: boolean; address?: string; open?: number; canManage?: boolean }>(
      `/api/poczta/misk-inbox?companyId=${encodeURIComponent(companyId)}`,
    )
    return r.available && r.address ? { address: r.address, open: r.open ?? 0, canManage: !!r.canManage } : null
  } catch {
    return null
  }
}

/**
 * Widok skrzynki „Adres MiSK firmy” w Poczcie: wąski pasek z adresem („Nowa wiadomość”, „Kopiuj adres”, „Kto ma dostęp”),
 * pod nim lista maili i podgląd (components/mail/misk/misk-inbox-view.tsx).
 */
export function MiskInboxPanel({
  companyId,
  info,
  reloadKey,
  hasOwnAccounts,
  userKey = 'me',
}: {
  companyId: string
  info: MiskInboxInfo
  reloadKey: number
  hasOwnAccounts: boolean
  userKey?: string
}) {
  const [accessOpen, setAccessOpen] = useState(false)
  const [newOpen, setNewOpen] = useState(false)
  const canSend = info.canManage && isMiskPlatformCompany(companyId)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(info.address)
      toast.success(MT.miskCopied)
    } catch {
      /* pomijamy */
    }
  }
  const header = (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={copy}
        title={`${MT.miskCopy}. ${MT.miskIntro}`}
        className="group inline-flex min-w-0 max-w-full items-center gap-2 rounded-full border bg-card py-1 pl-1 pr-3 text-left shadow-sm transition hover:border-primary/40"
      >
        <MiskAvatar size={26} />
        <span className="truncate font-mono text-[13px] font-medium">{info.address}</span>
        <Copy className="h-3.5 w-3.5 shrink-0 text-muted-foreground group-hover:text-primary" />
      </button>
      <span className="hidden min-w-0 flex-1 truncate text-xs text-muted-foreground xl:block">
        {hasOwnAccounts ? MT.miskSub : MT.miskAddOwn}
      </span>
      <div className="ml-auto flex flex-wrap gap-2">
        {info.canManage && (
          <Button size="sm" variant="ghost" className="h-9 rounded-xl" onClick={() => setAccessOpen(true)}>
            <Users className="mr-1.5 h-4 w-4" />
            {MT.miskAccess}
          </Button>
        )}
        {canSend && (
          <Button className="h-9 rounded-xl px-4 shadow-md shadow-primary/25" onClick={() => setNewOpen(true)}>
            <PenSquare className="mr-2 h-4 w-4" />
            {MT.miskNew}
          </Button>
        )}
      </div>
    </div>
  )
  return (
    <>
      <MiskInboxView key={companyId} companyId={companyId} reloadKey={reloadKey} header={header} userKey={userKey} />
      {info.canManage && <MiskAccessDialog open={accessOpen} onOpenChange={setAccessOpen} companyId={companyId} />}
      {canSend && newOpen && (
        <MiskNewMessage companyId={companyId} userKey={userKey} onClose={() => setNewOpen(false)} />
      )}
    </>
  )
}

/** Firma MiSK: nowy mail z kontakt@mojasuperksiegowa.pl (np. zaproszenie biura do testowania) – to samo okno co w skrzynkach. */
function MiskNewMessage({ companyId, userKey, onClose }: { companyId: string; userKey: string; onClose: () => void }) {
  const [f, setF] = useState<ComposeFields>({ to: '', cc: '', bcc: '', subject: '', text: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const draftKey = `${userKey}-misk-kontakt`
  const send = async () => {
    setError(null)
    if (!f.to.trim()) return setError(MT.errRecipients)
    if (!f.text.trim()) return setError(MT.aiNoText)
    setBusy(true)
    try {
      const r = await mailApi<{ to: string[] }>('/api/poczta/misk-inbox/send', {
        method: 'POST',
        body: JSON.stringify({ companyId, to: f.to, subject: f.subject, text: f.text }),
      })
      toast.success(MT.miskNewSent(r.to.join(', ')))
      clearSavedDraft(draftKey)
      onClose()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <ComposeWindow
      title={MT.miskNewTitle}
      fields={f}
      onChange={p => setF(cur => ({ ...cur, ...p }))}
      from={
        <div className="flex min-h-10 items-center gap-2 border-b px-4 text-sm" title={MT.miskNewHint}>
          <span className="w-10 shrink-0 text-[13px] text-muted-foreground">{MT.cwFrom}</span>
          <MiskAvatar size={20} />
          <span className="truncate">MiSK &lt;kontakt@mojasuperksiegowa.pl&gt;</span>
        </div>
      }
      showCc={false}
      maxRecipients={10}
      companyId={companyId}
      templatesCompanyId={companyId}
      userKey={userKey}
      autosaveKey={draftKey}
      busy={busy}
      error={error}
      onSend={send}
      onClose={onClose}
      onDiscard={() => {
        clearSavedDraft(draftKey)
        onClose()
      }}
    />
  )
}

function MiskAccessDialog({
  open,
  onOpenChange,
  companyId,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  companyId: string
}) {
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
      const r = await mailApi<{ people: Person[] }>('/api/poczta/misk-inbox', {
        method: 'PUT',
        body: JSON.stringify({ companyId, changes }),
      })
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
                <label
                  key={p.user_id}
                  className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm ${p.fixed ? '' : 'cursor-pointer hover:bg-muted'}`}
                >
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
                    <button
                      type="button"
                      className="shrink-0 text-[11px] text-primary underline"
                      onClick={e => (e.preventDefault(), setWant(w => ({ ...w, [p.user_id]: null })))}
                    >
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
