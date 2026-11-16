import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Building2, CornerDownRight, Loader2, Plus, Trash2, Users } from 'lucide-react'
import { errorMessage, writeMom, type Meeting, type Owner } from '@/api/hub.api'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { useCarry, useClientOptions, useHubMutation } from '@/hooks/useHub'
import { cn } from '@/lib/utils'
import { AgeBadge, TicketChip, fmtWhen, fromDateInput } from './bits'
import { NameChips, PeopleChips } from './MeetingDialog'
import { TicketFields, choiceBody, choiceReady, emptyChoice, type TicketChoice } from './TicketFields'

interface Draft {
  key: number
  text: string
  owner: Owner
  choice: TicketChoice
  clientOwner: string
  clientDue: string
}
let seq = 0
const newPoint = (owner: Owner = 'us'): Draft => ({ key: ++seq, text: '', owner, choice: emptyChoice(), clientOwner: '', clientDue: '' })

function Section({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-2.5">
      <div className="flex items-baseline gap-2">
        <span className="grid size-5 shrink-0 place-items-center rounded-full bg-foreground text-[10px] font-black text-background">{n}</span>
        <h3 className="text-sm font-extrabold">{title}</h3>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
      <div className="pl-7">{children}</div>
    </section>
  )
}

// Writing (or adding to) a meeting's MOM: who came, what was discussed, what
// was decided, what is still open from before, and the action points — ours
// become tickets the moment it is saved; the client's are tracked here.
export function MomSheet({ meeting, clientName, open, onOpenChange }: { meeting: Meeting; clientName: string; open: boolean; onOpenChange: (v: boolean) => void }) {
  const first = !meeting.mom
  const options = useClientOptions(meeting.client, open)
  const carry = useCarry(meeting._id, open && first)
  const [summary, setSummary] = useState(meeting.mom?.summary || '')
  const [decisions, setDecisions] = useState<string[]>(meeting.mom?.decisions.length ? meeting.mom.decisions : [''])
  const [ours, setOurs] = useState<string[]>(meeting.mom?.ourPresent.map((p) => p._id) || meeting.participants.map((p) => p._id))
  const [theirs, setTheirs] = useState<string[]>(meeting.mom?.clientPresent || meeting.clientAttendees)
  const [notes, setNotes] = useState<Record<string, { note: string; done: boolean }>>(() => Object.fromEntries((meeting.mom?.carried || []).map((c) => [c.item, { note: c.note, done: false }])))
  const [points, setPoints] = useState<Draft[]>(() => (first ? [newPoint()] : []))
  useEffect(() => {
    if (!carry.data) return
    setNotes((n) => ({ ...Object.fromEntries(carry.data.map((p) => [p._id, { note: '', done: false }])), ...n }))
  }, [carry.data])

  const carried = useMemo(
    () =>
      first
        ? (carry.data || []).map((p) => ({ id: p._id, text: p.text, owner: p.owner, ageDays: p.ageDays, ticket: p.ticket, who: p.owner === 'client' ? p.clientOwner : p.ticket?.owner?.name || '', from: p.meeting?.scheduledAt }))
        : (meeting.mom?.carried || []).map((c) => ({ id: c.item, text: c.text, owner: 'us' as Owner, ageDays: c.ageDays, ticket: null, who: c.state, from: undefined })),
    [first, carry.data, meeting.mom]
  )
  const filled = points.filter((p) => p.text.trim())
  const bad = filled.find((p) => p.owner === 'us' && !choiceReady(p.choice))
  const save = useHubMutation(() =>
    writeMom(meeting._id, {
      summary: summary.trim(),
      decisions: decisions.map((d) => d.trim()).filter(Boolean),
      ourPresent: ours,
      clientPresent: theirs,
      carried: Object.entries(notes).map(([item, v]) => ({ item, note: v.note.trim() || undefined, done: v.done || undefined })),
      items: filled.map((p) =>
        p.owner === 'client' ? { text: p.text.trim(), owner: 'client' as const, clientOwner: p.clientOwner.trim() || undefined, dueAt: fromDateInput(p.clientDue) } : { text: p.text.trim(), owner: 'us' as const, ...choiceBody(p.choice) }
      ),
    })
  )
  const setPoint = (key: number, patch: Partial<Draft>) => setPoints((ps) => ps.map((p) => (p.key === key ? { ...p, ...patch } : p)))
  const nothing = first && !summary.trim() && !filled.length && !decisions.some((d) => d.trim())

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="max-w-3xl">
        <div className="border-b border-border px-6 pt-5 pb-4">
          <p className="text-xs font-semibold text-muted-foreground">{clientName}</p>
          <SheetTitle className="text-xl font-black tracking-tight">{first ? 'Write the MOM' : 'Update the MOM'}</SheetTitle>
          <SheetDescription className="text-sm text-muted-foreground">
            {meeting.title ? `${meeting.title} · ` : ''}
            {fmtWhen(meeting.scheduledAt)}
          </SheetDescription>
        </div>
        <div className="grid flex-1 content-start gap-6 px-6 py-5">
          <Section n={1} title="Who came">
            <div className="grid gap-3">
              <div className="grid gap-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                  <Users className="size-3.5" /> Our people
                </span>
                <PeopleChips people={options.data?.people || []} value={ours} onChange={setOurs} />
              </div>
              <div className="grid gap-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                  <Building2 className="size-3.5" /> {clientName}
                </span>
                <NameChips id="mom-theirs" value={theirs} onChange={setTheirs} suggestions={options.data?.contacts || []} placeholder="Type a name, Enter" />
              </div>
            </div>
          </Section>

          <Section n={2} title="What was discussed">
            <Textarea value={summary} onChange={(e) => setSummary(e.target.value)} rows={5} placeholder="The main points of the conversation" maxLength={20000} />
          </Section>

          <Section n={3} title="Decisions">
            <div className="grid gap-1.5">
              {decisions.map((d, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="text-muted-foreground">•</span>
                  <input
                    value={d}
                    onChange={(e) => setDecisions((ds) => ds.map((x, j) => (j === i ? e.target.value : x)))}
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), setDecisions((ds) => [...ds.slice(0, i + 1), '', ...ds.slice(i + 1)]))}
                    placeholder="What was agreed"
                    maxLength={500}
                    className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 text-sm"
                  />
                  {decisions.length > 1 && (
                    <button type="button" onClick={() => setDecisions((ds) => ds.filter((_, j) => j !== i))} aria-label="Remove" className="rounded-md p-1 text-muted-foreground hover:bg-secondary">
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </div>
              ))}
              <button type="button" onClick={() => setDecisions((ds) => [...ds, ''])} className="inline-flex w-fit items-center gap-1 text-xs font-bold text-primary hover:underline">
                <Plus className="size-3.5" /> Add a decision
              </button>
            </div>
          </Section>

          <Section n={4} title="Still open from earlier meetings" hint={carried.length ? `${carried.length} — every MOM goes over them` : undefined}>
            {carry.isLoading && first ? (
              <p className="text-sm text-muted-foreground">Looking for open points…</p>
            ) : !carried.length ? (
              <p className="text-sm text-muted-foreground">Nothing open from before.</p>
            ) : (
              <ul className="grid gap-2">
                {carried.map((c) => (
                  <li key={c.id} className="grid gap-1.5 rounded-xl border border-border p-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <AgeBadge days={c.ageDays} />
                      <span className="min-w-0 flex-1 text-sm font-semibold">{c.text}</span>
                      {first && c.owner === 'client' ? (
                        // The label sits beside the box, not around it: a label around a
                        // checkbox button passes the click on and unticks it again.
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                          <Checkbox id={`carry-${c.id}`} checked={notes[c.id]?.done || false} onCheckedChange={(v) => setNotes((n) => ({ ...n, [c.id]: { note: n[c.id]?.note || '', done: Boolean(v) } }))} />
                          <label htmlFor={`carry-${c.id}`} className="cursor-pointer">
                            Done
                          </label>
                        </span>
                      ) : null}
                      {c.ticket && <TicketChip t={c.ticket} />}
                    </div>
                    <p className="text-[11px] text-muted-foreground">{first ? (c.owner === 'client' ? `Theirs${c.who ? ` — ${c.who}` : ''}` : `Ours${c.who ? ` — ${c.who}` : ''}`) : `${c.who === 'done' ? 'Done' : 'Open'} when this MOM was written`}</p>
                    <input
                      value={notes[c.id]?.note || ''}
                      onChange={(e) => setNotes((n) => ({ ...n, [c.id]: { done: n[c.id]?.done || false, note: e.target.value } }))}
                      placeholder="Where it stands (optional)"
                      maxLength={500}
                      className="h-8 rounded-lg border border-dashed border-border bg-transparent px-2 text-xs"
                    />
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section n={5} title={first ? 'Action points' : 'Add action points'} hint="ours become tickets in Task Management">
            <div className="grid gap-2.5">
              {!first && meeting.items.length > 0 && (
                <ul className="grid gap-1 rounded-xl bg-secondary/40 p-2 text-sm">
                  {meeting.items.map((i) => (
                    <li key={i._id} className="flex items-center gap-2">
                      <CornerDownRight className="size-3.5 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{i.text}</span>
                      <span className="text-[11px] text-muted-foreground">{i.state}</span>
                    </li>
                  ))}
                </ul>
              )}
              {points.map((p) => (
                <div key={p.key} className={cn('grid gap-2 rounded-xl border p-3', p.owner === 'client' ? 'border-amber-300/70 bg-amber-50/40' : 'border-border')}>
                  <div className="flex items-center gap-2">
                    <input
                      value={p.text}
                      onChange={(e) => setPoint(p.key, { text: e.target.value })}
                      placeholder="What needs doing"
                      maxLength={300}
                      className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 text-sm font-semibold"
                    />
                    <div className="inline-flex shrink-0 rounded-lg bg-secondary/70 p-0.5">
                      {(['us', 'client'] as const).map((o) => (
                        <button key={o} type="button" onClick={() => setPoint(p.key, { owner: o })} className={cn('rounded-md px-2 py-1 text-[11px] font-bold', p.owner === o ? 'bg-card shadow-sm' : 'text-muted-foreground')}>
                          {o === 'us' ? 'Ours' : "Client's"}
                        </button>
                      ))}
                    </div>
                    <button type="button" onClick={() => setPoints((ps) => ps.filter((x) => x.key !== p.key))} aria-label="Remove point" className="rounded-md p-1.5 text-muted-foreground hover:bg-secondary">
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                  {p.owner === 'us' ? (
                    <TicketFields dense options={options.data} value={p.choice} onChange={(choice) => setPoint(p.key, { choice })} />
                  ) : (
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_10rem]">
                      <input
                        list="mom-contacts"
                        value={p.clientOwner}
                        onChange={(e) => setPoint(p.key, { clientOwner: e.target.value })}
                        placeholder="Who at the client"
                        maxLength={120}
                        className="h-9 rounded-lg border border-border bg-background px-2.5 text-sm"
                      />
                      <input type="date" value={p.clientDue} onChange={(e) => setPoint(p.key, { clientDue: e.target.value })} aria-label="By when" className="h-9 rounded-lg border border-border bg-background px-2 text-sm" />
                    </div>
                  )}
                </div>
              ))}
              <datalist id="mom-contacts">
                {(options.data?.contacts || []).map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
              <div className="flex gap-3">
                <button type="button" onClick={() => setPoints((ps) => [...ps, newPoint('us')])} className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline">
                  <Plus className="size-3.5" /> Our point
                </button>
                <button type="button" onClick={() => setPoints((ps) => [...ps, newPoint('client')])} className="inline-flex items-center gap-1 text-xs font-bold text-amber-700 hover:underline">
                  <Plus className="size-3.5" /> Client's point
                </button>
              </div>
            </div>
          </Section>
        </div>
        <div className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-border bg-card/95 px-6 py-3 backdrop-blur">
          <p className="text-xs text-muted-foreground">{bad ? `“${bad.text}” needs who does it` : filled.filter((p) => p.owner === 'us').length ? `${filled.filter((p) => p.owner === 'us').length} ticket${filled.filter((p) => p.owner === 'us').length === 1 ? '' : 's'} will be made` : ' '}</p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              disabled={save.isPending || Boolean(bad) || nothing}
              onClick={() =>
                save
                  .mutateAsync(undefined)
                  .then((r) => {
                    if (r.failed.length) toast.warning(`${r.failed.length} point${r.failed.length === 1 ? '' : 's'} kept without a ticket: ${r.failed[0].reason}`)
                    else toast.success(first ? 'MOM saved' : 'MOM updated')
                    onOpenChange(false)
                  })
                  .catch((err) => toast.error(errorMessage(err, 'Could not save the MOM')))
              }
            >
              {save.isPending && <Loader2 className="size-4 animate-spin" />}
              Save MOM
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}

