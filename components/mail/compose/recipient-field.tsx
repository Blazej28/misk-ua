'use client'

import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { X } from 'lucide-react'
import { SenderAvatar } from '@/components/mail/mail-ui'
import { useRecipientSuggestions } from '@/components/mail/use-recipient-suggestions'
import { chipLabel, formatRecipients, parseRecipients, type Recipient } from '@/lib/mail/compose-core'
import { MT } from '@/lib/mail/texts'

/**
 * Pole odbiorców w oknie „Nowa wiadomość”: adresy jako kafelki (jak w Gmailu), podpowiedzi z historii
 * (GET /api/poczta/contacts – adresy, na które osoba pisała, są wyżej). Przecinek, Enter, Tab albo wyjście z pola
 * zamienia wpisany adres w kafelek; Backspace w pustym polu usuwa ostatni; wklejona lista dzieli się sama.
 */
export function RecipientField({
  label,
  value,
  onChange,
  companyId,
  autoFocus,
  trailing,
  max,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  companyId?: string | null
  autoFocus?: boolean
  trailing?: React.ReactNode
  /** najwięcej adresów (np. 10 przy wysyłce z kontakt@) */
  max?: number
}) {
  const chips = useMemo(() => parseRecipients(value), [value])
  const [text, setText] = useState('')
  const [focus, setFocus] = useState(false)
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const full = max !== undefined && chips.length >= max
  const suggestions = useRecipientSuggestions(text.trim(), {
    companyId,
    enabled: focus && !full && text.trim().length > 0,
    exclude: chips.map(c => c.address),
  }).slice(0, 8)
  const open = focus && suggestions.length > 0

  const commit = (list: Recipient[]) => onChange(formatRecipients(max !== undefined ? list.slice(0, max) : list))
  const addText = (raw: string) => {
    const add = parseRecipients(raw).filter(r => !chips.some(c => c.address === r.address))
    if (add.length) commit([...chips, ...add])
    setText('')
  }
  const pick = (i: number) => {
    const s = suggestions[i]
    if (!s) return
    commit([...chips, { address: s.email, name: s.name ?? '', valid: true }])
    setText('')
    setActive(0)
    inputRef.current?.focus()
  }
  const remove = (addr: string) => commit(chips.filter(c => c.address !== addr))
  /** Klik w kafelek: wraca do edycji jako tekst (np. literówka w adresie). */
  const edit = (r: Recipient) => {
    remove(r.address)
    setText(r.name && r.valid ? `${r.name} <${r.address}>` : r.address)
    setTimeout(() => inputRef.current?.focus(), 0)
  }

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      setActive(a => (a + (e.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length)
      return
    }
    if (open && text.trim() && (e.key === 'Enter' || e.key === 'Tab')) {
      e.preventDefault()
      pick(active)
      return
    }
    if ((e.key === 'Enter' || e.key === 'Tab' || e.key === ',' || e.key === ';') && text.trim()) {
      e.preventDefault()
      addText(text)
      return
    }
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) e.preventDefault()
    if (e.key === 'Backspace' && !text && chips.length) {
      e.preventDefault()
      edit(chips[chips.length - 1])
    }
    if (e.key === 'Escape' && open) {
      e.stopPropagation()
      setFocus(false)
    }
  }

  return (
    <div className="relative flex min-h-10 items-start gap-2 border-b px-4 py-1.5">
      <span className="w-10 shrink-0 pt-1.5 text-[13px] text-muted-foreground">{label}</span>
      <div
        className="flex min-w-0 flex-1 cursor-text flex-wrap items-center gap-1"
        onMouseDown={e => {
          if (e.target === e.currentTarget) {
            e.preventDefault()
            inputRef.current?.focus()
          }
        }}
      >
        {chips.map(r => (
          <span
            key={r.address}
            title={r.valid ? r.address : MT.cwInvalidRecipient(r.address)}
            className={`group inline-flex max-w-full items-center gap-1 rounded-full border py-0.5 pl-0.5 pr-1 text-[13px] transition ${
              r.valid
                ? 'border-transparent bg-muted hover:bg-muted/70'
                : 'border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300'
            }`}
          >
            <SenderAvatar addr={{ name: r.name, address: r.address }} size={20} />
            <button type="button" className="max-w-[220px] truncate" onClick={() => edit(r)}>
              {chipLabel(r)}
            </button>
            <button
              type="button"
              aria-label={MT.cwRemoveRecipient(r.address)}
              className="rounded-full p-0.5 text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
              onClick={() => remove(r.address)}
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        {!full && (
          <input
            ref={inputRef}
            value={text}
            autoFocus={autoFocus}
            onChange={e => {
              const v = e.target.value
              // wklejona lista albo przecinek w środku – od razu kafelki
              if (/[,;\n]/.test(v)) addText(v)
              else setText(v)
              setActive(0)
            }}
            onKeyDown={onKey}
            onFocus={() => setFocus(true)}
            onBlur={() => {
              setFocus(false)
              if (text.trim()) addText(text)
            }}
            className="h-7 min-w-[120px] flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/70"
            aria-label={label}
            autoComplete="off"
            spellCheck={false}
          />
        )}
      </div>
      {trailing}
      {open && (
        <ul
          role="listbox"
          className="absolute left-14 right-4 top-full z-20 mt-0.5 max-h-72 overflow-y-auto rounded-xl border bg-popover p-1 text-popover-foreground shadow-xl"
        >
          {suggestions.map((s, i) => (
            <li key={s.email} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseDown={e => {
                  e.preventDefault()
                  pick(i)
                }}
                onMouseEnter={() => setActive(i)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left ${i === active ? 'bg-primary/10' : ''}`}
              >
                <SenderAvatar addr={{ name: s.name ?? '', address: s.email }} size={28} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{s.name || s.email}</span>
                  {s.name && <span className="block truncate text-[11.5px] text-muted-foreground">{s.email}</span>}
                </span>
                {s.sent > 0 && <span className="shrink-0 text-[11px] text-muted-foreground">{MT.cwSuggestSent}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
