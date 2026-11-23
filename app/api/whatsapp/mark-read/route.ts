import { NextRequest, NextResponse } from "next/server"
import { createServiceRoleClient } from "@/lib/supabase/server"
import { requireRowCompanyAccess } from '@/lib/auth/company-access'

// Mark WhatsApp message as read by sending typing indicator
// This automatically shows blue checkmarks on sender's phone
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

    const accountSid = process.env.TWILIO_ACCOUNT_SID
    const authToken = process.env.TWILIO_AUTH_TOKEN

    if (!accountSid || !authToken) {
      console.error("[v0] Missing Twilio credentials")
      return NextResponse.json(
        { error: "Twilio credentials not configured" },
        { status: 500 }
      )
    }

    // Send typing indicator to Twilio - this marks the message as read
    const response = await fetch(
      "https://messaging.twilio.com/v2/Indicators/Typing.json",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization:
            "Basic " +
            Buffer.from(`${accountSid}:${authToken}`).toString("base64"),
        },
        body: new URLSearchParams({
          messageId: messageSid,
          channel: "whatsapp",
        }),
      }
    )

    const result = await response.json()

    if (!response.ok) {
      console.error("[v0] Twilio typing indicator error:", result)
      return NextResponse.json(
        { error: "Failed to mark as read", details: result },
        { status: response.status }
      )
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
