'use client'

import { initialSignature, rememberSignature } from '@/lib/email/signature-choice'
import { APP_LOCALE } from '@/lib/country'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Ban,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  Sparkles,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Info,
  Loader2,
  Mail,
  Paperclip,
  Pencil,
  RefreshCw,
  Reply,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { EmailAddressText } from '@/components/ui/email-address-text'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { splitEmailBody } from '@/lib/email/body-split'
import { ProjectPackFromDocs } from '@/components/projects/project-pack-from-docs'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

interface InboxLog {
  id: string
  created_at: string
  replied_at: string | null
  from_email: string | null
  subject: string | null
  attachments: number
  saved: number
  status: string
  handled_at?: string | null
  handled_action?: string | null
  opened_at?: string | null
}

interface InboxMessage extends InboxLog {
  body_text: string | null
  attachment_list: { name: string; size: number | null; type: string }[] | null
  note: string | null
  reply_text: string | null
  documents?: {
    id: string
    file_name: string
    original_file_name: string | null
    file_url: string | null
    mime_type: string | null
    document_type?: string | null
    ai_summary: string | null
    amount?: number | null
    currency?: string | null
    counterparty?: string | null
    ksef_invoice_id?: string | null
    duplicate_of?: string | null
  }[]
}

const HANDLED_LABEL: Record<string, string> = {
  cost: 'dodano do kosztów',
  replied: 'odpowiedziano',
  rejected: 'odrzucono',
  done: 'załatwione',
  auto: 'załatwione',
  spam: 'spam',
}
const COSTABLE = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const pln = (v: number, c: string | null | undefined) =>
  `${v.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${!c || c === 'UAH' ? 'грн' : c}`

const SPREADSHEETS = ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv', 'text/plain']

const fileIcon = (type: string) =>
  type.startsWith('image/')
    ? ImageIcon
    : /sheet|excel|csv|spreadsheet/.test(type)
      ? FileSpreadsheet
      : type === 'application/pdf'
        ? FileText
        : Paperclip
const fileSize = (n: number | null) =>
  !n ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`
const PAGE = 20
/** Tyle maili widać bez przewijania; reszta w przewijanej liście */
const VISIBLE = 5

const STATUS: Record<string, string> = {
  saved: 'dodano',
  processing: 'odczytuję…',
  no_attachments: 'brak załączników',
  error: 'nie udało się odczytać',
  locked: 'PDF z hasłem',
  spam: 'pliki niepobrane',
}

/**
 * Faktury → Zakupy oraz Moje dokumenty → kafelek „Przekazywanie faktur z maila”: adres firmy (<nazwa-firmy>@pl.misk.work),
 * „Kopiuj”, „Ustaw własny adres” (Właściciel/Administrator), „Nowy adres losowy” i ostatnie maile. Załączniki trafiają do Moich dokumentów i (po odczycie AI) do Zakupów.
 */
export function EmailInboxCard({
  companyId,
  className = 'mb-4',
  manageBlocked = false,
  allowChange = false,
  onAddress,
  openEmailId,
  hideAddress = false,
  hideRecent = false,
}: {
  companyId: string
  className?: string
  /** Ustawienia → „Adres e-mail firmy”: lista zablokowanych i pole do blokowania widoczne zawsze (gdzie indziej tylko, gdy ktoś jest zablokowany). */
  manageBlocked?: boolean
  /** Przyciski zmiany adresu („Ustaw własny adres”, „Nowy adres losowy”) – tylko w Ustawieniach, tylko dla Właściciela */
  allowChange?: boolean
  /** Wywoływane z aktualnym adresem (po wczytaniu i po każdej zmianie), np. do instrukcji obok kafelka */
  onAddress?: (address: string) => void
  /** Otwiera od razu „Podgląd” tego maila (np. po kliknięciu powiadomienia w dzwonku: ?email=…) */
  openEmailId?: string | null
  /** Bez nagłówka i adresu – sama lista „Ostatnie maile” (Moje dokumenty; adres jest w Ustawieniach, poda go też MiSKA) */
  hideAddress?: boolean
  /** Bez listy „Ostatnie maile” (Ustawienia → „Adres e-mail firmy”; lista jest w Moich dokumentach) */
  hideRecent?: boolean
}) {
  const [address, setAddress] = useState<string | null>(null)
  const [active, setActive] = useState(true)
  const [recent, setRecent] = useState<InboxLog[]>([])
  const [spam, setSpam] = useState<InboxLog[]>([])
  const [showSpam, setShowSpam] = useState(false)
  const [reload, setReload] = useState(0)
  const [copied, setCopied] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const [replyText, setReplyText] = useState('')
  const [sending, setSending] = useState(false)
  // Stopka odpowiedzi: zapisane stopki z Ustawień („Stopki maili pracowników”); 'none' = prosta stopka „imię, firma”
  const [sigOptions, setSigOptions] = useState<{ id: string; label: string }[] | null>(null)
  const [sigChoice, setSigChoice] = useState<string>('none')
  const [mySigId, setMySigId] = useState<string | null>(null)
  const [canChange, setCanChange] = useState(false)
  const [canBlock, setCanBlock] = useState(false)
  const [saveConfirm, setSaveConfirm] = useState(false)
  const [retrying, setRetrying] = useState<string | null>(null)
  const [pdfPassword, setPdfPassword] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState(false)
  const [custom, setCustom] = useState('')
  const [saving, setSaving] = useState(false)
  const [blocked, setBlocked] = useState<string[]>([])
  const [blockConfirm, setBlockConfirm] = useState<string | null>(null)
  const [blockInput, setBlockInput] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [hasMore, setHasMore] = useState(false)
  const [preview, setPreview] = useState<InboxMessage | null>(null)
  const [previewLoading, setPreviewLoading] = useState<string | null>(null)
  const [showFull, setShowFull] = useState(false)
  const [summarizing, setSummarizing] = useState<string | null>(null)
  const [acting, setActing] = useState<string | null>(null)
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)

  /** Obróbka maila: „Dodaj do kosztów”, „Odrzuć”, „Załatwione”, „Przywróć do obróbki”. */
  const act = async (logId: string, action: 'cost' | 'rejected' | 'done' | 'reopen', documentId?: string) => {
    setActing(documentId ?? action)
    try {
      const r = await fetch('/api/documents/email-inbox/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, logId, action, documentId }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Nie udało się zapisać.')
      const handled = action === 'reopen' ? null : new Date().toISOString()
      const handledAction = action === 'reopen' ? null : action
      setRecent(list =>
        list.map(x => (x.id === logId ? { ...x, handled_at: handled, handled_action: handledAction } : x)),
      )
      setPreview(p =>
        p && p.id === logId
          ? {
              ...p,
              handled_at: handled,
              handled_action: handledAction,
              documents: documentId
                ? p.documents?.map(d =>
                    d.id === documentId ? { ...d, ksef_invoice_id: j.invoiceId ?? d.ksef_invoice_id } : d,
                  )
                : p.documents,
            }
          : p,
      )
      if (action === 'cost')
        toast.success('Dodano do kosztów. Jest w Faktury → Zakupy z oznaczeniem „z maila – do opisu”.')
      else if (action === 'rejected') toast.success('Odrzucono. Pliki zostają w Moich dokumentach.')
      else if (action === 'done') toast.success('Oznaczono jako załatwione.')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setActing(null)
    }
  }

  /** „To spam” / „To nie spam”: mail przechodzi między listą a „Spamem”; pliki zatrzymanego maila pobierają się teraz. */
  const setSpamState = async (row: InboxLog, isSpam: boolean) => {
    setActing('spam')
    try {
      const r = await fetch('/api/documents/email-inbox/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, logId: row.id, action: isSpam ? 'spam' : 'not_spam' }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Nie udało się zapisać.')
      setPreview(null)
      toast.success(
        isSpam
          ? 'Przeniesiono do spamu. Kolejne maile od tego nadawcy też tam trafią.'
          : 'Przywrócono do obróbki. Kolejne maile od tego nadawcy nie trafią do spamu.',
      )
      if (!isSpam && row.status === 'spam') await retry(row)
      setReload(n => n + 1)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setActing(null)
    }
  }

  const summarize = async (documentId: string) => {
    setSummarizing(documentId)
    try {
      const r = await fetch('/api/documents/email-inbox/message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, documentId }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'AI nie odczytało pliku.')
      setPreview(p =>
        p ? { ...p, documents: p.documents?.map(d => (d.id === documentId ? { ...d, ai_summary: j.summary } : d)) } : p,
      )
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSummarizing(null)
    }
  }

  const openPreview = async (id: string) => {
    setPreviewLoading(id)
    try {
      const r = await fetch(
        `/api/documents/email-inbox/message?companyId=${encodeURIComponent(companyId)}&logId=${encodeURIComponent(id)}`,
      )
      const j = await r.json().catch(() => ({}))
      if (!r.ok || !j.message) throw new Error(j.error || 'Nie udało się otworzyć maila.')
      setShowFull(false)
      setPreview(j.message)
      setRecent(list =>
        list.map(x => (x.id === id && !x.opened_at ? { ...x, opened_at: new Date().toISOString() } : x)),
      )
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setPreviewLoading(null)
    }
  }

  useEffect(() => {
    if (openEmailId) openPreview(openEmailId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openEmailId, companyId])

  useEffect(() => {
    fetch(`/api/documents/email-inbox?companyId=${encodeURIComponent(companyId)}&limit=${limit + 1}`)
      .then(r => (r.ok ? r.json() : null))
      .then(j => {
        if (!j) return
        setAddress(j.address ?? null)
        setActive(!!j.active)
        setCanChange(!!j.canChange)
        setCanBlock(!!j.canBlock)
        setRecent((j.recent ?? []).slice(0, limit))
        setHasMore((j.recent ?? []).length > limit)
        setSpam(j.spam ?? [])
        setBlocked(j.blocked ?? [])
      })
      .catch(() => undefined)
  }, [companyId, limit, reload])

  // Lista „Ostatnie maile”: wysokość na 5 maili, dalsze w przewijanej liście
  const listRef = useRef<HTMLUListElement>(null)
  const [listMax, setListMax] = useState<number | null>(null)
  useLayoutEffect(() => {
    const measure = () => {
      const ul = listRef.current
      const last = ul?.children[VISIBLE - 1] as HTMLElement | undefined
      setListMax(ul && last && ul.children.length > VISIBLE ? last.offsetTop + last.offsetHeight - ul.offsetTop : null)
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [recent])

  useEffect(() => {
    if (address) onAddress?.(address)
  }, [address, onAddress])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address ?? '')
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
      toast.success('Skopiowano. Podawaj ten adres kontrahentom jako adres firmy do faktur i dokumentów.')
    } catch {
      toast.error('Nie udało się skopiować – zaznacz adres i skopiuj ręcznie.')
    }
  }

  const regenerate = async () => {
    if (!confirm) {
      setConfirm(true)
      return
    }
    setBusy(true)
    try {
      const r = await fetch('/api/documents/email-inbox', { method: 'POST', body: JSON.stringify({ companyId }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Nie udało się zmienić adresu.')
      setAddress(j.address)
      toast.success('Nowy adres gotowy. Stary już nie działa.')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
      setConfirm(false)
    }
  }

  const domain = (address ?? '').split('@')[1] ?? ''
  const saveCustom = async () => {
    setSaving(true)
    try {
      const r = await fetch('/api/documents/email-inbox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, custom }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Nie udało się zapisać adresu.')
      setAddress(j.address)
      setEditing(false)
      setSaveConfirm(false)
      toast.success('Zapisano nowy adres. Stary już nie działa.')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  /** „Usuń” przy mailu: znika z listy; pliki w Moich dokumentach i faktury w Zakupach zostają. */
  const deleteEmail = async (id: string) => {
    setDeleting(id)
    try {
      const r = await fetch('/api/documents/email-inbox/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, logId: id, action: 'delete' }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Nie udało się usunąć maila.')
      setRecent(list => list.filter(x => x.id !== id))
      setSpam(list => list.filter(x => x.id !== id))
      if (preview?.id === id) setPreview(null)
      if (replyTo === id) setReplyTo(null)
      toast.success('Mail usunięty z listy. Pliki z niego zostały w Moich dokumentach.')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setDeleting(null)
      setDeleteConfirm(null)
    }
  }

  const toggleBlock = async (sender: string, block: boolean) => {
    try {
      const r = await fetch('/api/documents/email-inbox/block', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, sender, blocked: block }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Nie udało się zapisać.')
      setBlocked(list => (block ? [j.sender, ...list.filter(x => x !== j.sender)] : list.filter(x => x !== j.sender)))
      toast.success(
        block ? `Zablokowano ${j.sender}. Kolejne maile od niego nie trafią do aplikacji.` : `Odblokowano ${j.sender}.`,
      )
      setBlockInput('')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBlockConfirm(null)
    }
  }
  const isBlocked = (email: string | null) => {
    const e = String(email ?? '').toLowerCase()
    const d = e.slice(e.lastIndexOf('@') + 1)
    return blocked.some(b => (b.startsWith('@') ? d === b.slice(1) || d.endsWith(`.${b.slice(1)}`) : b === e))
  }

  const retry = async (row: InboxLog, password?: string) => {
    setRetrying(row.id)
    setRecent(list => list.map(x => (x.id === row.id ? { ...x, status: 'processing' } : x)))
    try {
      const r = await fetch('/api/documents/email-inbox/retry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, logId: row.id, password }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Nie udało się odczytać maila.')
      setRecent(list =>
        list.map(x =>
          x.id === row.id
            ? {
                ...x,
                saved: j.saved,
                attachments: j.of,
                status: j.of
                  ? j.saved
                    ? 'saved'
                    : password !== undefined || row.status === 'locked'
                      ? 'locked'
                      : 'error'
                  : 'no_attachments',
              }
            : x,
        ),
      )
      if (j.saved) toast.success(`Dodano ${j.saved} z ${j.of}. Dokumenty są w „Moich dokumentach”.`)
      else
        toast.error(
          password
            ? 'To hasło nie pasuje. Sprawdź je w treści maila albo zapytaj nadawcę.'
            : 'Nadal nie udało się odczytać załączników.',
        )
      if (j.saved) setPdfPassword(p => ({ ...p, [row.id]: '' }))
    } catch (e) {
      setRecent(list => list.map(x => (x.id === row.id ? { ...x, status: row.status } : x)))
      toast.error((e as Error).message)
    } finally {
      setRetrying(null)
    }
  }

  const sigKey = `reply-signature-${companyId}`
  useEffect(() => {
    if (!replyTo || sigOptions) return
    let off = false
    fetch(`/api/email-signatures?companyId=${encodeURIComponent(companyId)}`)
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
          const opts = members.map(m => ({
            id: m.user_id,
            label: `${m.signature!.full_name || m.name || m.email}${m.is_me ? ' (Twoja)' : ''}`,
          }))
          setSigOptions(opts)
          let saved: string | null = null
          try {
            saved = localStorage.getItem(sigKey)
          } catch {}
          const mine = members.find(m => m.is_me)?.user_id ?? null
          setMySigId(mine)
          setSigChoice(initialSignature(saved, mine))
        },
      )
      .catch(() => !off && setSigOptions([]))
    return () => {
      off = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replyTo, companyId])
  const chooseSig = (v: string) => {
    setSigChoice(v)
    if (!rememberSignature(v, mySigId)) return
    try {
      localStorage.setItem(sigKey, v)
    } catch {}
  }

  const sendReply = async (row: InboxLog) => {
    setSending(true)
    try {
      const r = await fetch('/api/documents/email-inbox/reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, logId: row.id, text: replyText, signatureUserId: sigChoice }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Nie udało się wysłać odpowiedzi.')
      toast.success(`Wysłano odpowiedź do ${row.from_email}`)
      setRecent(list =>
        list.map(x =>
          x.id === row.id
            ? {
                ...x,
                replied_at: new Date().toISOString(),
                handled_at: x.handled_at ?? new Date().toISOString(),
                handled_action: x.handled_action ?? 'replied',
              }
            : x,
        ),
      )
      setReplyTo(null)
      setReplyText('')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSending(false)
    }
  }

  // Dopiero po wszystkich hookach (inaczej React wyrzuca błąd „Rendered more hooks…” po wczytaniu adresu)
  if (!address) return null

  return (
    <div
      className={`rounded-lg border bg-card ${hideAddress ? `px-4 py-2 ${recent.length + spam.length === 0 ? 'hidden' : ''}` : 'p-4'} ${className}`}
    >
      {!hideAddress && (
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-muted">
            <Mail className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 font-semibold">
              Przekazywanie dokumentów z maila
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="h-4 w-4 cursor-help text-muted-foreground" aria-label="Jak to działa" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs">
                    To adres e-mail Twojej firmy do dokumentów. Prześlij na niego maila z dokumentem albo podaj go
                    kontrahentom. Załączniki (PDF, zdjęcia, Excel, Word, CSV) trafią do „Moich dokumentów”, a faktury
                    spoza KSeF po odczycie AI do Zakupów, do opisu. Duble są pomijane. „Podgląd” pokazuje treść maila.
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>
            <div className="mt-1 font-mono text-sm">
              <EmailAddressText address={address} />
            </div>
            {address.endsWith('@pl.misk.work') && (
              <p className="mt-1 text-xs text-muted-foreground">
                Nowy, krótszy adres (od 15.12.2026). Podawaj go kontrahentom i wpisuj w stopce jako adres firmy do
                faktur i dokumentów. Stary adres {address.split('@')[0]}@dokumenty.mojasuperksiegowa.pl działa dalej.
              </p>
            )}
            {editing && (
              <div className="mt-2 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1 font-mono text-sm">
                  <Input
                    value={custom}
                    onChange={e => setCustom(e.target.value.toLowerCase().replace(/\s+/g, ''))}
                    placeholder="np. kupcy"
                    className="h-8 w-48 font-mono"
                    maxLength={40}
                    autoFocus
                    onKeyDown={e => e.key === 'Enter' && custom.length >= 3 && saveCustom()}
                  />
                  <span>@{domain}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Małe litery bez polskich znaków, cyfry, kropka i myślnik. Krótką nazwę łatwiej zgadnąć: obcy mogą
                  wtedy wysyłać tu śmieci, ale nic nie księguje się samo – każda faktura czeka na opis.
                </p>
                <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
                  Po zmianie maile wysłane na stary adres nie dotrą. Podaj nowy adres wszystkim, którzy wysyłają Wam
                  dokumenty.
                </p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant={saveConfirm ? 'destructive' : 'default'}
                    onClick={() => (saveConfirm ? saveCustom() : setSaveConfirm(true))}
                    disabled={saving || custom.length < 3}
                  >
                    {saving ? 'Zapisuję…' : saveConfirm ? 'Na pewno? Stary adres przestanie działać' : 'Zapisz adres'}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setEditing(false)
                      setSaveConfirm(false)
                    }}
                    disabled={saving}
                  >
                    Anuluj
                  </Button>
                </div>
              </div>
            )}
            {!active && (
              <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                Odbiór maili jest jeszcze uruchamiany – adres zacznie działać wkrótce.
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={copy}>
              {copied ? <Check className="mr-1.5 h-4 w-4" /> : <Copy className="mr-1.5 h-4 w-4" />}
              {copied ? 'Skopiowano' : 'Kopiuj'}
            </Button>
            {allowChange && canChange && !editing && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setCustom(address.split('@')[0])
                  setEditing(true)
                }}
              >
                <Pencil className="mr-1.5 h-4 w-4" /> Ustaw własny adres
              </Button>
            )}
            {allowChange && canChange && (
              <Button
                variant={confirm ? 'destructive' : 'ghost'}
                size="sm"
                onClick={regenerate}
                disabled={busy}
                onBlur={() => setConfirm(false)}
              >
                <RefreshCw className={`mr-1.5 h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
                {confirm ? 'Na pewno? Stary adres przestanie działać' : 'Nowy adres losowy'}
              </Button>
            )}
          </div>
        </div>
      )}
      {!hideRecent && recent.length + spam.length > 0 && (
        <div className={hideAddress ? '' : 'mt-4 border-t pt-3'}>
          <div className="mb-2 text-sm font-medium">Ostatnie maile</div>
          <ul
            ref={listRef}
            className="divide-y overflow-y-auto text-sm text-muted-foreground"
            style={listMax ? { maxHeight: listMax } : undefined}
          >
            {recent.map(r => (
              <li key={r.id} className={`py-2 ${r.opened_at ? '' : 'font-semibold text-foreground'}`}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="tabular-nums">
                    {new Date(r.created_at).toLocaleString(APP_LOCALE, {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                  <span className="max-w-[260px] truncate">{r.from_email}</span>
                  <button
                    type="button"
                    className="max-w-[360px] truncate text-left text-foreground hover:underline"
                    onClick={() => openPreview(r.id)}
                  >
                    {r.subject ? `„${r.subject}”` : '(bez tematu)'}
                  </button>
                  <span className="font-medium text-foreground">
                    {STATUS[r.status] ?? r.status}
                    {r.status === 'saved' ? `: ${r.saved} z ${r.attachments}` : ''}
                  </span>
                  {!r.handled_at && r.status !== 'processing' && (
                    <span
                      className="rounded bg-red-600 px-1.5 py-0.5 text-[11px] font-medium text-white"
                      title="Mail czeka na decyzję: dodaj do kosztów, odpowiedz, odrzuć albo oznacz jako załatwione (Podgląd)"
                    >
                      do obróbki
                    </span>
                  )}
                  {r.handled_at && r.handled_action && r.handled_action !== 'replied' && (
                    <span
                      className="text-emerald-700 dark:text-emerald-400"
                      title={
                        r.handled_action === 'auto'
                          ? 'Усі документи з цього листа вже в Покупках – позначено автоматично'
                          : undefined
                      }
                    >
                      · {HANDLED_LABEL[r.handled_action] ?? 'załatwione'}
                    </span>
                  )}
                  {r.replied_at && <span className="text-emerald-700 dark:text-emerald-400">· odpowiedziano</span>}
                  {r.status === 'locked' && (
                    <span className="inline-flex items-center gap-1">
                      <Input
                        type="password"
                        autoComplete="off"
                        value={pdfPassword[r.id] ?? ''}
                        onChange={e => setPdfPassword(p => ({ ...p, [r.id]: e.target.value }))}
                        onKeyDown={e =>
                          e.key === 'Enter' && (pdfPassword[r.id] ?? '').trim() && retry(r, pdfPassword[r.id])
                        }
                        placeholder="hasło do PDF"
                        className="h-6 w-32 text-xs"
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        disabled={retrying === r.id || !(pdfPassword[r.id] ?? '').trim()}
                        onClick={() => retry(r, pdfPassword[r.id])}
                      >
                        Otwórz
                      </Button>
                    </span>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    disabled={previewLoading === r.id}
                    onClick={() => openPreview(r.id)}
                  >
                    {previewLoading === r.id ? (
                      <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Eye className="mr-1 h-3.5 w-3.5" />
                    )}{' '}
                    Podgląd
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    disabled={!!acting}
                    title="Przenosi mail do spamu. Kolejne maile od tego nadawcy też tam trafią."
                    onClick={() => setSpamState(r, true)}
                  >
                    <ShieldAlert className="mr-1 h-3.5 w-3.5" /> To spam
                  </Button>
                  {(r.status === 'error' || r.status === 'no_attachments' || r.status === 'spam') && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      disabled={retrying === r.id}
                      onClick={() => retry(r)}
                    >
                      <RefreshCw className={`mr-1 h-3.5 w-3.5 ${retrying === r.id ? 'animate-spin' : ''}`} /> Spróbuj
                      ponownie
                    </Button>
                  )}
                  {r.from_email && isBlocked(r.from_email) && <span className="text-destructive">· zablokowany</span>}
                  {r.from_email && canBlock && !isBlocked(r.from_email) && (
                    <Button
                      variant={blockConfirm === r.id ? 'destructive' : 'ghost'}
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onBlur={() => setBlockConfirm(null)}
                      onClick={() => (blockConfirm === r.id ? toggleBlock(r.from_email!, true) : setBlockConfirm(r.id))}
                    >
                      <Ban className="mr-1 h-3.5 w-3.5" /> {blockConfirm === r.id ? 'Na pewno zablokować?' : 'Zablokuj'}
                    </Button>
                  )}
                  {r.from_email && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => {
                        setReplyTo(replyTo === r.id ? null : r.id)
                        setReplyText('')
                      }}
                    >
                      <Reply className="mr-1 h-3.5 w-3.5" /> Odpowiedz
                    </Button>
                  )}
                  <Button
                    variant={deleteConfirm === r.id ? 'destructive' : 'ghost'}
                    size="sm"
                    className="h-7 px-2 text-xs"
                    title="Usuwa mail z listy. Pliki z niego zostają w Moich dokumentach, a faktury w Zakupach."
                    disabled={deleting === r.id}
                    onBlur={() => setDeleteConfirm(null)}
                    onClick={() => (deleteConfirm === r.id ? deleteEmail(r.id) : setDeleteConfirm(r.id))}
                  >
                    {deleting === r.id ? (
                      <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="mr-1 h-3.5 w-3.5" />
                    )}{' '}
                    {deleteConfirm === r.id ? 'Na pewno usunąć?' : 'Usuń'}
                  </Button>
                </div>
                {replyTo === r.id && (
                  <div className="mt-2 space-y-2 rounded-md border bg-muted/30 p-2">
                    <div>
                      Do: <span className="font-medium text-foreground">{r.from_email}</span> (odpowiedź na Twój adres
                      e-mail)
                    </div>
                    <Textarea
                      value={replyText}
                      onChange={e => setReplyText(e.target.value)}
                      rows={4}
                      maxLength={5000}
                      placeholder="Np. Faktura jest nieczytelna, proszę o przesłanie PDF."
                      className="text-sm"
                      autoFocus
                    />
                    <label className="flex flex-wrap items-center gap-2">
                      Stopka:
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
                        <option value="none">Prosta (imię, firma)</option>
                      </select>
                      {sigOptions?.length === 0 && (
                        <span>Stopki ustawisz w Ustawienia → „Adres e-mail firmy” → „Stopki maili pracowników”.</span>
                      )}
                    </label>
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => sendReply(r)} disabled={sending || replyText.trim().length < 2}>
                        <Send className="mr-1.5 h-4 w-4" /> {sending ? 'Wysyłam…' : 'Wyślij'}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setReplyTo(null)} disabled={sending}>
                        Anuluj
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {hasMore && (
            <Button variant="ghost" size="sm" className="mt-1 text-xs" onClick={() => setLimit(l => l + 20)}>
              Pokaż starsze maile
            </Button>
          )}
          {spam.length > 0 && (
            <div className="mt-1 text-sm">
              <Button
                variant="ghost"
                size="sm"
                className="text-xs"
                aria-expanded={showSpam}
                onClick={() => setShowSpam(v => !v)}
              >
                <ShieldAlert className="mr-1 h-3.5 w-3.5" />
                <span>Spam</span>
                <span className="ml-1 tabular-nums">({spam.length})</span>
                {showSpam ? <ChevronUp className="ml-1 h-3.5 w-3.5" /> : <ChevronDown className="ml-1 h-3.5 w-3.5" />}
              </Button>
              {showSpam && (
                <ul className="max-h-64 divide-y overflow-y-auto text-muted-foreground">
                  {spam.map(r => (
                    <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                      <span className="tabular-nums">
                        {new Date(r.created_at).toLocaleString(APP_LOCALE, {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      <span className="max-w-[260px] truncate">{r.from_email}</span>
                      <button
                        type="button"
                        className="max-w-[360px] truncate text-left hover:underline"
                        onClick={() => openPreview(r.id)}
                      >
                        {r.subject ? `„${r.subject}”` : '(bez tematu)'}
                      </button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        disabled={!!acting}
                        onClick={() => setSpamState(r, false)}
                      >
                        To nie spam
                      </Button>
                      <Button
                        variant={deleteConfirm === r.id ? 'destructive' : 'ghost'}
                        size="sm"
                        className="h-7 px-2 text-xs"
                        disabled={deleting === r.id}
                        onBlur={() => setDeleteConfirm(null)}
                        onClick={() => (deleteConfirm === r.id ? deleteEmail(r.id) : setDeleteConfirm(r.id))}
                      >
                        {deleteConfirm === r.id ? 'Na pewno usunąć?' : 'Usuń'}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
      <Dialog open={!!preview} onOpenChange={o => !o && setPreview(null)}>
        <DialogContent className="max-h-[90vh] gap-3 overflow-y-auto sm:max-w-2xl">
          {preview && (
            <>
              <DialogHeader>
                <DialogTitle className="pr-6 text-base">{preview.subject || '(bez tematu)'}</DialogTitle>
                <DialogDescription>
                  Od: <span className="font-medium text-foreground">{preview.from_email ?? 'nieznany nadawca'}</span> ·{' '}
                  {new Date(preview.created_at).toLocaleString(APP_LOCALE, { dateStyle: 'long', timeStyle: 'short' })}
                </DialogDescription>
              </DialogHeader>
              {preview.handled_at && preview.handled_action === 'spam' ? (
                <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold">Spam.</span> Nie klikaj linków z tego maila i nie podawaj żadnych
                    danych. Jeśli to pomyłka, wybierz „To nie spam”.
                  </span>
                  <Button size="sm" variant="outline" disabled={!!acting} onClick={() => setSpamState(preview, false)}>
                    To nie spam
                  </Button>
                </div>
              ) : !preview.handled_at ? (
                <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300">
                  <span className="font-semibold">Do obróbki.</span> Wybierz, co zrobić: „Dodaj do kosztów” przy
                  dokumencie, „Odpowiedz” nadawcy, „Odrzuć” albo „Załatwione”.
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                  Załatwione: {HANDLED_LABEL[preview.handled_action ?? ''] ?? 'tak'} (
                  {new Date(preview.handled_at).toLocaleString(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short' })})
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-xs"
                    disabled={!!acting}
                    onClick={() => act(preview.id, 'reopen')}
                  >
                    Przywróć do obróbki
                  </Button>
                </div>
              )}
              {(() => {
                const docs = preview.documents ?? []
                const savedNames = new Set(docs.map(d => d.original_file_name))
                const all = preview.attachment_list ?? []
                // PDF i zdjęcia po odczycie AI mają nową nazwę, więc przy komplecie zapisanych nie wyliczamy „niezapisanych”
                const unsaved = docs.length >= all.length ? [] : all.filter(a => !savedNames.has(a.name))
                const notes = (preview.note ?? '').split('\n').filter(l => l.trim() && !/^✅ Dodano plik:/.test(l))
                if (!docs.length && !unsaved.length && !notes.length) return null
                return (
                  <div className="space-y-2 rounded-md border p-3">
                    {docs.length > 0 && (
                      <div className="text-xs font-medium text-muted-foreground">
                        Zapisane w „Moich dokumentach” (źródło: e-mail)
                      </div>
                    )}
                    {docs.map(d => {
                      const Icon = fileIcon(d.mime_type ?? '')
                      return (
                        <div key={d.id} className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-sm">
                            <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                            <span className="min-w-0 truncate font-medium">{d.original_file_name || d.file_name}</span>
                            {d.file_url && (
                              <Button asChild variant="outline" size="sm" className="h-7 px-2 text-xs">
                                <a href={d.file_url} target="_blank" rel="noreferrer" download>
                                  <Download className="mr-1 h-3.5 w-3.5" /> Pobierz
                                </a>
                              </Button>
                            )}
                            {!d.ai_summary && SPREADSHEETS.includes(d.mime_type ?? '') && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-xs"
                                disabled={summarizing === d.id}
                                onClick={() => summarize(d.id)}
                              >
                                {summarizing === d.id ? (
                                  <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Sparkles className="mr-1 h-3.5 w-3.5" />
                                )}{' '}
                                Odczytaj AI
                              </Button>
                            )}
                            {d.ksef_invoice_id ? (
                              <Button asChild variant="outline" size="sm" className="h-7 px-2 text-xs">
                                <a href={`/ksef/${d.ksef_invoice_id}?from=invoices`}>W Zakupach – otwórz i opisz</a>
                              </Button>
                            ) : d.duplicate_of ? (
                              <span className="text-xs text-muted-foreground">już jest w aplikacji (dubel)</span>
                            ) : (
                              COSTABLE.includes(d.mime_type ?? '') &&
                              d.document_type !== 'sales_invoice' && (
                                <Button
                                  size="sm"
                                  className="h-7 bg-red-600 px-2 text-xs text-white hover:bg-red-700"
                                  disabled={!!acting}
                                  onClick={() => act(preview.id, 'cost', d.id)}
                                >
                                  {acting === d.id ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null} Dodaj
                                  do kosztów
                                </Button>
                              )
                            )}
                          </div>
                          {(d.counterparty || (d.amount !== null && d.amount !== undefined)) && (
                            <div className="pl-6 text-xs text-muted-foreground">
                              Rozpoznano:{' '}
                              {[
                                d.counterparty,
                                d.amount !== null && d.amount !== undefined ? pln(d.amount, d.currency) : null,
                              ]
                                .filter(Boolean)
                                .join(', ')}
                            </div>
                          )}
                          {d.ai_summary && (
                            <p className="rounded bg-muted/40 px-2 py-1.5 text-xs leading-relaxed text-muted-foreground">
                              <Sparkles className="mr-1 inline h-3 w-3" />
                              {d.ai_summary}
                            </p>
                          )}
                        </div>
                      )
                    })}
                    {unsaved.length > 0 && (
                      <div className="text-xs text-muted-foreground">
                        Niezapisane załączniki:{' '}
                        {unsaved.map(a => `${a.name}${a.size ? ` (${fileSize(a.size)})` : ''}`).join(', ')}
                      </div>
                    )}
                    {notes.length > 0 && (
                      <div className="whitespace-pre-wrap text-xs text-muted-foreground">{notes.join('\n')}</div>
                    )}
                  </div>
                )
              })()}
              {(() => {
                if (preview.body_text === null)
                  return (
                    <p className="text-sm text-muted-foreground">
                      Treści tego maila nie udało się już pobrać (serwer pocztowy trzyma ją kilka dni).
                    </p>
                  )
                const { main, rest } = splitEmailBody(preview.body_text)
                return (
                  <div className="space-y-1">
                    <div className="max-h-[40vh] overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-muted/30 p-3 text-sm leading-relaxed">
                      {(showFull && rest ? `${main}\n\n${rest}` : main) || '(mail bez treści)'}
                    </div>
                    {rest && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs text-muted-foreground"
                        onClick={() => setShowFull(v => !v)}
                      >
                        {showFull ? (
                          <ChevronUp className="mr-1 h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="mr-1 h-3.5 w-3.5" />
                        )}
                        {showFull
                          ? 'Ukryj stopkę i wcześniejsze wiadomości'
                          : 'Pokaż całość (stopka, wcześniejsze wiadomości)'}
                      </Button>
                    )}
                  </div>
                )
              })()}
              {(preview.documents?.length ?? 0) > 0 && (
                <ProjectPackFromDocs
                  key={preview.id}
                  companyId={companyId}
                  documentIds={(preview.documents ?? []).map(d => d.id)}
                  emailText={[
                    preview.from_email ? `Od: ${preview.from_email}` : null,
                    preview.subject ? `Temat: ${preview.subject}` : null,
                    preview.body_text ? splitEmailBody(preview.body_text).main : null,
                  ]
                    .filter(Boolean)
                    .join('\n')}
                  onNavigate={() => setPreview(null)}
                />
              )}
              {preview.reply_text && (
                <div className="space-y-1">
                  <div className="text-xs font-medium text-muted-foreground">Wysłana odpowiedź</div>
                  <div className="whitespace-pre-wrap rounded-md border p-2 text-sm">{preview.reply_text}</div>
                </div>
              )}
              <DialogFooter className="gap-2 sm:gap-0">
                {preview.from_email && !(preview.handled_at && preview.handled_action === 'spam') && (
                  <Button
                    variant="outline"
                    onClick={() => {
                      if (!recent.some(x => x.id === preview.id)) setRecent(list => [preview, ...list])
                      setReplyTo(preview.id)
                      setReplyText('')
                      setPreview(null)
                    }}
                  >
                    <Reply className="mr-1.5 h-4 w-4" /> Odpowiedz
                  </Button>
                )}
                {!preview.handled_at && (
                  <>
                    <Button variant="outline" disabled={!!acting} onClick={() => act(preview.id, 'rejected')}>
                      <Ban className="mr-1.5 h-4 w-4" /> Odrzuć
                    </Button>
                    <Button variant="outline" disabled={!!acting} onClick={() => act(preview.id, 'done')}>
                      <Check className="mr-1.5 h-4 w-4" /> Załatwione
                    </Button>
                  </>
                )}
                <Button variant="ghost" onClick={() => setPreview(null)}>
                  Zamknij
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
      {canBlock && (blocked.length > 0 || manageBlocked) && (
        <div className="mt-3 space-y-2 border-t pt-2 text-xs">
          <div className="font-medium">Zablokowani nadawcy</div>
          <p className="text-muted-foreground">
            Maile od nich nie trafiają do aplikacji. Możesz zablokować adres (jan@firma.pl) albo całą domenę
            (@firma.pl).
          </p>
          {blocked.length > 0 && (
            <ul className="space-y-1">
              {blocked.map(b => (
                <li key={b} className="flex items-center gap-2">
                  <span className="font-mono">{b}</span>
                  <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => toggleBlock(b, false)}>
                    Odblokuj
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={blockInput}
              onChange={e => setBlockInput(e.target.value.trim().toLowerCase())}
              placeholder="np. spam@firma.pl albo @firma.pl"
              className="h-8 w-64 font-mono text-xs"
              onKeyDown={e => e.key === 'Enter' && blockInput.length > 3 && toggleBlock(blockInput, true)}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={blockInput.length <= 3}
              onClick={() => toggleBlock(blockInput, true)}
            >
              <Ban className="mr-1.5 h-4 w-4" /> Zablokuj
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
