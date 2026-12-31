'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

/**
 * Dane i akcje skrzynki „Adres MiSK firmy” w Poczcie (lista + podgląd). Te same endpointy co lista „Ostatnie maile”
 * (components/invoicing/email-inbox-card.tsx): /api/documents/email-inbox[/message|/action|/block|/retry|/reply].
 */

export interface InboxLog {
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

export interface InboxDoc {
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
}

export interface InboxMessage extends InboxLog {
  body_text: string | null
  attachment_list: { name: string; size: number | null; type: string }[] | null
  note: string | null
  reply_text: string | null
  documents?: InboxDoc[]
}

export type InboxAction = 'cost' | 'rejected' | 'done' | 'reopen'

const PAGE = 40

async function post<T>(url: string, body: unknown, fallback: string): Promise<T> {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error((j as { error?: string }).error || fallback)
  return j as T
}

/** odświeżanie listy w tle (ms) */
const LIVE_MS = 30_000

export function useMiskInbox(companyId: string, reloadKey: number) {
  const [list, setList] = useState<InboxLog[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [spam, setSpam] = useState<InboxLog[]>([])
  const [limit, setLimit] = useState(PAGE)
  const [hasMore, setHasMore] = useState(false)
  const [canBlock, setCanBlock] = useState(false)
  const [blocked, setBlocked] = useState<string[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [message, setMessage] = useState<InboxMessage | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const [acting, setActing] = useState<string | null>(null)
  const [retrying, setRetrying] = useState<string | null>(null)
  const [summarizing, setSummarizing] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  // Nowe maile bez odświeżania strony: co 30 s, gdy karta jest widoczna, i od razu po powrocie do karty
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let last = Date.now()
    const bump = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 15_000) return
      last = Date.now()
      setTick(t => t + 1)
    }
    const timer = setInterval(bump, LIVE_MS)
    document.addEventListener('visibilitychange', bump)
    window.addEventListener('focus', bump)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', bump)
      window.removeEventListener('focus', bump)
    }
  }, [])

  useEffect(() => {
    let off = false
    fetch(`/api/documents/email-inbox?companyId=${encodeURIComponent(companyId)}&limit=${limit + 1}`, {
      cache: 'no-store',
    })
      .then(r => (r.ok ? r.json() : null))
      .then(j => {
        if (off) return
        // Błąd serwera to nie pusta skrzynka: zostaje poprzednia lista albo komunikat z „Spróbuj ponownie”
        setFailed(!j)
        if (!j) return
        const rows = (j.recent ?? []) as InboxLog[]
        setList(rows.slice(0, limit))
        setHasMore(rows.length > limit)
        setSpam((j.spam ?? []) as InboxLog[])
        setCanBlock(!!j.canBlock)
        setBlocked(j.blocked ?? [])
      })
      .catch(() => !off && setFailed(true))
    return () => {
      off = true
    }
  }, [companyId, limit, reloadKey, tick])

  const patch = (id: string, p: Partial<InboxLog>) => {
    setList(l => l?.map(x => (x.id === id ? { ...x, ...p } : x)) ?? l)
    setSpam(l => l.map(x => (x.id === id ? { ...x, ...p } : x)))
    setMessage(m => (m && m.id === id ? { ...m, ...p } : m))
  }

  const messageUrl = (id: string) =>
    `/api/documents/email-inbox/message?companyId=${encodeURIComponent(companyId)}&logId=${encodeURIComponent(id)}`
  const wanted = useRef<string | null>(null)
  /** auto = otwarty sam po wejściu do skrzynki: zostaje nieprzeczytany dla firmy, dopóki ktoś go nie kliknie albo nie obrobi. */
  const open = useCallback(
    async (id: string, auto = false) => {
      wanted.current = id
      setSelected(id)
      setOpening(id)
      try {
        const r = await fetch(`${messageUrl(id)}${auto ? '&peek=1' : ''}`)
        const j = await r.json().catch(() => ({}))
        if (!r.ok || !j.message) throw new Error(j.error || 'Nie udało się otworzyć maila.')
        // w międzyczasie kliknięto inny mail – nie podmieniamy go
        if (wanted.current === id) setMessage(j.message)
        if (auto) return
        setList(
          l => l?.map(x => (x.id === id && !x.opened_at ? { ...x, opened_at: new Date().toISOString() } : x)) ?? l,
        )
      } catch (e) {
        if (!auto) toast.error((e as Error).message)
        else if (wanted.current === id) setSelected(null)
      } finally {
        setOpening(o => (o === id ? null : o))
      }
    },
    // messageUrl zależy tylko od companyId
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [companyId],
  )

  /** Mail otwarty sam, a potem obrobiony: od teraz jest przeczytany (serwer zapisuje to przy zwykłym otwarciu). */
  const markOpened = (id: string) => {
    if (!list?.some(x => x.id === id && !x.opened_at)) return
    patch(id, { opened_at: new Date().toISOString() })
    void fetch(messageUrl(id)).catch(() => null)
  }

  const close = () => {
    wanted.current = null
    setSelected(null)
    setMessage(null)
  }

  /** „To spam” / „To nie spam”: mail przechodzi między listą a „Spamem”; pliki zatrzymanego maila pobierają się teraz. */
  const setSpamState = async (row: InboxLog, isSpam: boolean) => {
    setActing(isSpam ? 'spam' : 'not_spam')
    try {
      await post(
        '/api/documents/email-inbox/action',
        { companyId, logId: row.id, action: isSpam ? 'spam' : 'not_spam' },
        'Nie udało się zapisać.',
      )
      close()
      toast.success(
        isSpam
          ? 'Przeniesiono do spamu. Kolejne maile od tego nadawcy też tam trafią.'
          : 'Przywrócono do obróbki. Kolejne maile od tego nadawcy nie trafią do spamu.',
      )
      if (!isSpam && row.status === 'spam') await retry(row)
      setTick(t => t + 1)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setActing(null)
    }
  }

  /** „Dodaj do kosztów”, „Odrzuć”, „Załatwione”, „Przywróć do obróbki”. */
  const act = async (logId: string, action: InboxAction, documentId?: string) => {
    setActing(documentId ?? action)
    try {
      const j = await post<{ invoiceId?: string }>(
        '/api/documents/email-inbox/action',
        { companyId, logId, action, documentId },
        'Nie udało się zapisać.',
      )
      const reopen = action === 'reopen'
      patch(logId, { handled_at: reopen ? null : new Date().toISOString(), handled_action: reopen ? null : action })
      markOpened(logId)
      if (documentId)
        setMessage(m =>
          m
            ? {
                ...m,
                documents: m.documents?.map(d =>
                  d.id === documentId ? { ...d, ksef_invoice_id: j.invoiceId ?? d.ksef_invoice_id } : d,
                ),
              }
            : m,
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

  /** Kilka maili naraz („Zaznaczone: N” → „Załatwione” / „Odrzuć”). Zwraca liczbę zapisanych. */
  const actMany = async (ids: string[], action: 'done' | 'rejected') => {
    setActing(action)
    let ok = 0
    for (const logId of ids) {
      try {
        await post('/api/documents/email-inbox/action', { companyId, logId, action }, 'Nie udało się zapisać.')
        patch(logId, { handled_at: new Date().toISOString(), handled_action: action })
        ok++
      } catch {
        /* liczymy tylko udane */
      }
    }
    setActing(null)
    if (ok)
      toast.success(action === 'done' ? `Załatwione: ${ok}` : `Odrzucone: ${ok}. Pliki zostają w Moich dokumentach.`)
    if (ok < ids.length) toast.error(`Nie udało się zapisać ${ids.length - ok} z ${ids.length}.`)
    return ok
  }

  const summarize = async (documentId: string) => {
    setSummarizing(documentId)
    try {
      const j = await post<{ summary: string }>(
        '/api/documents/email-inbox/message',
        { companyId, documentId },
        'AI nie odczytało pliku.',
      )
      setMessage(m =>
        m ? { ...m, documents: m.documents?.map(d => (d.id === documentId ? { ...d, ai_summary: j.summary } : d)) } : m,
      )
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSummarizing(null)
    }
  }

  /** „Usuń”: mail znika z listy; pliki w Moich dokumentach i faktury w Zakupach zostają. */
  const remove = async (id: string) => {
    setActing('delete')
    try {
      await post(
        '/api/documents/email-inbox/action',
        { companyId, logId: id, action: 'delete' },
        'Nie udało się usunąć maila.',
      )
      const idx = list?.findIndex(x => x.id === id) ?? -1
      const next = list?.[idx + 1] ?? list?.[idx - 1] ?? null
      setList(l => l?.filter(x => x.id !== id) ?? l)
      setSpam(l => l.filter(x => x.id !== id))
      if (selected === id) {
        if (next) open(next.id)
        else close()
      }
      toast.success('Mail usunięty z listy. Pliki z niego zostały w Moich dokumentach.')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setActing(null)
    }
  }

  const toggleBlock = async (sender: string, block: boolean) => {
    try {
      const j = await post<{ sender: string }>(
        '/api/documents/email-inbox/block',
        { companyId, sender, blocked: block },
        'Nie udało się zapisać.',
      )
      setBlocked(b => (block ? [j.sender, ...b.filter(x => x !== j.sender)] : b.filter(x => x !== j.sender)))
      toast.success(
        block ? `Zablokowano ${j.sender}. Kolejne maile od niego nie trafią do aplikacji.` : `Odblokowano ${j.sender}.`,
      )
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const isBlocked = (email: string | null) => {
    const e = String(email ?? '').toLowerCase()
    const d = e.slice(e.lastIndexOf('@') + 1)
    return blocked.some(b => (b.startsWith('@') ? d === b.slice(1) || d.endsWith(`.${b.slice(1)}`) : b === e))
  }

  /** „Spróbuj ponownie” i „Otwórz” (hasło do PDF). Zwraca true, gdy coś zapisano. */
  const retry = async (row: InboxLog, password?: string) => {
    setRetrying(row.id)
    patch(row.id, { status: 'processing' })
    try {
      const j = await post<{ saved: number; of: number }>(
        '/api/documents/email-inbox/retry',
        { companyId, logId: row.id, password },
        'Nie udało się odczytać maila.',
      )
      patch(row.id, {
        saved: j.saved,
        attachments: j.of,
        status: j.of
          ? j.saved
            ? 'saved'
            : password !== undefined || row.status === 'locked'
              ? 'locked'
              : 'error'
          : 'no_attachments',
      })
      if (j.saved) {
        toast.success(`Dodano ${j.saved} z ${j.of}. Dokumenty są w „Moich dokumentach”.`)
        if (selected === row.id) open(row.id)
      } else
        toast.error(
          password
            ? 'To hasło nie pasuje. Sprawdź je w treści maila albo zapytaj nadawcę.'
            : 'Nadal nie udało się odczytać załączników.',
        )
      return !!j.saved
    } catch (e) {
      patch(row.id, { status: row.status })
      toast.error((e as Error).message)
      return false
    } finally {
      setRetrying(null)
    }
  }

  const reply = async (row: InboxLog, text: string, signatureUserId: string) => {
    setSending(true)
    try {
      await post(
        '/api/documents/email-inbox/reply',
        { companyId, logId: row.id, text, signatureUserId },
        'Nie udało się wysłać odpowiedzi.',
      )
      toast.success(`Wysłano odpowiedź do ${row.from_email}`)
      const now = new Date().toISOString()
      patch(row.id, {
        replied_at: now,
        handled_at: row.handled_at ?? now,
        handled_action: row.handled_action ?? 'replied',
      })
      markOpened(row.id)
      setMessage(m => (m && m.id === row.id ? { ...m, reply_text: text } : m))
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setSending(false)
    }
  }

  return {
    list,
    failed,
    retryLoad: () => setTick(t => t + 1),
    spam,
    setSpamState,
    hasMore,
    loadMore: () => setLimit(l => l + PAGE),
    canBlock,
    blocked,
    isBlocked,
    toggleBlock,
    selected,
    message,
    opening,
    open,
    close,
    act,
    actMany,
    acting,
    summarize,
    summarizing,
    remove,
    retry,
    retrying,
    reply,
    sending,
  }
}

export type MiskInbox = ReturnType<typeof useMiskInbox>
