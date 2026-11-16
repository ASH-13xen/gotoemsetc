import { useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { ArrowLeft, CheckCircle2, Loader2, Printer, UserRoundCog } from 'lucide-react'
import { errorMessage, handOver, markHandoverRead, type HandoverSheet } from '@/api/hub.api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { CmsNav } from '@/components/hub/CmsNav'
import { Empty, fmtDate, fmtDay, fmtWhen } from '@/components/hub/bits'
import { useClientOptions, useHandover, useHubMutation } from '@/hooks/useHub'

// The handover sheet: one page with everything a new SMM or CM needs to take
// a client over — read from the same records as the client file, never a
// copy. "Print" prints only the sheet, even inside the main app's shell.
// Handing over sets the new point of contact, tells them, and asks them to
// say when they've read it.

const PRINT_CSS = `@media print {
  body * { visibility: hidden !important; }
  [data-print-root], [data-print-root] * { visibility: visible !important; }
  [data-print-root] { position: absolute; inset: 0 auto auto 0; width: 100%; padding: 0 !important; }
  [data-no-print] { display: none !important; }
}`

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-2 break-inside-avoid border-t border-border pt-4">
      <h2 className="text-[11px] font-extrabold tracking-[0.14em] text-muted-foreground uppercase">{title}</h2>
      {children}
    </section>
  )
}
const Line = ({ label, children }: { label: string; children: ReactNode }) =>
  children ? (
    <p className="text-sm">
      <span className="text-muted-foreground">{label}: </span>
      {children}
    </p>
  ) : null

function HandOverDialog({ s, onOpenChange }: { s: HandoverSheet; onOpenChange: (v: boolean) => void }) {
  const clientId = s.file.client._id
  const { data: options } = useClientOptions(clientId)
  const [to, setTo] = useState('')
  const [note, setNote] = useState('')
  const save = useHubMutation(() => handOver(clientId, to, note.trim() || undefined))
  const current = s.file.pointOfContact?._id
  const people = (options?.people || []).filter((p) => p._id !== current)
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Hand {s.file.client.name} over</DialogTitle>
          <DialogDescription>They become the point of contact — in the CMS and in the client’s portal — and are asked to read this sheet.</DialogDescription>
        </DialogHeader>
        <label className="grid gap-1">
          <span className="text-xs font-semibold">To</span>
          <select value={to} onChange={(e) => setTo(e.target.value)} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
            <option value="">Choose someone…</option>
            {people.map((p) => (
              <option key={p._id} value={p._id}>
                {p.name}
                {p.designation ? ` — ${p.designation}` : ''}
                {p.inTeam ? '' : ' (another team)'}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          <span className="text-xs font-semibold">What they should know</span>
          <Textarea rows={5} value={note} onChange={(e) => setNote(e.target.value)} placeholder="How they like to work, what is sensitive, what is promised…" maxLength={4000} />
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!to || save.isPending}
            onClick={() =>
              save
                .mutateAsync(undefined)
                .then(() => {
                  toast.success('Handed over — they’ve been told')
                  onOpenChange(false)
                })
                .catch((err) => toast.error(errorMessage(err, 'Could not hand it over')))
            }
          >
            {save.isPending && <Loader2 className="size-4 animate-spin" />}
            Hand over
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default function HandoverPage() {
  const { id } = useParams()
  const { data: s, isLoading, isError } = useHandover(id)
  const [handing, setHanding] = useState(false)
  const read = useHubMutation(() => markHandoverRead(id!))
  return (
    <>
      <style>{PRINT_CSS}</style>
      <div data-no-print>
        <CmsNav />
      </div>
      <main className="mx-auto grid w-full max-w-4xl gap-4 px-4 py-5 sm:px-6">
        <div data-no-print className="flex flex-wrap items-center justify-between gap-2">
          <Link to={`/clients/${id}`} className="inline-flex w-fit items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-3.5" /> The client file
          </Link>
          {s && (
            <div className="flex flex-wrap gap-2">
              {s.can.handOver && (
                <Button size="sm" variant="outline" onClick={() => setHanding(true)}>
                  <UserRoundCog className="size-4" /> Hand over…
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => window.print()}>
                <Printer className="size-4" /> Print or save as PDF
              </Button>
            </div>
          )}
        </div>
        {isLoading ? (
          <Skeleton className="h-96 rounded-2xl" />
        ) : isError || !s ? (
          <Empty>This client isn't one of yours, or it no longer exists.</Empty>
        ) : (
          <>
            {s.toRead && (
              <div data-no-print className="flex flex-wrap items-center gap-3 rounded-2xl border border-primary/40 bg-primary/8 p-4">
                <p className="min-w-0 flex-1 text-sm">
                  <b>{s.handovers[0]?.by || 'Someone'}</b> handed {s.file.client.name} over to you. Read it through, then say so.
                </p>
                <Button size="sm" onClick={() => read.mutateAsync(undefined).then(() => toast.success('Noted — it’s yours')).catch((err) => toast.error(errorMessage(err, 'Could not save that')))} disabled={read.isPending}>
                  {read.isPending ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />} I’ve read it
                </Button>
              </div>
            )}
            <article data-print-root className="grid gap-4 rounded-2xl border border-border bg-card p-5 sm:p-7">
              <header className="grid gap-1">
                <p className="text-[11px] font-extrabold tracking-[0.14em] text-muted-foreground uppercase">Handover sheet · {fmtDate(s.generatedAt)}</p>
                <h1 className="text-3xl font-black tracking-tight">{s.file.client.name}</h1>
                <p className="text-sm text-muted-foreground">
                  {s.file.team ? s.file.team.title : 'No team yet'} · Point of contact: {s.file.pointOfContact?.name || 'not set'} · With us since {fmtDate(s.file.client.since)}
                </p>
              </header>
              {s.handovers[0]?.note && (
                <div className="rounded-xl bg-amber-500/10 p-3 text-sm">
                  <p className="mb-1 text-xs font-bold text-amber-900">
                    From {s.handovers[0].by}, {fmtDay(s.handovers[0].at)}
                  </p>
                  <p className="whitespace-pre-wrap">{s.handovers[0].note}</p>
                </div>
              )}

              <Block title="Who they are">
                <Line label="Brand">{s.file.client.brandName}</Line>
                <Line label="Instagram">{s.file.client.instagramHandle}</Line>
                <Line label="Website">{s.file.client.website}</Line>
                <Line label="About the brand">{s.file.client.aboutBrand}</Line>
                <Line label="About the client">{s.file.client.aboutClient}</Line>
                <Line label="What they expect">{s.file.client.expectations}</Line>
              </Block>

              <Block title="Their people">
                {s.file.client.contacts.length ? (
                  <ul className="grid gap-1 text-sm sm:grid-cols-2">
                    {s.file.client.contacts.map((c) => (
                      <li key={c._id}>
                        <b>{c.name}</b>
                        {c.isPrimary ? ' (main)' : ''}
                        {c.role ? ` — ${c.role}` : ''}
                        <span className="block text-xs text-muted-foreground">{[c.phone, c.email].filter(Boolean).join(' · ')}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">No contacts noted.</p>
                )}
              </Block>

              <Block title="Our people">
                {s.file.teamHeads.length > 0 && <Line label="Team heads">{s.file.teamHeads.map((h) => h.name).join(', ')}</Line>}
                {s.file.people
                  .filter((p) => p.people.length)
                  .map((p) => (
                    <Line key={p.role} label={p.label}>
                      {p.people.map((x) => x.name).join(', ')}
                    </Line>
                  ))}
              </Block>

              <Block title={s.file.month ? `This month — ${s.file.month.label}` : 'This month'}>
                {s.file.month ? (
                  <>
                    <p className="text-sm">
                      {s.file.month.posted} of {s.file.month.promised} posted · {s.file.month.made} made
                    </p>
                    <ul className="grid gap-0.5 text-sm sm:grid-cols-2">
                      {s.file.month.types.map((t) => (
                        <li key={t.key}>
                          {t.label}: {t.posted}/{t.promised} posted{t.inProgress ? `, ${t.inProgress} in progress` : ''}
                          {t.toStart ? `, ${t.toStart} to start` : ''}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">No plan for this month.</p>
                )}
                {s.file.upcoming.length > 0 && (
                  <Line label="Going out next">
                    {s.file.upcoming
                      .slice(0, 5)
                      .map((t) => `${t.title} (${fmtDay(t.scheduledFor)})`)
                      .join(' · ')}
                  </Line>
                )}
              </Block>

              <Block title="Open on our side and theirs">
                {s.file.points.length + s.file.requests.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nothing open.</p>
                ) : (
                  <ul className="grid gap-1 text-sm">
                    {s.file.points.map((p) => (
                      <li key={p._id}>
                        <span className="font-semibold">{p.owner === 'client' ? `Theirs${p.clientOwner ? ` (${p.clientOwner})` : ''}` : 'Ours'}:</span> {p.text}
                        <span className="text-xs text-muted-foreground"> — open {p.ageDays ?? 0} days{p.meeting ? `, from ${p.meeting.title}` : ''}</span>
                      </li>
                    ))}
                    {s.file.requests.map((r) => (
                      <li key={r._id}>
                        <span className="font-semibold">Their request:</span> {r.text}
                        <span className="text-xs text-muted-foreground"> — open {r.ageDays ?? 0} days</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Block>

              <Block title="Approvals">
                {s.approvals.ready.length + s.approvals.waiting.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nothing to send or waiting on the client.</p>
                ) : (
                  <>
                    {s.approvals.ready.length > 0 && <Line label="Ready to send">{s.approvals.ready.map((a) => a.typeLabel).join(', ')}</Line>}
                    {s.approvals.waiting.length > 0 && <Line label="With the client">{s.approvals.waiting.map((a) => `${a.typeLabel} (${a.waitingDays ?? 0} days)`).join(', ')}</Line>}
                  </>
                )}
              </Block>

              <Block title="Meetings and MOMs">
                <Line label="Next">{s.file.meetings.next ? `${s.file.meetings.next.title || 'Meeting'} — ${fmtWhen(s.file.meetings.next.scheduledAt)}` : 'none booked'}</Line>
                {s.moms.map((m) => (
                  <div key={m._id} className="text-sm">
                    <p className="font-semibold">
                      {m.title} · {fmtDay(m.scheduledAt)}
                    </p>
                    {m.summary && <p className="whitespace-pre-wrap text-muted-foreground">{m.summary}</p>}
                    {m.decisions.length > 0 && (
                      <ul className="ml-4 list-disc">
                        {m.decisions.map((d, i) => (
                          <li key={i}>{d}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </Block>

              <Block title="Onboarding and the vault">
                <Line label="Onboarding">{s.onboarding.started ? (s.onboarding.complete ? 'complete' : `${s.onboarding.done} of ${s.onboarding.total} steps done`) : 'no checklist'}</Line>
                <Line label="Logins in the vault">{s.vault.filter((v) => v.kind === 'login').map((v) => v.label).join(', ') || 'none'}</Line>
                <Line label="Documents">{s.vault.filter((v) => v.kind === 'document').map((v) => v.label).join(', ') || 'none'}</Line>
                <p className="text-xs text-muted-foreground">Passwords are in the vault — ask admin or the CEO. The client has them in their portal too.</p>
              </Block>

              {s.handovers.length > 0 && (
                <Block title="Handed over before">
                  <ul className="grid gap-1 text-sm">
                    {s.handovers.map((h) => (
                      <li key={h._id}>
                        {fmtDay(h.at)}: {h.from ? `${h.from} → ` : ''}
                        <b>{h.to}</b>, by {h.by}
                        <span className="text-xs text-muted-foreground"> — {h.readAt ? `read ${fmtDay(h.readAt)}` : 'not read yet'}</span>
                      </li>
                    ))}
                  </ul>
                </Block>
              )}
            </article>
            {handing && <HandOverDialog s={s} onOpenChange={setHanding} />}
          </>
        )}
      </main>
    </>
  )
}
