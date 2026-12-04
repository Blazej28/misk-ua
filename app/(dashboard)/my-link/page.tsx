'use client'

import { useState, useEffect, useCallback } from 'react'
import { useApp } from '@/lib/context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Copy, Plus, Link2, Users, Trash2, Check, Building2, UserPlus, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { InfoTip } from '@/components/personal/info-tip'

interface ReferralCode {
  id: string
  code: string
  name: string | null
  is_active: boolean
  uses_count: number
  created_at: string
  expires_at: string | null
}

interface Client {
  id: string
  name: string
  email: string
  created_at: string
  companies: { id: string; name: string; nip: string }[]
}

interface UnassignedCompany {
  id: string
  name: string
  nip: string | null
  owner_name?: string | null
  owner_email?: string | null
  created_at?: string | null
}

// Bezpieczna funkcja formatowania daty
const formatDate = (value?: string | null): string => {
  if (!value) return 'Brak daty'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Brak daty'
  return date.toLocaleDateString('pl-PL')
}

export default function MyLinkPage() {
  const { currentUser } = useApp()
  const [referralCodes, setReferralCodes] = useState<ReferralCode[]>([])
  const [clients, setClients] = useState<Client[]>([])
  const [unassignedCompanies, setUnassignedCompanies] = useState<UnassignedCompany[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [newCodeName, setNewCodeName] = useState('')
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false)
  const [copiedCode, setCopiedCode] = useState<string | null>(null)
  const [assigningCompanyId, setAssigningCompanyId] = useState<string | null>(null)

  // Fetch data function
  const fetchData = useCallback(async () => {
    setIsLoading(true)
    try {
      // Fetch referral codes
      const codesRes = await fetch(`/api/referral?accountantUserId=${currentUser.id}`)
      if (codesRes.ok) {
        const codesData = await codesRes.json()
        setReferralCodes(codesData.codes || [])
      }

      // Fetch clients (users who registered with this accountant's codes)
      const clientsRes = await fetch(`/api/user-accountants?accountantId=${currentUser.id}`)
      if (clientsRes.ok) {
        const clientsData = await clientsRes.json()
        setClients(clientsData.clients || [])
      }

      // Fetch unassigned companies
      const unassignedRes = await fetch('/api/user-accountants?unassigned=true')
      if (unassignedRes.ok) {
        const unassignedData = await unassignedRes.json()
        setUnassignedCompanies(unassignedData.companies || [])
      }
    } catch (error) {
      console.error('[my-link] Error fetching data:', error)
      toast.error('Nie udało się pobrać danych')
    } finally {
      setIsLoading(false)
    }
  }, [currentUser.id])

  // Fetch referral codes and clients
  useEffect(() => {
    fetchData()
  }, [fetchData])

  const handleCreateCode = async () => {
    try {
      const response = await fetch('/api/referral', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountantUserId: currentUser.id,
          name: newCodeName || 'Link główny',
        }),
      })

      if (response.ok) {
        const data = await response.json()
        setReferralCodes(prev => [...prev, data.code])
        setNewCodeName('')
        setIsCreateDialogOpen(false)
        toast.success('Kod referral został utworzony')
      } else {
        toast.error('Nie udało się utworzyć kodu')
      }
    } catch (error) {
      console.error('[my-link] Error creating code:', error)
      toast.error('Wystąpił błąd')
    }
  }

  const handleDeleteCode = async (codeId: string) => {
    try {
      const response = await fetch(`/api/referral?codeId=${codeId}`, {
        method: 'DELETE',
      })

      if (response.ok) {
        setReferralCodes(prev => prev.filter(c => c.id !== codeId))
        toast.success('Kod został usunięty')
      } else {
        toast.error('Nie udało się usunąć kodu')
      }
    } catch (error) {
      console.error('[my-link] Error deleting code:', error)
      toast.error('Wystąpił błąd')
    }
  }

  const handleAssignToMe = async (companyId: string) => {
    setAssigningCompanyId(companyId)
    try {
      const response = await fetch('/api/user-accountants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'assign_accountant_to_company',
          companyId,
          accountantUserId: currentUser.id,
        }),
      })

      const data = await response.json()

      if (response.ok && data.success) {
        toast.success(data.message || 'Firma została przypisana do Ciebie')
        // Usuń firmę z listy lokalnie
        setUnassignedCompanies(prev => prev.filter(company => company.id !== companyId))
        // Odśwież pozostałe dane
        await fetchData()
      } else {
        toast.error(data.error || 'Nie udało się przypisać firmy')
      }
    } catch (error) {
      console.error('[my-link] Error assigning company:', error)
      toast.error('Wystąpił błąd podczas przypisywania firmy')
    } finally {
      setAssigningCompanyId(null)
    }
  }

  const REFERRAL_BASE_URL = (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')

  const copyToClipboard = async (code: string) => {
    const link = `${REFERRAL_BASE_URL}/register?ref=${code}`
    
    try {
      // Try modern Clipboard API first
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(link)
      } else {
        // Fallback for restricted environments (iframes, non-secure contexts)
        const textArea = document.createElement('textarea')
        textArea.value = link
        textArea.style.position = 'fixed'
        textArea.style.left = '-999999px'
        textArea.style.top = '-999999px'
        document.body.appendChild(textArea)
        textArea.focus()
        textArea.select()
        document.execCommand('copy')
        document.body.removeChild(textArea)
      }
      setCopiedCode(code)
      toast.success('Link skopiowany do schowka')
      setTimeout(() => setCopiedCode(null), 2000)
    } catch (err) {
      console.error('[my-link] Failed to copy:', err)
      // Show link in prompt as last resort
      window.prompt('Skopiuj link:', link)
    }
  }

  const getRegisterLink = (code: string) => {
    return `${REFERRAL_BASE_URL}/register?ref=${code}`
  }

  return (
    <div className="flex flex-col gap-6 p-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Mój link <InfoTip icon="help" label="Co tu widać?">Udostępnij link klientom - po rejestracji zostaną automatycznie przypisani do Ciebie jako głównej księgowej</InfoTip></h1>
      </div>

      {/* Referral Links Section */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Link2 className="h-5 w-5" />
              Moje linki referral
            </CardTitle>
            <CardDescription>
              Klienci, którzy zarejestrują się przez te linki będą automatycznie przypisani do Ciebie
            </CardDescription>
          </div>
          <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="mr-2 h-4 w-4" />
                Nowy link
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Utwórz nowy link referral</DialogTitle>
                <DialogDescription>
                  Nadaj nazwę linkowi, żeby łatwo go rozpoznać (np. &quot;Kampania Facebook&quot;, &quot;Strona WWW&quot;)
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-4 py-4">
                <div className="grid gap-2">
                  <Label htmlFor="name">Nazwa linku</Label>
                  <Input
                    id="name"
                    placeholder="np. Link główny, Kampania 2024..."
                    value={newCodeName}
                    onChange={(e) => setNewCodeName(e.target.value)}
                  />
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setIsCreateDialogOpen(false)}>
                  Anuluj
                </Button>
                <Button onClick={handleCreateCode} type="button">
                  Utwórz link
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="text-center py-8 text-muted-foreground">Ładowanie...</div>
          ) : referralCodes.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              Nie masz jeszcze żadnych linków referral. Kliknij &quot;Nowy link&quot;, żeby utworzyć pierwszy.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nazwa</TableHead>
                  <TableHead>Link</TableHead>
                  <TableHead className="text-center">Uzycia</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Akcje</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {referralCodes.map((code) => (
                  <TableRow key={code.id}>
                    <TableCell className="font-medium">{code.name || 'Link główny'}</TableCell>
                    <TableCell>
                      <button
                        onClick={() => copyToClipboard(code.code)}
                        className="text-left cursor-pointer hover:bg-muted/50 rounded transition-colors"
                        title="Kliknij, aby skopiować"
                      >
                        <code className="text-xs bg-muted px-2 py-1 rounded block max-w-[300px] truncate">
                          {getRegisterLink(code.code)}
                        </code>
                      </button>
                    </TableCell>
                    <TableCell className="text-center">
                      <Badge variant="secondary">{code.uses_count}</Badge>
                    </TableCell>
                    <TableCell>
                      {code.is_active ? (
                        <Badge variant="default" className="bg-green-500">Aktywny</Badge>
                      ) : (
                        <Badge variant="secondary">Nieaktywny</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => copyToClipboard(code.code)}
                        >
                          {copiedCode === code.code ? (
                            <Check className="h-4 w-4" />
                          ) : (
                            <Copy className="h-4 w-4" />
                          )}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleDeleteCode(code.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Clients Section */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-5 w-5" />
            Moi klienci ({clients.length})
          </CardTitle>
          <CardDescription>
            Klienci, którzy zarejestrowali się przez Twoje linki referral
          </CardDescription>
        </CardHeader>
        <CardContent>
          {clients.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              Jeszcze nikt nie zarejestrował się przez Twój link
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Klient</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Firmy</TableHead>
                  <TableHead>Data rejestracji</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {clients.map((client) => (
                  <TableRow key={client.id}>
                    <TableCell className="font-medium">{client.name}</TableCell>
                    <TableCell>{client.email}</TableCell>
                    <TableCell>
                      {client.companies && client.companies.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {client.companies.map((company) => (
                            <Badge key={company.id} variant="outline">
                              {company.name}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <span className="text-muted-foreground">Brak firm</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {formatDate(client.created_at)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Unassigned Companies Section */}
      {unassignedCompanies.length > 0 && (
        <Card className="border-orange-200 bg-orange-50/50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-orange-700">
              <Building2 className="h-5 w-5" />
              Firmy bez księgowej ({unassignedCompanies.length})
            </CardTitle>
            <CardDescription>
              Firmy, które nie mają przypisanej księgowej w systemie. Możesz przypisać je do swojego panelu.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Firma</TableHead>
                  <TableHead>NIP</TableHead>
                  <TableHead>Właściciel</TableHead>
                  <TableHead>Data utworzenia</TableHead>
                  <TableHead className="text-right">Akcja</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {unassignedCompanies.map((company) => (
                  <TableRow key={company.id}>
                    <TableCell className="font-medium">{company.name}</TableCell>
                    <TableCell>{company.nip || 'Brak'}</TableCell>
                    <TableCell>
                      <div>
                        <div>{company.owner_name || 'Brak danych'}</div>
                        {company.owner_email && (
                          <div className="text-xs text-muted-foreground">{company.owner_email}</div>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      {formatDate(company.created_at)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        onClick={() => handleAssignToMe(company.id)}
                        disabled={assigningCompanyId === company.id}
                      >
                        {assigningCompanyId === company.id ? (
                          <>
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            Przypisywanie...
                          </>
                        ) : (
                          <>
                            <UserPlus className="mr-2 h-4 w-4" />
                            Przypisz do mnie
                          </>
                        )}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
