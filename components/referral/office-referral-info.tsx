'use client'

import { Copy, Info } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'

/** Gotowa wiadomość dla klienta z linkiem polecającym biura (do wklejenia w e-mail, SMS albo WhatsApp). */
export function officeClientMessage(link: string) {
  return (
    `Dzień dobry,\n\nzapraszam do MiSK – programu, w którym wysyła Pani/Pan mi dokumenty, faktury i wyciągi, ` +
    `a ja od razu widzę, czego brakuje. Mniej gonienia, więcej czasu dla nas obojga.\n\n` +
    `Wystarczy otworzyć link albo zeskanować kod QR i wybrać „Chcę być klientem tego biura”: ` +
    `po rejestracji Pani/Pana firma od razu będzie u mnie, a pisać do mnie można w „Wiadomościach”.\n\n${link}\n\nPozdrawiam`
  )
}

/**
 * Wyjaśnienie dla księgowej/biura w Programie polecającym: zaproszenie do firmy przypina klienta zawsze,
 * link/QR daje wybór („klient tego biura” albo „mam swoją księgową”), a prowizja liczy się w obu przypadkach.
 */
export function OfficeReferralInfo({ link }: { link: string }) {
  return (
    <div className="space-y-2 rounded-md border border-sky-500/30 bg-sky-500/5 p-3 text-sm">
      <p className="flex items-center gap-1 font-medium">
        <Info className="h-4 w-4 text-sky-700 dark:text-sky-400" /> Jak przypisują się Twoi klienci
      </p>
      <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
        <li>
          <strong>Zaproszenie od Ciebie do firmy</strong> albo „Mój link” biura: klient po rejestracji jest zawsze
          przypisany do Ciebie.
        </li>
        <li>
          <strong>Ten link albo kod QR</strong> (np. z wizytówki): klient widzi stronę powitalną z Twoim imieniem i
          wybiera „Chcę być klientem tego biura” (od razu jesteś jego główną księgową i dostajesz e-mail) albo „Mam już
          swoją księgową” (firma nie trafia do Ciebie).
        </li>
        <li>
          <strong>Prowizja z programu polecającego liczy się dla Ciebie w obu przypadkach</strong> – także gdy klient ma
          swoją księgową, a nawet gdy z linku założy konto inne biuro.
        </li>
      </ul>
      <Button
        size="sm"
        variant="outline"
        onClick={async () => {
          await navigator.clipboard.writeText(officeClientMessage(link)).catch(() => undefined)
          toast.success('Skopiowano wiadomość do klienta')
        }}
      >
        <Copy className="mr-1 h-4 w-4" /> Kopiuj wiadomość do klienta
      </Button>
    </div>
  )
}
