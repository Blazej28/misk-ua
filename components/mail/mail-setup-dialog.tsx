'use client'

import { useState } from 'react'
import { AlertTriangle, Loader2, Mail, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { MT } from '@/lib/mail/texts'
import { mailApi, type MailAccountPublic, type MailPresetPublic } from './mail-api'

interface Detect {
  kind: 'microsoft' | 'imap' | 'unknown'
  preset: { id: string; name: string } | null
  microsoft: boolean
}

const selectCls = 'h-9 w-full rounded-md border bg-background px-2 text-sm'

export function MailSetupDialog({
  open,
  onOpenChange,
  presets,
  microsoft,
  defaultName,
  isPrivate = false,
  onConnected,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  presets: MailPresetPublic[]
  microsoft: boolean
  defaultName: string
  /** Skrzynka z części Prywatne (nie pokazuje się w firmie). */
  isPrivate?: boolean
  onConnected: (a: MailAccountPublic) => void
}) {
  const [step, setStep] = useState<'email' | 'choose' | 'imap'>('email')
  const [email, setEmail] = useState('')
  const [detect, setDetect] = useState<Detect | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [presetId, setPresetId] = useState('')
  const [f, setF] = useState({
    display_name: defaultName,
    password: '',
    username: '',
    imap_host: '',
    imap_port: '993',
    imap_secure: true,
    smtp_host: '',
    smtp_port: '465',
    smtp_secure: true,
  })
  const [advanced, setAdvanced] = useState(false)

  const reset = () => {
    setStep('email')
    setDetect(null)
    setError(null)
    setBusy(false)
    setAdvanced(false)
    setF(v => ({ ...v, password: '' }))
  }

  const applyPreset = (id: string) => {
    setPresetId(id)
    const p = presets.find(x => x.id === id)
    if (p) {
      setF(v => ({ ...v, imap_host: p.imap.host, imap_port: String(p.imap.port), imap_secure: p.imap.secure, smtp_host: p.smtp.host, smtp_port: String(p.smtp.port), smtp_secure: p.smtp.secure }))
      setAdvanced(false)
    } else {
      const domain = email.split('@')[1] ?? ''
      setF(v => ({ ...v, imap_host: domain ? `imap.${domain}` : '', smtp_host: domain ? `smtp.${domain}` : '', imap_port: '993', smtp_port: '465', imap_secure: true, smtp_secure: true }))
      setAdvanced(true)
    }
  }

  const check = async () => {
    setError(null)
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return setError(MT.errEmail)
    setBusy(true)
    try {
      const d = await mailApi<Detect>(`/api/poczta/detect?email=${encodeURIComponent(email.trim())}`)
      setDetect(d)
      setF(v => ({ ...v, username: email.trim() }))
      applyPreset(d.preset?.id ?? '')
      setStep(d.kind === 'imap' ? 'imap' : 'choose')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const connectImap = async () => {
    setError(null)
    if (!f.password) return setError(MT.errPassword)
    setBusy(true)
    try {
      const r = await mailApi<{ account: MailAccountPublic }>('/api/poczta/accounts', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          is_private: isPrivate,
          ...f,
          imap_port: Number(f.imap_port),
          smtp_port: Number(f.smtp_port),
        }),
      })
      toast.success(MT.setupConnected)
      onConnected(r.account)
      reset()
      onOpenChange(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const preset = presets.find(p => p.id === presetId)
  const hint = preset?.hint ? MT.presetHints[preset.hint] ?? null : null
  // Już przy wpisywaniu adresu (np. @onet.pl): ostrzeżenie, że trzeba włączyć IMAP w poczcie
  const typedDomain = email.trim().toLowerCase().split('@')[1] ?? ''
  const typedPreset = typedDomain ? presets.find(p => p.domains?.includes(typedDomain)) : undefined
  const typedHint = typedPreset?.hint ? MT.presetHints[typedPreset.hint] ?? null : null
  const hintBox = (text: string) => (
    <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
      <p className="mb-1 flex items-center gap-1.5 text-sm font-semibold">
        <AlertTriangle className="h-4 w-4 shrink-0" />
        {MT.imapCheckTitle}
      </p>
      <p className="text-xs leading-relaxed">{text}</p>
    </div>
  )

  return (
    <Dialog
      open={open}
      onOpenChange={v => {
        if (!v) reset()
        onOpenChange(v)
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{MT.setupTitle}</DialogTitle>
          <DialogDescription>{MT.privacyNote}</DialogDescription>
        </DialogHeader>

        {step === 'email' && (
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="mail-email">{MT.setupEmail}</Label>
              <Input id="mail-email" type="email" autoFocus value={email} onChange={e => setEmail(e.target.value)} onKeyDown={e => e.key === 'Enter' && check()} placeholder={MT.emailPlaceholder} />
            </div>
            {typedHint && hintBox(typedHint)}
            <Button onClick={check} disabled={busy} className="w-full">
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {busy ? MT.setupChecking : MT.setupCheck}
            </Button>
          </div>
        )}

        {step === 'choose' && (
          <div className="space-y-3">
            {detect?.kind === 'microsoft' && <p className="text-sm font-medium">{MT.setupDetected('Microsoft 365 / Outlook')}</p>}
            <div className="rounded-lg border p-3">
              <p className="mb-1 font-medium">{MT.setupMicrosoft}</p>
              <p className="mb-3 text-sm text-muted-foreground">{microsoft ? MT.setupMicrosoftHint : MT.setupMicrosoftOff}</p>
              <Button disabled={!microsoft} onClick={() => (window.location.href = `/api/poczta/microsoft/start?email=${encodeURIComponent(email.trim())}${isPrivate ? '&private=1' : ''}`)}>
                <ShieldCheck className="mr-2 h-4 w-4" />
                {MT.setupMicrosoft}
              </Button>
            </div>
            <div className="rounded-lg border p-3">
              <p className="mb-1 font-medium">{MT.setupImap}</p>
              <p className="mb-3 text-sm text-muted-foreground">{MT.setupImapHint}</p>
              <Button variant="outline" onClick={() => setStep('imap')}>
                <Mail className="mr-2 h-4 w-4" />
                {MT.setupImap}
              </Button>
            </div>
          </div>
        )}

        {step === 'imap' && (
          <div className="space-y-3">
            {detect?.preset && <p className="text-sm font-medium">{MT.setupDetected(detect.preset.name)}</p>}
            <div className="space-y-1">
              <Label>{MT.setupEmail}</Label>
              <Input value={email} disabled />
            </div>
            <div className="space-y-1">
              <Label>{MT.setupProvider}</Label>
              <select className={selectCls} value={presetId} onChange={e => applyPreset(e.target.value)}>
                {presets.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
                <option value="">{MT.setupProviderOther}</option>
              </select>
            </div>
            {hint && hintBox(hint)}
            <div className="space-y-1">
              <Label>{MT.setupName}</Label>
              <Input value={f.display_name} onChange={e => setF({ ...f, display_name: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>{MT.setupPassword}</Label>
              <Input type="password" autoComplete="new-password" autoFocus value={f.password} onChange={e => setF({ ...f, password: e.target.value })} onKeyDown={e => e.key === 'Enter' && connectImap()} />
            </div>
            <button type="button" className="text-sm text-primary underline" onClick={() => setAdvanced(v => !v)}>
              {MT.setupAdvanced}
            </button>
            {advanced && (
              <div className="space-y-3 rounded-lg border p-3">
                <div className="space-y-1">
                  <Label>{MT.setupUsername}</Label>
                  <Input value={f.username} onChange={e => setF({ ...f, username: e.target.value })} />
                </div>
                {(['imap', 'smtp'] as const).map(k => (
                  <div key={k} className="grid grid-cols-[1fr_80px_auto] items-end gap-2">
                    <div className="space-y-1">
                      <Label>{k === 'imap' ? MT.setupImapHost : MT.setupSmtpHost}</Label>
                      <Input value={f[`${k}_host`]} onChange={e => setF({ ...f, [`${k}_host`]: e.target.value })} />
                    </div>
                    <div className="space-y-1">
                      <Label>{MT.setupPort}</Label>
                      <Input inputMode="numeric" value={f[`${k}_port`]} onChange={e => setF({ ...f, [`${k}_port`]: e.target.value.replace(/\D/g, '') })} />
                    </div>
                    <label className="flex h-9 items-center gap-2 text-sm">
                      <Switch checked={f[`${k}_secure`]} onCheckedChange={v => setF({ ...f, [`${k}_secure`]: v })} />
                      {MT.setupSsl}
                    </label>
                  </div>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              {detect?.kind !== 'imap' && (
                <Button variant="ghost" onClick={() => setStep('choose')}>
                  {MT.back}
                </Button>
              )}
              <Button onClick={connectImap} disabled={busy} className="flex-1">
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                {busy ? MT.setupConnecting : MT.setupConnect}
              </Button>
            </div>
          </div>
        )}

        {error && (
          <div className="space-y-2 rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-200">
            <p>{error}</p>
            {/* Błąd logowania: przypominamy, gdzie u tego dostawcy włącza się IMAP */}
            {step === 'imap' && hint && (
              <p className="border-t border-red-200 pt-2 text-xs text-red-800 dark:border-red-900 dark:text-red-200">
                {MT.imapCheckAfterError} {hint}
              </p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
