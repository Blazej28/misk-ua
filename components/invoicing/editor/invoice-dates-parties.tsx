'use client'

import { COMPANY_REGISTRY_LOOKUP } from '@/lib/country/ua/ids'
import { KSEF_ENABLED } from '@/lib/country/ua/pl-only'
import { AddressAutocomplete } from '@/components/ui/address-autocomplete'
import Link from 'next/link'
import { Loader2, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { INVOICE_LANGUAGES, cleanInvoiceLanguage } from '@/lib/invoicing/bilingual'
import { Checkbox } from '@/components/ui/checkbox'
import { OSS_COUNTRIES, OSS_RATES_AS_OF } from '@/lib/invoicing/oss'
import { PAYMENT_METHODS } from '@/lib/invoicing/labels'
import { formatAccount } from '@/lib/invoicing/validators'
import { BuyerSearch } from '@/components/invoicing/buyer-search'
import { ThirdPartiesEditor } from '@/components/invoicing/third-parties-editor'
import { looksLikeSplitPaymentPattern } from '@/lib/invoicing/series-pick'
import { PT_T } from '@/lib/invoicing/payment-terms-texts'
import { addDaysIso } from '@/lib/utils'
import { daysFrom, type Form } from '@/components/invoicing/editor/invoice-editor-model'
import { FieldError, fieldProps } from './field-error'
import type { InvoiceEditorState } from './use-invoice-editor'

export function InvoiceDatesParties({ a }: { a: InvoiceEditorState }) {
  const {
    companyId,
    invoiceId,
    accounts,
    existing,
    items,
    paymentDays,
    nipLoading,
    f,
    setF,
    set,
    setPaymentLink,
    ossMode,
    ossC,
    setOssCountry,
    toggleOss,
    isCorrection,
    kind,
    isAdvance,
    buyerTermDesc,
    seriesList,
    setSeriesTouched,
    setSplitPayment,
    pickBuyer,
    lookupNip,
    fieldErrors,
  } = a
  const noAccount = f.payment_method === 'transfer' && !f.bank_account_id
  return (
    <div className="grid gap-6 *:min-w-0 lg:grid-cols-2">
      <Card data-tour="invoice-dates">
        <CardHeader>
          <CardTitle className="text-base">Daty i płatność</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 *:min-w-0 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Data wystawienia</Label>
            <Input
              aria-label="Data wystawienia"
              type="date"
              value={f.issue_date}
              onChange={e => {
                const v = e.target.value
                setF(p => ({
                  ...p,
                  issue_date: v,
                  due_date: !invoiceId && v ? addDaysIso(v, paymentDays) : p.due_date,
                }))
                a.refreshRateForDate({ issue_date: v })
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{isAdvance ? 'Data otrzymania zaliczki' : 'Data sprzedaży'}</Label>
            <Input
              aria-label={isAdvance ? 'Data otrzymania zaliczki' : 'Data sprzedaży'}
              type="date"
              value={f.sale_date}
              onChange={e => {
                set('sale_date', e.target.value)
                a.refreshRateForDate({ sale_date: e.target.value })
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Termin płatności</Label>
            <Input
              aria-label="Termin płatności"
              type="date"
              value={f.due_date}
              onChange={e => set('due_date', e.target.value)}
            />
            {buyerTermDesc && <p className="text-xs text-muted-foreground">{PT_T.editorHint(buyerTermDesc)}</p>}
            {buyerTermDesc &&
              PT_T.editorOver60 &&
              f.issue_date &&
              f.due_date &&
              daysFrom(f.issue_date, f.due_date) > 60 && (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  {PT_T.editorOver60(daysFrom(f.issue_date, f.due_date))}
                </p>
              )}
          </div>
          {!isCorrection && kind !== 'PRO' && !existing?.number && seriesList.length > 1 && (
            <div className="min-w-0 space-y-1.5">
              <Label>Numeracja</Label>
              <Select
                value={
                  seriesList.find(x => x.pattern === f.number_pattern)
                    ? f.number_pattern
                    : (seriesList.find(x => x.main)?.pattern ?? '')
                }
                onValueChange={v => {
                  setSeriesTouched(true)
                  set('number_pattern', v)
                }}
              >
                {/* Długi tekst („… · ostatnia …”) przycinamy w polu, pełny widać na liście */}
                <SelectTrigger
                  aria-label="Numeracja"
                  className="w-full min-w-0 **:data-[slot=select-value]:block **:data-[slot=select-value]:min-w-0 **:data-[slot=select-value]:truncate"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {seriesList.map(x => (
                    <SelectItem key={x.pattern} value={x.pattern}>
                      {x.next}
                      {x.main ? ' (główna)' : ''}
                      {x.last ? ` · ostatnia ${x.last}` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Podpowiadamy serię, w której ten nabywca dostał ostatnią fakturę.
                {seriesList.some(x => looksLikeSplitPaymentPattern(x.pattern)) &&
                  ' Seria z MPP (np. FMPP) tylko po zaznaczeniu „Mechanizm podzielonej płatności”.'}
              </p>
            </div>
          )}
          <div className="space-y-1.5">
            <Label>Miejsce wystawienia</Label>
            <Input
              aria-label="Miejsce wystawienia"
              value={f.place_of_issue}
              onChange={e => set('place_of_issue', e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Sposób płatności</Label>
            <Select value={f.payment_method} onValueChange={v => set('payment_method', v)}>
              <SelectTrigger aria-label="Sposób płatności">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(PAYMENT_METHODS).map(([k, v]) => (
                  <SelectItem key={k} value={k}>
                    {v}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {!isAdvance && (
            <div className="space-y-1.5">
              <Label>Status płatności</Label>
              <Select value={f.payment_status} onValueChange={v => set('payment_status', v as Form['payment_status'])}>
                <SelectTrigger aria-label="Status płatności">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unpaid">do zapłaty</SelectItem>
                  <SelectItem value="paid">zapłacono</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
          {f.payment_method === 'transfer' && (
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Konto bankowe</Label>
              {accounts.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Brak kont.{' '}
                  <Link href="/settings/invoices" target="_blank" className="text-primary hover:underline">
                    Dodaj w ustawieniach faktur
                  </Link>{' '}
                  (nowa karta, wpisane dane zostaną).
                </p>
              ) : (
                <Select
                  value={f.bank_account_id || 'none'}
                  onValueChange={v => set('bank_account_id', v === 'none' ? '' : v)}
                >
                  {/* Długą nazwę konta przycinamy w polu, pełną widać na liście (na telefonie rozpychała formularz) */}
                  <SelectTrigger
                    aria-label="Konto bankowe"
                    className="w-full min-w-0 **:data-[slot=select-value]:block **:data-[slot=select-value]:min-w-0 **:data-[slot=select-value]:truncate"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">bez konta</SelectItem>
                    {accounts.map(a => (
                      <SelectItem key={a.id} value={a.id}>
                        {(a.name || a.bank_name || 'Konto') +
                          ' · ' +
                          a.currency +
                          ' · ' +
                          formatAccount(a.account_number)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {noAccount && (
                <p role="status" className="text-xs text-amber-700 dark:text-amber-400">
                  Na fakturze nie będzie numeru konta, więc klient nie dowie się, gdzie zrobić przelew.
                </p>
              )}
            </div>
          )}
          <label className="flex items-start gap-2 text-sm sm:col-span-2">
            <Checkbox className="mt-0.5" checked={f.payment_link} onCheckedChange={v => setPaymentLink(!!v)} />
            <span>
              Dodaj link do płatności
              <span className="block text-xs text-muted-foreground">
                Na fakturze, w PDF i w e-mailu do klienta pojawi się link „Zapłać” i kod QR do przelewu (wymaga numeru
                konta). Program zapamięta wybór dla kolejnych faktur.
              </span>
            </span>
          </label>
          {(KSEF_ENABLED || f.split_payment) && (
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Checkbox checked={f.split_payment} onCheckedChange={v => setSplitPayment(!!v)} />
              Mechanizm podzielonej płatności
            </label>
          )}
          {KSEF_ENABLED && a.mppWarning && (
            <p className="-mt-1 text-xs text-amber-700 sm:col-span-2 dark:text-amber-400">{a.mppWarning}</p>
          )}
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <Checkbox checked={f.cash_method} onCheckedChange={v => set('cash_method', !!v)} />
            Metoda kasowa (rozliczenie VAT po otrzymaniu zapłaty)
          </label>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <Checkbox checked={f.self_billing} onCheckedChange={v => set('self_billing', !!v)} />
            Samofakturowanie (fakturę wystawia nabywca)
          </label>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Język faktury</Label>
            <Select value={cleanInvoiceLanguage(f.doc_language)} onValueChange={v => set('doc_language', v)}>
              <SelectTrigger aria-label="Język faktury" className="max-w-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {INVOICE_LANGUAGES.map(l => (
                  <SelectItem key={l.code} value={l.code}>
                    {l.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Język wydruku i PDF dla nabywcy – niezależny od języka aplikacji. Dwujęzyczna ma etykiety po ukraińsku i w
              drugim języku („Продавець / Seller”); „tylko po angielsku / niemiecku” – cała faktura w tym języku, z
              kwotą słownie.
            </p>
          </div>
          {items.some(i => i.vat_rate === 'marza') && (
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Procedura marży</Label>
              <Select value={f.margin_procedure || undefined} onValueChange={v => set('margin_procedure', v)}>
                <SelectTrigger aria-label="Procedura marży" className="max-w-sm">
                  <SelectValue placeholder="Wybierz procedurę" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="travel">biura podróży</SelectItem>
                  <SelectItem value="used">towary używane</SelectItem>
                  <SelectItem value="art">dzieła sztuki</SelectItem>
                  <SelectItem value="antiques">przedmioty kolekcjonerskie i antyki</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
          {KSEF_ENABLED && !isCorrection && kind !== 'UPR' && kind !== 'PRO' && (
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Checkbox checked={ossMode} onCheckedChange={v => toggleOss(!!v)} />
              Procedura OSS: sprzedaż konsumentowi z innego kraju UE, VAT jego kraju (poza KSeF, rozliczana w VIU-DO)
            </label>
          )}
          {ossMode && (
            <div className="grid gap-3 rounded-md border border-dashed p-3 sm:col-span-2 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Kraj konsumenta</Label>
                <Select value={ossC?.code || undefined} onValueChange={setOssCountry}>
                  <SelectTrigger aria-label="Kraj konsumenta">
                    <SelectValue placeholder="Wybierz kraj UE" />
                  </SelectTrigger>
                  <SelectContent>
                    {OSS_COUNTRIES.map(c => (
                      <SelectItem key={c.code} value={c.code}>
                        {c.name} ({c.code}) · {c.rates.map(r => `${String(r).replace('.', ',')}%`).join(', ')}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Rodzaj sprzedaży (do VIU-DO)</Label>
                <Select value={f.oss_supply} onValueChange={v => set('oss_supply', v)}>
                  <SelectTrigger aria-label="Rodzaj sprzedaży (do VIU-DO)">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="services">usługi</SelectItem>
                    <SelectItem value="goods">towary wysyłane z Polski (sprzedaż na odległość)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <p className="text-xs text-muted-foreground sm:col-span-2">
                Pozycje dostają stawki kraju konsumenta (stan na {OSS_RATES_AS_OF}, sprawdź przed wystawieniem). Faktura
                nie trafia do KSeF ani do JPK_V7: VAT wpłacasz kwartalnie w deklaracji VIU-DO (Rejestry VAT i JPK →
                VAT-UE, VAT-27 → zakładka „VIU-DO (OSS)”).
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card data-tour="invoice-buyer">
        <CardHeader>
          <CardTitle className="text-base">Nabywca</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 *:min-w-0 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <BuyerSearch companyId={companyId} onPick={pickBuyer} />
          </div>
          <div className="space-y-1.5">
            <Label>Identyfikator</Label>
            <Select value={f.buyer_id_type} onValueChange={v => set('buyer_id_type', v as Form['buyer_id_type'])}>
              <SelectTrigger aria-label="Identyfikator">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="NIP">Код ЄДРПОУ, РНОКПП або ІПН (Україна)</SelectItem>
                <SelectItem value="UE">VAT UE (firma z UE)</SelectItem>
                <SelectItem value="OTHER">inny numer (spoza UE)</SelectItem>
                <SelectItem value="NONE">brak (osoba prywatna)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {f.buyer_id_type === 'NIP' && (
            <div className="space-y-1.5">
              <Label>Код покупця</Label>
              <div className="flex gap-2">
                <Input
                  aria-label="Код покупця"
                  inputMode="numeric"
                  placeholder="ЄДРПОУ, РНОКПП або ІПН"
                  {...fieldProps('buyer_nip', fieldErrors)}
                  value={f.buyer_nip}
                  onChange={e => set('buyer_nip', e.target.value)}
                />
                {COMPANY_REGISTRY_LOOKUP && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => lookupNip()}
                    disabled={nipLoading}
                    title="Pobierz dane z rejestrów"
                  >
                    {nipLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                  </Button>
                )}
              </div>
              <FieldError k="buyer_nip" errors={fieldErrors} />
            </div>
          )}
          {f.buyer_id_type === 'UE' && (
            <div className="grid grid-cols-[80px_1fr] gap-2">
              <div className="space-y-1.5">
                <Label>Kraj</Label>
                <Input
                  aria-label="Kraj"
                  {...fieldProps('buyer_eu_code', fieldErrors)}
                  value={f.buyer_eu_code}
                  placeholder="DE"
                  maxLength={2}
                  onChange={e => setF(p => ({ ...p, buyer_eu_code: e.target.value.toUpperCase(), vies_status: '' }))}
                />
                <FieldError k="buyer_eu_code" errors={fieldErrors} />
              </div>
              <div className="space-y-1.5">
                <Label>Numer VAT UE</Label>
                <Input
                  aria-label="Numer VAT UE"
                  {...fieldProps('buyer_tax_id', fieldErrors)}
                  value={f.buyer_tax_id}
                  onChange={e => setF(p => ({ ...p, buyer_tax_id: e.target.value, vies_status: '' }))}
                />
                <FieldError k="buyer_tax_id" errors={fieldErrors} />
              </div>
            </div>
          )}
          {f.buyer_id_type === 'OTHER' && (
            <div className="space-y-1.5">
              <Label>Numer identyfikacyjny</Label>
              <Input
                aria-label="Numer identyfikacyjny"
                {...fieldProps('buyer_tax_id', fieldErrors)}
                value={f.buyer_tax_id}
                onChange={e => set('buyer_tax_id', e.target.value)}
              />
              <FieldError k="buyer_tax_id" errors={fieldErrors} />
            </div>
          )}
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Nazwa</Label>
            <Input
              aria-label="Nazwa"
              {...fieldProps('buyer_name', fieldErrors)}
              value={f.buyer_name}
              onChange={e => set('buyer_name', e.target.value)}
            />
            <FieldError k="buyer_name" errors={fieldErrors} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Ulica i numer</Label>
            <AddressAutocomplete
              aria-label="Ulica i numer"
              value={f.buyer_address}
              onChange={v => set('buyer_address', v)}
              fill="line1"
              onPick={s => {
                set('buyer_address', s.line1 || s.city)
                if (s.postalCode) set('buyer_postal_code', s.postalCode)
                if (s.city) set('buyer_city', s.city)
              }}
            />
          </div>
          <div className="grid grid-cols-[110px_1fr_70px] gap-2 sm:col-span-2">
            <div className="space-y-1.5">
              <Label>Kod</Label>
              <Input
                aria-label="Kod"
                value={f.buyer_postal_code}
                onChange={e => set('buyer_postal_code', e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Miasto</Label>
              <Input aria-label="Miasto" value={f.buyer_city} onChange={e => set('buyer_city', e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Kraj</Label>
              <Input
                aria-label="Kraj"
                value={f.buyer_country}
                maxLength={2}
                onChange={e => set('buyer_country', e.target.value.toUpperCase())}
              />
            </div>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>E-mail (do wysyłki faktury)</Label>
            <Input
              aria-label="E-mail (do wysyłki faktury)"
              type="email"
              value={f.buyer_email}
              onChange={e => set('buyer_email', e.target.value)}
            />
          </div>
          <ThirdPartiesEditor value={f.third_parties} onChange={v => set('third_parties', v)} />
        </CardContent>
      </Card>
    </div>
  )
}
