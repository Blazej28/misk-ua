/**
 * DOKUMENTACJA: Moduł Faktur - Obsługa Dokumentów
 * 
 * Implementuje obsługę trzech typów dokumentów:
 * 1. Faktura Korygująca (correction)
 * 2. Faktura Zaliczkowa (advance) 
 * 3. Faktura Końcowa (final)
 * 
 * KLUCZ API:
 * - createCorrectionInvoice() - tworzy korektę do istniejącej faktury
 * - createAdvanceInvoice() - tworzy samodzielną zaliczkę
 * - createFinalInvoice() - tworzy końcową z powiązaną zaliczką(ami)
 * 
 * - canCreateCorrection() - waliduje czy można wystawić korektę
 * - canUseAsAdvanceInvoice() - sprawdza czy faktura może być zaliczką
 * - validateCorrectionInvoice() - pełna walidacja korekty
 * - validateFinalInvoice() - pełna walidacja końcowej
 * 
 * - generateCorrectionNumber() - numer format KOR/2024/001
 * - generateAdvanceNumber() - numer format ZAL/2024/001
 * - generateFinalNumber() - numer format FIN/2024/001
 * 
 * POLA W INVOICE:
 * - correction_reason: powód korekty
 * - corrected_fields: lista pól które zmieniono
 * - corrected_values: obiekt z wartościami before/after
 * - related_document_id: ID faktury źródłowej (dla korekty)
 * - advance_invoice_ids_linked: IDs zaliczek w fakturze końcowej
 * - total_advance_amount: suma zaliczek w końcowej
 * 
 * MVP LIMITATIONS:
 * - Brak pełnej księgowej złożoności zaliczek
 * - Nie automatyczne anulowanie poprzednich korekt
 * - Brak śledzenia sekwencji korekt
 * - UI pokazuje ostrzeżenie o weryfikacji księgowej
 * 
 * Każdy dokument ma własną numerację i status
 */

import React, { useState } from 'react'
import { AlertTriangle, ChevronRight, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Alert, AlertDescription } from '@/components/ui/alert'

interface InvoiceDocumentCreatorProps {
  sourceInvoice: any // Invoice type
  onCreateCorrection?: (correction: any) => void
  onCreateAdvance?: (advance: any) => void
  onCreateFinal?: (final: any) => void
}

export function InvoiceDocumentCreator({
  sourceInvoice,
  onCreateCorrection,
  onCreateAdvance,
  onCreateFinal,
}: InvoiceDocumentCreatorProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<'correction' | 'advance' | 'final'>('correction')

  return (
    <>
      <Button variant="outline" onClick={() => setIsOpen(true)}>
        <Plus className="h-4 w-4 mr-2" />
        Dokument powiązany
      </Button>

      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Utwórz dokument powiązany</DialogTitle>
            <DialogDescription>
              Faktura: {sourceInvoice?.invoice_number}
            </DialogDescription>
          </DialogHeader>

          <Alert className="border-amber-200 bg-amber-50">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <AlertDescription className="text-amber-700">
              Dokumenty powiązane wymagają weryfikacji księgowej. Każdy dokument zostanie zaksięgowany osobno.
            </AlertDescription>
          </Alert>

          <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as any)} className="w-full">
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="correction">Korekta</TabsTrigger>
              <TabsTrigger value="advance">Zaliczka</TabsTrigger>
              <TabsTrigger value="final">Końcowa</TabsTrigger>
            </TabsList>

            <TabsContent value="correction" className="space-y-4">
              <CorrectionDocumentForm
                sourceInvoice={sourceInvoice}
                onSubmit={(data) => {
                  onCreateCorrection?.(data)
                  setIsOpen(false)
                }}
              />
            </TabsContent>

            <TabsContent value="advance" className="space-y-4">
              <AdvanceDocumentForm
                onSubmit={(data) => {
                  onCreateAdvance?.(data)
                  setIsOpen(false)
                }}
              />
            </TabsContent>

            <TabsContent value="final" className="space-y-4">
              <FinalDocumentForm
                sourceInvoice={sourceInvoice}
                onSubmit={(data) => {
                  onCreateFinal?.(data)
                  setIsOpen(false)
                }}
              />
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>
    </>
  )
}

function CorrectionDocumentForm({ sourceInvoice, onSubmit }: any) {
  return (
    <div className="space-y-4">
      <div className="bg-blue-50 border border-blue-200 rounded p-3">
        <p className="text-sm text-blue-700">
          <strong>Faktura korygująca</strong> - zmienia wartości w istniejącej fakturze
        </p>
        <p className="text-xs text-blue-600 mt-1">
          Można wystawić tylko do faktury: wystawiona, wysłana lub opłacona
        </p>
      </div>

      <Button
        onClick={() =>
          onSubmit({
            sourceInvoiceId: sourceInvoice.id,
            type: 'correction',
          })
        }
        className="w-full"
      >
        Utwórz korektę
        <ChevronRight className="h-4 w-4 ml-2" />
      </Button>
    </div>
  )
}

function AdvanceDocumentForm({ onSubmit }: any) {
  return (
    <div className="space-y-4">
      <div className="bg-green-50 border border-green-200 rounded p-3">
        <p className="text-sm text-green-700">
          <strong>Faktura zaliczkowa</strong> - avans na poczet zamówienia
        </p>
        <p className="text-xs text-green-600 mt-1">
          Można później powiązać z fakturą końcową
        </p>
      </div>

      <Button
        onClick={() =>
          onSubmit({
            type: 'advance',
          })
        }
        className="w-full"
      >
        Utwórz zaliczkę
        <ChevronRight className="h-4 w-4 ml-2" />
      </Button>
    </div>
  )
}

function FinalDocumentForm({ sourceInvoice, onSubmit }: any) {
  return (
    <div className="space-y-4">
      <div className="bg-purple-50 border border-purple-200 rounded p-3">
        <p className="text-sm text-purple-700">
          <strong>Faktura końcowa</strong> - rozliczenie z zaliczkami
        </p>
        <p className="text-xs text-purple-600 mt-1">
          Zawiera jedną lub więcej zaliczek. Kwota końcowa = zaliczka + pozostałość
        </p>
      </div>

      <Button
        onClick={() =>
          onSubmit({
            sourceInvoiceId: sourceInvoice.id,
            type: 'final',
          })
        }
        className="w-full"
      >
        Utwórz końcową
        <ChevronRight className="h-4 w-4 ml-2" />
      </Button>
    </div>
  )
}

export default InvoiceDocumentCreator
