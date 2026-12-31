'use client'

import { ArrowRight, Check, Loader2, Sparkles } from 'lucide-react'
import { useLanguage } from '@/components/language-provider'
import { demoKindText, type DemoKind } from '@/lib/demo/kinds'
import { matchNeeds } from '@/lib/demo/match'
import d from './demo.module.css'

const T = {
  uk: {
    q: 'Чим ви займаєтеся?',
    hint: 'Напишіть два речення про компанію і про те, що вам потрібно. Ми підберемо демо і ввімкнемо відповідні функції. Можна також одразу обрати демо нижче.',
    ph: 'Напр.: маю кондитерську і 4 працівників, потрібні рахунки, склад і календар податків',
    match: 'Підібрати демо',
    forYou: 'Демо для вас',
    near: 'найближче до вашої сфери, ваші функції ввімкнемо',
    unknown: 'Ми не розпізнали сферу діяльності. Оберіть найближче демо зі списку нижче, а ваш опис підбере решту.',
    on: 'Увімкнемо в демо',
    preparing: 'Готуємо демо-компанію…',
    enter: 'Увійти в підібране демо',
  },
  ru: {
    q: 'Чем вы занимаетесь?',
    hint: 'Напишите два предложения о компании и о том, что вам нужно. Мы подберём демо и включим подходящие функции. Можно также сразу выбрать демо ниже.',
    ph: 'Напр.: у меня кондитерская и 4 работника, нужны счета, склад и налоговый календарь',
    match: 'Подобрать демо',
    forYou: 'Демо для вас',
    near: 'ближе всего к вашей сфере, ваши функции включим',
    unknown:
      'Мы не распознали сферу деятельности. Выберите ближайшее демо из списка ниже, а ваше описание подберёт остальное.',
    on: 'Включим в демо',
    preparing: 'Готовим демо-компанию…',
    enter: 'Войти в подобранное демо',
  },
  en: {
    q: 'What does your business do?',
    hint: 'Write two sentences about the company and what you need (in Ukrainian or Russian). We will pick a demo and switch on the matching features. You can also choose a demo below right away.',
    ph: 'E.g. маю кондитерську і 4 працівників, потрібні рахунки і склад',
    match: 'Match a demo',
    forYou: 'Demo for you',
    near: 'closest to your industry, we will switch on your features',
    unknown:
      'We could not recognise the industry. Pick the closest demo from the list below; your description will do the rest.',
    on: 'We will switch on in the demo',
    preparing: 'Preparing your demo company…',
    enter: 'Enter the matched demo',
  },
}

/** Ile funkcji z opisu wymieniamy; resztę widać w demo. */
const MAX_FEATURES = 6

/**
 * Strona /demo: „Czym się zajmujesz?”. Z opisu dobieramy demo, funkcje i pakiet i od razu proponujemy wejście.
 * Pole jest dobrowolne: demo da się otworzyć samym wyborem branży.
 */
export function DemoNeedsBox({
  value,
  onChange,
  matched,
  onMatch,
  kind,
  busy,
  error,
  onEnter,
}: {
  value: string
  onChange: (v: string) => void
  /** Opis, dla którego kliknięto „Dopasuj demo” (pusty = jeszcze nie) */
  matched: string
  onMatch: () => void
  /** Wybrana branża (osoba może ją zmienić na kartach) */
  kind: DemoKind | null
  busy: boolean
  error: string | null
  onEnter: () => void
}) {
  const { lang: uiLang } = useLanguage()
  const lang = uiLang === 'ru' || uiLang === 'en' ? uiLang : 'uk'
  const t = T[lang]
  const m = matched ? matchNeeds(matched) : null
  const office = kind === 'biuro'
  const features = office ? [] : (m?.features ?? [])
  return (
    <section className={d.needs}>
      <form
        className={d.needsForm}
        onSubmit={e => {
          e.preventDefault()
          if (value.trim()) onMatch()
        }}
      >
        <label htmlFor="d-needs">{t.q}</label>
        <p className={d.hint}>{t.hint}</p>
        <div className={d.needsRow}>
          <textarea
            id="d-needs"
            rows={2}
            maxLength={2000}
            value={value}
            onChange={e => onChange(e.target.value)}
            placeholder={t.ph}
          />
          <button type="submit" className={d.needsBtn} disabled={busy || !value.trim()}>
            <Sparkles /> {t.match}
          </button>
        </div>
      </form>

      {m && (
        <div className={d.needsResult} role="status">
          <div>
            <b className={d.needsLabel}>{t.forYou}</b>
            {kind ? (
              <p>
                <strong>{demoKindText(kind, lang).title}</strong>
                {m.kind && !m.kind.exact && m.kind.kind === kind && <span className={d.needsMuted}>{t.near}</span>}
              </p>
            ) : (
              <p>{t.unknown}</p>
            )}
          </div>
          {features.length > 0 && (
            <div>
              <b className={d.needsLabel}>{t.on}</b>
              <ul className={d.points}>
                {features.slice(0, MAX_FEATURES).map(f => (
                  <li key={f.id}>
                    <Check /> <span>{f.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {kind && (
            <div className={d.needsEnter}>
              {error && (
                <p className={d.error} role="alert">
                  {error}
                </p>
              )}
              <button type="button" className={d.submit} onClick={onEnter} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : null}
                {busy ? t.preparing : t.enter}
                {!busy && <ArrowRight />}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
