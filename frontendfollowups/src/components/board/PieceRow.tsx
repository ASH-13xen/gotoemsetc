import { useEffect, useState } from 'react'
import { Check, CheckCircle2, CornerUpLeft, ExternalLink, Link2, Loader2, Pause, Play, Undo2 } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { DateTimePicker } from '@/components/shared/DateTimePicker'
import { donePiece, pauseTimer, sendBackPiece, startPiece, type Piece, type Stage } from '@/api/board.api'
import { useBoardMutation } from '@/hooks/useBoard'
import { cn } from '@/lib/utils'

// One piece of work — a client's reel, post or story, or a one-off task — as a
// to-do: where it is, and the buttons for what this person does with it now.

export const clock = (iso: string | Date) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })
export const dayShort = (iso: string | Date) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
export function minutesSince(iso: string | Date, now = Date.now()) {
  return Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000))
}
export function hm(min: number) {
  const h = Math.floor(min / 60)
  const m = min % 60
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`
}
export function dueText(p: Pick<Piece, 'dueAt' | 'isOverdue'>) {
  const d = new Date(p.dueAt)
  const today = new Date(new Date().toDateString()).getTime()
  const days = Math.round((new Date(d.toDateString()).getTime() - today) / 86_400_000)
  if (p.isOverdue) return days === 0 ? 'Due today' : `${-days} d late`
  if (days === 0) return 'Due today'
  if (days === 1) return 'Due tomorrow'
  return `Due ${dayShort(d)}`
}

// A minute ticker, for "working for 12 min".
export function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

export function StageTrail({ stages, current, className }: { stages: Stage[]; current?: string | null; className?: string }) {
  if (!stages.length) return null
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-1', className)} aria-label={`Stages: ${stages.map((s) => `${s.label} ${s.done ? 'done' : 'to do'}`).join(', ')}`}>
      {stages.map((s) => (
        <span
          key={s.key}
          className={cn(
            'inline-flex h-5 items-center gap-0.5 rounded-full px-1.5 text-[10.5px] font-bold',
            s.done ? 'bg-emerald-500/12 text-emerald-700' : s.key === current ? 'bg-primary/12 text-primary ring-1 ring-primary/30' : 'bg-secondary text-muted-foreground'
          )}
        >
          {s.done && <Check className="size-2.5" strokeWidth={3} />}
          {s.label}
        </span>
      ))}
    </span>
  )
}

export function TypeDot({ color }: { color: string | null }) {
  return <span className="mt-1 size-2.5 shrink-0 rounded-full" style={{ background: color || '#9ca3af' }} />
}

export type Section = 'changes' | 'doing' | 'todo' | 'approve' | 'client' | 'waiting' | 'coming' | 'view'

// Link or date asked before Done, and the note for Send back.
function AskDialog({
  piece,
  ask,
  onClose,
}: {
  piece: Piece
  ask: 'link' | 'date' | 'back' | 'clientBack'
  onClose: () => void
}) {
  const [link, setLink] = useState('')
  const [date, setDate] = useState('')
  const [note, setNote] = useState('')
  const done = useBoardMutation(donePiece, (p) => `${p.typeLabel} — ${p.statusText}`)
  const back = useBoardMutation(sendBackPiece, 'Sent back with your note')
  const shoot = piece.step?.viaShoot
  const linkOk = /^https?:\/\//i.test(link.trim())
  const title =
    ask === 'link'
      ? shoot
        ? 'Mark it shot'
        : piece.step?.key === 'sent_to_client'
          ? 'Send it to the client'
          : piece.step?.key === 'uploaded'
            ? 'Mark it posted'
            : piece.step?.key === 'data_transferred'
              ? 'Hand the footage over'
              : 'Add the link'
      : ask === 'date'
        ? 'When does it go out?'
        : ask === 'clientBack'
          ? 'What does the client want changed?'
          : 'Send it back'
  const busy = done.isPending || back.isPending
  const submit = () => {
    if (ask === 'link') {
      if (!shoot && !linkOk) return
      done.mutate({ id: piece._id, link: linkOk ? link.trim() : undefined }, { onSuccess: onClose })
    } else if (ask === 'date') {
      if (!date) return
      done.mutate({ id: piece._id, date: new Date(date).toISOString() }, { onSuccess: onClose })
    } else {
      if (!note.trim()) return
      back.mutate({ id: piece._id, note: note.trim() }, { onSuccess: onClose })
    }
  }
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {piece.clientName ? `${piece.clientName} · ` : ''}
            {piece.typeLabel}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid grid-cols-1 gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          {ask === 'link' && (
            <label className="grid grid-cols-1 gap-1.5 text-sm font-semibold">
              {shoot ? 'Footage link (Drive) — add it now and it goes straight to the editor' : piece.step?.key === 'uploaded' ? 'Link to the post' : 'Link'}
              <Input autoFocus value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" inputMode="url" />
              {shoot && <span className="text-xs font-normal text-muted-foreground">Leave it empty to add the footage link later — it will wait in your To do.</span>}
            </label>
          )}
          {ask === 'date' && (
            <label className="grid grid-cols-1 gap-1.5 text-sm font-semibold">
              Posting date and time
              <DateTimePicker value={date} onChange={setDate} placeholder="Choose the date and time" />
            </label>
          )}
          {(ask === 'back' || ask === 'clientBack') && (
            <label className="grid grid-cols-1 gap-1.5 text-sm font-semibold">
              {ask === 'clientBack' ? 'The client’s changes' : 'What needs changing'}
              <Textarea autoFocus rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Be specific — it goes to whoever does it next" />
            </label>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || (ask === 'link' && !shoot && !linkOk) || (ask === 'date' && !date) || ((ask === 'back' || ask === 'clientBack') && !note.trim())}>
              {busy && <Loader2 className="size-4 animate-spin" />}
              {ask === 'back' || ask === 'clientBack' ? 'Send back' : shoot ? 'Mark shot' : 'Done'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function PieceActions({ piece, section, me, big = false }: { piece: Piece; section: Section; me: string | null; big?: boolean }) {
  const [ask, setAsk] = useState<null | 'link' | 'date' | 'back' | 'clientBack'>(null)
  const start = useBoardMutation(startPiece, 'Started — the timer is running')
  const pause = useBoardMutation(pauseTimer, 'Paused')
  const done = useBoardMutation(donePiece, (p) => `${p.typeLabel} — ${p.statusText}`)
  const mine = Boolean(me && piece.working.some((w) => w._id === me))
  const step = piece.step
  if (!step || !piece.ready) return null
  const size = big ? 'default' : 'sm'
  const finish = () => {
    if (step.needsLink || step.viaShoot) setAsk('link')
    else if (step.needsDate) setAsk('date')
    else done.mutate({ id: piece._id })
  }
  const busy = start.isPending || done.isPending || pause.isPending
  let buttons: React.ReactNode = null
  if (section === 'approve') {
    buttons = (
      <>
        <Button size={size} variant="outline" onClick={() => setAsk('back')} disabled={busy}>
          <CornerUpLeft className="size-3.5" /> Send back
        </Button>
        <Button size={size} onClick={finish} disabled={busy} className="bg-emerald-600 text-white hover:bg-emerald-700">
          {done.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />} {step.action || 'Approve'}
        </Button>
      </>
    )
  } else if (section === 'client') {
    buttons = (
      <>
        <Button size={size} variant="outline" onClick={() => setAsk('clientBack')} disabled={busy}>
          <Undo2 className="size-3.5" /> Client wants changes
        </Button>
        <Button size={size} onClick={finish} disabled={busy} className="bg-purple-600 text-white hover:bg-purple-700">
          <CheckCircle2 className="size-3.5" /> Client approved
        </Button>
      </>
    )
  } else if (['todo', 'changes', 'doing'].includes(section)) {
    buttons = (
      <>
        {mine ? (
          <Button size={size} variant="outline" onClick={() => pause.mutate(undefined)} disabled={busy}>
            <Pause className="size-3.5" /> Pause
          </Button>
        ) : (
          <Button size={size} variant="outline" onClick={() => start.mutate(piece._id)} disabled={busy} className="border-emerald-600/40 text-emerald-700 hover:bg-emerald-50">
            {start.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />} Start
          </Button>
        )}
        <Button size={size} onClick={finish} disabled={busy}>
          {done.isPending ? <Loader2 className="size-3.5 animate-spin" /> : step.needsLink ? <Link2 className="size-3.5" /> : <Check className="size-3.5" />} {step.action || 'Done'}
        </Button>
      </>
    )
  }
  return (
    <>
      <div className="ml-auto flex max-w-full min-w-0 flex-wrap items-center justify-end gap-1.5">{buttons}</div>
      {ask && <AskDialog piece={piece} ask={ask} onClose={() => setAsk(null)} />}
    </>
  )
}

export function PieceRow({ piece, section, me, onOpen, showClient = true }: { piece: Piece; section: Section; me: string | null; onOpen?: (id: string) => void; showClient?: boolean }) {
  const now = useNow()
  const mine = Boolean(me && piece.working.some((w) => w._id === me))
  const myStart = piece.working.find((w) => w._id === me)?.since
  return (
    <div
      className={cn(
        'flex flex-wrap items-start gap-x-3 gap-y-2 rounded-xl px-3 py-2.5 transition-colors',
        mine ? 'bg-emerald-500/8 ring-1 ring-emerald-500/30' : 'hover:bg-secondary/40',
        piece.isSentBack && section !== 'waiting' && 'bg-pink-500/6'
      )}
    >
      <TypeDot color={piece.typeColor || piece.color} />
      <button type="button" onClick={() => onOpen?.(piece._id)} className="grid grid-cols-1 min-w-0 flex-[1_1_260px] gap-1 text-left">
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          {showClient && piece.clientName && <span className="truncate text-[14px] font-extrabold">{piece.clientName}</span>}
          <span className={cn('text-[14px] font-semibold', !showClient || !piece.clientName ? 'font-extrabold' : 'text-foreground/80')}>{piece.isTask ? piece.title : piece.typeLabel}</span>
          {piece.extra && <span className="rounded bg-amber-500/12 px-1 text-[10px] font-bold text-amber-700">extra</span>}
          {piece.carriedOver && <span className="rounded bg-orange-500/12 px-1 text-[10px] font-bold text-orange-700">from {piece.month}</span>}
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {piece.step && section !== 'coming' && section !== 'waiting' && (
            // On a client piece the stage trail says the same on wider screens.
            <span className={cn('rounded-md bg-foreground/[0.06] px-1.5 py-0.5 font-bold text-foreground/80', !piece.isTask && piece.stages.length > 0 && 'sm:hidden')}>{piece.isTask ? (piece.step.approval ? 'To approve' : 'To do') : `${piece.stageLabel}`}</span>
          )}
          {!piece.isTask && <StageTrail stages={piece.stages} current={piece.stageKey} className="hidden sm:inline-flex" />}
          {(section === 'waiting' || section === 'coming' || section === 'view') && <span className="font-medium">{piece.statusText}</span>}
          {mine && myStart && <span className="font-bold text-emerald-700">● Working · {hm(minutesSince(myStart, now))}</span>}
          {!mine && piece.working.length > 0 && section !== 'view' && <span className="font-semibold text-emerald-700">● {piece.working.map((w) => w.name).join(', ')} working</span>}
          {piece.status === 'open' && !piece.locked && <span className={cn('font-semibold', piece.isOverdue && 'text-red-700')}>{dueText(piece)}</span>}
        </span>
        {piece.isSentBack && piece.sentBack && section !== 'waiting' && (
          <span className="rounded-lg bg-pink-500/10 px-2 py-1 text-xs text-pink-900">
            <b>Changes asked{piece.sentBack.by ? ` by ${piece.sentBack.by}` : ''}:</b> {piece.sentBack.note}
          </span>
        )}
        {section === 'approve' && piece.links.length > 0 && (
          <span className="flex flex-wrap gap-2 text-xs">
            {piece.links.map((l) => (
              <a key={l.url} href={l.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
                <ExternalLink className="size-3" /> {l.label || 'Open'}
              </a>
            ))}
          </span>
        )}
      </button>
      <PieceActions piece={piece} section={section} me={me} />
    </div>
  )
}
