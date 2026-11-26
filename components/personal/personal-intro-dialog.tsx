'use client'

import { useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { CheckCircle2, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/lib/context'
import { usePersonal } from '@/lib/personal/use-personal'
import { CreatePersonalDialog } from './create-personal-dialog'

/**
 * Jednorazowe okienko po zalogowaniu: „Rozlicz własne podatki”. Każdy użytkownik widzi je raz
 * (zapamiętane w bazie, więc nie wraca na innym komputerze). Nie pokazujemy go osobom, które mają już konto prywatne.
 */
export function PersonalIntroDialog() {
  const pathname = usePathname()
  const router = useRouter()
  const { currentUser } = useApp()
  const { loaded, ready, account, introSeen, markIntroSeen } = usePersonal()
  const [dismissed, setDismissed] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  // Nie nakładamy się na okno zgody na politykę prywatności: chwila zwłoki i czekamy na jej przyjęcie
  const [privacyFree, setPrivacyFree] = useState(false)
  useEffect(() => {
    let privacyOpen = !!(window as unknown as { __skPrivacyOpen?: boolean }).__skPrivacyOpen
    let waited = false
    const update = () => setPrivacyFree(waited && !privacyOpen)
    const onPrivacy = (e: Event) => {
      privacyOpen = !!(e as CustomEvent<boolean>).detail
      update()
    }
    window.addEventListener('sk:privacy', onPrivacy)
    const t = setTimeout(() => {
      waited = true
      update()
    }, 1500)
    return () => {
      window.removeEventListener('sk:privacy', onPrivacy)
      clearTimeout(t)
    }
  }, [])
  const show = privacyFree && loaded && ready && !account && !introSeen && !dismissed && !pathname?.startsWith('/prywatne')

  const close = (choice: string) => {
    setDismissed(true)
    markIntroSeen(choice)
  }

  return (
    <>
      <Dialog open={show} onOpenChange={o => !o && close('closed')}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <span className="mb-1 inline-flex w-fit items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
              <Sparkles className="h-3.5 w-3.5" /> Nowość
            </span>
            <DialogTitle className="text-xl">Rozlicz własne podatki w Mojej Super Księgowej</DialogTitle>
            <DialogDescription>
              Załóż bezpłatne konto prywatne, niezwiązane z żadną firmą. Przełączysz się na nie jednym kliknięciem u góry ekranu.
            </DialogDescription>
          </DialogHeader>
          <ul className="space-y-2 text-sm">
            {[
              'PIT-37, PIT-36, PIT-38 i PIT-28 z policzonym zwrotem albo dopłatą',
              'Wgraj PIT-11 albo PIT-8C, a MiSKA sama odczyta kwoty',
              'Historia Twoich zeznań i UPO z poprzednich lat w jednym miejscu',
              'Ulgi: na dzieci, IKZE, internet, darowizny, wspólne rozliczenie z małżonkiem',
            ].map(t => (
              <li key={t} className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> {t}</li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            Wkrótce: wysyłka zeznania prosto do urzędu skarbowego. Twoje prywatne dane widzisz tylko Ty.
          </p>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="ghost" onClick={() => close('later')}>Może później</Button>
            <Button onClick={() => { close('create_clicked'); setCreateOpen(true) }}>Załóż konto prywatne</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <CreatePersonalDialog open={createOpen} onOpenChange={setCreateOpen} defaultName={currentUser?.name} onCreated={() => router.push('/prywatne')} />
    </>
  )
}
