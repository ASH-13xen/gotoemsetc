import { useState } from 'react'
import { toast } from 'sonner'
import { Loader2, MapPin, Video, X } from 'lucide-react'
import { errorMessage, scheduleMeeting, updateMeeting, type Meeting } from '@/api/hub.api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useClientOptions, useHubMutation } from '@/hooks/useHub'
import { cn } from '@/lib/utils'
import { fromLocalInput, toLocalInput } from './bits'
import { PersonSelect } from './TicketFields'

const LENGTHS = [30, 45, 60, 90, 120]

// Chips of names, with a box to add one (suggesting the client's contacts).
export function NameChips({ value, onChange, suggestions = [], placeholder, id }: { value: string[]; onChange: (v: string[]) => void; suggestions?: string[]; placeholder: string; id: string }) {
  const [draft, setDraft] = useState('')
  const add = (name: string) => {
    const n = name.trim()
    if (n && !value.includes(n)) onChange([...value, n])
    setDraft('')
  }
  const left = suggestions.filter((s) => !value.includes(s))
  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {value.map((n) => (
          <span key={n} className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold">
            {n}
            <button type="button" onClick={() => onChange(value.filter((x) => x !== n))} aria-label={`Remove ${n}`} className="rounded-full p-0.5 hover:bg-foreground/10">
              <X className="size-3" />
            </button>
          </span>
        ))}
        <input
          id={id}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault()
              add(draft)
            }
          }}
          onBlur={() => draft && add(draft)}
          placeholder={placeholder}
          className="h-8 min-w-[9rem] flex-1 rounded-lg border border-dashed border-border bg-transparent px-2 text-sm outline-none focus:border-solid focus:border-primary"
        />
      </div>
      {left.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {left.slice(0, 8).map((s) => (
            <button key={s} type="button" onClick={() => add(s)} className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:border-primary hover:text-primary">
              + {s}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// Our people at a meeting.
export function PeopleChips({ people, value, onChange }: { people: { _id: string; name: string; designation?: string; inTeam?: boolean }[]; value: string[]; onChange: (v: string[]) => void }) {
  const byId = new Map(people.map((p) => [p._id, p]))
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map((id) => (
        <span key={id} className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
          {byId.get(id)?.name || 'Someone'}
          <button type="button" onClick={() => onChange(value.filter((x) => x !== id))} aria-label="Remove" className="rounded-full p-0.5 hover:bg-primary/15">
            <X className="size-3" />
          </button>
        </span>
      ))}
      <div className="w-44">
        <PersonSelect people={people.filter((p) => !value.includes(p._id))} value="" onChange={(id) => onChange([...value, id])} placeholder="+ Add someone" className="h-8 border-dashed" />
      </div>
    </div>
  )
}

// Booking a meeting with the client (or recording one already held), or moving it.
export function MeetingDialog({ clientId, meeting, open, onOpenChange, onSaved }: { clientId: string; meeting?: Meeting; open: boolean; onOpenChange: (v: boolean) => void; onSaved?: (m: Meeting) => void }) {
  const options = useClientOptions(clientId, open)
  const [title, setTitle] = useState(meeting?.title || '')
  const [when, setWhen] = useState(() => toLocalInput(meeting ? new Date(meeting.scheduledAt) : new Date(Math.ceil(Date.now() / 1_800_000) * 1_800_000 + 86_400_000)))
  const [length, setLength] = useState(meeting?.durationMin || 60)
  const [type, setType] = useState<'online' | 'offline'>(meeting?.meetingType || 'online')
  const [link, setLink] = useState(meeting?.meetingLink || '')
  const [place, setPlace] = useState(meeting?.location || '')
  const [ours, setOurs] = useState<string[]>(meeting?.participants.map((p) => p._id) || [])
  const [theirs, setTheirs] = useState<string[]>(meeting?.clientAttendees || [])
  const body = { title: title.trim(), scheduledAt: fromLocalInput(when), durationMin: length, meetingType: type, meetingLink: type === 'online' ? link.trim() : '', location: type === 'offline' ? place.trim() : '', participants: ours, clientAttendees: theirs }
  const save = useHubMutation(() => (meeting ? updateMeeting(meeting._id, body) : scheduleMeeting(clientId, body)))
  const past = new Date(fromLocalInput(when)) <= new Date()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{meeting ? 'Change the meeting' : past ? 'Record a meeting already held' : 'Book a meeting'}</DialogTitle>
          <DialogDescription>{past ? 'A meeting in the past is recorded for its MOM — it doesn’t go on the calendar.' : 'It goes on our people’s Weekly Calendars.'}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What it's about (e.g. Monthly review)" maxLength={160} />
          <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <div className="grid gap-1.5">
              <Label htmlFor="mt-when">When</Label>
              <Input id="mt-when" type="datetime-local" value={when} onChange={(e) => e.target.value && setWhen(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label>How long</Label>
              <div className="flex gap-1">
                {LENGTHS.map((n) => (
                  <button key={n} type="button" onClick={() => setLength(n)} className={cn('h-9 rounded-lg border px-2 text-xs font-bold', length === n ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground')}>
                    {n < 60 ? `${n}m` : `${n / 60}h`}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="grid gap-2">
            <div className="inline-flex w-fit rounded-lg bg-secondary/70 p-0.5">
              {(
                [
                  ['online', 'Online', Video],
                  ['offline', 'In person', MapPin],
                ] as const
              ).map(([k, label, Icon]) => (
                <button key={k} type="button" onClick={() => setType(k)} className={cn('inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold', type === k ? 'bg-card shadow-sm' : 'text-muted-foreground')}>
                  <Icon className="size-3.5" />
                  {label}
                </button>
              ))}
            </div>
            {type === 'online' ? (
              <Input value={link} onChange={(e) => setLink(e.target.value)} placeholder="Meeting link (optional)" maxLength={500} />
            ) : (
              <Input value={place} onChange={(e) => setPlace(e.target.value)} placeholder="Where (optional)" maxLength={300} />
            )}
          </div>
          <div className="grid gap-1.5">
            <Label>Our people</Label>
            <PeopleChips people={options.data?.people || []} value={ours} onChange={setOurs} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="mt-theirs">Their people</Label>
            <NameChips id="mt-theirs" value={theirs} onChange={setTheirs} suggestions={options.data?.contacts || []} placeholder="Type a name, Enter" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={save.isPending}
            onClick={() =>
              save
                .mutateAsync(undefined)
                .then((m) => {
                  if (m.calendarNote) toast.warning(m.calendarNote)
                  else toast.success(meeting ? 'Meeting updated' : m.isLogged ? 'Meeting recorded — write its MOM' : 'Meeting booked and on the calendar')
                  onSaved?.(m)
                  onOpenChange(false)
                })
                .catch((err) => toast.error(errorMessage(err, 'Could not save it')))
            }
          >
            {save.isPending && <Loader2 className="size-4 animate-spin" />}
            {meeting ? 'Save' : past ? 'Record it' : 'Book it'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
