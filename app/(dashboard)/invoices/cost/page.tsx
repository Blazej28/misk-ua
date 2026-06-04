'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Upload, AlertCircle, CheckCircle2, Loader2, DollarSign } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useApp } from '@/lib/context'
import { toast } from 'sonner'

export default function AddCostPage() {
  const router = useRouter()
  const { activeCompany } = useApp()
  
  const [tab, setTab] = useState('upload')
  const [uploadStatus, setUploadStatus] = useState<'idle' | 'uploading' | 'processing' | 'done' | 'error'>('idle')
  const [file, setFile] = useState<File | null>(null)
  const [extractedData, setExtractedData] = useState<{
    invoiceNumber?: string
    seller?: string
    sellerNip?: string
    date?: string
    amount?: string
    vatAmount?: string
    gross?: string
  } | null>(null)
  
  // Manual entry
  const [manualData, setManualData] = useState({
    invoiceNumber: '',
    seller: '',
    sellerNip: '',
    date: '',
    amount: '',
    vatAmount: '',
    gross: '',
    costType: 'general',
  })
  
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0]
    if (selectedFile) {
      if (!['application/pdf', 'image/jpeg', 'image/png', 'text/xml'].includes(selectedFile.type)) {
        toast.error('Obsługiwane formaty: PDF, JPG, PNG, XML')
        return
      }
      setFile(selectedFile)
      simulateOCR(selectedFile)
    }
  }
  
  const simulateOCR = (file: File) => {
    setUploadStatus('uploading')
    setTimeout(() => {
      setUploadStatus('processing')
      setTimeout(() => {
        // Simulate OCR extraction
        setExtractedData({
          invoiceNumber: 'FK/2026/001',
          seller: 'ABC Distribution Sp. z o.o.',
          sellerNip: '1234567890',
          date: new Date().toISOString().split('T')[0],
          amount: '5000.00',
          vatAmount: '1150.00',
          gross: '6150.00',
        })
        setUploadStatus('done')
      }, 2000)
    }, 1000)
  }
  
  const handleConfirm = () => {
    if (!extractedData && !Object.values(manualData).some(v => v)) {
      toast.error('Nie uzupełniono danych')
      return
    }
    
    toast.success('Faktura kosztowa dodana pomyślnie')
    setTimeout(() => router.push('/invoices'), 1000)
  }
  
  if (!activeCompany) {
    return (
      <div className="p-6">
        <div className="text-center text-muted-foreground">
          Wybierz firmę aby dodać koszt
        </div>
      </div>
    )
  }
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="sm" onClick={() => router.back()}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <h1 className="text-3xl font-bold">Dodaj fakturę kosztową</h1>
        </div>
      </div>
      
      {/* Tabs */}
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="upload">Upload pliku</TabsTrigger>
          <TabsTrigger value="manual">Ręczne wprowadzenie</TabsTrigger>
          <TabsTrigger value="whatsapp">WhatsApp</TabsTrigger>
        </TabsList>
        
        {/* Upload tab */}
        <TabsContent value="upload" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Prześlij plik faktury</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              {uploadStatus === 'idle' && (
                <div>
                  <div className="border-2 border-dashed border-gray-300 rounded-lg p-12 text-center hover:border-gray-400 cursor-pointer transition">
                    <Upload className="h-12 w-12 mx-auto mb-4 text-gray-400" />
                    <p className="font-medium mb-2">Przeciągnij plik tutaj</p>
                    <p className="text-sm text-gray-500 mb-4">lub kliknij aby wybrać</p>
                    <input
                      type="file"
                      onChange={handleFileSelect}
                      accept=".pdf,.jpg,.jpeg,.png,.xml"
                      className="hidden"
                      id="file-upload"
                    />
                    <label htmlFor="file-upload">
                      <Button as="span" variant="outline">
                        Wybierz plik
                      </Button>
                    </label>
                    <p className="text-xs text-gray-400 mt-4">Obsługiwane: PDF, JPG, PNG, XML</p>
                  </div>
                </div>
              )}
              
              {uploadStatus === 'uploading' && (
                <div className="flex items-center justify-center py-12">
                  <div className="text-center">
                    <Loader2 className="h-8 w-8 animate-spin mx-auto mb-2" />
                    <p>Przesyłanie pliku...</p>
                  </div>
                </div>
              )}
              
              {uploadStatus === 'processing' && (
                <div className="flex items-center justify-center py-12">
                  <div className="text-center">
                    <Loader2 className="h-8 w-8 animate-spin mx-auto mb-2" />
                    <p>Rozpoznawanie danych (OCR/AI)...</p>
                  </div>
                </div>
              )}
              
              {(uploadStatus === 'done' || extractedData) && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 p-4 bg-green-50 border border-green-200 rounded-lg">
                    <CheckCircle2 className="h-5 w-5 text-green-600" />
                    <p className="text-sm text-green-800">Dane rozpoznane pomyślnie</p>
                  </div>
                  
                  {extractedData && (
                    <div className="grid grid-cols-2 gap-4 p-4 bg-gray-50 rounded">
                      <div>
                        <Label className="text-xs text-gray-600">Numer faktury</Label>
                        <p className="font-mono text-sm mt-1">{extractedData.invoiceNumber}</p>
                      </div>
                      <div>
                        <Label className="text-xs text-gray-600">Sprzedawca</Label>
                        <p className="text-sm mt-1">{extractedData.seller}</p>
                      </div>
                      <div>
                        <Label className="text-xs text-gray-600">NIP sprzedawcy</Label>
                        <p className="font-mono text-sm mt-1">{extractedData.sellerNip}</p>
                      </div>
                      <div>
                        <Label className="text-xs text-gray-600">Data wystawienia</Label>
                        <p className="text-sm mt-1">{extractedData.date}</p>
                      </div>
                      <div>
                        <Label className="text-xs text-gray-600">Netto</Label>
                        <p className="font-mono font-bold text-sm mt-1">{extractedData.amount} zł</p>
                      </div>
                      <div>
                        <Label className="text-xs text-gray-600">VAT</Label>
                        <p className="font-mono font-bold text-sm mt-1">{extractedData.vatAmount} zł</p>
                      </div>
                      <div className="col-span-2">
                        <Label className="text-xs text-gray-600">Razem brutto</Label>
                        <p className="font-mono font-bold text-lg mt-1">{extractedData.gross} zł</p>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
        
        {/* Manual entry tab */}
        <TabsContent value="manual" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Wprowadź dane faktury ręcznie</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Numer faktury</Label>
                  <Input
                    value={manualData.invoiceNumber}
                    onChange={(e) => setManualData({...manualData, invoiceNumber: e.target.value})}
                    placeholder="FK/2026/001"
                  />
                </div>
                <div>
                  <Label>Data wystawienia</Label>
                  <Input
                    type="date"
                    value={manualData.date}
                    onChange={(e) => setManualData({...manualData, date: e.target.value})}
                  />
                </div>
              </div>
              
              <div>
                <Label>Sprzedawca</Label>
                <Input
                  value={manualData.seller}
                  onChange={(e) => setManualData({...manualData, seller: e.target.value})}
                  placeholder="Nazwa firmy"
                />
              </div>
              
              <div>
                <Label>NIP sprzedawcy</Label>
                <Input
                  value={manualData.sellerNip}
                  onChange={(e) => setManualData({...manualData, sellerNip: e.target.value})}
                  placeholder="1234567890"
                />
              </div>
              
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <Label>Netto</Label>
                  <Input
                    type="number"
                    value={manualData.amount}
                    onChange={(e) => setManualData({...manualData, amount: e.target.value})}
                    placeholder="0.00"
                  />
                </div>
                <div>
                  <Label>VAT</Label>
                  <Input
                    type="number"
                    value={manualData.vatAmount}
                    onChange={(e) => setManualData({...manualData, vatAmount: e.target.value})}
                    placeholder="0.00"
                  />
                </div>
                <div>
                  <Label>Brutto</Label>
                  <Input
                    type="number"
                    value={manualData.gross}
                    onChange={(e) => setManualData({...manualData, gross: e.target.value})}
                    placeholder="0.00"
                  />
                </div>
              </div>
              
              <div>
                <Label>Typ kosztu</Label>
                <select
                  value={manualData.costType}
                  onChange={(e) => setManualData({...manualData, costType: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm"
                >
                  <option value="general">Ogólny</option>
                  <option value="materials">Materiały</option>
                  <option value="services">Usługi</option>
                  <option value="transport">Transport</option>
                  <option value="utilities">Media</option>
                </select>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
        
        {/* WhatsApp tab */}
        <TabsContent value="whatsapp" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Pobierz faktury z WhatsApp</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex items-center gap-4 p-6 bg-blue-50 rounded-lg border border-blue-200">
                <AlertCircle className="h-6 w-6 text-blue-600" />
                <div>
                  <p className="font-medium text-blue-900">Funkcja w przygotowaniu</p>
                  <p className="text-sm text-blue-700">Automatyczne pobieranie faktur z WhatsApp będzie dostępne wkrótce</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
      
      {/* Action buttons */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex gap-2 justify-end">
            <Button variant="outline" onClick={() => router.back()}>
              Anuluj
            </Button>
            <Button className="bg-blue-600 hover:bg-blue-700" onClick={handleConfirm}>
              <CheckCircle2 className="h-4 w-4 mr-2" />
              Zatwierdź i dodaj
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
