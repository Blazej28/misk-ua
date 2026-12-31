'use client'

import { COMPANY_REGISTRY_LOOKUP, TAX_ID_T, hasCompanyCodeLength, isValidUaCompanyCode } from '@/lib/country/ua/ids'

import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { Card, CardContent } from '@/components/ui/card'
import { VisitorChatWidget } from '@/components/visitor-chat/visitor-chat-widget'
import { RegisterFormFull } from '@/components/register/register-form-full'
import { RegisterFormSimple } from '@/components/register/register-form-simple'
import { pickRegisterForm } from '@/lib/register/variant'

/** Krótki albo pełny (zapasowy) formularz – wybór w lib/register/variant.ts. */
function RegisterSwitch() {
  const searchParams = useSearchParams()
  return pickRegisterForm(searchParams) === 'pelny' ? <RegisterFormFull /> : <RegisterFormSimple />
}

export default function RegisterPage() {
  return (
    <>
      <Suspense
        fallback={
          <div className="flex items-center justify-center min-h-screen bg-background">
            <Card className="w-full max-w-md">
              <CardContent className="pt-6 text-center">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto mb-4" />
                <p className="text-muted-foreground">Ładowanie...</p>
              </CardContent>
            </Card>
          </div>
        }
      >
        <RegisterSwitch />
      </Suspense>
      <VisitorChatWidget />
    </>
  )
}
