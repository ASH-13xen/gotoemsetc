import { useState } from 'react'
import { toast } from 'sonner'
import { CalendarClock, ExternalLink, History, Loader2, Mail, Pencil, Phone, Plus, Star, Trash2 } from 'lucide-react'
import { errorMessage, updateClient, type ClientFile, type Contact } from '@/api/hub.api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useClientOptions, useHubMutation } from '@/hooks/useHub'
import { cn } from '@/lib/utils'
import { Card, HostLink, TicketChip, fmtDate, fmtDay, fmtWhen, relDay } from '../bits'
import { PointList, rowsOf } from '../PointList'
import { PersonSelect } from '../TicketFields'

// ---- this month ----------------------------------------------------------------------------------
function MonthCard({ f }: { f: ClientFile }) {
  const m = f.month
  return (
    <Card
      title={m ? `${m.label} · ${m.posted} of ${m.promised} posted` : 'This month'}
      action={
        <HostLink to={`/tasks/clients/${f.client._id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
          Plan in Task Management <ExternalLink className="size-3" />
        </HostLink>
      }
    >
      {!m ? (
        <p className="text-sm text-muted-foreground">No plan for this month yet. It's made in Task Management → Clients, and its reels, posts and stories show here as they are made and posted.</p>
      ) : (
        <ul className="grid gap-3">
          {m.types.map((t) => {
            const of = Math.max(t.promised, t.made, 1)
            const seg = (n: number) => `${(n / of) * 100}%`
            return (
              <li key={t.key} className="grid gap-1">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="font-bold">{t.label}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    <b className="text-foreground">{t.posted}</b> posted · {t.inProgress} in progress · {t.toStart} to start · {t.promised} promised
                    {t.made > t.promised ? ` (+${t.made - t.promised} extra)` : ''}
                  </span>
                </div>
                <div className="flex h-2.5 overflow-hidden rounded-full bg-secondary" title={`${t.posted} posted, ${t.inProgress} in progress, ${t.toStart} to start, of ${t.promised}`}>
                  <span className="h-full bg-emerald-500" style={{ width: seg(t.posted) }} />
                  <span className="h-full bg-primary/70" style={{ width: seg(t.inProgress) }} />
                  <span className="h-full bg-foreground/15" style={{ width: seg(t.toStart) }} />
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

// ---- posts coming up and just posted ------------------------------------------------------------
function PostsCard({ f }: { f: ClientFile }) {
  if (!f.upcoming.length && !f.recent.length) return null
  return (
    <Card title="Posts">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <h3 className="mb-1.5 text-xs font-bold text-muted-foreground">Going out next</h3>
          {f.upcoming.length ? (
            <ul className="grid gap-1.5">
              {f.upcoming.map((t) => (
                <li key={t._id} className="flex items-center gap-2 text-sm">
                  <span className="w-16 shrink-0 text-xs font-bold text-primary">{fmtDay(t.scheduledFor)}</span>
                  <TicketChip t={t} compact />
                  <span className="min-w-0 truncate">{t.title}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing scheduled yet.</p>
          )}
        </div>
        <div>
          <h3 className="mb-1.5 text-xs font-bold text-muted-foreground">Recently posted</h3>
          {f.recent.length ? (
            <ul className="grid gap-1.5">
              {f.recent.map((t) => (
                <li key={t._id} className="flex items-center gap-2 text-sm">
                  <span className="w-16 shrink-0 text-xs text-muted-foreground">{fmtDay(t.completedAt)}</span>
                  <span className="min-w-0 flex-1 truncate">{t.title}</span>
                  {t.postedLink && (
                    <a href={t.postedLink} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-primary hover:underline">
                      View <ExternalLink className="size-3" />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing posted yet.</p>
          )}
        </div>
      </div>
    </Card>
  )
}

// ---- meetings -----------------------------------------------------------------------------------
function MeetingsCard({ f, onBook, onOpen }: { f: ClientFile; onBook: () => void; onOpen: () => void }) {
  const { next, last, momDue } = f.meetings
  return (
    <Card title="Meetings" action={<Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={onBook}><Plus className="size-3.5" />Book</Button>}>
      <div className="grid gap-2.5 text-sm">
        {momDue > 0 && (
          <button type="button" onClick={onOpen} className="rounded-xl bg-amber-500/12 px-3 py-2 text-left text-[13px] font-semibold text-amber-900 hover:bg-amber-500/20">
            {momDue} MOM{momDue === 1 ? '' : 's'} still to write →
          </button>
        )}
        <div className="flex items-start gap-2">
          <CalendarClock className="mt-0.5 size-4 shrink-0 text-primary" />
          {next ? (
            <div>
              <p className="font-semibold">{next.title || 'Next meeting'}</p>
              <p className="text-xs text-muted-foreground">
                {fmtWhen(next.scheduledAt)} · {relDay(next.scheduledAt)}
              </p>
            </div>
          ) : (
            <p className="text-muted-foreground">No meeting booked.</p>
          )}
        </div>
        {last && (
          <p className="text-xs text-muted-foreground">
            Last: {last.title || 'meeting'} on {fmtDate(last.scheduledAt)} · {last.momWritten ? 'MOM written' : 'no MOM'}
          </p>
        )}
      </div>
    </Card>
  )
}

// ---- our team -------------------------------------------------------------------------------------
function TeamCard({ f }: { f: ClientFile }) {
  const options = useClientOptions(f.client._id)
  const [history, setHistory] = useState(false)
  const save = useHubMutation((patch: Parameters<typeof updateClient>[1]) => updateClient(f.client._id, patch))
  const run = (patch: Parameters<typeof updateClient>[1], msg: string) => save.mutateAsync(patch).then(() => toast.success(msg)).catch((err) => toast.error(errorMessage(err, 'Could not save it')))
  return (
    <Card title="Our team">
      <div className="grid gap-3 text-sm">
        <div className="grid gap-1">
          <span className="text-xs font-semibold text-muted-foreground">Team</span>
          {f.can.setTeam ? (
            <select value={f.team?.source === 'client' ? f.team._id : ''} onChange={(e) => run({ orgTeam: e.target.value || null }, 'Team saved')} className="h-9 rounded-lg border border-border bg-background px-2 text-sm">
              <option value="">{f.team ? `From the month plan: ${f.team.title}` : 'No team — choose one'}</option>
              {(options.data?.teams || []).map((t) => (
                <option key={t._id} value={t._id}>
                  {t.title}
                </option>
              ))}
            </select>
          ) : (
            <p className="font-semibold">{f.team?.title || 'No team yet'}</p>
          )}
        </div>
        <div className="grid gap-1">
          <span className="text-xs font-semibold text-muted-foreground">Point of contact {f.pointOfContact && !f.pointOfContact.set ? '(the month plan’s Content Manager)' : ''}</span>
          <PersonSelect people={options.data?.people || []} value={f.pointOfContact?.set ? f.pointOfContact._id : ''} onChange={(id) => run({ pointOfContact: id }, 'Point of contact saved')} placeholder={f.pointOfContact?.name || 'Choose someone'} />
        </div>
        {f.people.length > 0 && (
          <dl className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5">
            {f.people.map((p) => (
              <div key={p.role} className="contents">
                <dt className="text-xs leading-5 text-muted-foreground">{p.label}</dt>
                <dd className="text-[13px] leading-5 font-medium break-words">{p.people.map((x) => x.name).join(', ')}</dd>
              </div>
            ))}
          </dl>
        )}
        {(f.teamHistory.length > 0 || f.months.length > 1) && (
          <div>
            <button type="button" onClick={() => setHistory((v) => !v)} className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground">
              <History className="size-3.5" /> {history ? 'Hide' : 'Who looked after them before'}
            </button>
            {history && (
              <ul className="mt-2 grid gap-1.5 border-l-2 border-border pl-3 text-xs">
                {f.teamHistory.map((h, i) => (
                  <li key={`t${i}`}>
                    <b>{h.team}</b> from {fmtDate(h.startedAt)}
                    {h.endedAt ? ` to ${fmtDate(h.endedAt)}` : ' (now)'}
                    {h.by ? <span className="text-muted-foreground"> · set by {h.by}</span> : null}
                  </li>
                ))}
                {f.months.map((m) => (
                  <li key={m.key}>
                    <b>{m.label}</b>: {m.team || 'no team'}
                    {m.people.length ? <span className="text-muted-foreground"> — {m.people.map((p) => `${p.label} ${p.names.join(', ')}`).join('; ')}</span> : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Card>
  )
}

// ---- their people -------------------------------------------------------------------------------
function ContactsCard({ f }: { f: ClientFile }) {
  const [editing, setEditing] = useState(false)
  const [list, setList] = useState<Contact[]>(f.client.contacts)
  const save = useHubMutation(() => updateClient(f.client._id, { contacts: list.filter((c) => c.name.trim()) }))
  const set = (i: number, patch: Partial<Contact>) => setList((l) => l.map((c, j) => (j === i ? { ...c, ...patch } : patch.isPrimary ? { ...c, isPrimary: false } : c)))
  return (
    <Card
      title="Their people"
      action={
        !editing && (
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => (setList(f.client.contacts), setEditing(true))}>
            <Pencil className="size-3.5" /> Edit
          </Button>
        )
      }
    >
      {!editing ? (
        f.client.contacts.length ? (
          <ul className="grid gap-2.5">
            {f.client.contacts.map((c) => (
              <li key={c._id || c.name} className="text-sm">
                <p className="flex items-center gap-1.5 font-semibold">
                  {c.name}
                  {c.isPrimary && <Star className="size-3 fill-amber-400 text-amber-400" aria-label="Main contact" />}
                  {c.role && <span className="text-xs font-normal text-muted-foreground">· {c.role}</span>}
                </p>
                <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                  {c.phone && (
                    <a href={`tel:${c.phone}`} className="inline-flex items-center gap-1 hover:text-foreground">
                      <Phone className="size-3" /> {c.phone}
                    </a>
                  )}
                  {c.email && (
                    <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1 hover:text-foreground">
                      <Mail className="size-3" /> {c.email}
                    </a>
                  )}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No contacts yet — add who we deal with.</p>
        )
      ) : (
        <div className="grid gap-2.5">
          {list.map((c, i) => (
            <div key={c._id || i} className="grid gap-1.5 rounded-xl border border-border p-2.5">
              <div className="flex gap-1.5">
                <Input value={c.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="Name" className="h-8" />
                <button type="button" onClick={() => set(i, { isPrimary: true })} title="Main contact" className={cn('rounded-md p-1.5', c.isPrimary ? 'text-amber-500' : 'text-muted-foreground hover:text-amber-500')}>
                  <Star className={cn('size-4', c.isPrimary && 'fill-amber-400')} />
                </button>
                <button type="button" onClick={() => setList((l) => l.filter((_, j) => j !== i))} aria-label="Remove" className="rounded-md p-1.5 text-muted-foreground hover:bg-secondary">
                  <Trash2 className="size-3.5" />
                </button>
              </div>
              <Input value={c.role} onChange={(e) => set(i, { role: e.target.value })} placeholder="Role (Owner, Marketing…)" className="h-8" />
              <div className="flex gap-1.5">
                <Input value={c.phone} onChange={(e) => set(i, { phone: e.target.value })} placeholder="Phone" className="h-8" />
                <Input value={c.email} onChange={(e) => set(i, { email: e.target.value })} placeholder="Email" className="h-8" />
              </div>
            </div>
          ))}
          <button type="button" onClick={() => setList((l) => [...l, { name: '', role: '', email: '', phone: '', isPrimary: !l.length }])} className="inline-flex w-fit items-center gap-1 text-xs font-bold text-primary hover:underline">
            <Plus className="size-3.5" /> Add a person
          </button>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={save.isPending}
              onClick={() =>
                save
                  .mutateAsync(undefined)
                  .then(() => {
                    toast.success('Contacts saved')
                    setEditing(false)
                  })
                  .catch((err) => toast.error(errorMessage(err, 'Could not save them')))
              }
            >
              {save.isPending && <Loader2 className="size-4 animate-spin" />}
              Save
            </Button>
          </div>
        </div>
      )}
    </Card>
  )
}

// ---- the brand ----------------------------------------------------------------------------------
const ABOUT: { key: 'aboutBrand' | 'aboutClient' | 'expectations'; label: string; hint: string }[] = [
  { key: 'aboutBrand', label: 'The brand', hint: 'What they sell, to whom, their tone' },
  { key: 'aboutClient', label: 'The client', hint: 'How they like to work, who decides' },
  { key: 'expectations', label: 'What they expect from us', hint: 'Promises made, sensitivities' },
]
function AboutCard({ f }: { f: ClientFile }) {
  const [editing, setEditing] = useState(false)
  const [v, setV] = useState({ aboutBrand: f.client.aboutBrand, aboutClient: f.client.aboutClient, expectations: f.client.expectations, instagramHandle: f.client.instagramHandle, website: f.client.website })
  const save = useHubMutation(() => updateClient(f.client._id, v))
  const empty = ABOUT.every((a) => !f.client[a.key])
  return (
    <Card
      title="About them"
      action={
        !editing && (
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setEditing(true)}>
            <Pencil className="size-3.5" /> Edit
          </Button>
        )
      }
    >
      {!editing ? (
        empty ? (
          <p className="text-sm text-muted-foreground">Nothing written yet. What a new SMM or CM should know on day one goes here.</p>
        ) : (
          <div className="grid gap-3">
            {ABOUT.filter((a) => f.client[a.key]).map((a) => (
              <div key={a.key}>
                <h3 className="text-xs font-bold text-muted-foreground">{a.label}</h3>
                <p className="text-sm leading-relaxed whitespace-pre-wrap">{f.client[a.key]}</p>
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="grid gap-2.5">
          {ABOUT.map((a) => (
            <label key={a.key} className="grid gap-1">
              <span className="text-xs font-bold">{a.label}</span>
              <Textarea value={v[a.key]} onChange={(e) => setV((x) => ({ ...x, [a.key]: e.target.value }))} placeholder={a.hint} rows={3} />
            </label>
          ))}
          <div className="grid gap-1.5 sm:grid-cols-2">
            <Input value={v.instagramHandle} onChange={(e) => setV((x) => ({ ...x, instagramHandle: e.target.value }))} placeholder="Instagram handle" className="h-8" />
            <Input value={v.website} onChange={(e) => setV((x) => ({ ...x, website: e.target.value }))} placeholder="Website" className="h-8" />
          </div>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button size="sm" disabled={save.isPending} onClick={() => save.mutateAsync(undefined).then(() => (toast.success('Saved'), setEditing(false))).catch((err) => toast.error(errorMessage(err, 'Could not save it')))}>
              {save.isPending && <Loader2 className="size-4 animate-spin" />}
              Save
            </Button>
          </div>
        </div>
      )}
    </Card>
  )
}

export function Overview({ f, onBook, onRequest, onMeetings }: { f: ClientFile; onBook: () => void; onRequest: () => void; onMeetings: () => void }) {
  const rows = rowsOf(f.points, f.requests)
  const ours = rows.filter((r) => r.owner === 'us')
  const theirs = rows.filter((r) => r.owner === 'client')
  return (
    <div className="flex flex-wrap items-start gap-4">
      <div className="grid min-w-0 flex-[999_1_520px] gap-4">
        <MonthCard f={f} />
        <Card
          title={`Open points · ${ours.length} ours${theirs.length ? `, ${theirs.length} theirs` : ''}`}
          action={
            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={onRequest}>
              <Plus className="size-3.5" /> Log a request
            </Button>
          }
        >
          <div className="-mx-3 grid gap-3">
            <PointList rows={ours} empty="Nothing open on our side." />
            {theirs.length > 0 && (
              <div>
                <h3 className="px-3 pb-1 text-xs font-bold text-amber-800">Waiting on {f.client.name}</h3>
                <PointList rows={theirs} />
              </div>
            )}
          </div>
        </Card>
        <PostsCard f={f} />
      </div>
      <div className="grid min-w-0 flex-[1_1_320px] gap-4">
        <MeetingsCard f={f} onBook={onBook} onOpen={onMeetings} />
        <TeamCard f={f} />
        <ContactsCard key={f.client.contacts.map((c) => c._id).join()} f={f} />
        <AboutCard f={f} />
      </div>
    </div>
  )
}
