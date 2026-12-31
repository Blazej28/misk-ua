'use client'

import { Suspense, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { AudioLines, Loader2, Lock, MessageCircle, Send, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { useApp } from '@/lib/context'
import { formatDateTime } from '@/lib/utils'

interface VoiceItem {
  id: string
  source: 'whatsapp' | 'panel'
  created_at: string
  transcript: string | null
  status: 'transcribed' | 'failed' | 'awaiting_confirmation' | 'confirmed' | 'cancelled'
  intent: string | null
  findings: { label: string; value: string }[]
  forwarded_at: string | null
  has_audio: boolean
  expires_at: string
  mine: boolean
  author: string | null
}

const STATUS: Record<VoiceItem['status'], string | null> = {
  transcribed: null,
  failed: 'Не вдалося розшифрувати',
  awaiting_confirmation: 'Очікує підтвердження',
  confirmed: 'Підтверджено',
  cancelled: 'Скасовано',
}

/**
 * Wiadomości głosowe: nagrania wysłane MiSCe przez WhatsApp i w aplikacji. Autor widzi swoje nagrania,
 * księgowa (oraz właściciel i administrator firmy) – nagrania przekazane jej przez klienta.
 * Odsłuch idzie przez serwer z kontrolą dostępu; nagranie usuwa się samo po 90 dniach.
 */
function VoiceMessagesInner() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const onlyId = useSearchParams()?.get('id') ?? null
  const [items, setItems] = useState<VoiceItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [forwarding, setForwarding] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)

  const load = useCallback(async () => {
    const qs = onlyId
      ? `id=${encodeURIComponent(onlyId)}`
      : companyId
        ? `companyId=${encodeURIComponent(companyId)}`
        : null
    if (!qs) return
    setError(null)
    const r = await fetch(`/api/voice/messages?${qs}`, { cache: 'no-store' })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) {
      setItems([])
      setError(d.error || 'Не вдалося завантажити записи')
      return
    }
    setItems(d.messages ?? [])
  }, [companyId, onlyId])

  useEffect(() => {
    void load()
  }, [load])

  const forward = async (id: string) => {
    setBusy(id)
    try {
      const r = await fetch(`/api/voice/messages/${id}/forward`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Не вдалося передати запис')
      toast.success('Передано бухгалтеру: запис і розшифровка в розділі «Повідомлення»')
      setForwarding(null)
      setNote('')
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const remove = async (id: string) => {
    setBusy(id)
    try {
      const r = await fetch(`/api/voice/messages/${id}`, { method: 'DELETE' })
      if (!r.ok) throw new Error('Не вдалося видалити запис')
      toast.success('Запис видалено')
      setConfirmDelete(null)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <AudioLines className="h-6 w-6 text-primary" />
          Голосові повідомлення
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Записи, надіслані MiSKA через WhatsApp і в застосунку (кнопка зі звуковою хвилею біля поля питання). Їх можна
          прослухати, прочитати розшифровку і передати бухгалтеру.
        </p>
      </div>

      <div className="flex gap-2 rounded-xl border border-border/70 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
        <p>
          Записи зберігаються в приватному сховищі, без публічних посилань. Прослухати може лише автор, а після передачі
          – бухгалтер, власник і адміністратор компанії. Запис видаляється автоматично через 90 днів (розшифровка
          залишається в історії розмови); автор може видалити його раніше.
        </p>
      </div>

      {onlyId && (
        <Link href="/wiadomosci-glosowe" className="text-sm text-primary hover:underline">
          Показати всі записи
        </Link>
      )}

      {items === null ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <p className="py-6 text-center text-sm text-muted-foreground">{error}</p>
      ) : items.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Записів ще немає. Запишіть повідомлення в MiSKA або надішліть голосове в WhatsApp MiSKA.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {items.map(v => (
            <Card key={v.id}>
              <CardContent className="space-y-3 py-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{formatDateTime(v.created_at)}</span>
                  <Badge variant="outline" className="gap-1">
                    {v.source === 'whatsapp' ? (
                      <MessageCircle className="h-3 w-3" />
                    ) : (
                      <AudioLines className="h-3 w-3" />
                    )}
                    {v.source === 'whatsapp' ? 'WhatsApp' : 'Застосунок'}
                  </Badge>
                  {!v.mine && v.author && <span>від: {v.author}</span>}
                  {STATUS[v.status] && <Badge variant="secondary">{STATUS[v.status]}</Badge>}
                  {v.forwarded_at && (
                    <Badge className="bg-emerald-600 hover:bg-emerald-600">
                      Передано бухгалтеру {formatDateTime(v.forwarded_at)}
                    </Badge>
                  )}
                </div>
                <p className="whitespace-pre-wrap text-sm">{v.transcript ? `„${v.transcript}”` : '—'}</p>
                {v.findings?.length > 0 && (
                  <p className="text-xs text-muted-foreground">
                    Перевірити: {v.findings.map(f => `${f.label}: ${f.value}`).join(' · ')}
                  </p>
                )}
                {v.has_audio ? (
                  <audio controls preload="none" src={`/api/voice/messages/${v.id}/audio`} className="h-10 w-full" />
                ) : (
                  <p className="text-xs text-muted-foreground">Запис видалено (минув строк зберігання).</p>
                )}
                {v.mine && (
                  <div className="space-y-2">
                    {forwarding === v.id ? (
                      <div className="space-y-2 rounded-lg border p-3">
                        <Textarea
                          value={note}
                          onChange={e => setNote(e.target.value)}
                          rows={2}
                          maxLength={2000}
                          placeholder="Примітка для бухгалтера (необов'язково)"
                        />
                        <div className="flex gap-2">
                          <Button size="sm" onClick={() => forward(v.id)} disabled={busy === v.id}>
                            {busy === v.id ? (
                              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            ) : (
                              <Send className="mr-2 h-4 w-4" />
                            )}
                            Передати
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setForwarding(null)}>
                            Скасувати
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="outline" onClick={() => setForwarding(v.id)} disabled={!!busy}>
                          <Send className="mr-2 h-4 w-4" />
                          {v.forwarded_at ? 'Передати ще раз' : 'Передати бухгалтеру'}
                        </Button>
                        {confirmDelete === v.id ? (
                          <Button size="sm" variant="destructive" onClick={() => remove(v.id)} disabled={busy === v.id}>
                            Точно видалити?
                          </Button>
                        ) : (
                          <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(v.id)} disabled={!!busy}>
                            <Trash2 className="mr-2 h-4 w-4" />
                            Видалити запис
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}

export default function VoiceMessagesPage() {
  return (
    <Suspense fallback={null}>
      <VoiceMessagesInner />
    </Suspense>
  )
}
