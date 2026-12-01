/** Kroki konfiguracji konta firmy pokazywane na pulpicie klienta (pasek „Dokończ konfigurację”). */

export interface SetupFacts {
  ksefConnected: boolean
  /** Klient zaczął łączyć KSeF (zapisana integracja), ale uprawnienia jeszcze nie działają */
  ksefStarted: boolean
  companyComplete: boolean
  bankAccount: boolean
  emailInbox: boolean
}

export interface SetupStep {
  id: 'ksef' | 'company' | 'bank' | 'email'
  label: string
  hint: string
  done: boolean
  href: string
  action: string
}

export interface SetupStatus {
  steps: SetupStep[]
  done: number
  total: number
  percent: number
  ksefConnected: boolean
}

export function computeSetupSteps(f: SetupFacts, companyId: string): SetupStatus {
  const steps: SetupStep[] = [
    {
      id: 'ksef',
      label: 'Połączenie z KSeF',
      hint: f.ksefStarted
        ? 'Połączenie czeka na nadanie uprawnień w KSeF. Dokończ je, żeby faktury pobierały się same.'
        : 'Faktury zakupowe i sprzedażowe pobiorą się same, bez przesyłania ich księgowej.',
      done: f.ksefConnected,
      href: '/integrations/ksef/wizard',
      action: f.ksefStarted ? 'Dokończ połączenie' : 'Połącz z KSeF',
    },
    {
      id: 'company',
      label: 'Dane firmy',
      hint: 'NIP, adres i forma opodatkowania. Trafiają na faktury i do rozliczeń.',
      done: f.companyComplete,
      href: `/companies/${companyId}`,
      action: 'Uzupełnij dane',
    },
    {
      id: 'bank',
      label: 'Rachunek bankowy',
      hint: 'Numer konta na fakturach i do dopasowania wpłat.',
      done: f.bankAccount,
      href: '/settings/invoices',
      action: 'Dodaj rachunek',
    },
    {
      id: 'email',
      label: 'Adres e-mail do dokumentów',
      hint: 'Własny adres firmy (nazwa@dokumenty.mojasuperksiegowa.pl), na który przekażesz faktury i inne dokumenty z maila. Trafią prosto do aplikacji.',
      done: f.emailInbox,
      href: '/settings/email',
      action: 'Pokaż adres',
    },
  ]
  const done = steps.filter(s => s.done).length
  return { steps, done, total: steps.length, percent: Math.round((done / steps.length) * 100), ksefConnected: f.ksefConnected }
}
