'use client'

import { Check, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NA } from '@/lib/documents/next-actions-texts'

/** Pasek nad załącznikami: „Wszystkie załączniki: co z nimi zrobić?” albo akcja dla zaznaczonych. */
export function MailAttachmentBar({
  count,
  selected,
  busy,
  onAll,
  onSelected,
  onClear,
}: {
  count: number
  selected: number
  busy: boolean
  onAll: () => void
  onSelected: () => void
  onClear: () => void
}) {
  if (count < 2 && !selected) return null
  return (
    <div className="flex flex-wrap items-center gap-2">
      {selected ? (
        <>
          <span className="text-[13px] font-medium">{NA.selected(selected)}</span>
          <Button
            size="sm"
            className="h-8 rounded-lg bg-gradient-to-r from-fuchsia-600 to-indigo-600 px-3 text-white hover:opacity-90"
            disabled={busy}
            onClick={onSelected}
          >
            <Sparkles className="mr-1.5 h-3.5 w-3.5" />
            {NA.button}
          </Button>
          <Button size="sm" variant="ghost" className="h-8 rounded-lg px-2" onClick={onClear}>
            <X className="mr-1 h-3.5 w-3.5" />
            {NA.clearSelection}
          </Button>
        </>
      ) : (
        <Button
          size="sm"
          variant="outline"
          className="h-8 rounded-lg border-fuchsia-200 px-3 text-fuchsia-700 hover:bg-fuchsia-50 dark:border-fuchsia-900 dark:text-fuchsia-300"
          disabled={busy}
          onClick={onAll}
        >
          <Sparkles className="mr-1.5 h-3.5 w-3.5" />
          {NA.allAttachments(count)}
        </Button>
      )}
    </div>
  )
}

/** Kółko zaznaczenia przy załączniku (widoczne po najechaniu albo gdy coś jest zaznaczone). */
export function MailAttachmentSelect({
  checked,
  anySelected,
  onToggle,
}: {
  checked: boolean
  anySelected: boolean
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={NA.selectAttachment}
      title={NA.selectAttachment}
      onClick={onToggle}
      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
        checked
          ? 'border-primary bg-primary text-primary-foreground'
          : `border-muted-foreground/40 bg-background ${anySelected ? 'opacity-100' : 'opacity-40 group-hover:opacity-100 focus-visible:opacity-100'}`
      }`}
    >
      {checked && <Check className="h-3 w-3" />}
    </button>
  )
}
