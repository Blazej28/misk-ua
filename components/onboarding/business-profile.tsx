'use client'

import { APP_LOCALE } from '@/lib/country'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { proposalLabel, type Proposal } from '@/lib/onboarding/rules'
import { upcomingLabel } from '@/lib/onboarding/upcoming'

export interface ProfileRow {
  status: string
  required: boolean
  description: string | null
  conversation: { role: 'user' | 'ai'; text: string }[]
  analysis: Proposal['analysis'] | null
  suggested_modules: Proposal | null
  chosen_modules: Record<string, boolean> | null
  completed_at: string | null
  modules_changed_at: string | null
  module_wishes?: { keys: string[]; other: string | null } | null
}

const dt = (v: string | null) =>
  v ? new Date(v).toLocaleString('uk-UA', { dateStyle: 'short', timeStyle: 'short' }) : '–'

function Line({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null
  return (
    <p className="text-sm">
      <span className="text-muted-foreground">{label}: </span>
      {value}
    </p>
  )
}

/** Wynik onboardingu: analiza MiSKi, rozmowa i moduły (proponowane i aktualnie wybrane). */
export function BusinessProfileCard({ row, showConversation = true }: { row: ProfileRow; showConversation?: boolean }) {
  const a = row.analysis
  const proposal = row.suggested_modules
  const chosen = row.chosen_modules ?? {}
  return (
    <Card>
      <CardContent className="space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-2">
          {a && <Badge>{a.industryLabel}</Badge>}
          <Badge variant="outline">{row.status === 'completed' ? `завершено ${dt(row.completed_at)}` : 'триває'}</Badge>
          {a?.source === 'rules' && <Badge variant="outline">аналіз без AI</Badge>}
          {row.modules_changed_at && (
            <span className="text-xs text-muted-foreground">модулі змінено {dt(row.modules_changed_at)}</span>
          )}
        </div>
        {a && (
          <div className="space-y-1.5">
            {a.summary && <p className="text-sm">{a.summary}</p>}
            <Line label="Клієнти" value={a.customers} />
            <Line label="Працівники та субпідрядники" value={a.employees} />
            <Line label="Продажі" value={a.salesChannels} />
            {a.activities && a.activities.length > 0 && (
              <div className="text-sm">
                <span className="text-muted-foreground">Діяльність:</span>
                <ol className="mt-0.5 list-decimal pl-5">
                  {a.activities.map((x, i) => (
                    <li key={i}>{x}</li>
                  ))}
                </ol>
              </div>
            )}
            <Line label="Потреби" value={a.needs.join('; ')} />
            <Line label="Проблеми" value={a.problems.join('; ')} />
            <Line label="Бракує в програмі" value={a.missing.join('; ')} />
            <Line
              label="Хоче модулі «незабаром»"
              value={(row.module_wishes?.keys ?? []).map(upcomingLabel).join(', ')}
            />
            <Line label="Потреби своїми словами" value={row.module_wishes?.other} />
          </div>
        )}
        {proposal && (
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Модулі</p>
            <ul className="flex flex-wrap gap-1.5">
              {proposal.modules.map(m => {
                const on = m.key in chosen ? chosen[m.key] : m.on
                return (
                  <li key={m.key} title={m.reason}>
                    <Badge variant={on ? 'default' : 'outline'} className={on ? '' : 'opacity-60 line-through'}>
                      {proposalLabel(m.key)}
                      {m.key in chosen && chosen[m.key] !== m.on ? ' *' : ''}
                    </Badge>
                  </li>
                )
              })}
            </ul>
            <p className="text-xs text-muted-foreground">* змінено порівняно з пропозицією MiSKA</p>
          </div>
        )}
        {showConversation && row.conversation?.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">Опис клієнта та питання MiSKA</summary>
            <div className="mt-2 space-y-1.5">
              {row.conversation.map((t, i) => (
                <p key={i} className="whitespace-pre-wrap">
                  <span className="font-medium">{t.role === 'user' ? 'Клієнт' : 'MiSKA'}: </span>
                  {t.text}
                </p>
              ))}
            </div>
          </details>
        )}
      </CardContent>
    </Card>
  )
}
