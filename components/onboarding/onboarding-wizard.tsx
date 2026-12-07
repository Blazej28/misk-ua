'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Building2, CheckCircle2, Circle, Clock, Loader2, MessageCircle, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { MicButton, useDictation } from '@/components/si-msk/miska-voice'
import { proposalLabel, type Proposal } from '@/lib/onboarding/rules'
import { MIN_DESCRIPTION_CHARS, TOPICS, canSkip, descriptionLength, mergeCoverage, missingTopics, type Coverage } from '@/lib/onboarding/interview'
import { UPCOMING_MODULES, upcomingModule } from '@/lib/onboarding/upcoming'
import { refreshCompanyAccess } from '@/lib/use-company-access'
import { cn } from '@/lib/utils'

interface ChatTurn {
  role: 'user' | 'ai'
  text: string
}
interface Row {
  status: string
  required: boolean
  company_confirmed_at: string | null
  conversation: ChatTurn[]
  suggested_modules: Proposal | null
  interview?: { coverage: Partial<Coverage> } | null
  module_wishes?: { keys: string[]; other: string | null } | null
  activity_code?: string | null
}
interface CompanyData {
  name: string
  nip: string | null
  regon: string | null
  address: string | null
  postal_code: string | null
  city: string | null
  vat_payer: boolean | null
  pkd_main: string | null
  pkd_codes: { code: string; name: string | null; main: boolean }[] | null
  pkd_source: string | null
}

const STEPS = ['Дані фірми', 'Про вашу фірму', 'Ваша панель'] as const

async function post(companyId: string, payload: Record<string, unknown>) {
  const res = await fetch('/api/onboarding', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ companyId, ...payload }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json?.error || 'Не вдалося зберегти')
  return json
}

/** Pole tekstowe z mikrofonem (dyktowanie po ukraińsku w przeglądarce). */
function VoiceTextarea({
  value,
  onChange,
  placeholder,
  rows = 6,
  disabled,
}: {
  value: string
  onChange: (v: string) => void
  placeholder: string
  rows?: number
  disabled?: boolean
}) {
  const ref = useRef(value)
  ref.current = value
  const dict = useDictation({ getText: () => ref.current, setText: onChange, onDone: () => undefined, lang: 'uk-UA' })
  return (
    <div className="space-y-2">
      <div className="flex items-start gap-2">
        <Textarea value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} rows={rows} disabled={disabled} className="flex-1" />
        {dict.supported && <MicButton listening={dict.listening} onClick={dict.toggle} disabled={disabled} />}
      </div>
      {dict.supported ? (
        <p className="text-xs text-muted-foreground">
          {dict.listening
            ? 'Слухаю… говоріть спокійно, після паузи текст запишеться. Наступну частину додасте, торкнувшись мікрофона.'
            : 'Можна писати або торкнутися мікрофона і сказати це голосом.'}
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">На телефоні можна також скористатися мікрофоном на клавіатурі.</p>
      )}
    </div>
  )
}

export function OnboardingWizard({ companyId, embedded = false, onDone }: { companyId: string; embedded?: boolean; onDone?: () => void }) {
  const [loading, setLoading] = useState(true)
  const [row, setRow] = useState<Row | null>(null)
  const [company, setCompany] = useState<CompanyData | null>(null)
  const [step, setStep] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  const [form, setForm] = useState({ name: '', regon: '', address: '', postalCode: '', city: '', vatPayer: true, bank: '', activityCode: '' })
  const [text, setText] = useState('')
  const [choice, setChoice] = useState<Record<string, boolean>>({})
  const [applyShortcuts, setApplyShortcuts] = useState(true)
  const [wishes, setWishes] = useState<Record<string, boolean>>({})
  const [otherNeeds, setOtherNeeds] = useState('')
  const [showAllUpcoming, setShowAllUpcoming] = useState(false)

  const fillWishes = (r: Row | null) => {
    setWishes(Object.fromEntries((r?.module_wishes?.keys ?? []).map(k => [k, true])))
    setOtherNeeds(r?.module_wishes?.other ?? '')
  }

  const fillForm = (c: CompanyData) =>
    setForm(f => ({
      ...f,
      name: c.name ?? '',
      regon: c.regon ?? '',
      address: c.address ?? '',
      postalCode: c.postal_code ?? '',
      city: c.city ?? '',
      vatPayer: c.vat_payer !== false,
    }))

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/onboarding?companyId=${encodeURIComponent(companyId)}&full=1`, { cache: 'no-store' })
      const d = await res.json()
      let r: Row | null = d.row ?? null
      if (!r && d.canComplete) r = (await post(companyId, { action: 'start' })).row
      setRow(r)
      fillWishes(r)
      if (r?.activity_code) setForm(f => ({ ...f, activityCode: r!.activity_code ?? '' }))
      if (d.company) {
        setCompany(d.company)
        fillForm(d.company)
      }
      if (r?.suggested_modules) {
        setChoice(Object.fromEntries(r.suggested_modules.modules.map(m => [m.key, m.on])))
        setStep(2)
      } else if (r?.company_confirmed_at) setStep(1)
    } catch {
      toast.error('Не вдалося завантажити онбординг')
    } finally {
      setLoading(false)
    }
  }, [companyId])

  useEffect(() => {
    void load()
  }, [load])

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key)
    try {
      await fn()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Щось пішло не так')
    } finally {
      setBusy(null)
    }
  }

  const saveCompany = () =>
    run('company', async () => {
      const d = await post(companyId, {
        action: 'company',
        name: form.name,
        regon: form.regon,
        address: form.address,
        postalCode: form.postalCode,
        city: form.city,
        vatPayer: form.vatPayer,
        activityCode: form.activityCode,
      })
      if (form.bank.replace(/\s/g, '')) {
        const res = await fetch('/api/invoicing/bank-accounts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ company_id: companyId, account_number: form.bank, is_default: true }),
        })
        if (!res.ok) {
          const j = await res.json().catch(() => ({}))
          throw new Error(j?.error || 'Не вдалося зберегти номер рахунку')
        }
      }
      setRow(d.row)
      setCompany(d.company)
      setStep(1)
    })

  const answer = (force = false) =>
    run(force ? 'force' : 'answer', async () => {
      const d = await post(companyId, { action: 'answer', text, force })
      setRow(d.row)
      setText('')
      if (d.proposal) {
        setChoice(Object.fromEntries((d.proposal as Proposal).modules.map(m => [m.key, m.on])))
        setStep(2)
      }
    })

  const restart = () =>
    run('restart', async () => {
      const d = await post(companyId, { action: 'restart' })
      setRow(d.row)
      setText('')
      setStep(1)
    })

  const finish = () =>
    run('finish', async () => {
      const upcoming = Object.entries(wishes)
        .filter(([, v]) => v)
        .map(([k]) => k)
      await post(companyId, { action: 'finish', modules: choice, applyShortcuts, upcoming, otherNeeds })
      refreshCompanyAccess(companyId)
      toast.success('Готово! Панель налаштовано під вашу фірму.')
      if (onDone) onDone()
      else window.location.assign('/')
    })

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )
  }
  if (!row) {
    return <p className="py-10 text-center text-sm text-muted-foreground">Початкове налаштування фірми заповнює власник або адміністратор фірми.</p>
  }

  const conversation = row.conversation ?? []
  const started = conversation.some(t => t.role === 'user')
  const lastAi = conversation.length && conversation[conversation.length - 1].role === 'ai' ? conversation[conversation.length - 1] : null
  const proposal = row.suggested_modules
  const asked = conversation.filter(t => t.role === 'ai').length
  const coverage = mergeCoverage(row.interview?.coverage)
  const skipOk = canSkip(coverage, asked)
  const stillRequired = missingTopics(coverage, true)
  const descLen = descriptionLength(text)
  const proposedUpcoming = proposal?.upcoming ?? []
  const otherUpcoming = UPCOMING_MODULES.filter(m => !proposedUpcoming.some(u => u.key === m.key))
  const recommended = proposal?.modules.filter(m => m.on) ?? []
  const others = proposal?.modules.filter(m => !m.on) ?? []
  const moduleRow = (m: { key: string; reason: string }) => (
    <li key={m.key} className="flex items-start justify-between gap-3 p-3">
      <div className="min-w-0">
        <p className="text-sm font-medium">{proposalLabel(m.key)}</p>
        <p className="text-xs text-muted-foreground">{m.reason}</p>
      </div>
      <Switch checked={!!choice[m.key]} onCheckedChange={v => setChoice(c => ({ ...c, [m.key]: v }))} aria-label={proposalLabel(m.key)} />
    </li>
  )
  const upcomingRow = (key: string, reason: string | null) => {
    const m = upcomingModule(key)
    if (!m) return null
    return (
      <li key={key} className="flex items-start justify-between gap-3 p-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sm font-medium">
            {m.label}
            <Badge variant="outline" className="text-[10px]">
              незабаром
            </Badge>
          </p>
          <p className="text-xs text-muted-foreground">{m.hint}</p>
          {reason && <p className="text-xs text-primary">{reason}</p>}
        </div>
        <label className="flex shrink-0 items-center gap-2 text-xs">
          Хочу цей модуль
          <Switch checked={!!wishes[key]} onCheckedChange={v => setWishes(w => ({ ...w, [key]: v }))} aria-label={`Хочу цей модуль: ${m.label}`} />
        </label>
      </li>
    )
  }

  return (
    <div className={cn('mx-auto w-full max-w-3xl space-y-5', !embedded && 'py-6')}>
      {!embedded && (
        <div className="space-y-1 text-center">
          <h1 className="text-2xl font-semibold">Познайомимося з вашою фірмою</h1>
          <p className="text-sm text-muted-foreground">
            Три кроки. На їх основі MiSKA підбере модулі та вигляд панелі. Після цього панель буде готова до роботи.
          </p>
        </div>
      )}

      <ol className="flex gap-2" aria-label="Кроки онбордингу">
        {STEPS.map((s, i) => (
          <li key={s} className="flex-1">
            <button
              type="button"
              disabled={i > step || !!busy}
              onClick={() => setStep(i)}
              className={cn(
                'w-full rounded-lg border px-3 py-2 text-left text-xs sm:text-sm',
                i === step ? 'border-primary bg-primary/5 font-medium' : i < step ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              <span className="mr-1.5 tabular-nums">{i < step ? '✓' : i + 1}.</span>
              {s}
            </button>
          </li>
        ))}
      </ol>

      {step === 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Building2 className="h-5 w-5" /> Дані фірми
            </CardTitle>
            <CardDescription>Перевірте дані фірми. Вони потрібні в рахунках і для бухгалтера.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="onb-name">Назва фірми</Label>
                <Input id="onb-name" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>ЄДРПОУ / РНОКПП</Label>
                <Input value={company?.nip ?? ''} disabled />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="onb-address">Вулиця і номер</Label>
                <Input id="onb-address" value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="onb-postal">Індекс</Label>
                <Input id="onb-postal" placeholder="00000" value={form.postalCode} onChange={e => setForm({ ...form, postalCode: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="onb-city">Населений пункт</Label>
                <Input id="onb-city" value={form.city} onChange={e => setForm({ ...form, city: e.target.value })} />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="onb-bank">IBAN для рахунків (необов’язково)</Label>
                <Input id="onb-bank" placeholder="UA00 0000 0000 0000 0000 0000 0000 0" value={form.bank} onChange={e => setForm({ ...form, bank: e.target.value })} />
              </div>
              <label className="flex items-center justify-between gap-3 rounded-lg border p-3 sm:col-span-2">
                <span className="text-sm">
                  <span className="font-medium">Платник ПДВ</span>
                  <span className="block text-xs text-muted-foreground">Вимкніть, якщо фірма не є платником ПДВ</span>
                </span>
                <Switch checked={form.vatPayer} onCheckedChange={v => setForm({ ...form, vatPayer: v })} />
              </label>
            </div>

            <div className="space-y-1.5 rounded-lg border p-3">
              <Label htmlFor="onb-nace">Основний вид діяльності – код КВЕД (необов’язково)</Label>
              <Input
                id="onb-nace"
                placeholder="напр. 45.20"
                value={form.activityCode}
                onChange={e => setForm({ ...form, activityCode: e.target.value })}
                className="max-w-40"
              />
              <p className="text-xs text-muted-foreground">Код є у виписці з ЄДР. Якщо не знаєте його, переходьте далі: ваш опис важливіший за КВЕД.</p>
            </div>

            <div className="flex justify-end">
              <Button onClick={saveCompany} disabled={!!busy}>
                {busy === 'company' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Підтвердити дані й продовжити
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {step === 1 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <MessageCircle className="h-5 w-5" /> Про вашу фірму
            </CardTitle>
            <CardDescription>
              Опишіть своїми словами й якомога детальніше, як працює ваша фірма. Цей опис важливіший за КВЕД: за ним MiSKA підбере модулі, а команда MiSK дізнається, яких нових функцій вам бракує.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!started && (
              <div className="space-y-1">
                <p className="text-sm font-medium">Опишіть:</p>
                <ul className="list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">
                  {TOPICS.map(t => (
                    <li key={t.key}>
                      <span className="font-medium text-foreground">{t.label}</span>
                      {t.required && <span className="text-xs text-primary"> (обов’язково)</span>}: {t.hint}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {started && (
              <div className="flex flex-wrap items-center gap-1.5" aria-label="Що MiSKA вже знає">
                <span className="text-xs text-muted-foreground">MiSKA вже знає:</span>
                {TOPICS.map(t => (
                  <Badge key={t.key} variant={coverage[t.key] ? 'secondary' : 'outline'} className={cn('gap-1', !coverage[t.key] && 'text-muted-foreground')}>
                    {coverage[t.key] ? <CheckCircle2 className="h-3 w-3" /> : <Circle className="h-3 w-3" />}
                    {t.label}
                    {t.required && !coverage[t.key] ? ' *' : ''}
                  </Badge>
                ))}
              </div>
            )}
            {started && (
              <div className="space-y-2">
                {conversation.map((t, i) => (
                  <div
                    key={i}
                    className={cn('rounded-lg px-3 py-2 text-sm whitespace-pre-wrap', t.role === 'user' ? 'ml-8 bg-primary/10' : 'mr-8 border bg-muted/40')}
                  >
                    {t.role === 'ai' && <span className="mb-0.5 block text-xs font-medium text-muted-foreground">MiSKA питає</span>}
                    {t.text}
                  </div>
                ))}
              </div>
            )}
            {(!started || lastAi) && (
              <VoiceTextarea
                value={text}
                onChange={setText}
                disabled={!!busy}
                rows={started ? 3 : 7}
                placeholder={
                  started
                    ? 'Ваша відповідь… (чим більше деталей, тим краще)'
                    : 'Напр. Маю шиномонтаж і мийку у Львові. Клієнт записується телефоном, ми перевзуваємо авто, частина клієнтів залишає в нас колеса на сезон. Маю 2 працівників. Найбільше часу забирає стежити, чиї шини на якому стелажі…'
                }
              />
            )}
            {!started && (
              <p className={cn('text-xs', descLen >= MIN_DESCRIPTION_CHARS ? 'text-muted-foreground' : 'text-amber-600')}>
                {descLen < MIN_DESCRIPTION_CHARS
                  ? `Напишіть ще щонайменше ${MIN_DESCRIPTION_CHARS - descLen} символів (${descLen}/${MIN_DESCRIPTION_CHARS}). Короткого опису замало, щоб добре підібрати модулі.`
                  : `${descLen} символів – дякуємо. Чим більше деталей, тим точніша пропозиція.`}
              </p>
            )}
            <div className="flex flex-wrap justify-between gap-2">
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => setStep(0)} disabled={!!busy}>
                  Назад
                </Button>
                {started && (
                  <Button variant="ghost" onClick={restart} disabled={!!busy}>
                    Розповісти заново
                  </Button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {started && (
                  <Button variant="outline" onClick={() => answer(true)} disabled={!!busy || !skipOk}>
                    {busy === 'force' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Пропустити питання, показати пропозицію
                  </Button>
                )}
                <Button onClick={() => answer(false)} disabled={!!busy || (started ? text.trim().length < 2 : descLen < MIN_DESCRIPTION_CHARS)}>
                  {busy === 'answer' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {started ? 'Відповісти' : 'Надіслати опис'}
                </Button>
              </div>
            </div>
            {started && !skipOk && (
              <p className="text-xs text-muted-foreground">
                «Пропустити питання» стане доступним, коли опишете: {stillRequired.map(t => t.label.toLowerCase()).join(' і ')}.
              </p>
            )}
            {busy === 'answer' && <p className="text-xs text-muted-foreground">MiSKA аналізує відповідь…</p>}
          </CardContent>
        </Card>
      )}

      {step === 2 && proposal && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Sparkles className="h-5 w-5" /> Ваша панель
            </CardTitle>
            <CardDescription>
              MiSKA визначила галузь: <strong>{proposal.analysis.industryLabel}</strong>. Перевірте запропоновані модулі – увімкнути чи вимкнути їх можна зараз і будь-коли пізніше (Налаштування → «Налаштування програми» → Модулі програми).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {proposal.analysis.summary && <p className="rounded-lg bg-muted/50 p-3 text-sm">{proposal.analysis.summary}</p>}

            {recommended.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Модулі, рекомендовані для вашої фірми</p>
                <ul className="divide-y rounded-lg border">{recommended.map(moduleRow)}</ul>
              </div>
            )}
            {others.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Інші модулі</p>
                <ul className="divide-y rounded-lg border">{others.map(moduleRow)}</ul>
              </div>
            )}

            <div className="space-y-2">
              <p className="flex items-center gap-1.5 text-sm font-medium">
                <Clock className="h-4 w-4" /> Незабаром у MiSK
              </p>
              <p className="text-xs text-muted-foreground">
                Цих модулів ще немає. Позначте «Хочу цей модуль», і команда MiSK спершу створить ті, що найбільше потрібні клієнтам. Ми повідомимо, коли вони будуть готові.
              </p>
              {proposedUpcoming.length > 0 && (
                <ul className="divide-y rounded-lg border border-primary/40">{proposedUpcoming.map(u => upcomingRow(u.key, u.reason))}</ul>
              )}
              {showAllUpcoming || !proposedUpcoming.length ? (
                <ul className="divide-y rounded-lg border">{otherUpcoming.map(m => upcomingRow(m.key, null))}</ul>
              ) : (
                <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => setShowAllUpcoming(true)}>
                  Показати всі модулі в розробці ({otherUpcoming.length})
                </Button>
              )}
              <div className="space-y-1.5 pt-1">
                <Label htmlFor="onb-other-needs">Чого вам ще бракує в програмі? (необов’язково)</Label>
                <VoiceTextarea
                  value={otherNeeds}
                  onChange={setOtherNeeds}
                  disabled={!!busy}
                  rows={3}
                  placeholder="Напр. SMS-нагадування клієнтам про перевзування, фото авто під час прийому…"
                />
              </div>
            </div>

            {proposal.features.length > 0 && (
              <div className="space-y-1">
                <p className="text-sm font-medium">Вам також знадобиться</p>
                <ul className="flex flex-wrap gap-2">
                  {proposal.features.map(f => (
                    <li key={f.id}>
                      <Badge variant="outline">{f.label}</Badge>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {proposal.shortcuts.some(Boolean) && (
              <label className="flex items-start gap-3 rounded-lg border p-3">
                <Checkbox checked={applyShortcuts} onCheckedChange={v => setApplyShortcuts(v === true)} className="mt-0.5" />
                <span className="text-sm">
                  <span className="font-medium">Додати ярлики у верхню панель: </span>
                  {proposal.shortcuts
                    .filter(Boolean)
                    .map(s => s!.title)
                    .join(', ')}
                  <span className="block text-xs text-muted-foreground">
                    Лише якщо у вас ще немає власних ярликів. Змінити їх можна кнопкою «+» у верхній панелі.
                  </span>
                </span>
              </label>
            )}

            {proposal.analysis.missing.length > 0 && (
              <p className="text-xs text-muted-foreground">
                З вашого опису ми також записали потреби, яких у програмі ще немає: {proposal.analysis.missing.join(', ')}. Ми передали їх команді MiSK.
              </p>
            )}

            <div className="flex flex-wrap justify-between gap-2">
              <Button variant="ghost" onClick={restart} disabled={!!busy}>
                Розповісти заново
              </Button>
              <Button onClick={finish} disabled={!!busy}>
                {busy === 'finish' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
                {row.status === 'completed' ? 'Зберегти зміни' : 'Завершити й перейти до панелі'}
              </Button>
            </div>
            {embedded && (
              <p className="text-xs text-muted-foreground">
                Модулі можна змінити також у{' '}
                <Link href="/settings/program" className="underline">
                  Налаштуваннях програми
                </Link>
                .
              </p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
