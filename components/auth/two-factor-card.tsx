'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { Copy, Loader2, ShieldCheck, ShieldOff } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { TFA_T } from '@/lib/auth/two-factor-texts'

interface Status {
  enabled: boolean
  enabled_at: string | null
  recovery_left: number
}

async function call(body: Record<string, unknown>) {
  const res = await fetch('/api/auth/two-factor', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(j.error || TFA_T.failed)
  return j
}

/** Ustawienia → Zmiana hasła → „Weryfikacja dwuetapowa (2FA)”: włączanie kodem z aplikacji, kody zapasowe, wyłączanie. */
export function TwoFactorCard({ locale = APP_LOCALE }: { locale?: string }) {
  const [status, setStatus] = useState<Status | null>(null)
  const [setup, setSetup] = useState<{ qr: string; secret: string } | null>(null)
  const [recovery, setRecovery] = useState<string[] | null>(null)
  const [disabling, setDisabling] = useState(false)
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch('/api/auth/two-factor', { cache: 'no-store' })
    if (res.ok) setStatus(await res.json())
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : TFA_T.failed)
    } finally {
      setBusy(false)
    }
  }

  const start = () =>
    run(async () => {
      const j = await call({ action: 'start' })
      setSetup({ qr: j.qr, secret: j.secret })
      setCode('')
    })

  const enable = () =>
    run(async () => {
      const j = await call({ action: 'enable', code, password })
      setSetup(null)
      setCode('')
      setRecovery(j.recovery_codes)
      toast.success(TFA_T.enabledToast)
      await load()
    })

  const disable = () =>
    run(async () => {
      await call({ action: 'disable', code, password })
      setDisabling(false)
      setCode('')
      setPassword('')
      toast.success(TFA_T.disabledToast)
      await load()
    })

  const newRecovery = () =>
    run(async () => {
      const j = await call({ action: 'recovery', code })
      setCode('')
      setRecovery(j.recovery_codes)
      await load()
    })

  const copy = async () => {
    if (!recovery) return
    await navigator.clipboard.writeText(recovery.join('\n')).catch(() => undefined)
    toast.success(TFA_T.recoveryCopied)
  }

  const since = status?.enabled_at ? new Date(status.enabled_at).toLocaleDateString(locale) : ''

  return (
    <Card className="max-w-md">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ShieldCheck className="h-5 w-5 text-primary" /> {TFA_T.title}
        </CardTitle>
        <CardDescription>{status?.enabled ? TFA_T.descOn(since) : TFA_T.descOff}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {recovery && (
          <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 dark:border-amber-700 dark:bg-amber-950/40">
            <p className="text-sm font-medium">{TFA_T.recoveryTitle}</p>
            <p className="text-xs text-muted-foreground">{TFA_T.recoveryDesc}</p>
            <div className="grid grid-cols-2 gap-1 font-mono text-sm">
              {recovery.map(c => (
                <span key={c}>{c}</span>
              ))}
            </div>
            <div className="flex gap-2">
              <Button type="button" size="sm" variant="outline" onClick={copy}>
                <Copy className="mr-1 h-4 w-4" /> {TFA_T.recoveryCopy}
              </Button>
              <Button type="button" size="sm" onClick={() => setRecovery(null)}>
                {TFA_T.recoveryDone}
              </Button>
            </div>
          </div>
        )}

        {!status ? (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        ) : !status.enabled ? (
          setup ? (
            <div className="space-y-3">
              <p className="text-sm">{TFA_T.step1}</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={setup.qr} alt="QR" width={220} height={220} className="rounded-md border bg-white p-1" />
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">{TFA_T.manualKey}</p>
                <code className="block break-all rounded bg-muted px-2 py-1 text-xs">
                  {setup.secret.replace(/(.{4})/g, '$1 ').trim()}
                </code>
              </div>
              <p className="text-sm">{TFA_T.step2}</p>
              <Input
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder={TFA_T.codePlaceholder}
                value={code}
                onChange={e => setCode(e.target.value)}
                className="text-center font-mono tracking-widest"
              />
              <div className="space-y-1">
                <Label htmlFor="tfa-enable-pass">{TFA_T.disablePassword}</Label>
                <Input
                  id="tfa-enable-pass"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                />
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  onClick={enable}
                  disabled={busy || code.replace(/\s/g, '').length < 6 || !password}
                >
                  {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {TFA_T.confirm}
                </Button>
                <Button type="button" variant="ghost" onClick={() => setSetup(null)} disabled={busy}>
                  {TFA_T.cancel}
                </Button>
              </div>
            </div>
          ) : (
            <Button type="button" onClick={start} disabled={busy} className="w-full">
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-2 h-4 w-4" />}{' '}
              {TFA_T.enable}
            </Button>
          )
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">{TFA_T.recoveryLeft(status.recovery_left)}</p>
            <div className="space-y-2">
              <Label htmlFor="tfa-code">{TFA_T.disableCode}</Label>
              <Input
                id="tfa-code"
                autoComplete="one-time-code"
                placeholder={TFA_T.codePlaceholder}
                value={code}
                onChange={e => setCode(e.target.value)}
                className="font-mono"
              />
            </div>
            {disabling && (
              <div className="space-y-2">
                <Label htmlFor="tfa-pass">{TFA_T.disablePassword}</Label>
                <Input
                  id="tfa-pass"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                />
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={newRecovery}
                disabled={busy || !code.trim() || disabling}
              >
                {TFA_T.recoveryNew}
              </Button>
              {disabling ? (
                <>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={disable}
                    disabled={busy || !code.trim() || !password}
                  >
                    {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} <ShieldOff className="mr-1 h-4 w-4" />{' '}
                    {TFA_T.disable}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setDisabling(false)} disabled={busy}>
                    {TFA_T.cancel}
                  </Button>
                </>
              ) : (
                <Button type="button" variant="ghost" size="sm" onClick={() => setDisabling(true)} disabled={busy}>
                  <ShieldOff className="mr-1 h-4 w-4" /> {TFA_T.disable}
                </Button>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
