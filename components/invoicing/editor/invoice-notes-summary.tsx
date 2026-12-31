'use client'

import Link from 'next/link'
import { toast } from 'sonner'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ProjectSelect } from '@/components/invoicing/project-select'
import { createCompanyProject } from '@/components/invoicing/purchase-project-picker'
import { amountInWords, formatMoney } from '@/lib/invoicing/calc'
import { getVatRate } from '@/lib/invoicing/vat'
import { type ProjectOption, notesWithProject } from '@/components/invoicing/editor/invoice-editor-model'
import type { InvoiceEditorState } from './use-invoice-editor'

export function InvoiceNotesSummary({ a }: { a: InvoiceEditorState }) {
  const {
    companyId,
    projects,
    setProjects,
    projectId,
    setProjectId,
    projectsOn,
    retentionOn,
    f,
    set,
    isCorrection,
    isAdvance,
    isFinal,
    rateNum,
    calc,
    diff,
    chosenAdvances,
    special,
  } = a
  return (
    <div className="grid gap-6 *:min-w-0 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Uwagi</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {projectsOn && (
            <div className="space-y-1.5">
              <Label>Projekt</Label>
              <ProjectSelect
                projects={projects}
                value={projectId || null}
                emptyLabel="Bez projektu"
                showContract
                isPickable={p => p.status !== 'settled'}
                onChange={v => {
                  const id = v ?? ''
                  setProjectId(id)
                  set('notes', notesWithProject(f.notes, projects.find(p => p.id === id) ?? null))
                }}
                onCreate={async name => {
                  try {
                    const p = (await createCompanyProject(companyId, name)) as ProjectOption
                    setProjects(prev => [p, ...prev])
                    setProjectId(p.id)
                    set('notes', notesWithProject(f.notes, p))
                    toast.success(`Utworzono projekt „${p.name}”`)
                  } catch (e) {
                    toast.error((e as Error).message)
                    throw e
                  }
                }}
              />
              <p className="text-xs text-muted-foreground">
                {projects.length === 0 ? (
                  <>
                    Brak projektów.{' '}
                    <Link href="/invoices?tab=projects" className="text-primary hover:underline">
                      Utwórz projekt
                    </Link>
                    {retentionOn ? ', żeby śledzić kaucje i zaległe płatności.' : ', żeby śledzić zaległe płatności.'}
                  </>
                ) : (
                  `Faktura trafi do projektu, a nazwa projektu do uwag.${retentionOn ? ' Kaucja liczy się wg procentu z projektu.' : ''}`
                )}
              </p>
            </div>
          )}
          <Textarea aria-label="Uwagi" rows={4} value={f.notes} onChange={e => set('notes', e.target.value)} />
          <details
            className="rounded-md border px-3 py-2"
            open={!!(f.contract_number || f.contract_date || f.order_number || f.order_date || f.buyer_eori)}
          >
            <summary className="cursor-pointer text-sm font-medium">Umowa, zamówienie, EORI nabywcy</summary>
            <p className="mt-1 text-xs text-muted-foreground">
              Opcjonalnie. Trafia do KSeF (warunki transakcji) i na wydruk faktury.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Numer umowy</Label>
                <Input
                  aria-label="Numer umowy"
                  value={f.contract_number}
                  onChange={e => set('contract_number', e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Data umowy</Label>
                <Input
                  aria-label="Data umowy"
                  type="date"
                  value={f.contract_date}
                  onChange={e => set('contract_date', e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Numer zamówienia</Label>
                <Input
                  aria-label="Numer zamówienia"
                  value={f.order_number}
                  onChange={e => set('order_number', e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Data zamówienia</Label>
                <Input
                  aria-label="Data zamówienia"
                  type="date"
                  value={f.order_date}
                  onChange={e => set('order_date', e.target.value)}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Numer EORI nabywcy</Label>
                <Input
                  aria-label="Numer EORI nabywcy"
                  value={f.buyer_eori}
                  maxLength={17}
                  placeholder="np. DE1234567890"
                  onChange={e => set('buyer_eori', e.target.value.toUpperCase())}
                />
              </div>
            </div>
          </details>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {isCorrection
              ? 'Różnica po korekcie'
              : isAdvance
                ? 'Zaliczka'
                : isFinal
                  ? 'Pozostało do zapłaty'
                  : 'Podsumowanie'}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {(isAdvance || isFinal) && (
            <div className="flex justify-between text-muted-foreground">
              <span>Wartość zamówienia brutto</span>
              <span>{formatMoney(calc.gross_total, f.currency)}</span>
            </div>
          )}
          {isFinal && chosenAdvances.length > 0 && (
            <div className="flex justify-between text-muted-foreground">
              <span>Zaliczki ({chosenAdvances.length})</span>
              <span>
                −
                {formatMoney(
                  chosenAdvances.reduce((t, a) => t + Number(a.gross_total), 0),
                  f.currency,
                )}
              </span>
            </div>
          )}
          {special &&
            special.map(r => (
              <div key={r.rate} className="flex justify-between text-muted-foreground">
                <span>{getVatRate(r.rate).label}</span>
                <span>
                  {r.net.toFixed(2)} + {r.vat.toFixed(2)} = {r.gross.toFixed(2)}
                </span>
              </div>
            ))}
          {!isCorrection &&
            !special &&
            calc.breakdown.map(r => (
              <div key={r.rate} className="flex justify-between text-muted-foreground">
                <span>{getVatRate(r.rate).label}</span>
                <span>
                  {r.net.toFixed(2)} + {r.vat.toFixed(2)} = {r.gross.toFixed(2)}
                </span>
              </div>
            ))}
          <div className="flex justify-between border-t pt-2">
            <span>Netto</span>
            <span>{formatMoney(diff.net, f.currency)}</span>
          </div>
          <div className="flex justify-between">
            <span>VAT</span>
            <span>{formatMoney(diff.vat, f.currency)}</span>
          </div>
          {rateNum && (
            <div className="flex justify-between text-muted-foreground">
              <span>ПДВ у гривнях (курс {rateNum})</span>
              <span>{formatMoney(Math.round(diff.vat * rateNum * 100) / 100)}</span>
            </div>
          )}
          <div className="flex justify-between text-base font-semibold">
            <span>
              {isCorrection
                ? diff.gross < 0
                  ? 'Do zwrotu'
                  : 'Do zapłaty'
                : isAdvance
                  ? 'Zaliczka brutto'
                  : isFinal
                    ? 'Do zapłaty'
                    : 'Brutto'}
            </span>
            <span>{formatMoney(Math.abs(diff.gross), f.currency)}</span>
          </div>
          <p className="text-xs text-muted-foreground">Słownie: {amountInWords(Math.abs(diff.gross), f.currency)}</p>
        </CardContent>
      </Card>
    </div>
  )
}
