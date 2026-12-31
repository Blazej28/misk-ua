'use client'

import { useState } from 'react'
import { AlertTriangle, ExternalLink, Loader2, Mail, ShieldCheck } from 'lucide-react'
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
  companyId = null,
  onConnected,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  presets: MailPresetPublic[]
  microsoft: boolean
  defaultName: string
  /** Skrzynka z części Prywatne (nie pokazuje się w firmie). */
  isPrivate?: boolean
  /** Firma, w której podłączamy: nowa skrzynka będzie widoczna tylko w niej. */
  companyId?: string | null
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
      setF(v => ({
        ...v,
        imap_host: p.imap.host,
        imap_port: String(p.imap.port),
        imap_secure: p.imap.secure,
        smtp_host: p.smtp.host,
        smtp_port: String(p.smtp.port),
        smtp_secure: p.smtp.secure,
      }))
      setAdvanced(false)
    } else {
      const domain = email.split('@')[1] ?? ''
      setF(v => ({
        ...v,
        imap_host: domain ? `imap.${domain}` : '',
        smtp_host: domain ? `smtp.${domain}` : '',
        imap_port: '993',
        smtp_port: '465',
        imap_secure: true,
        smtp_secure: true,
      }))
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
          company_id: isPrivate ? null : companyId,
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
  const hint = preset?.hint ? (MT.presetHints[preset.hint] ?? null) : null
  // Już przy wpisywaniu adresu (np. @onet.pl): ostrzeżenie, że trzeba włączyć IMAP w poczcie
  const typedDomain = email.trim().toLowerCase().split('@')[1] ?? ''
  const typedPreset = typedDomain ? presets.find(p => p.domains?.includes(typedDomain)) : undefined
  const typedHint = typedPreset?.hint ? (MT.presetHints[typedPreset.hint] ?? null) : null
  // Gmail: zamiast „włącz IMAP” (w Gmailu zawsze włączony) – instrukcja hasła do aplikacji z linkami
  const isGmail = presetId === 'gmail'
  const typedGmail = typedPreset?.id === 'gmail'
  const domain = email.trim().toLowerCase().split('@')[1] ?? ''
  const gmailWorkspace = isGmail && !!domain && domain !== 'gmail.com' && domain !== 'googlemail.com'
  const pwLen = f.password.length
  const G = MT.gmailGuide
  const gmailGuide = (
    <div className="rounded-xl border border-sky-300 bg-sky-50 p-3 text-sky-950 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-100">
      <p className="mb-1 text-sm font-semibold">{G.title}</p>
      <p className="mb-2 text-xs leading-relaxed">{G.intro}</p>
      <ol className="space-y-2">
        {(G.steps as readonly { text: string; link?: string; label?: string }[]).map((s, i) => (
          <li key={i} className="flex gap-2 text-xs leading-relaxed">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-600 text-[11px] font-bold text-white">
              {i + 1}
            </span>
            <span className="min-w-0">
              {s.text}
              {s.link && (
                <a
                  href={s.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 flex w-fit items-center gap-1 rounded-md bg-white px-2 py-1 font-semibold text-sky-700 underline-offset-2 shadow-sm hover:underline dark:bg-sky-900 dark:text-sky-100"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  {s.label}
                </a>
              )}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-2 flex items-start gap-1.5 text-xs font-semibold">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {G.notPassword}
      </p>
      <p className="mt-1 text-xs leading-relaxed opacity-90">{G.noAppPasswords}</p>
      {gmailWorkspace && (
        <p className="mt-2 rounded-md bg-white/70 p-2 text-xs dark:bg-sky-900/60">{G.workspace(domain)}</p>
      )}
    </div>
  )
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
              <Input
                id="mail-email"
                type="email"
                autoFocus
                value={email}
                onChange={e => setEmail(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && check()}
                placeholder={MT.emailPlaceholder}
              />
            </div>
            {typedGmail ? (
              <p className="rounded-xl bg-sky-50 p-3 text-xs text-sky-950 dark:bg-sky-950 dark:text-sky-100">
                {G.typedNote}
              </p>
            ) : (
              typedHint && hintBox(typedHint)
            )}
            <Button onClick={check} disabled={busy} className="w-full">
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {busy ? MT.setupChecking : MT.setupCheck}
            </Button>
          </div>
        )}

        {step === 'choose' && (
          <div className="space-y-3">
            {detect?.kind === 'microsoft' && (
              <p className="text-sm font-medium">{MT.setupDetected('Microsoft 365 / Outlook')}</p>
            )}
            <div className="rounded-lg border p-3">
              <p className="mb-1 font-medium">{MT.setupMicrosoft}</p>
              <p className="mb-3 text-sm text-muted-foreground">
                {microsoft ? MT.setupMicrosoftHint : MT.setupMicrosoftOff}
              </p>
              <Button
                disabled={!microsoft}
                onClick={() =>
                  (window.location.href = `/api/poczta/microsoft/start?email=${encodeURIComponent(email.trim())}${isPrivate ? '&private=1' : companyId ? `&companyId=${encodeURIComponent(companyId)}` : ''}`)
                }
              >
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
              <Input aria-label={MT.setupEmail} value={email} disabled />
            </div>
            <div className="space-y-1">
              <Label>{MT.setupProvider}</Label>
              <select
                aria-label={MT.setupProvider}
                className={selectCls}
                value={presetId}
                onChange={e => applyPreset(e.target.value)}
              >
                {presets.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
                <option value="">{MT.setupProviderOther}</option>
              </select>
            </div>
            {isGmail ? gmailGuide : hint && hintBox(hint)}
            <div className="space-y-1">
              <Label>{MT.setupName}</Label>
              <Input
                aria-label={MT.setupName}
                value={f.display_name}
                onChange={e => setF({ ...f, display_name: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>{isGmail ? G.passwordLabel : MT.setupPassword}</Label>
              <Input
                aria-label={isGmail ? G.passwordLabel : MT.setupPassword}
                type="password"
                autoComplete="new-password"
                autoFocus
                value={f.password}
                placeholder={isGmail ? G.passwordPlaceholder : undefined}
                // Gmail pokazuje hasło do aplikacji w grupach po 4 – spacje usuwamy sami
                onChange={e => setF({ ...f, password: isGmail ? e.target.value.replace(/\s+/g, '') : e.target.value })}
                onKeyDown={e => e.key === 'Enter' && connectImap()}
              />
              {isGmail && pwLen > 0 && pwLen !== 16 && (
                <p className="text-xs text-amber-700 dark:text-amber-300">{G.lengthWarn(pwLen)}</p>
              )}
            </div>
            <button type="button" className="text-sm text-primary underline" onClick={() => setAdvanced(v => !v)}>
              {MT.setupAdvanced}
            </button>
            {advanced && (
              <div className="space-y-3 rounded-lg border p-3">
                <div className="space-y-1">
                  <Label>{MT.setupUsername}</Label>
                  <Input
                    aria-label={MT.setupUsername}
                    value={f.username}
                    onChange={e => setF({ ...f, username: e.target.value })}
                  />
                </div>
                {(['imap', 'smtp'] as const).map(k => (
                  <div key={k} className="grid grid-cols-[1fr_80px_auto] items-end gap-2">
                    <div className="space-y-1">
                      <Label>{k === 'imap' ? MT.setupImapHost : MT.setupSmtpHost}</Label>
                      <Input
                        aria-label={k === 'imap' ? MT.setupImapHost : MT.setupSmtpHost}
                        value={f[`${k}_host`]}
                        onChange={e => setF({ ...f, [`${k}_host`]: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>{MT.setupPort}</Label>
                      <Input
                        aria-label={MT.setupPort}
                        inputMode="numeric"
                        value={f[`${k}_port`]}
                        onChange={e => setF({ ...f, [`${k}_port`]: e.target.value.replace(/\D/g, '') })}
                      />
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
            {step === 'imap' && (isGmail || hint) && (
              <p className="border-t border-red-200 pt-2 text-xs text-red-800 dark:border-red-900 dark:text-red-200">
                {isGmail ? G.afterError : `${MT.imapCheckAfterError} ${hint}`}
              </p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
