import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Check, ChevronLeft, ChevronRight, Download, ExternalLink, MapPin, Undo2, Video } from 'lucide-react'
import { answerMom, ask, changePassword, getAsks, getCalendar, getInvoices, getMeetings, getNeeds, getShoots, getWork, invoicePdf, markNeed, tickStarted, type Me, type Meeting } from '@/lib/api'
import { errorText, getName, setName, setToken, signOut } from '@/lib/portal'
import { Empty, Loading, Modal, Pill, Section, cn, dayKey, fmtDate, fmtDay, fmtTime, fmtWhen, rupees, useWho } from '@/components/ui'

const TZ = 'Asia/Kolkata'
const Title = ({ children, sub }: { children: string; sub?: string }) => (
  <div>
    <h1 className="text-2xl font-black sm:text-3xl">{children}</h1>
    {sub && <p className="text-sm text-muted">{sub}</p>}
  </div>
)

// ---- calendar -----------------------------------------------------------------------------------
const monthOf = (d: Date) => dayKey(d).slice(0, 7)
const shiftMonth = (key: string, n: number) => {
  const [y, m] = key.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}
export function CalendarPage() {
  const [month, setMonth] = useState(() => monthOf(new Date()))
  const from = new Date(`${month}-01T00:00:00+05:30`)
  const to = new Date(`${shiftMonth(month, 1)}-01T00:00:00+05:30`)
  const { data, isLoading } = useQuery({ queryKey: ['calendar', month], queryFn: () => getCalendar(from.toISOString(), new Date(to.getTime() - 1).toISOString()) })
  const days = new Map<string, NonNullable<typeof data>>()
  for (const p of data || []) if (p.postAt) days.set(dayKey(new Date(p.postAt)), [...(days.get(dayKey(new Date(p.postAt))) || []), p])
  const today = dayKey(new Date())
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Title sub="What goes out when — and what has gone out.">Calendar</Title>
        <div className="flex items-center gap-1">
          <button type="button" className="btn btn-ghost h-9 px-2" onClick={() => setMonth((m) => shiftMonth(m, -1))} aria-label="Month before">
            <ChevronLeft className="size-4" />
          </button>
          <span className="min-w-32 text-center font-bold">{from.toLocaleDateString('en-IN', { timeZone: TZ, month: 'long', year: 'numeric' })}</span>
          <button type="button" className="btn btn-ghost h-9 px-2" onClick={() => setMonth((m) => shiftMonth(m, 1))} aria-label="Month after">
            <ChevronRight className="size-4" />
          </button>
        </div>
      </div>
      {isLoading ? (
        <Loading />
      ) : !days.size ? (
        <Empty>Nothing planned for this month yet.</Empty>
      ) : (
        <div className="grid gap-3">
          {[...days.entries()]
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([k, list]) => (
              <section key={k} className={cn('card grid gap-2 p-4', k === today && 'ring-2 ring-brand')}>
                <h2 className="font-extrabold">{new Date(`${k}T12:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' })}</h2>
                {list.map((p) => (
                  <div key={p._id} className="flex flex-wrap items-start gap-3 border-t border-line pt-2 first-of-type:border-0 first-of-type:pt-0">
                    <span className="w-16 shrink-0 text-sm font-bold">{p.postAt ? fmtTime(p.postAt) : ''}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{p.label}</span>
                        <Pill>{p.state}</Pill>
                        {p.platforms.length > 0 && <span className="text-xs text-muted">{p.platforms.map((x) => x[0].toUpperCase() + x.slice(1)).join(' + ')}</span>}
                      </div>
                      {p.caption && <p className="mt-1 text-sm whitespace-pre-wrap">{p.caption}</p>}
                      {p.hashtags && <p className="mt-0.5 text-sm text-brand">{p.hashtags}</p>}
                    </div>
                    {p.postedLink && (
                      <a href={p.postedLink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-bold text-brand">
                        View <ExternalLink className="size-3.5" />
                      </a>
                    )}
                  </div>
                ))}
              </section>
            ))}
        </div>
      )}
    </>
  )
}

// ---- meetings and their notes --------------------------------------------------------------------
function Answer({ m }: { m: Meeting }) {
  const qc = useQueryClient()
  const who = useWho()
  const [differ, setDiffer] = useState(false)
  const [note, setNote] = useState('')
  const send = useMutation({ mutationFn: ({ agreed, name }: { agreed: boolean; name: string }) => answerMom(m._id, { agreed, name, note: note.trim() || undefined }), onSuccess: () => qc.invalidateQueries() })
  const go = (agreed: boolean) =>
    who((name) =>
      send
        .mutateAsync({ agreed, name })
        .then(() => {
          toast.success(agreed ? 'Thank you — noted' : 'Sent — we’ll be in touch')
          setDiffer(false)
        })
        .catch((e) => toast.error(errorText(e, 'Could not send that')))
    )
  if (m.mom?.ack)
    return (
      <p className={cn('rounded-[calc(var(--radius)*0.6)] px-3 py-2 text-sm', m.mom.ack.agreed ? 'bg-emerald-500/10' : 'bg-amber-500/12')}>
        {m.mom.ack.agreed ? `Agreed by ${m.mom.ack.name}` : `${m.mom.ack.name} said: “${m.mom.ack.note}”`} · {fmtDay(m.mom.ack.at)}
      </p>
    )
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-brand" onClick={() => go(true)} disabled={send.isPending}>
          <Check className="size-4" /> All agreed
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setDiffer((v) => !v)}>
          I see it differently
        </button>
      </div>
      {differ && (
        <div className="grid gap-2">
          <textarea className="field" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What is different?" maxLength={2000} />
          <button type="button" className="btn btn-brand justify-self-start" onClick={() => go(false)} disabled={!note.trim() || send.isPending}>
            Send
          </button>
        </div>
      )}
    </div>
  )
}

export function MeetingsPage() {
  const { data, isLoading } = useQuery({ queryKey: ['meetings'], queryFn: getMeetings })
  const [open, setOpen] = useState<string | null>(null)
  const ahead = (data || []).filter((m) => m.upcoming).reverse()
  const held = (data || []).filter((m) => !m.upcoming)
  const firstNotes = held.find((m) => m.mom)?._id
  return (
    <>
      <Title sub="Every meeting, what was said and agreed, and what each side is doing about it.">Meetings</Title>
      {isLoading ? (
        <Loading />
      ) : !data?.length ? (
        <Empty>No meetings yet.</Empty>
      ) : (
        <>
          {ahead.length > 0 && (
            <Section title="Coming up">
              {ahead.map((m) => (
                <div key={m._id} className="card flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{m.title}</p>
                    <p className="text-sm text-muted">
                      {fmtWhen(m.scheduledAt)} · {m.durationMin} min
                    </p>
                  </div>
                  {m.meetingLink ? (
                    <a href={m.meetingLink} target="_blank" rel="noreferrer" className="btn btn-brand">
                      <Video className="size-4" /> Join
                    </a>
                  ) : m.location ? (
                    <span className="inline-flex items-center gap-1 text-sm text-muted">
                      <MapPin className="size-4" /> {m.location}
                    </span>
                  ) : null}
                </div>
              ))}
            </Section>
          )}
          <Section title="Held">
            {held.map((m) => {
              const shown = open ? open === m._id : m._id === firstNotes
              return (
                <article key={m._id} className="card grid gap-3 p-4">
                  <button type="button" className="flex flex-wrap items-center gap-2 text-left" onClick={() => setOpen(shown ? '' : m._id)}>
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold">{m.title}</span>
                      <span className="block text-sm text-muted">{fmtDate(m.scheduledAt)}</span>
                    </span>
                    {m.mom ? <Pill>{m.mom.ack ? (m.mom.ack.agreed ? 'Done' : 'Still open') : 'To do'}</Pill> : <span className="text-xs text-muted">Notes coming</span>}
                  </button>
                  {shown && m.mom && (
                    <div className="grid gap-4 border-t border-line pt-3">
                      {m.mom.summary && <p className="leading-relaxed whitespace-pre-wrap">{m.mom.summary}</p>}
                      {m.mom.decisions.length > 0 && (
                        <div>
                          <h3 className="eyebrow mb-1">Agreed</h3>
                          <ul className="grid list-disc gap-1 pl-5">
                            {m.mom.decisions.map((d, i) => (
                              <li key={i}>{d}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {m.mom.points.length > 0 && (
                        <div>
                          <h3 className="eyebrow mb-2">Who does what</h3>
                          <ul className="grid gap-2">
                            {m.mom.points.map((p) => (
                              <li key={p._id} className="flex flex-wrap items-center gap-2 text-sm">
                                <span className={cn('rounded px-1.5 text-[10px] font-extrabold uppercase', p.yours ? 'bg-accent text-accent-ink' : 'bg-brand text-brand-ink')}>{p.yours ? 'You' : 'Us'}</span>
                                <span className="min-w-0 flex-1">{p.text}</span>
                                <Pill>{p.state}</Pill>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {m.mom.carried.length > 0 && (
                        <div>
                          <h3 className="eyebrow mb-1">Gone over from before</h3>
                          <ul className="grid gap-1 text-sm">
                            {m.mom.carried.map((c, i) => (
                              <li key={i}>
                                {c.text} — <span className="text-muted">{c.state.toLowerCase()}{c.note ? `, ${c.note}` : ''}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <p className="text-xs text-muted">
                        {[m.mom.ourPeople.join(', '), m.mom.yourPeople.join(', ')].filter(Boolean).join(' · ')}
                      </p>
                      <Answer m={m} />
                    </div>
                  )}
                </article>
              )
            })}
          </Section>
        </>
      )}
    </>
  )
}

// ---- what we need from them -----------------------------------------------------------------------
export function TodoPage() {
  const qc = useQueryClient()
  const who = useWho()
  const { data, isLoading } = useQuery({ queryKey: ['needs'], queryFn: getNeeds })
  const mark = useMutation({ mutationFn: ({ id, done, name }: { id: string; done: boolean; name: string }) => markNeed(id, { done, name }), onSuccess: () => qc.invalidateQueries() })
  const tick = useMutation({ mutationFn: ({ id, done, name }: { id: string; done: boolean; name: string }) => tickStarted(id, { done, name }), onSuccess: () => qc.invalidateQueries() })
  const open = (data?.points || []).filter((n) => !n.done)
  const done = (data?.points || []).filter((n) => n.done)
  const started = data?.gettingStarted || []
  const startedLeft = started.filter((s) => !s.done).length
  const step = (id: string, d: boolean) =>
    who((name) =>
      tick
        .mutateAsync({ id, done: d, name })
        .then(() => toast.success(d ? 'Thanks — we’ve been told' : 'Opened again'))
        .catch((e) => toast.error(errorText(e, 'Could not do that')))
    )
  const act = (id: string, d: boolean) =>
    who((name) =>
      mark
        .mutateAsync({ id, done: d, name })
        .then(() => toast.success(d ? 'Thanks — we’ve been told' : 'Opened again'))
        .catch((e) => toast.error(errorText(e, 'Could not do that')))
    )
  return (
    <>
      <Title sub="What you said you’d send or do, from our meetings.">To do</Title>
      {isLoading ? (
        <Loading />
      ) : (
        <>
          {started.length > 0 && (
            <Section title={startedLeft ? `Getting started · ${startedLeft} to do` : 'Getting started · all done'}>
              <div className="card divide-y divide-line">
                {started.map((s) => (
                  <div key={s._id} className="flex flex-wrap items-center gap-3 p-4" data-started={s._id}>
                    <span className={cn('grid size-6 shrink-0 place-items-center rounded-full', s.done ? 'bg-emerald-500/15 text-emerald-700' : 'bg-ink/8 text-muted')}>{s.done ? <Check className="size-3.5" /> : null}</span>
                    <div className="min-w-0 flex-1">
                      <p className={cn('font-semibold', s.done && 'text-muted')}>{s.text}</p>
                      {s.done && <p className="text-xs text-muted">{s.byItself ? 'Done — we can see it' : `Done${s.doneByName ? ` by ${s.doneByName}` : ''}${s.doneAt ? `, ${fmtDay(s.doneAt)}` : ''}`}</p>}
                    </div>
                    {!s.done ? (
                      <button type="button" className="btn btn-brand h-9" onClick={() => step(s._id, true)}>
                        <Check className="size-4" /> Done
                      </button>
                    ) : (
                      !s.byItself && (
                        <button type="button" className="btn btn-ghost h-9" onClick={() => step(s._id, false)}>
                          <Undo2 className="size-4" /> Not yet
                        </button>
                      )
                    )}
                  </div>
                ))}
              </div>
            </Section>
          )}
          <Section title={`Open · ${open.length}`}>
            {!open.length ? (
              <Empty>Nothing to do — thank you!</Empty>
            ) : (
              open.map((n) => (
                <div key={n._id} className="card flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{n.text}</p>
                    <p className="text-xs text-muted">
                      {n.who ? `${n.who} · ` : ''}
                      {n.meeting ? `from ${n.meeting.title}, ${fmtDay(n.meeting.scheduledAt)}` : ''}
                      {n.dueAt ? ` · by ${fmtDay(n.dueAt)}` : ''}
                    </p>
                  </div>
                  <button type="button" className="btn btn-brand" onClick={() => act(n._id, true)}>
                    <Check className="size-4" /> Done
                  </button>
                </div>
              ))
            )}
          </Section>
          {done.length > 0 && (
            <Section title="Done">
              {done.map((n) => (
                <div key={n._id} className="card flex flex-wrap items-center gap-3 p-4 opacity-75">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold line-through">{n.text}</p>
                    <p className="text-xs text-muted">
                      {n.doneBy ? `${n.doneBy} · ` : ''}
                      {fmtDay(n.doneAt)}
                    </p>
                  </div>
                  <button type="button" className="btn btn-ghost h-9" onClick={() => act(n._id, false)}>
                    <Undo2 className="size-4" /> Not yet
                  </button>
                </div>
              ))}
            </Section>
          )}
        </>
      )}
    </>
  )
}

// ---- asking us for something ---------------------------------------------------------------------
export function RequestsPage() {
  const qc = useQueryClient()
  const who = useWho()
  const { data, isLoading } = useQuery({ queryKey: ['asks'], queryFn: getAsks })
  const [text, setText] = useState('')
  const [details, setDetails] = useState('')
  const send = useMutation({ mutationFn: (name: string) => ask({ text: text.trim(), details: details.trim() || undefined, name }), onSuccess: () => qc.invalidateQueries() })
  return (
    <>
      <Title sub="Need something outside our meetings? Ask here — it goes straight to your team, and you can see where it is.">Ask us</Title>
      <form
        className="card grid gap-3 p-4"
        onSubmit={(e) => {
          e.preventDefault()
          who((name) =>
            send
              .mutateAsync(name)
              .then(() => {
                toast.success('Sent to your team')
                setText('')
                setDetails('')
              })
              .catch((err) => toast.error(errorText(err, 'Could not send it')))
          )
        }}
      >
        <input className="field" value={text} onChange={(e) => setText(e.target.value)} placeholder="What do you need?" maxLength={300} />
        <textarea className="field" rows={3} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Anything else we should know (optional)" maxLength={5000} />
        <button type="submit" className="btn btn-brand justify-self-start" disabled={!text.trim() || send.isPending}>
          Send
        </button>
      </form>
      <Section title="What you’ve asked">
        {isLoading ? (
          <Loading />
        ) : !data?.length ? (
          <Empty>Nothing asked yet.</Empty>
        ) : (
          data.map((r) => (
            <div key={r._id} className="card flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{r.text}</p>
                <p className="text-xs text-muted">
                  {r.by ? `${r.by} · ` : ''}
                  {fmtDay(r.at)}
                  {r.doneAt ? ` · done ${fmtDay(r.doneAt)}` : ''}
                </p>
              </div>
              <Pill>{r.state}</Pill>
            </div>
          ))
        )}
      </Section>
    </>
  )
}

// ---- the work, shoots, invoices ---------------------------------------------------------------------
export function WorkPage() {
  const { data, isLoading } = useQuery({ queryKey: ['work'], queryFn: getWork })
  return (
    <>
      <Title sub="Everything that has gone out for you, month by month.">Our work</Title>
      {isLoading ? (
        <Loading />
      ) : !data?.length ? (
        <Empty>Your posts will show here as they go out.</Empty>
      ) : (
        data.map((m) => (
          <Section key={m.key} title={`${m.label} · ${m.posts.length}`}>
            <ul className="grid gap-2 sm:grid-cols-2">
              {m.posts.map((p) => (
                <li key={p._id} className="card flex items-center gap-3 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{p.label}</p>
                    <p className="text-xs text-muted">{p.postedAt ? fmtDay(p.postedAt) : ''}</p>
                  </div>
                  {p.postedLink && (
                    <a href={p.postedLink} target="_blank" rel="noreferrer" className="btn btn-ghost h-9">
                      View <ExternalLink className="size-3.5" />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        ))
      )}
    </>
  )
}

const clock = (min: number) => `${((Math.floor(min / 60) + 11) % 12) + 1}:${String(min % 60).padStart(2, '0')} ${min < 720 ? 'am' : 'pm'}`
export function ShootsPage() {
  const { data, isLoading } = useQuery({ queryKey: ['shoots'], queryFn: getShoots })
  return (
    <>
      <Title sub="When we shoot for you.">Shoots</Title>
      {isLoading ? (
        <Loading />
      ) : !data?.length ? (
        <Empty>No shoots yet.</Empty>
      ) : (
        data.map((s) => (
          <div key={s._id} className="card flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <p className="font-bold">{new Date(`${s.day}T12:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' })}</p>
              <p className="text-sm text-muted">
                {clock(s.startMin)} – {clock(s.endMin)}
                {s.location ? ` · ${s.location}` : ''} · {s.reels} reel{s.reels === 1 ? '' : 's'}
              </p>
            </div>
            <Pill>{s.status === 'done' ? 'Done' : 'Planned'}</Pill>
          </div>
        ))
      )}
    </>
  )
}

export function InvoicesPage() {
  const { data, isLoading } = useQuery({ queryKey: ['invoices'], queryFn: getInvoices })
  const download = async (id: string, number: string) => {
    try {
      const blob = await invoicePdf(id)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${number}.pdf`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
    } catch (e) {
      toast.error(errorText(e, 'Could not download it'))
    }
  }
  return (
    <>
      <Title sub="Your invoices and what is due.">Invoices</Title>
      {isLoading ? (
        <Loading />
      ) : !data?.length ? (
        <Empty>No invoices yet.</Empty>
      ) : (
        data.map((i) => (
          <div key={i._id} className="card flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <p className="font-bold">{i.month}</p>
              <p className="text-sm text-muted">
                {i.number} · {rupees(i.amount)}
                {i.paidAt ? ` · paid ${fmtDay(i.paidAt)}` : ''}
              </p>
            </div>
            <Pill>{i.status}</Pill>
            <button type="button" className="btn btn-ghost h-9" onClick={() => download(i._id, i.number)}>
              <Download className="size-4" /> PDF
            </button>
          </div>
        ))
      )}
    </>
  )
}

// ---- account ---------------------------------------------------------------------------------------
export function AccountPage({ me }: { me: Me }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [name, setNameState] = useState(getName())
  const [confirm, setConfirm] = useState(false)
  const change = useMutation({ mutationFn: () => changePassword(current, next) })
  return (
    <>
      <Title sub={`The login ${me.client.name} shares.`}>Account</Title>
      <Section title="On this device">
        <form
          className="card flex flex-wrap items-end gap-2 p-4"
          onSubmit={(e) => {
            e.preventDefault()
            setName(name)
            toast.success(name.trim() ? `This device is ${name.trim()}’s` : 'Cleared')
          }}
        >
          <label className="grid min-w-[12rem] flex-1 gap-1 text-sm font-semibold">
            Who uses it
            <input className="field" value={name} onChange={(e) => setNameState(e.target.value)} placeholder="Your name" maxLength={80} />
          </label>
          <button type="submit" className="btn btn-ghost">
            Save
          </button>
        </form>
      </Section>
      <Section title="Password">
        <form
          className="card grid gap-3 p-4"
          onSubmit={(e) => {
            e.preventDefault()
            change
              .mutateAsync()
              .then((r) => {
                setToken(r.token)
                setCurrent('')
                setNext('')
                toast.success('Password changed — everyone else signs in again with the new one')
              })
              .catch((err) => toast.error(errorText(err, 'Could not change it')))
          }}
        >
          <input className="field" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} placeholder="Current password" autoComplete="current-password" />
          <input className="field" type="password" value={next} onChange={(e) => setNext(e.target.value)} placeholder="New password (8 or more characters)" autoComplete="new-password" />
          <button type="submit" className="btn btn-brand justify-self-start" disabled={!current || next.length < 8 || change.isPending || me.view}>
            Change password
          </button>
        </form>
      </Section>
      <button type="button" className="btn btn-ghost justify-self-start" onClick={() => setConfirm(true)}>
        Sign out
      </button>
      <Modal open={confirm} onOpenChange={setConfirm} title="Sign out of this device?">
        <div className="flex gap-2">
          <button type="button" className="btn btn-ghost" onClick={() => setConfirm(false)}>
            Stay
          </button>
          <button
            type="button"
            className="btn btn-brand"
            onClick={() => {
              signOut()
              window.location.assign(`/login${window.location.search}`)
            }}
          >
            Sign out
          </button>
        </div>
      </Modal>
    </>
  )
}
