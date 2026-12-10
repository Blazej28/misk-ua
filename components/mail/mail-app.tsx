'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle, ArrowLeft, Archive, Download, FileInput, Flag, FolderOpen, Forward, Image as ImageIcon, Inbox, Loader2, Mail, MailOpen,
  Paperclip, Pencil, Plus, RefreshCw, Reply, ReplyAll, Search, Send, Settings, ShieldAlert, Trash2, Users,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/lib/context'
import { appendUploadFile } from '@/lib/storage/staged-upload'
import { htmlToPlain, prefixedSubject } from '@/lib/mail/compose'
import { MAIL_LOCALE, MT } from '@/lib/mail/texts'
import type { FolderRole, MailAddress, MailMemberInfo } from '@/lib/mail/types'
import { accountUrl, mailApi, type MailAccountPublic, type MailFolder, type MailListItem, type MailMessage, type MailPresetPublic } from './mail-api'
import { MailFrame, hasRemoteImages } from './mail-frame'
import { MailSetupDialog } from './mail-setup-dialog'
import { MailComposeDialog, type ComposeDraft } from './mail-compose-dialog'

const ROLE_ICON: Record<FolderRole, typeof Inbox> = { inbox: Inbox, sent: Send, drafts: Pencil, trash: Trash2, junk: ShieldAlert, archive: Archive }

const addr = (a: MailAddress | null | undefined) => (a ? a.name || a.address : MT.unknownSender)
const addrFull = (a: MailAddress) => (a.name ? `${a.name} <${a.address}>` : a.address)
const addrList = (l: MailAddress[]) => l.map(addrFull).join(', ')

function shortDate(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(MAIL_LOCALE, { hour: '2-digit', minute: '2-digit' })
  return d.toLocaleDateString(MAIL_LOCALE, { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) })
}
const longDate = (iso: string | null) => (iso ? new Date(iso).toLocaleString(MAIL_LOCALE, { dateStyle: 'medium', timeStyle: 'short' }) : '')
const sizeLabel = (n: number | null) => (n == null ? '' : n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} kB`)

/** scope 'private' = Poczta w części Prywatne (tylko prywatne skrzynki osoby, bez udostępniania). */
export function MailApp({ scope = 'company' }: { scope?: 'company' | 'private' }) {
  const priv = scope === 'private'
  const { activeCompany, currentUser } = useApp()
  const companyId = activeCompany?.id ?? null
  const title = priv ? MT.privateTitle : MT.pageTitle
  const msStart = (email: string) => `/api/poczta/microsoft/start?email=${encodeURIComponent(email)}${priv ? '&private=1' : ''}`
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [accounts, setAccounts] = useState<MailAccountPublic[]>([])
  const [presets, setPresets] = useState<MailPresetPublic[]>([])
  const [microsoft, setMicrosoft] = useState(false)
  const [accountId, setAccountId] = useState<string | null>(null)
  const [folders, setFolders] = useState<MailFolder[]>([])
  const [folder, setFolder] = useState<string | null>(null)
  const [items, setItems] = useState<MailListItem[]>([])
  const [page, setPage] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [listBusy, setListBusy] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [selId, setSelId] = useState<string | null>(null)
  const [msg, setMsg] = useState<MailMessage | null>(null)
  const [msgBusy, setMsgBusy] = useState(false)
  const [showImages, setShowImages] = useState(false)
  const [setupOpen, setSetupOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [draft, setDraft] = useState<ComposeDraft | null>(null)
  const [savingDoc, setSavingDoc] = useState<string | null>(null)

  const account = accounts.find(a => a.id === accountId) ?? null
  const currentFolder = folders.find(f => f.id === folder) ?? null

  const loadAccounts = useCallback(async (select?: string | null) => {
    try {
      const r = await mailApi<{ accounts: MailAccountPublic[]; presets: MailPresetPublic[]; microsoft: boolean }>(`/api/poczta/accounts${priv ? '?scope=private' : ''}`)
      setAccounts(r.accounts)
      setPresets(r.presets)
      setMicrosoft(r.microsoft)
      setAccountId(cur => (select && r.accounts.some(a => a.id === select) ? select : cur && r.accounts.some(a => a.id === cur) ? cur : r.accounts[0]?.id ?? null))
      setLoadError(null)
    } catch (e) {
      setLoadError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [priv])

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search)
    const connected = sp.get('connected')
    const err = sp.get('error')
    if (connected) toast.success(MT.setupConnected)
    if (err) toast.error(err, { duration: 12000 })
    if (connected || err) window.history.replaceState(null, '', window.location.pathname)
    loadAccounts(connected)
  }, [loadAccounts])

  const loadFolders = useCallback(async (id: string) => {
    try {
      const r = await mailApi<{ folders: MailFolder[] }>(accountUrl(id, '/folders'))
      setFolders(r.folders)
      setFolder(cur => (cur && r.folders.some(f => f.id === cur) ? cur : r.folders.find(f => f.role === 'inbox')?.id ?? r.folders[0]?.id ?? null))
      setListError(null)
    } catch (e) {
      setFolders([])
      setListError((e as Error).message)
      loadAccounts()
    }
  }, [loadAccounts])

  useEffect(() => {
    setFolders([])
    setFolder(null)
    setItems([])
    setSelId(null)
    setMsg(null)
    if (accountId) loadFolders(accountId)
  }, [accountId, loadFolders])

  const loadList = useCallback(
    async (p: number, append: boolean) => {
      if (!accountId || !folder) return
      setListBusy(true)
      try {
        const r = await mailApi<{ items: MailListItem[]; hasMore: boolean }>(
          accountUrl(accountId, `/messages?folder=${encodeURIComponent(folder)}&page=${p}${query ? `&q=${encodeURIComponent(query)}` : ''}`),
        )
        setItems(cur => (append ? [...cur, ...r.items.filter(i => !cur.some(c => c.id === i.id))] : r.items))
        setHasMore(r.hasMore)
        setPage(p)
        setListError(null)
      } catch (e) {
        setListError((e as Error).message)
      } finally {
        setListBusy(false)
      }
    },
    [accountId, folder, query],
  )

  useEffect(() => {
    setSelId(null)
    setMsg(null)
    loadList(0, false)
  }, [loadList])

  const openMessage = async (it: MailListItem) => {
    if (!accountId || !folder) return
    setSelId(it.id)
    setMsg(null)
    setShowImages(false)
    setMsgBusy(true)
    try {
      const r = await mailApi<{ message: MailMessage }>(accountUrl(accountId, `/message?folder=${encodeURIComponent(folder)}&id=${encodeURIComponent(it.id)}`))
      setMsg(r.message)
      if (!it.seen) {
        setItems(cur => cur.map(x => (x.id === it.id ? { ...x, seen: true } : x)))
        setFolders(cur => cur.map(f => (f.id === folder && f.unread ? { ...f, unread: f.unread - 1 } : f)))
      }
    } catch (e) {
      toast.error((e as Error).message)
      setSelId(null)
    } finally {
      setMsgBusy(false)
    }
  }

  const setFlags = async (flags: { seen?: boolean; flagged?: boolean }) => {
    if (!accountId || !folder || !msg) return
    try {
      await mailApi(accountUrl(accountId, '/message'), { method: 'PATCH', body: JSON.stringify({ folder, id: msg.id, ...flags }) })
      setItems(cur => cur.map(x => (x.id === msg.id ? { ...x, ...flags } : x)))
      setMsg({ ...msg, ...flags })
      if (flags.seen === false) {
        setFolders(cur => cur.map(f => (f.id === folder ? { ...f, unread: (f.unread ?? 0) + 1 } : f)))
        setSelId(null)
        setMsg(null)
      }
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const removeMessage = async () => {
    if (!accountId || !folder || !msg) return
    try {
      const r = await mailApi<{ result: 'trash' | 'deleted' }>(accountUrl(accountId, '/message'), { method: 'DELETE', body: JSON.stringify({ folder, id: msg.id }) })
      toast.success(r.result === 'trash' ? MT.deleted : MT.deletedForever)
      setItems(cur => cur.filter(x => x.id !== msg.id))
      setSelId(null)
      setMsg(null)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  // Podpis osoby, która pisze (we wspólnej skrzynce każdy ma własny)
  const signatureBlock = (a: MailAccountPublic | null) => (a?.my_signature ? `\n\n-- \n${a.my_signature}` : '')

  const startCompose = (mode: 'new' | 'reply' | 'replyAll' | 'forward') => {
    const a = account ?? accounts[0]
    if (!a) return
    if (mode === 'new' || !msg || !folder) {
      setDraft({ accountId: a.id, to: '', cc: '', subject: '', text: signatureBlock(a), quote: '', source: null })
      return
    }
    const body = msg.text?.trim() || (msg.html ? htmlToPlain(msg.html) : '')
    const own = a.email.toLowerCase()
    if (mode === 'forward') {
      const head = [MT.forwardedHeader, `${MT.from}: ${msg.from ? addrFull(msg.from) : ''}`, `${MT.date}: ${longDate(msg.date)}`, `${MT.subject}: ${msg.subject}`, `${MT.to}: ${addrList(msg.to)}`].join('\n')
      setDraft({
        accountId: a.id,
        to: '',
        cc: '',
        subject: prefixedSubject(msg.subject, MT.forwardPrefix),
        text: signatureBlock(a),
        quote: `${head}\n\n${body}`,
        source: { folder, id: msg.id, mode: 'forward' },
        forwardsAttachments: msg.attachments.some(x => !x.inline),
      })
      return
    }
    const target = msg.replyTo.length ? msg.replyTo : msg.from ? [msg.from] : []
    const others = mode === 'replyAll' ? msg.to.filter(x => x.address.toLowerCase() !== own && !target.some(t => t.address.toLowerCase() === x.address.toLowerCase())) : []
    const cc = mode === 'replyAll' ? msg.cc.filter(x => x.address.toLowerCase() !== own) : []
    setDraft({
      accountId: a.id,
      to: [...target, ...others].map(addrFull).join(', '),
      cc: cc.map(addrFull).join(', '),
      subject: prefixedSubject(msg.subject, MT.replyPrefix),
      text: signatureBlock(a),
      quote: `${MT.wroteOn(longDate(msg.date), addr(msg.from))}\n${body}`,
      source: { folder, id: msg.id, mode },
    })
  }

  const attUrl = (attId: string, inline = false) =>
    accountId && folder && msg ? accountUrl(accountId, `/attachment?folder=${encodeURIComponent(folder)}&id=${encodeURIComponent(msg.id)}&att=${encodeURIComponent(attId)}${inline ? '&inline=1' : ''}`) : '#'

  const toDocuments = async (attId: string, filename: string, contentType: string) => {
    if (!companyId) return toast.error(MT.toDocumentsNoCompany)
    setSavingDoc(attId)
    try {
      const res = await fetch(attUrl(attId))
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || MT.errAttachment)
      const blob = await res.blob()
      const file = new File([blob], filename, { type: contentType || blob.type })
      const fd = new FormData()
      await appendUploadFile(fd, companyId, file)
      fd.append('companyId', companyId)
      fd.append('documentType', 'auto')
      fd.append('description', `${MT.from}: ${msg?.from?.address ?? ''}${msg?.subject ? ` – ${msg.subject}` : ''}`.slice(0, 500))
      const up = await fetch('/api/documents/upload', { method: 'POST', body: fd })
      const data = await up.json().catch(() => ({}))
      if (!up.ok || data.success === false) throw new Error(data.error || MT.errGeneric)
      if (data.warning) toast.warning(data.warning)
      toast.success(`${MT.toDocumentsDone}: ${filename}`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSavingDoc(null)
    }
  }

  const visibleAttachments = useMemo(() => (msg?.attachments ?? []).filter(a => !a.inline), [msg])

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-6 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
      </div>
    )
  }

  const setup = (
    <MailSetupDialog
      open={setupOpen}
      onOpenChange={setSetupOpen}
      presets={presets}
      microsoft={microsoft}
      defaultName={currentUser?.name ?? ''}
      isPrivate={priv}
      onConnected={a => loadAccounts(a.id)}
    />
  )

  if (loadError || !accounts.length) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 p-4">
        <h1 className="text-2xl font-semibold">{title}</h1>
        <p className="text-muted-foreground">{priv ? MT.privateHint : MT.pageHint}</p>
        {loadError ? (
          <p className="rounded bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{loadError}</p>
        ) : (
          <div className="rounded-lg border p-6 text-center">
            <Mail className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
            <p className="mb-1 font-medium">{MT.noAccounts}</p>
            <p className="mb-4 text-sm text-muted-foreground">{priv ? MT.privateNoAccountsHint : MT.noAccountsHint}</p>
            <Button onClick={() => setSetupOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              {MT.addAccount}
            </Button>
          </div>
        )}
        {setup}
      </div>
    )
  }

  const mobileView = msg || msgBusy ? 'msg' : 'list'

  return (
    <div className="flex h-[calc(100dvh-7rem)] min-h-[480px] flex-col gap-2 p-2 md:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-2 text-xl font-semibold">{title}</h1>
        <select className="h-9 max-w-[260px] rounded-md border bg-background px-2 text-sm" value={accountId ?? ''} onChange={e => setAccountId(e.target.value)}>
          {accounts.map(a => (
            <option key={a.id} value={a.id}>
              {a.label ? `${a.label} – ${a.email}` : a.email}
              {a.role === 'member' && a.owner_name ? ` (${MT.sharedBy(a.owner_name)})` : a.shared_count ? ` (${MT.sharedWith(a.shared_count)})` : ''}
            </option>
          ))}
        </select>
        <Button size="sm" variant="ghost" onClick={() => setSettingsOpen(true)} title={MT.settings}>
          <Settings className="h-4 w-4" />
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setSetupOpen(true)} title={MT.addAccount}>
          <Plus className="h-4 w-4" />
        </Button>
        <div className="ml-auto flex gap-2">
          <Button size="sm" variant="outline" onClick={() => accountId && (loadFolders(accountId), loadList(0, false))} disabled={listBusy}>
            <RefreshCw className={`h-4 w-4 md:mr-1 ${listBusy ? 'animate-spin' : ''}`} />
            <span className="hidden md:inline">{MT.refresh}</span>
          </Button>
          <Button size="sm" onClick={() => startCompose('new')}>
            <Pencil className="mr-1 h-4 w-4" />
            {MT.newMessage}
          </Button>
        </div>
      </div>

      {account?.last_error && (
        <div className="flex flex-wrap items-center gap-2 rounded bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4" />
          <span className="flex-1">{account.last_error}</span>
          {account.role === 'member' ? null : account.provider === 'microsoft' ? (
            <Button size="sm" variant="outline" onClick={() => (window.location.href = msStart(account.email))}>
              {MT.reconnect}
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={() => setSettingsOpen(true)}>
              {MT.reconnect}
            </Button>
          )}
        </div>
      )}

      <div className="grid min-h-0 flex-1 gap-2 md:grid-cols-[200px_minmax(260px,360px)_1fr]">
        {/* Foldery */}
        <div className={`min-h-0 overflow-y-auto rounded-lg border p-1 ${mobileView === 'msg' ? 'hidden md:block' : 'hidden md:block'}`}>
          {folders.map(f => {
            const Icon = f.role ? ROLE_ICON[f.role] : FolderOpen
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setFolder(f.id)}
                className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm ${f.id === folder ? 'bg-primary/10 font-medium text-primary' : 'hover:bg-muted'}`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="flex-1 truncate">{f.name}</span>
                {!!f.unread && f.role !== 'sent' && f.role !== 'trash' && <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground">{f.unread}</span>}
              </button>
            )
          })}
        </div>

        {/* Lista */}
        <div className={`min-h-0 flex-col rounded-lg border ${mobileView === 'msg' ? 'hidden md:flex' : 'flex'}`}>
          <div className="flex gap-1 border-b p-1">
            <select className="h-9 rounded-md border bg-background px-1 text-sm md:hidden" value={folder ?? ''} onChange={e => setFolder(e.target.value)}>
              {folders.map(f => (
                <option key={f.id} value={f.id}>
                  {f.name}
                  {f.unread ? ` (${f.unread})` : ''}
                </option>
              ))}
            </select>
            <form
              className="relative flex-1"
              onSubmit={e => {
                e.preventDefault()
                setQuery(q.trim())
              }}
            >
              <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input className="pl-8" value={q} onChange={e => (setQ(e.target.value), !e.target.value && setQuery(''))} placeholder={MT.search} />
            </form>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {listError && <p className="p-3 text-sm text-red-700 dark:text-red-300">{listError}</p>}
            {!listError && !listBusy && !items.length && <p className="p-4 text-sm text-muted-foreground">{MT.emptyFolder}</p>}
            {items.map(it => {
              const showTo = currentFolder?.role === 'sent' || currentFolder?.role === 'drafts'
              return (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => openMessage(it)}
                  className={`block w-full border-b px-3 py-2 text-left ${it.id === selId ? 'bg-primary/10' : 'hover:bg-muted/60'}`}
                >
                  <div className="flex items-center gap-2">
                    {!it.seen && <span className="h-2 w-2 shrink-0 rounded-full bg-primary" />}
                    <span className={`flex-1 truncate text-sm ${it.seen ? '' : 'font-semibold'}`}>{showTo ? `${MT.to}: ${it.to.map(t => addr(t)).join(', ')}` : addr(it.from)}</span>
                    {it.flagged && <Flag className="h-3 w-3 text-red-600" />}
                    {it.hasAttachments && <Paperclip className="h-3 w-3 text-muted-foreground" />}
                    <span className="shrink-0 text-xs text-muted-foreground">{shortDate(it.date)}</span>
                  </div>
                  <div className={`truncate text-sm ${it.seen ? 'text-muted-foreground' : 'font-medium'}`}>{it.subject || MT.noSubject}</div>
                  {it.preview && <div className="truncate text-xs text-muted-foreground">{it.preview}</div>}
                </button>
              )
            })}
            {listBusy && (
              <div className="flex justify-center p-3">
                <Loader2 className="h-4 w-4 animate-spin" />
              </div>
            )}
            {hasMore && !listBusy && (
              <div className="p-2 text-center">
                <Button size="sm" variant="ghost" onClick={() => loadList(page + 1, true)}>
                  {MT.loadMore}
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Wiadomość */}
        <div className={`min-h-0 flex-col rounded-lg border ${mobileView === 'msg' ? 'flex' : 'hidden md:flex'}`}>
          {msgBusy && (
            <div className="flex flex-1 items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          )}
          {!msgBusy && !msg && (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
              <MailOpen className="h-8 w-8" />
              {MT.selectMessage}
            </div>
          )}
          {!msgBusy && msg && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex flex-wrap items-center gap-1 border-b p-1">
                <Button size="sm" variant="ghost" className="md:hidden" onClick={() => (setMsg(null), setSelId(null))}>
                  <ArrowLeft className="h-4 w-4" />
                </Button>
                <Button size="sm" variant="ghost" onClick={() => startCompose('reply')}>
                  <Reply className="mr-1 h-4 w-4" />
                  <span className="hidden lg:inline">{MT.reply}</span>
                </Button>
                <Button size="sm" variant="ghost" onClick={() => startCompose('replyAll')} title={MT.replyAll}>
                  <ReplyAll className="h-4 w-4 lg:mr-1" />
                  <span className="hidden xl:inline">{MT.replyAll}</span>
                </Button>
                <Button size="sm" variant="ghost" onClick={() => startCompose('forward')}>
                  <Forward className="mr-1 h-4 w-4" />
                  <span className="hidden lg:inline">{MT.forward}</span>
                </Button>
                <div className="ml-auto flex gap-1">
                  <Button size="sm" variant="ghost" title={msg.flagged ? MT.unflag : MT.flag} onClick={() => setFlags({ flagged: !msg.flagged })}>
                    <Flag className={`h-4 w-4 ${msg.flagged ? 'fill-red-600 text-red-600' : ''}`} />
                  </Button>
                  <Button size="sm" variant="ghost" title={MT.markUnread} onClick={() => setFlags({ seen: false })}>
                    <Mail className="h-4 w-4" />
                  </Button>
                  <Button size="sm" variant="ghost" title={MT.delete} onClick={removeMessage}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              <div className="space-y-1 border-b p-3 text-sm">
                <div className="text-base font-semibold">{msg.subject || MT.noSubject}</div>
                <div>
                  <span className="text-muted-foreground">{MT.from}: </span>
                  {msg.from ? addrFull(msg.from) : MT.unknownSender}
                </div>
                {!!msg.to.length && (
                  <div className="truncate">
                    <span className="text-muted-foreground">{MT.to}: </span>
                    {addrList(msg.to)}
                  </div>
                )}
                {!!msg.cc.length && (
                  <div className="truncate">
                    <span className="text-muted-foreground">{MT.cc}: </span>
                    {addrList(msg.cc)}
                  </div>
                )}
                <div className="text-xs text-muted-foreground">{longDate(msg.date)}</div>
              </div>
              {!!visibleAttachments.length && (
                <div className="space-y-1 border-b p-2">
                  <div className="text-xs font-medium text-muted-foreground">{MT.attachments}</div>
                  {visibleAttachments.map(a => (
                    <div key={a.id} className="flex flex-wrap items-center gap-2 text-sm">
                      <Paperclip className="h-3 w-3 shrink-0" />
                      <a href={attUrl(a.id, true)} target="_blank" rel="noreferrer" className="max-w-[280px] truncate text-primary underline">
                        {a.filename}
                      </a>
                      <span className="text-xs text-muted-foreground">{sizeLabel(a.size)}</span>
                      <a href={attUrl(a.id)} className="inline-flex items-center text-xs text-muted-foreground hover:text-foreground" title={MT.download}>
                        <Download className="h-3 w-3" />
                      </a>
                      <Button size="sm" variant="outline" className="h-7 px-2 text-xs" title={MT.toDocumentsHint} disabled={savingDoc === a.id} onClick={() => toDocuments(a.id, a.filename, a.contentType)}>
                        {savingDoc === a.id ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <FileInput className="mr-1 h-3 w-3" />}
                        {MT.toDocuments}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
              {hasRemoteImages(msg.html) && !showImages && (
                <div className="flex items-center gap-2 border-b bg-muted/40 p-2 text-xs text-muted-foreground">
                  <ImageIcon className="h-3 w-3" />
                  <span className="flex-1">{MT.imagesBlocked}</span>
                  <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setShowImages(true)}>
                    {MT.showImages}
                  </Button>
                </div>
              )}
              <div className="min-h-0 flex-1 p-1">
                <MailFrame html={msg.html} text={msg.text} showImages={showImages} />
              </div>
            </div>
          )}
        </div>
      </div>

      {setup}
      {account && (
        <AccountSettingsDialog
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          account={account}
          companyId={priv ? null : companyId}
          companyName={priv ? null : activeCompany?.name ?? null}
          onSaved={a => setAccounts(cur => cur.map(x => (x.id === a.id ? a : x)))}
          onRemoved={() => {
            setSettingsOpen(false)
            loadAccounts()
          }}
        />
      )}
      <MailComposeDialog
        draft={draft}
        accounts={accounts}
        companyId={companyId}
        onClose={() => setDraft(null)}
        onSent={id => {
          setDraft(null)
          if (id === accountId && (currentFolder?.role === 'sent' || draft?.source)) loadList(0, false)
        }}
      />
    </div>
  )
}

function AccountSettingsDialog({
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
  const [v, setV] = useState({ display_name: '', label: '', signature: '', password: '' })
  const [busy, setBusy] = useState(false)
  const [people, setPeople] = useState<MailMemberInfo[] | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [shareBusy, setShareBusy] = useState(false)
  const canShare = owner && !account.is_private
  useEffect(() => {
    if (!open) return
    setV({ display_name: account.sender_name ?? '', label: account.label ?? '', signature: account.my_signature ?? '', password: '' })
    setPeople(null)
    if (canShare && companyId) {
      mailApi<{ people: MailMemberInfo[] }>(accountUrl(account.id, `/members?companyId=${encodeURIComponent(companyId)}`))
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
      const r = await mailApi<{ account: MailAccountPublic }>(accountUrl(account.id), { method: 'PATCH', body: JSON.stringify(body) })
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
      const r = await mailApi<{ account: MailAccountPublic; people: MailMemberInfo[] }>(accountUrl(account.id, '/members'), {
        method: 'PUT',
        body: JSON.stringify({ companyId, userIds: Array.from(picked) }),
      })
      setPeople(r.people)
      onSaved(r.account)
      toast.success(MT.sharingSaved)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setShareBusy(false)
    }
  }
  const remove = async () => {
    if (!window.confirm(owner ? MT.disconnectConfirm : MT.leaveConfirm)) return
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
          {!owner && <p className="rounded bg-muted p-2 text-xs text-muted-foreground">{MT.memberNote}</p>}
          {owner && (
            <div className="space-y-1">
              <Label>{MT.setupLabel}</Label>
              <Input value={v.label} onChange={e => setV({ ...v, label: e.target.value })} />
            </div>
          )}
          <div className="space-y-1">
            <Label>{MT.senderName}</Label>
            <Input value={v.display_name} onChange={e => setV({ ...v, display_name: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label>{account.shared_count || !owner ? MT.mySignature : MT.signature}</Label>
            <Textarea rows={4} value={v.signature} onChange={e => setV({ ...v, signature: e.target.value })} />
            <p className="text-xs text-muted-foreground">{account.shared_count || !owner ? MT.mySignatureHint : MT.signatureHint}</p>
          </div>
          {owner && account.provider === 'imap' && (
            <div className="space-y-1">
              <Label>{MT.changePassword}</Label>
              <Input type="password" autoComplete="new-password" value={v.password} onChange={e => setV({ ...v, password: e.target.value })} />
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
                {companyName ? <span className="text-xs font-normal text-muted-foreground">· {companyName}</span> : null}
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
                      <label key={p.user_id} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-muted">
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
                        <span className="flex-1 truncate">{p.name || p.email}</span>
                        {p.name && p.email ? <span className="truncate text-xs text-muted-foreground">{p.email}</span> : null}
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

          <p className="text-xs text-muted-foreground">{MT.privacyNote}</p>
          <div className="flex justify-start">
            <Button variant="outline" className="text-red-700" onClick={remove} disabled={busy}>
              {owner ? MT.disconnect : MT.leave}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
