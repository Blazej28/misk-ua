'use client'

import { initialSignature, rememberSignature } from '@/lib/email/signature-choice'
import { useEffect, useState } from 'react'
import { PenLine } from 'lucide-react'
import { toast } from 'sonner'
import { browserSupabase } from '@/lib/supabase/lazy-client'
import { STAGING_BUCKET } from '@/lib/storage/upload-limits'
import { MT } from '@/lib/mail/texts'
import { accountUrl, mailApi, type MailAccountPublic } from './mail-api'
import { clearSavedDraft, ComposeWindow } from './compose/compose-window'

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

/** Microsoft 365 sam wstawia nazwę skrzynki jako nadawcę, więc nie obiecujemy tu nazwiska osoby. */
const senderLine = (a: MailAccountPublic) =>
  a.sender_name && a.provider !== 'microsoft' ? `${a.sender_name} <${a.email}>` : a.email
/** Podpis ze skrzynki doklejony w treści (tylko poczta prywatna – w firmie stopkę wybiera się w oknie). */
const boxSignatureTail = (a: MailAccountPublic | null) => (a?.my_signature ? `\n\n-- \n${a.my_signature}` : '')

async function stageFile(companyId: string, file: File) {
  const res = await fetch('/api/uploads/prepare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ company_id: companyId, file_name: file.name, size: file.size }),
  })
  const prep = (await res.json().catch(() => ({}))) as { path?: string; token?: string; error?: string }
  if (!res.ok || !prep.path || !prep.token) throw new Error(prep.error || file.name)
  const { error } = await (
    await browserSupabase()
  ).storage
    .from(STAGING_BUCKET)
    .uploadToSignedUrl(prep.path, prep.token, file, { contentType: file.type || 'application/octet-stream' })
  if (error) throw new Error(`${file.name}: ${error.message}`)
  return { path: prep.path, name: file.name, type: file.type }
}

export function MailComposeDialog({
  draft,
  accounts,
  companyId,
  signatureCompanyId = null,
  userKey = 'me',
  onClose,
  onSent,
}: {
  draft: ComposeDraft | null
  accounts: MailAccountPublic[]
  companyId: string | null
  /** Firma, z której biorą się stopki-wizytówki osób (jak w „Ostatnich mailach”); null = poczta prywatna, tylko podpis ze skrzynki. */
  signatureCompanyId?: string | null
  /** id osoby – szablony i szkic zapisują się osobno dla każdej osoby */
  userKey?: string
  onClose: () => void
  onSent: (accountId: string) => void
}) {
  const [d, setD] = useState<ComposeDraft | null>(draft)
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Stopki osób w firmie: każdy ma swoją (domyślnie wybrana), Właściciel/Administrator widzi też stopki innych
  const [sigOptions, setSigOptions] = useState<{ id: string; label: string }[] | null>(null)
  const [savedSig, setSavedSig] = useState<string | null>(null)
  const [pickedSig, setPickedSig] = useState<string | null>(null)
  const [mySigId, setMySigId] = useState<string | null>(null)
  const sigKey = `mail-signature-${signatureCompanyId ?? 'private'}`
  const account = accounts.find(a => a.id === d?.accountId) ?? null
  const hasBoxSig = !!account?.my_signature?.trim()
  // Podpis tekstowy zależy od skrzynki w polu „Od”, dlatego liczymy przy każdym rysowaniu
  const sigChoice =
    pickedSig && !(pickedSig === 'box' && !hasBoxSig) ? pickedSig : initialSignature(savedSig, mySigId, hasBoxSig)
  useEffect(() => {
    if (!draft || !signatureCompanyId) {
      setSigOptions(signatureCompanyId ? null : [])
      return
    }
    let off = false
    fetch(`/api/email-signatures?companyId=${encodeURIComponent(signatureCompanyId)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(
        (
          j: {
            members?: {
              user_id: string
              name: string
              email: string
              is_me: boolean
              signature: { enabled: boolean; full_name: string } | null
            }[]
          } | null,
        ) => {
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
          setMySigId(members.find(m => m.is_me)?.user_id ?? null)
          setSavedSig(saved)
          setPickedSig(null)
        },
      )
      .catch(() => !off && setSigOptions([]))
    return () => {
      off = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, signatureCompanyId])
  const chooseSig = (v: string) => {
    setPickedSig(v)
    if (!rememberSignature(v, mySigId)) return
    try {
      localStorage.setItem(sigKey, v)
    } catch {
      /* pomijamy */
    }
  }
  const showSigPicker = !!signatureCompanyId

  useEffect(() => {
    setD(draft)
    setFiles(draft?.files ?? [])
    setError(null)
  }, [draft])

  if (!d) return null
  const set = (p: Partial<ComposeDraft>) => setD({ ...d, ...p })
  const title = d.source?.mode === 'forward' ? MT.composeForward : d.source ? MT.composeReply : MT.compose
  const autosaveKey = d.source || d.files?.length ? null : `${userKey}-${signatureCompanyId ?? 'private'}`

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
      clearSavedDraft(autosaveKey)
      onSent(d.accountId)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const from =
    accounts.length > 1 && !d.source ? (
      <label className="flex min-h-10 items-center gap-2 border-b px-4">
        <span className="w-10 shrink-0 text-[13px] text-muted-foreground">{MT.cwFrom}</span>
        <select
          className="h-9 min-w-0 flex-1 cursor-pointer truncate bg-transparent text-sm outline-none"
          value={d.accountId}
          onChange={e => set({ accountId: e.target.value })}
        >
          {accounts.map(a => (
            <option key={a.id} value={a.id}>
              {senderLine(a)}
            </option>
          ))}
        </select>
      </label>
    ) : account ? (
      <div className="flex min-h-10 items-center gap-2 border-b px-4 text-sm">
        <span className="w-10 shrink-0 text-[13px] text-muted-foreground">{MT.cwFrom}</span>
        <span className="truncate" title={account.provider === 'microsoft' ? MT.microsoftSenderHint : undefined}>
          {senderLine(account)}
        </span>
      </div>
    ) : null

  const signaturePicker = showSigPicker ? (
    <label
      className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-[13px] text-muted-foreground hover:bg-foreground/[0.06]"
      title={sigOptions?.length === 0 ? MT.signaturePickHint : MT.signatureAdded}
    >
      <PenLine className="h-4 w-4" />
      <span className="sr-only">{MT.cwSignature}</span>
      <select
        className="max-w-[150px] cursor-pointer truncate bg-transparent text-[13px] text-foreground outline-none"
        value={sigChoice}
        onChange={e => chooseSig(e.target.value)}
        disabled={sigOptions === null}
        aria-label={MT.cwSignature}
      >
        {(sigOptions ?? []).map(o => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
        {hasBoxSig && <option value="box">{MT.signatureBox}</option>}
        <option value="none">{MT.signatureNone}</option>
      </select>
    </label>
  ) : null

  return (
    <ComposeWindow
      key={autosaveKey ?? `${d.source?.id ?? 'new'}-${d.source?.mode ?? ''}`}
      title={title}
      fields={{ to: d.to, cc: d.cc, bcc: d.bcc ?? '', subject: d.subject, text: d.text }}
      onChange={p => set(p)}
      from={from}
      initialCcOpen={!!d.cc || !!d.bcc}
      quote={d.quote}
      files={files}
      onFiles={setFiles}
      attachDisabledReason={companyId ? null : MT.attachmentsNeedCompany}
      notes={d.forwardsAttachments ? MT.originalAttachments : null}
      footerExtra={signaturePicker}
      signatureTail={signatureCompanyId ? '' : boxSignatureTail(account)}
      companyId={signatureCompanyId ?? companyId}
      templatesCompanyId={signatureCompanyId}
      userKey={userKey}
      autosaveKey={autosaveKey}
      busy={busy}
      error={error}
      onSend={send}
      onClose={onClose}
      onDiscard={() => {
        clearSavedDraft(autosaveKey)
        onClose()
      }}
    />
  )
}
