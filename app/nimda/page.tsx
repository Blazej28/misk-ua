'use client'

import Link from 'next/link'
import {
  Building2,
  Users,
  Shield,
  AlertTriangle,
  FileText,
  Settings,
  RefreshCw,
  Loader2,
  Bell,
  Key,
  AlertCircle,
  Archive,
  ShieldAlert,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { AdminTiles } from '@/components/nimda/admin-tiles'
import { MissionControl } from '@/components/nimda/mission-control'
import { AddCompanyDialog } from '@/components/nimda/add-company-dialog'
import { DeletedCompaniesPanel } from '@/components/nimda/deleted-companies-panel'
import { NipAttemptsPanel } from '@/components/nimda/nip-attempts-panel'
import { TeamManager } from '@/components/team/team-manager'
import { ConfirmationDialog, initialConfirmationState } from '@/components/nimda/confirmation-dialog'
import { NimdaCompaniesTab } from '@/components/nimda/nimda-companies-tab'
import { NimdaUsersTab } from '@/components/nimda/nimda-users-tab'
import { NimdaAccountantsTab } from '@/components/nimda/nimda-accountants-tab'
import { NimdaSettingsTab } from '@/components/nimda/nimda-settings-tab'
import { NimdaAssignAccountantDialog } from '@/components/nimda/nimda-assign-accountant-dialog'
import { NimdaManageCompanyDialog } from '@/components/nimda/nimda-manage-company-dialog'
import { NimdaAddUserDialog } from '@/components/nimda/nimda-add-user-dialog'
import { useNimdaAdmin } from '@/components/nimda/use-nimda-admin'

export default function NimdaPage() {
  const a = useNimdaAdmin()
  const {
    accountants,
    stats,
    isLoading,
    activeTab,
    setActiveTab,
    deletedCount,
    setDeletedCount,
    nipAttempts24h,
    setNipAttempts24h,
    teamCompany,
    setTeamCompany,
    isAddCompanyDialogOpen,
    setIsAddCompanyDialogOpen,
    confirmation,
    setConfirmation,
    fetchData,
    goToSection,
  } = a

  // Render

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-black">
        <Loader2 className="h-8 w-8 animate-spin text-zinc-400" />
      </div>
    )
  }

  return (
    <div className="space-y-6 bg-black min-h-screen p-0 sm:p-6 min-w-0">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold text-white">Panel Super Admina</h1>
          <p className="text-zinc-400">Zarządzanie całym systemem</p>
        </div>
        <Button
          variant="outline"
          onClick={fetchData}
          className="border-zinc-700 bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white"
        >
          <RefreshCw className="h-4 w-4 mr-2" />
          Odśwież
        </Button>
      </div>

      <MissionControl />

      {/* Quick Stats */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {(
          [
            {
              label: 'Użytkowników',
              value: stats.totalUsers,
              icon: Users,
              tone: 'bg-blue-500/15 text-blue-400',
              go: () => goToSection('users'),
            },
            {
              label: 'Firm',
              value: stats.totalCompanies,
              icon: Building2,
              tone: 'bg-emerald-500/15 text-emerald-400',
              go: () => goToSection('companies', 'all'),
            },
            {
              label: 'Księgowych',
              value: stats.totalAccountants,
              icon: Shield,
              tone: 'bg-purple-500/15 text-purple-400',
              go: () => goToSection('accountants'),
            },
            {
              label: 'Bez księgowej',
              value: stats.companiesWithoutAccountant,
              icon: AlertTriangle,
              tone: 'bg-amber-500/15 text-amber-400',
              go: () => goToSection('companies', 'no-accountant'),
            },
          ] as const
        ).map(s => (
          <button
            key={s.label}
            type="button"
            onClick={s.go}
            className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-900 p-3 text-left transition-colors hover:border-zinc-600 hover:bg-zinc-800/60 sm:p-4"
          >
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${s.tone}`}>
              <s.icon className="h-5 w-5" />
            </span>
            <span className="min-w-0">
              <span className="block text-2xl font-bold leading-none text-white tabular-nums">{s.value}</span>
              <span className="mt-1 block text-xs text-zinc-400 sm:text-sm">{s.label}</span>
            </span>
          </button>
        ))}
      </div>

      <AdminTiles />

      {/* Main Tabs */}
      <Tabs id="nimda-tabs" value={activeTab} onValueChange={setActiveTab} className="space-y-4 scroll-mt-4">
        <TabsList className="bg-zinc-900 border border-zinc-800 w-full max-w-full justify-start overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0 [&>*]:flex-none">
          <TabsTrigger
            value="companies"
            className="data-[state=active]:bg-zinc-800 data-[state=active]:text-white text-zinc-400"
          >
            <Building2 className="h-4 w-4 mr-2" />
            Wszystkie firmy
          </TabsTrigger>
          <TabsTrigger
            value="users"
            className="data-[state=active]:bg-zinc-800 data-[state=active]:text-white text-zinc-400"
          >
            <Users className="h-4 w-4 mr-2" />
            Użytkownicy
          </TabsTrigger>
          <TabsTrigger
            value="accountants"
            className="data-[state=active]:bg-zinc-800 data-[state=active]:text-white text-zinc-400"
          >
            <Shield className="h-4 w-4 mr-2" />
            Księgowe
          </TabsTrigger>
          <TabsTrigger
            value="settings"
            className="data-[state=active]:bg-zinc-800 data-[state=active]:text-white text-zinc-400"
          >
            <Settings className="h-4 w-4 mr-2" />
            Ustawienia
          </TabsTrigger>
          <TabsTrigger
            value="referral-codes"
            className="data-[state=active]:bg-zinc-800 data-[state=active]:text-white text-zinc-400"
          >
            <Key className="h-4 w-4 mr-2" />
            Kody referencyjne
          </TabsTrigger>
          <TabsTrigger
            value="notifications"
            className="data-[state=active]:bg-zinc-800 data-[state=active]:text-white text-zinc-400"
          >
            <Bell className="h-4 w-4 mr-2" />
            Routing powiadomień
          </TabsTrigger>
          <TabsTrigger
            value="deleted"
            className="data-[state=active]:bg-zinc-800 data-[state=active]:text-white text-zinc-400"
          >
            <Archive className="h-4 w-4 mr-2" />
            Usunięte podmioty
            {deletedCount > 0 && (
              <span className="ml-2 rounded-full bg-amber-500/20 px-1.5 text-xs text-amber-300">{deletedCount}</span>
            )}
          </TabsTrigger>
          <TabsTrigger
            value="nip-attempts"
            className="data-[state=active]:bg-zinc-800 data-[state=active]:text-white text-zinc-400"
          >
            <ShieldAlert className="h-4 w-4 mr-2" />
            Próby NIP
            {nipAttempts24h > 0 && (
              <span className="ml-2 rounded-full bg-red-500/20 px-1.5 text-xs text-red-300">{nipAttempts24h}</span>
            )}
          </TabsTrigger>
        </TabsList>

        <Dialog open={!!teamCompany} onOpenChange={o => !o && setTeamCompany(null)}>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Użytkownicy i zaproszenia: {teamCompany?.name}</DialogTitle>
              <DialogDescription>
                Jako superadmin możesz zaprosić osobę, zaakceptować prośbę i zmienić uprawnienia.
              </DialogDescription>
            </DialogHeader>
            {teamCompany && <TeamManager companyId={teamCompany.id} />}
          </DialogContent>
        </Dialog>

        <TabsContent value="nip-attempts" className="space-y-4" forceMount hidden={activeTab !== 'nip-attempts'}>
          <NipAttemptsPanel onCount={setNipAttempts24h} />
        </TabsContent>

        <TabsContent value="deleted" className="space-y-4" forceMount hidden={activeTab !== 'deleted'}>
          <DeletedCompaniesPanel onChanged={setDeletedCount} />
        </TabsContent>

        {/* Companies Tab */}
        <NimdaCompaniesTab a={a} />

        {/* Users Tab */}
        <NimdaUsersTab a={a} />

        {/* Accountants Tab */}
        <NimdaAccountantsTab a={a} />

        {/* Settings Tab */}
        <NimdaSettingsTab a={a} />

        {/* Referral Codes Tab */}
        <TabsContent value="referral-codes" className="space-y-4">
          <Card className="bg-zinc-900 border-zinc-800">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Key className="h-5 w-5" />
                Kody referencyjne księgowych
              </CardTitle>
              <CardDescription>Link polecający biura (przypisanie klienta do księgowej)</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <p className="text-zinc-400">Link biura tworzy się i kopiuje na stronie „Mój link”:</p>
                <div className="flex gap-2">
                  <Button
                    asChild
                    variant="outline"
                    className="border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white"
                  >
                    <Link href="/my-link">
                      <FileText className="h-4 w-4 mr-2" />
                      Mój link referencyjny
                    </Link>
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Notifications Routing Tab */}
        <TabsContent value="notifications" className="space-y-4">
          <Card className="bg-zinc-900 border-zinc-800">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Bell className="h-5 w-5" />
                Routing i zarządzanie powiadomieniami
              </CardTitle>
              <CardDescription>Konfiguracja routingu powiadomień i logów systemu</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <p className="text-zinc-400">
                  System powiadomień inteligentnie routuje wiadomości dla odpowiednich osób i umożliwia forwarding.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Card className="bg-zinc-800 border-zinc-700">
                    <CardContent className="pt-6">
                      <div className="flex items-start gap-4">
                        <AlertCircle className="h-6 w-6 text-amber-700 dark:text-amber-400 flex-shrink-0 mt-0.5" />
                        <div>
                          <h4 className="font-medium text-white mb-1">Routing powiadomień</h4>
                          <p className="text-sm text-zinc-400">
                            Powiadomienia filtrują się na podstawie assigned_to i forwarded_to
                          </p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                  <Card className="bg-zinc-800 border-zinc-700">
                    <CardContent className="pt-6">
                      <div className="flex items-start gap-4">
                        <Bell className="h-6 w-6 text-blue-500 flex-shrink-0 mt-0.5" />
                        <div>
                          <h4 className="font-medium text-white mb-1">Forwarding</h4>
                          <p className="text-sm text-zinc-400">Możliwość przesyłania powiadomień do członków zespołu</p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Assign Accountant Dialog */}
      <NimdaAssignAccountantDialog a={a} />

      {/* Manage Users Dialog */}
      <NimdaManageCompanyDialog a={a} />

      {/* Add User Dialog */}
      <NimdaAddUserDialog a={a} />

      {/* Add Company Dialog - Full version with NIP lookup, owner, accountants */}
      <AddCompanyDialog
        open={isAddCompanyDialogOpen}
        onOpenChange={setIsAddCompanyDialogOpen}
        accountants={accountants}
        onSuccess={fetchData}
      />

      {/* Confirmation Dialog for dangerous actions */}
      <ConfirmationDialog
        open={confirmation.open}
        onOpenChange={open => !confirmation.loading && setConfirmation(prev => ({ ...prev, open }))}
        title={confirmation.title}
        description={confirmation.description}
        helperText={confirmation.helperText}
        confirmLabel={confirmation.confirmLabel}
        cancelLabel={confirmation.cancelLabel}
        variant={confirmation.variant}
        loading={confirmation.loading}
        onConfirm={confirmation.onConfirm}
        onCancel={() => setConfirmation(initialConfirmationState)}
      />
    </div>
  )
}
