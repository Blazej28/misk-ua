'use client'

import { Bell, Search, User, LogOut, Settings } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { SidebarTrigger } from '@/components/ui/sidebar'
import { Separator } from '@/components/ui/separator'
import { CompanySwitcher } from '@/components/company-switcher'
import { ThemeToggle } from '@/components/theme-toggle'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth'
import { Badge } from '@/components/ui/badge'
import { mockNotifications } from '@/lib/mock-data'
import Link from 'next/link'

// App Header component for the dashboard
export function AppHeader() {
  const { currentUser } = useApp()
  const { logout } = useAuth()
  const unreadNotifications = mockNotifications.filter(n => !n.read).length
  
  return (
    <header className="sticky top-0 z-40 flex h-16 items-center gap-4 border-b bg-background px-4 lg:px-6">
      <SidebarTrigger className="-ml-1" />
      
      <Separator orientation="vertical" className="h-6" />
      
      <CompanySwitcher />
      
      <div className="flex-1" />
      
      {/* Search */}
      <div className="relative hidden md:block">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Szukaj..."
          className="w-64 pl-9 bg-muted/50"
        />
      </div>
      
      {/* Theme Toggle */}
      <ThemeToggle />
      
      {/* Settings Button */}
      <Link href="/settings">
        <Button variant="ghost" size="icon" title="Ustawienia">
          <Settings className="h-5 w-5" />
        </Button>
      </Link>
      
      {/* Notifications */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="relative">
            <Bell className="h-5 w-5" />
            {unreadNotifications > 0 && (
              <Badge 
                className="absolute -top-1 -right-1 h-5 w-5 p-0 flex items-center justify-center text-xs bg-red-500 text-white"
              >
                {unreadNotifications}
              </Badge>
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-80">
          <DropdownMenuLabel>Powiadomienia</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {mockNotifications.slice(0, 5).map((notification) => {
            const isForMe = !notification.assigned_to || notification.assigned_to === currentUser?.id || notification.forwarded_to === currentUser?.id
            
            return (
              <DropdownMenuItem 
                key={notification.id} 
                className={`flex flex-col items-start gap-1 cursor-pointer ${!isForMe ? 'opacity-60' : ''}`}
              >
                <div className="flex items-center gap-2 w-full">
                  <span className="font-medium text-sm">{notification.title}</span>
                  {!notification.read && (
                    <span className="h-2 w-2 rounded-full bg-primary ml-auto" />
                  )}
                  {!isForMe && (
                    <span className="text-xs text-muted-foreground ml-1">(nie dla Ciebie)</span>
                  )}
                  {notification.forwarded_to && (
                    <span className="text-xs bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-200 px-1.5 rounded ml-auto">
                      Przesłane
                    </span>
                  )}
                </div>
                <span className="text-xs text-muted-foreground">{notification.message}</span>
              </DropdownMenuItem>
            )
          })}
          <DropdownMenuSeparator />
          <DropdownMenuItem className="text-center justify-center text-primary cursor-pointer">
            Zobacz wszystkie
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      
      {/* User Menu */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon">
            <User className="h-5 w-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel>
            <div className="flex flex-col">
              <span>{currentUser.name}</span>
              <span className="text-xs font-normal text-muted-foreground">{currentUser.email}</span>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem 
            onClick={logout}
            className="cursor-pointer text-red-600 focus:text-red-600"
          >
            <LogOut className="h-4 w-4 mr-2" />
            Wyloguj się
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  )
}
