'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Clock, Copy, Loader2, Share2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SHARE_TEXTS as T } from '@/lib/accountant-share-texts'

interface ShareData {
  isAccountant: boolean
  canShare: boolean
  sharedByName?: string | null
  shared: { id: string; name: string; email: string; status: 'confirmed' | 'pending' }[]
  invitations: { id: string; email: string; expired: boolean; link: string | null }[]
}

async function call(url: string, init?: RequestInit) {
  const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.success === false) throw new Error(data.error || 'Error')
  return data
}

function copy(text: string) {
  navigator.clipboard?.writeText(text).then(
    () => toast.success(T.copyLink),
    () => {},
  )
}

/**
 * Panel księgowej → Moi klienci → firma: „Udostępnij innej księgowej”.
 * Widzi go tylko księgowa tej firmy; udostępniać może główna księgowa (zaproszona przez właściciela).
 */
export function AccountantShare({ companyId }: { companyId: string }) {
  const [data, setData] = useState<ShareData | null>(null)
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [lastLink, setLastLink] = useState<{ email: string; link: string } | null>(null)

  const load = useCallback(async () => {
    try {
      setData(await call(`/api/team/accountant-share?companyId=${encodeURIComponent(companyId)}`))
    } catch {
      setData(null)
    }
  }, [companyId])

  useEffect(() => {
    setData(null)
    setLastLink(null)
    load()
  }, [load])

  if (!data?.isAccountant) return null

  if (!data.canShare) {
    if (!data.sharedByName) return null
    return (
      <Card>
        <CardContent className="p-4 text-sm text-muted-foreground">{T.delegatedNote(data.sharedByName)}</CardContent>
      </Card>
    )
  }

  const share = async () => {
    setBusy(true)
    try {
      const res = await call('/api/team/accountant-share', {
        method: 'POST',
        body: JSON.stringify({ companyId, email }),
      })
      toast.success(T.sharedOk)
      if (res.link) setLastLink({ email, link: res.link })
      setEmail('')
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error')
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (payload: { memberId?: string; invitationId?: string }) => {
    try {
      await call('/api/team/accountant-share', { method: 'DELETE', body: JSON.stringify({ companyId, ...payload }) })
      toast.success(T.revoked)
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error')
    }
  }

  const empty = data.shared.length === 0 && data.invitations.length === 0
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Share2 className="h-5 w-5" /> {T.cardTitle}
        </CardTitle>
        <CardDescription>{T.cardDesc}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1 space-y-1.5">
            <Label htmlFor="share-accountant-email">{T.emailLabel}</Label>
            <Input
              id="share-accountant-email"
              type="email"
              placeholder={T.emailPlaceholder}
              value={email}
              onChange={e => setEmail(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && email.includes('@') && !busy && share()}
            />
          </div>
          <Button onClick={share} disabled={busy || !email.includes('@')}>
            {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Share2 className="h-4 w-4 mr-2" />}
            {T.shareButton}
          </Button>
        </div>
        {lastLink && (
          <div className="space-y-1 rounded-md border bg-muted/40 p-3 text-xs">
            <div>{T.sharedLinkInfo(lastLink.email)}</div>
            <div className="flex gap-2">
              <Input readOnly value={lastLink.link} className="h-8 text-xs" onFocus={e => e.currentTarget.select()} />
              <Button aria-label="Kopiuj" size="sm" variant="outline" onClick={() => copy(lastLink.link)}>
                <Copy className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
        <div>
          <div className="mb-1 text-sm font-medium">{T.listTitle}</div>
          {empty ? (
            <p className="text-sm text-muted-foreground">{T.listEmpty}</p>
          ) : (
            <div className="divide-y">
              {data.shared.map(m => (
                <div key={m.id} className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="font-medium">{m.name || m.email}</div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {m.email}
                      {m.status === 'confirmed' ? (
                        <Badge variant="secondary" className="gap-1 text-[11px]">
                          <Check className="h-3 w-3" /> {T.statusConfirmed}
                        </Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="gap-1 border-amber-400 text-[11px] text-amber-800 dark:text-amber-300"
                        >
                          <Clock className="h-3 w-3" /> {T.statusPending}
                        </Badge>
                      )}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive"
                    onClick={() => revoke({ memberId: m.id })}
                  >
                    <Trash2 className="h-4 w-4 mr-1" /> {T.revoke}
                  </Button>
                </div>
              ))}
              {data.invitations.map(i => (
                <div key={i.id} className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="font-medium">{i.email}</div>
                    <div className="text-xs text-muted-foreground">{T.statusInvited}</div>
                  </div>
                  <div className="flex gap-2">
                    {i.link && !i.expired && (
                      <Button size="sm" variant="outline" onClick={() => copy(i.link!)}>
                        <Copy className="h-4 w-4 mr-1" /> {T.copyLink}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      onClick={() => revoke({ invitationId: i.id })}
                    >
                      <Trash2 className="h-4 w-4 mr-1" /> {T.revoke}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
