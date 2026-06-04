'use client'

import { useState } from 'react'
import { 
  Plus, 
  Banknote, 
  AlertCircle, 
  CheckCircle2, 
  Clock,
  Trash2,
  Loader2,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { 
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { Invoice, InvoicePayment } from '@/lib/types'
import {
  PAYMENT_STATUS_LABELS,
  getPaymentStatusColor,
  getPaymentMethodLabel,
  formatPaymentDate,
  isOverdueWarning,
  calculateRemainingAmount,
} from '@/lib/invoice-payment-utils'
import { toast } from 'sonner'
import { formatCurrency } from '@/lib/utils'

interface InvoicePaymentsSectionProps {
  invoice: Invoice
  payments: InvoicePayment[]
  onAddPayment: (payment: Omit<InvoicePayment, 'id' | 'created_at' | 'updated_at'>) => void
  onDeletePayment: (paymentId: string) => void
  onMarkAsPaid?: () => void
  isLoading?: boolean
}

export function InvoicePaymentsSection({
  invoice,
  payments,
  onAddPayment,
  onDeletePayment,
  onMarkAsPaid,
  isLoading = false,
}: InvoicePaymentsSectionProps) {
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [amount, setAmount] = useState('')
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().split('T')[0])
  const [paymentMethod, setPaymentMethod] = useState('transfer')
  const [note, setNote] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const paidAmount = invoice.paid_amount || 0
  const remainingAmount = calculateRemainingAmount(invoice.gross_amount, paidAmount)
  const paymentStatus = invoice.payment_status || 'unpaid'
  const isFullyPaid = paymentStatus === 'paid'
  const isOverdue = paymentStatus === 'overdue'
  const isOverdueWarningActive = isOverdueWarning(invoice)

  const handleAddPayment = async () => {
    if (!amount || parseFloat(amount) <= 0) {
      toast.error('Wprowadź poprawną kwotę')
      return
    }

    if (parseFloat(amount) > remainingAmount) {
      toast.error(`Kwota nie może przekraczać pozostałej kwoty: ${formatCurrency(remainingAmount)}`)
      return
    }

    setIsSubmitting(true)
    try {
      onAddPayment({
        invoice_id: invoice.id,
        company_id: invoice.company_id,
        amount: parseFloat(amount),
        payment_date: paymentDate,
        payment_method: paymentMethod as any,
        note: note || undefined,
        created_by: '', // Will be set by store
      })

      toast.success('Dodano płatność')
      setAmount('')
      setNote('')
      setPaymentDate(new Date().toISOString().split('T')[0])
      setIsDialogOpen(false)
    } catch (error) {
      toast.error('Błąd przy dodawaniu płatności')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2">
              <Banknote className="h-5 w-5" />
              Płatności
            </CardTitle>
            <CardDescription>
              Zarządzaj płatności dla tej faktury
            </CardDescription>
          </div>
          <Badge variant="outline" className={getPaymentStatusColor(paymentStatus)}>
            {PAYMENT_STATUS_LABELS[paymentStatus]}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        {/* Payment Summary */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">Kwota brutto</p>
            <p className="text-lg font-semibold">{formatCurrency(invoice.gross_amount)}</p>
          </div>
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">Zapłacono</p>
            <p className="text-lg font-semibold text-green-600">{formatCurrency(paidAmount)}</p>
          </div>
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">Pozostało</p>
            <p className={`text-lg font-semibold ${remainingAmount > 0 ? 'text-amber-600' : 'text-green-600'}`}>
              {formatCurrency(remainingAmount)}
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">Termin</p>
            <p className="text-lg font-semibold">{new Date(invoice.due_date).toLocaleDateString('pl-PL')}</p>
          </div>
        </div>

        {/* Warnings */}
        {isOverdue && (
          <div className="flex gap-3 items-start p-3 bg-red-50 border border-red-200 rounded-lg">
            <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-red-900">Faktura po terminie</p>
              <p className="text-sm text-red-800">Termin płatności minął. Skontaktuj się z kontrahentem.</p>
            </div>
          </div>
        )}

        {isOverdueWarningActive && !isOverdue && (
          <div className="flex gap-3 items-start p-3 bg-amber-50 border border-amber-200 rounded-lg">
            <Clock className="h-5 w-5 text-amber-600 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-amber-900">Zagrożenie zalegością</p>
              <p className="text-sm text-amber-800">Termin płatności zbliża się. Rozważ wysłanie przypomnienia.</p>
            </div>
          </div>
        )}

        {isFullyPaid && (
          <div className="flex gap-3 items-start p-3 bg-green-50 border border-green-200 rounded-lg">
            <CheckCircle2 className="h-5 w-5 text-green-600 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-green-900">Faktura opłacona</p>
              <p className="text-sm text-green-800">Cała kwota faktury została zapłacona.</p>
            </div>
          </div>
        )}

        {/* Progress Bar */}
        <div className="space-y-2">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Postęp płatności</span>
            <span className="font-semibold">{Math.round((paidAmount / invoice.gross_amount) * 100)}%</span>
          </div>
          <div className="w-full bg-gray-200 rounded-full h-2">
            <div
              className={`h-2 rounded-full transition-all ${
                isFullyPaid ? 'bg-green-500' : 'bg-amber-500'
              }`}
              style={{ width: `${Math.min((paidAmount / invoice.gross_amount) * 100, 100)}%` }}
            />
          </div>
        </div>

        {/* Payments List */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">Historia płatności ({payments.length})</h3>
            <div className="flex gap-2">
              {remainingAmount > 0 && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setIsDialogOpen(true)}
                    disabled={isLoading}
                  >
                    <Plus className="h-4 w-4 mr-1" />
                    Dodaj płatność
                  </Button>
                  {onMarkAsPaid && (
                    <Button
                      size="sm"
                      onClick={onMarkAsPaid}
                      disabled={isLoading}
                    >
                      <CheckCircle2 className="h-4 w-4 mr-1" />
                      Oznacz jako zapłacone
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>

          {payments.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <p>Brak rejestrów płatności</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>Metoda</TableHead>
                  <TableHead className="text-right">Kwota</TableHead>
                  <TableHead>Notatka</TableHead>
                  <TableHead className="w-10"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payments.map((payment) => (
                  <TableRow key={payment.id}>
                    <TableCell className="font-medium">
                      {formatPaymentDate(payment.payment_date)}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">
                        {getPaymentMethodLabel(payment.payment_method)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-semibold">
                      {formatCurrency(payment.amount)}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {payment.note || '-'}
                    </TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-8 w-8">
                            ⋮
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onClick={() => onDeletePayment(payment.id)}
                            className="text-red-600"
                          >
                            <Trash2 className="h-4 w-4 mr-2" />
                            Usuń
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </CardContent>

      {/* Add Payment Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Dodaj płatność</DialogTitle>
            <DialogDescription>
              Zarejestruj nową płatność dla tej faktury
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Kwota (maks. {formatCurrency(remainingAmount)})</Label>
              <Input
                type="number"
                step="0.01"
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <div className="space-y-2">
              <Label>Data płatności</Label>
              <Input
                type="date"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <div className="space-y-2">
              <Label>Metoda płatności</Label>
              <Select value={paymentMethod} onValueChange={setPaymentMethod} disabled={isSubmitting}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="transfer">Przelew bankowy</SelectItem>
                  <SelectItem value="cash">Gotówka</SelectItem>
                  <SelectItem value="card">Karta kredytowa</SelectItem>
                  <SelectItem value="blik">BLIK</SelectItem>
                  <SelectItem value="online">Płatność online</SelectItem>
                  <SelectItem value="other">Inna metoda</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Notatka (opcjonalnie)</Label>
              <Textarea
                placeholder="Dodaj notatkę do tej płatności..."
                value={note}
                onChange={(e) => setNote(e.target.value)}
                disabled={isSubmitting}
                rows={3}
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsDialogOpen(false)}
              disabled={isSubmitting}
            >
              Anuluj
            </Button>
            <Button onClick={handleAddPayment} disabled={isSubmitting}>
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Plus className="h-4 w-4 mr-2" />
              )}
              Dodaj płatność
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
