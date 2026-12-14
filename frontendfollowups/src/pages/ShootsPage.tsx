import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Camera, Check, CheckCircle2, ChevronDown, Clapperboard, Loader2, MapPin, Users, XCircle } from 'lucide-react'
import { TicketNav } from '@/components/layout/TicketNav'
import { HoursInput } from '@/components/tickets/HandOverDialog'
import { pickablePeople } from '@/components/tickets/WorkPanels'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { errorMessage, isReel, type Ticket } from '@/api/tickets.api'
import { cancelShoot, clock, completeShoot, createShoot, hm, todayKey, type Shoot } from '@/api/work.api'
import { useTicketMeta, useWorkList } from '@/hooks/useTickets'
import { useShoots, useWorkMutation } from '@/hooks/useWork'
import { NoteDialog } from '@/components/tickets/TicketActions'
import { dueShort } from '@/components/tickets/TicketRow'
import { cn } from '@/lib/utils'

const dayLabel = (key: string) => new Date(`${key}T12:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' })
const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

function PlanDialog({ reels, open, onOpenChange, onDone }: { reels: Ticket[]; open: boolean; onOpenChange: (v: boolean) => void; onDone: () => void }) {
  const { data: meta } = useTicketMeta()
  const teamId = reels[0]?.team?._id
  const people = useMemo(() => pickablePeople(meta, teamId), [meta, teamId])
  const shooters = useMemo(() => [...new Set(reels.map((r) => r.people?.shooter?._id).filter(Boolean) as string[])], [reels])
  const [day, setDay] = useState(todayKey())
  const [from, setFrom] = useState('10:00')
  const [to, setTo] = useState('14:00')
  const [location, setLocation] = useState('')
  const [note, setNote] = useState('')
  const [crew, setCrew] = useState<Set<string>>(new Set())
  const [weights, setWeights] = useState<Record<string, number>>({})
  const save = useWorkMutation(() =>
    createShoot({
      day,
      startMin: toMin(from),
      endMin: toMin(to),
      location: location.trim() || undefined,
      note: note.trim() || undefined,
      people: [...crew],
      ticketIds: reels.map((r) => r._id),
      weights: Object.keys(weights).length ? weights : undefined,
    })
  )
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Plan a shoot for {reels.length} reel{reels.length === 1 ? '' : 's'}</DialogTitle>
          <DialogDescription>The time is blocked on everyone's Weekly Calendar. The reels wait as “Shoot planned” until the day.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="grid grid-cols-1 gap-1.5">
              <Label>Day</Label>
              <Input type="date" value={day} min={todayKey()} onChange={(e) => setDay(e.target.value)} />
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              <Label>From</Label>
              <Input type="time" value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              <Label>To</Label>
              <Input type="time" value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
          </div>
          <Input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Where (optional)" maxLength={200} />
          <div className="grid grid-cols-1 gap-1.5">
            <Label>Who else is on it</Label>
            <p className="text-[11px] text-muted-foreground">Each reel's videographer is on it already{shooters.length ? '' : ' (none set)'}.</p>
            <div className="grid grid-cols-1 max-h-44 gap-1 overflow-y-auto rounded-lg p-2 ring-1 ring-border">
              {people
                .filter((p) => !shooters.includes(p._id))
                .map((p) => (
                  <label key={p._id} className="flex cursor-pointer items-center gap-2 text-sm">
                    <Checkbox
                      checked={crew.has(p._id)}
                      onCheckedChange={(v) =>
                        setCrew((s) => {
                          const n = new Set(s)
                          if (v) n.add(p._id)
                          else n.delete(p._id)
                          return n
                        })
                      }
                    />
                    {p.name}
                    {p.designation && <span className="text-xs text-muted-foreground">· {p.designation}</span>}
                  </label>
                ))}
            </div>
          </div>
          {reels.length > 1 && (
            <div className="grid grid-cols-1 gap-1.5">
              <Label>How the hours split across the reels</Label>
              <p className="text-[11px] text-muted-foreground">Equal by default. Give a reel a bigger share if it takes longer (e.g. 2 = twice the others). You can change it when the shoot is done, too.</p>
              {reels.map((r) => (
                <div key={r._id} className="flex items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">
                    {r.code} · {r.title}
                    {r.clientName ? <span className="text-muted-foreground"> · {r.clientName}</span> : null}
                  </span>
                  <Input type="number" min={0} step={0.5} value={weights[r._id] ?? 1} onChange={(e) => setWeights((w) => ({ ...w, [r._id]: Number(e.target.value) }))} className="w-20 text-right" />
                </div>
              ))}
            </div>
          )}
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" rows={2} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={save.isPending || toMin(to) <= toMin(from)}
            onClick={() =>
              save
                .mutateAsync(undefined)
                .then(() => {
                  toast.success('Shoot planned and blocked on the calendar')
                  onDone()
                  onOpenChange(false)
                })
                .catch((err) => toast.error(errorMessage(err, 'Could not plan it')))
            }
          >
            {save.isPending ? <Loader2 className="size-4 animate-spin" /> : <Camera className="size-4" />}
            Plan shoot
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function CompleteDialog({ s, open, onOpenChange }: { s: Shoot; open: boolean; onOpenChange: (v: boolean) => void }) {
  const length = s.endMin - s.startMin
  const [shot, setShot] = useState<Record<string, boolean>>(() => Object.fromEntries(s.reels.map((r) => [r.ticket, true])))
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const [weights, setWeights] = useState<Record<string, number>>(() => Object.fromEntries(s.reels.map((r) => [r.ticket, r.weight])))
  const [hours, setHours] = useState<Record<string, number>>(() => Object.fromEntries(s.people.map((p) => [p._id, length])))
  const save = useWorkMutation(() =>
    completeShoot(s._id, {
      shot: s.reels.filter((r) => shot[r.ticket]).map((r) => r.ticket),
      notShot: s.reels.filter((r) => !shot[r.ticket]).map((r) => ({ ticket: r.ticket, reason: (reasons[r.ticket] || '').trim() })),
      hours: s.people.map((p) => ({ employee: p._id, minutes: hours[p._id] ?? length })),
      weights,
    })
  )
  const missing = s.reels.some((r) => !shot[r.ticket] && !(reasons[r.ticket] || '').trim())
  const shotCount = s.reels.filter((r) => shot[r.ticket]).length
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Shoot done — {dayLabel(s.day)}</DialogTitle>
          <DialogDescription>Shot reels move on to data transfer. Reels not shot go back to the shoot lineup with your reason. Everyone's hours are shared across the shot reels.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-4">
          <div className="grid grid-cols-1 gap-2">
            <Label>The reels</Label>
            {s.reels
              .filter((r) => r.status === 'planned')
              .map((r) => (
                <div key={r.ticket} className="grid grid-cols-1 gap-2 rounded-xl p-3 ring-1 ring-border">
                  <div className="flex flex-wrap items-center gap-3 text-sm">
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {r.code} · {r.title}
                      {r.clientName ? <span className="text-muted-foreground"> · {r.clientName}</span> : null}
                    </span>
                    <div className="flex gap-1 rounded-lg bg-secondary/60 p-0.5">
                      {[true, false].map((v) => (
                        <button key={String(v)} type="button" onClick={() => setShot((x) => ({ ...x, [r.ticket]: v }))} className={cn('rounded-md px-2.5 py-1 text-xs font-bold', shot[r.ticket] === v ? 'bg-card shadow-sm' : 'text-muted-foreground')}>
                          {v ? 'Shot' : 'Not shot'}
                        </button>
                      ))}
                    </div>
                    {shot[r.ticket] && shotCount > 1 && (
                      <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        share
                        <Input type="number" min={0} step={0.5} value={weights[r.ticket] ?? 1} onChange={(e) => setWeights((w) => ({ ...w, [r.ticket]: Number(e.target.value) }))} className="h-8 w-16 text-right" />
                      </span>
                    )}
                  </div>
                  {!shot[r.ticket] && <Input value={reasons[r.ticket] || ''} onChange={(e) => setReasons((x) => ({ ...x, [r.ticket]: e.target.value }))} placeholder="Why wasn't it shot? (required)" />}
                </div>
              ))}
          </div>
          <div className="grid grid-cols-1 gap-2">
            <Label>Hours on the shoot</Label>
            <p className="text-[11px] text-muted-foreground">Each person's time, travel included — the planned {hm(length)} unless you change it.</p>
            {s.people.map((p) => (
              <div key={p._id} className="flex flex-wrap items-center gap-3 text-sm">
                <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                <HoursInput value={hours[p._id] ?? length} onChange={(m) => setHours((h) => ({ ...h, [p._id]: m }))} />
              </div>
            ))}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={save.isPending || missing}
            onClick={() =>
              save
                .mutateAsync(undefined)
                .then(() => {
                  toast.success('Shoot closed')
                  onOpenChange(false)
                })
                .catch((err) => toast.error(errorMessage(err, 'Could not close it')))
            }
          >
            {save.isPending ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
            Close the shoot
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// A client's own colour, the same every time — so its reels are easy to pick out.
const clientHue = (name: string) => {
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}
const clientInk = (name: string) => `hsl(${clientHue(name)} 62% 42%)`
const clientWash = (name: string) => `hsl(${clientHue(name)} 70% 50% / 0.09)`

const dayHeading = (key: string) => {
  const today = todayKey()
  const d = new Date(`${key}T12:00:00+05:30`)
  const t = new Date(`${today}T12:00:00+05:30`)
  const diff = Math.round((d.getTime() - t.getTime()) / 86_400_000)
  const date = dayLabel(key)
  if (diff === 0) return { lead: 'Today', date }
  if (diff === 1) return { lead: 'Tomorrow', date }
  if (diff === -1) return { lead: 'Yesterday', date }
  return { lead: date, date: '' }
}

const STATUS_PILL: Record<Shoot['status'] | 'to_close', { label: string; cls: string }> = {
  planned: { label: 'Planned', cls: 'bg-blue-500/12 text-blue-700' },
  to_close: { label: 'To close', cls: 'bg-amber-500/15 text-amber-800' },
  done: { label: 'Done', cls: 'bg-emerald-500/12 text-emerald-700' },
  cancelled: { label: 'Cancelled', cls: 'bg-slate-500/12 text-slate-600' },
}

function ShootCard({ s, compact = false }: { s: Shoot; compact?: boolean }) {
  const [dlg, setDlg] = useState<null | 'done' | 'cancel'>(null)
  const cancel = useWorkMutation((reason: string) => cancelShoot(s._id, reason))
  const toClose = s.status === 'planned' && s.day < todayKey()
  const pill = STATUS_PILL[toClose ? 'to_close' : s.status]
  const shot = s.reels.filter((r) => r.status === 'shot').length
  return (
    <div className={cn('flex gap-3 rounded-2xl border bg-card p-3', toClose ? 'border-amber-400/60' : 'border-border', s.status === 'cancelled' && 'opacity-60')}>
      {/* the time, down the side */}
      <div className={cn('grid w-[5.5rem] shrink-0 content-start gap-0.5 rounded-xl px-2 py-1.5 text-center', s.status === 'planned' ? 'bg-blue-500/10 text-blue-800' : 'bg-secondary/70 text-foreground/75')}>
        <span className="text-sm font-black whitespace-nowrap tabular-nums">{clock(s.startMin)}</span>
        <span className="text-[11px] font-semibold whitespace-nowrap tabular-nums opacity-75">to {clock(s.endMin)}</span>
      </div>
      <div className="grid grid-cols-1 min-w-0 flex-1 gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {compact && <span className="text-xs font-bold text-muted-foreground">{dayLabel(s.day)}</span>}
          <span className="inline-flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            {s.location ? (
              <>
                <MapPin className="size-3 shrink-0" />
                <span className="truncate">{s.location}</span>
              </>
            ) : (
              'No place set'
            )}
          </span>
          <span className="flex-1" />
          {s.status === 'done' && <span className="text-[11px] font-semibold text-muted-foreground">{shot}/{s.reels.length} shot</span>}
          <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase', pill.cls)}>{pill.label}</span>
        </div>
        <ul className="flex flex-wrap gap-1.5">
          {s.reels.map((r) => (
            <li key={r.ticket} className="min-w-0">
              <Link
                to={`/tickets/${r.ticket}`}
                title={`${r.code} · ${r.title}${r.reason ? ` — ${r.reason}` : ''}`}
                className={cn('inline-flex max-w-[18rem] items-center gap-1.5 rounded-lg px-2 py-1 text-xs hover:brightness-95', r.status === 'removed' && 'line-through opacity-60')}
                style={{ background: clientWash(r.clientName || r.title) }}
              >
                <span className="size-2 shrink-0 rounded-full" style={{ background: clientInk(r.clientName || r.title) }} />
                <span className="truncate font-semibold">{r.clientName || r.title}</span>
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{r.code}</span>
                {r.status === 'shot' && <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600" />}
                {r.status === 'not_shot' && <XCircle className="size-3.5 shrink-0 text-pink-600" />}
              </Link>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <Users className="size-3.5 shrink-0" />
            <span className="truncate">{s.people.map((p) => p.name).join(', ') || 'No crew set'}</span>
          </span>
          {s.status === 'done' && s.hours.length > 0 && <span>Hours: {s.hours.map((h) => `${h.name} ${hm(h.minutes)}`).join(' · ')}</span>}
          {s.status === 'cancelled' && s.cancelReason && <span className="italic">{s.cancelReason}</span>}
        </div>
        {s.status === 'planned' && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={toClose ? 'default' : 'outline'} onClick={() => setDlg('done')}>
              <CheckCircle2 className="size-4" />
              Shoot done
            </Button>
            <Button size="sm" variant="ghost" className="text-red-600" onClick={() => setDlg('cancel')}>
              <XCircle className="size-4" />
              Cancel
            </Button>
          </div>
        )}
      </div>
      {dlg === 'done' && <CompleteDialog s={s} open onOpenChange={(v) => !v && setDlg(null)} />}
      <NoteDialog
        open={dlg === 'cancel'}
        onOpenChange={(v) => setDlg(v ? 'cancel' : null)}
        title="Cancel this shoot?"
        description="Its reels go back to the shoot lineup and the calendar block is freed."
        required
        placeholder="Why is it cancelled?"
        confirmLabel="Cancel shoot"
        destructive
        onConfirm={async (r) => {
          await cancel.mutateAsync(r)
          toast.success('Cancelled')
        }}
      />
    </div>
  )
}

// One reel waiting to be shot, as a tile: tap it to pick it for the next shoot.
function ReelTile({ r, picked, onToggle }: { r: Ticket; picked: boolean; onToggle: () => void }) {
  const late = r.isOverdue
  return (
    <div
      role="checkbox"
      aria-checked={picked}
      tabIndex={0}
      onClick={onToggle}
      onKeyDown={(e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault()
          onToggle()
        }
      }}
      className={cn(
        'group relative grid grid-cols-1 cursor-pointer gap-1 rounded-xl border p-3 text-left text-sm transition outline-none select-none focus-visible:ring-2 focus-visible:ring-ring',
        picked ? 'border-primary bg-primary/5 shadow-sm' : 'border-border bg-card hover:border-foreground/25'
      )}
    >
      <span
        className={cn('absolute top-2.5 right-2.5 grid grid-cols-1 size-5 place-items-center rounded-md border-2 transition', picked ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/35 bg-card')}
        aria-hidden
      >
        {picked && <Check className="size-3.5" strokeWidth={3} />}
      </span>
      <span className="pr-7 font-mono text-[11px] font-bold text-muted-foreground">{r.code}</span>
      <span className="line-clamp-2 pr-2 font-semibold leading-snug">{r.title}</span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
        <span className={cn('font-semibold', late && 'text-red-600')}>{late ? dueShort(r) : `Due ${dueShort(r)}`}</span>
        {r.people?.shooter?.name && (
          <span className="inline-flex items-center gap-1">
            <Camera className="size-3" />
            {r.people.shooter.name}
          </span>
        )}
      </span>
      {r.parkNote && <span className="line-clamp-1 text-[11px] text-muted-foreground italic">{r.parkNote}</span>}
      <Link to={`/tickets/${r._id}`} onClick={(e) => e.stopPropagation()} className="justify-self-start text-[11px] font-semibold text-primary opacity-0 transition group-hover:opacity-100 focus-visible:opacity-100 hover:underline">
        Open ticket
      </Link>
    </div>
  )
}

const Heading = ({ children, count }: { children: React.ReactNode; count?: number }) => (
  <h2 className="flex items-center gap-2 px-1 text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">
    {children}
    {count != null && <span className="rounded-full bg-secondary px-1.5 py-px text-[10px] tracking-normal text-foreground/70">{count}</span>}
  </h2>
)

export default function ShootsPage() {
  const lineup = useWorkList('lineup', 'shoot')
  const { data: shoots, isLoading } = useShoots()
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [planning, setPlanning] = useState(false)
  const [showEarlier, setShowEarlier] = useState(false)
  const reels = useMemo(() => (lineup.data || []).filter((t) => isReel(t.pipeline)), [lineup.data])
  const pickedReels = reels.filter((r) => picked.has(r._id))
  // Waiting reels, a group per client, the most urgent client first.
  const byClient = useMemo(() => {
    const m = new Map<string, Ticket[]>()
    for (const r of [...reels].sort((a, b) => a.dueAt.localeCompare(b.dueAt))) {
      const k = r.clientName || 'No client'
      m.set(k, [...(m.get(k) || []), r])
    }
    return [...m.entries()]
  }, [reels])
  const planned = useMemo(() => (shoots || []).filter((s) => s.status === 'planned').sort((a, b) => a.day.localeCompare(b.day) || a.startMin - b.startMin), [shoots])
  const toClose = planned.filter((s) => s.day < todayKey())
  const ahead = planned.filter((s) => s.day >= todayKey())
  const days = useMemo(() => {
    const m = new Map<string, Shoot[]>()
    for (const s of ahead) m.set(s.day, [...(m.get(s.day) || []), s])
    return [...m.entries()]
  }, [ahead])
  const past = (shoots || []).filter((s) => s.status !== 'planned').reverse()
  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const pickGroup = (list: Ticket[]) =>
    setPicked((s) => {
      const n = new Set(s)
      const all = list.every((r) => n.has(r._id))
      for (const r of list) {
        if (all) n.delete(r._id)
        else n.add(r._id)
      }
      return n
    })
  const summary = lineup.isLoading
    ? 'Looking for reels to shoot…'
    : [reels.length ? `${reels.length} reel${reels.length === 1 ? '' : 's'} waiting to be shot` : 'No reels waiting', ahead.length ? `${ahead.length} shoot${ahead.length === 1 ? '' : 's'} planned` : null, toClose.length ? `${toClose.length} to close` : null]
        .filter(Boolean)
        .join(' · ')

  return (
    <>
      <TicketNav />
      <main className="mx-auto grid grid-cols-1 w-full max-w-7xl gap-5 px-4 py-5 pb-24 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-muted-foreground">Client work</p>
            <h1 className="text-2xl font-black tracking-tight">Shoots</h1>
            <p className="text-sm text-muted-foreground">{summary}. One shoot can cover reels from several clients; its hours are shared across the reels shot.</p>
          </div>
        </div>

        <div className="flex flex-wrap items-start gap-5">
          {/* waiting to be shot */}
          <section aria-label="Waiting to be shot" className="grid grid-cols-1 min-w-0 flex-[999_1_480px] gap-3">
            <Heading count={reels.length}>Waiting to be shot</Heading>
            {lineup.isLoading ? (
              <Skeleton className="h-40 rounded-2xl" />
            ) : reels.length === 0 ? (
              <div className="grid grid-cols-1 place-items-center gap-2 rounded-2xl border-2 border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
                <Clapperboard className="size-8 text-muted-foreground/30" />
                No reels are waiting. A reel joins this lineup once its script is approved.
              </div>
            ) : (
              byClient.map(([client, list]) => {
                const all = list.every((r) => picked.has(r._id))
                return (
                  <div key={client} className="grid grid-cols-1 gap-2 rounded-2xl border border-border bg-card p-3" style={{ boxShadow: `inset 3px 0 0 ${clientInk(client)}` }}>
                    <div className="flex items-center gap-2 pl-1">
                      <span className="size-2.5 rounded-full" style={{ background: clientInk(client) }} />
                      <h3 className="min-w-0 flex-1 truncate text-sm font-extrabold">{client}</h3>
                      <span className="text-xs text-muted-foreground">
                        {list.length} reel{list.length === 1 ? '' : 's'}
                      </span>
                      <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => pickGroup(list)}>
                        {all ? 'Unpick all' : 'Pick all'}
                      </Button>
                    </div>
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(13.5rem,1fr))] gap-2">
                      {list.map((r) => (
                        <ReelTile key={r._id} r={r} picked={picked.has(r._id)} onToggle={() => toggle(r._id)} />
                      ))}
                    </div>
                  </div>
                )
              })
            )}
          </section>

          {/* the shoots, a day at a time */}
          <section aria-label="Shoots" className="grid grid-cols-1 min-w-0 flex-[1_1_380px] gap-4">
            {toClose.length > 0 && (
              <div className="grid grid-cols-1 gap-2">
                <Heading count={toClose.length}>To close — the day has passed</Heading>
                {toClose.map((s) => (
                  <ShootCard key={s._id} s={s} compact />
                ))}
              </div>
            )}
            <div className="grid grid-cols-1 gap-3">
              <Heading count={ahead.length}>Planned</Heading>
              {isLoading ? (
                <Skeleton className="h-32 rounded-2xl" />
              ) : days.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">No shoots planned. Pick reels on the left, then plan a shoot.</p>
              ) : (
                days.map(([day, list]) => {
                  const h = dayHeading(day)
                  return (
                    <div key={day} className="grid grid-cols-1 gap-2">
                      <p className="flex items-baseline gap-2 px-1 text-sm">
                        <span className="font-extrabold">{h.lead}</span>
                        {h.date && <span className="text-xs text-muted-foreground">{h.date}</span>}
                      </p>
                      {list.map((s) => (
                        <ShootCard key={s._id} s={s} />
                      ))}
                    </div>
                  )
                })
              )}
            </div>
            {past.length > 0 && (
              <div className="grid grid-cols-1 gap-2">
                <button type="button" onClick={() => setShowEarlier((v) => !v)} className="flex items-center gap-1 text-left" aria-expanded={showEarlier}>
                  <Heading count={past.length}>Earlier</Heading>
                  <ChevronDown className={cn('size-3.5 text-muted-foreground transition', showEarlier && 'rotate-180')} />
                </button>
                {showEarlier &&
                  past.slice(0, 20).map((s) => (
                    <ShootCard key={s._id} s={s} compact />
                  ))}
              </div>
            )}
          </section>
        </div>
      </main>

      {/* what's picked, and the one thing to do with it */}
      {pickedReels.length > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
          <div className="flex items-center gap-3 rounded-2xl bg-foreground px-4 py-2.5 text-sm text-background shadow-xl">
            <span className="font-semibold">
              {pickedReels.length} reel{pickedReels.length === 1 ? '' : 's'} picked
              <span className="font-normal opacity-70"> · {new Set(pickedReels.map((r) => r.clientName || '—')).size} client{new Set(pickedReels.map((r) => r.clientName || '—')).size === 1 ? '' : 's'}</span>
            </span>
            <Button size="sm" variant="secondary" onClick={() => setPlanning(true)}>
              <Camera className="size-4" />
              Plan a shoot
            </Button>
            <button type="button" onClick={() => setPicked(new Set())} className="text-xs opacity-70 hover:opacity-100">
              Clear
            </button>
          </div>
        </div>
      )}
      {planning && <PlanDialog reels={pickedReels} open onOpenChange={setPlanning} onDone={() => setPicked(new Set())} />}
    </>
  )
}
