'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { useApp } from '@/lib/context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmailAddressText } from '@/components/ui/email-address-text'
import { EmailInboxCard } from '@/components/invoicing/email-inbox-card'
import { InfoTip } from '@/components/personal/info-tip'
import { EmailSignaturesCard } from '@/components/settings/email-signatures-card'

/** Ustawienia → „Adres e-mail firmy”: adres firmy do dokumentów (np. kupcy@pl.misk.work), zmiana adresu i krótka instrukcja. */
export default function CompanyEmailSettingsPage() {
  const { activeCompany } = useApp()
  const [address, setAddress] = useState<string | null>(null)
  const addr = address ?? 'adres firmy'

  return (
    <div className="flex-1 space-y-6 p-6">
      <div>
        <Link href="/settings" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="mr-1 h-4 w-4" /> Ustawienia
        </Link>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">
          Adres e-mail firmy{' '}
          <InfoTip icon="help" label="Co tu widać?">
            Adres, na który Ty i Twoi kontrahenci wysyłacie dokumenty firmy. Wszystko, co przyjdzie, trafia prosto do
            aplikacji.
          </InfoTip>
        </h1>
      </div>

      {activeCompany ? (
        <EmailInboxCard
          key={`e-${activeCompany.id}`}
          companyId={activeCompany.id}
          className=""
          manageBlocked
          allowChange
          hideRecent
          onAddress={setAddress}
        />
      ) : (
        <p className="text-sm text-muted-foreground">Wybierz firmę, żeby zobaczyć jej adres.</p>
      )}

      {activeCompany && <EmailSignaturesCard key={`s-${activeCompany.id}`} companyId={activeCompany.id} />}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Jak to działa</CardTitle>
          <CardDescription>
            Do tego adresu nie trzeba się logować. To nie jest osobna skrzynka pocztowa, tylko „wrzutnia” do aplikacji.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p>
            <strong>1. Wysyłanie.</strong> Ze swojej zwykłej poczty (Gmail, Outlook, telefon) prześlij dalej maila z
            dokumentem na {address ? <EmailAddressText address={address} className="font-mono" /> : addr} albo podaj ten
            adres kontrahentom, np. jako adres do faktur.
          </p>
          <p>
            <strong>Nowy adres od 15.12.2026.</strong> Adresy firm są teraz w krótkiej domenie …@pl.misk.work. Podawaj
            nowy adres kontrahentom, w stopce maila i na fakturach jako adres do dokumentów. Stary adres
            …@dokumenty.mojasuperksiegowa.pl działa dalej i trafia do tej samej firmy, więc nic nie zginie.
          </p>
          <p>
            <strong>2. Gdzie to znajdę.</strong> Załączniki (PDF, zdjęcia, Excel, Word, CSV) pojawiają się w „Moich
            dokumentach” (źródło: e-mail). Faktury spoza KSeF po odczycie AI czekają też w Faktury → Zakupy, do opisu.
            Nic nie księguje się samo. O każdym nowym mailu informuje dzwonek u góry, a „Podgląd” przy mailu pokazuje
            jego treść.
          </p>
          <p>
            <strong>3. Odpowiedź.</strong> Pod adresem widać ostatnie maile. „Odpowiedz” wysyła wiadomość do nadawcy z
            adresu firmy, a jego odpowiedź wraca na Twój zwykły e-mail. Na końcu odpowiedzi jest stopka wybrana w polu
            „Stopka” (domyślnie Twoja z karty „Stopki maili pracowników” wyżej).
          </p>
          <p>
            <strong>4. Zmiana adresu.</strong> Adres zmienia tylko Właściciel firmy, tutaj: „Ustaw własny adres” albo
            „Nowy adres losowy” (oba z potwierdzeniem). Po zmianie maile wysłane na stary adres nie dotrą, więc podaj
            nowy adres wszystkim, którzy wysyłają Wam dokumenty.
          </p>
          <p>
            <strong>5. Spam.</strong> Przy mailu na liście kliknij „Zablokuj” albo wpisz adres lub całą domenę w
            „Zablokowani nadawcy”. Kolejne maile od nich nie trafią do aplikacji. „Odblokuj” cofa blokadę. Blokować może
            Właściciel albo Administrator.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
