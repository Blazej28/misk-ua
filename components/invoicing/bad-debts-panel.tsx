'use client'

import { APP_LOCALE } from '@/lib/country'
import { useState } from 'react'
import { AlertTriangle, Check, Loader2, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { BadDebtView } from '@/lib/vat/bad-debts'
import { round2 } from '@/lib/utils'

const money = (v: number) => v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const signed = (v: number) => (v < 0 ? `−${money(-v)}` : v > 0 ? `+${money(v)}` : money(0))
const date = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
const period = (ym: string) => ym.split('-').reverse().join('.')
const rowKey = (r: BadDebtView) => `${r.side}${r.source}${r.invoice_id}${r.stage}${r.period}`

/** Zakładka „Ulga na złe długi”: korekty VAT z art. 89a i 89b, zatwierdzane do pliku JPK_V7. */
export function BadDebtsPanel({
  companyId,
  sales,
  purchases,
  earlier,
  onEarlier,
  onChanged,
}: {
  companyId: string
  sales: BadDebtView[]
  purchases: BadDebtView[]
  earlier: boolean
  onEarlier: (v: boolean) => void
  onChanged: () => Promise<void> | void
}) {
  const [busy, setBusy] = useState<string | null>(null)

  const act = async (r: BadDebtView, undo: boolean) => {
    setBusy(rowKey(r))
    try {
      const res = undo
        ? await fetch(`/api/vat-informacje?company_id=${companyId}&id=${r.approvedId}`, { method: 'DELETE' })
        : await fetch('/api/vat-informacje', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              company_id: companyId,
              side: r.side,
              source: r.source,
              invoice_id: r.invoice_id,
              stage: r.stage,
              period: r.period,
            }),
          })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Nie udało się zapisać')
      toast.success(undo ? 'Korekta usunięta z rejestru VAT i JPK' : 'Korekta dodana do rejestru VAT i JPK', {
        description: json.jpkExists
          ? `Plik JPK za ${period(r.period)} już był utworzony. Utwórz go ponownie, a jeśli był wysłany, złóż korektę.`
          : undefined,
      })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      await onChanged()
      setBusy(null)
    }
  }

  const table = (rows: BadDebtView[], kind: 'sale' | 'purchase') => {
    const approved = rows.filter(r => r.approvedId)
    const total = (key: 'net' | 'vat') => round2(approved.reduce((s, r) => s + r[key], 0))
    return (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Faktura</TableHead>
            <TableHead>{kind === 'sale' ? 'Nabywca (dłużnik)' : 'Dostawca (wierzyciel)'}</TableHead>
            <TableHead>Powód</TableHead>
            <TableHead>JPK za</TableHead>
            <TableHead className="text-right">Kwota brutto</TableHead>
            <TableHead className="text-right">Korekta netto</TableHead>
            <TableHead className="text-right">Korekta VAT</TableHead>
            <TableHead className="print:hidden" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(r => (
            <TableRow key={rowKey(r)}>
              <TableCell>
                <div className="font-medium">{r.number}</div>
                <div className="text-xs text-muted-foreground">z {date(r.issue_date)}</div>
              </TableCell>
              <TableCell className="min-w-36 whitespace-normal">
                <div>{r.name}</div>
                <div className="text-xs text-muted-foreground">{r.nip}</div>
                {kind === 'sale' && r.stage === 'relief' && !r.nip && (
                  <div className="text-xs text-amber-700 dark:text-amber-300">
                    Bez NIP: ulga tylko po wyroku i egzekucji, wpisie do rejestru długów albo upadłości konsumenckiej
                  </div>
                )}
              </TableCell>
              <TableCell className="min-w-44 whitespace-normal">
                {r.stage === 'relief' ? (
                  <>
                    <div>Niezapłacona</div>
                    <div className="text-xs text-muted-foreground">
                      termin {date(r.due_date)}, 90 dni minęło {date(r.day90)}
                    </div>
                  </>
                ) : (
                  <>
                    <div>Zapłata po korekcie</div>
                    <div className="text-xs text-muted-foreground">{date(r.event_date)}</div>
                  </>
                )}
                {r.problem && (
                  <div className="mt-1 flex items-start gap-1 text-xs text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                    {r.problem === 'stale'
                      ? 'Jest wpłata sprzed końca tego okresu. Cofnij korektę i zatwierdź ją ponownie.'
                      : 'Po zatwierdzeniu zmieniły się wpłaty. Cofnij korektę i zatwierdź ją ponownie.'}
                  </div>
                )}
              </TableCell>
              <TableCell>{period(r.period)}</TableCell>
              <TableCell className="text-right tabular-nums">
                {money(r.unpaid)} {r.currency !== 'UAH' && r.currency}
              </TableCell>
              <TableCell className="text-right tabular-nums">{signed(r.net)}</TableCell>
              <TableCell className="text-right tabular-nums">{signed(r.vat)}</TableCell>
              <TableCell className="text-right print:hidden">
                {r.approvedId ? (
                  <div className="flex flex-col items-end gap-1">
                    <Badge variant="secondary">w JPK</Badge>
                    <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => act(r, true)}>
                      {busy === rowKey(r) ? (
                        <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                      ) : (
                        <Undo2 className="mr-1 h-4 w-4" />
                      )}
                      Cofnij
                    </Button>
                  </div>
                ) : (
                  <Button size="sm" disabled={!!busy} onClick={() => act(r, false)}>
                    {busy === rowKey(r) ? (
                      <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                    ) : (
                      <Check className="mr-1 h-4 w-4" />
                    )}
                    Zatwierdź do JPK
                  </Button>
                )}
              </TableCell>
            </TableRow>
          ))}
          {!rows.length && (
            <TableRow>
              <TableCell colSpan={8} className="py-6 text-center text-sm text-muted-foreground">
                Brak faktur do skorygowania w tym okresie.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
        {approved.length > 0 && (
          <TableFooter>
            <TableRow>
              <TableCell colSpan={5}>Razem zatwierdzone</TableCell>
              <TableCell className="text-right tabular-nums">{signed(total('net'))}</TableCell>
              <TableCell className="text-right tabular-nums">{signed(total('vat'))}</TableCell>
              <TableCell className="print:hidden" />
            </TableRow>
          </TableFooter>
        )}
      </Table>
    )
  }

  return (
    <>
      <label className="flex items-center gap-2 text-sm print:hidden">
        <Switch checked={earlier} onCheckedChange={onEarlier} /> pokaż też wcześniejsze okresy
      </label>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Sprzedaż: ulga na złe długi (art. 89a)</CardTitle>
          <CardDescription>
            Gdy klient nie zapłacił przez 90 dni od terminu, możesz zmniejszyć VAT należny w JPK_V7 za okres, w którym
            minął 90. dzień. Nie może minąć 3 lata od końca roku wystawienia faktury. Gdy klient później zapłaci, VAT
            trzeba zwiększyć w miesiącu zapłaty. Osobnego zawiadomienia VAT-ZD już się nie składa.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">{table(sales, 'sale')}</CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Zakupy: obowiązek korekty odliczenia (art. 89b)</CardTitle>
          <CardDescription>
            Gdy firma nie zapłaciła faktury do końca okresu, w którym minęło 90 dni od terminu, musi zmniejszyć
            odliczony VAT. Po zapłacie odliczenie wraca w miesiącu zapłaty.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">{table(purchases, 'purchase')}</CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">
        Zatwierdzona korekta jest od razu w Rejestrach VAT i w pliku JPK_V7 za podany miesiąc. Jeśli wpłata przyszła,
        zanim JPK został wysłany, cofnij korektę i zatwierdź ją ponownie. Konta księgowe 221 i 222 koryguje się
        poleceniem księgowania. Podatku dochodowego ta zakładka nie zmienia.
      </p>
    </>
  )
}
