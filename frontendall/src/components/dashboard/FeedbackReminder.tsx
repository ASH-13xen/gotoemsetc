import { Link } from 'react-router-dom'
import { Moon, Quote } from 'lucide-react'
import { useFeedbackStatus } from '@/hooks/useFeedback'
import { useAuth } from '@/hooks/useAuth'

// On every dashboard view: a Black Day on now (or coming in the next few
// days), and this month's testimonials still to give. Nothing when all done.
const timeText = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
const dayText = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })

export function FeedbackReminder() {
  const { user } = useAuth()
  // Only people feedback is asked of: an employee's login, or the CEO's.
  const takesPart = Boolean(user?.employeeLink) || user?.role === 'ceo'
  const { data } = useFeedbackStatus(takesPart)
  if (!takesPart || !data) return null
  const live = data.blackDay.live
  const upcoming = data.blackDay.upcoming
  const t = data.testimonials
  const testimonialsLeft = Math.max(0, t.required - t.given)
  if (!live && !upcoming && !testimonialsLeft) return null
  return (
    <div className="grid gap-3">
      {live && (
        <Link to="/feedback" className="flex flex-wrap items-center gap-3 rounded-2xl bg-zinc-950 px-4 py-3 text-zinc-50 shadow-md transition-colors hover:bg-zinc-900">
          <span className="relative flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/10">
            <Moon className="size-4" />
            <span className="absolute -top-0.5 -right-0.5 size-2.5 animate-pulse rounded-full bg-red-500" />
          </span>
          <span className="min-w-0 flex-1 text-sm">
            <span className="font-bold">Black Day is on until {timeText(live.endsAt)}.</span>{' '}
            <span className="text-zinc-300">
              {live.given >= live.minPeople
                ? `You’ve written to ${live.given} — you can still write to more.`
                : `Give anonymous feedback to at least ${live.minPeople} people — you’ve written to ${live.given}.`}
            </span>
          </span>
          <span className="shrink-0 rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-zinc-950">Write now</span>
        </Link>
      )}
      {!live && upcoming && (
        <Link to="/feedback" className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 transition-colors hover:bg-secondary/40">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-zinc-950 text-zinc-50">
            <Moon className="size-4" />
          </span>
          <span className="min-w-0 flex-1 text-sm">
            <span className="font-bold">Black Day is on {dayText(upcoming.startsAt)}, {timeText(upcoming.startsAt)} – {timeText(upcoming.endsAt)}.</span>{' '}
            <span className="text-muted-foreground">Two hours to give anonymous feedback to at least {upcoming.minPeople} people.</span>
          </span>
        </Link>
      )}
      {testimonialsLeft > 0 && (
        <Link to="/feedback?tab=testimonials" className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 transition-colors hover:bg-amber-500/15">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-800">
            <Quote className="size-4" />
          </span>
          <span className="min-w-0 flex-1 text-sm text-amber-950">
            <span className="font-bold">
              {testimonialsLeft} testimonial{testimonialsLeft === 1 ? '' : 's'} still to give this month.
            </span>{' '}
            <span className="text-amber-900/80">Everyone gives {t.required} a month — you’ve given {t.given}.</span>
          </span>
          <span className="shrink-0 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white">Write one</span>
        </Link>
      )}
    </div>
  )
}
