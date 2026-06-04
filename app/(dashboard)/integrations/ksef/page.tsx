'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import { ArrowLeft, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react'
import { Database } from '@/types/supabase'
import { useApp } from '@/lib/context'

type KsefIntegration = Database['public']['Tables']['ksef_integrations']['Row']

export default function KsefIntegrationPage() {
  const router = useRouter()
  const { toast } = useToast()
  const { activeCompany } = useApp()

  const [integration, setIntegration] = useState<KsefIntegration | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  
  // Form state
  const [permissionType, setPermissionType] = useState('issue_review')
  const [nip, setNip] = useState('')
  const [fullName, setFullName] = useState('')
  const [canIssueInvoices, setCanIssueInvoices] = useState(true)
  const [canIssueInvoicesDelegate, setCanIssueInvoicesDelegate] = useState(false)
  const [canReviewInvoices, setCanReviewInvoices] = useState(true)
  const [canReviewInvoicesDelegate, setCanReviewInvoicesDelegate] = useState(false)

  useEffect(() => {
    if (!activeCompany?.id) return
    fetchIntegration()
  }, [activeCompany?.id])

  const fetchIntegration = async () => {
    if (!activeCompany?.id) return
    setIsLoading(true)
    try {
      const response = await fetch(`/api/integrations/ksef?company_id=${activeCompany.id}`)
      const data = await response.json()
      if (data.integration) {
        setIntegration(data.integration)
        // Pre-fill form with company data
        setNip(activeCompany.nip || '')
        setFullName(activeCompany.name || '')
      }
    } catch (error) {
      console.error('[v0] Error fetching integration:', error)
    } finally {
      setIsLoading(false)
    }
  }

  const handleGrantPermissions = async () => {
    if (!activeCompany?.id) {
      toast.error('Wybierz firmę')
      return
    }

    if (!nip || !fullName) {
      toast.error('Wypełnij NIP i nazwę firmy')
      return
    }

    setIsSaving(true)
    try {
      const response = await fetch('/api/integrations/ksef/grant-permissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: activeCompany.id,
          permission_type: permissionType,
          nip,
          full_name: fullName,
          can_issue_invoices: canIssueInvoices,
          can_issue_invoices_delegate: canIssueInvoicesDelegate,
          can_review_invoices: canReviewInvoices,
          can_review_invoices_delegate: canReviewInvoicesDelegate,
        }),
      })

      const data = await response.json()

      if (response.ok && data.success) {
        toast.success('Uprawnienia zostały zarejestrowane')
        setIntegration(data.integration)
      } else {
        toast.error(data.error || 'Nie udało się zarejestrować uprawnień')
      }
    } catch (error) {
      console.error('[v0] Error granting permissions:', error)
      toast.error('Błąd komunikacji z serwerem')
    } finally {
      setIsSaving(false)
    }
  }

  const handleResignPermissions = async () => {
    if (!activeCompany?.id) return

    if (!confirm('Czy na pewno chcesz cofnąć uprawnienia?')) return

    setIsSaving(true)
    try {
      const response = await fetch('/api/integrations/ksef/resign-permissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: activeCompany.id,
        }),
      })

      const data = await response.json()

      if (response.ok && data.success) {
        toast.success('Uprawnienia zostały cofnięte')
        setIntegration(null)
      } else {
        toast.error(data.error || 'Nie udało się cofnąć uprawnień')
      }
    } catch (error) {
      console.error('[v0] Error resigning permissions:', error)
      toast.error('Błąd komunikacji z serwerem')
    } finally {
      setIsSaving(false)
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    )
  }

  return (
    <main className="max-w-4xl mx-auto p-6 space-y-8">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => router.back()}
          className="h-8 w-8"
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div>
          <h1 className="text-3xl font-bold">Integracja KSeF</h1>
          <p className="text-muted-foreground">{activeCompany?.name}</p>
        </div>
      </div>

      {/* Status */}
      {integration && (
        <Card className="border-green-200 bg-green-50">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-green-600" />
              <div>
                <CardTitle className="text-green-900">Połączono z KSeF</CardTitle>
                <CardDescription className="text-green-700">
                  Uprawnienia aktywne
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-green-800">
            <div>
              <span className="font-medium">NIP:</span> {integration.nip}
            </div>
            {integration.permission_granted_at && (
              <div>
                <span className="font-medium">Data udzielenia uprawnień:</span>{' '}
                {new Date(integration.permission_granted_at).toLocaleDateString('pl-PL')}
              </div>
            )}
            {integration.last_sync_at && (
              <div>
                <span className="font-medium">Ostatnia synchronizacja:</span>{' '}
                {new Date(integration.last_sync_at).toLocaleDateString('pl-PL')}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Permissions Form - Like KSeF UI */}
      <Card>
        <CardHeader>
          <CardTitle>Rodzaj uprawnień</CardTitle>
          <CardDescription>Określ zakres uprawnień dla aplikacji</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Permission Type Dropdown */}
          <div className="space-y-2">
            <Label htmlFor="permission-type" className="text-base font-medium">
              Rodzaj uprawnień <span className="text-red-500">*</span>
            </Label>
            <Select value={permissionType} onValueChange={setPermissionType}>
              <SelectTrigger id="permission-type" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="issue_review">
                  Podmiotowi do wystawiania i przeglądania faktur
                </SelectItem>
                <SelectItem value="issue_only">Podmiotowi do wystawiania faktur</SelectItem>
                <SelectItem value="review_only">Podmiotowi do przeglądania faktur</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Authorized Entity Data */}
          <div className="space-y-4 border-t pt-6">
            <h3 className="text-lg font-semibold">Dane podmiotu uprawnianego</h3>
            
            <div className="space-y-2">
              <Label htmlFor="nip" className="text-base font-medium">
                NIP <span className="text-red-500">*</span>
              </Label>
              <Input
                id="nip"
                placeholder="np. 7712928529"
                value={nip}
                onChange={(e) => setNip(e.target.value)}
                maxLength="10"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="fullname" className="text-base font-medium">
                Pełna nazwa <span className="text-red-500">*</span>
              </Label>
              <Input
                id="fullname"
                placeholder="np. Twoja Super Księgowa"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </div>
          </div>

          {/* Scope of Permissions */}
          <div className="space-y-4 border-t pt-6">
            <h3 className="text-lg font-semibold">Zakres uprawnień</h3>
            <p className="text-sm text-muted-foreground">
              Zaznaczenie co najmniej jednego uprawnienia jest obowiązkowe.
            </p>

            {/* Issue Invoices */}
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <Checkbox
                  id="issue"
                  checked={canIssueInvoices}
                  onCheckedChange={(checked) => setCanIssueInvoices(checked as boolean)}
                />
                <Label htmlFor="issue" className="font-medium cursor-pointer">
                  wystawiania faktur
                </Label>
              </div>
              <div className="flex items-center gap-3 ml-6">
                <Checkbox
                  id="issue-delegate"
                  checked={canIssueInvoicesDelegate}
                  onCheckedChange={(checked) => setCanIssueInvoicesDelegate(checked as boolean)}
                />
                <Label htmlFor="issue-delegate" className="text-sm text-muted-foreground cursor-pointer">
                  z prawem do dalszego przekazywania uprawnień
                </Label>
              </div>
            </div>

            {/* Review Invoices */}
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <Checkbox
                  id="review"
                  checked={canReviewInvoices}
                  onCheckedChange={(checked) => setCanReviewInvoices(checked as boolean)}
                />
                <Label htmlFor="review" className="font-medium cursor-pointer">
                  przeglądania faktur
                </Label>
              </div>
              <div className="flex items-center gap-3 ml-6">
                <Checkbox
                  id="review-delegate"
                  checked={canReviewInvoicesDelegate}
                  onCheckedChange={(checked) => setCanReviewInvoicesDelegate(checked as boolean)}
                />
                <Label htmlFor="review-delegate" className="text-sm text-muted-foreground cursor-pointer">
                  z prawem do dalszego przekazywania uprawnień
                </Label>
              </div>
            </div>
          </div>

          {/* Buttons */}
          <div className="flex gap-3 pt-6 border-t">
            <Button
              onClick={handleGrantPermissions}
              disabled={isSaving || (!canIssueInvoices && !canReviewInvoices)}
              className="bg-blue-600 hover:bg-blue-700"
            >
              {isSaving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Nadaj uprawnienia
            </Button>
            {integration && (
              <Button
                onClick={handleResignPermissions}
                disabled={isSaving}
                variant="destructive"
              >
                Zrezygnuj
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </main>
  )
}
