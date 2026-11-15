import type { Quadrant } from '@/api/tickets.api'
import { cn } from '@/lib/utils'

// The Eisenhower matrix — important × urgent — for tickets (and to-dos). The
// box is shown by WHERE the filled square sits in a small 2×2, never by colour
// alone, so it never competes with the step colours.
export const QUADRANTS: { key: Quadrant; label: string; hint: string }[] = [
  { key: 'do', label: 'Do first', hint: 'Important · urgent' },
  { key: 'schedule', label: 'Schedule', hint: 'Important · not urgent' },
  { key: 'delegate', label: 'Delegate', hint: 'Urgent · not important' },
  { key: 'later', label: 'Later', hint: 'Neither' },
]
const CELL: Record<Quadrant, number> = { do: 0, schedule: 1, delegate: 2, later: 3 }
export const quadrantLabel = (q: Quadrant | null | undefined) => QUADRANTS.find((x) => x.key === q)?.label ?? 'Not sorted'

// The reminder that comes with choosing urgency by hand: something in
// Schedule (important, not urgent) that is due within two days — or already
// late — is flagged "Due soon", so it can be moved to Do first. It never
// moves by itself.
export const DUE_SOON_MS = 48 * 3_600_000
export function isDueSoon(q: Quadrant | null | undefined, dueAt: string | null | undefined, open: boolean) {
  if (q !== 'schedule' || !open || !dueAt) return false
  return new Date(dueAt).getTime() - Date.now() <= DUE_SOON_MS
}

export function QuadrantGlyph({ q, className, inverted = false }: { q: Quadrant | null | undefined; className?: string; inverted?: boolean }) {
  const on = q ? CELL[q] : -1
  const ink = inverted ? '#ffffff' : 'currentColor'
  return (
    <svg viewBox="0 0 14 14" className={cn('size-3.5 shrink-0', className)} role="img" aria-label={`Matrix: ${quadrantLabel(q)}`}>
      {[0, 1, 2, 3].map((i) => (
        <rect
          key={i}
          x={i % 2 ? 7.75 : 0.75}
          y={i > 1 ? 7.75 : 0.75}
          width={5.5}
          height={5.5}
          rx={1.2}
          fill={i === on ? ink : 'none'}
          stroke={i === on ? ink : inverted ? 'rgba(255,255,255,0.55)' : 'currentColor'}
          strokeOpacity={i === on || inverted ? 1 : 0.35}
          strokeWidth={1.1}
        />
      ))}
    </svg>
  )
}

// A small label with the glyph — "Do first", "Not sorted".
export function QuadrantBadge({ q, className }: { q: Quadrant | null | undefined; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-semibold text-foreground/80', !q && 'text-muted-foreground', className)}>
      <QuadrantGlyph q={q} className="size-3" />
      {quadrantLabel(q)}
    </span>
  )
}

// Pick a box (pick it again to clear it). `compact` drops the hints.
export function QuadrantPicker({ value, onChange, compact = false }: { value: Quadrant | null; onChange: (q: Quadrant | null) => void; compact?: boolean }) {
  return (
    <div className={cn('grid max-w-md grid-cols-2 gap-1.5', compact && 'max-w-xs gap-1')} role="group" aria-label="Important and urgent">
      {!compact && (
        <>
          <span className="text-center text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">Urgent</span>
          <span className="text-center text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">Not urgent</span>
        </>
      )}
      {QUADRANTS.map((x) => {
        const on = value === x.key
        return (
          <button
            key={x.key}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? null : x.key)}
            title={x.hint}
            className={cn(
              'flex items-center gap-2.5 rounded-xl border text-left transition',
              compact ? 'px-2.5 py-1.5' : 'px-3 py-2',
              on ? 'border-foreground bg-foreground text-background' : 'border-border bg-card hover:bg-secondary/60'
            )}
          >
            <QuadrantGlyph q={x.key} inverted={on} className={compact ? 'size-3.5' : 'size-4'} />
            <span className="grid leading-tight">
              <span className={cn('font-bold', compact ? 'text-xs' : 'text-[13px]')}>{x.label}</span>
              {!compact && <span className={cn('text-[11px]', on ? 'text-background/75' : 'text-muted-foreground')}>{x.hint}</span>}
            </span>
          </button>
        )
      })}
    </div>
  )
}
