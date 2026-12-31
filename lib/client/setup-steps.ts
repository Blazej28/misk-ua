import { KSEF_ENABLED } from '@/lib/country/ua/pl-only'
/** Kroki konfiguracji konta firmy pokazywane na pulpicie klienta (pasek „Dokończ konfigurację”). */

export interface SetupFacts {
  ksefConnected: boolean
  /** Klient zaczął łączyć KSeF (zapisana integracja), ale uprawnienia jeszcze nie działają */
  ksefStarted: boolean
  companyComplete: boolean
  bankAccount: boolean
  emailInbox: boolean
  /** Adres firmy do dokumentów, gdy już nadany (pokazywany w podpowiedzi) */
  emailAddress?: string | null
}

export interface SetupStep {
  id: 'ksef' | 'company' | 'bank' | 'email'
  label: string
  hint: string
  done: boolean
  href: string
  action: string
  /** Drugi przycisk przy kroku (np. „Połącz z bankiem” obok „Dodaj rachunek”) */
  alt?: { href: string; action: string }
}

export interface SetupStatus {
  steps: SetupStep[]
  done: number
  total: number
  percent: number
  ksefConnected: boolean
}

export function computeSetupSteps(f: SetupFacts, companyId: string): SetupStatus {
  const all: SetupStep[] = [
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
      label: 'Дані компанії',
      hint: 'Код ЄДРПОУ або РНОКПП, адреса і система оподаткування. Потрапляють у рахунки й розрахунки.',
      done: f.companyComplete,
      href: `/companies/${companyId}`,
      action: 'Заповнити дані',
    },
    {
      id: 'bank',
      label: 'Рахунок у банку',
      hint: 'IBAN у рахунках і для зіставлення оплат.',
      done: f.bankAccount,
      href: '/settings/invoices',
      action: 'Додати рахунок',
    },
    {
      id: 'email',
      label: 'Adres e-mail do dokumentów',
      hint: f.emailAddress
        ? `Adres Twojej firmy: ${f.emailAddress}. Przekaż na niego faktury i inne dokumenty z maila, trafią prosto do aplikacji.`
        : 'Własny adres firmy do dokumentów, na który przekażesz faktury i inne dokumenty z maila. Trafią prosto do aplikacji.',
      done: f.emailInbox,
      href: '/settings/email',
      action: 'Pokaż adres',
    },
  ]
  const steps = KSEF_ENABLED ? all : all.filter(s => s.id !== 'ksef')
  const done = steps.filter(s => s.done).length
  return {
    steps,
    done,
    total: steps.length,
    percent: Math.round((done / steps.length) * 100),
    ksefConnected: f.ksefConnected,
  }
}
