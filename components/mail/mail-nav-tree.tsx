'use client'

import { useEffect, useRef, useState, type ComponentType } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { ChevronRight, Plus } from 'lucide-react'
import {
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebarOptional,
} from '@/components/ui/sidebar'
import { useAppOptional } from '@/lib/context'
import { MT } from '@/lib/mail/texts'
import { accountUrl, mailApi, type MailAccountPublic, type MailFolder } from './mail-api'
import { FolderPane } from './mail-folders'
import { useMailPrefs } from './mail-prefs'
import { SenderAvatar } from './mail-ui'
import { requestMailConnect } from './mail-connect'
import { useMailCompany } from './mail-company'
import {
  MISK_INBOX_ID,
  ensureMailCtx,
  getMailNav,
  mailCtx,
  mailPath,
  setMailFolders,
  setMailNav,
  useMailNav,
  type MailScope,
} from './mail-nav-store'
import { MiskAvatar, loadMiskInbox } from './misk-inbox-panel'

const OPEN_KEY = 'misk-mail-nav-open'
const FOLDED_KEY = 'misk-mail-nav-folded'

/**
 * Pozycja „Poczta” w lewym menu z rozwijanym drzewkiem: skrzynki (gdy jest ich kilka) i ich foldery
 * z licznikami, ulubione (gwiazdka, przeciąganie), ukrywanie folderów. Kliknięcie folderu otwiera
 * go na stronie Poczty. variant 'sub' = pozycja wewnątrz rozwijanej grupy (panel biura).
 */
export function MailNavEntry({
  scope = 'company',
  title,
  icon: Icon,
  variant = 'item',
  badge,
}: {
  scope?: MailScope
  title: string
  icon: ComponentType<{ className?: string }>
  variant?: 'item' | 'sub'
  badge?: React.ReactNode
}) {
  const pathname = usePathname()
  const href = mailPath(scope)
  const onMail = pathname === href
  const [open, setOpen] = useState(false)
  useEffect(() => {
    try {
      if (window.localStorage.getItem(OPEN_KEY) === '1') setOpen(true)
    } catch {
      /* pomijamy */
    }
  }, [])
  useEffect(() => {
    if (onMail) setOpen(true)
  }, [onMail])
  const toggle = () =>
    setOpen(v => {
      try {
        window.localStorage.setItem(OPEN_KEY, v ? '0' : '1')
      } catch {
        /* pomijamy */
      }
      return !v
    })

  const chevron = <ChevronRight className={`h-4 w-4 transition-transform duration-200 ${open ? 'rotate-90' : ''}`} />

  if (variant === 'sub') {
    return (
      <SidebarMenuSubItem>
        <SidebarMenuSubButton asChild isActive={onMail} className="nav-subitem pr-8">
          <Link href={href}>
            <Icon className="h-4 w-4" />
            <span className="flex-1 truncate">{title}</span>
            {badge}
          </Link>
        </SidebarMenuSubButton>
        <button
          type="button"
          aria-label={title}
          aria-expanded={open}
          onClick={toggle}
          className="absolute right-1 top-1.5 inline-flex h-5 w-5 items-center justify-center rounded-md text-white/60 hover:bg-white/10 hover:text-white"
        >
          {chevron}
        </button>
        {open && (
          <div className="ml-3 border-l border-white/10 py-1 pl-2">
            <MailNavTree scope={scope} />
          </div>
        )}
      </SidebarMenuSubItem>
    )
  }

  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={onMail} className="nav-item pr-8">
        <Link href={href}>
          <Icon className="h-4 w-4" />
          <span className="flex-1 truncate">{title}</span>
          {badge}
        </Link>
      </SidebarMenuButton>
      <SidebarMenuAction
        aria-label={title}
        aria-expanded={open}
        onClick={toggle}
        className="top-2.5 text-white/60 hover:bg-white/10 hover:text-white"
      >
        {chevron}
      </SidebarMenuAction>
      {open && (
        <SidebarMenuSub className="nav-sub mr-0 pr-0 group-data-[collapsible=icon]:hidden">
          {/* lista <ul> może zawierać tylko <li> (axe list) */}
          <li className="min-w-0 list-none">
            <MailNavTree scope={scope} />
          </li>
        </SidebarMenuSub>
      )}
    </SidebarMenuItem>
  )
}

/** Drzewko skrzynek i folderów. Poza stroną Poczty samo wczytuje skrzynki i foldery wybranej. */
export function MailNavTree({ scope }: { scope: MailScope }) {
  const app = useAppOptional()
  // W Panelu księgowej skrzynki należą do firmy biura (jak na stronie Poczty)
  const mc = useMailCompany(scope)
  const companyId = mc.companyId
  const userId = app?.currentUser?.id ?? null
  const ctx = mailCtx(scope, companyId, userId)
  const nav = useMailNav(scope)
  const router = useRouter()
  const pathname = usePathname()
  const sidebar = useSidebarOptional()
  const href = mailPath(scope)
  const onMail = pathname === href
  const { folderPrefs, updateFolders } = useMailPrefs(userId)
  const [error, setError] = useState(false)
  // Zwinięte skrzynki (kliknięcie w wiersz wybranej skrzynki zwija/rozwija jej foldery)
  const [folded, setFolded] = useState<string[]>([])
  useEffect(() => {
    try {
      const v = JSON.parse(window.localStorage.getItem(FOLDED_KEY) ?? '[]')
      if (Array.isArray(v)) setFolded(v.filter(x => typeof x === 'string'))
    } catch {
      /* pomijamy */
    }
  }, [])
  const setFold = (id: string, fold: boolean) =>
    setFolded(prev => {
      const next = fold ? [...prev.filter(x => x !== id), id] : prev.filter(x => x !== id)
      try {
        window.localStorage.setItem(FOLDED_KEY, JSON.stringify(next))
      } catch {
        /* pomijamy */
      }
      return next
    })
  const busy = useRef<string | null>(null)

  const fresh = nav.ctx === ctx
  const accounts = fresh ? nav.accounts : null
  const accountId = fresh ? nav.accountId : null

  // Poza stroną Poczty (strona sama wczytuje dane): skrzynki raz na firmę
  useEffect(() => {
    if (!mc.ready || nav.live || (fresh && nav.accounts) || busy.current === `a:${ctx}`) return
    busy.current = `a:${ctx}`
    ensureMailCtx(scope, ctx)
    Promise.all([
      mailApi<{ accounts: MailAccountPublic[] }>(
        scope === 'private'
          ? '/api/poczta/accounts?scope=private'
          : `/api/poczta/accounts${companyId ? `?companyId=${encodeURIComponent(companyId)}` : ''}`,
      ),
      scope === 'company' ? loadMiskInbox(companyId) : Promise.resolve(null),
    ])
      .then(([r, misk]) => {
        if (getMailNav(scope).ctx !== ctx) return
        const ok = (id: string | null) =>
          !!id && (r.accounts.some(a => a.id === id) || (id === MISK_INBOX_ID && !!misk))
        setMailNav(scope, s => ({
          accounts: r.accounts,
          misk,
          accountId: ok(s.accountId) ? s.accountId : (r.accounts[0]?.id ?? (misk ? MISK_INBOX_ID : null)),
        }))
        setError(false)
      })
      .catch(() => setError(true))
      .finally(() => {
        busy.current = null
      })
  }, [mc.ready, nav.live, fresh, nav.accounts, ctx, scope, companyId])

  // …i foldery wybranej skrzynki, jeśli ich jeszcze nie ma
  useEffect(() => {
    if (
      nav.live ||
      !fresh ||
      !accountId ||
      accountId === MISK_INBOX_ID ||
      nav.folders[accountId] ||
      busy.current === `f:${accountId}`
    )
      return
    busy.current = `f:${accountId}`
    mailApi<{ folders: MailFolder[] }>(accountUrl(accountId, '/folders'))
      .then(r => {
        if (getMailNav(scope).ctx === ctx) setMailFolders(scope, accountId, r.folders)
      })
      .catch(() => setMailFolders(scope, accountId, []))
      .finally(() => {
        busy.current = null
      })
  }, [nav.live, fresh, accountId, nav.folders, ctx, scope])

  const go = (acc: string, folder: string | null) => {
    setMailNav(scope, { accountId: acc, folder })
    if (sidebar?.isMobile) sidebar.setOpenMobile(false)
    if (!onMail) router.push(href)
  }

  if (error) return null
  if (!accounts) {
    return (
      <div className="space-y-1.5 px-2 py-1">
        {[0, 1, 2].map(k => (
          <div key={k} className="h-3 animate-pulse rounded bg-white/[0.08]" style={{ width: `${70 - k * 12}%` }} />
        ))}
      </div>
    )
  }
  const misk = fresh ? nav.misk : null
  const miskRow = misk && (
    <button
      type="button"
      onClick={() => go(MISK_INBOX_ID, null)}
      title={misk.address}
      data-active={accountId === MISK_INBOX_ID && onMail ? 'true' : undefined}
      className="nav-subitem flex h-9 w-full min-w-0 items-center gap-2 rounded-[0.55rem] px-1.5 text-left"
    >
      <MiskAvatar size={22} />
      <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold">{MT.miskName}</span>
      {misk.open > 0 && (
        <span className="shrink-0 rounded-full bg-red-500 px-1.5 text-[10px] font-semibold leading-4 text-white">
          {misk.open}
        </span>
      )}
    </button>
  )
  if (!accounts.length) {
    if (misk) {
      return (
        <div className="flex flex-col gap-0.5">
          {miskRow}
          <Link
            href={`${href}?podlacz=1`}
            onClick={e => {
              if (onMail) {
                e.preventDefault()
                requestMailConnect()
              }
              sidebar?.setOpenMobile?.(false)
            }}
            className="nav-subitem flex h-8 items-center gap-2 rounded-[0.55rem] px-2 text-[12.5px]"
          >
            <Plus className="h-4 w-4" />
            {MT.addAccount}
          </Link>
        </div>
      )
    }
    return (
      <Link
        href={`${href}?podlacz=1`}
        onClick={e => {
          if (onMail) {
            e.preventDefault()
            requestMailConnect()
          }
          sidebar?.setOpenMobile?.(false)
        }}
        className="nav-subitem flex h-8 items-center gap-2 rounded-[0.55rem] px-2 text-[12.5px]"
      >
        <Plus className="h-4 w-4" />
        {MT.addAccount}
      </Link>
    )
  }

  const folderList = (acc: string) => {
    const list = nav.folders[acc]
    if (!list) {
      return <div className="mx-2 my-1.5 h-3 w-2/3 animate-pulse rounded bg-white/[0.08]" />
    }
    return (
      <FolderPane
        variant="sidebar"
        folders={list}
        current={onMail && acc === accountId ? nav.folder : null}
        onSelect={id => go(acc, id)}
        prefs={folderPrefs(acc)}
        onChange={fn => updateFolders(acc, fn)}
        collapsed={false}
      />
    )
  }

  if (accounts.length === 1 && !misk) return folderList(accounts[0].id)

  return (
    <div className="flex flex-col gap-0.5">
      {miskRow}
      {accounts.map(a => {
        const sel = a.id === accountId
        const isOpen = sel && !folded.includes(a.id)
        return (
          <div key={a.id}>
            <button
              type="button"
              onClick={() => {
                if (sel) {
                  // Ponowne kliknięcie wybranej skrzynki: zwiń / rozwiń foldery
                  setFold(a.id, isOpen)
                  if (!isOpen && !onMail) go(a.id, nav.folder)
                  return
                }
                setFold(a.id, false)
                go(a.id, null)
              }}
              title={a.email}
              aria-expanded={isOpen}
              data-active={sel && onMail ? 'true' : undefined}
              className="nav-subitem flex h-9 w-full min-w-0 items-center gap-2 rounded-[0.55rem] px-1.5 text-left"
            >
              <SenderAvatar addr={{ name: a.label || a.sender_name || '', address: a.email }} size={22} />
              <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold">{a.label || a.email}</span>
              <ChevronRight className={`h-3.5 w-3.5 shrink-0 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
            </button>
            {isOpen && <div className="pl-2">{folderList(a.id)}</div>}
          </div>
        )
      })}
    </div>
  )
}
