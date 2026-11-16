import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowRight, BadgeCheck, CalendarClock, Check, ExternalLink, Film, Image as ImageIcon, Sparkles, Video } from 'lucide-react'
import { answerMom, getHome, markNeed, type Home as HomeData, type Me, type Post } from '@/lib/api'
import { errorText, keepClient } from '@/lib/portal'
import { Empty, Loading, Pill, Section, cn, fmtDay, fmtTime, fmtWhen, relDay, useWho } from '@/components/ui'
import { Logo } from '@/components/Shell'
import { SKINS } from '@/skins'
import { slug } from '@/lib/portal'

const TypeIcon = ({ type, className }: { type: string | null; className?: string }) => (type === 'reels' ? <Film className={className} /> : type === 'posts' ? <ImageIcon className={className} /> : <Sparkles className={className} />)

function MonthBlock({ h }: { h: HomeData }) {
  return (
    <div className="card grid gap-3 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-extrabold">{h.month.label}</h3>
        <span className="text-sm text-muted">
          <b className="text-ink">{h.month.posted}</b> of {h.month.total} posted
        </span>
      </div>
      {h.month.types.length ? (
        h.month.types.map((t) => (
          <div key={t.key} className="grid gap-1">
            <div className="flex justify-between text-xs">
              <span className="font-semibold">{t.label}</span>
              <span className="text-muted">
                {t.posted} posted{t.scheduled ? ` · ${t.scheduled} scheduled` : ''} · {t.total}
              </span>
            </div>
            <div className="flex h-2 overflow-hidden rounded-full bg-ink/8">
              <span className="h-full bg-brand" style={{ width: `${(t.posted / Math.max(1, t.total)) * 100}%` }} />
              <span className="h-full bg-accent" style={{ width: `${(t.scheduled / Math.max(1, t.total)) * 100}%` }} />
            </div>
          </div>
        ))
      ) : (
        <p className="text-sm text-muted">This month’s plan is being set.</p>
      )}
    </div>
  )
}

function UpNext({ posts, wide = false }: { posts: Post[]; wide?: boolean }) {
  if (!posts.length) return <Empty>Nothing is scheduled to go out yet.</Empty>
  return (
    <ul className={cn('grid gap-2', wide && 'sm:grid-cols-2')}>
      {posts.map((p) => (
        <li key={p._id} className="card flex items-start gap-3 p-3">
          <div className="grid w-14 shrink-0 place-items-center rounded-[calc(var(--radius)*0.6)] bg-wash py-1.5 text-center">
            <span className="text-[10px] font-bold text-muted uppercase">{p.postAt ? relDay(p.postAt) : ''}</span>
            <TypeIcon type={p.type} className="my-0.5 size-4 text-brand" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold">{p.label}</span>
              <Pill>{p.state}</Pill>
            </div>
            <p className="text-xs text-muted">{p.postAt ? fmtWhen(p.postAt) : ''}</p>
            {p.caption && <p className="mt-1 line-clamp-2 text-sm">{p.caption}</p>}
          </div>
        </li>
      ))}
    </ul>
  )
}

function Needs({ h }: { h: HomeData }) {
  const qc = useQueryClient()
  const who = useWho()
  const done = useMutation({ mutationFn: ({ id, name }: { id: string; name: string }) => markNeed(id, { done: true, name }), onSuccess: () => qc.invalidateQueries() })
  if (!h.needFromYou.length) return <Empty>Nothing needed from you right now — thank you!</Empty>
  return (
    <ul className="grid gap-2">
      {h.needFromYou.map((n) => (
        <li key={n._id} className="card flex items-center gap-3 p-3">
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{n.text}</p>
            <p className="text-xs text-muted">
              {n.who ? `${n.who} · ` : ''}agreed {fmtDay(n.since)}
              {n.dueAt ? ` · by ${fmtDay(n.dueAt)}` : ''}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost h-9 shrink-0"
            onClick={() =>
              who((name) =>
                done
                  .mutateAsync({ id: n._id, name })
                  .then(() => toast.success('Thanks — we’ve been told'))
                  .catch((e) => toast.error(errorText(e, 'Could not mark it done')))
              )
            }
          >
            <Check className="size-4" /> Done
          </button>
        </li>
      ))}
    </ul>
  )
}

function Meetings({ h }: { h: HomeData }) {
  const qc = useQueryClient()
  const who = useWho()
  const agree = useMutation({ mutationFn: ({ id, name }: { id: string; name: string }) => answerMom(id, { agreed: true, name }), onSuccess: () => qc.invalidateQueries() })
  return (
    <div className="grid gap-2">
      {h.nextMeeting ? (
        <div className="card flex items-center gap-3 p-3">
          <CalendarClock className="size-5 shrink-0 text-brand" />
          <div className="min-w-0 flex-1">
            <p className="font-bold">{h.nextMeeting.title}</p>
            <p className="text-xs text-muted">
              {relDay(h.nextMeeting.scheduledAt)} · {fmtWhen(h.nextMeeting.scheduledAt)}
            </p>
          </div>
          {h.nextMeeting.meetingLink && (
            <a href={h.nextMeeting.meetingLink} target="_blank" rel="noreferrer" className="btn btn-brand h-9">
              <Video className="size-4" /> Join
            </a>
          )}
        </div>
      ) : (
        <p className="card p-3 text-sm text-muted">No meeting booked.</p>
      )}
      {h.lastMom && (
        <div className="card grid gap-2 p-3">
          <p className="text-sm">
            Notes of <b>{h.lastMom.title}</b> ({fmtDay(h.lastMom.scheduledAt)})
          </p>
          {h.lastMom.ack ? (
            <p className="text-xs text-muted">
              {h.lastMom.ack.agreed ? 'Agreed' : 'Answered'} by {h.lastMom.ack.name}
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn btn-brand h-9"
                onClick={() =>
                  who((name) =>
                    agree
                      .mutateAsync({ id: h.lastMom!._id, name })
                      .then(() => toast.success('Thank you'))
                      .catch((e) => toast.error(errorText(e, 'Could not send that')))
                  )
                }
              >
                <Check className="size-4" /> All agreed
              </button>
              <Link to={keepClient('/meetings')} className="btn btn-ghost h-9">
                Read them
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function Work({ posts, large = false }: { posts: Post[]; large?: boolean }) {
  if (!posts.length) return <Empty>Your posts will show here as they go out.</Empty>
  return (
    <ul className={cn('grid gap-3', large ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6')}>
      {posts.map((p) => (
        <li key={p._id} className="card grid overflow-hidden">
          <div className={cn('grid place-items-center bg-wash', large ? 'aspect-[4/5]' : 'aspect-square')}>
            <TypeIcon type={p.type} className={cn('text-brand', large ? 'size-10' : 'size-6')} />
          </div>
          <div className="grid gap-0.5 p-2.5">
            <p className="text-sm font-bold">{p.label}</p>
            <p className="text-[11px] text-muted">{p.postedAt ? fmtDay(p.postedAt) : ''}</p>
            {p.postedLink && (
              <a href={p.postedLink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-brand">
                View <ExternalLink className="size-3" />
              </a>
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}

// Something to look at before it goes out — at the top, whatever the layout.
function ToApprove({ h }: { h: HomeData }) {
  if (!h.toApprove) return null
  return (
    <Link to={keepClient('/approvals')} className="card flex items-center gap-3 p-4 ring-2 ring-accent hover:shadow-md">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-accent-ink">
        <BadgeCheck className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-extrabold">{h.toApprove === 1 ? '1 piece is waiting for your approval' : `${h.toApprove} pieces are waiting for your approval`}</span>
        <span className="block text-sm text-muted">Have a look — approve it, or tell us what to change.</span>
      </span>
      <ArrowRight className="size-5 shrink-0 text-brand" />
    </Link>
  )
}

function Stat({ label, value, hint, to }: { label: string; value: string | number; hint?: string; to?: string }) {
  const body = (
    <>
      <span className="eyebrow">{label}</span>
      <span className="font-heading text-3xl font-black">{value}</span>
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </>
  )
  return to ? (
    <Link to={keepClient(to)} className="card grid gap-1 p-4 hover:shadow-md">
      {body}
    </Link>
  ) : (
    <div className="card grid gap-1 p-4">{body}</div>
  )
}

// Home — the same things in every client's portal, laid out the way their look says.
export default function Home({ me }: { me: Me }) {
  const { data: h, isLoading } = useQuery({ queryKey: ['home'], queryFn: getHome })
  if (isLoading || !h) return <Loading />
  const t = me.theme
  const layout = t.layout
  // A bespoke top of the page, when this client has one (src/skins).
  const Bespoke = SKINS[slug]?.Hero

  if (layout === 'dashboard')
    return (
      <>
        {Bespoke ? (
          <Bespoke me={me} home={h} />
        ) : (
          <div>
            <p className="eyebrow">{h.month.label}</p>
            <h1 className="text-2xl font-black sm:text-3xl">{t.greeting}</h1>
          </div>
        )}
        <ToApprove h={h} />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Posted" value={`${h.month.posted}/${h.month.total}`} hint="this month" to="/work" />
          <Stat label="Going out next" value={h.upcoming.length} hint={h.upcoming[0]?.postAt ? fmtDay(h.upcoming[0].postAt) : 'nothing yet'} to="/calendar" />
          <Stat label="For you to do" value={h.needFromYou.length} to="/todo" />
          <Stat label="We’re working on" value={h.weAreOn} hint="from meetings and your asks" to="/meetings" />
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <Section title="This month">
            <MonthBlock h={h} />
          </Section>
          <Section title="Meetings">
            <Meetings h={h} />
          </Section>
          <Section title="Going out next">
            <UpNext posts={h.upcoming} />
          </Section>
          <Section title="We need from you">
            <Needs h={h} />
          </Section>
        </div>
      </>
    )

  if (layout === 'magazine')
    return (
      <>
        {Bespoke ? <Bespoke me={me} home={h} /> : <div className="grid gap-2 py-4 text-center">
          <p className="eyebrow">{h.month.label}</p>
          <h1 className="font-heading text-4xl leading-tight font-black sm:text-6xl">{t.greeting}</h1>
          <p className="text-muted">
            {h.month.posted} of {h.month.total} posted this month{h.upcoming[0]?.postAt ? ` · next on ${fmtDay(h.upcoming[0].postAt)}` : ''}
          </p>
        </div>}
        <ToApprove h={h} />
        <Section title="Just posted" action={<Link to={keepClient('/work')} className="inline-flex items-center gap-1 text-sm font-bold text-brand">All of it <ArrowRight className="size-4" /></Link>}>
          <Work posts={h.recent} large />
        </Section>
        <div className="grid gap-6 lg:grid-cols-3">
          <Section title="Going out next" className="lg:col-span-2">
            <UpNext posts={h.upcoming} wide />
          </Section>
          <Section title="We need from you">
            <Needs h={h} />
          </Section>
        </div>
        <Section title="Meetings">
          <Meetings h={h} />
        </Section>
      </>
    )

  // studio
  return (
    <>
      {Bespoke ? <Bespoke me={me} home={h} /> : <div
        className="relative overflow-hidden rounded-[var(--radius)] bg-brand p-6 text-brand-ink sm:p-10"
        style={t.heroUrl ? { backgroundImage: `linear-gradient(to top, rgba(0,0,0,.65), rgba(0,0,0,.15)), url(${t.heroUrl})`, backgroundSize: 'cover', backgroundPosition: 'center', color: '#fff' } : { backgroundImage: `linear-gradient(135deg, var(--brand), color-mix(in srgb, var(--brand) 55%, var(--accent)))` }}
      >
        <Logo me={me} size="lg" onBrand />
        <h1 className="mt-4 font-heading text-3xl font-black sm:text-5xl">{t.greeting}</h1>
        <p className="mt-2 text-sm font-semibold opacity-90">
          {h.month.posted} of {h.month.total} posted in {h.month.label.split(' ')[0]}
          {h.upcoming[0]?.postAt ? ` · next: ${h.upcoming[0].label}, ${relDay(h.upcoming[0].postAt).toLowerCase()} at ${fmtTime(h.upcoming[0].postAt)}` : ''}
        </p>
      </div>}
      <ToApprove h={h} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-6">
          <Section title="Going out next" action={<Link to={keepClient('/calendar')} className="inline-flex items-center gap-1 text-sm font-bold text-brand">Calendar <ArrowRight className="size-4" /></Link>}>
            <UpNext posts={h.upcoming} />
          </Section>
          <Section title="This month">
            <MonthBlock h={h} />
          </Section>
        </div>
        <div className="grid content-start gap-6">
          <Section title="We need from you">
            <Needs h={h} />
          </Section>
          <Section title="Meetings">
            <Meetings h={h} />
          </Section>
        </div>
      </div>
      <Section title="Just posted">
        <Work posts={h.recent} />
      </Section>
    </>
  )
}
