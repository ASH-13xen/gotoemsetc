import { useState } from 'react'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
import { errorMessage, logRequest, type Via } from '@/api/hub.api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useClientOptions, useClients, useHubMutation } from '@/hooks/useHub'
import { cn } from '@/lib/utils'
import { VIA_LABEL, fromLocalInput, toLocalInput } from './bits'
import { TicketFields, choiceBody, choiceReady, emptyChoice } from './TicketFields'

const VIAS: Via[] = ['whatsapp', 'call', 'email', 'meeting', 'other']

// A client asked for something outside a meeting — it becomes a ticket at
// once, and its TAT runs from when it reached us.
export function RequestDialog({ clientId: fixed, defaultClientId, open, onOpenChange }: { clientId?: string; defaultClientId?: string; open: boolean; onOpenChange: (v: boolean) => void }) {
  const clients = useClients()
  const [clientId, setClientId] = useState(fixed || defaultClientId || '')
  const options = useClientOptions(clientId || undefined, open)
  const [text, setText] = useState('')
  const [details, setDetails] = useState('')
  const [via, setVia] = useState<Via>('whatsapp')
  const [requestedBy, setRequestedBy] = useState('')
  const [receivedAt, setReceivedAt] = useState(() => toLocalInput(new Date()))
  const [choice, setChoice] = useState(emptyChoice)
  const save = useHubMutation(() =>
    logRequest(clientId, { text: text.trim(), details: details.trim() || undefined, via, requestedBy: requestedBy.trim() || undefined, receivedAt: fromLocalInput(receivedAt), ...choiceBody(choice) })
  )
  const ready = clientId && text.trim() && choiceReady(choice) && !save.isPending
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Log a client request</DialogTitle>
          <DialogDescription>It becomes a ticket in Task Management straight away. Its TAT runs from when it reached us.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          {!fixed && (
            <div className="grid gap-1.5">
              <Label>Client</Label>
              <select value={clientId} onChange={(e) => setClientId(e.target.value)} className="h-9 rounded-lg border border-border bg-background px-2 text-sm">
                <option value="">Choose the client…</option>
                {(clients.data?.clients || []).map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="req-text">What they asked for</Label>
            <Input id="req-text" value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Post the Diwali offer as a story" maxLength={300} autoFocus />
          </div>
          <Textarea value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Anything else they said (optional)" rows={2} maxLength={5000} />
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="req-who">Who asked</Label>
              <Input id="req-who" list="req-contacts" value={requestedBy} onChange={(e) => setRequestedBy(e.target.value)} placeholder="Their name" maxLength={120} />
              <datalist id="req-contacts">
                {(options.data?.contacts || []).map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="req-when">When it reached us</Label>
              <Input id="req-when" type="datetime-local" value={receivedAt} max={toLocalInput(new Date())} onChange={(e) => e.target.value && setReceivedAt(e.target.value)} />
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="How it came">
            {VIAS.map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={via === v}
                onClick={() => setVia(v)}
                className={cn('rounded-full border px-3 py-1 text-xs font-bold', via === v ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground')}
              >
                {VIA_LABEL[v]}
              </button>
            ))}
          </div>
          <div className="grid gap-1.5 rounded-xl bg-secondary/40 p-3">
            <Label>It becomes</Label>
            {clientId ? <TicketFields options={options.data} value={choice} onChange={setChoice} /> : <p className="text-xs text-muted-foreground">Choose the client first.</p>}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!ready}
            onClick={() =>
              save
                .mutateAsync(undefined)
                .then((r) => {
                  toast.success(r.ticket ? `Logged — ${r.ticket.code} for ${r.ticket.owner?.name || 'the team'}` : 'Logged')
                  onOpenChange(false)
                })
                .catch((err) => toast.error(errorMessage(err, 'Could not log it')))
            }
          >
            {save.isPending && <Loader2 className="size-4 animate-spin" />}
            Log request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
