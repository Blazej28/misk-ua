'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { Loader2, Lock, MessageSquare, Send, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { CommentTarget, CommentVisibility } from '@/lib/comments/core'
import type { CommentTagDef } from '@/lib/comments/tags'
import { InfoTip } from '@/components/personal/info-tip'

interface Comment {
  id: string
  visibility: CommentVisibility
  body: string
  tag?: string | null
  author_name: string | null
  created_at: string
  mine: boolean
}

/**
 * Komentarze przy fakturze / dokumencie / operacji bankowej: zakładki „Z klientem” i „Wewnętrzne” (tylko biuro rachunkowe).
 * compact = bez karty (np. w oknie podglądu dokumentu); bare = sama treść (w oknie dialogowym).
 * tags = gotowe typy opisu (np. „Zwrot”) do wyboru jednym kliknięciem; tagLabel = nazwa grupy typów.
 */
export function RecordComments({
  type,
  id,
  compact,
  bare,
  onChange,
  tags,
  tagLabel,
}: {
  type: CommentTarget
  id: string
  compact?: boolean
  bare?: boolean
  onChange?: () => void
  tags?: CommentTagDef[]
  tagLabel?: string
}) {
  const [tag, setTag] = useState<string | null>(null)
  const [comments, setComments] = useState<Comment[]>([])
  const [canInternal, setCanInternal] = useState(false)
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<CommentVisibility>('client')
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/comments?type=${type}&id=${id}`)
      const json = await res.json().catch(() => ({}))
      if (res.ok) {
        setComments(json.comments ?? [])
        setCanInternal(!!json.can_internal)
      }
    } finally {
      setLoading(false)
    }
  }, [type, id])

  useEffect(() => {
    setLoading(true)
    load()
  }, [load])

  const add = async () => {
    if (!text.trim() && !tag) return
    setSaving(true)
    try {
      const res = await fetch('/api/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, id, visibility: tab, body: text, ...(tag ? { tag } : {}) }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Nie udało się dodać komentarza')
      setComments(c => [...c, json.comment])
      setText('')
      setTag(null)
      onChange?.()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const remove = async (cid: string) => {
    const res = await fetch(`/api/comments/${cid}`, { method: 'DELETE' })
    if (!res.ok) {
      toast.error((await res.json().catch(() => ({}))).error || 'Nie udało się usunąć')
      return
    }
    setComments(c => c.filter(x => x.id !== cid))
    onChange?.()
  }

  const shown = comments.filter(c => c.visibility === tab)
  const count = (v: CommentVisibility) => comments.filter(c => c.visibility === v).length

  const inner = (
    <div className="space-y-3">
      {canInternal && (
        <Tabs value={tab} onValueChange={v => setTab(v as CommentVisibility)}>
          <TabsList>
            <TabsTrigger value="client">Z klientem ({count('client')})</TabsTrigger>
            <TabsTrigger value="internal">
              <Lock className="mr-1 h-3 w-3" /> Wewnętrzne ({count('internal')})
            </TabsTrigger>
          </TabsList>
        </Tabs>
      )}
      {tab === 'internal' && (
        <p className="text-xs text-muted-foreground">
          Widzi tylko biuro rachunkowe (księgowe). Klient tych komentarzy nie widzi.
        </p>
      )}
      {loading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
        </p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">Brak komentarzy.</p>
      ) : (
        <ul className="space-y-2">
          {shown.map(c => (
            <li
              key={c.id}
              className={`rounded-lg border p-2.5 text-sm ${c.visibility === 'internal' ? 'border-amber-300 bg-amber-50 dark:border-amber-500/30 dark:bg-amber-500/10' : 'bg-muted/30'}`}
            >
              <div className="mb-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  <span className="font-medium text-foreground">{c.author_name || 'Użytkownik'}</span> ·{' '}
                  {new Date(c.created_at).toLocaleString(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short' })}
                </span>
                {c.mine && (
                  <button
                    type="button"
                    title="Usuń komentarz"
                    className="hover:text-destructive"
                    onClick={() => remove(c.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              {c.tag && tags?.some(t => t.value === c.tag) && (
                <span className="mb-1 mr-1.5 inline-block rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                  {tags.find(t => t.value === c.tag)!.label}
                </span>
              )}
              {!(c.tag && tags?.find(t => t.value === c.tag)?.label === c.body) && (
                <p className="whitespace-pre-wrap break-words">{c.body}</p>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-2">
        {tags && tags.length > 0 && (
          <div className="space-y-1.5">
            {tagLabel && <p className="text-xs font-medium text-muted-foreground">{tagLabel}</p>}
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={tagLabel}>
              {tags.map(t => (
                <button
                  key={t.value}
                  type="button"
                  aria-pressed={tag === t.value}
                  onClick={() => setTag(v => (v === t.value ? null : t.value))}
                  className={`h-7 rounded-full border px-2.5 text-xs ${tag === t.value ? 'border-primary bg-primary text-primary-foreground' : 'border-input text-muted-foreground hover:text-foreground'}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        )}
        <Textarea
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={
            tab === 'internal'
              ? 'Komentarz wewnętrzny (klient go nie zobaczy)…'
              : (tag && tags?.find(t => t.value === tag)?.hint) || 'Napisz komentarz…'
          }
          rows={2}
          onKeyDown={e => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) add()
          }}
        />
        <div className="flex justify-end">
          <Button size="sm" onClick={add} disabled={saving || (!text.trim() && !tag)}>
            {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />}
            Dodaj komentarz
          </Button>
        </div>
      </div>
    </div>
  )

  if (bare) return inner
  if (compact)
    return (
      <div className="rounded-lg border p-3">
        <p className="mb-2 flex items-center gap-1.5 text-sm font-medium">
          <MessageSquare className="h-4 w-4" /> Komentarze
        </p>
        {inner}
      </div>
    )
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <MessageSquare className="h-4 w-4" /> Komentarze
          <InfoTip icon="help" label="Co tu widać?">
            Pytania i uwagi do tej pozycji{canInternal ? ': z klientem albo wewnętrzne biura' : ' dla księgowej'}.
          </InfoTip>
        </CardTitle>
      </CardHeader>
      <CardContent>{inner}</CardContent>
    </Card>
  )
}
