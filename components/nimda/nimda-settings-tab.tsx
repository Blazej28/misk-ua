'use client'

import { APP_LOCALE } from '@/lib/country'
import { AlertTriangle, Loader2, UserPlus } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { TabsContent } from '@/components/ui/tabs'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { type NimdaAdmin } from './use-nimda-admin'

export function NimdaSettingsTab({ a }: { a: NimdaAdmin }) {
  const {
    accountants,
    stats,
    autoAssignAccountant,
    autoAssignEnabledAt,
    defaultAccountantId,
    isSavingSettings,
    isAssigningToExisting,
    handleToggleAutoAssign,
    handleChangeDefaultAccountant,
    handleAssignToExistingCompanies,
  } = a
  return (
    <TabsContent value="settings" className="space-y-4">
      {/* Auto-assign accountant settings */}
      <Card className="bg-zinc-900 border-zinc-800">
        <CardContent className="pt-6 space-y-6">
          {/* Toggle auto-assign */}
          <div className="flex items-center justify-between">
            <div className="flex-1">
              <p className="font-medium text-white">Włącz automatyczne przypisywanie</p>
              <p className="text-sm text-zinc-400">
                Nowe firmy będą automatycznie przypisywane do domyślnej księgowej.
              </p>
              <p className="text-xs text-zinc-400 mt-1">Dotyczy tylko nowych firm tworzonych od momentu włączenia.</p>
              {autoAssignAccountant && autoAssignEnabledAt && (
                <p className="text-xs text-emerald-700 dark:text-emerald-400 mt-1">
                  Włączone od:{' '}
                  {new Date(autoAssignEnabledAt).toLocaleDateString(APP_LOCALE, {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </p>
              )}
            </div>
            <Switch checked={autoAssignAccountant} onCheckedChange={handleToggleAutoAssign} />
          </div>

          {/* Show only when auto-assign is enabled */}
          {autoAssignAccountant && (
            <>
              {/* Warning if enabled but no default accountant */}
              {!defaultAccountantId && (
                <div className="p-3 bg-amber-900/20 border border-amber-800/30 rounded-lg">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400 shrink-0" />
                    <p className="text-sm text-amber-700 dark:text-amber-400">
                      Automatyczne przypisywanie jest włączone, ale nie wybrano domyślnej księgowej.
                    </p>
                  </div>
                </div>
              )}

              {/* Default accountant select */}
              <div className="space-y-2">
                <label className="text-sm font-medium text-white">Domyślna księgowa</label>
                <Select
                  value={defaultAccountantId}
                  onValueChange={handleChangeDefaultAccountant}
                  disabled={isSavingSettings}
                >
                  <SelectTrigger className="bg-zinc-800 border-zinc-700 text-white">
                    <SelectValue placeholder="Wybierz domyślną księgową" />
                  </SelectTrigger>
                  <SelectContent className="bg-zinc-900 border-zinc-700">
                    <SelectItem value="__none__" className="text-zinc-400 hover:bg-zinc-800">
                      -- Brak domyślnej księgowej --
                    </SelectItem>
                    {accountants.map(accountant => (
                      <SelectItem key={accountant.id} value={accountant.id} className="text-white hover:bg-zinc-800">
                        {accountant.name} ({accountant.email})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-zinc-400">
                  Nowa domyślna księgowa będzie przypisywana tylko do nowych firm tworzonych od teraz.
                </p>
              </div>

              {/* Separator */}
              <div className="border-t border-zinc-800 pt-4">
                <p className="text-sm font-medium text-white mb-2">Akcje jednorazowe</p>
                <p className="text-sm text-zinc-400 mb-4">
                  Przypisz domyślną księgową do istniejących firm, które obecnie nie mają żadnej księgowej.
                </p>
                <Button
                  variant="outline"
                  onClick={handleAssignToExistingCompanies}
                  disabled={!defaultAccountantId || isAssigningToExisting}
                  className="border-zinc-700 bg-zinc-800 text-white hover:bg-zinc-700"
                >
                  {isAssigningToExisting ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <UserPlus className="h-4 w-4 mr-2" />
                  )}
                  Przypisz domyślną księgową do firm bez księgowej ({stats.companiesWithoutAccountant})
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Other settings */}
      <Card className="bg-zinc-900 border-zinc-800">
        <CardHeader>
          <CardTitle className="text-white">Inne ustawienia</CardTitle>
          <CardDescription className="text-zinc-400">Dodatkowa konfiguracja systemu</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-medium text-white">Tryb demo</p>
              <p className="text-sm text-zinc-400">Włącz dane demonstracyjne</p>
            </div>
            <Switch />
          </div>

          <div className="flex items-center justify-between">
            <div>
              <p className="font-medium text-white">Powiadomienia WhatsApp</p>
              <p className="text-sm text-zinc-400">Włącz integrację z WhatsApp</p>
            </div>
            <Switch defaultChecked />
          </div>
        </CardContent>
      </Card>
    </TabsContent>
  )
}
