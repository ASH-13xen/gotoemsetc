import { type FormEvent, type ReactNode, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { CircleCheck, Clock, ExternalLink, Eye, Lock, Megaphone, Pencil, Plus, Search, ShieldCheck, Trash2, TrendingUp, X } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { useInfluencerMutation, useInfluencers, usePriceRequests } from '@/hooks/useInfluencers'
import { useClientDirectory } from '@/hooks/useClients'
import {
  addWork,
  createInfluencer,
  decidePriceRequest,
  removeInfluencer,
  removeWork,
  requestPrices,
  updateInfluencer,
  updateWork,
  type Influencer,
  type InfluencerInput,
  type InfluencerWork,
  type PriceAccess,
  type PriceRequest,
} from '@/api/influencers.api'

// The Influencers tab: who the company works with — their rates, genres,
// when we last worked with them, whether they've been paid, and the reach of
// their last reel. Everyone sees the list; the CEO, Team Leads, Content
// Managers and admin change it. The CEO, Team Leads and admin always see the
// prices; anyone else asks to see them (backend services/influencer.service.js).

const errorText = (err: unknown, fallback: string) => (err as { response?: { data?: { message?: string } } })?.response?.data?.message ?? fallback

const dayText = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
const whenText = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  })
const money = (n: number) => `₹${n.toLocaleString('en-IN')}`
const compact = (n: number) =>
  new Intl.NumberFormat('en-IN', {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(n)
const todayKey = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)
const numOrNull = (s: string) => (s.trim() === '' ? null : Number(s.replace(/[,\s]/g, '')))
const safeUrl = (url: string) => (/^https?:\/\//i.test(url) ? url : `https://${url}`)
const profileLink = (i: Pick<Influencer, 'profileUrl' | 'handle'>) => (i.profileUrl ? safeUrl(i.profileUrl) : i.handle ? `https://instagram.com/${i.handle}` : '')

type PaymentFilter = 'all' | 'pending' | 'cleared'

export default function InfluencersPage() {
  const { data, isLoading } = useInfluencers()
  const influencers = useMemo(() => data?.influencers ?? [], [data])
  const prices = data?.prices
  const [query, setQuery] = useState('')
  const [genre, setGenre] = useState('')
  const [payment, setPayment] = useState<PaymentFilter>('all')
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  const genres = useMemo(() => [...new Set(influencers.flatMap((i) => i.genres))].sort((a, b) => a.localeCompare(b)), [influencers])
  const shown = influencers.filter((i) => {
    if (genre && !i.genres.includes(genre)) return false
    if (payment !== 'all' && i.payment !== payment) return false
    const q = query.trim().toLowerCase()
    return !q || `${i.name} ${i.handle} ${i.city} ${i.genres.join(' ')} ${i.lastWorked?.clientName ?? ''}`.toLowerCase().includes(q)
  })
  const open = influencers.find((i) => i._id === openId) ?? null
  const pendingCount = influencers.filter((i) => i.payment === 'pending').length

  return (
    <div className="space-y-6">
      <PageHeader
        title="Influencers"
        description="Who we work with — rates, genres, when we last worked together, payments and the reach of their last reel."
        actions={
          prices?.edit && (
            <Button onClick={() => setAdding(true)}>
              <Plus className="size-4" />
              Add influencer
            </Button>
          )
        }
      />

      {prices && <PriceBanner prices={prices} />}
      {prices?.manage && <PriceRequestsCard />}

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ['all', `All ${influencers.length}`],
              ['pending', `Payment pending ${pendingCount}`],
              ['cleared', 'Paid up'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setPayment(key)}
              className={cn(
                'rounded-full px-3 py-1.5 text-xs font-semibold transition-colors',
                payment === key ? 'bg-primary text-primary-foreground' : 'bg-secondary/60 text-muted-foreground hover:text-foreground'
              )}
            >
              {label}
            </button>
          ))}
          {genres.length > 0 && (
            <Select value={genre || 'any'} onValueChange={(v) => setGenre(v === 'any' ? '' : v)}>
              <SelectTrigger className="h-8 w-auto max-w-56 min-w-36 text-xs" aria-label="Genre">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="any">Any genre</SelectItem>
                {genres.map((g) => (
                  <SelectItem key={g} value={g}>
                    {g}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <div className="relative w-full sm:ml-auto sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, genre, client" className="h-9 pl-8 text-sm" />
          </div>
        </div>

        {isLoading ? (
          <div className="grid gap-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-20 rounded-xl" />
            ))}
          </div>
        ) : shown.length === 0 ? (
          <Card className="flex flex-col items-center gap-2 p-10 text-center">
            <Megaphone className="size-8 text-muted-foreground/50" />
            <p className="text-sm text-muted-foreground">{influencers.length === 0 ? (prices?.edit ? 'No influencers yet. Add the first one.' : 'No influencers yet.') : 'No influencers match.'}</p>
          </Card>
        ) : (
          <>
            <InfluencerTable rows={shown} onOpen={setOpenId} />
            <div className="grid gap-3 sm:grid-cols-2 lg:hidden">
              {shown.map((i) => (
                <InfluencerCard key={i._id} i={i} onOpen={() => setOpenId(i._id)} />
              ))}
            </div>
          </>
        )}
      </div>

      {prices && (
        <InfluencerDialog
          influencer={open}
          adding={adding}
          prices={prices}
          genres={genres}
          onCreated={(id) => {
            setAdding(false)
            setOpenId(id)
          }}
          onClose={() => {
            setAdding(false)
            setOpenId(null)
          }}
        />
      )}
    </div>
  )
}

// ---- the prices: hidden, asked for, or showing ------------------------------------------------

function PriceBanner({ prices }: { prices: PriceAccess }) {
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const ask = useInfluencerMutation((why: string) => requestPrices(why))
  if (prices.manage) return null
  const req = prices.request

  if (prices.see)
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-emerald-500/10 px-4 py-3 text-sm text-emerald-900">
        <Eye className="size-4 shrink-0" />
        <span className="min-w-0 flex-1">
          You can see the prices
          {prices.until ? ` until ${whenText(prices.until)}` : ''}
          {req?.decidedByName ? ` — approved by ${req.decidedByName}` : ''}.
        </span>
      </div>
    )

  const submit = (e: FormEvent) => {
    e.preventDefault()
    ask.mutate(reason.trim(), {
      onSuccess: () => {
        toast.success('Asked — the CEO, a Team Lead or admin will answer')
        setAsking(false)
        setReason('')
      },
      onError: (err) => toast.error(errorText(err, 'Could not send the request')),
    })
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-secondary/30 px-4 py-3 text-sm sm:flex-row sm:items-center">
      <span className="flex min-w-0 flex-1 items-start gap-3">
        <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          {req?.status === 'pending' ? (
            <>Prices are hidden. You asked to see them {whenText(req.createdAt)} — waiting for the CEO, a Team Lead or admin.</>
          ) : req?.status === 'declined' ? (
            <>
              Prices are hidden. {req.decidedByName || 'Someone'} declined your last request{req.note ? `: “${req.note}”` : ''}.
            </>
          ) : (
            <>Prices are hidden. The CEO, Team Leads and admin see them; ask if you need them.</>
          )}
        </span>
      </span>
      {req?.status !== 'pending' && (
        <Button size="sm" variant="outline" className="self-start sm:self-auto" onClick={() => setAsking(true)}>
          <Eye className="size-3.5" />
          Ask to see prices
        </Button>
      )}
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent>
          <form onSubmit={submit} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Ask to see the prices</DialogTitle>
              <DialogDescription>The CEO, Team Leads and admin get your request. Once one of them approves it, the rates and amounts show here for a while.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-1.5">
              <Label htmlFor="price-reason">Why do you need them? (optional)</Label>
              <Textarea id="price-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} placeholder="e.g. Planning the influencer budget for a client’s launch" />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setAsking(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={ask.isPending}>
                Send request
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

const DURATIONS = [
  { key: 'day', label: '1 day' },
  { key: 'week', label: '7 days' },
  { key: 'month', label: '30 days' },
] as const

function PriceRequestsCard() {
  const { data: requests = [] } = usePriceRequests(true)
  const pending = requests.filter((r) => r.status === 'pending')
  const live = requests.filter((r) => r.status === 'approved')
  if (!pending.length && !live.length) return null
  return (
    <Card className="grid gap-3 p-4">
      <div className="flex items-center gap-2">
        <ShieldCheck className="size-4 text-primary" />
        <h2 className="text-sm font-bold">Requests to see prices</h2>
        {pending.length > 0 && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-800">{pending.length} waiting</span>}
      </div>
      <ul className="grid gap-2">
        {pending.map((r) => (
          <PendingRequest key={r._id} r={r} />
        ))}
        {live.map((r) => (
          <LiveApproval key={r._id} r={r} />
        ))}
      </ul>
    </Card>
  )
}

function PendingRequest({ r }: { r: PriceRequest }) {
  const [duration, setDuration] = useState<'day' | 'week' | 'month'>('week')
  const decide = useInfluencerMutation((decision: 'approve' | 'decline') => decidePriceRequest(r._id, { decision, duration }))
  const go = (decision: 'approve' | 'decline') =>
    decide.mutate(decision, {
      onSuccess: () => toast.success(decision === 'approve' ? `${r.userName} can see the prices now` : 'Declined'),
      onError: (err) => toast.error(errorText(err, 'Could not answer the request')),
    })
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-lg bg-secondary/40 px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{r.userName}</p>
        <p className="text-xs break-words text-muted-foreground">
          {r.reason ? `“${r.reason}” · ` : ''}asked {whenText(r.createdAt)}
        </p>
      </div>
      <Select value={duration} onValueChange={(v) => setDuration(v as typeof duration)}>
        <SelectTrigger className="h-8 w-28 text-xs" aria-label="For how long">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {DURATIONS.map((d) => (
            <SelectItem key={d.key} value={d.key}>
              For {d.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button size="sm" className="h-8" disabled={decide.isPending} onClick={() => go('approve')}>
        Approve
      </Button>
      <Button size="sm" variant="outline" className="h-8" disabled={decide.isPending} onClick={() => go('decline')}>
        Decline
      </Button>
    </li>
  )
}

function LiveApproval({ r }: { r: PriceRequest }) {
  const revoke = useInfluencerMutation(() => decidePriceRequest(r._id, { decision: 'revoke' }))
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 ring-1 ring-border">
      <Eye className="size-3.5 shrink-0 text-emerald-700" />
      <p className="min-w-0 flex-1 text-sm">
        <span className="font-semibold">{r.userName}</span>
        <span className="text-muted-foreground">
          {' '}
          sees the prices until {r.expiresAt ? whenText(r.expiresAt) : '—'}
          {r.decidedByName ? ` · approved by ${r.decidedByName}` : ''}
        </span>
      </p>
      <Button
        size="sm"
        variant="ghost"
        className="h-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
        disabled={revoke.isPending}
        onClick={() =>
          revoke.mutate(undefined, {
            onSuccess: () => toast.success('Taken back — the prices are hidden from them again'),
            onError: (err) => toast.error(errorText(err, 'Could not take it back')),
          })
        }
      >
        Take back
      </Button>
    </li>
  )
}

// ---- the list ---------------------------------------------------------------------------------

function Rates({ i }: { i: Influencer }) {
  if (!i.rates.length) return <span className="text-muted-foreground">—</span>
  return (
    <ul className="grid gap-0.5">
      {i.rates.map((r, n) => (
        <li key={n} className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[13px]">
          <span className="min-w-0 break-words text-muted-foreground">{r.label}</span>
          {r.amount == null ? <Lock className="size-3 shrink-0 text-muted-foreground/70" aria-label="Hidden" /> : <span className="shrink-0 font-semibold tabular-nums">{money(r.amount)}</span>}
        </li>
      ))}
    </ul>
  )
}

function Payment({ i }: { i: Influencer }) {
  if (i.payment === 'none') return <span className="text-muted-foreground">—</span>
  if (i.payment === 'cleared')
    return (
      <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-emerald-700">
        <CircleCheck className="size-3.5" />
        Cleared
      </span>
    )
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-[13px] font-semibold text-amber-800">
      <Clock className="size-3.5" />
      Pending · {i.unpaidCount} job{i.unpaidCount === 1 ? '' : 's'}
      {i.unpaidAmount != null && i.unpaidAmount > 0 && <span className="tabular-nums">({money(i.unpaidAmount)})</span>}
    </span>
  )
}

function Reach({ i }: { i: Influencer }) {
  if (i.lastReelReach == null) return <span className="text-muted-foreground">—</span>
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px]">
      <TrendingUp className="size-3.5 text-primary" />
      <span className="font-semibold tabular-nums">{compact(i.lastReelReach)}</span>
      {i.lastReelUrl && (
        <a href={safeUrl(i.lastReelUrl)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-muted-foreground hover:text-primary" aria-label="Open the reel">
          <ExternalLink className="size-3" />
        </a>
      )}
    </span>
  )
}

function Genres({ genres }: { genres: string[] }) {
  if (!genres.length) return <span className="text-muted-foreground">—</span>
  return (
    <div className="flex flex-wrap gap-1">
      {genres.map((g) => (
        <span key={g} className="max-w-full truncate rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
          {g}
        </span>
      ))}
    </div>
  )
}

function Who({ i }: { i: Influencer }) {
  const link = profileLink(i)
  const more = [i.city, i.followers != null ? `${compact(i.followers)} followers` : ''].filter(Boolean).join(' · ')
  return (
    <div className="grid min-w-0 gap-0.5">
      <span className="font-semibold break-words">{i.name}</span>
      {i.handle && (
        <a href={link} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-xs break-all text-muted-foreground hover:text-primary">
          @{i.handle}
        </a>
      )}
      {more && <span className="text-xs break-words text-muted-foreground">{more}</span>}
    </div>
  )
}

function LastWorked({ i }: { i: Influencer }) {
  if (!i.lastWorked) return <span className="text-muted-foreground">Not yet</span>
  return (
    <div className="grid min-w-0 text-[13px]">
      <span className="font-medium">{dayText(i.lastWorked.date)}</span>
      {(i.lastWorked.clientName || i.lastWorked.deliverable) && (
        <span className="text-xs break-words text-muted-foreground">{[i.lastWorked.clientName, i.lastWorked.deliverable].filter(Boolean).join(' · ')}</span>
      )}
    </div>
  )
}

function InfluencerTable({ rows, onOpen }: { rows: Influencer[]; onOpen: (id: string) => void }) {
  return (
    <Card className="hidden overflow-hidden p-0 lg:block">
      <table className="w-full table-fixed text-sm">
        <thead className="bg-secondary/40 text-left text-xs font-bold text-muted-foreground">
          <tr>
            <th className="w-[22%] px-4 py-2.5">Influencer</th>
            <th className="w-[16%] px-3 py-2.5">Genres</th>
            <th className="w-[17%] px-3 py-2.5">Rates</th>
            <th className="w-[16%] px-3 py-2.5">Last worked</th>
            <th className="w-[15%] px-3 py-2.5">Payment</th>
            <th className="w-[14%] px-3 py-2.5">Reach (last reel)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((i) => (
            <tr
              key={i._id}
              tabIndex={0}
              onClick={() => onOpen(i._id)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpen(i._id))}
              className="cursor-pointer border-t border-border align-top transition-colors hover:bg-secondary/40 focus-visible:bg-secondary/40 focus-visible:outline-none"
            >
              <td className="px-4 py-3">
                <Who i={i} />
              </td>
              <td className="px-3 py-3">
                <Genres genres={i.genres} />
              </td>
              <td className="px-3 py-3">
                <Rates i={i} />
              </td>
              <td className="px-3 py-3">
                <LastWorked i={i} />
              </td>
              <td className="px-3 py-3">
                <Payment i={i} />
              </td>
              <td className="px-3 py-3">
                <Reach i={i} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}

function CardLine({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[96px_minmax(0,1fr)] items-start gap-2">
      <span className="pt-0.5 text-[11px] font-bold text-muted-foreground">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

function InfluencerCard({ i, onOpen }: { i: Influencer; onOpen: () => void }) {
  return (
    <Card
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpen())}
      className="grid cursor-pointer gap-2.5 p-4 transition-colors hover:bg-secondary/30"
    >
      <Who i={i} />
      <Genres genres={i.genres} />
      <div className="grid gap-1.5 border-t border-border pt-2.5">
        <CardLine label="Rates">
          <Rates i={i} />
        </CardLine>
        <CardLine label="Last worked">
          <LastWorked i={i} />
        </CardLine>
        <CardLine label="Payment">
          <Payment i={i} />
        </CardLine>
        <CardLine label="Last reel reach">
          <Reach i={i} />
        </CardLine>
      </div>
    </Card>
  )
}

// ---- one influencer: details, rates, reach and jobs -------------------------------------------

type Draft = {
  name: string
  handle: string
  profileUrl: string
  city: string
  phone: string
  followers: string
  genres: string[]
  notes: string
}

const toDraft = (i: Influencer | null): Draft => ({
  name: i?.name ?? '',
  handle: i?.handle ?? '',
  profileUrl: i?.profileUrl ?? '',
  city: i?.city ?? '',
  phone: i?.phone ?? '',
  followers: i?.followers != null ? String(i.followers) : '',
  genres: i?.genres ?? [],
  notes: i?.notes ?? '',
})

function InfluencerDialog({
  influencer,
  adding,
  prices,
  genres,
  onCreated,
  onClose,
}: {
  influencer: Influencer | null
  adding: boolean
  prices: PriceAccess
  genres: string[]
  onCreated: (id: string) => void
  onClose: () => void
}) {
  const isOpen = adding || Boolean(influencer)
  return (
    <Dialog open={isOpen} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-3xl grid-cols-[minmax(0,1fr)] gap-5">
        {isOpen && <DialogBody key={influencer?._id ?? 'new'} influencer={adding ? null : influencer} prices={prices} genres={genres} onCreated={onCreated} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function DialogBody({
  influencer,
  prices,
  genres,
  onCreated,
  onClose,
}: {
  influencer: Influencer | null
  prices: PriceAccess
  genres: string[]
  onCreated: (id: string) => void
  onClose: () => void
}) {
  const [editing, setEditing] = useState(!influencer)
  const [draft, setDraft] = useState<Draft>(() => toDraft(influencer))
  const [rates, setRates] = useState(() =>
    (influencer?.rates ?? []).map((r) => ({
      label: r.label,
      amount: r.amount != null ? String(r.amount) : '',
    }))
  )
  const create = useInfluencerMutation((input: InfluencerInput) => createInfluencer(input))
  const save = useInfluencerMutation((input: InfluencerInput) => updateInfluencer(influencer!._id, input))
  const remove = useInfluencerMutation(() => removeInfluencer(influencer!._id))
  const fail = (fallback: string) => (err: unknown) => toast.error(errorText(err, fallback))

  const ratesInput = () =>
    rates
      .filter((r) => r.label.trim())
      .map((r) => ({
        label: r.label.trim(),
        amount: Number(r.amount.replace(/[,\s]/g, '') || 0),
      }))
  const detailsInput = (): InfluencerInput => ({
    name: draft.name.trim(),
    handle: draft.handle.trim(),
    profileUrl: draft.profileUrl.trim(),
    city: draft.city.trim(),
    phone: draft.phone.trim(),
    followers: numOrNull(draft.followers),
    genres: draft.genres,
    notes: draft.notes.trim(),
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!draft.name.trim()) return toast.error('Give the influencer’s name')
    if (draft.followers.trim() && Number.isNaN(numOrNull(draft.followers))) return toast.error('Followers should be a number')
    if (rates.some((r) => r.label.trim() && Number.isNaN(Number(r.amount.replace(/[,\s]/g, '') || 0)))) return toast.error('Each rate should be a number')
    const input = {
      ...detailsInput(),
      ...(prices.see ? { rates: ratesInput() } : {}),
    }
    if (!influencer)
      return create.mutate(input, {
        onSuccess: (inf) => {
          toast.success(`${(inf as Influencer).name} added`)
          onCreated((inf as Influencer)._id)
        },
        onError: fail('Could not add the influencer'),
      })
    save.mutate(input, {
      onSuccess: () => {
        toast.success('Saved')
        setEditing(false)
      },
      onError: fail('Could not save'),
    })
  }

  return (
    <>
      <DialogHeader className="pr-8">
        <DialogTitle className="text-xl leading-snug break-words">{influencer ? influencer.name : 'Add an influencer'}</DialogTitle>
        <DialogDescription>
          {influencer
            ? `Added by ${influencer.createdByName || 'someone'} on ${dayText(influencer.createdAt)}.`
            : prices.see
              ? 'Their details, genres and rates. Log the jobs done with them once they’re added.'
              : 'Their details and genres. The rates are added by someone who can see the prices.'}
        </DialogDescription>
      </DialogHeader>

      {editing ? (
        <form onSubmit={submit} className="grid gap-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" id="inf-name">
              <Input id="inf-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={120} autoFocus={!influencer} />
            </Field>
            <Field label="Instagram handle" id="inf-handle">
              <Input id="inf-handle" value={draft.handle} onChange={(e) => setDraft({ ...draft, handle: e.target.value })} maxLength={80} placeholder="@handle" className="normal-case" />
            </Field>
            <Field label="Profile link (optional)" id="inf-url">
              <Input id="inf-url" value={draft.profileUrl} onChange={(e) => setDraft({ ...draft, profileUrl: e.target.value })} maxLength={500} placeholder="https://…" className="normal-case" />
            </Field>
            <Field label="Followers" id="inf-followers">
              <Input id="inf-followers" inputMode="numeric" value={draft.followers} onChange={(e) => setDraft({ ...draft, followers: e.target.value })} placeholder="e.g. 120000" />
            </Field>
            <Field label="City" id="inf-city">
              <Input id="inf-city" value={draft.city} onChange={(e) => setDraft({ ...draft, city: e.target.value })} maxLength={80} />
            </Field>
            <Field label="Phone" id="inf-phone">
              <Input id="inf-phone" type="tel" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} maxLength={40} />
            </Field>
          </div>
          <GenrePicker value={draft.genres} onChange={(g) => setDraft({ ...draft, genres: g })} suggestions={genres} />
          <RatesEditor rates={rates} onChange={setRates} canSet={prices.see} labelsOnly={influencer?.rates ?? []} />
          <Field label="Notes" id="inf-notes">
            <Textarea
              id="inf-notes"
              value={draft.notes}
              onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
              rows={3}
              maxLength={3000}
              placeholder="Anything worth knowing — how they like to be briefed, who manages them…"
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => (influencer ? setEditing(false) : onClose())}>
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending || save.isPending}>
              {influencer ? 'Save' : 'Add influencer'}
            </Button>
          </DialogFooter>
        </form>
      ) : (
        influencer && (
          <div className="grid gap-5">
            <section className="grid gap-3 rounded-xl border border-border bg-secondary/25 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <Who i={influencer} />
                {prices.edit && (
                  <div className="flex shrink-0 gap-1">
                    <Button size="sm" variant="outline" className="h-8" onClick={() => setEditing(true)}>
                      <Pencil className="size-3.5" />
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={remove.isPending}
                      onClick={() => {
                        if (!window.confirm(`Remove ${influencer.name} from the list?`)) return
                        remove.mutate(undefined, {
                          onSuccess: () => {
                            toast.success('Removed')
                            onClose()
                          },
                          onError: fail('Could not remove'),
                        })
                      }}
                    >
                      <Trash2 className="size-3.5" />
                      Remove
                    </Button>
                  </div>
                )}
              </div>
              <Genres genres={influencer.genres} />
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1">
                  <span className="text-[11px] font-bold text-muted-foreground">Rates</span>
                  <Rates i={influencer} />
                  {!prices.see && influencer.rates.length > 0 && <span className="text-[11px] text-muted-foreground">Amounts hidden — ask to see the prices.</span>}
                </div>
                <div className="grid gap-1">
                  <span className="text-[11px] font-bold text-muted-foreground">Contact</span>
                  <span className="text-[13px]">{influencer.phone || '—'}</span>
                </div>
              </div>
              {influencer.notes && <p className="text-sm whitespace-pre-line text-muted-foreground">{influencer.notes}</p>}
            </section>
            {prices.edit ? (
              <ReachEditor influencer={influencer} />
            ) : (
              <div className="grid gap-1">
                <h3 className="flex flex-wrap items-baseline gap-x-2 text-sm font-bold">
                  Reach from their last reel
                  {influencer.lastReelCheckedAt && <span className="text-xs font-normal text-muted-foreground">checked {dayText(influencer.lastReelCheckedAt)}</span>}
                </h3>
                <Reach i={influencer} />
              </div>
            )}
            <Jobs influencer={influencer} prices={prices} />
          </div>
        )
      )}
    </>
  )
}

function Field({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  )
}

function GenrePicker({ value, onChange, suggestions }: { value: string[]; onChange: (g: string[]) => void; suggestions: string[] }) {
  const [text, setText] = useState('')
  const add = (raw: string) => {
    const g = raw.trim()
    if (!g || value.some((v) => v.toLowerCase() === g.toLowerCase())) return setText('')
    onChange([...value, g].slice(0, 20))
    setText('')
  }
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="inf-genre" className="text-xs text-muted-foreground">
        Genres
      </Label>
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-input bg-background p-1.5">
        {value.map((g) => (
          <span key={g} className="inline-flex max-w-full items-center gap-1 rounded-full bg-primary/10 py-0.5 pr-1 pl-2.5 text-xs font-semibold text-primary">
            <span className="truncate">{g}</span>
            <button type="button" onClick={() => onChange(value.filter((v) => v !== g))} className="rounded-full p-0.5 hover:bg-primary/15" aria-label={`Remove ${g}`}>
              <X className="size-3" />
            </button>
          </span>
        ))}
        <input
          id="inf-genre"
          list="inf-genre-list"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault()
              add(text)
            } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1))
          }}
          onBlur={() => add(text)}
          maxLength={40}
          placeholder={value.length ? 'Add another' : 'Food, fashion, travel… press Enter after each'}
          className="h-7 min-w-40 flex-1 bg-transparent px-1.5 text-sm outline-none"
        />
        <datalist id="inf-genre-list">
          {suggestions
            .filter((s) => !value.includes(s))
            .map((s) => (
              <option key={s} value={s} />
            ))}
        </datalist>
      </div>
    </div>
  )
}

function RatesEditor({
  rates,
  onChange,
  canSet,
  labelsOnly,
}: {
  rates: { label: string; amount: string }[]
  onChange: (r: { label: string; amount: string }[]) => void
  canSet: boolean
  labelsOnly: { label: string }[]
}) {
  if (!canSet)
    return (
      <div className="grid gap-1.5">
        <span className="text-xs font-medium text-muted-foreground">Rates</span>
        <p className="flex items-center gap-1.5 rounded-lg bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
          <Lock className="size-3.5 shrink-0" />
          {labelsOnly.length ? `${labelsOnly.map((r) => r.label).join(', ')} — amounts hidden.` : 'Only those who can see the prices set the rates.'}
        </p>
      </div>
    )
  return (
    <div className="grid gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">Rates</span>
      <div className="grid gap-2">
        {rates.map((r, n) => (
          <div key={n} className="flex items-center gap-2">
            <Input
              value={r.label}
              onChange={(e) => onChange(rates.map((x, i) => (i === n ? { ...x, label: e.target.value } : x)))}
              placeholder="What for — Reel, Story…"
              maxLength={60}
              className="min-w-0 flex-1"
              aria-label="What the rate is for"
            />
            <div className="relative w-36 shrink-0">
              <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">₹</span>
              <Input
                value={r.amount}
                onChange={(e) => onChange(rates.map((x, i) => (i === n ? { ...x, amount: e.target.value } : x)))}
                inputMode="numeric"
                placeholder="0"
                className="pl-7 tabular-nums"
                aria-label="Amount"
              />
            </div>
            <Button type="button" size="icon" variant="ghost" className="size-9 shrink-0" onClick={() => onChange(rates.filter((_, i) => i !== n))} aria-label="Remove this rate">
              <X className="size-4" />
            </Button>
          </div>
        ))}
        <Button type="button" size="sm" variant="outline" className="justify-self-start" onClick={() => onChange([...rates, { label: rates.length ? '' : 'Reel', amount: '' }])}>
          <Plus className="size-3.5" />
          Add a rate
        </Button>
      </div>
    </div>
  )
}

function ReachEditor({ influencer }: { influencer: Influencer }) {
  const [reach, setReach] = useState(influencer.lastReelReach != null ? String(influencer.lastReelReach) : '')
  const [url, setUrl] = useState(influencer.lastReelUrl)
  useEffect(() => {
    setReach(influencer.lastReelReach != null ? String(influencer.lastReelReach) : '')
    setUrl(influencer.lastReelUrl)
  }, [influencer.lastReelReach, influencer.lastReelUrl])
  const save = useInfluencerMutation((input: InfluencerInput) => updateInfluencer(influencer._id, input))
  const changed = reach !== (influencer.lastReelReach != null ? String(influencer.lastReelReach) : '') || url !== influencer.lastReelUrl
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const n = numOrNull(reach)
    if (n != null && Number.isNaN(n)) return toast.error('Reach should be a number')
    save.mutate(
      { lastReelReach: n, lastReelUrl: url.trim() },
      {
        onSuccess: () => toast.success('Reach updated'),
        onError: (err) => toast.error(errorText(err, 'Could not save the reach')),
      }
    )
  }
  return (
    <form onSubmit={submit} className="grid gap-2">
      <h3 className="flex flex-wrap items-baseline gap-x-2 text-sm font-bold">
        Reach from their last reel
        {influencer.lastReelCheckedAt && <span className="text-xs font-normal text-muted-foreground">checked {dayText(influencer.lastReelCheckedAt)}</span>}
      </h3>
      <div className="flex flex-wrap items-center gap-2">
        <Input value={reach} onChange={(e) => setReach(e.target.value)} inputMode="numeric" placeholder="Reach, e.g. 48000" className="w-40 tabular-nums" aria-label="Reach" />
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Link to the reel (optional)" maxLength={500} className="min-w-48 flex-1 normal-case" aria-label="Link to the reel" />
        <Button type="submit" size="sm" variant="outline" className="h-9" disabled={!changed || save.isPending}>
          Save
        </Button>
      </div>
    </form>
  )
}

function Jobs({ influencer, prices }: { influencer: Influencer; prices: PriceAccess }) {
  const [logging, setLogging] = useState(false)
  return (
    <section className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold">
          Jobs done with them <span className="font-normal text-muted-foreground">{influencer.works.length}</span>
        </h3>
        {!logging && prices.edit && (
          <Button size="sm" variant="outline" className="h-8" onClick={() => setLogging(true)}>
            <Plus className="size-3.5" />
            Log a job
          </Button>
        )}
      </div>
      {logging && <WorkForm influencer={influencer} prices={prices} onDone={() => setLogging(false)} />}
      {influencer.works.length === 0 && !logging ? (
        <p className="rounded-lg bg-secondary/30 px-3 py-3 text-sm text-muted-foreground">No jobs logged yet. Log one when we work with them — it becomes their “last worked”.</p>
      ) : (
        <ul className="grid gap-2">
          {influencer.works.map((w) => (
            <WorkRow key={w._id} influencer={influencer} w={w} prices={prices} />
          ))}
        </ul>
      )}
    </section>
  )
}

function WorkRow({ influencer, w, prices }: { influencer: Influencer; w: InfluencerWork; prices: PriceAccess }) {
  const [editing, setEditing] = useState(false)
  const toggle = useInfluencerMutation((paid: boolean) => updateWork(influencer._id, w._id, { paid }))
  const remove = useInfluencerMutation(() => removeWork(influencer._id, w._id))
  if (editing) return <WorkForm influencer={influencer} prices={prices} work={w} onDone={() => setEditing(false)} />
  return (
    <li className="grid gap-1.5 rounded-lg border border-border px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-sm font-semibold">{dayText(w.date)}</span>
        {w.clientName && <span className="min-w-0 truncate text-sm">· {w.clientName}</span>}
        {w.amount != null && <span className="text-sm font-semibold tabular-nums">· {money(w.amount)}</span>}
        <span className="ml-auto flex items-center gap-1">
          {prices.edit ? (
            <button
              type="button"
              disabled={toggle.isPending}
              onClick={() =>
                toggle.mutate(!w.paid, {
                  onSuccess: () => toast.success(w.paid ? 'Marked not paid' : 'Marked paid'),
                  onError: (err) => toast.error(errorText(err, 'Could not change it')),
                })
              }
              className={cn(
                'rounded-full px-2.5 py-1 text-[11px] font-bold transition-colors',
                w.paid ? 'bg-emerald-500/15 text-emerald-800 hover:bg-emerald-500/25' : 'bg-amber-500/15 text-amber-900 hover:bg-amber-500/25'
              )}
              title={w.paid ? 'Paid — click if it wasn’t' : 'Not paid — click once it is'}
            >
              {w.paid ? 'Paid ✓' : 'Mark paid'}
            </button>
          ) : (
            <span className={cn('rounded-full px-2.5 py-1 text-[11px] font-bold', w.paid ? 'bg-emerald-500/15 text-emerald-800' : 'bg-amber-500/15 text-amber-900')}>
              {w.paid ? 'Paid' : 'Payment pending'}
            </span>
          )}
          {prices.edit && (
            <Button size="icon" variant="ghost" className="size-7" onClick={() => setEditing(true)} aria-label="Edit this job">
              <Pencil className="size-3.5" />
            </Button>
          )}
          {w.canRemove && (
            <Button
              size="icon"
              variant="ghost"
              className="size-7 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              disabled={remove.isPending}
              onClick={() => {
                if (!window.confirm('Remove this job?')) return
                remove.mutate(undefined, {
                  onSuccess: () => toast.success('Removed'),
                  onError: (err) => toast.error(errorText(err, 'Could not remove')),
                })
              }}
              aria-label="Remove this job"
            >
              <Trash2 className="size-3.5" />
            </Button>
          )}
        </span>
      </div>
      {(w.deliverable || w.link) && (
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 text-[13px] text-muted-foreground">
          {w.deliverable && <span className="break-words">{w.deliverable}</span>}
          {w.link && (
            <a href={safeUrl(w.link)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
              <ExternalLink className="size-3" />
              Open
            </a>
          )}
        </p>
      )}
      {w.note && <p className="text-[13px] break-words whitespace-pre-line text-muted-foreground">{w.note}</p>}
      <p className="text-[11px] text-muted-foreground">
        Logged by {w.addedByName || 'someone'}
        {w.paid && w.paidAt ? ` · paid ${dayText(w.paidAt)}` : ''}
      </p>
    </li>
  )
}

function WorkForm({ influencer, prices, work, onDone }: { influencer: Influencer; prices: PriceAccess; work?: InfluencerWork; onDone: () => void }) {
  const { data: clients = [] } = useClientDirectory()
  const [date, setDate] = useState(work ? work.date.slice(0, 10) : todayKey())
  const [clientName, setClientName] = useState(work?.clientName ?? '')
  const [deliverable, setDeliverable] = useState(work?.deliverable ?? '')
  const [amount, setAmount] = useState(work?.amount != null ? String(work.amount) : '')
  const [paid, setPaid] = useState(work?.paid ?? false)
  const [link, setLink] = useState(work?.link ?? '')
  const [note, setNote] = useState(work?.note ?? '')
  const add = useInfluencerMutation((input: Parameters<typeof addWork>[1]) => addWork(influencer._id, input))
  const save = useInfluencerMutation((input: Parameters<typeof updateWork>[2]) => updateWork(influencer._id, work!._id, input))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!date) return toast.error('Pick the day')
    const n = numOrNull(amount)
    if (n != null && Number.isNaN(n)) return toast.error('The amount should be a number')
    const input = {
      date,
      clientName: clientName.trim(),
      deliverable: deliverable.trim(),
      link: link.trim(),
      note: note.trim(),
      ...(prices.see ? { amount: n } : {}),
      ...(prices.edit && paid !== (work?.paid ?? false) ? { paid } : {}),
    }
    const opts = {
      onSuccess: () => (toast.success(work ? 'Saved' : 'Job logged'), onDone()),
      onError: (err: unknown) => toast.error(errorText(err, 'Could not save the job')),
    }
    if (work) save.mutate(input, opts)
    else add.mutate(input, opts)
  }
  return (
    <form onSubmit={submit} className="grid gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Day" id="job-date">
          <Input id="job-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="For which client" id="job-client">
          <Input id="job-client" list="job-client-list" value={clientName} onChange={(e) => setClientName(e.target.value)} maxLength={120} />
          <datalist id="job-client-list">
            {clients.map((c) => (
              <option key={c._id} value={c.name} />
            ))}
          </datalist>
        </Field>
        <Field label="What they made" id="job-what">
          <Input id="job-what" value={deliverable} onChange={(e) => setDeliverable(e.target.value)} maxLength={200} placeholder="e.g. 1 reel + 2 stories" />
        </Field>
        {prices.see ? (
          <Field label="What it cost" id="job-amount">
            <div className="relative">
              <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">₹</span>
              <Input id="job-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} className="pl-7 tabular-nums" />
            </div>
          </Field>
        ) : (
          <Field label="Link (optional)" id="job-link">
            <Input id="job-link" value={link} onChange={(e) => setLink(e.target.value)} maxLength={500} placeholder="The reel or post" className="normal-case" />
          </Field>
        )}
        {prices.see && (
          <Field label="Link (optional)" id="job-link">
            <Input id="job-link" value={link} onChange={(e) => setLink(e.target.value)} maxLength={500} placeholder="The reel or post" className="normal-case" />
          </Field>
        )}
        {prices.edit && (
          <label className="flex cursor-pointer items-center gap-2 self-end rounded-lg border border-border bg-background px-3 py-2 text-sm font-medium">
            <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} className="size-4 accent-primary" />
            Payment cleared
          </label>
        )}
      </div>
      <Field label="Note (optional)" id="job-note">
        <Textarea id="job-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} />
      </Field>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={add.isPending || save.isPending}>
          {work ? 'Save job' : 'Log job'}
        </Button>
      </div>
    </form>
  )
}
