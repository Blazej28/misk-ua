'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Building2, CheckCircle2, Clock, Gift, Loader2, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { proposalLabel, type Proposal } from '@/lib/onboarding/rules'
import { mergeCoverage, type Coverage, type TopicKey } from '@/lib/onboarding/interview'
import { UPCOMING_MODULES, upcomingModule } from '@/lib/onboarding/upcoming'
import { refreshCompanyAccess } from '@/lib/use-company-access'
import { cn } from '@/lib/utils'
import { ADDON_PRICES_LINE } from '@/components/modules/package-addons'
import { addonsPrice } from '@/lib/modules/addons'
import { InterviewStep, type ChatTurn } from './interview-step'
import { OnboardingSteps, StepIcon } from './onboarding-steps'
import { VoiceTextarea } from './voice-textarea'

interface Row {
  status: string
  required: boolean
  company_confirmed_at: string | null
  conversation: ChatTurn[]
  suggested_modules: Proposal | null
  interview?: { coverage: Partial<Coverage>; topic?: TopicKey | null } | null
  module_wishes?: { keys: string[]; other: string | null } | null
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

export function OnboardingWizard({
  companyId,
  embedded = false,
  onDone,
}: {
  companyId: string
  embedded?: boolean
  onDone?: () => void
}) {
  const [loading, setLoading] = useState(true)
  const [row, setRow] = useState<Row | null>(null)
  const [company, setCompany] = useState<CompanyData | null>(null)
  const [step, setStep] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  const [form, setForm] = useState({
    name: '',
    regon: '',
    address: '',
    postalCode: '',
    city: '',
    vatPayer: true,
    bank: '',
    activityCode: '',
  })
  const [text, setText] = useState('')
  const [choice, setChoice] = useState<Record<string, boolean>>({})
  const [applyShortcuts, setApplyShortcuts] = useState(true)
  /** Moduły spoza pakietu firmy: 2 miesiące za darmo, potem dopłata. */
  const [addons, setAddons] = useState<string[]>([])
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
      const res = await fetch(`/api/onboarding?companyId=${encodeURIComponent(companyId)}&full=1`, {
        cache: 'no-store',
      })
      const d = await res.json()
      let r: Row | null = d.row ?? null
      if (!r && d.canComplete) r = (await post(companyId, { action: 'start' })).row
      setRow(r)
      fillWishes(r)
      setAddons(Array.isArray(d.addons) ? d.addons : [])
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

  // Panel od razu, opis później: na pulpicie zostaje karta „Dopasuj panel do swojej firmy”
  const later = () =>
    run('later', async () => {
      await post(companyId, { action: 'later' })
      if (onDone) onDone()
      else window.location.assign('/')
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
    return (
      <p className="py-10 text-center text-sm text-muted-foreground">
        Початкове налаштування фірми заповнює власник або адміністратор фірми.
      </p>
    )
  }

  const conversation = row.conversation ?? []
  const proposal = row.suggested_modules
  const coverage = mergeCoverage(row.interview?.coverage)
  const proposedUpcoming = proposal?.upcoming ?? []
  const otherUpcoming = UPCOMING_MODULES.filter(m => !proposedUpcoming.some(u => u.key === m.key))
  const isAddon = (key: string) => addons.includes(key)
  const recommended = proposal?.modules.filter(m => m.on && !isAddon(m.key)) ?? []
  const extra = proposal?.modules.filter(m => m.on && isAddon(m.key)) ?? []
  const chosenAddons = addons.filter(k => choice[k]).length
  const others = proposal?.modules.filter(m => !m.on) ?? []
  const moduleRow = (m: { key: string; reason: string }) => (
    <li key={m.key} className="flex items-start justify-between gap-3 p-3">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
          {proposalLabel(m.key)}
          {isAddon(m.key) && (
            <span className="rounded-full bg-emerald-100 px-2 text-xs font-medium text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-200">
              2 miesiące za darmo
            </span>
          )}
        </p>
        <p className="text-xs text-muted-foreground">{m.reason}</p>
      </div>
      <Switch
        checked={!!choice[m.key]}
        onCheckedChange={v => setChoice(c => ({ ...c, [m.key]: v }))}
        aria-label={proposalLabel(m.key)}
      />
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
          <Switch
            checked={!!wishes[key]}
            onCheckedChange={v => setWishes(w => ({ ...w, [key]: v }))}
            aria-label={`Хочу цей модуль: ${m.label}`}
          />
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

      <OnboardingSteps steps={STEPS} step={step} disabled={!!busy} onSelect={setStep} />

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
                <Input aria-label="ЄДРПОУ / РНОКПП" value={company?.nip ?? ''} disabled />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="onb-address">Вулиця і номер</Label>
                <Input
                  id="onb-address"
                  value={form.address}
                  onChange={e => setForm({ ...form, address: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="onb-postal">Індекс</Label>
                <Input
                  id="onb-postal"
                  placeholder="00000"
                  value={form.postalCode}
                  onChange={e => setForm({ ...form, postalCode: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="onb-city">Населений пункт</Label>
                <Input id="onb-city" value={form.city} onChange={e => setForm({ ...form, city: e.target.value })} />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="onb-bank">IBAN для рахунків (необов’язково)</Label>
                <Input
                  id="onb-bank"
                  placeholder="UA00 0000 0000 0000 0000 0000 0000 0"
                  value={form.bank}
                  onChange={e => setForm({ ...form, bank: e.target.value })}
                />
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
              <p className="text-xs text-muted-foreground">
                Код є у виписці з ЄДР. Якщо не знаєте його, переходьте далі: ваш опис важливіший за КВЕД.
              </p>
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
        <InterviewStep
          conversation={conversation}
          coverage={coverage}
          topic={row.interview?.topic ?? null}
          text={text}
          onText={setText}
          busy={busy}
          onBack={() => setStep(0)}
          onRestart={restart}
          onAnswer={answer}
          onLater={row.required && row.status !== 'completed' ? later : undefined}
        />
      )}

      {step === 2 && proposal && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Sparkles className="h-5 w-5" /> Ваша панель
            </CardTitle>
            <CardDescription>
              MiSKA визначила галузь: <strong>{proposal.analysis.industryLabel}</strong>. Перевірте запропоновані модулі
              – увімкнути чи вимкнути їх можна зараз і будь-коли пізніше (Налаштування → «Налаштування програми» →
              Модулі програми).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {proposal.analysis.summary && (
              <p className="rounded-lg bg-muted/50 p-3 text-sm">{proposal.analysis.summary}</p>
            )}

            {recommended.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Модулі, рекомендовані для вашої фірми</p>
                <ul className="divide-y rounded-lg border">{recommended.map(moduleRow)}</ul>
              </div>
            )}
            {extra.length > 0 && (
              <div className="space-y-3 rounded-xl border-2 border-emerald-500 bg-emerald-50 p-4 dark:border-emerald-700 dark:bg-emerald-950/30">
                <div>
                  <p className="flex items-center gap-2 font-semibold">
                    <Gift className="h-5 w-5 text-emerald-700 dark:text-emerald-400" /> MiSKa proponuje dodatkowe moduły
                  </p>
                  <p className="text-sm">
                    Pasują do Twojego opisu. Sprawdź je przez 2 miesiące za darmo. Potem zdecydujesz, które zostają.
                  </p>
                </div>
                <ul className="divide-y rounded-lg border bg-card">{extra.map(moduleRow)}</ul>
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
                Цих модулів ще немає. Позначте «Хочу цей модуль», і команда MiSK спершу створить ті, що найбільше
                потрібні клієнтам. Ми повідомимо, коли вони будуть готові.
              </p>
              {proposedUpcoming.length > 0 && (
                <ul className="divide-y rounded-lg border border-primary/40">
                  {proposedUpcoming.map(u => upcomingRow(u.key, u.reason))}
                </ul>
              )}
              {showAllUpcoming || !proposedUpcoming.length ? (
                <ul className="divide-y rounded-lg border">{otherUpcoming.map(m => upcomingRow(m.key, null))}</ul>
              ) : (
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto p-0"
                  onClick={() => setShowAllUpcoming(true)}
                >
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

            {addons.length > 0 && (
              <div className="space-y-1 rounded-lg border p-3 text-sm">
                {chosenAddons > 0 ? (
                  <p className="font-semibold">
                    {`Wybrane dodatkowe moduły: ${chosenAddons}. Teraz 0 грн, po 2 miesiącach ${addonsPrice(chosenAddons)} грн netto miesięcznie, jeśli zostawisz wszystkie.`}
                  </p>
                ) : (
                  <p className="font-semibold">Nie wybrano dodatkowych modułów.</p>
                )}
                <p className="text-muted-foreground">{`W zestawie taniej: ${ADDON_PRICES_LINE}.`}</p>
                <p className="text-muted-foreground">
                  Bez Twojej zgody nic nie naliczymy. Moduł, którego nie potwierdzisz, po 2 miesiącach sam się wyłączy,
                  a dane zostaną.
                </p>
              </div>
            )}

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
                <Checkbox
                  checked={applyShortcuts}
                  onCheckedChange={v => setApplyShortcuts(v === true)}
                  className="mt-0.5"
                />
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
                З вашого опису ми також записали потреби, яких у програмі ще немає:{' '}
                {proposal.analysis.missing.join(', ')}. Ми передали їх команді MiSK.
              </p>
            )}

            <div className="flex flex-wrap justify-between gap-2">
              <Button variant="ghost" onClick={restart} disabled={!!busy}>
                Розповісти заново
              </Button>
              <Button onClick={finish} disabled={!!busy}>
                {busy === 'finish' ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="mr-2 h-4 w-4" />
                )}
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
