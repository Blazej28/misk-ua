import { NextRequest, NextResponse } from "next/server"
import { createServiceRoleClient } from "@/lib/supabase/server"
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { metaMarkRead } from '@/lib/whatsapp/meta'

// Oznacza wiadomość WhatsApp jako przeczytaną (niebieskie ptaszki u nadawcy)
export async function POST(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  const __g = await requireRowCompanyAccess('whatsapp_messages', __b?.messageId, { module: 'whatsapp' })
  if (__g.error) return __g.error
  try {
    const { messageId, messageSid } = await request.json()

    if (!messageSid) {
      return NextResponse.json(
        { error: "messageSid is required" },
        { status: 400 }
      )
    }

    // Meta: oznaczenie jako przeczytane (niebieskie ptaszki u nadawcy)
    if (!(await metaMarkRead(messageSid))) {
      return NextResponse.json({ error: "Failed to mark as read" }, { status: 502 })
    }

    // Update message status in database
    if (messageId) {
      const supabase = createServiceRoleClient()
      await supabase
        .from("whatsapp_messages")
        .update({ status: "read" })
        .eq("id", messageId)
    }

    console.log("[v0] Message marked as read:", messageSid)

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("[v0] Mark as read error:", error)
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    )
  }
}
