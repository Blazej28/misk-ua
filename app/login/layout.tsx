import { VisitorChatWidget } from '@/components/visitor-chat/visitor-chat-widget'

export default function LoginLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <>
      {children}
      <VisitorChatWidget />
    </>
  )
}
