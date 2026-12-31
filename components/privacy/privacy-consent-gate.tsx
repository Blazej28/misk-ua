'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ShieldCheck } from 'lucide-react'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { consentFrom, consentRetryMs } from '@/lib/privacy/consent-state'

/**
 * Okno akceptacji polityki prywatności. Pokazuje się po zalogowaniu, dopóki użytkownik
 * nie zaakceptuje bieżącej wersji. Akceptacja jest zapisywana w bazie (privacy_consents).
 */
export function PrivacyConsentGate() {
  const [version, setVersion] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [checked, setChecked] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Inne okienka po zalogowaniu (np. „Rozlicz własne podatki”) czekają, aż ta zgoda zostanie przyjęta
  useEffect(() => {
    try {
      ;(window as unknown as { __skPrivacyOpen?: boolean }).__skPrivacyOpen = open
      window.dispatchEvent(new CustomEvent('sk:privacy', { detail: open }))
    } catch {
      /* brak window */
    }
  }, [open])

  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    // Nie udało się sprawdzić (błąd serwera, brak sieci) – program działa dalej, a my pytamy ponownie, coraz rzadziej
    const check = async (attempt: number) => {
      let data: unknown = null
      try {
        const r = await fetch('/api/privacy-consent', { cache: 'no-store' })
        if (r.status === 401) return
        if (r.ok) data = await r.json()
      } catch {
        /* brak sieci */
      }
      if (!alive) return
      const status = consentFrom(data)
      if (status === 'unknown') {
        timer = setTimeout(() => void check(attempt + 1), consentRetryMs(attempt))
        return
      }
      setVersion((data as { version: string }).version)
      setOpen(status === 'not_accepted')
    }
    void check(0)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [])

  async function accept() {
    setSaving(true)
    setError(null)
    try {
      const r = await fetch('/api/privacy-consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version }),
      })
      const d = await r.json().catch(() => null)
      if (!r.ok || !d?.success) throw new Error(d?.error || 'Nie udało się zapisać zgody')
      setOpen(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <AlertDialog open={open}>
      <AlertDialogContent className="max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            Ochrona Twoich danych
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-sm">
              <p>
                Dane Twojej firmy, faktury i dane osobowe przechowujemy w naszej zamkniętej bazie. Nie sprzedajemy ich i
                nie udostępniamy nikomu poza usługami potrzebnymi do działania aplikacji.
              </p>
              <p>
                Gdy korzystasz z odczytu dokumentów lub asystenta MiSKa, potrzebny fragment trafia do modelu AI tylko na
                czas odpowiedzi. Dostawcy AI <strong>nie trenują modeli na Twoich danych</strong>, a my wymagamy od
                nich, żeby nie zapisywali treści zapytań.
              </p>
              <p>
                Szczegóły, w tym Twoje prawa z RODO, są w{' '}
                <Link href="/polityka-prywatnosci" target="_blank" className="font-medium text-primary underline">
                  polityce prywatności
                </Link>
                . Zasady korzystania z programu opisuje{' '}
                <Link href="/regulamin" target="_blank" className="font-medium text-primary underline">
                  regulamin
                </Link>
                , a przetwarzanie danych Twojej firmy w naszym imieniu{' '}
                <Link href="/umowa-powierzenia" target="_blank" className="font-medium text-primary underline">
                  umowa powierzenia
                </Link>
                .
              </p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <label
          className={`flex cursor-pointer items-start gap-3 rounded-md border-2 p-3 text-sm font-medium text-foreground transition-colors ${
            checked
              ? 'border-primary bg-primary/10'
              : 'border-primary/50 bg-primary/5 hover:border-primary hover:bg-primary/10'
          }`}
        >
          <Checkbox
            checked={checked}
            onCheckedChange={v => setChecked(v === true)}
            className="mt-0.5 size-5 border-2 border-primary bg-white hover:border-primary"
          />
          <span>Akceptuję regulamin wraz z umową powierzenia oraz zapoznałem(-am) się z polityką prywatności.</span>
        </label>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <AlertDialogFooter>
          <Button onClick={accept} disabled={!checked || saving || !version}>
            {saving ? 'Zapisuję…' : 'Akceptuję'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
