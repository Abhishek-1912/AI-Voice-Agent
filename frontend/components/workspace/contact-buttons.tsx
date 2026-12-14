import { CalendarPlus, MessageCircle, Phone } from 'lucide-react'
import { telLink, whatsappLink } from '@/lib/contact-links'

const button = 'inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-semibold transition-colors hover:border-primary hover:text-primary'

/** WhatsApp and phone for one person. Show only after checking that they may be contacted. */
export function ContactButtons({ name, phone, message }: { name: string; phone: string; message: string }) {
  const chat = whatsappLink(phone, message)
  const call = telLink(phone)
  if (!chat || !call) return <span className="text-xs text-muted-foreground">No number</span>
  return (
    <span className="flex gap-1.5">
      <a href={chat} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${name}`} className={button}>
        <MessageCircle className="size-3.5" aria-hidden="true" /> WhatsApp
      </a>
      <a href={call} aria-label={`Phone ${name}`} className={button}>
        <Phone className="size-3.5" aria-hidden="true" /> Phone
      </a>
    </span>
  )
}

export function AddToCalendar({ name, href }: { name: string; href: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`Add ${name} to Google Calendar`} className={button}>
      <CalendarPlus className="size-3.5" aria-hidden="true" /> Add to Google Calendar
    </a>
  )
}
