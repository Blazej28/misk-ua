'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { CC_T } from '@/lib/client-comm/texts'

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    FB?: any
    fbAsyncInit?: () => void
  }
}

const GRAPH_VERSION = 'v25.0'

function loadSdk(appId: string): Promise<void> {
  return new Promise(resolve => {
    if (window.FB) return resolve()
    window.fbAsyncInit = () => {
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version: GRAPH_VERSION })
      resolve()
    }
    const s = document.createElement('script')
    s.src = 'https://connect.facebook.net/en_US/sdk.js'
    s.async = true
    s.defer = true
    s.crossOrigin = 'anonymous'
    document.body.appendChild(s)
  })
}

/**
 * „Połącz przez Meta” – Embedded Signup (aplikacja MiSK jako Tech Provider). Firma loguje się do Meta,
 * wybiera / zakłada konto WhatsApp Business i numer; z „współistnieniem” numer zostaje też w aplikacji
 * WhatsApp Business na telefonie. Kod i identyfikatory idą do serwera, token nigdy nie trafia do przeglądarki.
 */
export function MetaSignupButton({
  cid,
  appId,
  configId,
  disabled,
  onDone,
}: {
  cid: string
  appId: string
  configId: string
  disabled?: boolean
  onDone: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [coexistence, setCoexistence] = useState(true)
  const session = useRef<{ phone_number_id?: string; waba_id?: string }>({})

  useEffect(() => {
    const onMsg = (event: MessageEvent) => {
      if (!/(^|\.)facebook\.com$/.test(new URL(event.origin).hostname)) return
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data
        if (data?.type === 'WA_EMBEDDED_SIGNUP' && data.data)
          session.current = { phone_number_id: data.data.phone_number_id, waba_id: data.data.waba_id }
      } catch {
        /* inne wiadomości z okna Meta */
      }
    }
    window.addEventListener('message', onMsg)
    return () => window.removeEventListener('message', onMsg)
  }, [])

  const start = async () => {
    setBusy(true)
    await loadSdk(appId)
    window.FB.login(
      (res: any) => {
        const code = res?.authResponse?.code
        if (!code) return setBusy(false)
        // Identyfikatory przychodzą osobnym zdarzeniem – chwila zapasu
        setTimeout(async () => {
          const r = await fetch('/api/client-comm/channels/meta-signup', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ company_id: cid, code, coexistence, ...session.current }),
          })
          const j = await r.json().catch(() => ({}))
          setBusy(false)
          if (!r.ok) return toast.error(j.error ?? CC_T.error)
          toast.success(CC_T.waOwn.connected(j.number ?? ''))
          onDone()
        }, 800)
      },
      {
        config_id: configId,
        response_type: 'code',
        override_default_response_type: true,
        extras: {
          setup: {},
          sessionInfoVersion: '3',
          ...(coexistence ? { featureType: 'whatsapp_business_app_onboarding' } : {}),
        },
      },
    )
  }

  return (
    <div className="space-y-2">
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={coexistence} onCheckedChange={v => setCoexistence(v === true)} /> {CC_T.waOwn.coexistence}
      </label>
      <Button size="sm" disabled={disabled || busy} onClick={start}>
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {CC_T.waOwn.metaButton}
      </Button>
      <p className="text-xs text-muted-foreground">{CC_T.waOwn.metaButtonHint}</p>
    </div>
  )
}
