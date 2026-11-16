import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import * as D from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { getName, setName } from '@/lib/portal'

export const cn = (...a: Parameters<typeof clsx>) => twMerge(clsx(...a))

// ---- dates, in India time ---------------------------------------------------------------------
const TZ = 'Asia/Kolkata'
export const fmtDay = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-IN', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }) : '')
export const fmtDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-IN', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' }) : '')
export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true })
export const fmtWhen = (iso: string) => `${fmtDay(iso)}, ${fmtTime(iso)}`
export const dayKey = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d)
export function relDay(iso: string) {
  const a = new Date(`${dayKey(new Date(iso))}T12:00:00+05:30`).getTime()
  const b = new Date(`${dayKey(new Date())}T12:00:00+05:30`).getTime()
  const n = Math.round((a - b) / 86_400_000)
  if (n === 0) return 'Today'
  if (n === 1) return 'Tomorrow'
  if (n === -1) return 'Yesterday'
  return n > 0 ? `In ${n} days` : `${-n} days ago`
}
export const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`

// ---- small pieces ------------------------------------------------------------------------------
const PILL: Record<string, string> = {
  Posted: 'bg-emerald-500/14 text-emerald-700',
  Done: 'bg-emerald-500/14 text-emerald-700',
  Paid: 'bg-emerald-500/14 text-emerald-700',
  Scheduled: 'bg-brand text-brand-ink',
  'Waiting for your approval': 'bg-accent text-accent-ink',
  Approved: 'bg-emerald-500/14 text-emerald-700',
  'Changes asked': 'bg-amber-500/16 text-amber-800',
  'Being made': 'bg-wash text-ink',
  Planned: 'bg-ink/8 text-muted',
  'To do': 'bg-amber-500/16 text-amber-800',
  Due: 'bg-amber-500/16 text-amber-800',
  'With the team': 'bg-wash text-ink',
  'We’re on it': 'bg-wash text-ink',
  'Not going ahead': 'bg-ink/8 text-muted',
  'Still open': 'bg-amber-500/16 text-amber-800',
}
export function Pill({ children, className }: { children: string; className?: string }) {
  return <span className={cn('inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold', PILL[children] || 'bg-ink/8 text-muted', className)}>{children}</span>
}

export function Section({ title, action, children, className }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('grid gap-3', className)}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-2 px-1">
          {title && <h2 className="eyebrow">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="card px-4 py-8 text-center text-sm text-muted">{children}</p>
}

export function Loading() {
  return (
    <div className="grid gap-3">
      {[0, 1, 2].map((i) => (
        <div key={i} className="card h-20 animate-pulse opacity-60" />
      ))}
    </div>
  )
}

export function Modal({ open, onOpenChange, title, children }: { open: boolean; onOpenChange: (v: boolean) => void; title: string; children: ReactNode }) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <D.Content className="card fixed inset-x-3 bottom-3 z-50 grid max-h-[85vh] gap-4 overflow-y-auto p-5 shadow-2xl sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-[28rem] sm:-translate-x-1/2 sm:-translate-y-1/2">
          <div className="flex items-start justify-between gap-3">
            <D.Title className="text-lg font-extrabold">{title}</D.Title>
            <D.Close className="rounded-full p-1 text-muted hover:bg-ink/5" aria-label="Close">
              <X className="size-5" />
            </D.Close>
          </div>
          <D.Description className="sr-only">{title}</D.Description>
          {children}
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}

// ---- who is doing this (the login is shared) --------------------------------------------------
type Act = (name: string) => Promise<unknown> | unknown
const WhoContext = createContext<(act: Act) => void>(() => {})
export const useWho = () => useContext(WhoContext)

export function WhoProvider({ people, children }: { people: string[]; children: ReactNode }) {
  const [pending, setPending] = useState<Act | null>(null)
  const [draft, setDraft] = useState('')
  const run = useCallback((act: Act) => {
    const known = getName()
    if (known) act(known)
    else {
      setDraft('')
      setPending(() => act)
    }
  }, [])
  const done = (name: string) => {
    if (!name.trim() || !pending) return
    setName(name)
    const act = pending
    setPending(null)
    act(name.trim())
  }
  return (
    <WhoContext.Provider value={run}>
      {children}
      <Modal open={Boolean(pending)} onOpenChange={(v) => !v && setPending(null)} title="Who’s this?">
        <p className="text-sm text-muted">Everyone at your company shares this login — we note who did what. This device remembers you.</p>
        {people.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {people.map((p) => (
              <button key={p} type="button" className="btn btn-ghost h-9" onClick={() => done(p)}>
                {p}
              </button>
            ))}
          </div>
        )}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            done(draft)
          }}
        >
          <input className="field" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Your name" maxLength={80} autoFocus={!people.length} />
          <button type="submit" className="btn btn-brand" disabled={!draft.trim()}>
            Go on
          </button>
        </form>
      </Modal>
    </WhoContext.Provider>
  )
}
