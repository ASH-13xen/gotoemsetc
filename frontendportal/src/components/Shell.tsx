import { useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { BadgeCheck, CalendarDays, CircleCheck, Clapperboard, FileText, Home, KeyRound, LayoutGrid, MessageSquarePlus, NotebookPen, UserRound } from 'lucide-react'
import type { Me } from '@/lib/api'
import { keepClient } from '@/lib/portal'
import { cn, Modal } from './ui'

const LINKS = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/approvals', label: 'Approve', icon: BadgeCheck },
  { to: '/calendar', label: 'Calendar', icon: CalendarDays },
  { to: '/meetings', label: 'Meetings', icon: NotebookPen },
  { to: '/todo', label: 'To do', icon: CircleCheck },
  { to: '/requests', label: 'Ask us', icon: MessageSquarePlus },
  { to: '/work', label: 'Our work', icon: LayoutGrid },
  { to: '/shoots', label: 'Shoots', icon: Clapperboard },
  { to: '/invoices', label: 'Invoices', icon: FileText },
  { to: '/vault', label: 'Logins & files', icon: KeyRound },
  { to: '/account', label: 'Account', icon: UserRound },
]
const PHONE = ['/', '/approvals', '/calendar', '/todo']

// onBrand: sitting on the client's colour (the cover) — a light badge, so it shows.
export function Logo({ me, size = 'md', onBrand = false }: { me: Pick<Me, 'client' | 'theme'>; size?: 'md' | 'lg'; onBrand?: boolean }) {
  const src = me.theme.logoUrl || me.client.logoUrl
  const box = size === 'lg' ? 'size-16 text-xl' : 'size-10 text-sm'
  if (src) return <img src={src} alt="" className={cn(box, 'shrink-0 rounded-[calc(var(--radius)*0.7)] bg-surface object-cover')} />
  const initials = me.client.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('')
  return <span className={cn(box, 'grid shrink-0 place-items-center rounded-[calc(var(--radius)*0.7)] font-black', onBrand ? 'bg-white/20 text-current ring-1 ring-white/35' : 'bg-brand text-brand-ink')}>{initials}</span>
}

// Every client's portal has the same screens and buttons; only the look differs.
export function Shell({ me, todo, approve = 0, children }: { me: Me; todo: number; approve?: number; children: ReactNode }) {
  const [more, setMore] = useState(false)
  const { pathname } = useLocation()
  const badge = (to: string) => (to === '/todo' && todo > 0 ? todo : to === '/approvals' && approve > 0 ? approve : 0)
  return (
    <div className="min-h-dvh pb-24 sm:pb-10">
      {me.view && (
        <div className="bg-amber-400 px-4 py-2 text-center text-xs font-bold text-amber-950">You’re seeing {me.client.name}’s portal as they see it — nothing can be changed from here.</div>
      )}
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3 sm:px-6">
          <Logo me={me} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-heading text-lg leading-tight font-extrabold">{me.client.name}</p>
            {me.contact && <p className="truncate text-xs text-muted">Your contact: {me.contact.name}</p>}
          </div>
          <NavLink to={keepClient('/requests')} className="btn btn-brand hidden sm:inline-flex">
            <MessageSquarePlus className="size-4" /> Ask us
          </NavLink>
        </div>
        <nav aria-label="Portal" className="mx-auto hidden max-w-5xl gap-1 overflow-x-auto px-4 sm:flex sm:px-6">
          {LINKS.map((l) => (
            <NavLink
              key={l.to}
              to={keepClient(l.to)}
              end={l.to === '/'}
              className={({ isActive }) => cn('inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-semibold', isActive ? 'border-brand text-ink' : 'border-transparent text-muted hover:text-ink')}
            >
              {l.label}
              {badge(l.to) > 0 && <span className="rounded-full bg-accent px-1.5 text-[10px] font-extrabold text-accent-ink">{badge(l.to)}</span>}
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="mx-auto grid max-w-5xl gap-6 px-4 py-6 sm:px-6">{children}</main>
      {/* on a phone: the four used most, and the rest under More */}
      <nav aria-label="Portal" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] sm:hidden">
        {LINKS.filter((l) => PHONE.includes(l.to)).map((l) => (
          <NavLink key={l.to} to={keepClient(l.to)} end={l.to === '/'} className={({ isActive }) => cn('relative grid place-items-center gap-0.5 py-2 text-[11px] font-semibold', isActive ? 'text-brand' : 'text-muted')}>
            <l.icon className="size-5" />
            {l.label}
            {badge(l.to) > 0 && <span className="absolute top-1 right-[calc(50%-1.2rem)] rounded-full bg-accent px-1 text-[9px] font-extrabold text-accent-ink">{badge(l.to)}</span>}
          </NavLink>
        ))}
        <button type="button" onClick={() => setMore(true)} className={cn('grid place-items-center gap-0.5 py-2 text-[11px] font-semibold', !PHONE.includes(pathname) ? 'text-brand' : 'text-muted')}>
          <LayoutGrid className="size-5" />
          More
        </button>
      </nav>
      <Modal open={more} onOpenChange={setMore} title="More">
        <div className="grid grid-cols-2 gap-2">
          {LINKS.filter((l) => !PHONE.includes(l.to)).map((l) => (
            <NavLink key={l.to} to={keepClient(l.to)} onClick={() => setMore(false)} className="card flex items-center gap-2 p-3 text-sm font-semibold">
              <l.icon className="size-4 text-brand" />
              {l.label}
            </NavLink>
          ))}
        </div>
      </Modal>
    </div>
  )
}
