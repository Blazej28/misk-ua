'use client'

import { matchesSearch } from '@/lib/search-text'
import { useMemo, useState, type DragEvent } from 'react'
import {
  Archive,
  Eye,
  EyeOff,
  FolderOpen,
  GripVertical,
  Inbox,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Search,
  Send,
  ShieldAlert,
  Star,
  Trash2,
} from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { MT } from '@/lib/mail/texts'
import type { FolderRole, MailFolder } from '@/lib/mail/types'
import type { MailFolderPrefs } from '@/lib/mail/prefs'
import { compactCount, IconAction } from './mail-ui'

const ROLE_ICON: Record<FolderRole, typeof Inbox> = {
  inbox: Inbox,
  sent: Send,
  drafts: Pencil,
  trash: Trash2,
  junk: ShieldAlert,
  archive: Archive,
}
const ROLE_ORDER: FolderRole[] = ['inbox', 'drafts', 'sent', 'archive', 'junk', 'trash']
const DRAG = 'text/x-misk-folder'

const iconOf = (f: MailFolder) => (f.role ? ROLE_ICON[f.role] : FolderOpen)
/** Liczba nieprzeczytanych ma sens poza Wysłanymi, Koszem i Kopiami roboczymi (tam to liczba wszystkich). */
const countOf = (f: MailFolder) => (f.role === 'sent' || f.role === 'trash' ? 0 : (f.unread ?? 0))

export function FolderPane({
  folders,
  current,
  onSelect,
  prefs,
  onChange,
  collapsed,
  onCollapsedChange,
  variant = 'pane',
}: {
  folders: MailFolder[]
  current: string | null
  onSelect: (id: string) => void
  prefs: MailFolderPrefs
  onChange: (fn: (p: MailFolderPrefs) => MailFolderPrefs) => void
  collapsed: boolean
  onCollapsedChange?: (v: boolean) => void
  /** 'sidebar' = drzewko w lewym menu aplikacji (ciemne tło, bez ramki i zwijania) */
  variant?: 'pane' | 'sidebar'
}) {
  const side = variant === 'sidebar'
  const [dragging, setDragging] = useState(false)
  const [filter, setFilter] = useState('')
  const [showHidden, setShowHidden] = useState(false)
  const [dropAt, setDropAt] = useState<string | null>(null)

  const byId = useMemo(() => new Map(folders.map(f => [f.id, f])), [folders])
  const fav = prefs.fav.map(id => byId.get(id)).filter((f): f is MailFolder => !!f)
  const favSet = new Set(fav.map(f => f.id))
  const hiddenSet = new Set(prefs.hidden)
  const system = ROLE_ORDER.flatMap(r => folders.filter(f => f.role === r)).filter(f => !favSet.has(f.id))
  const q = filter.trim()
  // bez rozróżniania ogonków i wielkości liter („wyslane” = „Wysłane”)
  const custom = folders.filter(f => !f.role && !favSet.has(f.id)).filter(f => !q || matchesSearch(f.name, q))
  const visibleCustom = custom.filter(f => showHidden || !hiddenSet.has(f.id))
  const hiddenCount = custom.filter(f => hiddenSet.has(f.id)).length

  const toggleFav = (id: string) =>
    onChange(p =>
      p.fav.includes(id)
        ? { ...p, fav: p.fav.filter(x => x !== id) }
        : { ...p, fav: [...p.fav, id], hidden: p.hidden.filter(x => x !== id) },
    )
  const toggleHidden = (id: string) =>
    onChange(p =>
      p.hidden.includes(id)
        ? { ...p, hidden: p.hidden.filter(x => x !== id) }
        : { ...p, hidden: [...p.hidden, id], fav: p.fav.filter(x => x !== id) },
    )
  /** Upuszczenie folderu w Ulubionych: przed wskazanym folderem albo na koniec. */
  const dropInFav = (e: DragEvent, beforeId: string | null) => {
    e.preventDefault()
    e.stopPropagation()
    const id = e.dataTransfer.getData(DRAG)
    setDropAt(null)
    if (!id || id === beforeId || !byId.has(id)) return
    onChange(p => {
      const list = p.fav.filter(x => x !== id)
      const at = beforeId ? list.indexOf(beforeId) : -1
      list.splice(at < 0 ? list.length : at, 0, id)
      return { fav: list, hidden: p.hidden.filter(x => x !== id) }
    })
  }

  if (collapsed && !side) {
    const rail = [...fav, ...system]
    return (
      <nav className="hidden w-14 shrink-0 flex-col items-center gap-1 overflow-y-auto rounded-2xl border bg-card/80 py-2 shadow-sm md:flex">
        <IconAction label={MT.layoutExpandFolders} onClick={() => onCollapsedChange?.(false)}>
          <PanelLeftOpen className="h-4 w-4" />
        </IconAction>
        <div className="my-1 h-px w-8 bg-border" />
        {rail.map(f => {
          const Icon = iconOf(f)
          const n = countOf(f)
          return (
            <Tooltip key={f.id}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => onSelect(f.id)}
                  className={`relative inline-flex h-10 w-10 items-center justify-center rounded-xl transition ${f.id === current ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground'}`}
                >
                  <Icon className="h-[18px] w-[18px]" />
                  {n > 0 && (
                    <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-primary ring-2 ring-card" />
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">
                {f.name}
                {n > 0 ? ` · ${n.toLocaleString()}` : ''}
              </TooltipContent>
            </Tooltip>
          )
        })}
      </nav>
    )
  }

  const row = (f: MailFolder, opts: { inFav?: boolean; dim?: boolean } = {}) => {
    const Icon = iconOf(f)
    const n = countOf(f)
    const active = f.id === current
    return (
      <div
        key={f.id}
        data-context-row
        draggable
        onDragStart={e => {
          e.dataTransfer.setData(DRAG, f.id)
          e.dataTransfer.effectAllowed = 'move'
          setDragging(true)
        }}
        onDragEnd={() => (setDropAt(null), setDragging(false))}
        onDragOver={opts.inFav ? e => (e.preventDefault(), setDropAt(f.id)) : undefined}
        onDrop={opts.inFav ? e => dropInFav(e, f.id) : undefined}
        className={`group/frow relative flex items-center rounded-xl transition ${opts.inFav && dropAt === f.id ? `before:absolute before:inset-x-2 before:-top-px before:h-0.5 before:rounded ${side ? 'before:bg-white/70' : 'before:bg-primary'}` : ''}`}
      >
        <button
          type="button"
          onClick={() => onSelect(f.id)}
          data-active={active ? 'true' : undefined}
          className={
            side
              ? `nav-subitem flex h-8 min-w-0 flex-1 items-center gap-2 rounded-[0.55rem] px-2 text-left ${opts.dim ? 'opacity-50' : ''}`
              : `flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2.5 py-[7px] text-left text-[13.5px] transition ${
                  active
                    ? 'bg-primary/12 font-semibold text-primary'
                    : `${opts.dim ? 'text-muted-foreground' : 'text-foreground/80'} hover:bg-foreground/[0.05] hover:text-foreground`
                }`
          }
        >
          {opts.inFav ? (
            <GripVertical
              className={`-ml-1 h-3.5 w-3.5 shrink-0 cursor-grab opacity-0 group-hover/frow:opacity-100 ${side ? '' : 'text-muted-foreground/40'}`}
            />
          ) : null}
          <Icon className={`h-4 w-4 shrink-0 ${active || side ? '' : 'text-muted-foreground'}`} />
          <span className="flex-1 truncate">{f.name}</span>
          {n > 0 && (
            <span
              title={n.toLocaleString()}
              className={`shrink-0 tabular-nums transition group-hover/frow:opacity-0 ${
                f.role === 'inbox'
                  ? `rounded-full px-2 py-px text-[11px] font-semibold ${side ? 'bg-[var(--sidebar-primary)] text-[var(--sidebar-primary-foreground)]' : 'bg-primary text-primary-foreground'}`
                  : `text-[11.5px] font-medium ${side ? 'opacity-60' : 'text-muted-foreground'}`
              }`}
            >
              {compactCount(n)}
            </span>
          )}
        </button>
        <div className="pointer-events-none absolute right-1 flex gap-0.5 opacity-0 transition group-hover/frow:pointer-events-auto group-hover/frow:opacity-100">
          <button
            type="button"
            title={opts.inFav ? MT.folderUnfav : MT.folderFav}
            onClick={() => toggleFav(f.id)}
            className={`inline-flex h-6 w-6 items-center justify-center rounded-md shadow-sm hover:text-amber-500 ${side ? 'bg-[oklch(0.25_0.03_262)] text-white/70' : 'bg-card text-muted-foreground'}`}
          >
            <Star className={`h-3.5 w-3.5 ${opts.inFav ? 'fill-amber-400 text-amber-700 dark:text-amber-400' : ''}`} />
          </button>
          {!f.role && !opts.inFav && (
            <button
              type="button"
              title={opts.dim ? MT.folderUnhide : MT.folderHide}
              onClick={() => toggleHidden(f.id)}
              className={`inline-flex h-6 w-6 items-center justify-center rounded-md shadow-sm ${side ? 'bg-[oklch(0.25_0.03_262)] text-white/70 hover:text-white' : 'bg-card text-muted-foreground hover:text-foreground'}`}
            >
              {opts.dim ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            </button>
          )}
        </div>
      </div>
    )
  }

  const heading = (t: string) => (
    <div
      className={`px-2.5 pb-1 pt-3 text-[10.5px] font-semibold uppercase tracking-[0.14em] ${side ? 'pt-2 text-white/55' : 'text-muted-foreground'}`}
    >
      {t}
    </div>
  )

  if (side) {
    // Lewe menu: Ulubione tylko gdy są (albo w trakcie przeciągania), potem foldery skrzynki i własne
    const showFav = fav.length > 0 || dragging
    return (
      <div className="flex flex-col gap-px">
        {showFav && (
          <div
            onDragOver={e => (e.preventDefault(), setDropAt(cur => cur ?? '__end'))}
            onDragLeave={() => setDropAt(null)}
            onDrop={e => (dropInFav(e, null), setDragging(false))}
            className={`mb-1 rounded-lg pb-1 transition ${dropAt ? 'bg-white/[0.05] outline-dashed outline-1 -outline-offset-1 outline-white/30' : ''}`}
          >
            {heading(MT.favorites)}
            {fav.length ? (
              fav.map(f => row(f, { inFav: true }))
            ) : (
              <p className="px-2.5 pb-1 text-[11px] leading-snug text-white/55">{MT.favoritesHint}</p>
            )}
          </div>
        )}
        {system.map(f => row(f))}
        {(custom.length > 0 || q) && (
          <>
            {heading(MT.folders)}
            {folders.filter(f => !f.role).length > 10 && (
              <input
                value={filter}
                onChange={e => setFilter(e.target.value)}
                placeholder={MT.folderFilter}
                className="mx-1 mb-1 h-7 rounded-md border-0 bg-white/[0.07] px-2 text-[12px] text-white outline-none placeholder:text-white/40 focus:ring-1 focus:ring-white/30"
              />
            )}
            {visibleCustom.map(f => row(f, { dim: hiddenSet.has(f.id) }))}
            {hiddenCount > 0 && (
              <button
                type="button"
                onClick={() => setShowHidden(v => !v)}
                className="mt-0.5 rounded-md px-2.5 py-1 text-left text-[11.5px] text-white/55 hover:bg-white/[0.06] hover:text-white/80"
              >
                {showHidden ? MT.folderHideHidden : MT.folderShowHidden(hiddenCount)}
              </button>
            )}
          </>
        )}
      </div>
    )
  }

  return (
    <nav className="flex h-full min-h-0 flex-col rounded-2xl border bg-card/80 shadow-sm">
      <div className="flex items-center gap-1 px-2 pt-2">
        <span className="flex-1 px-1 text-[13px] font-semibold">{MT.folders}</span>
        <IconAction label={MT.layoutCollapseFolders} onClick={() => onCollapsedChange?.(true)}>
          <PanelLeftClose className="h-4 w-4" />
        </IconAction>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2 pt-1">
        <div
          onDragOver={e => (e.preventDefault(), setDropAt(cur => cur ?? '__end'))}
          onDragLeave={() => setDropAt(null)}
          onDrop={e => dropInFav(e, null)}
          className={`rounded-xl transition ${dropAt ? 'bg-primary/[0.04] outline-dashed outline-1 -outline-offset-1 outline-primary/40' : ''}`}
        >
          {heading(MT.favorites)}
          {fav.length ? (
            fav.map(f => row(f, { inFav: true }))
          ) : (
            <p className="px-2.5 pb-2 text-[11.5px] leading-snug text-muted-foreground">{MT.favoritesHint}</p>
          )}
        </div>
        {heading(MT.mailbox)}
        {system.map(f => row(f))}
        {(custom.length > 0 || q) && (
          <>
            {heading(MT.folders)}
            {folders.filter(f => !f.role).length > 10 && (
              <div className="relative mx-1 mb-1">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={filter}
                  onChange={e => setFilter(e.target.value)}
                  placeholder={MT.folderFilter}
                  className="h-8 w-full rounded-lg border-0 bg-foreground/[0.04] pl-7 pr-2 text-[12.5px] outline-none ring-primary/40 placeholder:text-muted-foreground/70 focus:ring-2"
                />
              </div>
            )}
            {visibleCustom.map(f => row(f, { dim: hiddenSet.has(f.id) }))}
            {hiddenCount > 0 && (
              <button
                type="button"
                onClick={() => setShowHidden(v => !v)}
                className="mt-1 w-full rounded-lg px-2.5 py-1.5 text-left text-[12px] text-muted-foreground hover:bg-foreground/[0.05]"
              >
                {showHidden ? MT.folderHideHidden : MT.folderShowHidden(hiddenCount)}
              </button>
            )}
          </>
        )}
      </div>
    </nav>
  )
}
