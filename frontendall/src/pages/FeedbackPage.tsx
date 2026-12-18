import { type FormEvent, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { CircleCheck, Clock, EyeOff, Moon, Plus, Quote, ShieldCheck, Trash2, Users, X } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { useBlackDay, useBlackDayNotes, useFeedbackMutation, useFeedbackPeople, useParticipation, useTestimonialOverview, useTestimonials } from '@/hooks/useFeedback'
import { cancelBlackDay, giveBlackDayFeedback, giveTestimonial, removeTestimonial, startBlackDay, type BlackDay, type BlackDayState, type FeedbackPerson } from '@/api/feedback.api'

// Feedback: Black Day — once a month, two hours of anonymous feedback to at
// least two people (only admin can see who wrote what to whom) — and
// testimonials, which carry the writer's name: everyone gives at least two a
// month; only the person it's for, its writer, and the CEO, Team Leads and
// admin read one (backend services/feedback).

const errorText = (err: unknown, fallback: string) => (err as { response?: { data?: { message?: string } } })?.response?.data?.message ?? fallback

const timeText = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  })
const dayText = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
const monthText = (key: string) => {
  const [y, m] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  })
}
const istMonthKey = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 7)

function useNow(everyMs: number) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs)
    return () => clearInterval(t)
  }, [everyMs])
  return now
}

function left(ms: number) {
  const total = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m ${String(s).padStart(2, '0')}s`
}

type Tab = 'black-day' | 'testimonials'

export default function FeedbackPage() {
  const [params, setParams] = useSearchParams()
  const tab: Tab = params.get('tab') === 'testimonials' ? 'testimonials' : 'black-day'
  return (
    <div className="space-y-6">
      <PageHeader title="Feedback" description="Black Day once a month, anonymous. Testimonials every month, with your name on them." />
      <div className="flex gap-1 overflow-x-auto rounded-xl bg-secondary/50 p-1 sm:inline-flex" role="tablist">
        {(
          [
            ['black-day', 'Black Day', Moon],
            ['testimonials', 'Testimonials', Quote],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() =>
              setParams(key === 'black-day' ? {} : { tab: key }, {
                replace: true,
              })
            }
            className={cn(
              'flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold whitespace-nowrap transition-colors sm:flex-none',
              tab === key ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Icon className="size-4" />
            {label}
          </button>
        ))}
      </div>
      {tab === 'black-day' ? <BlackDayTab /> : <TestimonialsTab />}
    </div>
  )
}

// ---- Black Day --------------------------------------------------------------------------------

function BlackDayTab() {
  const { data, isLoading } = useBlackDay()
  if (isLoading || !data)
    return (
      <div className="grid gap-4">
        <Skeleton className="h-44 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
      </div>
    )
  const watch = data.live ?? data.last
  return (
    <div className="grid gap-6">
      {data.live ? <LiveBlackDay state={data} day={data.live} /> : <NoBlackDayNow state={data} />}
      <Received state={data} />
      {data.can.participation && watch && <WhoHasGiven day={watch} />}
      {data.can.senders && watch && <AllNotes day={watch} />}
      {data.can.start && data.history.length > 0 && <History state={data} />}
    </div>
  )
}

function LiveBlackDay({ state, day }: { state: BlackDayState; day: BlackDay }) {
  const now = useNow(1000)
  const mine = state.mine ?? []
  const done = mine.length >= day.minPeople
  return (
    <section className="grid gap-5 rounded-2xl bg-zinc-950 p-5 text-zinc-50 shadow-lg sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <span className="inline-flex items-center gap-2 text-xs font-bold tracking-wider text-zinc-400 uppercase">
            <span className="size-2 animate-pulse rounded-full bg-red-500" />
            Black Day is on
          </span>
          <h2 className="text-2xl font-black tracking-tight sm:text-3xl">{left(new Date(day.endsAt).getTime() - now)} left</h2>
          <p className="text-sm text-zinc-400">
            Until {timeText(day.endsAt)} · started by {day.startedByName || 'someone'}
          </p>
        </div>
        <div className={cn('rounded-xl px-3 py-2 text-sm font-semibold', done ? 'bg-emerald-500/20 text-emerald-200' : 'bg-white/10 text-zinc-100')}>
          {done ? <CircleCheck className="mr-1.5 inline size-4" /> : null}
          You’ve written to {mine.length} of at least {day.minPeople}
        </div>
      </div>
      <p className="flex items-start gap-2 rounded-xl bg-white/5 px-3 py-2.5 text-sm text-zinc-300">
        <EyeOff className="mt-0.5 size-4 shrink-0" />
        <span>
          Write to anyone you like — at least {day.minPeople} different people, one note each. Nobody but admin can ever see who wrote what to whom. People read the notes written to them after Black
          Day ends, with no name or time on them.
        </span>
      </p>
      <Composer day={day} mine={mine} />
      {mine.length > 0 && (
        <details className="group rounded-xl bg-white/5 px-3 py-2.5">
          <summary className="cursor-pointer text-sm font-semibold text-zinc-200">What you wrote ({mine.length})</summary>
          <ul className="mt-2 grid gap-2">
            {mine.map((m) => (
              <li key={m.to} className="rounded-lg bg-white/5 px-3 py-2">
                <p className="text-xs font-bold text-zinc-400">To {m.toName}</p>
                <p className="text-sm break-words whitespace-pre-line text-zinc-100">{m.text}</p>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

function Composer({ day, mine }: { day: BlackDay; mine: { to: string }[] }) {
  const { data: dir } = useFeedbackPeople()
  const people = dir?.people ?? []
  const needed = Math.max(1, day.minPeople - mine.length)
  const [entries, setEntries] = useState<{ to: string; text: string }[]>(() => Array.from({ length: needed }, () => ({ to: '', text: '' })))
  const give = useFeedbackMutation((list: { to: string; text: string }[]) => giveBlackDayFeedback(day._id, list))
  // A fresh set of pickers after each send.
  const [round, setRound] = useState(0)
  const taken = new Set(mine.map((m) => m.to))
  const open = people.filter((p) => p._id !== dir?.me && !taken.has(p._id))

  // Keep at least as many rows as are still needed.
  useEffect(() => {
    setEntries((rows) =>
      rows.length >= needed
        ? rows
        : [
            ...rows,
            ...Array.from({ length: needed - rows.length }, () => ({
              to: '',
              text: '',
            })),
          ]
    )
  }, [needed])

  if (!open.length) return <p className="text-sm text-zinc-400">You’ve written to everyone there is. Thank you.</p>

  const filled = entries.filter((e) => e.to && e.text.trim())
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (entries.some((x) => (x.to && !x.text.trim()) || (!x.to && x.text.trim()))) return toast.error('Pick the person and write the note for each one')
    if (filled.some((x) => x.text.trim().length < 5)) return toast.error('Write a little more — at least a few words each')
    if (filled.length < needed) return toast.error(`Write to at least ${needed} ${needed === 1 ? 'more person' : 'different people'}`)
    give.mutate(
      filled.map((x) => ({ to: x.to, text: x.text.trim() })),
      {
        onSuccess: (out) => {
          toast.success(out.given >= out.minPeople ? 'Sent anonymously — you’ve done your part' : 'Sent anonymously')
          setEntries([{ to: '', text: '' }])
          setRound((n) => n + 1)
        },
        onError: (err) => toast.error(errorText(err, 'Could not send')),
      }
    )
  }

  return (
    <form onSubmit={submit} className="grid gap-3">
      {entries.map((entry, n) => {
        const choices = open.filter((p) => p._id === entry.to || !entries.some((x, i) => i !== n && x.to === p._id))
        return (
          <div key={`${round}-${n}`} className="grid gap-2 rounded-xl bg-white/5 p-3">
            <div className="flex items-center gap-2">
              <Select value={entry.to} onValueChange={(v) => setEntries(entries.map((x, i) => (i === n ? { ...x, to: v } : x)))}>
                <SelectTrigger className="h-9 min-w-0 flex-1 border-white/15 bg-zinc-900 text-zinc-100 data-[placeholder]:text-zinc-400 sm:max-w-80" aria-label="Who is this note for">
                  <SelectValue placeholder="Who is this for?" />
                </SelectTrigger>
                <SelectContent>
                  {choices.map((p) => (
                    <SelectItem key={p._id} value={p._id}>
                      {p.name}
                      {p.designation ? <span className="text-xs text-muted-foreground"> · {p.designation}</span> : null}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {entries.length > needed && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-9 shrink-0 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
                  onClick={() => setEntries(entries.filter((_, i) => i !== n))}
                  aria-label="Remove this note"
                >
                  <X className="size-4" />
                </Button>
              )}
            </div>
            <Textarea
              value={entry.text}
              onChange={(e) => setEntries(entries.map((x, i) => (i === n ? { ...x, text: e.target.value } : x)))}
              rows={3}
              maxLength={2000}
              placeholder="Say it honestly and kindly — what they should keep doing, and what they should change."
              className="border-white/15 bg-zinc-900 text-zinc-100 placeholder:text-zinc-500"
              aria-label="Your note"
            />
          </div>
        )
      })}
      <div className="flex flex-wrap items-center gap-2">
        {entries.length < open.length && (
          <Button type="button" variant="ghost" size="sm" className="text-zinc-200 hover:bg-white/10 hover:text-white" onClick={() => setEntries([...entries, { to: '', text: '' }])}>
            <Plus className="size-3.5" />
            Another person
          </Button>
        )}
        <Button type="submit" className="ml-auto bg-white text-zinc-950 hover:bg-zinc-200" disabled={give.isPending}>
          <EyeOff className="size-4" />
          Send anonymously
        </Button>
      </div>
    </form>
  )
}

function NoBlackDayNow({ state }: { state: BlackDayState }) {
  const cancel = useFeedbackMutation((id: string) => cancelBlackDay(id))
  const up = state.upcoming
  return (
    <section className="grid gap-4 rounded-2xl border border-border bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-zinc-950 text-zinc-50">
          <Moon className="size-5" />
        </span>
        <div className="grid min-w-0 flex-1 gap-1">
          {up ? (
            <>
              <h2 className="text-lg font-bold">
                Black Day is on {dayText(up.startsAt)}, {timeText(up.startsAt)} – {timeText(up.endsAt)}
              </h2>
              <p className="text-sm text-muted-foreground">
                Set by {up.startedByName || 'someone'}. You’ll have two hours to give anonymous feedback to at least {up.minPeople} people.
              </p>
            </>
          ) : (
            <>
              <h2 className="text-lg font-bold">No Black Day on right now</h2>
              <p className="text-sm text-muted-foreground">
                {state.last ? `The last one was on ${dayText(state.last.startsAt)}. ` : ''}
                Once a month, for two hours, everyone gives anonymous feedback to at least {state.minPeople} people. You’ll get a notification when it starts.
              </p>
            </>
          )}
        </div>
        {up && state.can.start && (
          <Button
            variant="outline"
            size="sm"
            disabled={cancel.isPending}
            onClick={() => {
              if (!window.confirm('Call off this Black Day? Everyone is told.')) return
              cancel.mutate(up._id, {
                onSuccess: () => toast.success('Called off'),
                onError: (err) => toast.error(errorText(err, 'Could not call it off')),
              })
            }}
          >
            Call off
          </Button>
        )}
      </div>
      {state.can.start && !up && <StartBlackDay state={state} />}
    </section>
  )
}

function StartBlackDay({ state }: { state: BlackDayState }) {
  const [later, setLater] = useState(false)
  const [at, setAt] = useState('')
  const start = useFeedbackMutation((startsAt?: string) => startBlackDay(startsAt))
  const taken = state.thisMonth
  const go = (startsAt?: string) => {
    const msg = startsAt ? `Set Black Day for ${dayText(startsAt)}, ${timeText(startsAt)}? Everyone is told now.` : `Start Black Day now, for ${state.minutes / 60} hours? Everyone is told.`
    if (!window.confirm(msg)) return
    start.mutate(startsAt, {
      onSuccess: () => toast.success(startsAt ? 'Black Day set — everyone has been told' : 'Black Day has started — everyone has been told'),
      onError: (err) => toast.error(errorText(err, 'Could not start it')),
    })
  }
  return (
    <div className="grid gap-3 rounded-xl bg-secondary/40 p-4">
      <p className="text-sm">
        {taken
          ? `This month’s Black Day was on ${dayText(taken.startsAt)} — one a month. You can set next month’s.`
          : `You can start this month’s Black Day. It lasts ${state.minutes / 60} hours from when it starts.`}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {!taken && (
          <Button onClick={() => go()} disabled={start.isPending} className="bg-zinc-950 text-zinc-50 hover:bg-zinc-800">
            <Moon className="size-4" />
            Start Black Day now
          </Button>
        )}
        {!later ? (
          <Button variant="outline" onClick={() => setLater(true)}>
            <Clock className="size-4" />
            Set for later
          </Button>
        ) : (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (!at) return toast.error('Pick the day and time')
              go(new Date(at).toISOString())
            }}
          >
            <Label htmlFor="bd-at" className="sr-only">
              Starts at
            </Label>
            <Input id="bd-at" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className="h-9 w-auto" />
            <Button type="submit" size="sm" className="h-9" disabled={start.isPending}>
              Set
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-9" onClick={() => setLater(false)}>
              Cancel
            </Button>
          </form>
        )}
      </div>
    </div>
  )
}

function Received({ state }: { state: BlackDayState }) {
  return (
    <section className="grid gap-3">
      <h2 className="text-base font-bold">Written to you</h2>
      {state.received.length === 0 ? (
        <Card className="p-5 text-sm text-muted-foreground">Nothing yet. Notes written to you show here once a Black Day is over — never with a name.</Card>
      ) : (
        state.received.map((g) => (
          <div key={g.blackDay._id} className="grid gap-2">
            <p className="text-xs font-bold text-muted-foreground">
              Black Day · {dayText(g.blackDay.startsAt)} · {g.notes.length} note
              {g.notes.length === 1 ? '' : 's'}
            </p>
            <div className="grid gap-2 md:grid-cols-2">
              {g.notes.map((text, n) => (
                <Card key={n} className="flex gap-3 p-4">
                  <Quote className="size-4 shrink-0 text-muted-foreground/60" />
                  <p className="min-w-0 text-sm break-words whitespace-pre-line">{text}</p>
                </Card>
              ))}
            </div>
          </div>
        ))
      )}
    </section>
  )
}

function WhoHasGiven({ day }: { day: BlackDay }) {
  const { data } = useParticipation(day._id)
  if (!data) return null
  return (
    <section className="grid gap-3">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h2 className="text-base font-bold">Who has given — {day.status === 'live' ? 'today' : dayText(day.startsAt)}</h2>
        <span className="text-sm text-muted-foreground">
          {data.done} of {data.people.length} done · counts only, never what or to whom
        </span>
      </div>
      <Card className="grid gap-1 p-2 sm:grid-cols-2 lg:grid-cols-3">
        {data.people.map((p) => {
          const ok = p.given >= day.minPeople
          return (
            <div key={p._id} className="flex min-w-0 items-center gap-2 rounded-lg px-2.5 py-1.5">
              {ok ? <CircleCheck className="size-4 shrink-0 text-emerald-600" /> : <span className="size-4 shrink-0 rounded-full border-2 border-amber-500/60" />}
              <span className="min-w-0 flex-1 truncate text-sm">{p.name}</span>
              <span className={cn('shrink-0 text-xs font-semibold tabular-nums', ok ? 'text-emerald-700' : 'text-amber-700')}>
                {p.given}/{day.minPeople}
              </span>
            </div>
          )
        })}
      </Card>
    </section>
  )
}

function AllNotes({ day }: { day: BlackDay }) {
  const [show, setShow] = useState(false)
  const { data, isLoading } = useBlackDayNotes(show ? day._id : null)
  return (
    <section className="grid gap-3 rounded-2xl border border-dashed border-border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <ShieldCheck className="size-4 text-primary" />
        <h2 className="min-w-0 flex-1 text-sm font-bold">Who wrote what to whom — {dayText(day.startsAt)} (admin only)</h2>
        <Button size="sm" variant="outline" onClick={() => setShow(!show)}>
          {show ? 'Hide' : 'Show'}
        </Button>
      </div>
      {show &&
        (isLoading || !data ? (
          <Skeleton className="h-20 rounded-xl" />
        ) : data.notes.length === 0 ? (
          <p className="text-sm text-muted-foreground">No notes.</p>
        ) : (
          <ul className="grid gap-2">
            {data.notes.map((n, i) => (
              <li key={i} className="rounded-lg bg-secondary/40 px-3 py-2">
                <p className="text-xs font-bold text-muted-foreground">
                  {n.from} → {n.to} · {timeText(n.at)}
                </p>
                <p className="text-sm break-words whitespace-pre-line">{n.text}</p>
              </li>
            ))}
          </ul>
        ))}
    </section>
  )
}

function History({ state }: { state: BlackDayState }) {
  return (
    <section className="grid gap-3">
      <h2 className="text-base font-bold">Black Days so far</h2>
      <Card className="divide-y divide-border p-0">
        {state.history.map((d) => (
          <div key={d._id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
            <span className="w-36 shrink-0 font-semibold">{monthText(d.month)}</span>
            <span className="min-w-0 flex-1 text-muted-foreground">
              {dayText(d.startsAt)}, {timeText(d.startsAt)} – {timeText(d.endsAt)} · by {d.startedByName || 'someone'}
            </span>
            <span
              className={cn(
                'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold',
                d.status === 'live'
                  ? 'bg-red-500/15 text-red-700'
                  : d.status === 'upcoming'
                    ? 'bg-sky-500/15 text-sky-800'
                    : d.status === 'cancelled'
                      ? 'bg-muted text-muted-foreground line-through'
                      : 'bg-secondary text-secondary-foreground'
              )}
            >
              {d.status === 'live' ? 'On now' : d.status === 'upcoming' ? 'Coming' : d.status === 'cancelled' ? 'Called off' : `${d.givers} gave · ${d.notes} notes`}
            </span>
          </div>
        ))}
      </Card>
    </section>
  )
}

// ---- Testimonials -----------------------------------------------------------------------------

type Show = 'all' | 'for-me' | 'by-me'

function TestimonialsTab() {
  const { data, isLoading } = useTestimonials()
  const [show, setShow] = useState<Show>('all')
  const [person, setPerson] = useState('')
  const remove = useFeedbackMutation((id: string) => removeTestimonial(id))
  const all = useMemo(() => data?.testimonials ?? [], [data])
  const names = useMemo(() => {
    const m = new Map<string, string>()
    for (const t of all) {
      m.set(t.to, t.toName)
      m.set(t.from, t.fromName)
    }
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]))
  }, [all])
  if (isLoading || !data)
    return (
      <div className="grid gap-4">
        <Skeleton className="h-40 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
      </div>
    )
  const shown = all.filter((t) => {
    if (show === 'for-me' && t.to !== data.me) return false
    if (show === 'by-me' && t.from !== data.me) return false
    return !person || t.to === person || t.from === person
  })
  const done = data.given >= data.required
  return (
    <div className="grid gap-6">
      <section className="grid gap-4 rounded-2xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid gap-1">
            <h2 className="text-lg font-bold">Write a testimonial</h2>
            <p className="text-sm text-muted-foreground">
              Everyone gives at least {data.required} a month, with their name on them. You can write for the same person again. Only they, you, and the CEO, Team Leads and admin read it.
            </p>
          </div>
          <span className={cn('rounded-xl px-3 py-2 text-sm font-semibold', done ? 'bg-emerald-500/10 text-emerald-800' : 'bg-amber-500/10 text-amber-900')}>
            {done && <CircleCheck className="mr-1.5 inline size-4" />}
            {monthText(data.month)}: {data.given} of {data.required}
          </span>
        </div>
        <TestimonialForm />
      </section>

      {data.can.overview && <TestimonialOverviewCard />}

      <section className="grid gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-2 text-base font-bold">Testimonials</h2>
          {(
            [
              ['all', data.can.all ? 'Everyone' : 'All'],
              ['for-me', 'For me'],
              ['by-me', 'By me'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setShow(key)}
              className={cn(
                'rounded-full px-3 py-1.5 text-xs font-semibold transition-colors',
                show === key ? 'bg-primary text-primary-foreground' : 'bg-secondary/60 text-muted-foreground hover:text-foreground'
              )}
            >
              {label}
            </button>
          ))}
          {data.can.all && names.length > 0 && (
            <Select value={person || 'anyone'} onValueChange={(v) => setPerson(v === 'anyone' ? '' : v)}>
              <SelectTrigger className="h-8 w-auto max-w-56 min-w-36 text-xs sm:ml-auto" aria-label="Person">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="anyone">Anyone</SelectItem>
                {names.map(([id, name]) => (
                  <SelectItem key={id} value={id}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
        {shown.length === 0 ? (
          <Card className="flex flex-col items-center gap-2 p-10 text-center">
            <Quote className="size-8 text-muted-foreground/50" />
            <p className="text-sm text-muted-foreground">{all.length === 0 ? (data.can.all ? 'No testimonials yet.' : 'None for you or by you yet. Write one above.') : 'None match.'}</p>
          </Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {shown.map((t) => (
              <Card key={t._id} className="grid gap-2 p-4">
                <div className="flex min-w-0 items-start gap-2">
                  <p className="min-w-0 flex-1 text-xs text-muted-foreground">
                    <span className="font-bold text-foreground">{t.fromName}</span> for <span className="font-bold text-foreground">{t.toName}</span> ·{' '}
                    {new Date(t.createdAt).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </p>
                  {t.canRemove && (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="-mt-1 -mr-1 size-7 shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      disabled={remove.isPending}
                      onClick={() => {
                        if (!window.confirm('Take this testimonial down?')) return
                        remove.mutate(t._id, {
                          onSuccess: () => toast.success('Taken down'),
                          onError: (err) => toast.error(errorText(err, 'Could not take it down')),
                        })
                      }}
                      aria-label="Take it down"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                </div>
                <p className="text-sm break-words whitespace-pre-line">{t.text}</p>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

function TestimonialForm() {
  const { data: dir } = useFeedbackPeople()
  const [to, setTo] = useState('')
  // A fresh picker after each send.
  const [round, setRound] = useState(0)
  const [text, setText] = useState('')
  const give = useFeedbackMutation(({ to, text }: { to: string; text: string }) => giveTestimonial(to, text))
  const choices: FeedbackPerson[] = (dir?.people ?? []).filter((p) => p._id !== dir?.me)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!to) return toast.error('Pick who it’s for')
    if (text.trim().length < 5) return toast.error('Write a little more — at least a few words')
    give.mutate(
      { to, text: text.trim() },
      {
        onSuccess: (t) => {
          toast.success(`Sent to ${t.toName}`)
          setTo('')
          setText('')
          setRound((n) => n + 1)
        },
        onError: (err) => toast.error(errorText(err, 'Could not send')),
      }
    )
  }
  return (
    <form onSubmit={submit} className="grid gap-3">
      <Select key={round} value={to} onValueChange={setTo}>
        <SelectTrigger className="h-10 w-full sm:max-w-80" aria-label="Who is it for">
          <SelectValue placeholder="Who is it for?" />
        </SelectTrigger>
        <SelectContent>
          {choices.map((p) => (
            <SelectItem key={p._id} value={p._id}>
              {p.name}
              {p.designation ? <span className="text-xs text-muted-foreground"> · {p.designation}</span> : null}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        maxLength={2000}
        placeholder="What they did well, how they helped you, what working with them is like…"
        aria-label="Your testimonial"
      />
      <div className="flex justify-end">
        <Button type="submit" disabled={give.isPending}>
          Send with my name
        </Button>
      </div>
    </form>
  )
}

function TestimonialOverviewCard() {
  const [month, setMonth] = useState(istMonthKey)
  const { data } = useTestimonialOverview(month, true)
  return (
    <section className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Users className="size-4 text-primary" />
        <h2 className="text-base font-bold">Who has given their {data?.required ?? 2}</h2>
        {data && (
          <span className="text-sm text-muted-foreground">
            {data.done} of {data.people.length} done
          </span>
        )}
        <Input type="month" value={month} max={istMonthKey()} onChange={(e) => e.target.value && setMonth(e.target.value)} className="h-8 w-auto text-xs sm:ml-auto" aria-label="Month" />
      </div>
      {data && (
        <Card className="grid gap-1 p-2 sm:grid-cols-2 lg:grid-cols-3">
          {data.people.map((p) => {
            const ok = p.given >= data.required
            return (
              <div key={p._id} className="flex min-w-0 items-center gap-2 rounded-lg px-2.5 py-1.5">
                {ok ? <CircleCheck className="size-4 shrink-0 text-emerald-600" /> : <span className="size-4 shrink-0 rounded-full border-2 border-amber-500/60" />}
                <span className="min-w-0 flex-1 truncate text-sm">{p.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums" title={`Gave ${p.given}, got ${p.received}`}>
                  <span className={cn('font-semibold', ok ? 'text-emerald-700' : 'text-amber-700')}>
                    {p.given}/{data.required}
                  </span>{' '}
                  · got {p.received}
                </span>
              </div>
            )
          })}
        </Card>
      )}
    </section>
  )
}
