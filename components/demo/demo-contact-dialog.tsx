'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, Loader2, PhoneCall } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { promptDue, readPrompt, writePrompt } from '@/lib/demo/contact-timer'
import { useLanguage } from '@/components/language-provider'
import { cn } from '@/lib/utils'

const TICK_SECONDS = 5

/** Nie wyskakujemy na inne okno ani w trakcie pisania. */
function personIsBusy(): boolean {
  if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return true
  const el = document.activeElement
  return el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
}

/** Stan okienka „Porozmawiajmy o Twojej firmie” dla osoby w demo (bez userId nic nie robi). */
export function useDemoContactPrompt(userId: string | undefined) {
  const [open, setOpen] = useState(false)
  const [info, setInfo] = useState({ available: false, ask: false, needs: '' })

  useEffect(() => {
    if (!userId) return setInfo({ available: false, ask: false, needs: '' })
    let alive = true
    fetch('/api/demo/contact', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(j => alive && j && setInfo({ available: j.available === true, ask: j.ask === true, needs: j.needs ?? '' }))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [userId])

  const { ask } = info
  useEffect(() => {
    if (!userId || !ask || open) return
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      const prev = readPrompt(userId)
      const s = { ...prev, seconds: prev.seconds + TICK_SECONDS }
      if (promptDue(s) && !personIsBusy()) {
        writePrompt(userId, { ...s, shown: s.shown + 1 })
        setOpen(true)
      } else writePrompt(userId, s)
    }, TICK_SECONDS * 1000)
    return () => clearInterval(t)
  }, [userId, ask, open])

  const show = useCallback(() => setOpen(true), [])
  const close = useCallback(() => setOpen(false), [])
  const sent = useCallback(() => {
    if (userId) writePrompt(userId, { ...readPrompt(userId), done: true })
    setInfo(i => ({ ...i, ask: false }))
  }, [userId])

  return { open, show, close, sent, available: info.available, needs: info.needs }
}

const TIMES = ['any', 'morning', 'afternoon'] as const

/** Teksty okienka (uk domyślny, ru, en); data-no-i18n, nie przechodzą przez słownik z polskiego. */
const T = {
  uk: {
    any: 'Будь-коли',
    morning: 'Зранку, 8–12',
    afternoon: 'Після обіду, 12–16',
    errContact: 'Вкажіть номер телефону або e-mail',
    errConsent: 'Позначте згоду на контакт',
    errSave: 'Не вдалося зберегти контакт. Спробуйте ще раз за хвилину.',
    errNet: 'Немає зв’язку. Спробуйте ще раз.',
    thanks: 'Дякуємо, ваш контакт у нас',
    thanksText:
      'Ми зв’яжемося з вами в робочий день між 8:00 і 16:00. Демо залишається відкритим, можете дивитися далі.',
    back: 'Повернутися до демо',
    title: 'Поговорімо про вашу фірму',
    lead: 'Залиште контакт: ми зателефонуємо, запитаємо, що вам потрібно, і підберемо програму для вашої фірми. Розмова ні до чого не зобов’язує.',
    contact: 'Телефон або e-mail',
    phPhone: 'напр. 050 123 45 67',
    name: 'Ім’я (необов’язково)',
    needs: 'Чим ви займаєтеся і що вам потрібно? (необов’язково)',
    phNeeds: 'Напр. ремонтна фірма, 6 осіб, хочу стежити за витратами об’єктів і рахунками',
    when: 'Коли зателефонувати?',
    consent1: 'Погоджуюся на зв’язок телефоном і e-mail щодо програми MiSK (',
    consentLink: 'політика конфіденційності',
    notNow: 'Не зараз',
    send: 'Прошу зателефонувати',
  },
  ru: {
    any: 'В любое время',
    morning: 'Утром, 8–12',
    afternoon: 'После обеда, 12–16',
    errContact: 'Укажите номер телефона или e-mail',
    errConsent: 'Отметьте согласие на контакт',
    errSave: 'Не удалось сохранить контакт. Попробуйте ещё раз через минуту.',
    errNet: 'Нет связи. Попробуйте ещё раз.',
    thanks: 'Спасибо, ваш контакт у нас',
    thanksText: 'Мы свяжемся с вами в рабочий день между 8:00 и 16:00. Демо остаётся открытым, можете смотреть дальше.',
    back: 'Вернуться в демо',
    title: 'Поговорим о вашей фирме',
    lead: 'Оставьте контакт: мы позвоним, спросим, что вам нужно, и подберём программу для вашей фирмы. Разговор ни к чему не обязывает.',
    contact: 'Телефон или e-mail',
    phPhone: 'напр. 050 123 45 67',
    name: 'Имя (необязательно)',
    needs: 'Чем вы занимаетесь и что вам нужно? (необязательно)',
    phNeeds: 'Напр. ремонтная фирма, 6 человек, хочу следить за расходами объектов и счетами',
    when: 'Когда позвонить?',
    consent1: 'Согласен(-на) на связь по телефону и e-mail по поводу программы MiSK (',
    consentLink: 'политика конфиденциальности',
    notNow: 'Не сейчас',
    send: 'Прошу позвонить',
  },
  en: {
    any: 'Any time',
    morning: 'Morning, 8–12',
    afternoon: 'Afternoon, 12–16',
    errContact: 'Enter a phone number or e-mail',
    errConsent: 'Please tick the consent to be contacted',
    errSave: 'Could not save your contact. Please try again in a moment.',
    errNet: 'No connection. Please try again.',
    thanks: 'Thank you, we have your contact',
    thanksText:
      'We will get back to you on a working day between 8:00 and 16:00. The demo stays open, you can keep looking around.',
    back: 'Back to the demo',
    title: 'Let’s talk about your company',
    lead: 'Leave your contact details: we will call, ask what you need and match the program to your company. No strings attached.',
    contact: 'Phone or e-mail',
    phPhone: 'e.g. 050 123 45 67',
    name: 'First name (optional)',
    needs: 'What do you do and what do you need? (optional)',
    phNeeds: 'E.g. renovation company, 6 people, I want to track site costs and invoices',
    when: 'When should we call?',
    consent1: 'I agree to be contacted by phone and e-mail about MiSK (',
    consentLink: 'privacy policy',
    notNow: 'Not now',
    send: 'Please call me',
  },
} as const

function useTexts() {
  const { lang } = useLanguage()
  return T[lang === 'ru' || lang === 'en' ? lang : 'uk']
}

interface Props {
  open: boolean
  initialNeeds: string
  onClose: () => void
  onSent: () => void
}

export function DemoContactDialog({ open, initialNeeds, onClose, onSent }: Props) {
  return (
    <Dialog open={open} onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg" data-no-i18n>
        <ContactForm initialNeeds={initialNeeds} onClose={onClose} onSent={onSent} />
      </DialogContent>
    </Dialog>
  )
}

function ContactForm({ initialNeeds, onClose, onSent }: Omit<Props, 'open'>) {
  const t = useTexts()
  const [needs, setNeeds] = useState(initialNeeds)
  const [name, setName] = useState('')
  const [contact, setContact] = useState('')
  const [callTime, setCallTime] = useState<(typeof TIMES)[number]>('any')
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!contact.trim()) return setError(t.errContact)
    if (!consent) return setError(t.errConsent)
    setBusy(true)
    try {
      const r = await fetch('/api/demo/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ needs, name, contact, callTime, consent }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) setError(j.error ?? t.errSave)
      else {
        setDone(true)
        onSent()
      }
    } catch {
      setError(t.errNet)
    }
    setBusy(false)
  }

  if (done)
    return (
      <>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-primary" /> {t.thanks}
          </DialogTitle>
          <DialogDescription>{t.thanksText}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button onClick={onClose}>{t.back}</Button>
        </DialogFooter>
      </>
    )

  return (
    <form onSubmit={submit} className="space-y-4">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <PhoneCall className="h-5 w-5 text-primary" /> {t.title}
        </DialogTitle>
        <DialogDescription>{t.lead}</DialogDescription>
      </DialogHeader>

      <div className="space-y-1.5">
        <Label htmlFor="dc-contact">{t.contact}</Label>
        <Input
          id="dc-contact"
          value={contact}
          onChange={e => setContact(e.target.value)}
          autoComplete="tel"
          maxLength={200}
          placeholder={t.phPhone}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="dc-name">{t.name}</Label>
        <Input
          id="dc-name"
          value={name}
          onChange={e => setName(e.target.value)}
          autoComplete="given-name"
          maxLength={120}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="dc-needs">{t.needs}</Label>
        <Textarea
          id="dc-needs"
          rows={3}
          maxLength={3000}
          value={needs}
          onChange={e => setNeeds(e.target.value)}
          placeholder={t.phNeeds}
        />
      </div>
      <fieldset className="space-y-1.5">
        <legend className="text-sm font-medium">{t.when}</legend>
        <div className="flex flex-wrap gap-2">
          {TIMES.map(id => (
            <Button
              key={id}
              type="button"
              size="sm"
              variant="outline"
              aria-pressed={callTime === id}
              className={cn(callTime === id && 'border-primary bg-primary/10 text-primary hover:text-primary')}
              onClick={() => setCallTime(id)}
            >
              {t[id]}
            </Button>
          ))}
        </div>
      </fieldset>
      <div className="flex items-start gap-2">
        <Checkbox
          id="dc-consent"
          className="mt-0.5"
          checked={consent}
          onCheckedChange={v => {
            setConsent(v === true)
            setError(null)
          }}
        />
        <Label htmlFor="dc-consent" className="block text-xs font-normal leading-relaxed text-muted-foreground">
          {t.consent1}
          <Link href="/polityka-prywatnosci" target="_blank" className="underline">
            {t.consentLink}
          </Link>
          ).
        </Label>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
          {t.notNow}
        </Button>
        <Button type="submit" disabled={busy}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {t.send}
        </Button>
      </DialogFooter>
    </form>
  )
}
