import { type FormEvent, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Lightbulb, Loader2, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { useAddProductIdea, useProductIdeas, useRemoveProductIdea, useUpdateProductIdea } from '@/hooks/useProductIdeas'
import {
  PRODUCT_IDEA_STATUSES,
  PRODUCT_IDEA_STATUS_LABEL,
  type ProductIdea,
  type ProductIdeaStatus,
} from '@/api/productIdeas.api'

// The Product ideas tab: a plain shared list of product ideas — anything at
// all — so none get lost. Admin, the CEO and named people only
// (backend config/access.js ACCESS.PRODUCT_IDEAS).

const STATUS_STYLE: Record<ProductIdeaStatus, string> = {
  idea: 'bg-secondary text-secondary-foreground',
  exploring: 'bg-sky-500/10 text-sky-700',
  building: 'bg-amber-500/10 text-amber-700',
  launched: 'bg-emerald-500/10 text-emerald-700',
  dropped: 'bg-muted text-muted-foreground line-through',
}

const errorText = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { message?: string } } })?.response?.data?.message ?? fallback

const dateText = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

export default function ProductIdeasPage() {
  const { data: ideas = [], isLoading } = useProductIdeas()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<ProductIdeaStatus | 'all'>('all')
  const [tag, setTag] = useState('')
  const [editing, setEditing] = useState<ProductIdea | null>(null)

  const tags = useMemo(() => [...new Set(ideas.map((i) => i.tag).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [ideas])
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: ideas.length }
    for (const i of ideas) c[i.status] = (c[i.status] ?? 0) + 1
    return c
  }, [ideas])
  const shown = ideas.filter((i) => {
    if (status !== 'all' && i.status !== status) return false
    if (tag && i.tag !== tag) return false
    const q = query.trim().toLowerCase()
    return !q || `${i.title} ${i.notes} ${i.tag}`.toLowerCase().includes(q)
  })

  return (
    <div className="space-y-6">
      <PageHeader title="Product ideas" description="Any idea for a product, big or small. Write it down here so it isn't lost." />

      <AddIdea tags={tags} />

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(['all', ...PRODUCT_IDEA_STATUSES] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatus(s)}
              className={cn(
                'rounded-full px-3 py-1.5 text-xs font-semibold transition-colors',
                status === s ? 'bg-primary text-primary-foreground' : 'bg-secondary/60 text-muted-foreground hover:text-foreground'
              )}
            >
              {s === 'all' ? 'All' : PRODUCT_IDEA_STATUS_LABEL[s]} <span className="opacity-70">{counts[s] ?? 0}</span>
            </button>
          ))}
          {tags.length > 0 && (
            <Select value={tag || 'any'} onValueChange={(v) => setTag(v === 'any' ? '' : v)}>
              <SelectTrigger className="h-8 w-auto min-w-36 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="any">Any tag</SelectItem>
                {tags.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <div className="relative ml-auto w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search ideas" className="h-9 pl-8 text-sm" />
          </div>
        </div>

        {isLoading ? (
          <div className="grid gap-3 md:grid-cols-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-32 rounded-xl" />
            ))}
          </div>
        ) : shown.length === 0 ? (
          <Card className="flex flex-col items-center gap-2 p-10 text-center">
            <Lightbulb className="size-8 text-muted-foreground/50" />
            <p className="text-sm text-muted-foreground">
              {ideas.length === 0 ? 'No ideas yet. Add the first one above.' : 'No ideas match.'}
            </p>
          </Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {shown.map((idea) => (
              <IdeaCard key={idea._id} idea={idea} onEdit={() => setEditing(idea)} />
            ))}
          </div>
        )}
      </div>

      <EditIdea idea={editing} tags={tags} onClose={() => setEditing(null)} />
    </div>
  )
}

function AddIdea({ tags }: { tags: string[] }) {
  const add = useAddProductIdea()
  const [title, setTitle] = useState('')
  const [tag, setTag] = useState('')
  const [notes, setNotes] = useState('')

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return toast.error('Give the idea a name')
    add.mutate(
      { title: title.trim(), tag: tag.trim(), notes: notes.trim() },
      {
        onSuccess: () => {
          toast.success('Idea added')
          setTitle('')
          setTag('')
          setNotes('')
        },
        onError: (err) => toast.error(errorText(err, 'Could not add the idea')),
      }
    )
  }

  return (
    <Card className="p-5">
      <form onSubmit={submit} className="grid gap-3">
        <p className="text-sm font-bold text-foreground">Add an idea</p>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="The idea, in a line" maxLength={200} />
          <Input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="Tag (optional)" maxLength={40} list="product-idea-tags" />
        </div>
        <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes: who it's for, how it could work, links… (optional)" rows={3} maxLength={5000} />
        <div className="flex justify-end">
          <Button type="submit" disabled={!title.trim() || add.isPending}>
            {add.isPending ? <Loader2 className="animate-spin" /> : <Plus />}
            Add idea
          </Button>
        </div>
      </form>
      <datalist id="product-idea-tags">
        {tags.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
    </Card>
  )
}

function IdeaCard({ idea, onEdit }: { idea: ProductIdea; onEdit: () => void }) {
  const update = useUpdateProductIdea()
  const remove = useRemoveProductIdea()

  const setStatus = (status: ProductIdeaStatus) =>
    update.mutate(
      { id: idea._id, input: { status } },
      { onError: (err) => toast.error(errorText(err, 'Could not change it')) }
    )

  const del = () => {
    if (!window.confirm(`Remove "${idea.title}"?`)) return
    remove.mutate(idea._id, {
      onSuccess: () => toast.success('Idea removed'),
      onError: (err) => toast.error(errorText(err, 'Could not remove it')),
    })
  }

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className={cn('text-base font-bold break-words text-foreground', idea.status === 'dropped' && 'text-muted-foreground line-through')}>
            {idea.title}
          </p>
          {idea.tag && (
            <span className="mt-1 inline-block rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-semibold text-primary">{idea.tag}</span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button variant="ghost" size="icon" className="size-8" onClick={onEdit} aria-label="Edit">
            <Pencil className="size-3.5" />
          </Button>
          <Button variant="ghost" size="icon" className="size-8 text-muted-foreground hover:text-destructive" onClick={del} disabled={remove.isPending} aria-label="Remove">
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      </div>
      {idea.notes && <p className="text-sm break-words whitespace-pre-wrap text-muted-foreground">{idea.notes}</p>}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <Select value={idea.status} onValueChange={(v) => setStatus(v as ProductIdeaStatus)} disabled={update.isPending}>
          <SelectTrigger className={cn('h-7 w-auto gap-1 rounded-full border-0 px-2.5 text-xs font-semibold', STATUS_STYLE[idea.status])}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PRODUCT_IDEA_STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {PRODUCT_IDEA_STATUS_LABEL[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-xs text-muted-foreground">
          {idea.createdByName ? `${idea.createdByName} · ` : ''}
          {dateText(idea.createdAt)}
        </span>
      </div>
    </Card>
  )
}

function EditIdea({ idea, tags, onClose }: { idea: ProductIdea | null; tags: string[]; onClose: () => void }) {
  return (
    <Dialog open={Boolean(idea)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        {idea && <EditForm key={idea._id} idea={idea} tags={tags} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function EditForm({ idea, tags, onClose }: { idea: ProductIdea; tags: string[]; onClose: () => void }) {
  const update = useUpdateProductIdea()
  const [title, setTitle] = useState(idea.title)
  const [tag, setTag] = useState(idea.tag)
  const [notes, setNotes] = useState(idea.notes)
  const [status, setStatus] = useState<ProductIdeaStatus>(idea.status)

  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return toast.error('Give the idea a name')
    update.mutate(
      { id: idea._id, input: { title: title.trim(), tag: tag.trim(), notes: notes.trim(), status } },
      {
        onSuccess: () => {
          toast.success('Saved')
          onClose()
        },
        onError: (err) => toast.error(errorText(err, 'Could not save')),
      }
    )
  }

  return (
    <form onSubmit={save} className="grid gap-3">
      <DialogHeader>
        <DialogTitle>Edit idea</DialogTitle>
      </DialogHeader>
      <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="The idea, in a line" maxLength={200} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="Tag (optional)" maxLength={40} list="product-idea-tags-edit" />
        <Select value={status} onValueChange={(v) => setStatus(v as ProductIdeaStatus)}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PRODUCT_IDEA_STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {PRODUCT_IDEA_STATUS_LABEL[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <datalist id="product-idea-tags-edit">
        {tags.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
      <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (optional)" rows={6} maxLength={5000} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={!title.trim() || update.isPending}>
          {update.isPending && <Loader2 className="animate-spin" />}
          Save
        </Button>
      </DialogFooter>
    </form>
  )
}
