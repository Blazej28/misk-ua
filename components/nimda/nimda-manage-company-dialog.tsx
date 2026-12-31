'use client'

import { Users, Shield, ChevronRight, Loader2, Plus, UserPlus, Search, Edit, UserMinus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { USER_ROLE_LABELS, COMPANY_USER_ROLE_LABELS } from '@/lib/types'
import { ASSIGNABLE_ROLES, TEAM_ROLES, TEAM_ROLE_HINTS } from '@/lib/team'
import { type NimdaAdmin } from './use-nimda-admin'

export function NimdaManageCompanyDialog({ a }: { a: NimdaAdmin }) {
  const {
    accountants,
    isManageDialogOpen,
    manageSubView,
    setManageSubView,
    editingUserRoles,
    setEditingUserRoles,
    selectedRoles,
    setSelectedRoles,
    searchUserQuery,
    setSearchUserQuery,
    searchUserResults,
    setSearchUserResults,
    isSearching,
    newCompanyUser,
    setNewCompanyUser,
    selectedCompany,
    isSaving,
    handleRemoveAccountant,
    handleAddRoleToUser,
    handleSearchUsers,
    handleCreateAndAddUserToCompany,
    handleSaveUserRoles,
    openEditRoles,
    handleCloseManageDialog,
  } = a
  return (
    <Dialog open={isManageDialogOpen} onOpenChange={handleCloseManageDialog}>
      <DialogContent className="max-w-3xl max-h-[90vh] bg-zinc-900 border-zinc-700 text-white">
        <DialogHeader>
          <DialogTitle className="text-white flex items-center gap-2">
            {manageSubView !== 'main' && (
              <Button
                aria-label="Następny"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setManageSubView('main')
                  setEditingUserRoles(null)
                  setSelectedRoles([])
                  setSearchUserQuery('')
                  setSearchUserResults([])
                }}
                className="text-zinc-400 hover:text-white p-1"
              >
                <ChevronRight className="h-4 w-4 rotate-180" />
              </Button>
            )}
            {manageSubView === 'main' && 'Zarządzaj użytkownikami'}
            {manageSubView === 'add-accountant' && 'Dodaj księgową'}
            {manageSubView === 'add-owner' && 'Dodaj właściciela/admina'}
            {manageSubView === 'add-user' && 'Dodaj nowego użytkownika'}
            {manageSubView === 'edit-roles' && `Edytuj role: ${editingUserRoles?.userName}`}
            {manageSubView === 'search-user' && 'Wyszukaj użytkownika'}
          </DialogTitle>
          <DialogDescription className="text-zinc-400">Firma: {selectedCompany?.name}</DialogDescription>
        </DialogHeader>

        <ScrollArea className="max-h-[60vh] pr-4">
          {/* Main View */}
          {manageSubView === 'main' && (
            <div className="space-y-6">
              {/* Accountants Section */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h4 className="font-medium text-white flex items-center gap-2">
                    <Shield className="h-4 w-4 text-emerald-400" />
                    Księgowe ({selectedCompany?.accountants.length || 0})
                  </h4>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setManageSubView('add-accountant')}
                    className="border-emerald-600 text-emerald-400 hover:bg-emerald-500/20 hover:text-emerald-300"
                  >
                    <Plus className="h-4 w-4 mr-1" />
                    Dodaj księgową
                  </Button>
                </div>
                {selectedCompany?.accountants.length === 0 ? (
                  <p className="text-sm text-zinc-400 p-3 bg-zinc-800/50 rounded-lg border border-dashed border-zinc-700">
                    Brak przypisanych księgowych
                  </p>
                ) : (
                  <div className="space-y-2">
                    {selectedCompany?.accountants.map(acc => {
                      const userAllRoles = selectedCompany.users.filter(u => u.user_id === acc.id).map(u => u.role)

                      return (
                        <div
                          key={acc.id}
                          className="flex items-center justify-between p-3 rounded-lg border border-zinc-700 bg-zinc-800"
                        >
                          <div className="flex-1">
                            <p className="font-medium text-white">{acc.name}</p>
                            <p className="text-sm text-zinc-400">{acc.email}</p>
                            {userAllRoles.length > 1 && (
                              <div className="flex gap-1 mt-1">
                                {userAllRoles.map(role => (
                                  <Badge key={role} variant="outline" className="text-xs border-zinc-600 text-zinc-400">
                                    {COMPANY_USER_ROLE_LABELS[role as keyof typeof COMPANY_USER_ROLE_LABELS] || role}
                                  </Badge>
                                ))}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            <Button
                              aria-label="Edytuj"
                              variant="ghost"
                              size="sm"
                              onClick={() => openEditRoles(acc.id, acc.name)}
                              className="text-zinc-400 hover:text-white hover:bg-zinc-700"
                            >
                              <Edit className="h-4 w-4" />
                            </Button>
                            <Button
                              aria-label="Usuń osobę"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleRemoveAccountant(acc.id)}
                              disabled={isSaving}
                              className="text-red-400 hover:text-red-300 hover:bg-red-500/20"
                            >
                              <UserMinus className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              <Separator className="bg-zinc-700" />

              {/* Owners & Admins Section */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h4 className="font-medium text-white flex items-center gap-2">
                    <Users className="h-4 w-4 text-amber-400" />
                    Właściciele i admini ({selectedCompany?.owners.length || 0})
                  </h4>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setManageSubView('add-owner')}
                    className="border-amber-600 text-amber-400 hover:bg-amber-500/20 hover:text-amber-300"
                  >
                    <Plus className="h-4 w-4 mr-1" />
                    Dodaj właściciela/admina
                  </Button>
                </div>
                {selectedCompany?.owners.length === 0 ? (
                  <p className="text-sm text-zinc-400 p-3 bg-zinc-800/50 rounded-lg border border-dashed border-zinc-700">
                    Brak właścicieli lub adminów
                  </p>
                ) : (
                  <div className="space-y-2">
                    {/* Group by user to show all roles */}
                    {(() => {
                      const ownerUsers = new Map<string, { name: string; email: string; roles: string[] }>()
                      selectedCompany?.users
                        .filter(u => u.role === 'company_owner' || u.role === 'company_admin')
                        .forEach(u => {
                          const existing = ownerUsers.get(u.user_id)
                          if (existing) {
                            existing.roles.push(u.role)
                          } else {
                            ownerUsers.set(u.user_id, { name: u.user_name, email: u.user_email, roles: [u.role] })
                          }
                        })

                      return Array.from(ownerUsers.entries()).map(([userId, user]) => (
                        <div
                          key={userId}
                          className="flex items-center justify-between p-3 rounded-lg border border-zinc-700 bg-zinc-800"
                        >
                          <div className="flex-1">
                            <p className="font-medium text-white">{user.name}</p>
                            <p className="text-sm text-zinc-400">{user.email}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <div className="flex gap-1">
                              {user.roles.includes('company_owner') && (
                                <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/30">Właściciel</Badge>
                              )}
                              {user.roles.includes('company_admin') && (
                                <Badge className="bg-blue-500/20 text-blue-400 border-blue-500/30">Admin</Badge>
                              )}
                            </div>
                            <Button
                              aria-label="Edytuj"
                              variant="ghost"
                              size="sm"
                              onClick={() => openEditRoles(userId, user.name)}
                              className="text-zinc-400 hover:text-white hover:bg-zinc-700"
                            >
                              <Edit className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      ))
                    })()}
                  </div>
                )}
              </div>

              <Separator className="bg-zinc-700" />

              {/* Other Users Section */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h4 className="font-medium text-white flex items-center gap-2">
                    <UserPlus className="h-4 w-4 text-zinc-400" />
                    Pozostali użytkownicy
                  </h4>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setManageSubView('search-user')}
                    className="border-zinc-600 text-zinc-300 hover:bg-zinc-700 hover:text-white"
                  >
                    <Plus className="h-4 w-4 mr-1" />
                    Dodaj użytkownika
                  </Button>
                </div>
                {(() => {
                  const otherUsers = new Map<string, { name: string; email: string; roles: string[] }>()
                  selectedCompany?.users
                    .filter(u => u.role !== 'accountant' && u.role !== 'company_owner' && u.role !== 'company_admin')
                    .forEach(u => {
                      const existing = otherUsers.get(u.user_id)
                      if (existing) {
                        existing.roles.push(u.role)
                      } else {
                        otherUsers.set(u.user_id, { name: u.user_name, email: u.user_email, roles: [u.role] })
                      }
                    })

                  if (otherUsers.size === 0) {
                    return (
                      <p className="text-sm text-zinc-400 p-3 bg-zinc-800/50 rounded-lg border border-dashed border-zinc-700">
                        Brak innych użytkowników
                      </p>
                    )
                  }

                  return (
                    <div className="space-y-2">
                      {Array.from(otherUsers.entries()).map(([userId, user]) => (
                        <div
                          key={userId}
                          className="flex items-center justify-between p-3 rounded-lg border border-zinc-700 bg-zinc-800"
                        >
                          <div className="flex-1">
                            <p className="font-medium text-white">{user.name}</p>
                            <p className="text-sm text-zinc-400">{user.email}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <div className="flex gap-1 flex-wrap">
                              {user.roles.map(role => (
                                <Badge key={role} variant="outline" className="text-xs border-zinc-600 text-zinc-300">
                                  {COMPANY_USER_ROLE_LABELS[role as keyof typeof COMPANY_USER_ROLE_LABELS] || role}
                                </Badge>
                              ))}
                            </div>
                            <Button
                              aria-label="Edytuj"
                              variant="ghost"
                              size="sm"
                              onClick={() => openEditRoles(userId, user.name)}
                              className="text-zinc-400 hover:text-white hover:bg-zinc-700"
                            >
                              <Edit className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                })()}
              </div>

              <Separator className="bg-zinc-700" />

              {/* Add New User Section */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h4 className="font-medium text-white flex items-center gap-2">
                    <UserPlus className="h-4 w-4 text-blue-400" />
                    Dodaj nowego użytkownika do firmy
                  </h4>
                </div>
                <Button
                  variant="outline"
                  onClick={() => setManageSubView('add-user')}
                  className="w-full border-blue-600 text-blue-400 hover:bg-blue-500/20 hover:text-blue-300"
                >
                  <Plus className="h-4 w-4 mr-2" />
                  Utwórz i dodaj nowego użytkownika
                </Button>
              </div>
            </div>
          )}

          {/* Add Accountant View */}
          {manageSubView === 'add-accountant' && (
            <div className="space-y-4">
              <p className="text-sm text-zinc-400">
                Wybierz księgową do przypisania. Pokazani są użytkownicy z rolą globalną: Księgowa, Administrator biura
                lub Super Admin.
              </p>
              <div className="space-y-2">
                {accountants
                  .filter(acc => {
                    // Filter out those already assigned as accountant to this company
                    const alreadyAccountant = selectedCompany?.users.some(
                      u => u.user_id === acc.id && u.role === 'accountant',
                    )
                    return !alreadyAccountant
                  })
                  .map(acc => (
                    <div
                      key={acc.id}
                      className="flex items-center justify-between p-3 rounded-lg border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 cursor-pointer"
                      onClick={() => handleAddRoleToUser(acc.id, 'accountant')}
                    >
                      <div>
                        <p className="font-medium text-white">{acc.name}</p>
                        <p className="text-sm text-zinc-400">{acc.email}</p>
                      </div>
                      <Badge variant="outline" className="border-zinc-600 text-zinc-400">
                        {USER_ROLE_LABELS[acc.role as keyof typeof USER_ROLE_LABELS] || acc.role}
                      </Badge>
                    </div>
                  ))}
                {accountants.filter(
                  acc => !selectedCompany?.users.some(u => u.user_id === acc.id && u.role === 'accountant'),
                ).length === 0 && (
                  <p className="text-sm text-zinc-400 p-4 text-center">
                    Wszystkie księgowe są już przypisane do tej firmy
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Add Owner/Admin View */}
          {manageSubView === 'add-owner' && (
            <div className="space-y-4">
              <p className="text-sm text-zinc-400">Wyszukaj użytkownika i dodaj go jako właściciela lub admina.</p>
              <div className="space-y-3">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                  <Input
                    placeholder="Szukaj po imieniu lub emailu..."
                    value={searchUserQuery}
                    onChange={e => {
                      setSearchUserQuery(e.target.value)
                      handleSearchUsers(e.target.value)
                    }}
                    className="pl-10 bg-zinc-800 border-zinc-700 text-white"
                  />
                </div>

                {isSearching && (
                  <div className="flex items-center justify-center p-4">
                    <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
                  </div>
                )}

                {!isSearching && searchUserResults.length > 0 && (
                  <div className="space-y-2">
                    {searchUserResults.map(user => {
                      const existingRoles =
                        selectedCompany?.users.filter(u => u.user_id === user.id).map(u => u.role) || []

                      return (
                        <div key={user.id} className="p-3 rounded-lg border border-zinc-700 bg-zinc-800">
                          <div className="flex items-center justify-between mb-2">
                            <div>
                              <p className="font-medium text-white">{user.name}</p>
                              <p className="text-sm text-zinc-400">{user.email}</p>
                            </div>
                          </div>
                          <div className="flex gap-2">
                            {!existingRoles.includes('company_owner') && (
                              <Button
                                size="sm"
                                onClick={() => handleAddRoleToUser(user.id, 'company_owner')}
                                disabled={isSaving}
                                className="bg-amber-700 hover:bg-amber-800 text-white"
                              >
                                + Właściciel
                              </Button>
                            )}
                            {!existingRoles.includes('company_admin') && (
                              <Button
                                size="sm"
                                onClick={() => handleAddRoleToUser(user.id, 'company_admin')}
                                disabled={isSaving}
                                className="bg-blue-600 hover:bg-blue-700 text-white"
                              >
                                + Admin
                              </Button>
                            )}
                            {existingRoles.includes('company_owner') && existingRoles.includes('company_admin') && (
                              <p className="text-sm text-zinc-400">Użytkownik ma już obie role</p>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}

                {!isSearching && searchUserQuery.length >= 2 && searchUserResults.length === 0 && (
                  <p className="text-sm text-zinc-400 p-4 text-center">Nie znaleziono użytkowników</p>
                )}
              </div>
            </div>
          )}

          {/* Search & Add User View */}
          {manageSubView === 'search-user' && (
            <div className="space-y-4">
              <p className="text-sm text-zinc-400">
                Wyszukaj istniejącego użytkownika i przypisz mu role w tej firmie.
              </p>
              <div className="space-y-3">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                  <Input
                    placeholder="Szukaj po imieniu lub emailu..."
                    value={searchUserQuery}
                    onChange={e => {
                      setSearchUserQuery(e.target.value)
                      handleSearchUsers(e.target.value)
                    }}
                    className="pl-10 bg-zinc-800 border-zinc-700 text-white"
                  />
                </div>

                {isSearching && (
                  <div className="flex items-center justify-center p-4">
                    <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
                  </div>
                )}

                {!isSearching && searchUserResults.length > 0 && (
                  <div className="space-y-2">
                    {searchUserResults.map(user => {
                      const existingRoles =
                        selectedCompany?.users.filter(u => u.user_id === user.id).map(u => u.role) || []

                      return (
                        <div key={user.id} className="p-3 rounded-lg border border-zinc-700 bg-zinc-800">
                          <div className="flex items-center justify-between mb-3">
                            <div>
                              <p className="font-medium text-white">{user.name}</p>
                              <p className="text-sm text-zinc-400">{user.email}</p>
                              {existingRoles.length > 0 && (
                                <div className="flex gap-1 mt-1">
                                  <span className="text-xs text-zinc-400">Aktualne role:</span>
                                  {existingRoles.map(r => (
                                    <Badge key={r} variant="outline" className="text-xs border-zinc-600 text-zinc-400">
                                      {COMPANY_USER_ROLE_LABELS[r as keyof typeof COMPANY_USER_ROLE_LABELS] || r}
                                    </Badge>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="space-y-2">
                            <p className="text-xs text-zinc-400">Dodaj role:</p>
                            <div className="flex flex-wrap gap-2">
                              {ASSIGNABLE_ROLES.map(
                                role =>
                                  !existingRoles.includes(role) && (
                                    <Button
                                      key={role}
                                      size="sm"
                                      variant="outline"
                                      onClick={() => handleAddRoleToUser(user.id, role)}
                                      disabled={isSaving}
                                      className="border-zinc-600 text-zinc-300 hover:bg-zinc-700"
                                    >
                                      + {COMPANY_USER_ROLE_LABELS[role]}
                                    </Button>
                                  ),
                              )}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Add New User View */}
          {manageSubView === 'add-user' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label className="text-zinc-300">Imię i nazwisko *</Label>
                <Input
                  aria-label="Imię i nazwisko"
                  value={newCompanyUser.name}
                  onChange={e => setNewCompanyUser({ ...newCompanyUser, name: e.target.value })}
                  placeholder="Олена Коваленко"
                  className="bg-zinc-800 border-zinc-700 text-white"
                />
              </div>

              <div className="space-y-2">
                <Label className="text-zinc-300">Email *</Label>
                <Input
                  aria-label="Email"
                  type="email"
                  value={newCompanyUser.email}
                  onChange={e => setNewCompanyUser({ ...newCompanyUser, email: e.target.value })}
                  placeholder="jan@example.com"
                  className="bg-zinc-800 border-zinc-700 text-white"
                />
                <p className="text-xs text-zinc-400">
                  Jeśli użytkownik z tym emailem już istnieje, zostanie przypisany do firmy bez tworzenia duplikatu.
                </p>
              </div>

              <div className="space-y-2">
                <Label className="text-zinc-300">Role w tej firmie *</Label>
                <div className="grid grid-cols-2 gap-2 p-3 rounded-lg border border-zinc-700 bg-zinc-800">
                  {TEAM_ROLES.map(role => (
                    <div key={role} className="flex items-center space-x-2">
                      <Checkbox
                        id={`new-user-role-${role}`}
                        checked={newCompanyUser.companyRoles.includes(role)}
                        onCheckedChange={checked => {
                          if (checked) {
                            setNewCompanyUser({
                              ...newCompanyUser,
                              companyRoles: [...newCompanyUser.companyRoles, role],
                            })
                          } else {
                            setNewCompanyUser({
                              ...newCompanyUser,
                              companyRoles: newCompanyUser.companyRoles.filter(r => r !== role),
                            })
                          }
                        }}
                        className="border-zinc-600 data-[state=checked]:bg-blue-600"
                      />
                      <label
                        htmlFor={`new-user-role-${role}`}
                        title={TEAM_ROLE_HINTS[role]}
                        className="text-sm text-zinc-300 cursor-pointer"
                      >
                        {COMPANY_USER_ROLE_LABELS[role]}
                      </label>
                    </div>
                  ))}
                </div>
              </div>

              <Button
                onClick={handleCreateAndAddUserToCompany}
                disabled={
                  isSaving || !newCompanyUser.name || !newCompanyUser.email || newCompanyUser.companyRoles.length === 0
                }
                className="w-full bg-blue-600 hover:bg-blue-700 text-white"
              >
                {isSaving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Utwórz i dodaj do firmy
              </Button>
            </div>
          )}

          {/* Edit Roles View */}
          {manageSubView === 'edit-roles' && editingUserRoles && (
            <div className="space-y-4">
              <p className="text-sm text-zinc-400">
                Wybierz role dla użytkownika <span className="text-white font-medium">{editingUserRoles.userName}</span>{' '}
                w tej firmie. Użytkownik może mieć wiele ról jednocześnie.
              </p>

              <div className="grid grid-cols-2 gap-3 p-4 rounded-lg border border-zinc-700 bg-zinc-800">
                {TEAM_ROLES.map(role => (
                  <div key={role} className="flex items-center space-x-3">
                    <Checkbox
                      id={`edit-role-${role}`}
                      checked={selectedRoles.includes(role)}
                      onCheckedChange={checked => {
                        if (checked) {
                          setSelectedRoles([...selectedRoles, role])
                        } else {
                          setSelectedRoles(selectedRoles.filter(r => r !== role))
                        }
                      }}
                      className="border-zinc-600 data-[state=checked]:bg-blue-600"
                    />
                    <label
                      htmlFor={`edit-role-${role}`}
                      title={TEAM_ROLE_HINTS[role]}
                      className="text-sm text-zinc-300 cursor-pointer"
                    >
                      {COMPANY_USER_ROLE_LABELS[role]}
                    </label>
                  </div>
                ))}
              </div>

              {selectedRoles.length === 0 && (
                <p className="text-sm text-amber-400">
                  Uwaga: Usunięcie wszystkich ról spowoduje odłączenie użytkownika od tej firmy.
                </p>
              )}

              <div className="flex gap-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    setManageSubView('main')
                    setEditingUserRoles(null)
                    setSelectedRoles([])
                  }}
                  className="flex-1 border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                >
                  Anuluj
                </Button>
                <Button
                  onClick={handleSaveUserRoles}
                  disabled={isSaving}
                  className="flex-1 bg-blue-600 hover:bg-blue-700 text-white"
                >
                  {isSaving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                  Zapisz zmiany
                </Button>
              </div>
            </div>
          )}
        </ScrollArea>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={handleCloseManageDialog}
            className="border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white"
          >
            Zamknij
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
