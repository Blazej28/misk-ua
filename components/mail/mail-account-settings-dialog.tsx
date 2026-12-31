'use client'

import { useEffect, useState } from 'react'
import { Building2, EyeOff, Loader2, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useAppOptional } from '@/lib/context'
import { signatureHtml, type EmailSignature } from '@/lib/email/signature'
import { MT } from '@/lib/mail/texts'
import type { MailMemberInfo } from '@/lib/mail/types'
import { accountUrl, mailApi, type MailAccountPublic } from '@/components/mail/mail-api'

export function AccountSettingsDialog({
  open,
  onOpenChange,
  account,
  companyId,
  companyName,
  onSaved,
  onRemoved,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  account: MailAccountPublic
  /** Firma, której osobom można udostępnić skrzynkę (null = Prywatne albo brak wybranej firmy). */
  companyId: string | null
  companyName: string | null
  onSaved: (a: MailAccountPublic) => void
  onRemoved: () => void
}) {
  const owner = account.role === 'owner'
  const app = useAppOptional()
  // Stopka-wizytówka zalogowanej osoby w bieżącej firmie (Ustawienia → „Adres e-mail firmy” → „Stopki maili pracowników”)
  const [cardSig, setCardSig] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    if (!open || !companyId) return
    setCardSig(undefined)
    let off = false
    fetch(`/api/email-signatures?companyId=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(
        (
          j: {
            members?: { is_me: boolean; signature: (EmailSignature & { logo: string | null }) | null }[]
            companyLogo?: string | null
          } | null,
        ) => {
          if (off) return
          const me = j?.members?.find(m => m.is_me)?.signature
          setCardSig(
            me && me.enabled ? signatureHtml(me, me.show_logo ? me.logo || j?.companyLogo || null : null) : null,
          )
        },
      )
      .catch(() => !off && setCardSig(null))
    return () => {
      off = true
    }
  }, [open, companyId])
  const myCompanies = (app?.userCompanies ?? []).map(c => ({ id: c.id, name: c.name }))
  // Pokazuj w firmach: ta sama skrzynka może być widoczna tylko w wybranych firmach osoby
  const canHide = owner && !account.is_private && myCompanies.length > 0
  const [shown, setShown] = useState<Set<string>>(new Set())
  const [visBusy, setVisBusy] = useState(false)
  const [choice, setChoice] = useState(false)
  useEffect(() => {
    if (open) {
      setShown(new Set(account.shown_in ?? []))
      setChoice(false)
    }
  }, [open, account])
  const saveVisibility = async (ids: Set<string>, opts: { here?: boolean } = {}) => {
    setVisBusy(true)
    try {
      const r = await mailApi<{ shown_in: string[] }>(accountUrl(account.id, '/visibility'), {
        method: 'PUT',
        body: JSON.stringify({ companyIds: Array.from(ids) }),
      })
      setShown(new Set(r.shown_in))
      onSaved({ ...account, shown_in: r.shown_in })
      if (companyId && !r.shown_in.includes(companyId)) {
        toast.success(opts.here ? MT.hiddenHere : MT.visibilitySaved)
        onRemoved()
      } else toast.success(MT.visibilitySaved)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setVisBusy(false)
    }
  }
  const hideHere = () => companyId && saveVisibility(new Set([...shown].filter(id => id !== companyId)), { here: true })
  const [v, setV] = useState({ display_name: '', label: '', signature: '', password: '' })
  const [busy, setBusy] = useState(false)
  const [people, setPeople] = useState<MailMemberInfo[] | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [shareBusy, setShareBusy] = useState(false)
  const canShare = owner && !account.is_private
  useEffect(() => {
    if (!open) return
    setV({
      display_name: account.sender_name ?? '',
      label: account.label ?? '',
      signature: account.my_signature ?? '',
      password: '',
    })
    setPeople(null)
    if (canShare && companyId) {
      mailApi<{ people: MailMemberInfo[] }>(
        accountUrl(account.id, `/members?companyId=${encodeURIComponent(companyId)}`),
      )
        .then(r => {
          setPeople(r.people)
          setPicked(new Set(r.people.filter(p => p.member).map(p => p.user_id)))
        })
        .catch(e => toast.error((e as Error).message))
    }
  }, [open, account, canShare, companyId])

  const save = async () => {
    setBusy(true)
    try {
      const body = owner ? v : { display_name: v.display_name, signature: v.signature }
      const r = await mailApi<{ account: MailAccountPublic }>(accountUrl(account.id), {
        method: 'PATCH',
        body: JSON.stringify(body),
      })
      onSaved(r.account)
      toast.success(MT.saved)
      onOpenChange(false)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const saveSharing = async () => {
    if (!companyId) return
    setShareBusy(true)
    try {
      const r = await mailApi<{ account: MailAccountPublic; people: MailMemberInfo[] }>(
        accountUrl(account.id, '/members'),
        {
          method: 'PUT',
          body: JSON.stringify({ companyId, userIds: Array.from(picked) }),
        },
      )
      setPeople(r.people)
      onSaved(r.account)
      toast.success(MT.sharingSaved)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setShareBusy(false)
    }
  }
  const remove = async (confirmed = false) => {
    // W firmie: najpierw pytamy, czy tylko ukryć tutaj, czy odłączyć wszędzie
    if (!confirmed && canHide && companyId) return setChoice(true)
    if (!confirmed && !window.confirm(owner ? MT.disconnectConfirm : MT.leaveConfirm)) return
    setBusy(true)
    try {
      await mailApi(accountUrl(account.id), { method: 'DELETE' })
      toast.success(owner ? MT.disconnected : MT.left)
      onRemoved()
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
          <DialogTitle>{MT.settings}</DialogTitle>
          <DialogDescription>
            {account.email} · {account.provider === 'microsoft' ? 'Microsoft 365' : account.imap_host}
            {!owner && account.owner_name ? ` · ${MT.sharedBy(account.owner_name)}` : ''}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {!owner && (
            <p className="rounded bg-muted p-2 text-xs text-muted-foreground">
              {MT.memberNote}
              {account.read_only ? ` ${MT.readOnlyNote}` : ''}
            </p>
          )}
          {owner && (
            <div className="space-y-1">
              <Label>{MT.setupLabel}</Label>
              <Input aria-label={MT.setupLabel} value={v.label} onChange={e => setV({ ...v, label: e.target.value })} />
            </div>
          )}
          <div className="space-y-1">
            <Label>{MT.senderName}</Label>
            <Input
              aria-label={MT.senderName}
              value={v.display_name}
              onChange={e => setV({ ...v, display_name: e.target.value })}
            />
            {account.provider === 'microsoft' && (
              <p className="text-xs text-muted-foreground">{MT.microsoftSenderHint}</p>
            )}
          </div>
          {companyId && (
            <div className="space-y-1.5 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2">
                <Label>{MT.cardSignatureTitle(companyName ?? '')}</Label>
                <a href="/settings/email" className="text-xs font-medium text-primary underline">
                  {MT.cardSignatureEdit}
                </a>
              </div>
              {cardSig === undefined ? (
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              ) : cardSig ? (
                // signatureHtml zamienia wszystkie wpisane teksty na bezpieczny HTML (esc)
                <div
                  className="overflow-x-auto rounded-md bg-white p-2"
                  dangerouslySetInnerHTML={{ __html: cardSig }}
                />
              ) : (
                <p className="text-xs text-muted-foreground">{MT.cardSignatureNone}</p>
              )}
              <p className="text-xs text-muted-foreground">{MT.cardSignatureHint}</p>
            </div>
          )}
          <div className="space-y-1">
            <Label>
              {companyId ? MT.textSignatureLabel : account.shared_count || !owner ? MT.mySignature : MT.signature}
            </Label>
            <Textarea
              aria-label={
                companyId ? MT.textSignatureLabel : account.shared_count || !owner ? MT.mySignature : MT.signature
              }
              rows={3}
              value={v.signature}
              onChange={e => setV({ ...v, signature: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">
              {account.shared_count || !owner ? MT.mySignatureHint : MT.signatureHint}
            </p>
          </div>
          {owner && account.provider === 'imap' && (
            <div className="space-y-1">
              <Label>{MT.changePassword}</Label>
              <Input
                aria-label={MT.changePassword}
                type="password"
                autoComplete="new-password"
                value={v.password}
                onChange={e => setV({ ...v, password: e.target.value })}
              />
            </div>
          )}
          {account.last_error && (
            <p className="rounded bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">
              {MT.lastError}: {account.last_error}
            </p>
          )}
          <div className="flex justify-end">
            <Button onClick={save} disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {MT.save}
            </Button>
          </div>

          {canShare && (
            <div className="space-y-2 rounded-lg border p-3">
              <div className="flex items-center gap-2 font-medium">
                <Users className="h-4 w-4" />
                {MT.sharing}
                {companyName ? (
                  <span className="text-xs font-normal text-muted-foreground">· {companyName}</span>
                ) : null}
              </div>
              <p className="text-xs text-muted-foreground">{MT.sharingHint}</p>
              {!companyId ? (
                <p className="text-xs text-muted-foreground">{MT.sharingNoCompany}</p>
              ) : people === null ? (
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              ) : !people.length ? (
                <p className="text-xs text-muted-foreground">{MT.sharingNobody}</p>
              ) : (
                <>
                  <div className="max-h-48 space-y-1 overflow-y-auto">
                    {people.map(p => (
                      <label
                        key={p.user_id}
                        className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-muted"
                      >
                        <input
                          type="checkbox"
                          className="h-4 w-4"
                          checked={picked.has(p.user_id)}
                          onChange={e =>
                            setPicked(cur => {
                              const n = new Set(cur)
                              if (e.target.checked) n.add(p.user_id)
                              else n.delete(p.user_id)
                              return n
                            })
                          }
                        />
                        <span className="flex-1 truncate">
                          {p.name || p.email}
                          {p.member && p.read_only ? ` (${MT.readOnlyBadge})` : ''}
                        </span>
                        {p.name && p.email ? (
                          <span className="truncate text-xs text-muted-foreground">{p.email}</span>
                        ) : null}
                      </label>
                    ))}
                  </div>
                  <div className="flex justify-end">
                    <Button size="sm" variant="outline" onClick={saveSharing} disabled={shareBusy}>
                      {shareBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      {MT.save}
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}

          {canHide && (
            <div className="space-y-2 rounded-lg border p-3">
              <div className="flex items-center gap-2 font-medium">
                <Building2 className="h-4 w-4" />
                {MT.showInCompanies}
              </div>
              <p className="text-xs text-muted-foreground">{MT.showInCompaniesHint}</p>
              <div className="max-h-48 space-y-1 overflow-y-auto">
                {myCompanies.map(c => (
                  <label
                    key={c.id}
                    className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-muted"
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      checked={shown.has(c.id)}
                      onChange={e =>
                        setShown(cur => {
                          const n = new Set(cur)
                          if (e.target.checked) n.add(c.id)
                          else n.delete(c.id)
                          return n
                        })
                      }
                    />
                    <span className="flex-1 truncate">{c.name}</span>
                  </label>
                ))}
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                {companyId && (
                  <Button size="sm" variant="ghost" onClick={hideHere} disabled={visBusy}>
                    <EyeOff className="mr-1.5 h-4 w-4" />
                    {MT.hideHere}
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={() => saveVisibility(shown)} disabled={visBusy}>
                  {visBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {MT.save}
                </Button>
              </div>
            </div>
          )}

          <p className="text-xs text-muted-foreground">{MT.privacyNote}</p>
          {choice ? (
            <div className="space-y-2 rounded-lg border border-red-200 bg-red-50/60 p-3 dark:border-red-900 dark:bg-red-950/40">
              <p className="text-sm font-semibold">{MT.disconnectChoiceTitle}</p>
              <p className="text-xs text-muted-foreground">{MT.disconnectChoiceHint(companyName ?? '')}</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={hideHere} disabled={visBusy || busy}>
                  <EyeOff className="mr-1.5 h-4 w-4" />
                  {MT.hideHere}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="text-red-700"
                  onClick={() => remove(true)}
                  disabled={busy || visBusy}
                >
                  {MT.disconnectEverywhere}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setChoice(false)}>
                  {MT.back}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex justify-start">
              <Button variant="outline" className="text-red-700" onClick={() => remove()} disabled={busy}>
                {owner ? MT.disconnect : MT.leave}
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
