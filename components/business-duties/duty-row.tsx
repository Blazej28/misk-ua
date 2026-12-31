'use client'

import Link from 'next/link'
import { ArrowRight, Check, Eye, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { fmtDate } from '@/components/historia-pojazdow/ui'
import { RENEW_DAYS, type ChecklistRow, type DutyMark } from '@/lib/business-duties/core'

/** Jeden punkt listy: co zrobić, z jakiego przepisu, przyciski „Mam to” i „Nie dotyczy”, data ważności. */
export function DutyRow({
  row: { duty, bucket, mark, daysLeft },
  busy,
  onMark,
}: {
  row: ChecklistRow
  busy: boolean
  onMark: (mark: DutyMark | null) => void
}) {
  const have = bucket === 'have'
  return (
    <li className="space-y-2 py-4 first:pt-0 last:pb-0">
      <div className="flex items-start gap-3">
        {bucket === 'watch' ? (
          <Eye className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
        ) : (
          <button
            type="button"
            role="checkbox"
            aria-checked={have}
            aria-label={duty.title}
            disabled={busy}
            onClick={() => onMark(have ? null : { status: 'have', valid_until: null })}
            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 disabled:opacity-50 ${
              have ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-muted-foreground hover:border-primary'
            }`}
          >
            {have && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
          </button>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <h3 className="font-medium leading-snug">{duty.title}</h3>
          <p className="text-sm text-muted-foreground">{duty.text}</p>
          <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            {duty.legal.map(l => (
              <a
                key={l.url + l.article}
                href={l.url}
                target="_blank"
                rel="noreferrer"
                className="underline decoration-dotted underline-offset-2 hover:text-foreground"
              >
                {[l.act, l.article].filter(Boolean).join(', ')}
              </a>
            ))}
          </p>
          {bucket === 'todo' && daysLeft !== null && (
            <p className="text-sm font-medium text-destructive">
              <span>Ważność skończyła się</span> {fmtDate(mark!.valid_until)}
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 pl-8">
        {bucket === 'todo' && (
          <Button size="sm" disabled={busy} onClick={() => onMark({ status: 'have', valid_until: null })}>
            Mam to
          </Button>
        )}
        {have && duty.expires && (
          <label className="flex items-center gap-2 text-sm">
            <span>Ważne do</span>
            <Input
              type="date"
              className="h-8 w-40"
              // Zapis po wyjściu z pola: podczas pisania data przechodzi przez niepełne wartości
              key={mark?.valid_until ?? ''}
              defaultValue={mark?.valid_until ?? ''}
              disabled={busy}
              onBlur={e => {
                const v = e.target.value || null
                if (v !== (mark?.valid_until ?? null)) onMark({ status: 'have', valid_until: v })
              }}
            />
            {daysLeft !== null && daysLeft <= RENEW_DAYS && (
              <span className="font-medium text-amber-800 dark:text-amber-300">
                <span>zostało dni:</span> {daysLeft}
              </span>
            )}
          </label>
        )}
        {(have || bucket === 'na') && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => onMark(null)}>
            <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
            Cofnij
          </Button>
        )}
        {(bucket === 'todo' || bucket === 'watch') && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => onMark({ status: 'na', valid_until: null })}>
            Nie dotyczy
          </Button>
        )}
        {duty.link && bucket !== 'na' && (
          <Button asChild size="sm" variant="ghost">
            <Link href={duty.link.href}>
              {duty.link.label} <ArrowRight className="ml-1 h-3.5 w-3.5" />
            </Link>
          </Button>
        )}
      </div>
    </li>
  )
}
