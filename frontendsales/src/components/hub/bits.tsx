import type { MouseEvent, ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'
import type { TicketBrief } from '@/api/hub.api'
import { cn } from '@/lib/utils'

// Small shared pieces of the CMS.

const TZ = 'Asia/Kolkata'

// A colour at a low opacity, for washes behind it.
export function tint(hex: string | null | undefined, alpha = 0.12) {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return 'transparent'
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

// ---- moving to another app in the main shell (Task Management) ------------------------------
// The CMS and Task Management are two apps in one shell: a link from one to
// the other changes the shell's address and lets its router take over.
export function openInHost(path: string) {
  window.history.pushState({}, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}
export const ticketPath = (id: string) => `/tasks/tickets/${id}`

export function HostLink({ to, className, children, title }: { to: string; className?: string; children: ReactNode; title?: string }) {
  const go = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    openInHost(to)
  }
  return (
    <a href={to} onClick={go} className={className} title={title}>
      {children}
    </a>
  )
}

// ---- dates ----------------------------------------------------------------------------------
export const fmtDay = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-IN', { timeZone: TZ, day: 'numeric', month: 'short' }) : '—')
export const fmtDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' }) : '—')
export const fmtWhen = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('en-IN', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) : '—'
export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true })
export const clock = (min: number) => {
  const h = Math.floor(min / 60)
  const m = min % 60
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}
// "today", "in 3 days", "2 days ago"
export function relDay(iso: string | null | undefined) {
  if (!iso) return ''
  const key = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d)
  const a = new Date(`${key(new Date(iso))}T12:00:00+05:30`).getTime()
  const b = new Date(`${key(new Date())}T12:00:00+05:30`).getTime()
  const n = Math.round((a - b) / 86_400_000)
  if (n === 0) return 'today'
  if (n === 1) return 'tomorrow'
  if (n === -1) return 'yesterday'
  return n > 0 ? `in ${n} days` : `${-n} days ago`
}
// A value for <input type="datetime-local"> in India time, and back.
export const toLocalInput = (d: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(d).replace(' ', 'T')
export const fromLocalInput = (v: string) => new Date(`${v}:00+05:30`).toISOString()
export const toDateInput = (iso: string | null | undefined) => (iso ? new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(iso)) : '')
export const fromDateInput = (v: string) => (v ? new Date(`${v}T18:30:00+05:30`).toISOString() : null)

// ---- how long something has waited ---------------------------------------------------------
export function ageTone(days: number | null | undefined) {
  if (days == null) return 'text-muted-foreground'
  if (days > 30) return 'bg-red-500/12 text-red-700'
  if (days > 7) return 'bg-amber-500/15 text-amber-800'
  return 'bg-secondary text-foreground/70'
}
export function AgeBadge({ days, label }: { days: number | null | undefined; label?: string }) {
  if (days == null) return null
  const d = Math.floor(days)
  return (
    <span className={cn('inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular-nums', ageTone(days))} title={label || `Open for ${d} day${d === 1 ? '' : 's'}`}>
      {d < 1 ? 'new' : `${d} d`}
    </span>
  )
}

// ---- a client's face ---------------------------------------------------------------------------
const hue = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)
export const clientColor = (name: string) => `hsl(${hue(name)} 58% 44%)`
export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('')
export function ClientAvatar({ name, logoUrl, size = 'md' }: { name: string; logoUrl?: string; size?: 'sm' | 'md' | 'lg' }) {
  const box = size === 'lg' ? 'size-14 rounded-2xl text-lg' : size === 'sm' ? 'size-7 rounded-lg text-[11px]' : 'size-10 rounded-xl text-sm'
  if (logoUrl) return <img src={logoUrl} alt="" className={cn(box, 'shrink-0 bg-card object-cover ring-1 ring-border')} />
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('')
  return (
    <span className={cn(box, 'grid shrink-0 place-items-center font-black text-white')} style={{ background: clientColor(name) }} aria-hidden>
      {initials || '•'}
    </span>
  )
}

// ---- a ticket in Task Management ------------------------------------------------------------
export function TicketChip({ t, compact = false }: { t: TicketBrief; compact?: boolean }) {
  const state = t.status === 'completed' ? 'Done' : t.status === 'rejected' ? 'Rejected' : t.locked ? 'To start' : t.nextStepLabel ? `Next: ${t.nextStepLabel}` : t.stageLabel
  return (
    <HostLink
      to={ticketPath(t._id)}
      title={`${t.code} · ${t.title} — open in Task Management`}
      className={cn('group inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-lg border border-border bg-card px-2 py-1 text-[11.5px] font-semibold hover:border-foreground/30', t.isOverdue && 'border-red-300')}
    >
      <span className="size-2 shrink-0 rounded-full" style={{ background: t.color }} />
      <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground">{t.code}</span>
      {!compact && <span className="truncate" style={{ color: t.status === 'open' ? undefined : '#64748b' }}>{state}</span>}
      {t.owner && !compact && <span className="hidden truncate font-normal text-muted-foreground sm:inline">· {t.owner.name}</span>}
      {t.isOverdue && <span className="shrink-0 rounded bg-red-500/12 px-1 text-[10px] font-bold text-red-700">late</span>}
      <ExternalLink className="size-3 shrink-0 text-muted-foreground opacity-0 transition group-hover:opacity-100" />
    </HostLink>
  )
}

// ---- layout ------------------------------------------------------------------------------------
export function Card({ title, action, children, className, tone }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; tone?: string }) {
  return (
    <section className={cn('rounded-2xl border border-border bg-card p-4', className)} style={tone ? { boxShadow: `inset 3px 0 0 ${tone}`, background: tint(tone, 0.04) } : undefined}>
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title && <h2 className="text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function Empty({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid place-items-center gap-2 rounded-2xl border-2 border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">
      {icon}
      {children}
    </div>
  )
}

export const VIA_LABEL: Record<string, string> = { whatsapp: 'WhatsApp', call: 'Call', email: 'Email', meeting: 'Meeting', portal: 'Portal', other: 'Other' }
export const CONTENT_LABEL: Record<string, string> = { reels: 'Reel', posts: 'Post', stories: 'Story', festiveStories: 'Festive story' }
