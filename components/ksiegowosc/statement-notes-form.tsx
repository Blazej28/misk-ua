'use client'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { EsfUnit } from '@/lib/gl/e-sprawozdanie'
import { questionsFor, unanswered, type NoteAnswers } from '@/lib/gl/statement-notes'

/** Informacja dodatkowa jako lista pytań z odpowiedziami „Nie dotyczy” / „Dotyczy”. */
export function StatementNotesForm({
  unit,
  answers,
  extra,
  assetsText,
  disabled,
  onAnswers,
  onExtra,
}: {
  unit: EsfUnit
  answers: NoteAnswers
  extra: string
  assetsText: string
  disabled: boolean
  onAnswers: (a: NoteAnswers) => void
  onExtra: (t: string) => void
}) {
  const list = questionsFor(unit)
  const open = unanswered(unit, answers).length
  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold">
          {unit === 'mikro' ? 'Informacje uzupełniające do bilansu' : 'Informacja dodatkowa'}
        </h3>
        <p className="text-xs text-muted-foreground">
          Odpowiedz na każde pytanie. „Nie dotyczy” wstawia do pliku gotowe zdanie, „Dotyczy” – Twój opis.
        </p>
        <p className={`text-xs ${open ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700'}`}>
          Odpowiedzi: {list.length - open} z {list.length}
        </p>
      </div>
      <ol className="space-y-3">
        {list.map((q, i) => {
          const a = answers[q.key]
          const set = (v: 'no' | 'yes') => onAnswers({ ...answers, [q.key]: { ...a, a: v } })
          return (
            <li key={q.key} className="rounded-md border p-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <p className="text-sm">
                  <span className="text-muted-foreground">{i + 1}.</span> <span>{q.question}</span>
                </p>
                <div className="flex shrink-0 gap-2" role="group" aria-label={q.title}>
                  <Button
                    size="sm"
                    variant={a?.a === 'no' ? 'default' : 'outline'}
                    aria-pressed={a?.a === 'no'}
                    disabled={disabled}
                    onClick={() => set('no')}
                  >
                    Nie dotyczy
                  </Button>
                  <Button
                    size="sm"
                    variant={a?.a === 'yes' ? 'default' : 'outline'}
                    aria-pressed={a?.a === 'yes'}
                    disabled={disabled}
                    onClick={() => set('yes')}
                  >
                    Dotyczy
                  </Button>
                </div>
              </div>
              {a?.a === 'no' && <p className="mt-2 text-xs text-muted-foreground">{q.no}</p>}
              {a?.a === 'yes' && (
                <div className="mt-2 space-y-1">
                  <p className="text-xs text-muted-foreground">{q.hint}</p>
                  <Textarea
                    aria-label={q.title}
                    rows={3}
                    disabled={disabled}
                    value={a.text ?? ''}
                    onChange={e => onAnswers({ ...answers, [q.key]: { a: 'yes', text: e.target.value } })}
                  />
                  {q.key === 'assets' && assetsText && !disabled && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        onAnswers({
                          ...answers,
                          assets: { a: 'yes', text: [a.text?.trim(), assetsText].filter(Boolean).join('\n') },
                        })
                      }
                    >
                      Wstaw z ksiąg
                    </Button>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ol>
      <div>
        <Label className="text-xs">Inne informacje (akapity oddziel pustą linią; pole może być puste)</Label>
        <Textarea
          aria-label="Inne informacje"
          rows={3}
          disabled={disabled}
          value={extra}
          onChange={e => onExtra(e.target.value)}
        />
      </div>
    </div>
  )
}
