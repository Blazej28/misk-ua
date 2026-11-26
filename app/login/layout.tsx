import { AuthFonts } from '@/components/public-site/auth-fonts'
import { VisitorChatWidget } from '@/components/visitor-chat/visitor-chat-widget'

export default function LoginLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <>
      <AuthFonts>{children}</AuthFonts>
      <VisitorChatWidget />
    </>
  )
}
