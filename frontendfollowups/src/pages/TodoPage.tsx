import { Fragment, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Archive, ArrowDown, ArrowUp, ArrowUpDown, AtSign, CalendarDays, Check, CheckCheck, ChevronDown, CircleAlert, GripVertical, Grid2x2, LayoutList, List as ListIcon, Loader2, LogOut, MoreHorizontal, Plus, Share2, StickyNote, Ticket as TicketIcon, Trash2, UserRound, X } from 'lucide-react'
import { TicketNav } from '@/components/layout/TicketNav'
import { openComposer } from '@/components/tickets/RaiseTicketDialog'
import { QUADRANTS, QuadrantGlyph, QuadrantPicker, isDueSoon, quadrantLabel } from '@/components/tickets/Quadrant'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { errorMessage, type Quadrant } from '@/api/tickets.api'
import {
  addTodoItem,
  addTodoMember,
  createTodoList,
  linkTodoTicket,
  moveTodoItem,
  orderTodoLists,
  removeTodo,
  removeTodoMember,
  sendBackTodo,
  tickTodo,
  transferTodoHost,
  untickTodo,
  updateTodoItem,
  updateTodoList,
  verifyTodo,
  type TodoItem,
  type TodoList,
  type TodoPerson,
  type TodoView,
} from '@/api/todos.api'
import { useTodoItem, useTodoList, useTodoLists, useTodoMutation, useTodoPeople, useTodoToVerify, useTodoView } from '@/hooks/useTodos'
import { useAuth } from '@/hooks/useAuth'
import { cn } from '@/lib/utils'

// ---- small pieces ---------------------------------------------------------------------------

const VIEWS: { key: TodoView; label: string; empty: string }[] = [
  { key: 'today', label: 'Today', empty: 'Nothing due today or overdue.' },
  { key: 'verify', label: 'To verify', empty: 'Nothing waiting for your check.' },
  { key: 'assigned', label: 'Assigned to me', empty: 'Nothing assigned to you.' },
]
const COLORS = ['#3f5bc8', '#e1ad01', '#f97316', '#16a34a', '#06b6d4', '#a855f7', '#db2777', '#64748b']

const initials = (name?: string | null) =>
  (name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase()

function Avatar({ p, size = 'sm', className }: { p: TodoPerson | null | undefined; size?: 'sm' | 'md'; className?: string }) {
  return (
    <span title={p?.name} className={cn('grid shrink-0 place-items-center rounded-full bg-secondary font-bold text-foreground/80 ring-2 ring-card', size === 'sm' ? 'size-6 text-[9.5px]' : 'size-7 text-[10.5px]', className)}>
      {initials(p?.name)}
    </span>
  )
}

const pad = (n: number) => String(n).padStart(2, '0')
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const at1830 = (key: string) => new Date(`${key}T18:30:00`).toISOString()
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
function dueLabel(iso: string | null) {
  if (!iso) return ''
  const d = new Date(iso)
  const days = Math.round((startOfDay(d).getTime() - startOfDay(new Date()).getTime()) / 86_400_000)
  if (days < 0) return days === -1 ? 'Yesterday' : `${-days} d late`
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days < 7) return d.toLocaleDateString('en-IN', { weekday: 'short' })
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}
// Sorting the to-dos: a list in its own (dragged) order or by due date; the
// views (Today, To verify, Assigned to me) by due date or grouped by list.
// Remembered on this device, one choice for lists and one for the views.
type TodoSort = 'order' | 'date' | 'list'
const SORT_KEY = 'todo.sort'
const dueTime = (i: TodoItem) => (i.dueAt ? new Date(i.dueAt).getTime() : Number.POSITIVE_INFINITY)
// Soonest due first; no due date last.
const byDue = (a: TodoItem, b: TodoItem) => dueTime(a) - dueTime(b) || a.order - b.order || a.createdAt.localeCompare(b.createdAt)
function readSort(): { list: TodoSort; view: TodoSort } {
  try {
    const saved = JSON.parse(localStorage.getItem(SORT_KEY) || '{}') as { list?: TodoSort; view?: TodoSort }
    return { list: saved.list === 'date' ? 'date' : 'order', view: saved.view === 'list' ? 'list' : 'date' }
  } catch {
    return { list: 'order', view: 'date' }
  }
}

const isLate = (i: TodoItem) => Boolean(i.dueAt && i.state !== 'verified' && startOfDay(new Date(i.dueAt)) < startOfDay(new Date()))
const isToday = (i: TodoItem) => Boolean(i.dueAt && i.state !== 'verified' && dayKey(new Date(i.dueAt)) === dayKey(new Date()))

// "tomorrow", "fri", "@Dev" in the add box — read as chips before saving.
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
function parseQuick(text: string, people: TodoPerson[]) {
  let rest = ` ${text} `
  let due: string | null = null
  let who: TodoPerson | null = null
  const today = new Date()
  const m1 = rest.match(/\s(today|tomorrow|tmrw)\s/i)
  if (m1) {
    due = dayKey(m1[1].toLowerCase() === 'today' ? today : new Date(today.getTime() + 86_400_000))
    rest = rest.replace(m1[0], ' ')
  } else {
    const m2 = rest.match(/\s(sun|mon|tue|wed|thu|fri|sat)[a-z]*\s/i)
    if (m2) {
      const want = WEEKDAYS.indexOf(m2[1].toLowerCase())
      const d = new Date(today)
      do d.setDate(d.getDate() + 1)
      while (d.getDay() !== want)
      due = dayKey(d)
      rest = rest.replace(m2[0], ' ')
    }
  }
  const m3 = rest.match(/\s@(\w+)/)
  if (m3) {
    const q = m3[1].toLowerCase()
    who = people.find((p) => p.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(q))) || null
    if (who) rest = rest.replace(m3[0], ' ')
  }
  return { text: rest.replace(/\s+/g, ' ').trim(), due, who }
}

// The tick: ○ open · ◐ waiting for the host's check · ● verified.
function Tick({ item, onClick, busy }: { item: TodoItem; onClick: () => void; busy?: boolean }) {
  const label = item.state === 'verified' ? 'Verified — reopen it' : item.state === 'done' ? 'Ticked — waiting for the host’s check' : 'Tick it'
  const disabled = busy || (item.state === 'open' ? !item.can.tick : !item.can.untick)
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} className="grid size-7 shrink-0 place-items-center rounded-full disabled:cursor-default">
      <span
        className={cn(
          'grid size-[20px] place-items-center rounded-full border-2 transition',
          item.state === 'verified' && 'border-emerald-600 bg-emerald-600 text-white',
          item.state === 'done' && 'border-amber-500 bg-amber-100 text-amber-700',
          item.state === 'open' && 'border-muted-foreground/45 hover:border-primary'
        )}
      >
        {item.state !== 'open' && <Check className="size-3" strokeWidth={3.5} />}
      </span>
    </button>
  )
}

// ---- one item -------------------------------------------------------------------------------

// Dragging an item to a new place in the list (the host, or whoever added it).
export interface RowDrag {
  draggable: boolean
  line: 'before' | 'after' | null
  onDragStart: (e: React.DragEvent) => void
  onDragOver: (e: React.DragEvent) => void
  onDrop: (e: React.DragEvent) => void
  onDragEnd: () => void
}

function ItemRow({ item, selected, showList, onOpen, drag }: { item: TodoItem; selected: boolean; showList: boolean; onOpen: (focus?: 'notes') => void; drag?: RowDrag }) {
  const [back, setBack] = useState(false)
  const [note, setNote] = useState('')
  const tick = useTodoMutation(() => (item.state === 'open' ? tickTodo(item._id) : untickTodo(item._id)))
  const verify = useTodoMutation(() => verifyTodo(item._id))
  const sendBack = useTodoMutation(() => sendBackTodo(item._id, note.trim()))
  const fail = (err: unknown) => toast.error(errorMessage(err, 'Could not do that'))
  return (
    <li
      draggable={drag?.draggable}
      onDragStart={drag?.onDragStart}
      onDragOver={drag?.onDragOver}
      onDrop={drag?.onDrop}
      onDragEnd={drag?.onDragEnd}
      className={cn(
        'group/item relative grid gap-1.5 rounded-xl px-1.5 py-1.5 transition-colors',
        selected ? 'bg-primary/8 ring-1 ring-primary/25' : 'hover:bg-secondary/50',
        drag?.line === 'before' && 'shadow-[inset_0_2px_0_var(--primary)]',
        drag?.line === 'after' && 'shadow-[inset_0_-2px_0_var(--primary)]'
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        {drag?.draggable && <GripVertical className="-mr-1 size-3.5 shrink-0 cursor-grab text-muted-foreground/40 opacity-0 transition group-hover/item:opacity-100" aria-hidden />}
        <Tick
          item={item}
          busy={tick.isPending}
          onClick={() =>
            tick
              .mutateAsync(undefined)
              .then((r) => r.state === 'done' && toast.success('Ticked — it waits for the host’s check'))
              .catch(fail)
          }
        />
        <button type="button" onClick={() => onOpen()} className="grid min-w-0 flex-1 text-left">
          <span className={cn('truncate text-[14px] font-medium', item.state === 'verified' && 'text-muted-foreground line-through decoration-muted-foreground/50')}>{item.text}</span>
          {showList && (
            <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <span className="size-2 rounded-sm" style={{ background: item.listColor }} />
              {item.listTitle}
            </span>
          )}
        </button>
        {item.ticket && (
          <span className="inline-flex max-w-40 shrink-0 items-center gap-1.5 truncate rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: `${item.ticket.color}2e` }} title={`${item.ticket.code} — ${item.ticket.stageLabel}`}>
            <span className="size-1.5 shrink-0 rounded-full" style={{ background: item.ticket.color }} />
            <span className="font-mono">{item.ticket.code}</span>
            <span className="truncate">{item.ticket.stageLabel}</span>
          </span>
        )}
        {item.assignee && <Avatar p={item.assignee} />}
        {isDueSoon(item.quadrant, item.dueAt, item.state !== 'verified') && <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 text-[10px] font-bold text-amber-800" title="In Schedule but due within two days — move it to Do first?">Due soon</span>}
        {item.dueAt && item.state !== 'verified' && <span className={cn('shrink-0 text-xs font-semibold', isLate(item) ? 'text-red-700' : isToday(item) ? 'text-foreground' : 'text-muted-foreground')}>{dueLabel(item.dueAt)}</span>}
        {item.quadrant && <QuadrantGlyph q={item.quadrant} className="text-foreground/70" />}
        {/* It has notes: open them straight from the row (always shown — a phone can't hover). */}
        {item.notes.trim() && (
          <span className="group/notes relative shrink-0">
            <button
              type="button"
              onClick={() => onOpen('notes')}
              aria-label="Read notes"
              className="flex size-7 items-center justify-center rounded-lg text-amber-700 transition-colors hover:bg-amber-500/15 focus-visible:bg-amber-500/15 focus-visible:outline-none"
            >
              <StickyNote className="size-4" />
            </button>
            <span
              role="tooltip"
              className="pointer-events-none absolute right-0 bottom-full z-20 mb-1 rounded-md bg-foreground px-2 py-1 text-[11px] font-semibold whitespace-nowrap text-background opacity-0 shadow-md transition-opacity group-focus-within/notes:opacity-100 group-hover/notes:opacity-100"
            >
              Read notes
            </span>
          </span>
        )}
      </div>
      {item.state === 'done' && (
        <div className="ml-9 flex flex-wrap items-center gap-2 rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-900">
          <span className="min-w-0 flex-1">
            {item.doneBy?.name || 'Someone'} ticked it{item.doneAt ? ` ${dueLabel(item.doneAt).toLowerCase() === 'today' ? 'today' : `on ${new Date(item.doneAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`}` : ''} — {item.can.verify ? 'check it and verify it.' : 'waiting for the host’s check.'}
          </span>
          {item.can.verify && !back && (
            <>
              <Button size="sm" className="h-7 bg-emerald-600 px-2.5 text-xs text-white hover:bg-emerald-700" disabled={verify.isPending} onClick={() => verify.mutateAsync(undefined).then(() => toast.success('Verified')).catch(fail)}>
                <CheckCheck className="size-3.5" />
                Verify
              </Button>
              <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => setBack(true)}>
                Not done
              </Button>
            </>
          )}
        </div>
      )}
      {back && (
        <form
          className="ml-9 flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!note.trim()) return
            sendBack
              .mutateAsync(undefined)
              .then(() => {
                setBack(false)
                setNote('')
                toast.success('Sent back with your note')
              })
              .catch(fail)
          }}
        >
          <Input autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="What is still missing?" className="h-8 min-w-48 flex-1 text-[13px]" />
          <Button size="sm" className="h-8" type="submit" disabled={!note.trim() || sendBack.isPending}>
            Send back
          </Button>
          <Button size="sm" variant="ghost" className="h-8" type="button" onClick={() => setBack(false)}>
            Cancel
          </Button>
        </form>
      )}
      {item.state === 'open' && item.sentBackNote && <p className="ml-9 rounded-lg bg-pink-500/10 px-2.5 py-1 text-xs text-pink-900">Sent back: {item.sentBackNote}</p>}
      {item.state === 'verified' && item.verifiedAt && (
        <p className="ml-9 text-[11px] text-muted-foreground">
          Verified{item.verifiedBy ? ` by ${item.verifiedBy.name}` : item.ticket ? ` — ${item.ticket.code} was completed` : ''} · {new Date(item.verifiedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
        </p>
      )}
    </li>
  )
}

// ---- the item's details: a roomy panel that slides in from the right --------------------------

function Field({ label, icon: Icon, children }: { label: string; icon: typeof UserRound; children: ReactNode }) {
  return (
    <div className="grid gap-1.5 sm:grid-cols-[92px_minmax(0,1fr)] sm:items-center sm:gap-3">
      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-muted-foreground">
        <Icon className="size-3.5" />
        {label}
      </span>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

const inDays = (n: number) => dayKey(new Date(Date.now() + n * 86_400_000))

function ItemDetails({ id, people, lists, onClose, onMove, notesCue = 0 }: { id: string; people: TodoPerson[]; lists: TodoList[]; onClose: () => void; onMove?: (dir: -1 | 1) => void; notesCue?: number }) {
  const { data: item, isLoading } = useTodoItem(id)
  // Opened from a row's "Read notes": bring the notes into view and light them up for a moment.
  const notesRef = useRef<HTMLElement>(null)
  const [notesLit, setNotesLit] = useState(false)
  const loaded = Boolean(item)
  useEffect(() => {
    if (!notesCue || !loaded) return
    notesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setNotesLit(true)
    const t = setTimeout(() => setNotesLit(false), 1800)
    return () => clearTimeout(t)
  }, [notesCue, loaded])
  const [text, setText] = useState('')
  const [notes, setNotes] = useState('')
  const [showHistory, setShowHistory] = useState(false)
  useEffect(() => {
    if (!item) return
    setText(item.text)
    setNotes(item.notes)
  }, [item])
  const save = useTodoMutation((input: Parameters<typeof updateTodoItem>[1]) => updateTodoItem(id, input))
  const move = useTodoMutation((listId: string) => moveTodoItem(id, listId))
  const remove = useTodoMutation(() => removeTodo(id))
  const link = useTodoMutation((ticketId: string) => linkTodoTicket(id, ticketId))
  const fail = (err: unknown) => toast.error(errorMessage(err, 'Could not save'))
  if (isLoading || !item)
    return (
      <div className="flex items-center justify-between p-6">
        {isLoading ? <Loader2 className="size-5 animate-spin text-muted-foreground" /> : <span className="text-sm text-muted-foreground">This to-do is no longer here.</span>}
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground">
          <X className="size-4" />
        </button>
      </div>
    )
  const editable = item.can.edit
  // Lists it can go to: ones this person may add to (and the one it is on).
  const targets = lists.filter((l) => l._id === item.list || (!l.archived && (l.role === 'host' || l.membersCanAdd)))
  const moveTo = (listId: string) => {
    if (listId === item.list) return
    const had = item.assignee
    move
      .mutateAsync(listId)
      .then((it) => toast.success(`Moved to “${it.listTitle}”${had && !it.assignee ? ` — ${had.name} isn’t on it, so it’s for anyone there now` : ''}`))
      .catch(fail)
  }
  const convert = () =>
    openComposer({
      title: item.text,
      description: item.notes || undefined,
      dueAt: item.dueAt || undefined,
      quadrant: item.quadrant,
      raisedFor: item.assignee?.employeeId || undefined,
      kind: 'general',
      onRaised: (t) => {
        link
          .mutateAsync(t._id)
          .then(() => toast.success(`${t.code} raised from this to-do — it ticks itself when the ticket is done`))
          .catch((err) => toast.error(errorMessage(err, 'Raised, but could not link it to the to-do')))
      },
    })
  const busy = save.isPending || move.isPending
  const stateText = item.state === 'verified' ? 'Verified' : item.state === 'done' ? 'Waiting for the host’s check' : 'Open'
  return (
    <div className="grid content-start" data-todo-details={item._id}>
      {/* the to-do itself, always in view */}
      <div className="sticky top-0 z-10 grid gap-2 border-b border-border bg-card/95 px-6 pt-5 pb-4 backdrop-blur">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="size-2.5 shrink-0 rounded-[4px]" style={{ background: item.listColor }} />
          <span className="truncate font-semibold">{item.listTitle}</span>
          <span aria-hidden>·</span>
          <span className={cn('shrink-0 font-semibold', item.state === 'verified' ? 'text-emerald-700' : item.state === 'done' ? 'text-amber-700' : 'text-foreground')}>{stateText}</span>
          <span className="ml-auto inline-flex shrink-0 items-center gap-1">
            {busy ? (
              <>
                <Loader2 className="size-3 animate-spin" />
                Saving
              </>
            ) : editable ? (
              'Saves as you go'
            ) : null}
          </span>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 shrink-0 rounded-full p-1.5 text-muted-foreground transition hover:bg-secondary hover:text-foreground">
            <X className="size-4" />
          </button>
        </div>
        {editable ? (
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => text.trim() && text.trim() !== item.text && save.mutateAsync({ text: text.trim() }).catch(fail)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                ;(e.target as HTMLTextAreaElement).blur()
              }
            }}
            rows={Math.min(5, Math.max(1, Math.ceil(text.length / 34)))}
            aria-label="The to-do"
            className="min-h-0 resize-none rounded-xl border-transparent bg-transparent px-2 py-1.5 -mx-2 text-xl leading-snug font-extrabold shadow-none hover:bg-secondary/50 focus-visible:border-primary/40 focus-visible:bg-background"
          />
        ) : (
          <h2 className="text-xl leading-snug font-extrabold">{item.text}</h2>
        )}
        {!editable && <p className="text-xs text-muted-foreground">Only the host, or whoever added it, can change it.</p>}
      </div>

      <div className="grid gap-5 px-6 py-5">
        <section aria-label="Details" className="grid gap-3.5 rounded-2xl border border-border bg-secondary/25 p-4">
          <Field label="List" icon={ListIcon}>
            {editable && targets.length > 1 ? (
              <Select value={item.list} onValueChange={moveTo}>
                <SelectTrigger className="h-10 w-full bg-background" aria-label="Move to another list">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {targets.map((l) => (
                    <SelectItem key={l._id} value={l._id}>
                      <span className="inline-flex items-center gap-2">
                        <span className="size-2.5 rounded-[4px]" style={{ background: l.color }} />
                        {l.title}
                        {l.role === 'member' && <span className="text-xs text-muted-foreground">· {l.host?.name}</span>}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <span className="inline-flex items-center gap-2 text-sm font-medium">
                <span className="size-2.5 rounded-[4px]" style={{ background: item.listColor }} />
                {item.listTitle}
              </span>
            )}
          </Field>
          <Field label="For" icon={UserRound}>
            {editable ? (
              <Select value={item.assignee?._id || '__none'} onValueChange={(v) => save.mutateAsync({ assignee: v === '__none' ? null : v }).catch(fail)}>
                <SelectTrigger className="h-10 w-full bg-background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none">Anyone on the list</SelectItem>
                  {people.map((p) => (
                    <SelectItem key={p._id} value={p._id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <span className="text-sm">{item.assignee?.name || 'Anyone on the list'}</span>
            )}
          </Field>
          <Field label="Due" icon={CalendarDays}>
            {editable ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  type="date"
                  value={item.dueAt ? dayKey(new Date(item.dueAt)) : ''}
                  onChange={(e) => save.mutateAsync({ dueAt: e.target.value ? at1830(e.target.value) : null }).catch(fail)}
                  aria-label="Due date"
                  className="h-10 rounded-lg border border-input bg-background px-2.5 text-sm"
                />
                {(
                  [
                    ['Today', 0],
                    ['Tomorrow', 1],
                    ['Next week', 7],
                  ] as const
                ).map(([label, n]) => (
                  <button key={label} type="button" onClick={() => save.mutateAsync({ dueAt: at1830(inDays(n)) }).catch(fail)} className="h-8 rounded-full border border-border bg-background px-2.5 text-xs font-semibold hover:bg-secondary">
                    {label}
                  </button>
                ))}
                {item.dueAt && (
                  <button type="button" className="h-8 px-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground" onClick={() => save.mutateAsync({ dueAt: null }).catch(fail)}>
                    Clear
                  </button>
                )}
              </div>
            ) : (
              <span className="text-sm">{item.dueAt ? dueLabel(item.dueAt) : 'No due date'}</span>
            )}
          </Field>
          {onMove && editable && item.state === 'open' && (
            <Field label="Order" icon={ArrowUpDown}>
              <div className="flex gap-1.5">
                <Button size="sm" variant="outline" className="h-8 bg-background px-2.5 text-xs" onClick={() => onMove(-1)}>
                  <ArrowUp className="size-3.5" />
                  Move up
                </Button>
                <Button size="sm" variant="outline" className="h-8 bg-background px-2.5 text-xs" onClick={() => onMove(1)}>
                  <ArrowDown className="size-3.5" />
                  Move down
                </Button>
              </div>
            </Field>
          )}
        </section>

        {isDueSoon(item.quadrant, item.dueAt, item.state !== 'verified') && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-900">
            <span className="min-w-0 flex-1">In Schedule, but due {dueLabel(item.dueAt).toLowerCase()} — urgent now?</span>
            {editable && (
              <Button size="sm" variant="outline" className="h-7 border-amber-500/40 bg-card text-xs" onClick={() => save.mutateAsync({ quadrant: 'do' }).then(() => toast.success('Moved to Do first')).catch(fail)}>
                Move to Do first
              </Button>
            )}
          </div>
        )}

        <section className="grid gap-2">
          <h3 className="text-xs font-bold text-muted-foreground">Important and urgent</h3>
          {editable ? <QuadrantPicker value={item.quadrant} onChange={(q) => save.mutateAsync({ quadrant: q }).catch(fail)} /> : <span className="text-sm">{quadrantLabel(item.quadrant)}</span>}
        </section>

        <section ref={notesRef} className={cn('-m-2 grid gap-2 rounded-xl p-2 transition-colors duration-500', notesLit && 'bg-amber-500/15')}>
          <h3 className="text-xs font-bold text-muted-foreground">Notes</h3>
          {editable ? (
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== item.notes && save.mutateAsync({ notes }).catch(fail)} rows={6} placeholder="Anything to remember — links, details, who to call" className="min-h-32 bg-background text-sm leading-relaxed" />
          ) : (
            <p className="text-sm whitespace-pre-line">{item.notes || '—'}</p>
          )}
        </section>

        {item.ticket ? (
          <Link to={`/tickets/${item.ticket._id}`} className="flex items-center gap-2 rounded-xl border border-border px-3 py-2.5 text-sm hover:bg-secondary/50">
            <span className="size-2.5 rounded-full" style={{ background: item.ticket.color }} />
            <span className="font-mono text-xs font-bold">{item.ticket.code}</span>
            <span className="min-w-0 flex-1 truncate">{item.ticket.stageLabel}</span>
            <span className="text-xs font-semibold text-primary">Open</span>
          </Link>
        ) : (
          item.can.convert && (
            <Button variant="outline" onClick={convert} className="justify-self-start">
              <TicketIcon className="size-4" />
              Convert to ticket
            </Button>
          )
        )}

        {item.history && item.history.length > 0 && (
          <section className="grid gap-2">
            <button type="button" onClick={() => setShowHistory(!showHistory)} className="flex items-center gap-1.5 justify-self-start text-xs font-bold text-muted-foreground hover:text-foreground" aria-expanded={showHistory}>
              History · {item.history.length}
              <ChevronDown className={cn('size-3.5 transition', showHistory && 'rotate-180')} />
            </button>
            {showHistory && (
              <ol className="grid gap-1.5 border-l-2 border-border pl-3 text-xs">
                {[...item.history].reverse().map((h, i) => (
                  <li key={i} className="grid gap-0.5">
                    <span className="text-muted-foreground">{new Date(h.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })}</span>
                    <span>
                      {h.by} {h.action}
                      {h.note ? ` — ${h.note}` : ''}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}

        {item.can.remove && (
          <button
            type="button"
            onClick={() => {
              if (!window.confirm('Remove this to-do from the list?')) return
              remove
                .mutateAsync(undefined)
                .then(() => {
                  toast.success('Removed')
                  onClose()
                })
                .catch(fail)
            }}
            className="inline-flex items-center gap-1.5 justify-self-start border-t border-border pt-4 text-xs font-semibold text-red-700 hover:underline"
          >
            <Trash2 className="size-3.5" />
            Remove from the list
          </button>
        )}
      </div>
    </div>
  )
}

// ---- sharing --------------------------------------------------------------------------------

function SharePanel({ list }: { list: TodoList }) {
  const { user } = useAuth()
  const { data: everyone } = useTodoPeople(list.role === 'host')
  const add = useTodoMutation((userId: string) => addTodoMember(list._id, userId))
  const drop = useTodoMutation((userId: string) => removeTodoMember(list._id, userId))
  const host = useTodoMutation((userId: string) => transferTodoHost(list._id, userId))
  const save = useTodoMutation((input: { membersCanAdd: boolean }) => updateTodoList(list._id, input))
  const [q, setQ] = useState('')
  const on = new Set([list.host?._id, ...list.members.map((m) => m._id)])
  const found = (everyone || []).filter((p) => !on.has(p._id) && p._id !== user?.id && (!q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()))).slice(0, 8)
  const fail = (err: unknown) => toast.error(errorMessage(err, 'Could not do that'))
  return (
    <div className="grid gap-3">
      <p className="text-sm font-bold">People on this list</p>
      <ul className="grid gap-1.5">
        {[list.host, ...list.members].filter(Boolean).map((p) => (
          <li key={p!._id} className="flex items-center gap-2 text-sm">
            <Avatar p={p} />
            <span className="min-w-0 flex-1 truncate font-medium">{p!.name}</span>
            <span className="text-xs text-muted-foreground">{p!._id === list.host?._id ? 'Host' : 'Member'}</span>
            {list.role === 'host' && p!._id !== list.host?._id && (
              <Popover>
                <PopoverTrigger asChild>
                  <Button size="icon" variant="ghost" className="size-7" aria-label={`More for ${p!.name}`}>
                    <MoreHorizontal className="size-4" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-52 p-1">
                  <button type="button" className="w-full rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-secondary" onClick={() => window.confirm(`Make ${p!.name} the host? You stay on the list as a member.`) && host.mutateAsync(p!._id).then(() => toast.success(`${p!.name} hosts it now`)).catch(fail)}>
                    Make them the host
                  </button>
                  <button type="button" className="w-full rounded-lg px-2.5 py-1.5 text-left text-sm text-red-700 hover:bg-secondary" onClick={() => drop.mutateAsync(p!._id).then(() => toast.success('Taken off the list — their items stay')).catch(fail)}>
                    Take them off the list
                  </button>
                </PopoverContent>
              </Popover>
            )}
          </li>
        ))}
      </ul>
      {list.role === 'host' ? (
        <>
          <div className="grid gap-1.5 border-t border-border pt-3">
            <span className="text-xs font-bold text-muted-foreground">Add someone</span>
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a name" className="h-8 text-[13px]" />
            <div className="grid max-h-44 gap-0.5 overflow-y-auto">
              {found.map((p) => (
                <button key={p._id} type="button" onClick={() => add.mutateAsync(p._id).then(() => toast.success(`${p.name} added — they are notified`)).catch(fail)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-secondary">
                  <Avatar p={p} />
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  <Plus className="size-3.5 text-muted-foreground" />
                </button>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 border-t border-border pt-3 text-sm">
            <input type="checkbox" checked={list.membersCanAdd} onChange={(e) => save.mutateAsync({ membersCanAdd: e.target.checked }).catch(fail)} className="size-4 accent-primary" />
            Members can add items
          </label>
          <p className="text-[11px] text-muted-foreground">Members' ticks wait for your check; yours count straight away. Only the people on a list see it.</p>
        </>
      ) : (
        <p className="text-xs text-muted-foreground">Only the host changes who is on it. Your ticks wait for {list.host?.name || 'the host'}’s check.</p>
      )}
    </div>
  )
}

// ---- the matrix -----------------------------------------------------------------------------

function TodoMatrix({ items, onOpen }: { items: TodoItem[]; onOpen: (id: string) => void }) {
  const drag = useRef<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const move = useTodoMutation(({ id, quadrant }: { id: string; quadrant: Quadrant | null }) => updateTodoItem(id, { quadrant }))
  const zone = (key: string, q: Quadrant | null) => ({
    onDragOver: (e: DragEvent) => {
      e.preventDefault()
      if (over !== key) setOver(key)
    },
    onDragLeave: () => setOver(null),
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      setOver(null)
      const it = items.find((x) => x._id === drag.current)
      drag.current = null
      if (!it || it.quadrant === q) return
      if (!it.can.edit) return toast.error('Only the host, or whoever added it, can move it')
      move.mutateAsync({ id: it._id, quadrant: q }).catch((err) => toast.error(errorMessage(err, 'Could not move it')))
    },
  })
  const card = (it: TodoItem) => (
    <button
      key={it._id}
      type="button"
      draggable
      onDragStart={(e) => {
        drag.current = it._id
        e.dataTransfer.setData('text/plain', it._id)
      }}
      onClick={() => onOpen(it._id)}
      className="flex w-full cursor-grab items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-2 text-left text-[13px] active:cursor-grabbing"
    >
      <span className={cn('size-3.5 shrink-0 rounded-full border-2', it.state === 'verified' ? 'border-emerald-600 bg-emerald-600' : it.state === 'done' ? 'border-amber-500 bg-amber-100' : 'border-muted-foreground/45')} />
      <span className={cn('min-w-0 flex-1 truncate font-medium', it.state === 'verified' && 'text-muted-foreground line-through')}>{it.text}</span>
      {isDueSoon(it.quadrant, it.dueAt, it.state !== 'verified') && <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 text-[10px] font-bold text-amber-800">Due soon</span>}
      {it.dueAt && <span className={cn('text-[11px] font-semibold', isLate(it) ? 'text-red-700' : 'text-muted-foreground')}>{dueLabel(it.dueAt)}</span>}
    </button>
  )
  const unsorted = items.filter((i) => !i.quadrant)
  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {QUADRANTS.map((q) => {
          const inBox = items.filter((i) => i.quadrant === q.key)
          return (
            <section key={q.key} {...zone(q.key, q.key)} className={cn('grid min-h-40 content-start gap-1.5 rounded-2xl border bg-card p-3', over === q.key ? 'border-primary bg-primary/5' : 'border-border')}>
              <div className="flex items-center gap-2">
                <QuadrantGlyph q={q.key} className="size-4" />
                <h3 className="text-sm font-extrabold">{q.label}</h3>
                <span className="text-xs text-muted-foreground">{q.hint}</span>
                <span className="ml-auto text-xs font-bold text-muted-foreground">{inBox.length}</span>
              </div>
              {inBox.map(card)}
              {inBox.length === 0 && <p className="py-3 text-center text-xs text-muted-foreground">Drag to-dos here</p>}
            </section>
          )
        })}
      </div>
      <section {...zone('none', null)} className={cn('flex flex-wrap items-center gap-2 rounded-2xl border-2 border-dashed p-3', over === 'none' ? 'border-primary bg-primary/5' : 'border-border')}>
        <span className="text-xs font-bold text-muted-foreground">Not sorted · {unsorted.length} — drag into a box</span>
        {unsorted.map((it) => (
          <button
            key={it._id}
            type="button"
            draggable
            onDragStart={(e) => {
              drag.current = it._id
              e.dataTransfer.setData('text/plain', it._id)
            }}
            onClick={() => onOpen(it._id)}
            className="max-w-full cursor-grab truncate rounded-full border border-border bg-card px-2.5 py-1 text-xs font-semibold"
          >
            {it.text}
          </button>
        ))}
      </section>
    </div>
  )
}

// ---- the page --------------------------------------------------------------------------------

function Section({ title, tone, children, count }: { title: string; tone?: string; children: ReactNode; count: number }) {
  if (!count) return null
  return (
    <div>
      <h3 className={cn('mb-1 px-2 text-[11px] font-extrabold tracking-[0.12em] uppercase', tone || 'text-muted-foreground')}>
        {title} · {count}
      </h3>
      <ul className="grid gap-0.5 rounded-2xl border border-border bg-card p-1">{children}</ul>
    </div>
  )
}

// To-do lists: your lists and the ones shared with you on the left; a list's
// items in the middle — tick them; a member's tick waits for the host's check —
// and an item's details beside it. Today, To verify and Assigned to me gather
// items from every list.
export default function TodoPage() {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const listId = params.get('list') || undefined
  const viewKey = (params.get('view') as TodoView) || undefined
  const layout = params.get('layout') === 'matrix' ? 'matrix' : 'list'
  const [showArchived, setShowArchived] = useState(false)
  const lists = useTodoLists()
  const archived = useTodoLists(true)
  const counts = useTodoToVerify().data?.counts
  const list = useTodoList(listId)
  const view = useTodoView(listId ? undefined : viewKey || 'today')
  const [sel, setSel] = useState<string | null>(null)
  // Set when a row's "Read notes" opened the details — they open at the notes.
  const [notesCue, setNotesCue] = useState(0)
  const openItem = (id: string, focus?: 'notes') => {
    setSel(id)
    setNotesCue(focus === 'notes' ? Date.now() : 0)
  }
  const [draft, setDraft] = useState('')
  const [newList, setNewList] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [showDone, setShowDone] = useState(false)
  const [sortPref, setSortPref] = useState(readSort)
  const sortMode: TodoSort = listId ? sortPref.list : sortPref.view
  const sorts: [TodoSort, string][] = listId
    ? [
        ['order', 'Your order'],
        ['date', 'By date'],
      ]
    : [
        ['date', 'By date'],
        ['list', 'By list'],
      ]
  const chooseSort = (sort: TodoSort) => {
    const next = { ...sortPref, [listId ? 'list' : 'view']: sort }
    setSortPref(next)
    try {
      localStorage.setItem(SORT_KEY, JSON.stringify(next))
    } catch {
      /* private mode — the choice lasts for this visit */
    }
  }
  const arrange = (xs: TodoItem[]) => (sortMode === 'order' ? xs : [...xs].sort(byDue))

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) (v === null ? next.delete(k) : next.set(k, v))
    setParams(next, { replace: true })
    setSel(null)
  }
  // First visit: the Today view.
  const current = list.data?.list
  useEffect(() => {
    if (current) setTitle(current.title)
  }, [current])

  const items = useMemo(() => (listId ? list.data?.items : view.data?.items) || [], [listId, list.data, view.data])
  const onList = useMemo(() => (current ? [current.host, ...current.members].filter(Boolean) as TodoPerson[] : []), [current])
  const quick = parseQuick(draft, onList)
  const canAdd = Boolean(current && !current.archived && (current.role === 'host' || current.membersCanAdd))
  const open = arrange(items.filter((i) => i.state === 'open'))
  const waiting = arrange(items.filter((i) => i.state === 'done'))
  const done = arrange(items.filter((i) => i.state === 'verified'))

  // Reordering the open items of a list: drag, or Move up / down in the details.
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropAt, setDropAt] = useState<{ id: string; pos: 'before' | 'after' } | null>(null)
  const reorder = useTodoMutation(({ id, order }: { id: string; order: number }) => updateTodoItem(id, { order }))
  const placeAt = (id: string, target: string, pos: 'before' | 'after') => {
    const rest = open.filter((i) => i._id !== id)
    const at = rest.findIndex((i) => i._id === target)
    if (at < 0) return
    const before = pos === 'before' ? rest[at - 1] : rest[at]
    const after = pos === 'before' ? rest[at] : rest[at + 1]
    const order = before && after ? (before.order + after.order) / 2 : before ? before.order + 1 : after ? after.order - 1 : Date.now()
    reorder.mutateAsync({ id, order }).catch((err) => toast.error(errorMessage(err, 'Could not move it')))
  }
  const moveBy = (id: string, dir: -1 | 1) => {
    const i = open.findIndex((x) => x._id === id)
    const target = open[i + dir]
    if (i < 0 || !target) return
    placeAt(id, target._id, dir < 0 ? 'before' : 'after')
  }
  const dragFor = (item: TodoItem): RowDrag | undefined =>
    !current || current.archived || sortMode !== 'order'
      ? undefined
      : {
          draggable: item.can.edit,
          line: dropAt?.id === item._id && dragId !== item._id ? dropAt.pos : null,
          onDragStart: (e) => {
            setDragId(item._id)
            e.dataTransfer.setData('text/plain', item._id)
            e.dataTransfer.effectAllowed = 'move'
          },
          onDragOver: (e) => {
            if (!dragId) return
            e.preventDefault()
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
            const pos = e.clientY < r.top + r.height / 2 ? 'before' : 'after'
            if (dropAt?.id !== item._id || dropAt.pos !== pos) setDropAt({ id: item._id, pos })
          },
          onDrop: (e) => {
            e.preventDefault()
            if (dragId && dropAt && dragId !== item._id) placeAt(dragId, item._id, dropAt.pos)
            setDragId(null)
            setDropAt(null)
          },
          onDragEnd: () => {
            setDragId(null)
            setDropAt(null)
            setItemOver(null)
          },
        }
  const addItem = useTodoMutation(() => addTodoItem(listId!, { text: quick.text, dueAt: quick.due ? at1830(quick.due) : undefined, assignee: quick.who?._id }))
  const makeList = useTodoMutation(() => createTodoList({ title: (newList || '').trim(), color: COLORS[((lists.data?.length || 0) + 1) % COLORS.length] }))
  const rename = useTodoMutation(() => updateTodoList(listId!, { title: title.trim() }))
  const archive = useTodoMutation((v: boolean) => updateTodoList(listId!, { archived: v }))
  const leave = useTodoMutation(() => removeTodoMember(listId!, user!.id))
  const fail = (err: unknown) => toast.error(errorMessage(err, 'Could not do that'))

  // The lists in this person's order — while a new order saves, the one just dragged.
  const [orderOverride, setOrderOverride] = useState<string[] | null>(null)
  const ordered = useMemo(() => {
    const data = lists.data || []
    if (!orderOverride) return data
    const at = new Map(orderOverride.map((id, i) => [id, i]))
    return [...data].sort((a, b) => (at.get(a._id) ?? 1e9) - (at.get(b._id) ?? 1e9))
  }, [lists.data, orderOverride])
  const mine = ordered.filter((l) => l.role === 'host')
  const shared = ordered.filter((l) => l.role === 'member')
  const saveOrder = useTodoMutation((ids: string[]) => orderTodoLists(ids))
  const keepOrder = (group: 'mine' | 'shared', ids: string[]) => {
    const all = group === 'mine' ? [...ids, ...shared.map((l) => l._id)] : [...mine.map((l) => l._id), ...ids]
    setOrderOverride(all)
    saveOrder
      .mutateAsync(all)
      .catch(fail)
      .finally(() => setOrderOverride(null))
  }
  // A list one place up or down (the … menu — for touch screens, where dragging does not work).
  const nudgeList = (id: string, dir: -1 | 1) => {
    const group = mine.some((l) => l._id === id) ? 'mine' : 'shared'
    const ids = (group === 'mine' ? mine : shared).map((l) => l._id)
    const i = ids.indexOf(id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    keepOrder(group, ids)
  }

  // Dragging on the left: a list to a new place in its group — or a to-do
  // (from this list) onto another list, to move it there.
  const [railDrag, setRailDrag] = useState<{ id: string; group: 'mine' | 'shared' } | null>(null)
  const [railOver, setRailOver] = useState<{ id: string; pos: 'before' | 'after' } | null>(null)
  const [itemOver, setItemOver] = useState<string | null>(null)
  const moveItem = useTodoMutation(({ id, to }: { id: string; to: string }) => moveTodoItem(id, to))
  const takesItems = (l: TodoList) => !l.archived && l._id !== listId && (l.role === 'host' || l.membersCanAdd)
  const railFor = (l: TodoList, group: 'mine' | 'shared') => ({
    draggable: true,
    'data-rail-list': l._id,
    onDragStart: (e: DragEvent) => {
      setRailDrag({ id: l._id, group })
      e.dataTransfer.setData('text/plain', l._id)
      e.dataTransfer.effectAllowed = 'move'
    },
    onDragOver: (e: DragEvent) => {
      if (railDrag && railDrag.group === group) {
        e.preventDefault()
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
        const pos = e.clientY < r.top + r.height / 2 ? 'before' : 'after'
        if (railOver?.id !== l._id || railOver.pos !== pos) setRailOver({ id: l._id, pos })
      } else if (dragId && takesItems(l)) {
        e.preventDefault()
        if (itemOver !== l._id) setItemOver(l._id)
      }
    },
    onDragLeave: () => setItemOver((x) => (x === l._id ? null : x)),
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      if (railDrag && railOver && railDrag.id !== railOver.id) {
        const ids = (railDrag.group === 'mine' ? mine : shared).map((x) => x._id).filter((x) => x !== railDrag.id)
        const at = ids.indexOf(railOver.id)
        if (at >= 0) {
          ids.splice(railOver.pos === 'before' ? at : at + 1, 0, railDrag.id)
          keepOrder(railDrag.group, ids)
        }
      } else if (dragId && takesItems(l)) {
        const it = items.find((x) => x._id === dragId)
        const had = it?.assignee
        moveItem
          .mutateAsync({ id: dragId, to: l._id })
          .then((moved) => toast.success(`Moved “${moved.text}” to “${l.title}”${had && !moved.assignee ? ` — ${had.name} isn’t on it, so it’s for anyone there now` : ''}`))
          .catch(fail)
      }
      setRailDrag(null)
      setRailOver(null)
      setItemOver(null)
    },
    onDragEnd: () => {
      setRailDrag(null)
      setRailOver(null)
    },
  })
  const railMark = (l: TodoList) =>
    cn(
      'group/rail',
      railOver?.id === l._id && railDrag?.id !== l._id && (railOver.pos === 'before' ? 'shadow-[inset_0_2px_0_var(--primary)]' : 'shadow-[inset_0_-2px_0_var(--primary)]'),
      railDrag?.id === l._id && 'opacity-50',
      itemOver === l._id && 'bg-primary/10 ring-2 ring-primary/50'
    )
  // Who an item can be for: the list's people (from a view, just its own).
  const peopleFor = (id: string) => (current ? onList : ([items.find((i) => i._id === id)?.assignee].filter(Boolean) as TodoPerson[]))
  const heading = current ? current.title : VIEWS.find((v) => v.key === (viewKey || 'today'))?.label
  const loading = listId ? list.isLoading : view.isLoading
  const showList = !listId

  // The rows of a section — grouped under each list's name when sorted by list
  // (lists in the order of the left-hand rail), otherwise one run.
  const listRank = new Map(ordered.map((l, i) => [l._id, i]))
  const rowsOf = (xs: TodoItem[], draggable = false) => {
    const row = (i: TodoItem, withList: boolean) => <ItemRow key={i._id} item={i} selected={sel === i._id} showList={withList} onOpen={(focus) => openItem(i._id, focus)} drag={draggable ? dragFor(i) : undefined} />
    if (sortMode !== 'list') return xs.map((i) => row(i, showList))
    const groups = new Map<string, { title: string; color: string; items: TodoItem[] }>()
    for (const i of xs) {
      const g = groups.get(i.list) || { title: i.listTitle, color: i.listColor, items: [] }
      g.items.push(i)
      groups.set(i.list, g)
    }
    return [...groups.entries()]
      .sort(([a, x], [b, y]) => (listRank.get(a) ?? 1e9) - (listRank.get(b) ?? 1e9) || x.title.localeCompare(y.title))
      .map(([id, g]) => (
        <Fragment key={id}>
          <li className="flex items-center gap-1.5 px-2 pt-2 pb-0.5 text-[11px] font-bold text-muted-foreground first:pt-1">
            <span className="size-2 rounded-sm" style={{ background: g.color }} />
            {g.title} · {g.items.length}
          </li>
          {g.items.map((i) => row(i, false))}
        </Fragment>
      ))
  }

  const railLink = (active: boolean) => cn('flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13.5px] font-semibold transition', active ? 'bg-primary/8 text-foreground ring-1 ring-primary/20' : 'text-foreground/85 hover:bg-secondary/60')

  return (
    <>
      <TicketNav />
      <main className="mx-auto grid w-full max-w-7xl gap-4 px-4 py-5 sm:px-6">
        <div className="flex flex-wrap items-start gap-4">
          {/* lists */}
          <aside aria-label="Lists" className="grid w-full gap-4 lg:sticky lg:top-20 lg:w-60 lg:shrink-0">
            <nav className="grid gap-0.5">
              <p className="px-2.5 pb-1 text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">Views</p>
              {VIEWS.map((v) => {
                const n = counts?.[v.key] || 0
                const active = !listId && (viewKey || 'today') === v.key
                return (
                  <button key={v.key} type="button" onClick={() => set({ view: v.key, list: null })} className={railLink(active)} aria-current={active ? 'page' : undefined}>
                    {v.key === 'today' ? <CircleAlert className="size-4 text-red-600" /> : v.key === 'verify' ? <CheckCheck className="size-4 text-amber-600" /> : <AtSign className="size-4 text-primary" />}
                    <span className="flex-1">{v.label}</span>
                    {n > 0 && <span className={cn('rounded-full px-1.5 text-[11px] font-extrabold', v.key === 'verify' ? 'bg-amber-500 text-white' : 'bg-secondary text-foreground/80')}>{n}</span>}
                  </button>
                )
              })}
            </nav>
            <nav className="grid gap-0.5">
              <p className="px-2.5 pb-1 text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">My lists</p>
              {mine.map((l) => (
                <button key={l._id} type="button" {...railFor(l, 'mine')} onClick={() => set({ list: l._id, view: null })} className={cn(railLink(listId === l._id), railMark(l))} aria-current={listId === l._id ? 'page' : undefined} title="Drag to reorder — or drop a to-do here to move it to this list">
                  <GripVertical className="-mr-1 -ml-1.5 size-3.5 shrink-0 cursor-grab text-muted-foreground/40 opacity-0 transition group-hover/rail:opacity-100" aria-hidden />
                  <span className="size-2.5 shrink-0 rounded-[4px]" style={{ background: l.color }} />
                  <span className="min-w-0 flex-1 truncate">{l.title}</span>
                  {l.members.length > 0 && <Share2 className="size-3.5 text-muted-foreground" aria-label="Shared" />}
                  <span className="text-xs font-bold text-muted-foreground">{l.counts.open + l.counts.waiting || ''}</span>
                </button>
              ))}
              {newList === null ? (
                <button type="button" onClick={() => setNewList('')} className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13.5px] font-semibold text-primary hover:bg-secondary/60">
                  <Plus className="size-4" />
                  New list
                </button>
              ) : (
                <form
                  className="flex gap-1.5 px-1"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (!newList.trim()) return
                    makeList
                      .mutateAsync(undefined)
                      .then((l) => {
                        setNewList(null)
                        set({ list: l._id, view: null })
                      })
                      .catch(fail)
                  }}
                >
                  <Input autoFocus value={newList} onChange={(e) => setNewList(e.target.value)} placeholder="List name" className="h-8 text-[13px]" onKeyDown={(e) => e.key === 'Escape' && setNewList(null)} />
                  <Button size="sm" className="h-8" type="submit" disabled={!newList.trim() || makeList.isPending}>
                    Add
                  </Button>
                </form>
              )}
            </nav>
            {shared.length > 0 && (
              <nav className="grid gap-0.5">
                <p className="px-2.5 pb-1 text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">Shared with me</p>
                {shared.map((l) => (
                  <button key={l._id} type="button" {...railFor(l, 'shared')} onClick={() => set({ list: l._id, view: null })} className={cn(railLink(listId === l._id), railMark(l))} aria-current={listId === l._id ? 'page' : undefined} title="Drag to reorder — or drop a to-do here to move it to this list">
                    <GripVertical className="-mr-1 -ml-1.5 size-3.5 shrink-0 cursor-grab text-muted-foreground/40 opacity-0 transition group-hover/rail:opacity-100" aria-hidden />
                    <span className="size-2.5 shrink-0 rounded-[4px]" style={{ background: l.color }} />
                    <span className="grid min-w-0 flex-1">
                      <span className="truncate">{l.title}</span>
                      <span className="truncate text-[11px] font-medium text-muted-foreground">hosted by {l.host?.name}</span>
                    </span>
                    <span className="text-xs font-bold text-muted-foreground">{l.counts.open + l.counts.waiting || ''}</span>
                  </button>
                ))}
              </nav>
            )}
            {(archived.data?.length || 0) > 0 && (
              <div className="grid gap-0.5">
                <button type="button" onClick={() => setShowArchived(!showArchived)} className="flex items-center gap-1.5 px-2.5 text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">
                  <Archive className="size-3.5" />
                  Archived · {archived.data?.length}
                  <ChevronDown className={cn('size-3.5 transition', showArchived && 'rotate-180')} />
                </button>
                {showArchived &&
                  archived.data?.map((l) => (
                    <button key={l._id} type="button" onClick={() => set({ list: l._id, view: null })} className={cn(railLink(listId === l._id), 'opacity-70')}>
                      <span className="size-2.5 shrink-0 rounded-[4px]" style={{ background: l.color }} />
                      <span className="min-w-0 flex-1 truncate">{l.title}</span>
                    </button>
                  ))}
              </div>
            )}
          </aside>

          {/* items */}
          <section className="grid min-w-0 flex-1 basis-[440px] content-start gap-3">
            <div className="grid gap-3 rounded-2xl border border-border bg-card p-4">
              <div className="flex flex-wrap items-center gap-2">
                {current && <span className="size-3 rounded-[4px]" style={{ background: current.color }} />}
                {current?.role === 'host' && !current.archived ? (
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    onBlur={() => title.trim() && title.trim() !== current.title && rename.mutateAsync(undefined).catch(fail)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                    aria-label="List name"
                    className="min-w-[12rem] flex-[1_1_12rem] rounded-lg bg-transparent px-1 text-xl font-extrabold tracking-tight outline-none focus:bg-secondary/50"
                  />
                ) : (
                  <h1 className="min-w-[12rem] flex-[1_1_12rem] truncate text-xl font-extrabold tracking-tight">{heading}</h1>
                )}
                {current && (
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    {current.members.length ? (current.role === 'host' ? 'Hosted by you' : `Hosted by ${current.host?.name}`) : 'Just you'}
                    <span className="flex -space-x-1.5">
                      {[current.host, ...current.members].filter(Boolean).slice(0, 5).map((p) => (
                        <Avatar key={p!._id} p={p} />
                      ))}
                    </span>
                  </span>
                )}
                {current && (
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button size="sm" variant="outline" className="h-8">
                        <Share2 className="size-3.5" />
                        Share
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-80">
                      <SharePanel list={current} />
                    </PopoverContent>
                  </Popover>
                )}
                {current && (
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button size="icon" variant="ghost" className="size-8" aria-label="More">
                        <MoreHorizontal className="size-4" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-52 p-1">
                      {!current.archived && (
                        <>
                          <button type="button" className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-secondary" onClick={() => nudgeList(current._id, -1)}>
                            <ArrowUp className="size-4" />
                            Move the list up
                          </button>
                          <button type="button" className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-secondary" onClick={() => nudgeList(current._id, 1)}>
                            <ArrowDown className="size-4" />
                            Move the list down
                          </button>
                        </>
                      )}
                      {current.role === 'host' ? (
                        <button type="button" className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-secondary" onClick={() => archive.mutateAsync(!current.archived).then(() => toast.success(current.archived ? 'Back from the archive' : 'Archived — find it under Archived')).catch(fail)}>
                          <Archive className="size-4" />
                          {current.archived ? 'Bring back' : 'Archive the list'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm text-red-700 hover:bg-secondary"
                          onClick={() =>
                            window.confirm('Leave this list? Your items stay on it.') &&
                            leave
                              .mutateAsync(undefined)
                              .then(() => {
                                toast.success('You left the list')
                                set({ list: null, view: 'today' })
                              })
                              .catch(fail)
                          }
                        >
                          <LogOut className="size-4" />
                          Leave the list
                        </button>
                      )}
                    </PopoverContent>
                  </Popover>
                )}
                {layout === 'list' && (
                  <div role="group" aria-label="Sort by" className="inline-flex items-center rounded-xl bg-secondary/70 p-0.5">
                    <ArrowUpDown className="mx-1.5 size-3.5 text-muted-foreground" aria-hidden />
                    {sorts.map(([k, label]) => (
                      <button key={k} type="button" aria-pressed={sortMode === k} onClick={() => chooseSort(k)} className={cn('inline-flex h-7 items-center rounded-[10px] px-2.5 text-xs font-bold transition', sortMode === k ? 'bg-card shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                <div role="group" aria-label="Layout" className="inline-flex rounded-xl bg-secondary/70 p-0.5">
                  {(
                    [
                      ['list', 'List', LayoutList],
                      ['matrix', 'Matrix', Grid2x2],
                    ] as const
                  ).map(([k, label, Icon]) => (
                    <button key={k} type="button" aria-pressed={layout === k} onClick={() => set({ layout: k === 'list' ? null : k })} className={cn('inline-flex h-7 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-bold transition', layout === k ? 'bg-card shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                      <Icon className="size-3.5" />
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {current?.archived && <p className="rounded-lg bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">This list is archived — nothing can be added. {current.role === 'host' ? 'Bring it back from the … menu.' : ''}</p>}
              {canAdd && (
                <form
                  className="grid gap-1.5"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (!quick.text || addItem.isPending) return
                    addItem
                      .mutateAsync(undefined)
                      .then(() => setDraft(''))
                      .catch(fail)
                  }}
                >
                  <label className="flex h-11 items-center gap-2.5 rounded-xl border border-border bg-background pr-1.5 pl-3 focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/15">
                    <Plus className="size-4 shrink-0 text-muted-foreground" />
                    <input value={draft} onChange={(e) => setDraft(e.target.value)} enterKeyHint="send" placeholder="Add a to-do — “tomorrow”, “fri” or “@name” work too" aria-label="Add a to-do" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
                    {/* Phones have no Enter key to rely on, so a button to tap. Pressing it keeps
                        the typing in the box, so the keyboard stays up for the next to-do. */}
                    <Button type="submit" size="sm" onMouseDown={(e) => e.preventDefault()} disabled={!quick.text || addItem.isPending} className="h-8 shrink-0 rounded-lg px-3">
                      {addItem.isPending ? <Loader2 className="size-4 animate-spin" /> : 'Add'}
                    </Button>
                  </label>
                  {(quick.due || quick.who) && (
                    <div className="flex flex-wrap gap-1.5 pl-1">
                      {quick.due && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-primary">Due {dueLabel(at1830(quick.due))}</span>}
                      {quick.who && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-primary">
                          <UserRound className="size-3" />
                          For {quick.who.name}
                        </span>
                      )}
                    </div>
                  )}
                </form>
              )}
              {current && !canAdd && !current.archived && <p className="text-xs text-muted-foreground">The host has turned off adding items to this list.</p>}
              <p className="text-xs text-muted-foreground">
                {open.length} open · {waiting.length} waiting for a check · {done.length} verified
                {!current && ' — across all your lists'}
              </p>
            </div>

            {loading ? (
              <Skeleton className="h-48 rounded-2xl" />
            ) : !items.length ? (
              <div className="grid place-items-center gap-2 rounded-2xl border-2 border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
                {current ? (canAdd ? 'Nothing on this list yet — add the first to-do above.' : 'Nothing on this list yet.') : VIEWS.find((v) => v.key === (viewKey || 'today'))?.empty}
                {!current && !(lists.data || []).length && (
                  <Button size="sm" variant="outline" onClick={() => setNewList('')}>
                    <Plus className="size-4" />
                    Make your first list
                  </Button>
                )}
              </div>
            ) : layout === 'matrix' ? (
              <TodoMatrix items={items} onOpen={(id) => openItem(id)} />
            ) : (
              <div className="grid gap-3">
                <Section title="To do" count={open.length}>
                  {rowsOf(open, true)}
                </Section>
                <Section title={current ? (current.role === 'host' ? 'Waiting for your check' : `Waiting for ${current.host?.name?.split(' ')[0] || 'the host'}’s check`) : 'Waiting for a check'} tone="text-amber-700" count={waiting.length}>
                  {rowsOf(waiting)}
                </Section>
                {done.length > 0 && (
                  <div>
                    <button type="button" onClick={() => setShowDone(!showDone)} className="mb-1 flex items-center gap-1.5 px-2 text-[11px] font-extrabold tracking-[0.12em] text-emerald-700 uppercase">
                      Done · {done.length}
                      <ChevronDown className={cn('size-3.5 transition', showDone && 'rotate-180')} />
                    </button>
                    {showDone && (
                      <ul className="grid gap-0.5 rounded-2xl border border-border bg-card p-1">
                        {rowsOf(done)}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>

        </div>
      </main>
      {/* The chosen to-do: a roomy panel from the right, the same on every screen.
          The list stays usable behind it — click another to-do to switch;
          close with × or Esc. */}
      <Sheet open={Boolean(sel)} onOpenChange={(v) => !v && setSel(null)} modal={false}>
        <SheetContent showCloseButton={false} className="max-w-[520px] sm:w-[520px]" onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
          <SheetTitle className="sr-only">To-do</SheetTitle>
          <SheetDescription className="sr-only">The to-do's details — change anything here.</SheetDescription>
          {sel && <ItemDetails key={sel} id={sel} notesCue={notesCue} people={peopleFor(sel)} lists={ordered} onClose={() => setSel(null)} onMove={current && sortMode === 'order' ? (dir) => moveBy(sel, dir) : undefined} />}
        </SheetContent>
      </Sheet>
    </>
  )
}
