'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle, ArrowLeft, Building2, CalendarPlus, ChevronDown, EyeOff, Download, FileText, Flag, Forward, Image as ImageIcon, LayoutPanelLeft, Loader2, Mail, MailOpen,
  Pencil, Plus, RefreshCw, Reply, ReplyAll, RotateCcw, Search, Settings, Sparkles, Trash2, Users, X,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useAppOptional } from '@/lib/context'
import { cleanQuote, htmlToPlain, prefixedSubject } from '@/lib/mail/compose'
import { CalendarEventDialog, type CalendarEventSource } from '@/components/gcal/calendar-event-dialog'
import { GT } from '@/lib/gcal/texts'
import { signatureHtml, type EmailSignature } from '@/lib/email/signature'
import { MAIL_LOCALE, MT } from '@/lib/mail/texts'
import { matchesSearch } from '@/lib/search-text'
import type { MailAddress, MailMemberInfo } from '@/lib/mail/types'
import { accountUrl, mailApi, type MailAccountPublic, type MailFolder, type MailListItem, type MailMessage, type MailPresetPublic } from './mail-api'
import { MailFrame, hasRemoteImages, type MailSelection } from './mail-frame'
import { MailSelectionMenu } from './mail-selection-menu'
import { MailSetupDialog } from './mail-setup-dialog'
import { MailComposeDialog, type ComposeDraft } from './mail-compose-dialog'
import { cachedList, cachedMessage, forgetMessage, isLoading, listKey, loadOnce, msgKey, patchCachedMessage, rememberList } from './mail-cache'
import { MailProtocolDialog, type MailProtocol } from './mail-protocol-dialog'
import { useMailAttachmentActions } from './mail-attachment-actions'
import { MailAttachmentBar, MailAttachmentSelect } from './mail-attachment-bar'
import { DocumentNextActions } from '@/components/documents/document-next-actions'
import { NA } from '@/lib/documents/next-actions-texts'
import type { DocAction } from '@/lib/documents/next-actions-core'
import { MISKA_MAIL_COMMAND, MISKA_MAIL_DRAFT, setMiskaMailContext, takeMiskaMailDraft, type MiskaMailCommand } from '@/lib/si-msk/page-context'
import { useMailPrefs } from './mail-prefs'
import { MAIL_CONNECT_EVENT, MAIL_CONNECT_PARAM } from './mail-connect'
import { useMailCompany } from './mail-company'
import { OfficeCompanyBar } from '@/lib/office/use-office-company'
import { MessageRow } from './mail-list'
import { FolderPane } from './mail-folders'
import { IconAction, SenderAvatar, Splitter } from './mail-ui'
import { MISK_INBOX_ID, ensureMailCtx, getMailNav, mailCtx, setMailFolders, setMailNav, useMailNav } from './mail-nav-store'
import { MiskAvatar, MiskInboxPanel, loadMiskInbox } from './misk-inbox-panel'
import { useSidebarOptional } from '@/components/ui/sidebar'
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'


const addr = (a: MailAddress | null | undefined) => (a ? a.name || a.address : MT.unknownSender)
const addrFull = (a: MailAddress) => (a.name ? `${a.name} <${a.address}>` : a.address)
const addrList = (l: MailAddress[]) => l.map(addrFull).join(', ')

const longDate = (iso: string | null) => (iso ? new Date(iso).toLocaleString(MAIL_LOCALE, { dateStyle: 'medium', timeStyle: 'short' }) : '')
const sizeLabel = (n: number | null) => (n == null ? '' : n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} kB`)

const NO_ACCOUNTS: MailAccountPublic[] = []
const NO_FOLDERS: MailFolder[] = []

/** scope 'private' = Poczta w części Prywatne (tylko prywatne skrzynki osoby, bez udostępniania). */
export function MailApp({ scope = 'company' }: { scope?: 'company' | 'private' }) {
  const priv = scope === 'private'
  const app = useAppOptional()
  const currentUser = app?.currentUser ?? null
  // Firma skrzynek (w Panelu księgowej: firma biura) i firma, do której zapisują się załączniki (klient)
  const mc = useMailCompany(scope)
  const companyId = mc.companyId
  const docCompanyId = mc.docCompanyId
  const title = priv ? MT.privateTitle : MT.pageTitle
  const msStart = (email: string) => `/api/poczta/microsoft/start?email=${encodeURIComponent(email)}${priv ? '&private=1' : companyId ? `&companyId=${encodeURIComponent(companyId)}` : ''}`
  const [loading, setLoading] = useState(true)
  const [miskReload, setMiskReload] = useState(0)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [presets, setPresets] = useState<MailPresetPublic[]>([])
  const [microsoft, setMicrosoft] = useState(false)
  // Skrzynki, foldery i wybór są wspólne z drzewkiem folderów w lewym menu (mail-nav-store)
  const nav = useMailNav(scope)
  const ctx = mailCtx(scope, companyId, currentUser?.id)
  const accounts = nav.ctx === ctx && nav.accounts ? nav.accounts : NO_ACCOUNTS
  const accountId = nav.ctx === ctx ? nav.accountId : null
  const folder = nav.ctx === ctx ? nav.folder : null
  const folders = (accountId && nav.ctx === ctx && nav.folders[accountId]) || NO_FOLDERS
  const setAccounts = useCallback((fn: MailAccountPublic[] | ((cur: MailAccountPublic[]) => MailAccountPublic[])) => setMailNav(scope, s => ({ accounts: typeof fn === 'function' ? fn(s.accounts ?? []) : fn })), [scope])
  const setAccountId = useCallback((fn: string | null | ((cur: string | null) => string | null)) => setMailNav(scope, s => ({ accountId: typeof fn === 'function' ? fn(s.accountId) : fn })), [scope])
  const setFolder = useCallback((fn: string | null | ((cur: string | null) => string | null)) => setMailNav(scope, s => ({ folder: typeof fn === 'function' ? fn(s.folder) : fn })), [scope])
  const setFolders = useCallback((fn: MailFolder[] | ((cur: MailFolder[]) => MailFolder[])) => {
    const id = getMailNav(scope).accountId
    if (id) setMailFolders(scope, id, fn)
  }, [scope])
  /** Zmiana skrzynki z listy u góry: folder wraca do Odebranych. */
  const selectAccount = (id: string) => setMailNav(scope, { accountId: id, folder: null })
  useEffect(() => {
    ensureMailCtx(scope, ctx)
    setMailNav(scope, { live: true })
    return () => setMailNav(scope, { live: false })
  }, [scope, ctx])
  // Na szerokim ekranie z rozwiniętym menu foldery są w lewym menu – tu zostaje więcej miejsca na listę i treść
  const sidebar = useSidebarOptional()
  const foldersInSidebar = !!sidebar && !sidebar.isMobile && sidebar.state === 'expanded'
  const [items, setItems] = useState<MailListItem[]>([])
  const [page, setPage] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [listBusy, setListBusy] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [selId, setSelId] = useState<string | null>(null)
  const selRef = useRef<string | null>(null)
  useEffect(() => {
    selRef.current = selId
  }, [selId])
  const [msg, setMsg] = useState<MailMessage | null>(null)
  const [msgBusy, setMsgBusy] = useState(false)
  const [showImages, setShowImages] = useState(false)
  const [setupOpen, setSetupOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [draft, setDraft] = useState<ComposeDraft | null>(null)
  const [protocol, setProtocol] = useState<MailProtocol | null>(null)
  /** Okno protokołu schowane na czas pisania odpowiedzi (wraca po wysłaniu / zamknięciu). */
  const [protocolReplying, setProtocolReplying] = useState(false)
  const { prefs, update: updatePrefs, folderPrefs, updateFolders, reset: resetPrefs } = useMailPrefs(currentUser?.id)
  // Szerokości w trakcie przeciągania (zapis na koncie dopiero po puszczeniu)
  const [drag, setDrag] = useState<{ folderW?: number; listW?: number; listH?: number } | null>(null)
  const folderW = drag?.folderW ?? prefs.folderW
  const listW = drag?.listW ?? prefs.listW
  const listH = drag?.listH ?? prefs.listH

  const account = accounts.find(a => a.id === accountId) ?? null
  const currentFolder = folders.find(f => f.id === folder) ?? null

  const loadAccounts = useCallback(async (select?: string | null) => {
    try {
      // Firmowa Poczta: obok własnych skrzynek także adres MiSK firmy (…@dokumenty…), gdy osoba ma do niego dostęp
      const [r, misk] = await Promise.all([
        mailApi<{ accounts: MailAccountPublic[]; presets: MailPresetPublic[]; microsoft: boolean }>(priv ? '/api/poczta/accounts?scope=private' : `/api/poczta/accounts${companyId ? `?companyId=${encodeURIComponent(companyId)}` : ''}`),
        priv ? Promise.resolve(null) : loadMiskInbox(companyId),
      ])
      ensureMailCtx(scope, ctx)
      setAccounts(r.accounts)
      setMailNav(scope, { misk })
      setPresets(r.presets)
      setMicrosoft(r.microsoft)
      const ok = (id: string | null | undefined) => !!id && (r.accounts.some(a => a.id === id) || (id === MISK_INBOX_ID && !!misk))
      setAccountId(cur => (ok(select) ? select! : ok(cur) ? cur : r.accounts[0]?.id ?? (misk ? MISK_INBOX_ID : null)))
      setLoadError(null)
    } catch (e) {
      setLoadError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [priv, scope, ctx, companyId, setAccounts, setAccountId])

  useEffect(() => {
    if (!mc.ready) return
    const sp = new URLSearchParams(window.location.search)
    const connected = sp.get('connected')
    const err = sp.get('error')
    const connect = sp.get(MAIL_CONNECT_PARAM)
    if (connected) toast.success(MT.setupConnected)
    if (err) toast.error(err, { duration: 12000 })
    if (connect) setSetupOpen(true)
    if (connected || err || connect) window.history.replaceState(null, '', window.location.pathname)
    loadAccounts(connected)
  }, [loadAccounts, mc.ready])

  // „+ Podłącz skrzynkę” z lewego menu, gdy Poczta jest już otwarta
  useEffect(() => {
    const open = () => {
      setSetupOpen(true)
      if (new URLSearchParams(window.location.search).has(MAIL_CONNECT_PARAM)) window.history.replaceState(null, '', window.location.pathname)
    }
    window.addEventListener(MAIL_CONNECT_EVENT, open)
    return () => window.removeEventListener(MAIL_CONNECT_EVENT, open)
  }, [])

  const loadFolders = useCallback(async (id: string) => {
    try {
      const r = await mailApi<{ folders: MailFolder[] }>(accountUrl(id, '/folders'))
      setMailFolders(scope, id, r.folders)
      if (getMailNav(scope).accountId === id) setFolder(cur => (cur && r.folders.some(f => f.id === cur) ? cur : r.folders.find(f => f.role === 'inbox')?.id ?? r.folders[0]?.id ?? null))
      setListError(null)
    } catch (e) {
      setMailFolders(scope, id, [])
      setListError((e as Error).message)
      loadAccounts()
    }
  }, [loadAccounts, scope, setFolder])

  useEffect(() => {
    setItems([])
    setSelId(null)
    setMsg(null)
    if (accountId && accountId !== MISK_INBOX_ID) loadFolders(accountId)
  }, [accountId, loadFolders])

  // Foldery przez ref: zmiana licznika nieprzeczytanych (otwarcie maila) nie może odtwarzać loadList,
  // bo efekt niżej czyści wtedy wybór i pierwszy klik w nieprzeczytany mail nic nie pokazywał
  const foldersRef = useRef(folders)
  foldersRef.current = folders
  const loadList = useCallback(
    async (p: number, append: boolean) => {
      if (!accountId || !folder) return
      // Lista z pamięci karty od razu (bez czekania na serwer pocztowy), świeża dociąga się w tle
      const lk = listKey(accountId, folder, query)
      const hit = p === 0 && !append ? cachedList(lk) : null
      if (hit) {
        setItems(hit.items)
        setHasMore(hit.hasMore)
        setPage(0)
      }
      setListBusy(true)
      try {
        const r = await mailApi<{ items: MailListItem[]; hasMore: boolean }>(
          accountUrl(accountId, `/messages?folder=${encodeURIComponent(folder)}&page=${p}${query ? `&q=${encodeURIComponent(query)}` : ''}`),
        )
        if (getMailNav(scope).folder !== folder) return
        setItems(cur => (append ? [...cur, ...r.items.filter(i => !cur.some(c => c.id === i.id))] : r.items))
        if (p === 0 && !append) rememberList(lk, r.items, r.hasMore)
        setHasMore(r.hasMore)
        setPage(p)
        setListError(null)
      } catch (e) {
        // folder z innej skrzynki (np. zapamiętany przed zmianą skrzynki) – wracamy do Odebranych
        if ((e as { code?: string }).code === 'folder') {
          const inbox = foldersRef.current.find(f => f.role === 'inbox')?.id ?? null
          if (inbox && inbox !== folder) return void setFolder(inbox)
        }
        setListError((e as Error).message)
      } finally {
        setListBusy(false)
      }
    },
    [accountId, folder, query, scope, setFolder],
  )

  useEffect(() => {
    setSelId(null)
    setMsg(null)
    loadList(0, false)
  }, [loadList])

  const fetchMessage = (acc: string, fld: string, id: string, peek: boolean) =>
    loadOnce(msgKey(acc, fld, id), () =>
      mailApi<{ message: MailMessage }>(accountUrl(acc, `/message?folder=${encodeURIComponent(fld)}&id=${encodeURIComponent(id)}${peek ? '&peek=1' : ''}`)).then(r => r.message),
    )

  /** Następne 2 maile z listy wczytują się w tle (bez oznaczania jako przeczytane), żeby otwierały się od razu. */
  // Szukanie w trakcie pisania: od 1. litery od razu filtrujemy wczytaną listę (bez ogonków: „pro” = „pró”),
  // od 2. litery po chwili pyta serwer poczty (z wariantami z ogonkami i bez)
  useEffect(() => {
    const t = q.trim()
    if (t.length < 2) {
      if (query) setQuery('')
      return
    }
    if (t === query) return
    const h = setTimeout(() => setQuery(t), 450)
    return () => clearTimeout(h)
  }, [q, query])
  const shown = useMemo(() => {
    const t = q.trim()
    if (!t || t === query) return items
    return items.filter(it => matchesSearch([it.subject, it.from?.name, it.from?.address, ...it.to.flatMap(x => [x.name, x.address]), it.preview], t))
  }, [items, q, query])

  const prefetchAfter = (id: string, acc: string, fld: string) => {
    // Microsoft 365 limituje zapytania do skrzynki naraz – tam bez wczytywania z wyprzedzeniem
    if (accounts.find(a => a.id === acc)?.provider === 'microsoft') return
    const idx = items.findIndex(x => x.id === id)
    const next = items.slice(idx + 1, idx + 3).filter(x => !cachedMessage(msgKey(acc, fld, x.id)) && !isLoading(msgKey(acc, fld, x.id)))
    ;(async () => {
      for (const x of next) await fetchMessage(acc, fld, x.id, true).catch(() => null)
    })()
  }

  const openMessage = async (it: MailListItem) => {
    if (!accountId || !folder) return
    const acc = accountId
    const fld = folder
    const k = msgKey(acc, fld, it.id)
    selRef.current = it.id
    setSelId(it.id)
    setShowImages(false)
    const markSeen = () => {
      if (it.seen) return
      setItems(cur => cur.map(x => (x.id === it.id ? { ...x, seen: true } : x)))
      setFolders(cur => cur.map(f => (f.id === fld && f.unread ? { ...f, unread: f.unread - 1 } : f)))
      patchCachedMessage(k, { seen: true })
    }
    const hit = cachedMessage(k)
    if (hit) {
      // z pamięci karty – natychmiast; przeczytanie zapisuje się w tle
      setMsg(hit)
      setMsgBusy(false)
      if (!it.seen) {
        markSeen()
        mailApi(accountUrl(acc, '/message'), { method: 'PATCH', body: JSON.stringify({ folder: fld, id: it.id, seen: true }) }).catch(() => null)
      }
      prefetchAfter(it.id, acc, fld)
      return
    }
    const wasPrefetching = isLoading(k)
    setMsg(null)
    setMsgBusy(true)
    try {
      const m = await fetchMessage(acc, fld, it.id, false)
      if (getMailNav(scope).folder !== fld) return
      if (selRef.current === it.id) setMsg(m)
      if (!it.seen) {
        markSeen()
        if (wasPrefetching) mailApi(accountUrl(acc, '/message'), { method: 'PATCH', body: JSON.stringify({ folder: fld, id: it.id, seen: true }) }).catch(() => null)
      }
      prefetchAfter(it.id, acc, fld)
    } catch (e) {
      toast.error((e as Error).message)
      if (selRef.current === it.id) setSelId(null)
    } finally {
      setMsgBusy(false)
    }
  }

  /** Flagi wiadomości (z otwartej albo z listy – przyciski przy wierszu). */
  const setFlagsFor = async (id: string, flags: { seen?: boolean; flagged?: boolean }) => {
    if (!accountId || !folder) return
    const before = items.find(x => x.id === id)
    try {
      await mailApi(accountUrl(accountId, '/message'), { method: 'PATCH', body: JSON.stringify({ folder, id, ...flags }) })
      setItems(cur => cur.map(x => (x.id === id ? { ...x, ...flags } : x)))
      if (msg?.id === id) setMsg({ ...msg, ...flags })
      patchCachedMessage(msgKey(accountId, folder, id), flags)
      if (flags.seen !== undefined && before && before.seen !== flags.seen) {
        setFolders(cur => cur.map(f => (f.id === folder ? { ...f, unread: Math.max(0, (f.unread ?? 0) + (flags.seen ? -1 : 1)) } : f)))
      }
      if (flags.seen === false && msg?.id === id) {
        setSelId(null)
        setMsg(null)
      }
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const setFlags = (flags: { seen?: boolean; flagged?: boolean }) => msg && setFlagsFor(msg.id, flags)

  const removeById = async (id: string) => {
    if (!accountId || !folder) return
    try {
      const r = await mailApi<{ result: 'trash' | 'deleted' }>(accountUrl(accountId, '/message'), { method: 'DELETE', body: JSON.stringify({ folder, id }) })
      toast.success(r.result === 'trash' ? MT.deleted : MT.deletedForever)
      forgetMessage(msgKey(accountId, folder, id))
      const idx = items.findIndex(x => x.id === id)
      setItems(cur => cur.filter(x => x.id !== id))
      if (selId === id) {
        // Jak w Outlooku: po usunięciu otwiera się następna wiadomość
        const next = items[idx + 1] ?? items[idx - 1]
        setSelId(null)
        setMsg(null)
        if (next && next.id !== id && prefs.pane !== 'off') openMessage(next)
      }
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const removeMessage = () => msg && removeById(msg.id)

  // Podpis osoby, która pisze (we wspólnej skrzynce każdy ma własny)
  // W firmie stopkę wybiera się w oknie pisania („Stopka”) i dokleja się przy wysyłce; w poczcie prywatnej podpis jest w treści
  const signatureBlock = (a: MailAccountPublic | null) => (priv && a?.my_signature ? `\n\n-- \n${a.my_signature}` : '')

  const startCompose = (mode: 'new' | 'reply' | 'replyAll' | 'forward', files?: File[]) => {
    const a = account ?? accounts[0]
    if (!a) return
    if (mode === 'new' || !msg || !folder) {
      setDraft({ accountId: a.id, to: '', cc: '', subject: '', text: signatureBlock(a), quote: '', source: null })
      return
    }
    const body = cleanQuote(msg.text?.trim() || (msg.html ? htmlToPlain(msg.html) : ''))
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
      files,
    })
  }

  const attUrl = (attId: string, inline = false) =>
    accountId && folder && msg ? accountUrl(accountId, `/attachment?folder=${encodeURIComponent(folder)}&id=${encodeURIComponent(msg.id)}&att=${encodeURIComponent(attId)}${inline ? '&inline=1' : ''}`) : '#'

  // „Co z tym zrobić?” przy załącznikach: zapis w Moich dokumentach, rozpoznanie i akcje MiSKI (też kilka naraz)
  const attActions = useMailAttachmentActions({
    companyId: docCompanyId,
    msgKey: accountId && folder && msg ? msgKey(accountId, folder, msg.id) : null,
    attUrl: id => attUrl(id),
    description: `${MT.from}: ${msg?.from?.address ?? ''}${msg?.subject ? ` – ${msg.subject}` : ''}`,
  })
  /** Okno protokołu (podpis, „Odpowiedz wszystkim z protokołem”, faktura) dla zapisanego załącznika. */
  const openProtocol = (docId: string) => {
    const file = attActions.fileFor(docId)
    if (!file) return
    const mime = (file.type || '').toLowerCase()
    if (mime !== 'application/pdf' && !mime.startsWith('image/')) return
    setProtocol({ docId, name: file.name, previewUrl: URL.createObjectURL(file), isPdf: mime === 'application/pdf', msgId: msg?.id ?? null })
  }
  // MiSKA w czacie widzi otwarty mail (temat, nadawca, nazwy załączników) i może wykonać akcję na załącznikach
  useEffect(() => {
    if (!msg) return setMiskaMailContext(null)
    setMiskaMailContext({
      subject: msg.subject ?? '',
      from: msg.from ? addrFull(msg.from) : '',
      attachments: msg.attachments.filter(a => !a.inline).map(a => ({ id: a.id, name: a.filename })),
    })
  }, [msg])
  useEffect(() => () => setMiskaMailContext(null), [])
  const miskaCmd = useRef<(c: MiskaMailCommand) => void>(() => {})
  miskaCmd.current = c => {
    const atts = (msg?.attachments ?? []).filter(a => !a.inline && c.attIds.includes(a.id))
    if (!atts.length) return
    const action = c.action === 'analyze' ? null : (c.action as DocAction)
    void attActions.analyze(atts, action)
  }
  useEffect(() => {
    const h = (e: Event) => miskaCmd.current((e as CustomEvent<MiskaMailCommand>).detail)
    window.addEventListener(MISKA_MAIL_COMMAND, h)
    return () => window.removeEventListener(MISKA_MAIL_COMMAND, h)
  }, [])
  // Szkic maila podyktowany MiSCe: otwiera okno pisania (nowy mail albo odpowiedź na otwarty); wysyła człowiek
  const miskaDraft = useRef<() => void>(() => {})
  miskaDraft.current = () => {
    const a = account ?? accounts[0]
    if (!a) return
    const d = takeMiskaMailDraft()
    if (!d) return
    if (d.reply && msg && folder) {
      startCompose('reply')
      setDraft(prev => (prev ? { ...prev, text: `${d.text}${prev.text}` } : prev))
      return
    }
    setDraft({ accountId: a.id, to: d.to, cc: '', subject: d.subject, text: `${d.text}${signatureBlock(a)}`, quote: '', source: null })
  }
  useEffect(() => {
    miskaDraft.current()
  }, [accounts.length])
  useEffect(() => {
    const h = () => miskaDraft.current()
    window.addEventListener(MISKA_MAIL_DRAFT, h)
    return () => window.removeEventListener(MISKA_MAIL_DRAFT, h)
  }, [])

  // Zaznaczony tekst w treści maila: pasek „Kopiuj / Zapytaj MiSKĘ / Wyślij / Zrób PDF / Notatka / Przypomnienie”
  const [textSel, setTextSel] = useState<MailSelection | null>(null)
  // „Dodaj do kalendarza”: MiSKa czyta otwarty mail i wpisuje termin do okna (zapisuje człowiek)
  const [calSource, setCalSource] = useState<CalendarEventSource | null>(null)
  const openCalendar = () => {
    if (!msg) return
    const body = cleanQuote(msg.text?.trim() || (msg.html ? htmlToPlain(msg.html) : ''))
    setCalSource({ subject: msg.subject, from: msg.from ? addrFull(msg.from) : null, text: `${msg.subject ?? ''}\n\n${body}` })
  }
  useEffect(() => setTextSel(null), [msg?.id])
  const sendText = (text: string) => {
    const a = account ?? accounts[0]
    if (!a) return
    setDraft({ accountId: a.id, to: '', cc: '', subject: msg ? prefixedSubject(msg.subject, MT.forwardPrefix) : '', text: `${text}${signatureBlock(a)}`, quote: '', source: null })
  }
  /** „Prześlij dalej mailem” z okna akcji: nowy mail z wybranymi plikami i cytatem oryginału. */
  const forwardFiles = (files: File[]) => {
    const a = account ?? accounts[0]
    if (!a || !msg) return
    const body = cleanQuote(msg.text?.trim() || (msg.html ? htmlToPlain(msg.html) : ''))
    const head = [MT.forwardedHeader, `${MT.from}: ${msg.from ? addrFull(msg.from) : ''}`, `${MT.date}: ${longDate(msg.date)}`, `${MT.subject}: ${msg.subject}`, `${MT.to}: ${addrList(msg.to)}`].join('\n')
    setDraft({ accountId: a.id, to: '', cc: '', subject: prefixedSubject(msg.subject, MT.forwardPrefix), text: signatureBlock(a), quote: `${head}\n\n${body}`, source: null, files })
  }

  // Klawiatura: ↑/↓ (albo k/j) – poprzednia/następna wiadomość, Delete – usuń, R – odpowiedz
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {})
  keyRef.current = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null
    if (draft || setupOpen || settingsOpen || e.ctrlKey || e.metaKey || e.altKey) return
    if (t && (t.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]'))) return
    const idx = shown.findIndex(x => x.id === selId)
    if (e.key === 'ArrowDown' || e.key === 'j') {
      const next = shown[idx + 1] ?? (idx < 0 ? shown[0] : undefined)
      if (next) (e.preventDefault(), openMessage(next), document.querySelector(`[data-mail-row="${CSS.escape(next.id)}"]`)?.scrollIntoView({ block: 'nearest' }))
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      const prev = idx > 0 ? shown[idx - 1] : undefined
      if (prev) (e.preventDefault(), openMessage(prev), document.querySelector(`[data-mail-row="${CSS.escape(prev.id)}"]`)?.scrollIntoView({ block: 'nearest' }))
    } else if (e.key === 'Delete' && selId) {
      e.preventDefault()
      removeById(selId)
    } else if ((e.key === 'r' || e.key === 'R') && msg) {
      e.preventDefault()
      startCompose('reply')
    } else if (e.key === 'Escape' && msg) {
      setMsg(null)
      setSelId(null)
    }
  }
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyRef.current(e)
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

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
      companyId={priv ? null : companyId}
      onConnected={a => loadAccounts(a.id)}
    />
  )

  const misk = nav.ctx === ctx ? nav.misk : null
  const isMisk = accountId === MISK_INBOX_ID && !!misk && !!companyId

  if (loadError || (!accounts.length && !misk)) {
    return (
      <div className="mx-auto max-w-3xl space-y-6 p-4 md:p-8">
        <div className="space-y-1">
          <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
          <p className="text-muted-foreground">{priv ? MT.privateHint : MT.pageHint}</p>
        </div>
        {loadError ? (
          <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{loadError}</p>
        ) : (
          <div className="relative overflow-hidden rounded-3xl border bg-gradient-to-br from-primary/10 via-card to-card p-10 text-center shadow-sm">
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
              <Mail className="h-8 w-8" />
            </div>
            <p className="mb-1 text-lg font-semibold">{MT.noAccounts}</p>
            <p className="mx-auto mb-6 max-w-md text-sm text-muted-foreground">{priv ? MT.privateNoAccountsHint : MT.noAccountsHint}</p>
            <Button size="lg" className="rounded-xl" onClick={() => setSetupOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              {MT.addAccount}
            </Button>
          </div>
        )}
        {setup}
      </div>
    )
  }

  const fPrefs = folderPrefs(accountId)
  const pane = prefs.pane
  const compact = prefs.density === 'compact'
  // Telefon i podgląd wyłączony: otwarta wiadomość zastępuje listę
  const showMsgOnly = !!(msg || msgBusy)
  const unreadInFolder = currentFolder?.unread ?? 0

  const listPanel = (
    <section className={`flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-sm ${showMsgOnly ? (pane === 'off' ? 'hidden' : 'hidden md:flex') : 'flex'}`}
      style={pane === 'right' ? { width: listW } : pane === 'bottom' ? { height: listH } : undefined}
    >
      <div className="flex items-center gap-2 border-b px-3 py-2.5">
        <select className="h-9 max-w-[45%] rounded-lg border bg-background px-2 text-sm md:hidden" value={folder ?? ''} onChange={e => setFolder(e.target.value)}>
          {folders.map(f => (
            <option key={f.id} value={f.id}>
              {f.name}
              {f.unread ? ` (${f.unread})` : ''}
            </option>
          ))}
        </select>
        <div className="hidden min-w-0 flex-1 md:block">
          <div className="truncate text-[15px] font-semibold leading-tight">{currentFolder?.name ?? ''}</div>
          <div className="text-[11.5px] text-muted-foreground">{unreadInFolder > 0 ? MT.unreadCount(unreadInFolder) : MT.allRead}</div>
        </div>
        <form
          className="relative min-w-0 flex-1 md:max-w-[220px]"
          onSubmit={e => {
            e.preventDefault()
            setQuery(q.trim())
          }}
        >
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={e => (setQ(e.target.value), !e.target.value && setQuery(''))}
            placeholder={MT.search}
            className="h-9 w-full rounded-xl border-0 bg-foreground/[0.05] pl-8 pr-7 text-sm outline-none ring-primary/40 placeholder:text-muted-foreground/80 focus:bg-background focus:ring-2"
          />
          {q && (
            <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" onClick={() => (setQ(''), setQuery(''))}>
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </form>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {listError && <p className="p-4 text-sm text-red-700 dark:text-red-300">{listError}</p>}
        {!listError && !listBusy && !shown.length && (
          <div className="flex flex-col items-center gap-2 p-10 text-center text-sm text-muted-foreground">
            <MailOpen className="h-8 w-8 opacity-50" />
            {MT.emptyFolder}
          </div>
        )}
        {shown.map(it => (
          <MessageRow
            key={it.id}
            it={it}
            selected={it.id === selId}
            compact={compact}
            avatars={prefs.avatars}
            previewText={prefs.previewText}
            showTo={currentFolder?.role === 'sent' || currentFolder?.role === 'drafts'}
            onOpen={() => openMessage(it)}
            onFlag={() => setFlagsFor(it.id, { flagged: !it.flagged })}
            onSeen={() => setFlagsFor(it.id, { seen: !it.seen })}
            onDelete={() => removeById(it.id)}
          />
        ))}
        {listBusy && (
          <div className="space-y-px">
            {Array.from({ length: items.length ? 2 : 7 }).map((_, k) => (
              <div key={k} className="flex animate-pulse gap-3 px-4 py-3">
                {prefs.avatars && <div className="h-9 w-9 rounded-full bg-foreground/[0.07]" />}
                <div className="flex-1 space-y-2 py-0.5">
                  <div className="h-3 w-1/3 rounded bg-foreground/[0.08]" />
                  <div className="h-3 w-4/5 rounded bg-foreground/[0.06]" />
                </div>
              </div>
            ))}
          </div>
        )}
        {hasMore && !listBusy && (
          <div className="p-3 text-center">
            <Button size="sm" variant="ghost" className="rounded-xl" onClick={() => loadList(page + 1, true)}>
              {MT.loadMore}
            </Button>
          </div>
        )}
      </div>
    </section>
  )

  const readerPanel = (
    <section className={`min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border bg-card shadow-sm ${showMsgOnly ? 'flex' : pane === 'off' ? 'hidden' : 'hidden md:flex'}`}>
      {msgBusy && (
        <div className="space-y-4 p-6">
          <div className="h-6 w-2/3 animate-pulse rounded bg-foreground/[0.08]" />
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 animate-pulse rounded-full bg-foreground/[0.07]" />
            <div className="flex-1 space-y-2">
              <div className="h-3 w-1/3 animate-pulse rounded bg-foreground/[0.08]" />
              <div className="h-3 w-1/4 animate-pulse rounded bg-foreground/[0.06]" />
            </div>
          </div>
          <div className="h-48 animate-pulse rounded-xl bg-foreground/[0.04]" />
        </div>
      )}
      {!msgBusy && !msg && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-sm text-muted-foreground">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-foreground/[0.04]">
            <MailOpen className="h-8 w-8 opacity-60" />
          </div>
          <div className="font-medium text-foreground/80">{MT.selectMessage}</div>
          <div className="max-w-xs text-xs">{MT.keyboardHint}</div>
        </div>
      )}
      {!msgBusy && msg && (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Pasek akcji */}
          <div className="flex items-center gap-1 border-b px-2 py-1.5">
            <IconAction label={MT.back} onClick={() => (setMsg(null), setSelId(null))} className={pane === 'off' ? '' : 'md:hidden'}>
              <ArrowLeft className="h-4 w-4" />
            </IconAction>
            <div className="flex items-center rounded-xl bg-foreground/[0.04] p-0.5">
              <Button size="sm" variant="ghost" className="h-8 rounded-lg px-2.5" onClick={() => startCompose('reply')}>
                <Reply className="h-4 w-4 lg:mr-1.5" />
                <span className="hidden lg:inline">{MT.reply}</span>
              </Button>
              <IconAction label={MT.replyAll} onClick={() => startCompose('replyAll')}>
                <ReplyAll className="h-4 w-4" />
              </IconAction>
              <IconAction label={MT.forward} onClick={() => startCompose('forward')}>
                <Forward className="h-4 w-4" />
              </IconAction>
            </div>
            <div className="ml-auto flex items-center gap-0.5">
              <IconAction label={GT.addToCalendar} onClick={openCalendar}>
                <CalendarPlus className="h-4 w-4" />
              </IconAction>
              <IconAction label={msg.flagged ? MT.unflag : MT.flag} active={msg.flagged} onClick={() => setFlags({ flagged: !msg.flagged })}>
                <Flag className={`h-4 w-4 ${msg.flagged ? 'fill-red-500 text-red-500' : ''}`} />
              </IconAction>
              <IconAction label={MT.markUnread} onClick={() => setFlags({ seen: false })}>
                <Mail className="h-4 w-4" />
              </IconAction>
              <IconAction label={MT.delete} onClick={removeMessage} className="hover:!text-red-600">
                <Trash2 className="h-4 w-4" />
              </IconAction>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {/* Nagłówek wiadomości */}
            <div className="space-y-4 px-5 pb-4 pt-5">
              <h2 className="text-xl font-semibold leading-snug tracking-tight">{msg.subject || MT.noSubject}</h2>
              <div className="flex items-start gap-3">
                <SenderAvatar addr={msg.from} size={44} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-semibold">{msg.from?.name || msg.from?.address || MT.unknownSender}</span>
                    {msg.from?.name && <span className="truncate text-sm text-muted-foreground">&lt;{msg.from.address}&gt;</span>}
                  </div>
                  <div className="mt-0.5 text-[13px] text-muted-foreground">
                    {!!msg.to.length && (
                      <div className="truncate" title={addrList(msg.to)}>
                        {MT.to}: {addrList(msg.to)}
                      </div>
                    )}
                    {!!msg.cc.length && (
                      <div className="truncate" title={addrList(msg.cc)}>
                        {MT.cc}: {addrList(msg.cc)}
                      </div>
                    )}
                  </div>
                </div>
                <div className="shrink-0 text-right text-xs text-muted-foreground">{longDate(msg.date)}</div>
              </div>
              {!!visibleAttachments.length && (
                <div className="space-y-2">
                  <MailAttachmentBar
                    count={visibleAttachments.length}
                    selected={attActions.selected.size}
                    busy={attActions.busy.size > 0}
                    onAll={() => attActions.analyze(visibleAttachments)}
                    onSelected={() => attActions.analyze(visibleAttachments.filter(a => attActions.selected.has(a.id)))}
                    onClear={attActions.clear}
                  />
                  <div className="flex flex-wrap gap-2">
                    {visibleAttachments.map(a => (
                      <div
                        key={a.id}
                        className={`group flex max-w-full items-center gap-2 rounded-xl border bg-background/60 py-2 pl-2 pr-1.5 transition hover:border-primary/40 hover:shadow-sm ${attActions.selected.has(a.id) ? 'border-primary/60 ring-1 ring-primary/30' : ''}`}
                      >
                        <MailAttachmentSelect checked={attActions.selected.has(a.id)} anySelected={attActions.selected.size > 0} onToggle={() => attActions.toggle(a.id)} />
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                          {/^image\//.test(a.contentType) ? <ImageIcon className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
                        </div>
                        <a href={attUrl(a.id, true)} target="_blank" rel="noreferrer" className="min-w-0">
                          <div className="max-w-[200px] truncate text-[13px] font-medium hover:underline">{a.filename}</div>
                          <div className="text-[11px] text-muted-foreground">{sizeLabel(a.size)}</div>
                        </a>
                        <IconAction label={MT.download}>
                          <a href={attUrl(a.id)} className="inline-flex h-8 w-8 items-center justify-center" aria-label={MT.download}>
                            <Download className="h-4 w-4" />
                          </a>
                        </IconAction>
                        <IconAction label={attActions.isSaved(a.id) ? NA.buttonHintSaved : NA.buttonHint} disabled={attActions.busy.has(a.id)} onClick={() => attActions.analyze([a])}>
                          {attActions.busy.has(a.id) ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className={`h-4 w-4 ${attActions.isSaved(a.id) ? 'text-emerald-600' : 'text-fuchsia-600'}`} />}
                        </IconAction>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {hasRemoteImages(msg.html) && !showImages && (
                <div className="flex items-center gap-2 rounded-xl bg-foreground/[0.04] px-3 py-2 text-xs text-muted-foreground">
                  <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                  <span className="flex-1">{MT.imagesBlocked}</span>
                  <Button size="sm" variant="outline" className="h-7 rounded-lg px-2.5 text-xs" onClick={() => setShowImages(true)}>
                    {MT.showImages}
                  </Button>
                </div>
              )}
            </div>
            <div className="mx-3 mb-3 h-[max(420px,calc(100%-12rem))] overflow-hidden rounded-xl border bg-white">
              <MailFrame html={msg.html} text={msg.text} showImages={showImages} onSelect={setTextSel} />
            </div>
          </div>
        </div>
      )}
    </section>
  )

  const layoutMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="ghost" className="h-9 rounded-xl px-2.5" title={MT.layout}>
          <LayoutPanelLeft className="h-4 w-4 md:mr-1.5" />
          <span className="hidden md:inline">{MT.layout}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>{MT.layoutReading}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={pane} onValueChange={v => updatePrefs({ pane: v as typeof pane })}>
          <DropdownMenuRadioItem value="right">{MT.layoutRight}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="bottom">{MT.layoutBottom}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="off">{MT.layoutOff}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>{MT.layoutDensity}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={prefs.density} onValueChange={v => updatePrefs({ density: v as typeof prefs.density })}>
          <DropdownMenuRadioItem value="comfortable">{MT.layoutComfortable}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="compact">{MT.layoutCompact}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem checked={prefs.avatars} onCheckedChange={v => updatePrefs({ avatars: !!v })}>
          {MT.layoutAvatars}
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem checked={prefs.previewText} onCheckedChange={v => updatePrefs({ previewText: !!v })}>
          {MT.layoutPreviewText}
        </DropdownMenuCheckboxItem>
        {!foldersInSidebar && (
          <DropdownMenuCheckboxItem checked={!prefs.foldersCollapsed} onCheckedChange={v => updatePrefs({ foldersCollapsed: !v })}>
            {MT.layoutShowFolders}
          </DropdownMenuCheckboxItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={resetPrefs}>
          <RotateCcw className="mr-2 h-4 w-4" />
          {MT.layoutReset}
        </DropdownMenuItem>
        <p className="px-2 pb-1.5 pt-1 text-[11px] leading-snug text-muted-foreground">{MT.layoutSavedHint}</p>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  return (
    <div className="flex h-[calc(100dvh-7rem)] min-h-[520px] flex-col gap-3 p-2 md:p-4">
      {/* Nagłówek */}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-1 text-2xl font-semibold tracking-tight">{title}</h1>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="flex h-10 max-w-[320px] items-center gap-2 rounded-xl border bg-card px-2 pr-2.5 text-left shadow-sm transition hover:border-primary/40">
              {isMisk ? <MiskAvatar size={28} /> : <SenderAvatar addr={account ? { name: account.label || account.sender_name || '', address: account.email } : null} size={28} />}
              {isMisk ? (
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-semibold leading-tight">{MT.miskName}</span>
                  <span className="block truncate text-[11px] leading-tight text-muted-foreground">{misk!.address}</span>
                </span>
              ) : (
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-semibold leading-tight">{account?.label || account?.email}</span>
                <span className="block truncate text-[11px] leading-tight text-muted-foreground">
                  {account?.label ? account.email : account?.role === 'member' && account.owner_name ? MT.sharedBy(account.owner_name) : account?.shared_count ? MT.sharedWith(account.shared_count) : account?.sender_name ?? ''}
                </span>
              </span>
              )}
              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-80">
            <DropdownMenuLabel>{MT.accounts}</DropdownMenuLabel>
            {misk && (
              <DropdownMenuItem onClick={() => selectAccount(MISK_INBOX_ID)} className={`gap-2.5 py-2 ${isMisk ? 'bg-primary/10' : ''}`}>
                <MiskAvatar size={28} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{MT.miskName}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">{misk.address}</span>
                </span>
                {misk.open > 0 && <span className="rounded-full bg-red-500 px-1.5 text-[10.5px] font-semibold text-white">{misk.open}</span>}
              </DropdownMenuItem>
            )}
            {accounts.map(a => (
              <DropdownMenuItem key={a.id} onClick={() => selectAccount(a.id)} className={`gap-2.5 py-2 ${a.id === accountId ? 'bg-primary/10' : ''}`}>
                <SenderAvatar addr={{ name: a.label || a.sender_name || '', address: a.email }} size={28} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{a.label || a.email}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {a.label ? a.email : ''}
                    {a.role === 'member' && a.owner_name ? ` ${MT.sharedBy(a.owner_name)}` : a.shared_count ? ` ${MT.sharedWith(a.shared_count)}` : ''}
                  </span>
                </span>
                {a.last_error && <AlertTriangle className="h-4 w-4 text-amber-500" />}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setSetupOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              {MT.addAccount}
            </DropdownMenuItem>
            {account && (
              <DropdownMenuItem onClick={() => setSettingsOpen(true)}>
                <Settings className="mr-2 h-4 w-4" />
                {MT.settings}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        {!isMisk && account && (
          <IconAction label={MT.settings} onClick={() => setSettingsOpen(true)}>
            <Settings className="h-4 w-4" />
          </IconAction>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          {!isMisk && layoutMenu}
          <IconAction
            label={MT.refresh}
            disabled={!isMisk && listBusy}
            onClick={() => (isMisk ? (setMiskReload(k => k + 1), loadAccounts()) : accountId && (loadFolders(accountId), loadList(0, false)))}
          >
            <RefreshCw className={`h-4 w-4 ${!isMisk && listBusy ? 'animate-spin' : ''}`} />
          </IconAction>
          {accounts.length > 0 && (
            <Button className="h-10 rounded-xl px-4 shadow-md shadow-primary/25" onClick={() => startCompose('new')}>
              <Pencil className="mr-2 h-4 w-4" />
              {MT.newMessage}
            </Button>
          )}
        </div>
      </div>

      {account?.last_error && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4" />
          <span className="flex-1">{account.last_error}</span>
          {account.role === 'member' ? null : account.provider === 'microsoft' ? (
            <Button size="sm" variant="outline" className="rounded-lg" onClick={() => (window.location.href = msStart(account.email))}>
              {MT.reconnect}
            </Button>
          ) : (
            <Button size="sm" variant="outline" className="rounded-lg" onClick={() => setSettingsOpen(true)}>
              {MT.reconnect}
            </Button>
          )}
        </div>
      )}

      {/* Panel księgowej: skrzynki biura, załączniki do firmy klienta */}
      {mc.askOffice && <OfficeCompanyBar state={mc.officeState} />}
      {mc.split && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <Building2 className="h-3.5 w-3.5" />
          <span>{MT.officeMailHint(mc.companyName ?? '', mc.docCompanyName ?? '')}</span>
        </div>
      )}

      {/* Adres MiSK firmy: lista maili przyjętych przez MiSK (bez IMAP) */}
      {isMisk && <MiskInboxPanel companyId={companyId!} info={misk!} reloadKey={miskReload} hasOwnAccounts={accounts.length > 0} />}

      {/* Foldery | lista | podgląd – granice przeciąga się myszką */}
      <div className={`min-h-0 flex-1 ${isMisk ? 'hidden' : 'flex'}`}>
        {!foldersInSidebar && (<>
        <div className={`hidden min-h-0 md:flex ${showMsgOnly && pane === 'off' ? 'md:hidden' : ''}`} style={prefs.foldersCollapsed ? undefined : { width: folderW }}>
          <div className="min-h-0 flex-1">
            <FolderPane
              folders={folders}
              current={folder}
              onSelect={setFolder}
              prefs={fPrefs}
              onChange={fn => accountId && updateFolders(accountId, fn)}
              collapsed={prefs.foldersCollapsed}
              onCollapsedChange={v => updatePrefs({ foldersCollapsed: v })}
            />
          </div>
        </div>
        {!prefs.foldersCollapsed && (
          <Splitter dir="x" label={MT.layoutDrag} onMove={d => setDrag({ folderW: Math.min(420, Math.max(180, prefs.folderW + d)) })} onEnd={() => (drag?.folderW && updatePrefs({ folderW: drag.folderW }), setDrag(null))} />
        )}
        {prefs.foldersCollapsed && <div className="hidden w-2 md:block" />}
        </>)}
        {pane === 'bottom' ? (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {listPanel}
            <Splitter dir="y" label={MT.layoutDrag} onMove={d => setDrag({ listH: Math.min(900, Math.max(160, prefs.listH + d)) })} onEnd={() => (drag?.listH && updatePrefs({ listH: drag.listH }), setDrag(null))} />
            {readerPanel}
          </div>
        ) : pane === 'right' ? (
          <>
            {listPanel}
            <Splitter dir="x" label={MT.layoutDrag} onMove={d => setDrag({ listW: Math.min(760, Math.max(280, prefs.listW + d)) })} onEnd={() => (drag?.listW && updatePrefs({ listW: drag.listW }), setDrag(null))} />
            {readerPanel}
          </>
        ) : (
          <div className="flex min-h-0 min-w-0 flex-1">
            {showMsgOnly ? readerPanel : <div className="flex min-h-0 min-w-0 flex-1 [&>section]:!w-auto [&>section]:flex-1">{listPanel}</div>}
          </div>
        )}
      </div>

      {setup}
      {account && (
        <AccountSettingsDialog
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          account={account}
          companyId={priv ? null : companyId}
          companyName={priv ? null : mc.companyName}
          onSaved={a => setAccounts(cur => cur.map(x => (x.id === a.id ? { ...a, hidden_in: a.hidden_in ?? x.hidden_in } : x)))}
          onRemoved={() => {
            setSettingsOpen(false)
            loadAccounts()
          }}
        />
      )}
      <MailSelectionMenu
        sel={textSel}
        companyId={docCompanyId}
        mail={{ subject: msg?.subject ?? '', from: msg?.from ? addrFull(msg.from) : '', fromName: msg?.from?.name || msg?.from?.address || '', date: longDate(msg?.date ?? null) }}
        onClose={() => setTextSel(null)}
        onSend={sendText}
        onPdfSaved={(id, file) => attActions.openDoc(id, file)}
      />
      {docCompanyId && (
        <DocumentNextActions
          companyId={docCompanyId}
          docIds={attActions.docIds}
          preselect={attActions.preselect}
          suspended={!!protocol || !!draft}
          onDeleted={attActions.forget}
          onClose={attActions.close}
          mail={{
            texts: [msg?.subject ?? '', msg?.from ? addrFull(msg.from) : ''],
            onMail: ids => {
              // okno akcji chowa się na czas pisania maila i wraca z resztą dokumentów
              const files = ids.map(attActions.fileFor).filter((f): f is File => !!f)
              forwardFiles(files)
            },
            onProtocol: openProtocol,
          }}
        />
      )}
      <CalendarEventDialog open={!!calSource} source={calSource} onOpenChange={v => !v && setCalSource(null)} />
      <MailProtocolDialog
        protocol={protocol}
        companyId={docCompanyId}
        open={!protocolReplying}
        onChange={setProtocol}
        onReply={
          protocol?.msgId && msg?.id === protocol.msgId
            ? files => {
                setProtocolReplying(true)
                startCompose('replyAll', files)
              }
            : undefined
        }
        onClose={() => {
          setProtocol(null)
          setProtocolReplying(false)
        }}
      />
      <MailComposeDialog
        draft={draft}
        accounts={accounts}
        companyId={docCompanyId}
        signatureCompanyId={priv ? null : companyId}
        onClose={() => {
          setDraft(null)
          setProtocolReplying(false)
        }}
        onSent={id => {
          setDraft(null)
          if (protocolReplying) {
            setProtocolReplying(false)
            setProtocol(p => (p ? { ...p, replied: true } : p))
          }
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
  const app = useAppOptional()
  // Stopka-wizytówka zalogowanej osoby w bieżącej firmie (Ustawienia → „Adres e-mail firmy” → „Stopki maili pracowników”)
  const [cardSig, setCardSig] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    if (!open || !companyId) return
    setCardSig(undefined)
    let off = false
    fetch(`/api/email-signatures?companyId=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then((j: { members?: { is_me: boolean; signature: (EmailSignature & { logo: string | null }) | null }[]; companyLogo?: string | null } | null) => {
        if (off) return
        const me = j?.members?.find(m => m.is_me)?.signature
        setCardSig(me && me.enabled ? signatureHtml(me, me.show_logo ? me.logo || j?.companyLogo || null : null) : null)
      })
      .catch(() => !off && setCardSig(null))
    return () => {
      off = true
    }
  }, [open, companyId])
  const myCompanies = (app?.userCompanies ?? []).map(c => ({ id: c.id, name: c.name }))
  // Pokazuj w firmach: ta sama skrzynka może być widoczna tylko w wybranych firmach osoby
  const canHide = owner && !account.is_private && myCompanies.length > 0
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [visBusy, setVisBusy] = useState(false)
  const [choice, setChoice] = useState(false)
  useEffect(() => {
    if (open) {
      setHidden(new Set(account.hidden_in ?? []))
      setChoice(false)
    }
  }, [open, account])
  const saveVisibility = async (ids: Set<string>, opts: { here?: boolean } = {}) => {
    setVisBusy(true)
    try {
      const r = await mailApi<{ hidden_in: string[] }>(accountUrl(account.id, '/visibility'), { method: 'PUT', body: JSON.stringify({ hiddenCompanyIds: Array.from(ids) }) })
      setHidden(new Set(r.hidden_in))
      onSaved({ ...account, hidden_in: r.hidden_in })
      if (companyId && r.hidden_in.includes(companyId)) {
        toast.success(opts.here ? MT.hiddenHere : MT.visibilitySaved)
        onRemoved()
      } else toast.success(MT.visibilitySaved)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setVisBusy(false)
    }
  }
  const hideHere = () => companyId && saveVisibility(new Set([...hidden, companyId]), { here: true })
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
                <div className="overflow-x-auto rounded-md bg-white p-2" dangerouslySetInnerHTML={{ __html: cardSig }} />
              ) : (
                <p className="text-xs text-muted-foreground">{MT.cardSignatureNone}</p>
              )}
              <p className="text-xs text-muted-foreground">{MT.cardSignatureHint}</p>
            </div>
          )}
          <div className="space-y-1">
            <Label>{companyId ? MT.textSignatureLabel : account.shared_count || !owner ? MT.mySignature : MT.signature}</Label>
            <Textarea rows={3} value={v.signature} onChange={e => setV({ ...v, signature: e.target.value })} />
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

          {canHide && (
            <div className="space-y-2 rounded-lg border p-3">
              <div className="flex items-center gap-2 font-medium">
                <Building2 className="h-4 w-4" />
                {MT.showInCompanies}
              </div>
              <p className="text-xs text-muted-foreground">{MT.showInCompaniesHint}</p>
              <div className="max-h-48 space-y-1 overflow-y-auto">
                {myCompanies.map(c => (
                  <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-muted">
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      checked={!hidden.has(c.id)}
                      onChange={e =>
                        setHidden(cur => {
                          const n = new Set(cur)
                          if (e.target.checked) n.delete(c.id)
                          else n.add(c.id)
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
                <Button size="sm" variant="outline" onClick={() => saveVisibility(hidden)} disabled={visBusy}>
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
                <Button size="sm" variant="outline" className="text-red-700" onClick={() => remove(true)} disabled={busy || visBusy}>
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
