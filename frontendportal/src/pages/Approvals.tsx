import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Check, ExternalLink, Film, History, Image as ImageIcon, PencilLine, Sparkles } from 'lucide-react'
import { decide, getApprovals, type Approval, type ThreadItem } from '@/lib/api'
import { previewOf } from '@/lib/preview'
import { errorText } from '@/lib/portal'
import { Empty, Loading, Pill, Section, cn, fmtDay, fmtWhen, useWho } from '@/components/ui'

const TypeIcon = ({ type, className }: { type: string | null; className?: string }) => (type === 'reels' ? <Film className={className} /> : type === 'posts' ? <ImageIcon className={className} /> : <Sparkles className={className} />)

// The piece itself, right in the page when the link allows it.
function Look({ link, type }: { link: string | null | undefined; type: string | null }) {
  const p = previewOf(link)
  // A picture or video that won't load here: the button to open it instead.
  const [failed, setFailed] = useState(false)
  const box = cn('w-full overflow-hidden rounded-[calc(var(--radius)*0.7)] bg-wash', type === 'posts' ? 'aspect-square' : 'aspect-[9/16] max-h-[70vh] sm:aspect-[4/5]')
  if (!p) return <div className={cn(box, 'grid place-items-center text-sm text-muted')}>No preview</div>
  if (p.kind === 'image' && !failed) return <img src={p.src} alt="" className={cn(box, 'object-contain')} loading="lazy" onError={() => setFailed(true)} />
  if (p.kind === 'video' && !failed) return <video src={p.src} controls playsInline preload="metadata" className={cn(box, 'bg-black object-contain')} onError={() => setFailed(true)} />
  if (p.kind === 'frame') return <iframe src={p.src} title="Preview" className={box} allow="autoplay; fullscreen; picture-in-picture" allowFullScreen sandbox="allow-scripts allow-same-origin allow-popups allow-presentation" />
  return (
    <a href={p.src} target="_blank" rel="noreferrer" className={cn(box, 'grid place-items-center content-center gap-2 text-center hover:opacity-90')}>
      <TypeIcon type={type} className="size-10 text-brand" />
      <span className="btn btn-brand h-9">
        Open to view <ExternalLink className="size-4" />
      </span>
    </a>
  )
}

function Line({ x }: { x: ThreadItem }) {
  if (x.kind === 'sent')
    return (
      <li className="grid gap-0.5">
        <p className="text-sm">
          <b>Version {x.version}</b> sent by {x.by} · {fmtDay(x.at)}
          {x.link && (
            <a href={x.link} target="_blank" rel="noreferrer" className="ml-2 inline-flex items-center gap-1 text-xs font-bold text-brand">
              Open <ExternalLink className="size-3" />
            </a>
          )}
        </p>
        {x.note && <p className="text-sm text-muted">“{x.note}”</p>}
      </li>
    )
  return (
    <li className="grid gap-0.5">
      <p className="text-sm">
        <b>{x.kind === 'approved' ? 'Approved' : 'Changes asked'}</b> {x.fromPortal ? `by ${x.by}` : `— noted by ${x.by} from our team`} · {fmtDay(x.at)}
      </p>
      {x.note && <p className="text-sm text-muted">“{x.note}”</p>}
    </li>
  )
}

function Sheet({ a }: { a: Approval }) {
  const rows: [string, string][] = [
    ['Audio', a.post.audio],
    ['Collab', a.post.collabs],
    ['Tagged', a.post.tags],
    ['Location', a.post.location],
  ]
  const any = a.post.caption || a.post.hashtags || rows.some(([, v]) => v)
  if (!any) return null
  return (
    <div className="grid gap-2 rounded-[calc(var(--radius)*0.6)] border border-line p-3">
      <p className="eyebrow">What goes out with it</p>
      {a.post.caption && <p className="text-sm whitespace-pre-wrap">{a.post.caption}</p>}
      {a.post.hashtags && <p className="text-sm text-brand">{a.post.hashtags}</p>}
      {rows
        .filter(([, v]) => v)
        .map(([k, v]) => (
          <p key={k} className="text-sm">
            <span className="text-muted">{k}:</span> {v}
          </p>
        ))}
    </div>
  )
}

function Card({ a }: { a: Approval }) {
  const qc = useQueryClient()
  const who = useWho()
  const [changing, setChanging] = useState(false)
  const [note, setNote] = useState('')
  const [history, setHistory] = useState(false)
  const send = useMutation({ mutationFn: ({ approved, name }: { approved: boolean; name: string }) => decide(a._id, { approved, name, note: note.trim() || undefined }), onSuccess: () => qc.invalidateQueries() })
  const go = (approved: boolean) =>
    who((name) =>
      send
        .mutateAsync({ approved, name })
        .then(() => toast.success(approved ? 'Approved — thank you! It goes on the calendar.' : 'Sent — the team will make the changes and send it again'))
        .catch((e) => toast.error(errorText(e, 'Could not send that')))
    )
  const earlier = a.thread.slice(0, -1)
  return (
    <article className="card grid gap-4 p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] sm:p-5" data-approval={a._id}>
      <div className="grid content-start gap-2">
        <Look link={a.latest?.link} type={a.type} />
        {a.latest?.link && (
          <a href={a.latest.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 justify-self-start text-sm font-bold text-brand">
            Open in a new tab <ExternalLink className="size-3.5" />
          </a>
        )}
      </div>
      <div className="grid content-start gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <TypeIcon type={a.type} className="size-5 text-brand" />
          <h2 className="text-lg font-extrabold">{a.label}</h2>
          {a.version > 1 && <Pill className="bg-wash text-ink">{`Version ${a.version}`}</Pill>}
        </div>
        <p className="text-sm text-muted">
          {a.postAt ? `Planned for ${fmtWhen(a.postAt)}` : 'Posting date to be set'}
          {a.post.platforms.length ? ` · ${a.post.platforms.map((x) => x[0].toUpperCase() + x.slice(1)).join(' + ')}` : ''}
        </p>
        {a.latest?.note && (
          <p className="rounded-[calc(var(--radius)*0.6)] bg-wash px-3 py-2 text-sm">
            <b>{a.latest.by}:</b> “{a.latest.note}”
          </p>
        )}
        <Sheet a={a} />
        {earlier.length > 0 && (
          <div className="grid gap-2">
            <button type="button" className="inline-flex items-center gap-1.5 justify-self-start text-sm font-bold text-muted hover:text-ink" onClick={() => setHistory((v) => !v)} aria-expanded={history}>
              <History className="size-4" /> {history ? 'Hide' : 'Show'} the back and forth ({earlier.length})
            </button>
            {history && <ol className="grid gap-2 border-l-2 border-line pl-3">{earlier.map((x, i) => <Line key={i} x={x} />)}</ol>}
          </div>
        )}
        <div className="flex flex-wrap gap-2 pt-1">
          <button type="button" className="btn btn-brand" onClick={() => go(true)} disabled={send.isPending}>
            <Check className="size-4" /> Approve
          </button>
          <button type="button" className={cn('btn btn-ghost', changing && 'ring-2 ring-brand')} onClick={() => setChanging((v) => !v)} aria-expanded={changing}>
            <PencilLine className="size-4" /> Ask for changes
          </button>
        </div>
        {changing && (
          <div className="grid gap-2">
            <textarea className="field" rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What would you like changed?" maxLength={2000} autoFocus />
            <button type="button" className="btn btn-brand justify-self-start" onClick={() => go(false)} disabled={!note.trim() || send.isPending}>
              Send the changes
            </button>
          </div>
        )}
      </div>
    </article>
  )
}

export default function ApprovalsPage() {
  const { data, isLoading } = useQuery({ queryKey: ['approvals'], queryFn: getApprovals })
  return (
    <>
      <div>
        <h1 className="text-2xl font-black sm:text-3xl">Approvals</h1>
        <p className="text-sm text-muted">Have a look before it goes out — approve it, or tell us what to change.</p>
      </div>
      {isLoading || !data ? (
        <Loading />
      ) : (
        <>
          <Section title={data.waiting.length ? `Waiting for you (${data.waiting.length})` : undefined}>
            {data.waiting.length ? data.waiting.map((a) => <Card key={a._id} a={a} />) : <Empty>Nothing waiting for your approval — you’re all caught up.</Empty>}
          </Section>
          {data.answered.length > 0 && (
            <Section title="Answered lately">
              <ul className="card divide-y divide-line">
                {data.answered.map((x) => (
                  <li key={x._id} className="flex flex-wrap items-start gap-3 p-3">
                    <TypeIcon type={x.type} className="mt-0.5 size-4 shrink-0 text-brand" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{x.label}</span>
                        <Pill>{x.answer.kind === 'approved' ? 'Approved' : 'Changes asked'}</Pill>
                        {x.state !== 'Waiting for your approval' && <span className="text-xs text-muted">Now: {x.state.toLowerCase()}</span>}
                      </div>
                      <p className="text-xs text-muted">
                        {x.answer.fromPortal ? x.answer.by : `Noted by ${x.answer.by} from our team`} · {fmtDay(x.answer.at)}
                        {x.versions > 1 ? ` · ${x.versions} versions` : ''}
                      </p>
                      {x.answer.note && <p className="mt-1 text-sm">“{x.answer.note}”</p>}
                    </div>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </>
      )}
    </>
  )
}
