import { useState } from 'react'
import { toast } from 'sonner'
import { CheckCircle2, Circle, ListChecks, Loader2, Plus, Sparkles, Undo2 } from 'lucide-react'
import { addOnboardingItem, errorMessage, startOnboarding, updateOnboardingItem, type OnboardingItem } from '@/api/hub.api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useHubMutation, useOnboarding } from '@/hooks/useHub'
import { cn } from '@/lib/utils'
import { Card, fmtDay } from '../bits'

// A new client's first steps. Several tick themselves when the CMS can see
// they're done (the agreement or brand kit in the vault, the Instagram login,
// the kick-off MOM, the first month plan, the portal, the first invoice). The
// client's own steps show in their portal, where they tick them off.

function Row({ clientId, item }: { clientId: string; item: OnboardingItem }) {
  const [noting, setNoting] = useState(false)
  const [note, setNote] = useState(item.note)
  const save = useHubMutation((patch: { done?: boolean; note?: string; skipped?: boolean }) => updateOnboardingItem(clientId, item._id, patch))
  const run = (patch: { done?: boolean; note?: string; skipped?: boolean }, ok?: string) =>
    save
      .mutateAsync(patch)
      .then(() => ok && toast.success(ok))
      .catch((err) => toast.error(errorMessage(err, 'Could not save that')))
  return (
    <li className={cn('flex flex-wrap items-start gap-3 px-4 py-3', item.skipped && 'opacity-55')} data-step={item.key || item._id}>
      <button
        type="button"
        className="mt-0.5 shrink-0 disabled:cursor-default"
        disabled={item.skipped || item.byItself || save.isPending}
        onClick={() => run({ done: !item.done })}
        aria-label={item.done ? `Reopen: ${item.text}` : `Done: ${item.text}`}
        title={item.byItself ? 'Ticked by itself — the CMS can see it is done' : undefined}
      >
        {save.isPending ? <Loader2 className="size-5 animate-spin text-muted-foreground" /> : item.done ? <CheckCircle2 className="size-5 text-emerald-600" /> : <Circle className="size-5 text-muted-foreground" />}
      </button>
      <div className="min-w-0 flex-1">
        <p className={cn('text-sm font-semibold', item.done && 'text-muted-foreground line-through decoration-1', item.skipped && 'line-through')}>{item.text}</p>
        <p className="text-[11px] text-muted-foreground">
          {item.skipped
            ? 'Not needed for this client'
            : item.byItself
              ? 'Ticked by itself'
              : item.done
                ? `Done ${fmtDay(item.doneAt)}${item.doneByName ? ` by ${item.doneByName}` : ''}`
                : item.auto
                  ? 'Ticks itself once the CMS can see it'
                  : ''}
          {item.note && !noting ? `${item.skipped || item.done || item.auto ? ' · ' : ''}${item.note}` : ''}
        </p>
        {noting && (
          <form
            className="mt-1.5 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              run({ note }).then(() => setNoting(false))
            }}
          >
            <Input autoFocus value={note} onChange={(e) => setNote(e.target.value)} className="h-8 text-sm" maxLength={500} placeholder="A note" />
            <Button size="sm" type="submit" className="h-8">
              Save
            </Button>
          </form>
        )}
      </div>
      <span className="flex shrink-0 items-center gap-1">
        {!noting && (
          <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setNoting(true)}>
            Note
          </Button>
        )}
        <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => run({ skipped: !item.skipped }, item.skipped ? 'Back on the list' : 'Marked not needed')}>
          {item.skipped ? <Undo2 className="size-3.5" /> : null}
          {item.skipped ? 'Needed after all' : 'Not needed'}
        </Button>
      </span>
    </li>
  )
}

export function OnboardingTab({ clientId, clientName }: { clientId: string; clientName: string }) {
  const { data, isLoading } = useOnboarding(clientId)
  const start = useHubMutation(() => startOnboarding(clientId))
  const [text, setText] = useState('')
  const [who, setWho] = useState<'us' | 'client'>('us')
  const add = useHubMutation(() => addOnboardingItem(clientId, text.trim(), who))
  if (isLoading || !data) return <Skeleton className="h-64 rounded-2xl" />
  if (!data.started)
    return (
      <div className="grid place-items-center gap-3 rounded-2xl border-2 border-dashed border-border px-6 py-12 text-center">
        <ListChecks className="size-9 text-muted-foreground/40" />
        <p className="max-w-md text-sm text-muted-foreground">
          Onboarding {clientName}? Start the checklist — the agreement, the first invoice, the kick-off meeting, their logins and brand kit, the first month, their portal. Several steps tick themselves as you go.
        </p>
        <Button onClick={() => start.mutateAsync(undefined).catch((err) => toast.error(errorMessage(err, 'Could not start it')))} disabled={start.isPending}>
          {start.isPending ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
          Start the checklist
        </Button>
      </div>
    )
  const ours = data.items.filter((i) => i.who === 'us')
  const theirs = data.items.filter((i) => i.who === 'client')
  const pct = data.total ? Math.round((data.done / data.total) * 100) : 0
  return (
    <div className="grid gap-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-bold">{data.complete ? `${clientName} is onboarded` : `${data.done} of ${data.total} done`}</p>
          <p className="text-xs text-muted-foreground">Started {fmtDay(data.startedAt)}</p>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-secondary">
          <span className={cn('block h-full rounded-full', data.complete ? 'bg-emerald-500' : 'bg-primary')} style={{ width: `${pct}%` }} />
        </div>
      </Card>
      {[
        ['Ours', ours],
        [`${clientName}’s — they see these in their portal`, theirs],
      ].map(([title, list]) =>
        (list as OnboardingItem[]).length ? (
          <Card key={title as string} title={title as string}>
            <ul className="-mx-4 -mb-4 divide-y divide-border">
              {(list as OnboardingItem[]).map((i) => (
                <Row key={i._id} clientId={clientId} item={i} />
              ))}
            </ul>
          </Card>
        ) : null
      )}
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!text.trim()) return
          add
            .mutateAsync(undefined)
            .then(() => setText(''))
            .catch((err) => toast.error(errorMessage(err, 'Could not add it')))
        }}
      >
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Another step for this client" className="h-9 min-w-48 flex-1" maxLength={200} />
        <select value={who} onChange={(e) => setWho(e.target.value as 'us' | 'client')} className="h-9 rounded-md border border-input bg-background px-2 text-sm" aria-label="Whose step">
          <option value="us">Ours</option>
          <option value="client">The client’s</option>
        </select>
        <Button type="submit" size="sm" variant="outline" className="h-9" disabled={!text.trim() || add.isPending}>
          <Plus className="size-4" /> Add
        </Button>
      </form>
    </div>
  )
}
