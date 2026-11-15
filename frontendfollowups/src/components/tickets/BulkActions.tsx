import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DateTimePicker } from '@/components/shared/DateTimePicker'
import { editTickets, errorMessage, holdTickets, reassignTickets, type BatchResult, type Quadrant, type Ticket } from '@/api/tickets.api'
import { useTicketMeta, useTicketMutation } from '@/hooks/useTickets'
import { PersonPicker, ROLE_LABEL, WORK_FIELDS } from './WorkPanels'
import { QuadrantPicker } from './Quadrant'

export type BulkAction = 'due' | 'matrix' | 'reassign' | 'hold'

// What happened, in one line — and why any were left as they were.
export function reportBatch(r: BatchResult, verb: string, tickets: Ticket[]) {
  const n = r.tickets.length
  toast.success(`${verb} ${n} ticket${n === 1 ? '' : 's'}`)
  if (r.skipped.length) {
    const code = (id: string) => tickets.find((t) => t._id === id)?.code || 'One'
    toast.warning(`${r.skipped.length} left as they were — ${code(r.skipped[0].id)}: ${r.skipped[0].reason}`)
  }
}

const pad = (n: number) => String(n).padStart(2, '0')
const inDays = (n: number) => {
  const d = new Date(Date.now() + n * 86_400_000)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T18:30`
}

// One dialog for the four "same change to all of them" actions.
export function BulkDialog({ action, tickets, onOpenChange, onDone }: { action: BulkAction; tickets: Ticket[]; onOpenChange: (v: boolean) => void; onDone: () => void }) {
  const { data: meta } = useTicketMeta()
  const [due, setDue] = useState(inDays(2))
  const [quadrant, setQuadrant] = useState<Quadrant | null>(null)
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const ids = tickets.map((t) => t._id)
  // The roles these tickets share — only those can be handed over together.
  const roles = useMemo(() => {
    const sets = tickets.map((t) => new Set(WORK_FIELDS[t.pipeline] || []))
    return (WORK_FIELDS.reel_v2.concat(WORK_FIELDS.post_v2, WORK_FIELDS.general) as string[]).filter((r, i, all) => all.indexOf(r) === i && sets.every((s) => s.has(r)))
  }, [tickets])
  const [field, setField] = useState('')
  const [person, setPerson] = useState('')
  const role = field || roles[0] || ''

  const run = useTicketMutation(async () => {
    if (action === 'due') return editTickets({ ids, dueAt: new Date(due).toISOString(), note: note.trim() || undefined })
    if (action === 'matrix') return editTickets({ ids, quadrant, note: note.trim() || undefined })
    if (action === 'hold') return holdTickets({ ids, reason: reason.trim() })
    return reassignTickets({ ids, field: role, employeeId: person, note: note.trim() || undefined })
  })
  const title = { due: 'Change the due date', matrix: 'Put them in a box', reassign: 'Hand a role to someone else', hold: 'Put them on hold' }[action]
  const verb = { due: 'Moved', matrix: 'Sorted', reassign: 'Reassigned', hold: 'Put on hold' }[action]
  const ready = action === 'hold' ? Boolean(reason.trim()) : action === 'reassign' ? Boolean(role && person) : action === 'due' ? Boolean(due) : true

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {title} — {tickets.length} ticket{tickets.length === 1 ? '' : 's'}
          </DialogTitle>
          <DialogDescription>Each one is checked as if you did it on its own; any you can't change are left as they were, and you'll see why.</DialogDescription>
        </DialogHeader>
        <ul className="grid max-h-32 gap-0.5 overflow-y-auto rounded-xl bg-secondary/40 p-2 text-xs">
          {tickets.map((t) => (
            <li key={t._id} className="flex gap-2">
              <span className="font-mono font-bold">{t.code}</span>
              <span className="truncate">{t.title}</span>
            </li>
          ))}
        </ul>
        <div className="grid gap-3">
          {action === 'due' && (
            <div className="grid gap-1.5">
              <Label>New due date</Label>
              <DateTimePicker value={due} onChange={setDue} />
            </div>
          )}
          {action === 'matrix' && <QuadrantPicker value={quadrant} onChange={setQuadrant} />}
          {action === 'matrix' && !quadrant && <p className="text-xs text-muted-foreground">No box chosen — they'll be Not sorted.</p>}
          {action === 'reassign' &&
            (roles.length === 0 ? (
              <p className="rounded-lg bg-secondary/50 p-3 text-sm">These tickets don't share a role that can be handed over together — choose tickets of the same kind.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label>Role</Label>
                  <Select value={role} onValueChange={setField}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {roles.map((r) => (
                        <SelectItem key={r} value={r}>
                          {ROLE_LABEL[r] || r}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid min-w-0 gap-1.5">
                  <Label>To</Label>
                  <PersonPicker people={meta?.everyone || meta?.raisable || []} value={person} onChange={setPerson} />
                </div>
              </div>
            ))}
          {action === 'hold' ? (
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why are they on hold? (required — kept in each one's record)" rows={2} />
          ) : (
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note — kept in each one's record" rows={2} />
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!ready || run.isPending || (action === 'reassign' && roles.length === 0)}
            onClick={() =>
              run
                .mutateAsync(undefined)
                .then((r) => {
                  reportBatch(r, verb, tickets)
                  onDone()
                  onOpenChange(false)
                })
                .catch((err) => toast.error(errorMessage(err, 'Could not change them')))
            }
          >
            {run.isPending && <Loader2 className="size-4 animate-spin" />}
            {verb.replace('Put on hold', 'Hold')} {tickets.length}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
