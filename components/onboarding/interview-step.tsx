'use client'

import Image from 'next/image'
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardList,
  Lightbulb,
  Loader2,
  Lock,
  MessageCircle,
  PencilLine,
  RotateCcw,
  Send,
  TriangleAlert,
  Truck,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  MIN_DESCRIPTION_CHARS,
  TOPICS,
  canSkip,
  descriptionLength,
  missingTopics,
  type Coverage,
  type TopicKey,
} from '@/lib/onboarding/interview'
import { miskaImageSrc, useChristmasSeason } from '@/lib/swieta'
import { cn } from '@/lib/utils'
import { StepIcon } from './onboarding-steps'
import { VoiceTextarea } from './voice-textarea'

export interface ChatTurn {
  role: 'user' | 'ai'
  text: string
}

/** Każdy temat ma swoją ikonę i kolor; zielony jest zarezerwowany dla „opisane”. */
const TOPIC_LOOK: Record<TopicKey, { icon: LucideIcon; color: string }> = {
  activities: { icon: ClipboardList, color: 'bg-blue-600' },
  customers: { icon: UserRound, color: 'bg-violet-600' },
  people: { icon: Users, color: 'bg-cyan-700' },
  assets: { icon: Truck, color: 'bg-orange-600' },
  problems: { icon: TriangleAlert, color: 'bg-rose-600' },
  wishes: { icon: Lightbulb, color: 'bg-fuchsia-600' },
}

function MiskaFace() {
  const xmas = useChristmasSeason()
  return (
    <span className="relative size-11 shrink-0 overflow-hidden rounded-full bg-sky-100 ring-2 ring-sky-400">
      <Image src={miskaImageSrc('miska-avatar.webp', xmas)} alt="" fill sizes="44px" className="object-cover" />
    </span>
  )
}

function Bar({ value, max, label, done }: { value: number; max: number; label: string; done: boolean }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(value, max)}
      className="h-2.5 overflow-hidden rounded-full bg-muted"
    >
      <div
        className={cn('h-full rounded-full transition-[width] duration-500', done ? 'bg-emerald-600' : 'bg-amber-500')}
        style={{ width: `${Math.min(100, (value / max) * 100)}%` }}
      />
    </div>
  )
}

/** Tematy przed pierwszym opisem: o czym napisać. */
function TopicHints() {
  return (
    <div className="space-y-3">
      <p className="font-semibold">Napisz o tych sprawach:</p>
      <ul className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
        {TOPICS.map(t => {
          const { icon: Icon, color } = TOPIC_LOOK[t.key]
          return (
            <li key={t.key} className="flex gap-3">
              <span
                aria-hidden
                className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg text-white', color)}
              >
                <Icon className="size-4.5" />
              </span>
              <div className="min-w-0 text-sm">
                <p className="flex flex-wrap items-center gap-x-2 font-semibold">
                  {t.label}
                  {t.required && (
                    <span className="rounded-full bg-amber-100 px-2 text-xs font-medium text-amber-900 dark:bg-amber-900/50 dark:text-amber-200">
                      wymagane
                    </span>
                  )}
                </p>
                <p className="text-muted-foreground">{t.hint}</p>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Tematy w trakcie rozmowy: zielone = opisane, niebieska ramka = o to MiSKa teraz pyta. */
function TopicTiles({ coverage, current }: { coverage: Coverage; current: TopicKey | null }) {
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="Co MiSKa już wie">
      {TOPICS.map(t => {
        const done = coverage[t.key]
        const now = !done && current === t.key
        const { icon: Icon, color } = TOPIC_LOOK[t.key]
        return (
          <li
            key={t.key}
            className={cn(
              'flex items-center gap-2.5 rounded-xl border-2 p-2.5',
              done && 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40',
              now && 'border-sky-500 bg-sky-50 dark:bg-sky-950/40',
            )}
          >
            <span
              aria-hidden
              className={cn(
                'flex size-9 shrink-0 items-center justify-center rounded-lg text-white',
                done ? 'bg-emerald-600' : color,
              )}
            >
              {done ? <Check className="size-5" strokeWidth={3} /> : <Icon className="size-4.5" />}
            </span>
            <span className="min-w-0 leading-tight">
              <span className="block text-sm font-semibold">{t.label}</span>
              <span
                className={cn(
                  'text-xs',
                  done
                    ? 'font-medium text-emerald-800 dark:text-emerald-300'
                    : now
                      ? 'font-medium text-sky-800 dark:text-sky-300'
                      : t.required
                        ? 'font-medium text-amber-800 dark:text-amber-300'
                        : 'text-muted-foreground',
                )}
              >
                {done ? 'Opisane' : now ? 'Teraz o tym' : t.required ? 'Wymagane' : 'Dodatkowe'}
              </span>
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** Krok 2 onboardingu: opis firmy i pytania MiSKi, z wyraźnym „ile już mam” i „czy mogę iść dalej”. */
export function InterviewStep({
  conversation,
  coverage,
  topic,
  text,
  onText,
  busy,
  onBack,
  onRestart,
  onAnswer,
  onLater,
}: {
  conversation: ChatTurn[]
  coverage: Coverage
  topic: TopicKey | null
  text: string
  onText: (v: string) => void
  busy: string | null
  onBack: () => void
  onRestart: () => void
  onAnswer: (force?: boolean) => void
  /** „Uzupełnię później”: tylko gdy bez tego kroku panel jest zablokowany (nowa firma) */
  onLater?: () => void
}) {
  const started = conversation.some(t => t.role === 'user')
  const last = conversation[conversation.length - 1]
  const question = last?.role === 'ai' ? last : null
  const earlier = question ? conversation.slice(0, -1) : conversation
  const asked = conversation.filter(t => t.role === 'ai').length
  const canGoOn = started && canSkip(coverage, asked)
  const stillRequired = missingTopics(coverage, true)
  const known = TOPICS.filter(t => coverage[t.key]).length
  const longEnough = descriptionLength(text) >= MIN_DESCRIPTION_CHARS
  const thinking = busy === 'answer' || busy === 'force'

  return (
    <Card className="gap-0! overflow-hidden pt-0!">
      <CardHeader className="border-b bg-sky-50 pt-6 dark:bg-sky-950/30">
        <CardTitle className="flex items-center gap-3 text-xl">
          <StepIcon icon={MessageCircle} className="bg-sky-600" /> O Twojej firmie
        </CardTitle>
        <CardDescription className="text-foreground/80">
          {started
            ? 'MiSKa dopyta o to, czego jeszcze nie wie. Potem pokaże moduły dobrane do Twojej firmy.'
            : 'Opowiedz własnymi słowami, jak działa Twoja firma. Na tej podstawie MiSKa dobierze moduły. Ten opis liczy się bardziej niż КВЕД.'}
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-7 pt-6">
        {started ? (
          <section className="space-y-3">
            <p className="font-semibold">{`MiSKa zna już ${known} z ${TOPICS.length} tematów`}</p>
            <Bar value={known} max={TOPICS.length} label="Opisane tematy" done={canGoOn} />
            <TopicTiles coverage={coverage} current={topic} />
            <div
              role="status"
              className={cn(
                'flex items-start gap-3 rounded-xl p-3.5 text-sm',
                canGoOn
                  ? 'bg-emerald-100 text-emerald-950 dark:bg-emerald-900/40 dark:text-emerald-100'
                  : 'bg-amber-100 text-amber-950 dark:bg-amber-900/40 dark:text-amber-100',
              )}
            >
              {canGoOn ? (
                <CheckCircle2 aria-hidden className="mt-0.5 size-5 shrink-0" />
              ) : (
                <PencilLine aria-hidden className="mt-0.5 size-5 shrink-0" />
              )}
              <div>
                <p className="font-semibold">{canGoOn ? 'Możesz już przejść dalej' : 'Zostań jeszcze na tym kroku'}</p>
                {canGoOn ? (
                  <p>Kliknij zielony przycisk na dole albo odpowiedz na pytanie, a propozycja będzie trafniejsza.</p>
                ) : (
                  <p>
                    <span>Odpowiedz na pytanie poniżej. Do przejścia dalej brakuje:</span>{' '}
                    {stillRequired.map((t, i) => (
                      <span key={t.key}>
                        {i > 0 && ', '}
                        <strong>{t.label}</strong>
                      </span>
                    ))}
                    .
                  </p>
                )}
              </div>
            </div>
          </section>
        ) : (
          <TopicHints />
        )}

        {started && earlier.length > 0 && (
          <section className="space-y-3">
            {earlier.map((t, i) => (
              <div key={i} className={cn('text-sm', t.role === 'user' ? 'ml-8 sm:ml-16' : 'mr-8 sm:mr-16')}>
                <p className={cn('mb-1 text-xs font-medium text-muted-foreground', t.role === 'user' && 'text-right')}>
                  {t.role === 'user' ? 'Ty' : 'MiSKa'}
                </p>
                <p
                  className={cn(
                    'rounded-2xl px-4 py-2.5 whitespace-pre-wrap',
                    t.role === 'user'
                      ? 'rounded-tr-sm bg-primary text-primary-foreground'
                      : 'rounded-tl-sm bg-muted text-foreground',
                  )}
                >
                  {t.text}
                </p>
              </div>
            ))}
          </section>
        )}

        {(!started || question) && (
          <section
            className={cn(
              'space-y-4',
              started && 'rounded-2xl border-2 border-sky-400 bg-sky-50 p-4 dark:border-sky-700 dark:bg-sky-950/30',
            )}
          >
            {question && (
              <div className="flex items-start gap-3">
                <MiskaFace />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-sky-800 dark:text-sky-300">MiSKa pyta</p>
                  <p className="font-medium whitespace-pre-wrap">{question.text}</p>
                </div>
              </div>
            )}
            <VoiceTextarea
              value={text}
              onChange={onText}
              disabled={!!busy}
              rows={started ? 4 : 7}
              label={started ? 'Twoja odpowiedź' : 'Opis firmy'}
              placeholder={
                started
                  ? 'Ваша відповідь… (чим більше деталей, тим краще)'
                  : 'Напр. Маю шиномонтаж і мийку у Львові. Клієнт записується телефоном, ми перевзуваємо авто, частина клієнтів залишає в нас колеса на сезон. Маю 2 працівників. Найбільше часу забирає стежити, чиї шини на якому стелажі…'
              }
            />
            {!started && (
              <p className="text-sm text-muted-foreground">
                Na początek wystarczy jedno zdanie. Im więcej szczegółów, tym trafniejsza propozycja.
              </p>
            )}
            <div className="flex flex-wrap items-center justify-end gap-3">
              {thinking && (
                <p role="status" className="mr-auto text-sm font-medium text-sky-800 dark:text-sky-300">
                  MiSKa analizuje odpowiedź…
                </p>
              )}
              <Button
                size="lg"
                className="w-full sm:w-auto"
                onClick={() => onAnswer(false)}
                disabled={!!busy || (started ? text.trim().length < 2 : !longEnough)}
              >
                {busy === 'answer' ? <Loader2 className="animate-spin" /> : <Send />}
                {started ? 'Відповісти' : 'Надіслати опис'}
              </Button>
            </div>
          </section>
        )}

        {onLater && (
          <div className="flex flex-col gap-2 rounded-xl border p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              Nie masz teraz czasu? Wejdź do panelu, a opis dokończysz z pulpitu.
            </p>
            <Button variant="outline" onClick={onLater} disabled={!!busy}>
              {busy === 'later' && <Loader2 className="animate-spin" />}
              Uzupełnię później
            </Button>
          </div>
        )}

        <div className="flex flex-col-reverse gap-3 border-t pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-1">
            <Button variant="ghost" onClick={onBack} disabled={!!busy}>
              Wstecz
            </Button>
            {started && (
              <Button variant="ghost" onClick={onRestart} disabled={!!busy}>
                <RotateCcw /> Opowiedz od nowa
              </Button>
            )}
          </div>
          {started && (
            <Button
              size="lg"
              variant={canGoOn ? 'default' : 'outline'}
              className={cn(canGoOn && 'bg-emerald-700 text-white hover:bg-emerald-800')}
              onClick={() => onAnswer(true)}
              disabled={!!busy || !canGoOn}
            >
              {busy === 'force' ? <Loader2 className="animate-spin" /> : !canGoOn && <Lock />}
              Dalej: zobacz swój panel
              {canGoOn && busy !== 'force' && <ArrowRight />}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
