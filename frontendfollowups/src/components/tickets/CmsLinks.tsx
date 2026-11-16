import type { MouseEvent, ReactNode } from 'react'
import { ArrowUpRight, MessageSquare, NotebookPen } from 'lucide-react'
import type { Ticket } from '@/api/tickets.api'
import { cn } from '@/lib/utils'

// Links from a ticket into the CMS — the client's file, and the MOM or client
// request it came from. The CMS is another app in the same shell (/cms), so
// the shell's address changes and its router takes over.
function go(e: MouseEvent, path: string) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
  e.preventDefault()
  e.stopPropagation()
  window.history.pushState({}, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

export const cmsClientPath = (clientId: string, tab?: 'meetings' | 'requests') => `/cms/clients/${clientId}${tab ? `?tab=${tab}` : ''}`

export function CmsLink({ to, className, children, title }: { to: string; className?: string; children: ReactNode; title?: string }) {
  return (
    <a href={to} onClick={(e) => go(e, to)} className={className} title={title}>
      {children}
    </a>
  )
}

// The client's name, opening its file in the CMS when the ticket is linked to one.
export function ClientName({ t, className }: { t: Pick<Ticket, 'client' | 'clientName'>; className?: string }) {
  if (!t.clientName) return null
  if (!t.client) return <span className={className}>{t.clientName}</span>
  return (
    <CmsLink to={cmsClientPath(t.client)} className={cn('inline-flex items-center gap-0.5 hover:underline', className)} title={`Open ${t.clientName}'s file in the CMS`}>
      {t.clientName}
      <ArrowUpRight className="size-3 opacity-60" />
    </CmsLink>
  )
}

// "From a MOM" / "From a client request" — where this ticket came from.
export function CmsOrigin({ t, className }: { t: Pick<Ticket, 'client' | 'clientName' | 'origin'>; className?: string }) {
  const o = t.origin
  if (!o || !t.client) return null
  const mom = o.kind === 'mom'
  const Icon = mom ? NotebookPen : MessageSquare
  return (
    <CmsLink
      to={cmsClientPath(t.client, mom ? 'meetings' : 'requests')}
      className={cn('inline-flex w-fit items-center gap-1.5 rounded-lg bg-primary/8 px-2.5 py-1 text-xs font-semibold text-primary hover:bg-primary/12', className)}
      title="Open it in the CMS"
    >
      <Icon className="size-3.5" />
      {mom ? `Agreed in a meeting with ${t.clientName || 'the client'}` : `Asked for by ${t.clientName || 'the client'}`}
      <ArrowUpRight className="size-3.5" />
    </CmsLink>
  )
}
