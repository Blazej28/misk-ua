'use client'

import { useEffect, useState } from 'react'
import { CalendarClock, FileText, Loader2, Pencil, Save, Sparkles, Trash2, Undo2, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { slotsText, type FreeSlot, type MailTemplate, type StoredTemplate } from '@/lib/mail/compose-core'
import type { AiDraftMode } from '@/lib/mail/ai-draft'
import { MAIL_LOCALE, MT } from '@/lib/mail/texts'
import { MicButton, useDictation } from '@/components/si-msk/miska-voice'

const toolBtn =
  'inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-[13px] text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground disabled:opacity-40'

function Tip({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

// ---------- Szablony (w bazie: prywatne osoby albo firmowe, GET/POST/DELETE /api/poczta/szablony) ----------

/** Szablony zapisane wcześniej tylko w przeglądarce (do 17.12.2026) – raz przenosimy je do bazy. */
const legacyKey = (userKey: string) => `mail-templates-v1-${userKey}`

async function migrateLegacy(userKey: string) {
  let list: MailTemplate[] = []
  try {
    const v = JSON.parse(localStorage.getItem(legacyKey(userKey)) ?? '[]')
    list = Array.isArray(v) ? v.filter(t => t && typeof t.text === 'string') : []
  } catch {
    return
  }
  if (!list.length) return
  for (const t of [...list].reverse())
    await fetch('/api/poczta/szablony', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: t.name, subject: t.subject, text: t.text }),
    }).catch(() => undefined)
  try {
    localStorage.removeItem(legacyKey(userKey))
  } catch {
    /* pomijamy */
  }
}

/** Gotowe szablony na start (raz dopisywane do prywatnych szablonów osoby, potem zwykłe – można je zmienić lub usunąć). */
const starterKey = (userKey: string) => `mail-templates-starter-${userKey}`

async function addStarters(userKey: string): Promise<boolean> {
  try {
    if (localStorage.getItem(starterKey(userKey))) return false
    localStorage.setItem(starterKey(userKey), '1')
  } catch {
    return false
  }
  for (const t of [...MT.tplStarters].reverse())
    await fetch('/api/poczta/szablony', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: t.name, subject: t.subject, text: t.text }),
    }).catch(() => undefined)
  return true
}

export function TemplatesMenu({
  userKey,
  companyId,
  subject,
  text,
  onApply,
}: {
  userKey: string
  /** firma (szablony firmowe); null = poczta prywatna – tylko własne */
  companyId: string | null
  subject: string
  text: string
  onApply: (t: MailTemplate) => void
}) {
  const [list, setList] = useState<StoredTemplate[] | null>(null)
  const [open, setOpen] = useState(false)
  /** ostatnio wstawiony szablon – „Zapisz zmiany w szablonie” nadpisuje go poprawioną treścią */
  const [editing, setEditing] = useState<StoredTemplate | null>(null)
  const load = async () => {
    await migrateLegacy(userKey)
    const qs = companyId ? `?companyId=${encodeURIComponent(companyId)}` : ''
    const get = () =>
      fetch(`/api/poczta/szablony${qs}`, { cache: 'no-store' })
        .then(r => (r.ok ? r.json() : null))
        .catch(() => null)
    let j = await get()
    if (j && !(j.templates ?? []).some((t: StoredTemplate) => t.canDelete) && (await addStarters(userKey)))
      j = await get()
    setList((j?.templates ?? []) as StoredTemplate[])
  }
  useEffect(() => {
    if (open) load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, companyId, userKey])
  const save = async (shared: boolean, name?: string) => {
    const r = await fetch('/api/poczta/szablony', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, subject, text, shared, companyId }),
    })
    const j = (await r.json().catch(() => ({}))) as { template?: StoredTemplate; error?: string }
    if (!r.ok || !j.template) return toast.error(j.error || MT.errGeneric)
    toast.success(MT.cwTemplateSaved(j.template.name))
    setList(l => [j.template!, ...(l ?? []).filter(x => x.id !== j.template!.id && x.name !== j.template!.name)])
    if (name) setEditing(j.template)
  }
  const del = async (id: string) => {
    const r = await fetch(`/api/poczta/szablony?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
    const j = (await r.json().catch(() => ({}))) as { error?: string }
    if (!r.ok) return toast.error(j.error || MT.errGeneric)
    setList(l => (l ?? []).filter(x => x.id !== id))
    if (editing?.id === id) setEditing(null)
  }
  const canSave = !!text.trim()
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <Tip label={MT.cwTemplates}>
        <DropdownMenuTrigger asChild>
          <button type="button" className={toolBtn} aria-label={MT.cwTemplates}>
            <FileText className="h-4 w-4" />
            <span className="hidden lg:inline">{MT.cwTemplates}</span>
          </button>
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent align="start" side="top" className="w-80">
        <DropdownMenuLabel>{MT.cwTemplates}</DropdownMenuLabel>
        {list === null ? (
          <div className="flex justify-center py-3">
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          </div>
        ) : (
          list.length === 0 && <p className="px-2 pb-2 text-xs text-muted-foreground">{MT.cwTemplatesEmpty}</p>
        )}
        <div className="max-h-64 overflow-y-auto">
          {(list ?? []).map(t => (
            <DropdownMenuItem
              key={t.id}
              className="group items-start gap-2 py-2"
              onClick={() => {
                onApply(t)
                setEditing(t.canDelete ? t : null)
              }}
            >
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-[13px] font-medium">{t.name}</span>
                  {t.shared && (
                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-primary/10 px-1.5 text-[10.5px] text-primary">
                      <Users className="h-2.5 w-2.5" />
                      {MT.cwTemplateShared}
                    </span>
                  )}
                </span>
                <span className="line-clamp-2 text-[11.5px] text-muted-foreground">{t.text}</span>
              </span>
              {t.canDelete && (
                <button
                  type="button"
                  aria-label={MT.cwTemplateDelete}
                  title={MT.cwTemplateDelete}
                  className="rounded p-1 text-muted-foreground opacity-0 hover:bg-foreground/10 hover:text-destructive group-hover:opacity-100"
                  onClick={e => {
                    e.stopPropagation()
                    e.preventDefault()
                    del(t.id)
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </DropdownMenuItem>
          ))}
        </div>
        <DropdownMenuSeparator />
        {editing && (
          <DropdownMenuItem disabled={!canSave} onClick={() => save(editing.shared, editing.name)}>
            <Pencil className="mr-2 h-4 w-4" />
            <span className="truncate">{MT.cwTemplateUpdate(editing.name)}</span>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem disabled={!canSave} onClick={() => save(false)}>
          <Save className="mr-2 h-4 w-4" />
          {MT.cwTemplateSave}
        </DropdownMenuItem>
        {companyId && (
          <DropdownMenuItem disabled={!canSave} onClick={() => save(true)}>
            <Users className="mr-2 h-4 w-4" />
            {MT.cwTemplateSaveShared}
          </DropdownMenuItem>
        )}
        <p className="px-2 pb-1.5 pt-1 text-[11px] leading-snug text-muted-foreground">{MT.cwTemplatesHint}</p>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// ---------- „Napisz z MiSKą” ----------

const QUICK: { mode: AiDraftMode; label: string }[] = [
  { mode: 'improve', label: MT.cwAiImprove },
  { mode: 'shorter', label: MT.cwAiShorter },
  { mode: 'formal', label: MT.cwAiFormal },
  { mode: 'friendly', label: MT.cwAiFriendly },
  { mode: 'english', label: MT.cwAiEnglish },
]

export function AiMenu({
  companyId,
  subject,
  text,
  quote,
  to,
  onResult,
  canUndo,
  onUndo,
}: {
  companyId: string | null
  subject: string
  /** treść bez stopki */
  text: string
  quote: string
  to: string
  onResult: (r: { subject?: string; text: string }) => void
  canUndo: boolean
  onUndo: () => void
}) {
  const [open, setOpen] = useState(false)
  const [instruction, setInstruction] = useState('')
  const [busy, setBusy] = useState<AiDraftMode | null>(null)
  const hasText = !!text.trim()
  // polecenie głosem: po skończeniu mówienia MiSKa od razu pisze (jak w czacie z MiSKą)
  const dictation = useDictation({
    getText: () => instruction,
    setText: setInstruction,
    onDone: t => {
      if (t.trim()) void run('write', t)
    },
    manualStop: true,
  })
  const run = async (mode: AiDraftMode, preset?: string) => {
    setBusy(mode)
    try {
      const r = await fetch('/api/poczta/ai-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, instruction: preset ?? instruction, subject, text, quote, to, companyId }),
      })
      const j = (await r.json().catch(() => ({}))) as { text?: string; subject?: string; error?: string }
      if (!r.ok || !j.text) throw new Error(j.error || MT.aiFailed)
      onResult({ text: j.text, subject: j.subject })
      setInstruction('')
      setOpen(false)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  return (
    <Popover
      open={open}
      onOpenChange={o => {
        if (!o) dictation.stop()
        setOpen(o)
      }}
    >
      <Tip label={MT.cwAi}>
        <PopoverTrigger asChild>
          <button type="button" className={`${toolBtn} text-primary hover:text-primary`} aria-label={MT.cwAi}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            <span className="hidden sm:inline">{MT.cwAi}</span>
          </button>
        </PopoverTrigger>
      </Tip>
      <PopoverContent side="top" align="start" className="w-[min(420px,calc(100vw-2rem))] space-y-2.5 p-3">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Sparkles className="h-4 w-4 text-primary" />
          {MT.cwAi}
        </div>
        <textarea
          value={instruction}
          onChange={e => setInstruction(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && instruction.trim()) {
              e.preventDefault()
              run('write')
            }
          }}
          rows={3}
          autoFocus
          placeholder={dictation.listening ? MT.cwAiListening : MT.cwAiPlaceholder}
          className="w-full resize-none rounded-lg border bg-background px-2.5 py-2 text-sm outline-none focus:border-primary/50"
        />
        <div className="flex items-center gap-2">
          {dictation.supported && (
            <MicButton
              listening={dictation.listening}
              onClick={dictation.toggle}
              disabled={!!busy}
              label={MT.cwAiMic}
              activeLabel={MT.cwAiMicActive}
              className="h-8 w-8 rounded-lg"
            />
          )}
          <Button
            size="sm"
            className="rounded-lg"
            disabled={!instruction.trim() || !!busy}
            onClick={() => run('write')}
          >
            {busy === 'write' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            {busy === 'write' ? MT.cwAiWorking : MT.cwAiWrite}
          </Button>
          {canUndo && (
            <Button size="sm" variant="ghost" className="rounded-lg" onClick={onUndo}>
              <Undo2 className="mr-1.5 h-4 w-4" />
              {MT.cwAiUndo}
            </Button>
          )}
        </div>
        {quote.trim() && (
          <div className="space-y-1.5 border-t pt-2.5">
            <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {MT.cwReplyIdeas}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {MT.cwReplyIdeasList.map(r => (
                <button
                  key={r.label}
                  type="button"
                  disabled={!!busy}
                  onClick={() => run('write', r.instruction)}
                  className="rounded-full bg-primary/10 px-2.5 py-1 text-xs text-primary transition hover:bg-primary/15 disabled:opacity-50"
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {hasText && (
          <div className="flex flex-wrap gap-1.5 border-t pt-2.5">
            {QUICK.map(q => (
              <button
                key={q.mode}
                type="button"
                disabled={!!busy}
                onClick={() => run(q.mode)}
                className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition hover:border-primary/40 hover:bg-primary/5 disabled:opacity-50"
              >
                {busy === q.mode && <Loader2 className="h-3 w-3 animate-spin" />}
                {q.label}
              </button>
            ))}
          </div>
        )}
        <p className="text-[11px] text-muted-foreground">{MT.cwAiHint}</p>
      </PopoverContent>
    </Popover>
  )
}

// ---------- „Wstaw wolne terminy” z Kalendarza Google ----------

export function SlotsMenu({ onInsert }: { onInsert: (text: string) => void }) {
  const [busy, setBusy] = useState(false)
  const insert = async (minutes: number) => {
    setBusy(true)
    try {
      const r = await fetch(`/api/kalendarz-google/wolne?minutes=${minutes}`, { cache: 'no-store' })
      const j = (await r.json().catch(() => ({}))) as { connected?: boolean; slots?: FreeSlot[]; error?: string }
      if (!r.ok) throw new Error(j.error || MT.errGeneric)
      if (!j.connected) return toast.info(MT.cwSlotsConnect)
      if (!j.slots?.length) return toast.info(MT.cwSlotsNone)
      onInsert(slotsText(j.slots, MAIL_LOCALE, MT.cwSlotsIntro, MT.cwSlotsOutro))
      toast.success(MT.cwSlotsInserted)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <DropdownMenu>
      <Tip label={MT.cwSlots}>
        <DropdownMenuTrigger asChild>
          <button type="button" className={toolBtn} aria-label={MT.cwSlots} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarClock className="h-4 w-4" />}
            <span className="hidden lg:inline">{MT.cwSlots}</span>
          </button>
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent align="start" side="top">
        <DropdownMenuLabel>{MT.cwSlotsLength}</DropdownMenuLabel>
        {[30, 60, 90].map(m => (
          <DropdownMenuItem key={m} onClick={() => insert(m)}>
            {MT.cwMinutes(m)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
