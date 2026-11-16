import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Clapperboard, Copy, Film, Heart, Image as ImageIcon, Loader2, MessageCircle, Music2, Send, Users } from 'lucide-react'
import { LEAD_DAYS, errorMessage, setPostDate, updatePostSheet, type CalendarPost, type Platform, type PostSheet as Sheet } from '@/api/hub.api'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Sheet as Panel, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { useHubMutation, usePost } from '@/hooks/useHub'
import { cn } from '@/lib/utils'
import { ClientAvatar, TicketChip, fmtDate, fmtWhen, fromLocalInput, toLocalInput } from './bits'

const TZ = 'Asia/Kolkata'
const tagsIn = (s = '') => (s.match(/#[\p{L}\p{N}_]+/gu) || []).length
export const fullCaption = (p: Sheet | null) => [p?.caption?.trim(), p?.hashtags?.trim()].filter(Boolean).join('\n\n')

export function copy(text: string, what = 'Copied') {
  if (!text) return
  navigator.clipboard
    .writeText(text)
    .then(() => toast.success(what))
    .catch(() => toast.error('Could not copy'))
}

// The due date that goes with a posting date: the lead days before, 6:30 pm.
export function dueFor(type: CalendarPost['type'], at: Date) {
  const lead = type ? LEAD_DAYS[type] : 2
  const d = new Date(at.getTime() - lead * 86_400_000)
  const key = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d)
  return new Date(`${key}T18:30:00+05:30`)
}

// How it will look on a phone — Instagram-like, the client's name and picture.
export function PostPreview({ post, sheet }: { post: CalendarPost; sheet: Sheet }) {
  const handle = (post.client?.instagramHandle || post.client?.name || 'client').replace(/^@/, '')
  const image = sheet.mediaUrl && /\.(png|jpe?g|webp|gif)(\?|$)/i.test(sheet.mediaUrl) ? sheet.mediaUrl : sheet.coverUrl && /\.(png|jpe?g|webp|gif)(\?|$)/i.test(sheet.coverUrl) ? sheet.coverUrl : null
  const reel = post.type === 'reels'
  const story = post.type === 'stories' || post.type === 'festiveStories'
  const text = fullCaption(sheet)
  return (
    <div className="mx-auto w-full max-w-[300px] overflow-hidden rounded-[28px] border-[6px] border-zinc-900 bg-white text-zinc-900 shadow-lg">
      <div className="flex items-center gap-2 px-3 py-2">
        <span className="rounded-full bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600 p-[2px]">
          <span className="block rounded-full bg-white p-[1.5px]">
            <ClientAvatar name={post.client?.name || 'Client'} logoUrl={post.client?.logoUrl} size="sm" />
          </span>
        </span>
        <span className="min-w-0 flex-1 truncate text-[12px] font-semibold">{handle}</span>
        {sheet.collabs && <span className="truncate text-[10px] text-zinc-500">with {sheet.collabs.split(/[,\s]+/).filter(Boolean)[0]}</span>}
      </div>
      <div className={cn('relative grid w-full place-items-center bg-zinc-100', story ? 'aspect-[9/16]' : reel ? 'aspect-[4/5]' : 'aspect-square')}>
        {image ? (
          <img src={image} alt="" className="absolute inset-0 size-full object-cover" />
        ) : (
          <span className="grid place-items-center gap-1 text-zinc-400">
            {reel ? <Film className="size-8" /> : story ? <Clapperboard className="size-8" /> : <ImageIcon className="size-8" />}
            <span className="text-[11px]">{post.typeLabel}</span>
          </span>
        )}
        {sheet.audio && (reel || story) && (
          <span className="absolute bottom-2 left-2 inline-flex max-w-[85%] items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[10px] text-white">
            <Music2 className="size-3 shrink-0" />
            <span className="truncate">{sheet.audio}</span>
          </span>
        )}
      </div>
      {!story && (
        <div className="grid gap-1 px-3 py-2">
          <div className="flex gap-3">
            <Heart className="size-5" />
            <MessageCircle className="size-5" />
            <Send className="size-5" />
          </div>
          <p className="line-clamp-5 text-[12px] leading-snug whitespace-pre-wrap">
            {text ? (
              <>
                <b>{handle}</b> {text}
              </>
            ) : (
              <span className="text-zinc-400">No caption yet</span>
            )}
          </p>
          {sheet.location && <p className="text-[10px] text-zinc-500">{sheet.location}</p>}
        </div>
      )}
    </div>
  )
}

const FIELDS: { key: keyof Sheet; label: string; hint: string; area?: boolean; max: number }[] = [
  { key: 'caption', label: 'Caption', hint: 'What it says', area: true, max: 2200 },
  { key: 'hashtags', label: 'Hashtags', hint: '#sourdough #indore', max: 2000 },
  { key: 'audio', label: 'Audio / song', hint: 'The track, or “original audio”', max: 300 },
  { key: 'collabs', label: 'Collaborators', hint: '@account (collab post)', max: 500 },
  { key: 'tags', label: 'Tagged accounts', hint: '@accounts tagged in it', max: 1000 },
  { key: 'location', label: 'Location', hint: 'Shop name, city', max: 200 },
  { key: 'mediaUrl', label: 'Final file link', hint: 'Drive or image link', max: 1000 },
  { key: 'coverUrl', label: 'Cover / thumbnail link', hint: 'Optional', max: 1000 },
  { key: 'firstComment', label: 'First comment', hint: 'Optional', area: true, max: 2200 },
  { key: 'notes', label: 'Notes for whoever posts it', hint: 'e.g. pin it, post after 7 pm', area: true, max: 2000 },
]

// A reel, post or story in the CMS: when it goes out (moving it moves its
// ticket), where, and everything that goes out with it.
export function PostSheetPanel({ id, open, onOpenChange }: { id: string; open: boolean; onOpenChange: (v: boolean) => void }) {
  const { data: post, isLoading } = usePost(open ? id : undefined)
  const [sheet, setSheet] = useState<Sheet>({})
  const [when, setWhen] = useState('')
  const [moveDue, setMoveDue] = useState(true)
  useEffect(() => {
    if (!post) return
    setSheet({ platforms: ['instagram'], ...(post.post || {}) })
    setWhen(post.postAt ? toLocalInput(new Date(post.postAt)) : '')
    setMoveDue(!post.dueSetByHand)
  }, [post])
  const dateChanged = post ? (when ? fromLocalInput(when) : null) !== (post.postAt ? new Date(post.postAt).toISOString() : null) : false
  const save = useHubMutation(async () => {
    if (!post) return null
    let dueMoved = false
    if (dateChanged) dueMoved = (await setPostDate(post._id, when ? fromLocalInput(when) : null, post.locked ? undefined : moveDue)).dueMoved
    await updatePostSheet(post._id, sheet)
    return dueMoved
  })
  const set = (k: keyof Sheet, v: string) => setSheet((s) => ({ ...s, [k]: v }))
  const togglePlatform = (p: Platform) => setSheet((s) => ({ ...s, platforms: (s.platforms || []).includes(p) ? (s.platforms || []).filter((x) => x !== p) : [...(s.platforms || []), p] }))
  const newDue = when && post ? dueFor(post.type, new Date(fromLocalInput(when))) : null

  return (
    <Panel open={open} onOpenChange={onOpenChange}>
      <SheetContent className="max-w-4xl">
        {isLoading || !post ? (
          <div className="grid gap-3 p-6">
            <Skeleton className="h-10 w-2/3" />
            <Skeleton className="h-64" />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3 border-b border-border py-4 pr-14 pl-6">
              <ClientAvatar name={post.client?.name || ''} logoUrl={post.client?.logoUrl} />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-muted-foreground">{post.client?.name}</p>
                <SheetTitle className="text-xl font-black tracking-tight">{post.typeLabel}</SheetTitle>
                <SheetDescription className="sr-only">{post.title}</SheetDescription>
              </div>
              <TicketChip t={post} />
            </div>
            <div className="grid flex-1 content-start gap-6 px-6 py-5 lg:grid-cols-[minmax(0,1fr)_320px]">
              <div className="grid content-start gap-5">
                <section className="grid gap-2 rounded-xl border border-border p-3">
                  <h3 className="text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">Goes out</h3>
                  {post.posted ? (
                    <p className="text-sm">
                      Posted {post.completedAt ? fmtWhen(post.completedAt) : ''}
                      {post.postedLink && (
                        <a href={post.postedLink} target="_blank" rel="noreferrer" className="ml-2 font-semibold text-primary hover:underline">
                          View it
                        </a>
                      )}
                    </p>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="h-9 w-auto" />
                        {when && (
                          // Once scheduled it can be moved, not cleared.
                          <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setWhen('')} disabled={post.scheduled} title={post.scheduled ? 'Scheduled — move it instead' : undefined}>
                            Clear
                          </Button>
                        )}
                      </div>
                      {dateChanged && when && !post.locked && newDue && (
                        <label className="inline-flex items-center gap-2 text-xs">
                          <Checkbox checked={moveDue} onCheckedChange={(v) => setMoveDue(Boolean(v))} />
                          Move the due date to {fmtDate(newDue.toISOString())} too ({post.type ? LEAD_DAYS[post.type] : 2} days before){post.dueSetByHand ? ' — it was set by hand' : ''}
                        </label>
                      )}
                      {post.locked && <p className="text-[11px] text-muted-foreground">Not started yet — its due date is set when work starts ({post.type ? LEAD_DAYS[post.type] : 2} days before this, by default).</p>}
                      {!post.locked && !dateChanged && <p className="text-[11px] text-muted-foreground">Due {fmtWhen(post.dueAt)} · {post.readyToPost ? 'ready to post' : post.scheduled ? 'scheduled' : `next: ${post.nextStepLabel || post.stageLabel}`}</p>}
                    </>
                  )}
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {(['instagram', 'facebook'] as const).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => togglePlatform(p)}
                        aria-pressed={(sheet.platforms || []).includes(p)}
                        className={cn('rounded-full border px-3 py-1 text-xs font-bold capitalize', (sheet.platforms || []).includes(p) ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground')}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </section>
                <section className="grid gap-3">
                  {FIELDS.map((f) => (
                    <label key={f.key} className="grid gap-1">
                      <span className="flex items-baseline justify-between text-xs font-bold">
                        {f.label}
                        {f.key === 'caption' && <span className={cn('font-normal text-muted-foreground', (sheet.caption || '').length > 2200 && 'text-red-600')}>{(sheet.caption || '').length} / 2200</span>}
                        {f.key === 'hashtags' && <span className={cn('font-normal text-muted-foreground', tagsIn(sheet.hashtags) > 30 && 'text-red-600')}>{tagsIn(sheet.hashtags)} / 30</span>}
                      </span>
                      {f.area ? (
                        <Textarea value={(sheet[f.key] as string) || ''} onChange={(e) => set(f.key, e.target.value)} placeholder={f.hint} rows={f.key === 'caption' ? 5 : 2} maxLength={f.max} />
                      ) : (
                        <Input value={(sheet[f.key] as string) || ''} onChange={(e) => set(f.key, e.target.value)} placeholder={f.hint} maxLength={f.max} className="h-9" />
                      )}
                    </label>
                  ))}
                </section>
              </div>
              <aside className="grid content-start gap-3">
                <PostPreview post={post} sheet={sheet} />
                <div className="flex flex-wrap justify-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => copy(fullCaption(sheet), 'Caption and hashtags copied')} disabled={!fullCaption(sheet)}>
                    <Copy className="size-3.5" /> Copy caption
                  </Button>
                  {sheet.collabs && (
                    <Button size="sm" variant="ghost" onClick={() => copy(sheet.collabs || '', 'Collaborators copied')}>
                      <Users className="size-3.5" /> Collabs
                    </Button>
                  )}
                </div>
              </aside>
            </div>
            <div className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-border bg-card/95 px-6 py-3 backdrop-blur">
              <p className="text-xs text-muted-foreground">{post.post?.updatedAt ? `Last saved ${fmtWhen(post.post.updatedAt)}` : 'Moving it here moves its ticket in Task Management too.'}</p>
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => onOpenChange(false)}>
                  Close
                </Button>
                <Button
                  disabled={save.isPending}
                  onClick={() =>
                    save
                      .mutateAsync(undefined)
                      .then((dueMoved) => {
                        toast.success(dueMoved ? 'Saved — the due date moved with it' : 'Saved')
                        onOpenChange(false)
                      })
                      .catch((err) => toast.error(errorMessage(err, 'Could not save it')))
                  }
                >
                  {save.isPending && <Loader2 className="size-4 animate-spin" />}
                  Save
                </Button>
              </div>
            </div>
          </>
        )}
      </SheetContent>
    </Panel>
  )
}
