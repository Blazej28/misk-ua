'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useAppOptional } from '@/lib/context'
import { cleanQuote, htmlToPlain, prefixedSubject } from '@/lib/mail/compose'
import { type CalendarEventSource } from '@/components/gcal/calendar-event-dialog'
import { MT } from '@/lib/mail/texts'
import { matchesSearch } from '@/lib/search-text'
import {
  accountUrl,
  mailApi,
  type MailAccountPublic,
  type MailFolder,
  type MailListItem,
  type MailMessage,
  type MailPresetPublic,
} from '@/components/mail/mail-api'
import { type MailSelection } from '@/components/mail/mail-frame'
import { type ComposeDraft } from '@/components/mail/mail-compose-dialog'
import {
  cachedList,
  cachedMessage,
  forgetMessage,
  isLoading,
  listKey,
  loadOnce,
  msgKey,
  patchCachedMessage,
  rememberList,
} from '@/components/mail/mail-cache'
import { type MailProtocol } from '@/components/mail/mail-protocol-dialog'
import { useMailAttachmentActions } from '@/components/mail/mail-attachment-actions'
import type { DocAction } from '@/lib/documents/next-actions-core'
import {
  MISKA_MAIL_COMMAND,
  MISKA_MAIL_DRAFT,
  setMiskaMailContext,
  takeMiskaMailDraft,
  type MiskaMailCommand,
} from '@/lib/si-msk/page-context'
import { useMailPrefs } from '@/components/mail/mail-prefs'
import { MAIL_CONNECT_EVENT, MAIL_CONNECT_PARAM } from '@/components/mail/mail-connect'
import { useMailCompany } from '@/components/mail/mail-company'
import {
  MISK_INBOX_ID,
  ensureMailCtx,
  getMailNav,
  mailCtx,
  setMailFolders,
  setMailNav,
  useMailNav,
} from '@/components/mail/mail-nav-store'
import { loadMiskInbox } from '@/components/mail/misk-inbox-panel'
import { isWideMailView, pickAutoOpen } from '@/components/mail/app/auto-open'
import { useSidebarOptional } from '@/components/ui/sidebar'
import { addr, addrFull, addrList, longDate, NO_ACCOUNTS, NO_FOLDERS } from '@/components/mail/app/mail-app-format'

/** Stan i akcje Poczty (skrzynki, foldery, lista, podgląd, wyszukiwanie, układ, akcje na wiadomościach). */
export function useMailApp({ scope = 'company' }: { scope?: 'company' | 'private' }) {
  const priv = scope === 'private'
  const app = useAppOptional()
  const currentUser = app?.currentUser ?? null
  // Firma skrzynek (w Panelu księgowej: firma biura) i firma, do której zapisują się załączniki (klient)
  const mc = useMailCompany(scope)
  const companyId = mc.companyId
  const docCompanyId = mc.docCompanyId
  const title = priv ? MT.privateTitle : MT.pageTitle
  const msStart = (email: string) =>
    `/api/poczta/microsoft/start?email=${encodeURIComponent(email)}${priv ? '&private=1' : companyId ? `&companyId=${encodeURIComponent(companyId)}` : ''}`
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
  const setAccounts = useCallback(
    (fn: MailAccountPublic[] | ((cur: MailAccountPublic[]) => MailAccountPublic[])) =>
      setMailNav(scope, s => ({ accounts: typeof fn === 'function' ? fn(s.accounts ?? []) : fn })),
    [scope],
  )
  const setAccountId = useCallback(
    (fn: string | null | ((cur: string | null) => string | null)) =>
      setMailNav(scope, s => ({ accountId: typeof fn === 'function' ? fn(s.accountId) : fn })),
    [scope],
  )
  const setFolder = useCallback(
    (fn: string | null | ((cur: string | null) => string | null)) =>
      setMailNav(scope, s => ({ folder: typeof fn === 'function' ? fn(s.folder) : fn })),
    [scope],
  )
  const setFolders = useCallback(
    (fn: MailFolder[] | ((cur: MailFolder[]) => MailFolder[])) => {
      const id = getMailNav(scope).accountId
      if (id) setMailFolders(scope, id, fn)
    },
    [scope],
  )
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
  /** Ostatnio pobrana pierwsza strona listy (klucz skrzynka+folder) i czy po wejściu do folderu coś już otwarto. */
  const [fresh, setFresh] = useState<{ key: string } | null>(null)
  const autoDone = useRef(false)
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

  const loadAccounts = useCallback(
    async (select?: string | null) => {
      try {
        // Firmowa Poczta: obok własnych skrzynek także adres MiSK firmy (…@pl.misk.work), gdy osoba ma do niego dostęp
        const [r, misk] = await Promise.all([
          mailApi<{ accounts: MailAccountPublic[]; presets: MailPresetPublic[]; microsoft: boolean }>(
            priv
              ? '/api/poczta/accounts?scope=private'
              : `/api/poczta/accounts${companyId ? `?companyId=${encodeURIComponent(companyId)}` : ''}`,
          ),
          priv ? Promise.resolve(null) : loadMiskInbox(companyId),
        ])
        ensureMailCtx(scope, ctx)
        setAccounts(r.accounts)
        setMailNav(scope, { misk })
        setPresets(r.presets)
        setMicrosoft(r.microsoft)
        const ok = (id: string | null | undefined) =>
          !!id && (r.accounts.some(a => a.id === id) || (id === MISK_INBOX_ID && !!misk))
        setAccountId(cur =>
          ok(select) ? select! : ok(cur) ? cur : (r.accounts[0]?.id ?? (misk ? MISK_INBOX_ID : null)),
        )
        setLoadError(null)
      } catch (e) {
        setLoadError((e as Error).message)
      } finally {
        setLoading(false)
      }
    },
    [priv, scope, ctx, companyId, setAccounts, setAccountId],
  )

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
      if (new URLSearchParams(window.location.search).has(MAIL_CONNECT_PARAM))
        window.history.replaceState(null, '', window.location.pathname)
    }
    window.addEventListener(MAIL_CONNECT_EVENT, open)
    return () => window.removeEventListener(MAIL_CONNECT_EVENT, open)
  }, [])

  const loadFolders = useCallback(
    async (id: string) => {
      try {
        const r = await mailApi<{ folders: MailFolder[] }>(accountUrl(id, '/folders'))
        setMailFolders(scope, id, r.folders)
        if (getMailNav(scope).accountId === id)
          setFolder(cur =>
            cur && r.folders.some(f => f.id === cur)
              ? cur
              : (r.folders.find(f => f.role === 'inbox')?.id ?? r.folders[0]?.id ?? null),
          )
        setListError(null)
      } catch (e) {
        setMailFolders(scope, id, [])
        setListError((e as Error).message)
        loadAccounts()
      }
    },
    [loadAccounts, scope, setFolder],
  )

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
          accountUrl(
            accountId,
            `/messages?folder=${encodeURIComponent(folder)}&page=${p}${query ? `&q=${encodeURIComponent(query)}` : ''}`,
          ),
        )
        if (getMailNav(scope).folder !== folder) return
        setItems(cur => (append ? [...cur, ...r.items.filter(i => !cur.some(c => c.id === i.id))] : r.items))
        if (p === 0 && !append) {
          rememberList(lk, r.items, r.hasMore)
          setFresh({ key: lk })
        }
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
    autoDone.current = false
    loadList(0, false)
  }, [loadList])

  // Nowe maile bez odświeżania strony: co minutę (karta widoczna, pierwsza strona listy, bez wyszukiwania)
  // i po powrocie do karty; serwera poczty nie odpytujemy częściej, żeby nie blokował skrzynki
  const liveRef = useRef({ page, busy: listBusy, last: Date.now() })
  liveRef.current.page = page
  liveRef.current.busy = listBusy
  useEffect(() => {
    if (!accountId || accountId === MISK_INBOX_ID || !folder || query) return
    liveRef.current.last = Date.now()
    const bump = () => {
      const l = liveRef.current
      if (document.visibilityState !== 'visible' || l.busy || l.page !== 0 || Date.now() - l.last < 30_000) return
      l.last = Date.now()
      loadList(0, false)
    }
    const timer = setInterval(bump, 60_000)
    document.addEventListener('visibilitychange', bump)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', bump)
    }
  }, [accountId, folder, query, loadList])

  const fetchMessage = (acc: string, fld: string, id: string, peek: boolean) =>
    loadOnce(msgKey(acc, fld, id), () =>
      mailApi<{ message: MailMessage }>(
        accountUrl(
          acc,
          `/message?folder=${encodeURIComponent(fld)}&id=${encodeURIComponent(id)}${peek ? '&peek=1' : ''}`,
        ),
      ).then(r => r.message),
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
    return items.filter(it =>
      matchesSearch(
        [it.subject, it.from?.name, it.from?.address, ...it.to.flatMap(x => [x.name, x.address]), it.preview],
        t,
      ),
    )
  }, [items, q, query])

  const prefetchAfter = (id: string, acc: string, fld: string) => {
    // Microsoft 365 limituje zapytania do skrzynki naraz – tam bez wczytywania z wyprzedzeniem
    if (accounts.find(a => a.id === acc)?.provider === 'microsoft') return
    const idx = items.findIndex(x => x.id === id)
    const next = items
      .slice(idx + 1, idx + 3)
      .filter(x => !cachedMessage(msgKey(acc, fld, x.id)) && !isLoading(msgKey(acc, fld, x.id)))
    ;(async () => {
      for (const x of next) await fetchMessage(acc, fld, x.id, true).catch(() => null)
    })()
  }

  /** auto = otwarta sama po wejściu do folderu: bez oznaczania jako przeczytana (robi to dopiero klik albo odpowiedź). */
  const openMessage = async (it: MailListItem, auto = false) => {
    if (!accountId || !folder) return
    autoDone.current = true
    const markRead = !auto && !it.seen && !account?.read_only
    const acc = accountId
    const fld = folder
    const k = msgKey(acc, fld, it.id)
    selRef.current = it.id
    setSelId(it.id)
    setShowImages(false)
    const markSeen = () => {
      if (it.seen || account?.read_only) return
      setItems(cur => cur.map(x => (x.id === it.id ? { ...x, seen: true } : x)))
      setFolders(cur => cur.map(f => (f.id === fld && f.unread ? { ...f, unread: f.unread - 1 } : f)))
      patchCachedMessage(k, { seen: true })
    }
    const hit = cachedMessage(k)
    if (hit) {
      // z pamięci karty – natychmiast; przeczytanie zapisuje się w tle
      setMsg(hit)
      setMsgBusy(false)
      if (markRead) {
        markSeen()
        mailApi(accountUrl(acc, '/message'), {
          method: 'PATCH',
          body: JSON.stringify({ folder: fld, id: it.id, seen: true }),
        }).catch(() => null)
      }
      prefetchAfter(it.id, acc, fld)
      return
    }
    const wasPrefetching = isLoading(k)
    setMsg(null)
    setMsgBusy(true)
    try {
      const m = await fetchMessage(acc, fld, it.id, auto)
      if (getMailNav(scope).folder !== fld) return
      if (selRef.current === it.id) setMsg(m)
      if (markRead) {
        markSeen()
        if (wasPrefetching)
          mailApi(accountUrl(acc, '/message'), {
            method: 'PATCH',
            body: JSON.stringify({ folder: fld, id: it.id, seen: true }),
          }).catch(() => null)
      }
      prefetchAfter(it.id, acc, fld)
    } catch (e) {
      if (!auto) toast.error((e as Error).message)
      if (selRef.current === it.id) setSelId(null)
    } finally {
      // wczytywanie innej, klikniętej w międzyczasie wiadomości trwa dalej
      if (!selRef.current || selRef.current === it.id) setMsgBusy(false)
    }
  }

  // Po wejściu do skrzynki albo folderu najnowsza wiadomość pokazuje się sama (po pobraniu świeżej listy)
  useEffect(() => {
    if (!fresh || !accountId || !folder || fresh.key !== listKey(accountId, folder, '')) return
    const first = pickAutoOpen(items, {
      done: autoDone.current,
      searching: !!q.trim() || !!query,
      splitView: prefs.pane !== 'off' && isWideMailView(),
    })
    if (first) void openMessage(first, true)
    // tylko po pobraniu listy – nie przy każdej zmianie wyboru czy układu
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh])

  /** Flagi wiadomości (z otwartej albo z listy – przyciski przy wierszu). */
  const setFlagsFor = async (id: string, flags: { seen?: boolean; flagged?: boolean }) => {
    if (!accountId || !folder) return
    const before = items.find(x => x.id === id)
    try {
      await mailApi(accountUrl(accountId, '/message'), {
        method: 'PATCH',
        body: JSON.stringify({ folder, id, ...flags }),
      })
      setItems(cur => cur.map(x => (x.id === id ? { ...x, ...flags } : x)))
      if (msg?.id === id) setMsg({ ...msg, ...flags })
      patchCachedMessage(msgKey(accountId, folder, id), flags)
      if (flags.seen !== undefined && before && before.seen !== flags.seen) {
        setFolders(cur =>
          cur.map(f => (f.id === folder ? { ...f, unread: Math.max(0, (f.unread ?? 0) + (flags.seen ? -1 : 1)) } : f)),
        )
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
      const r = await mailApi<{ result: 'trash' | 'deleted' }>(accountUrl(accountId, '/message'), {
        method: 'DELETE',
        body: JSON.stringify({ folder, id }),
      })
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

  // Skrzynka tylko do podglądu nie wysyła: nowy mail idzie z innej skrzynki osoby, a odpowiedzi stąd nie ma
  const readOnly = !!account?.read_only
  const composeAccounts = accounts.filter(a => !a.read_only)
  const composeAccount = (account && !readOnly ? account : composeAccounts[0]) ?? null

  const startCompose = (mode: 'new' | 'reply' | 'replyAll' | 'forward', files?: File[]) => {
    if (readOnly && mode !== 'new') return
    const a = composeAccount
    if (!a) return
    if (mode === 'new' || !msg || !folder) {
      setDraft({ accountId: a.id, to: '', cc: '', subject: '', text: signatureBlock(a), quote: '', source: null })
      return
    }
    // Odpowiedź na wiadomość otwartą samoczynnie: teraz jest przeczytana
    if (items.some(x => x.id === msg.id && !x.seen)) void setFlagsFor(msg.id, { seen: true })
    const body = cleanQuote(msg.text?.trim() || (msg.html ? htmlToPlain(msg.html) : ''))
    const own = a.email.toLowerCase()
    if (mode === 'forward') {
      const head = [
        MT.forwardedHeader,
        `${MT.from}: ${msg.from ? addrFull(msg.from) : ''}`,
        `${MT.date}: ${longDate(msg.date)}`,
        `${MT.subject}: ${msg.subject}`,
        `${MT.to}: ${addrList(msg.to)}`,
      ].join('\n')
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
    const others =
      mode === 'replyAll'
        ? msg.to.filter(
            x =>
              x.address.toLowerCase() !== own && !target.some(t => t.address.toLowerCase() === x.address.toLowerCase()),
          )
        : []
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
    accountId && folder && msg
      ? accountUrl(
          accountId,
          `/attachment?folder=${encodeURIComponent(folder)}&id=${encodeURIComponent(msg.id)}&att=${encodeURIComponent(attId)}${inline ? '&inline=1' : ''}`,
        )
      : '#'

  // „Co z tym zrobić?” przy załącznikach: zapis w Moich dokumentach, rozpoznanie i akcje MiSKi (też kilka naraz)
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
    setProtocol({
      docId,
      name: file.name,
      previewUrl: URL.createObjectURL(file),
      isPdf: mime === 'application/pdf',
      msgId: msg?.id ?? null,
    })
  }
  // MiSKa w czacie widzi otwarty mail (temat, nadawca, nazwy załączników) i może wykonać akcję na załącznikach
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
    const a = composeAccount
    if (!a) return
    const d = takeMiskaMailDraft()
    if (!d) return
    if (d.reply && msg && folder && !readOnly) {
      startCompose('reply')
      setDraft(prev => (prev ? { ...prev, text: `${d.text}${prev.text}` } : prev))
      return
    }
    setDraft({
      accountId: a.id,
      to: d.to,
      cc: '',
      subject: d.subject,
      text: `${d.text}${signatureBlock(a)}`,
      quote: '',
      source: null,
    })
  }
  useEffect(() => {
    miskaDraft.current()
  }, [accounts.length])
  useEffect(() => {
    const h = () => miskaDraft.current()
    window.addEventListener(MISKA_MAIL_DRAFT, h)
    return () => window.removeEventListener(MISKA_MAIL_DRAFT, h)
  }, [])

  // Zaznaczony tekst w treści maila: pasek „Kopiuj / Zapytaj MiSKę / Wyślij / Zrób PDF / Notatka / Przypomnienie”
  const [textSel, setTextSel] = useState<MailSelection | null>(null)
  // „Dodaj do kalendarza”: MiSKa czyta otwarty mail i wpisuje termin do okna (zapisuje człowiek)
  const [calSource, setCalSource] = useState<CalendarEventSource | null>(null)
  const openCalendar = () => {
    if (!msg) return
    const body = cleanQuote(msg.text?.trim() || (msg.html ? htmlToPlain(msg.html) : ''))
    setCalSource({
      subject: msg.subject,
      from: msg.from ? addrFull(msg.from) : null,
      text: `${msg.subject ?? ''}\n\n${body}`,
    })
  }
  useEffect(() => setTextSel(null), [msg?.id])
  const sendText = (text: string) => {
    const a = composeAccount
    if (!a) return
    setDraft({
      accountId: a.id,
      to: '',
      cc: '',
      subject: msg ? prefixedSubject(msg.subject, MT.forwardPrefix) : '',
      text: `${text}${signatureBlock(a)}`,
      quote: '',
      source: null,
    })
  }
  /** „Prześlij dalej mailem” z okna akcji: nowy mail z wybranymi plikami i cytatem oryginału. */
  const forwardFiles = (files: File[]) => {
    const a = composeAccount
    if (!a || !msg) return
    const body = cleanQuote(msg.text?.trim() || (msg.html ? htmlToPlain(msg.html) : ''))
    const head = [
      MT.forwardedHeader,
      `${MT.from}: ${msg.from ? addrFull(msg.from) : ''}`,
      `${MT.date}: ${longDate(msg.date)}`,
      `${MT.subject}: ${msg.subject}`,
      `${MT.to}: ${addrList(msg.to)}`,
    ].join('\n')
    setDraft({
      accountId: a.id,
      to: '',
      cc: '',
      subject: prefixedSubject(msg.subject, MT.forwardPrefix),
      text: signatureBlock(a),
      quote: `${head}\n\n${body}`,
      source: null,
      files,
    })
  }

  // Klawiatura: ↑/↓ (albo k/j) – poprzednia/następna wiadomość, Delete – usuń, R – odpowiedz,
  // A – odpowiedz wszystkim, F – przekaż dalej, N (albo C) – nowa wiadomość
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {})
  keyRef.current = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null
    if (draft || setupOpen || settingsOpen || e.ctrlKey || e.metaKey || e.altKey) return
    if (t && t.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]')) return
    const idx = shown.findIndex(x => x.id === selId)
    if (e.key === 'ArrowDown' || e.key === 'j') {
      const next = shown[idx + 1] ?? (idx < 0 ? shown[0] : undefined)
      if (next)
        (e.preventDefault(),
          openMessage(next),
          document.querySelector(`[data-mail-row="${CSS.escape(next.id)}"]`)?.scrollIntoView({ block: 'nearest' }))
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      const prev = idx > 0 ? shown[idx - 1] : undefined
      if (prev)
        (e.preventDefault(),
          openMessage(prev),
          document.querySelector(`[data-mail-row="${CSS.escape(prev.id)}"]`)?.scrollIntoView({ block: 'nearest' }))
    } else if (e.key === 'Delete' && selId && !readOnly) {
      e.preventDefault()
      removeById(selId)
    } else if ((e.key === 'r' || e.key === 'R') && msg) {
      e.preventDefault()
      startCompose('reply')
    } else if ((e.key === 'a' || e.key === 'A') && msg) {
      e.preventDefault()
      startCompose('replyAll')
    } else if ((e.key === 'f' || e.key === 'F') && msg) {
      e.preventDefault()
      startCompose('forward')
    } else if (['n', 'N', 'c', 'C'].includes(e.key) && composeAccounts.length && !isMisk) {
      e.preventDefault()
      startCompose('new')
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

  const misk = nav.ctx === ctx ? nav.misk : null
  const isMisk = accountId === MISK_INBOX_ID && !!misk && !!companyId

  const fPrefs = folderPrefs(accountId)
  const pane = prefs.pane
  const compact = prefs.density === 'compact'
  // Telefon i podgląd wyłączony: otwarta wiadomość zastępuje listę
  const showMsgOnly = !!(msg || msgBusy)
  const unreadInFolder = currentFolder?.unread ?? 0

  return {
    scope,
    priv,
    app,
    currentUser,
    mc,
    companyId,
    docCompanyId,
    title,
    msStart,
    loading,
    setLoading,
    miskReload,
    setMiskReload,
    loadError,
    setLoadError,
    presets,
    setPresets,
    microsoft,
    setMicrosoft,
    nav,
    ctx,
    accounts,
    accountId,
    folder,
    folders,
    setAccounts,
    setAccountId,
    setFolder,
    setFolders,
    selectAccount,
    sidebar,
    foldersInSidebar,
    items,
    setItems,
    page,
    setPage,
    hasMore,
    setHasMore,
    listBusy,
    setListBusy,
    listError,
    setListError,
    q,
    setQ,
    query,
    setQuery,
    selId,
    setSelId,
    selRef,
    msg,
    setMsg,
    msgBusy,
    setMsgBusy,
    showImages,
    setShowImages,
    setupOpen,
    setSetupOpen,
    settingsOpen,
    setSettingsOpen,
    draft,
    setDraft,
    protocol,
    setProtocol,
    protocolReplying,
    setProtocolReplying,
    prefs,
    updatePrefs,
    folderPrefs,
    updateFolders,
    resetPrefs,
    drag,
    setDrag,
    folderW,
    listW,
    listH,
    account,
    currentFolder,
    loadAccounts,
    loadFolders,
    foldersRef,
    loadList,
    fetchMessage,
    shown,
    prefetchAfter,
    openMessage,
    setFlagsFor,
    setFlags,
    removeById,
    removeMessage,
    signatureBlock,
    startCompose,
    readOnly,
    composeAccounts,
    attUrl,
    attActions,
    openProtocol,
    miskaCmd,
    miskaDraft,
    textSel,
    setTextSel,
    calSource,
    setCalSource,
    openCalendar,
    sendText,
    forwardFiles,
    keyRef,
    visibleAttachments,
    misk,
    isMisk,
    fPrefs,
    pane,
    compact,
    showMsgOnly,
    unreadInFolder,
  }
}

export type MailAppState = ReturnType<typeof useMailApp>
