'use client'

import { COMPANY_REGISTRY_LOOKUP, TAX_ID_T, hasTaxIdLength } from '@/lib/country/ua/ids'
import Link from 'next/link'
import { ArrowLeft, CloudUpload, Loader2, Printer, Save, Send, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { CURRENCIES } from '@/lib/invoicing/nbu'
import { formatMoney } from '@/lib/invoicing/calc'
import { NIP_FIX_REASON } from '@/lib/invoicing/nip-fix'
import { ForeignTradePanel } from '@/components/invoicing/foreign-trade-panel'
import {
  type Form,
  type InvoiceEditorProps,
  CORRECTION_MODES,
  CORRECTION_PRESETS,
} from '@/components/invoicing/editor/invoice-editor-model'
import { InvoiceDatesParties } from '@/components/invoicing/editor/invoice-dates-parties'
export type { InvoiceEditorProps }

import { DEFAULT_VAT } from '@/lib/invoicing/home-currency'
import { KSEF_ENABLED } from '@/lib/country/ua/pl-only'
import { InvoiceItemsCard } from '@/components/invoicing/editor/invoice-items-card'
import { InvoiceNotesSummary } from '@/components/invoicing/editor/invoice-notes-summary'
import { useInvoiceEditor } from '@/components/invoicing/editor/use-invoice-editor'

export function InvoiceEditor(props: InvoiceEditorProps) {
  const a = useInvoiceEditor(props)
  const {
    companyId,
    invoiceId,
    loading,
    saving,
    errors,
    existing,
    original,
    items,
    baseNote,
    advanceBefore,
    isAdvanceCorrection,
    correctionMode,
    setCorrectionMode,
    f,
    setF,
    set,
    isCorrection,
    kind,
    setKind,
    advanceAmount,
    setAdvanceAmount,
    advanceOptions,
    advanceIds,
    setAdvanceIds,
    isAdvance,
    isFinal,
    applyPreset,
    classConfirm,
    setClassConfirm,
    productKinds,
    ftValues,
    requestClassification,
    submit,
    issued,
    photoDraft,
    missingBasis,
    title,
  } = a

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-6 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" asChild>
            <Link aria-label="Wstecz" href={invoiceId ? `/invoices/sales/${invoiceId}` : '/invoices'}>
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <h1 className="text-2xl font-bold">{title}</h1>
        </div>
        <div className="flex flex-wrap gap-2" data-tour="invoice-actions">
          {!issued && (
            <Button variant="outline" onClick={() => submit(false)} disabled={!!saving}>
              {saving === 'draft' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Save className="mr-2 h-4 w-4" />
              )}
              Zapisz szkic
            </Button>
          )}
          <Button
            variant={isCorrection && !issued ? 'outline' : 'default'}
            onClick={() => submit(true)}
            disabled={!!saving}
          >
            {saving === 'issue' ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : photoDraft ? (
              <CheckCircle2 className="mr-2 h-4 w-4" />
            ) : (
              <Send className="mr-2 h-4 w-4" />
            )}
            {issued
              ? 'Zapisz zmiany'
              : isCorrection
                ? 'Wystaw korektę'
                : photoDraft
                  ? 'Sprawdzone, zatwierdź'
                  : 'Wystaw fakturę'}
          </Button>
          {!issued && !photoDraft && (
            <Button
              variant="outline"
              onClick={() => submit(true, false, true)}
              disabled={!!saving}
              title="Виставляє документ і одразу відкриває вікно друку"
            >
              {saving === 'print' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Printer className="mr-2 h-4 w-4" />
              )}
              Виставити і друкувати
            </Button>
          )}
          {KSEF_ENABLED && isCorrection && !issued && (
            <Button onClick={() => submit(true, true)} disabled={!!saving}>
              {saving === 'ksef' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <CloudUpload className="mr-2 h-4 w-4" />
              )}
              Wystaw i wyślij do KSeF
            </Button>
          )}
        </div>
      </div>

      {errors.length > 0 && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
          <p className="font-medium text-destructive">Popraw przed wystawieniem:</p>
          <ul className="mt-1 list-disc pl-5">
            {errors.map(e => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      {!isCorrection && !issued && (
        <Card>
          <CardContent className="grid gap-4 pt-6 sm:grid-cols-[260px_1fr] sm:items-start">
            <div className="space-y-1.5">
              <Label>Rodzaj faktury</Label>
              <Select value={kind} onValueChange={v => setKind(v as typeof kind)}>
                <SelectTrigger aria-label="Rodzaj faktury">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="VAT">Faktura VAT</SelectItem>
                  <SelectItem value="ZAL">Faktura zaliczkowa</SelectItem>
                  <SelectItem value="ROZ">Faktura końcowa (rozlicza zaliczki)</SelectItem>
                  <SelectItem value="PRO">Faktura proforma</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <p className="text-sm text-muted-foreground sm:pt-7">
              {kind === 'ZAL' &&
                'Wpisz pozycje całego zamówienia i kwotę otrzymanej zaliczki. VAT od zaliczki rozłożymy na stawki proporcjonalnie.'}
              {kind === 'ROZ' &&
                'Wpisz pozycje całego zamówienia i zaznacz zaliczki. Faktura pokaże kwotę pozostałą do zapłaty.'}
              {kind === 'VAT' && 'Zwykła faktura sprzedaży.'}
              {kind === 'UPR' && 'Faktura do 450 грн brutto (100 EUR), wymaga NIP nabywcy.'}
              {kind === 'PRO' &&
                'Dokument do zapłaty z góry. Nie jest fakturą VAT, nie trafia do KSeF ani do rejestrów VAT. Po wpłacie zamienisz ją na fakturę jednym kliknięciem.'}
            </p>
            {isAdvance && (
              <div className="space-y-1.5">
                <Label>Otrzymana zaliczka brutto ({f.currency})</Label>
                <Input
                  aria-label={`Otrzymana zaliczka brutto (${f.currency})`}
                  inputMode="decimal"
                  value={advanceAmount}
                  onChange={e => setAdvanceAmount(e.target.value)}
                />
              </div>
            )}
            {isFinal && (
              <div className="space-y-2 sm:col-span-2">
                <Label>Rozliczane faktury zaliczkowe</Label>
                {advanceOptions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Brak wystawionych, nierozliczonych faktur zaliczkowych.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {advanceOptions.map(a => (
                      <label key={a.id} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={advanceIds.includes(a.id)}
                          onCheckedChange={v =>
                            setAdvanceIds(prev => (v ? [...prev, a.id] : prev.filter(x => x !== a.id)))
                          }
                        />
                        <span>
                          {a.number} z {a.issue_date} · {a.buyer_name} · zaliczka{' '}
                          {formatMoney(Number(a.gross_total), a.currency)}
                          {a.ksef_number ? '' : ' · bez numeru KSeF'}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {isCorrection && original && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Korygowana faktura {original.number}</CardTitle>
            <CardDescription>
              z dnia {original.issue_date}
              {original.ksef_number ? ` · KSeF ${original.ksef_number}` : ' · bez numeru KSeF'}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label id="rodzaj-korekty">Rodzaj korekty</Label>
              <div role="radiogroup" aria-labelledby="rodzaj-korekty" className="grid gap-2 sm:grid-cols-3">
                {CORRECTION_MODES.map(m => (
                  <button
                    key={m.key}
                    type="button"
                    role="radio"
                    aria-checked={correctionMode === m.key}
                    onClick={() => setCorrectionMode(m.key)}
                    className={`rounded-lg border p-3 text-left text-sm transition-colors ${
                      correctionMode === m.key ? 'border-primary bg-primary/5' : 'hover:bg-accent'
                    }`}
                  >
                    <span className="block font-medium">{m.label}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{m.hint}</span>
                  </button>
                ))}
              </div>
            </div>
            {isAdvanceCorrection && advanceBefore && (
              <div className="space-y-1.5">
                <Label htmlFor="zaliczka-po-korekcie">Zaliczka po korekcie brutto ({f.currency})</Label>
                <Input
                  id="zaliczka-po-korekcie"
                  inputMode="decimal"
                  value={advanceAmount}
                  disabled={correctionMode === 'data'}
                  onChange={e => setAdvanceAmount(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Przed korektą: {formatMoney(advanceBefore.gross, f.currency)}. Zwrócona w całości = 0. Pozycje poniżej
                  to całe zamówienie.
                </p>
              </div>
            )}
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Przyczyna korekty</Label>
              <Input
                aria-label="Przyczyna korekty"
                value={f.correction_reason}
                placeholder="np. rabat potransakcyjny, zwrot towaru, błąd w nazwie"
                onChange={e => set('correction_reason', e.target.value)}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label className="text-xs text-muted-foreground">Szybki wybór</Label>
              <div className="flex flex-wrap gap-2">
                {CORRECTION_PRESETS.map(p => (
                  <Button
                    key={p.reason}
                    type="button"
                    size="sm"
                    variant={f.correction_reason === p.reason ? 'default' : 'outline'}
                    onClick={() => applyPreset(p)}
                  >
                    {p.label}
                  </Button>
                ))}
              </div>
              {baseNote && <p className="text-xs text-muted-foreground">{baseNote}</p>}
              {original &&
                (original.buyer_nip ?? '').replace(/\D/g, '') !== (f.buyer_nip ?? '').replace(/\D/g, '') &&
                f.correction_reason !== NIP_FIX_REASON && (
                  <p className="text-xs text-red-600">
                    NIP nabywcy różni się od faktury korygowanej. KSeF nie pozwala poprawić NIP korektą: wybierz „Błędny
                    NIP nabywcy” (korekta do zera z NIP z oryginału), a potem wystaw nową fakturę z prawidłowym NIP.
                  </p>
                )}
            </div>
          </CardContent>
        </Card>
      )}

      <InvoiceDatesParties a={a} />

      <ForeignTradePanel
        companyId={companyId}
        invoiceId={invoiceId}
        values={ftValues}
        items={items}
        productKinds={productKinds}
        stored={existing ?? null}
        confirm={classConfirm}
        onConfirm={setClassConfirm}
        onChange={patch =>
          setF(p => ({
            ...p,
            ...(patch as Partial<Form>),
            // Inny numer VAT UE = wynik VIES nieaktualny
            ...(patch.buyer_tax_id !== undefined || patch.buyer_eu_code !== undefined
              ? { vies_status: '', vies_checked_at: '', vies_request_id: '', vies_sig: '' }
              : {}),
          }))
        }
        onRequest={requestClassification}
        requesting={saving === 'draft'}
      />

      <InvoiceItemsCard a={a} />

      <InvoiceNotesSummary a={a} />
    </div>
  )
}
