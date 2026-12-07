'use client'

import Link from 'next/link'
import { CheckCircle2, EyeOff } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { accountingScope, companyFormSummary, SCOPE_SECTIONS } from '@/lib/tax-forms'
import type { Company } from '@/lib/types'

/**
 * Ustawienia programu → „Облік за формою фірми”: які розділи меню програма показує,
 * а які ховає, бо вони не стосуються форми фірми, оподаткування чи ПДВ (тексти UA одразу українською).
 */
export function FormScopeCard({ company }: { company: Company }) {
  const scope = accountingScope(company)
  const shown = SCOPE_SECTIONS.filter(s => scope[s.key])
  const hidden = SCOPE_SECTIONS.filter(s => !scope[s.key])
  return (
    <Card>
      <CardContent className="space-y-3 p-4 sm:p-5">
        <p className="text-sm">
          Форма фірми: <span className="font-semibold">{companyFormSummary(company)}</span>
          {company.vat_payer === false ? ' · без ПДВ' : ''}
        </p>
        {!scope.known ? (
          <p className="text-sm text-muted-foreground">
            Організаційно-правова форма й оподаткування не вказані, тому меню показує всі розділи обліку. Вкажіть їх, і залишиться лише потрібне.
          </p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          {shown.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">У меню</p>
              <ul className="space-y-1 text-sm">
                {shown.map(s => (
                  <li key={s.key} className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{s.label}</li>
                ))}
              </ul>
            </div>
          )}
          {hidden.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Приховано – не стосується цієї фірми</p>
              <ul className="space-y-1 text-sm text-muted-foreground">
                {hidden.map(s => (
                  <li key={s.key} className="flex items-start gap-2"><EyeOff className="mt-0.5 h-4 w-4 shrink-0" />{s.label}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Розділи добираються самі за формою фірми, оподаткуванням і ПДВ. Приховані пункти – у згорнутій групі «Не стосується цієї фірми» (меню Панелі бухгалтера і «Ще» на телефоні), а сторінку можна відкрити кнопкою «Все одно показати».
          Форму змінюють у <Link href="/companies" className="font-medium text-primary underline-offset-2 hover:underline">«Мої клієнти» → редагування фірми</Link>.
        </p>
      </CardContent>
    </Card>
  )
}
