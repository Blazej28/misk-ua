'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { Fingerprint, Loader2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { browserSupportsWebAuthn, startRegistration } from '@simplewebauthn/browser'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { PASSKEY_T } from '@/lib/auth/passkeys-texts'

interface Key {
  id: string
  name: string
  created_at: string
  last_used_at: string | null
}

async function call(body: Record<string, unknown>) {
  const res = await fetch('/api/auth/passkeys', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(j.error || PASSKEY_T.failed)
  return j
}

/**
 * Ustawienia → Zmiana hasła → „Klucze dostępu (odcisk palca, Windows Hello)”:
 * „Dodaj klucz dostępu” (hasło → odcisk palca / PIN urządzenia), lista kluczy, „Usuń” (hasło).
 */
export function PasskeysCard({ locale = APP_LOCALE }: { locale?: string }) {
  const [keys, setKeys] = useState<Key[] | null>(null)
  const [supported, setSupported] = useState(true)
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<Key | null>(null)
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch('/api/auth/passkeys', { cache: 'no-store' })
    if (res.ok) setKeys((await res.json()).keys ?? [])
    else setKeys([])
  }, [])

  useEffect(() => {
    setSupported(browserSupportsWebAuthn())
    load()
  }, [load])

  const reset = () => {
    setAdding(false)
    setRemoving(null)
    setPassword('')
    setName('')
    setError(null)
  }

  const add = async () => {
    setBusy(true)
    setError(null)
    try {
      const j = await call({ action: 'options', password })
      let response
      try {
        response = await startRegistration({ optionsJSON: j.options })
      } catch (e) {
        const n = e instanceof Error ? e.name : ''
        throw new Error(n === 'InvalidStateError' ? PASSKEY_T.already : PASSKEY_T.cancelled)
      }
      await call({ action: 'register', response, name: name.trim() || j.suggested_name })
      toast.success(PASSKEY_T.added)
      reset()
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : PASSKEY_T.failed)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!removing) return
    setBusy(true)
    setError(null)
    try {
      await call({ action: 'delete', id: removing.id, password })
      toast.success(PASSKEY_T.removed)
      reset()
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : PASSKEY_T.failed)
    } finally {
      setBusy(false)
    }
  }

  const date = (s: string) => new Date(s).toLocaleDateString(locale)

  return (
    <Card className="max-w-md">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Fingerprint className="h-5 w-5 text-primary" /> {PASSKEY_T.title}
        </CardTitle>
        <CardDescription>{keys?.length ? PASSKEY_T.descOn : PASSKEY_T.descOff}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {!supported && (
          <Alert>
            <AlertDescription>{PASSKEY_T.unsupported}</AlertDescription>
          </Alert>
        )}

        {keys === null ? (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        ) : (
          keys.length > 0 && (
            <ul className="divide-y rounded-md border">
              {keys.map(k => (
                <li key={k.id} className="flex items-center gap-2 px-3 py-2">
                  <Fingerprint className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{k.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {PASSKEY_T.createdAt(date(k.created_at))} ·{' '}
                      {k.last_used_at ? PASSKEY_T.lastUsed(date(k.last_used_at)) : PASSKEY_T.neverUsed}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      reset()
                      setRemoving(k)
                    }}
                    disabled={busy}
                    aria-label={PASSKEY_T.remove}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )
        )}

        {removing ? (
          <div className="space-y-3 rounded-lg border p-3">
            <p className="text-sm font-medium">{PASSKEY_T.removeTitle(removing.name)}</p>
            <div className="space-y-1">
              <Label htmlFor="pk-del-pass">{PASSKEY_T.password}</Label>
              <Input
                id="pk-del-pass"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
              />
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="destructive" onClick={remove} disabled={busy || !password}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {PASSKEY_T.removeConfirm}
              </Button>
              <Button type="button" variant="ghost" onClick={reset} disabled={busy}>
                {PASSKEY_T.cancel}
              </Button>
            </div>
          </div>
        ) : adding ? (
          <div className="space-y-3 rounded-lg border p-3">
            <p className="text-sm font-medium">{PASSKEY_T.addTitle}</p>
            <p className="text-xs text-muted-foreground">{PASSKEY_T.addDesc}</p>
            <div className="space-y-1">
              <Label htmlFor="pk-name">{PASSKEY_T.nameLabel}</Label>
              <Input id="pk-name" maxLength={80} value={name} onChange={e => setName(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pk-add-pass">{PASSKEY_T.password}</Label>
              <Input
                id="pk-add-pass"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
              />
            </div>
            <div className="flex gap-2">
              <Button type="button" onClick={add} disabled={busy || !password}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {PASSKEY_T.confirmAdd}
              </Button>
              <Button type="button" variant="ghost" onClick={reset} disabled={busy}>
                {PASSKEY_T.cancel}
              </Button>
            </div>
          </div>
        ) : (
          <Button
            type="button"
            onClick={() => {
              reset()
              setAdding(true)
            }}
            disabled={!supported || keys === null}
            className="w-full"
          >
            <Fingerprint className="mr-2 h-4 w-4" /> {PASSKEY_T.add}
          </Button>
        )}
      </CardContent>
    </Card>
  )
}
