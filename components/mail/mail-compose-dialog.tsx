'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2, Paperclip, Send, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { browserSupabase } from '@/lib/supabase/lazy-client'
import { STAGING_BUCKET } from '@/lib/storage/upload-limits'
import { MT } from '@/lib/mail/texts'
import { accountUrl, mailApi, type MailAccountPublic } from './mail-api'

export interface ComposeDraft {
  accountId: string
  to: string
  cc: string
  bcc?: string
  subject: string
  text: string
  quote: string
  source: { folder: string; id: string; mode: 'reply' | 'replyAll' | 'forward' } | null
  forwardsAttachments?: boolean
  /** Pliki dołączone od razu (np. podpisany protokół). */
  files?: File[]
}

const MAX_TOTAL = 20 * 1024 * 1024

async function stageFile(companyId: string, file: File) {
  const res = await fetch('/api/uploads/prepare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ company_id: companyId, file_name: file.name, size: file.size }),
  })
  const prep = (await res.json().catch(() => ({}))) as { path?: string; token?: string; error?: string }
  if (!res.ok || !prep.path || !prep.token) throw new Error(prep.error || file.name)
  const { error } = await (await browserSupabase()).storage.from(STAGING_BUCKET).uploadToSignedUrl(prep.path, prep.token, file, { contentType: file.type || 'application/octet-stream' })
  if (error) throw new Error(`${file.name}: ${error.message}`)
  return { path: prep.path, name: file.name, type: file.type }
}

export function MailComposeDialog({
  draft,
  accounts,
  companyId,
  signatureCompanyId = null,
  onClose,
  onSent,
}: {
  draft: ComposeDraft | null
  accounts: MailAccountPublic[]
  companyId: string | null
  /** Firma, z której biorą się stopki-wizytówki osób (jak w „Ostatnich mailach”); null = poczta prywatna, tylko podpis ze skrzynki. */
  signatureCompanyId?: string | null
  onClose: () => void
  onSent: (accountId: string) => void
}) {
  const [d, setD] = useState<ComposeDraft | null>(draft)
  const [files, setFiles] = useState<File[]>([])
  const [showCc, setShowCc] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  // Stopki osób w firmie: każdy ma swoją (domyślnie wybrana), Właściciel/Administrator widzi też stopki innych
  const [sigOptions, setSigOptions] = useState<{ id: string; label: string }[] | null>(null)
  const [sigChoice, setSigChoice] = useState<string>('none')
  const sigKey = `mail-signature-${signatureCompanyId ?? 'private'}`
  const account = accounts.find(a => a.id === d?.accountId) ?? null
  const hasBoxSig = !!account?.my_signature?.trim()
  useEffect(() => {
    if (!draft || !signatureCompanyId) {
      setSigOptions(signatureCompanyId ? null : [])
      return
    }
    let off = false
    fetch(`/api/email-signatures?companyId=${encodeURIComponent(signatureCompanyId)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then((j: { members?: { user_id: string; name: string; email: string; is_me: boolean; signature: { enabled: boolean; full_name: string } | null }[] } | null) => {
        if (off) return
        const members = (j?.members ?? []).filter(m => m.signature?.enabled)
        const opts = members.map(m => {
          const n = m.signature!.full_name || m.name || m.email
          return { id: m.user_id, label: m.is_me ? MT.signatureMine(n) : n }
        })
        setSigOptions(opts)
        let saved: string | null = null
        try {
          saved = localStorage.getItem(sigKey)
        } catch {
          /* pomijamy */
        }
        const mine = members.find(m => m.is_me)
        setSigChoice(saved && (saved === 'none' || saved === 'box' || opts.some(o => o.id === saved)) ? saved : mine ? mine.user_id : opts[0]?.id ?? 'none')
      })
      .catch(() => !off && setSigOptions([]))
    return () => {
      off = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, signatureCompanyId])
  const chooseSig = (v: string) => {
    setSigChoice(v)
    try {
      localStorage.setItem(sigKey, v)
    } catch {
      /* pomijamy */
    }
  }
  const showSigPicker = !!signatureCompanyId
  // Gdy stopka z firmy nie jest dostępna, a osoba ma podpis w skrzynce – domyślnie on
  useEffect(() => {
    if (sigOptions && !sigOptions.length && sigChoice === 'none' && hasBoxSig && signatureCompanyId) setSigChoice('box')
  }, [sigOptions, sigChoice, hasBoxSig, signatureCompanyId])

  useEffect(() => {
    setD(draft)
    setFiles(draft?.files ?? [])
    setError(null)
    setShowCc(!!draft?.cc)
  }, [draft])

  if (!d) return null
  const set = (p: Partial<ComposeDraft>) => setD({ ...d, ...p })
  const title = d.source?.mode === 'forward' ? MT.composeForward : d.source ? MT.composeReply : MT.compose

  const send = async () => {
    setError(null)
    if (!d.to.trim() && !d.cc.trim() && !(d.bcc ?? '').trim()) return setError(MT.errRecipients)
    const total = files.reduce((s, f) => s + f.size, 0)
    if (total > MAX_TOTAL) return setError(MT.errTooBig(20))
    setBusy(true)
    try {
      const attachments = []
      for (const f of files) attachments.push(await stageFile(companyId!, f))
      await mailApi(accountUrl(d.accountId, '/send'), {
        method: 'POST',
        body: JSON.stringify({
          to: d.to,
          cc: d.cc,
          bcc: d.bcc ?? '',
          subject: d.subject,
          text: d.text,
          quote: d.quote,
          source: d.source,
          companyId,
          attachments,
          signature: showSigPicker ? sigChoice : 'none',
          signatureCompanyId,
        }),
      })
      toast.success(MT.sent)
      onSent(d.accountId)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={v => !v && !busy && onClose()}>
      <DialogContent className="max-h-[95vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="space-y-2">
          {accounts.length > 1 && !d.source && (
            <div className="grid grid-cols-[70px_1fr] items-center gap-2">
              <Label>{MT.fromAccount}</Label>
              <select className="h-9 rounded-md border bg-background px-2 text-sm" value={d.accountId} onChange={e => set({ accountId: e.target.value })}>
                {accounts.map(a => (
                  <option key={a.id} value={a.id}>
                    {a.sender_name ? `${a.sender_name} <${a.email}>` : a.email}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid grid-cols-[70px_1fr_auto] items-center gap-2">
            <Label>{MT.to}</Label>
            <Input value={d.to} onChange={e => set({ to: e.target.value })} placeholder={MT.recipientsHint} autoFocus={!d.to} />
            {!showCc && (
              <Button variant="ghost" size="sm" onClick={() => setShowCc(true)}>
                {MT.showCcBcc}
              </Button>
            )}
          </div>
          {showCc && (
            <>
              <div className="grid grid-cols-[70px_1fr] items-center gap-2">
                <Label>{MT.cc}</Label>
                <Input value={d.cc} onChange={e => set({ cc: e.target.value })} />
              </div>
              <div className="grid grid-cols-[70px_1fr] items-center gap-2">
                <Label>{MT.bcc}</Label>
                <Input value={d.bcc ?? ''} onChange={e => set({ bcc: e.target.value })} />
              </div>
            </>
          )}
          <div className="grid grid-cols-[70px_1fr] items-center gap-2">
            <Label>{MT.subject}</Label>
            <Input value={d.subject} onChange={e => set({ subject: e.target.value })} />
          </div>
          <Textarea value={d.text} onChange={e => set({ text: e.target.value })} rows={12} autoFocus={!!d.to} className="font-sans" />
          {showSigPicker && (
            <label className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              {MT.signatureLabel}:
              <select
                className="h-8 rounded-md border bg-background px-2 text-xs text-foreground"
                value={sigChoice}
                onChange={e => chooseSig(e.target.value)}
                disabled={sigOptions === null}
              >
                {(sigOptions ?? []).map(o => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
                {hasBoxSig && <option value="box">{MT.signatureBox}</option>}
                <option value="none">{MT.signatureNone}</option>
              </select>
              {sigOptions?.length === 0 ? <span className="text-xs">{MT.signaturePickHint}</span> : sigChoice !== 'none' ? <span className="text-xs">{MT.signatureAdded}</span> : null}
            </label>
          )}
          {d.quote && <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded border-l-4 bg-muted/40 p-2 text-xs text-muted-foreground">{d.quote}</pre>}
          {d.forwardsAttachments && <p className="text-xs text-muted-foreground">{MT.originalAttachments}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {files.map((f, i) => (
              <span key={i} className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs">
                {f.name}
                <button type="button" onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
          {error && <p className="rounded bg-red-50 p-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-200">{error}</p>}
          <div className="flex items-center justify-between gap-2">
            <div>
              <input
                ref={fileRef}
                type="file"
                multiple
                className="hidden"
                onChange={e => {
                  setFiles([...files, ...Array.from(e.target.files ?? [])])
                  e.target.value = ''
                }}
              />
              <Button variant="outline" size="sm" disabled={!companyId} title={companyId ? undefined : MT.attachmentsNeedCompany} onClick={() => fileRef.current?.click()}>
                <Paperclip className="mr-1 h-4 w-4" />
                {MT.addAttachment}
              </Button>
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={onClose} disabled={busy}>
                {MT.discard}
              </Button>
              <Button onClick={send} disabled={busy}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                {busy ? MT.sending : MT.send}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
