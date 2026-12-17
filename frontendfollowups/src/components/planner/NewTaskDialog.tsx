import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { addOwnTask, dayName, dayNum, type PlanCalendar } from '@/api/planner.api'
import { usePlanMutation } from '@/hooks/usePlanner'

// A task written on the calendar itself — for oneself, or (Team Lead, CEO,
// admin) for the person whose calendar is open. Work for a client still goes
// through the month plan; a task for someone else with a record, through New task.
export function NewTaskDialog({ cal, day, onClose }: { cal: PlanCalendar; day: string | null; onClose: () => void }) {
  const [title, setTitle] = useState('')
  const [on, setOn] = useState<string>(day ?? '')
  const [minutes, setMinutes] = useState('')
  const [notes, setNotes] = useState('')
  const add = usePlanMutation(addOwnTask, 'Added')
  const days = cal.days.filter((d) => !d.past)
  const submit = () => {
    if (!title.trim()) return
    add.mutate(
      { userId: cal.can.own ? undefined : cal.owner.userId, title: title.trim(), day: on || null, estimateMin: minutes ? Number(minutes) : null, notes: notes.trim() || undefined },
      { onSuccess: onClose }
    )
  }
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Add a task</DialogTitle>
          <DialogDescription>{cal.can.own ? 'On your task calendar.' : `On ${cal.owner.name}’s task calendar — they’ll be told.`}</DialogDescription>
        </DialogHeader>
        <form
          className="grid grid-cols-1 gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <label className="grid grid-cols-1 gap-1.5 text-sm font-semibold">
            What
            <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Sort the drive folders" maxLength={300} />
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
            <label className="grid grid-cols-1 gap-1.5 text-sm font-semibold">
              Day
              <select className="h-10 rounded-lg border border-border bg-card px-2 text-sm" value={on} onChange={(e) => setOn(e.target.value)}>
                <option value="">The buffer (no day yet)</option>
                {days.map((d) => (
                  <option key={d.key} value={d.key}>
                    {d.isToday ? 'Today' : dayName(d.key)} {dayNum(d.key)}
                    {d.off ? ` — ${d.why === 'sunday' ? 'Sunday' : d.label}` : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid grid-cols-1 gap-1.5 text-sm font-semibold">
              Minutes
              <Input value={minutes} onChange={(e) => setMinutes(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))} inputMode="numeric" placeholder="30" className="sm:w-24" />
            </label>
          </div>
          <label className="grid grid-cols-1 gap-1.5 text-sm font-semibold">
            Notes <span className="text-xs font-normal text-muted-foreground">(optional)</span>
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={3000} />
          </label>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!title.trim() || add.isPending}>
              {add.isPending && <Loader2 className="size-4 animate-spin" />}
              Add
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
