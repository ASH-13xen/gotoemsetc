import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, AtSign, CalendarPlus, ClipboardList, Globe, MessageSquarePlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { CmsNav } from '@/components/hub/CmsNav'
import { ClientAvatar, Empty, fmtDate } from '@/components/hub/bits'
import { MeetingDialog } from '@/components/hub/MeetingDialog'
import { RequestDialog } from '@/components/hub/RequestDialog'
import { Overview } from '@/components/hub/file/Overview'
import { MeetingsTab, RequestsTab, ShootsTab, TimelineTab, WorkTab } from '@/components/hub/file/Tabs'
import { CalendarView } from '@/components/hub/CalendarView'
import { PortalTab } from '@/components/hub/file/PortalTab'
import { ApprovalsBoard } from '@/components/hub/Approvals'
import { OnboardingTab } from '@/components/hub/file/OnboardingTab'
import { VaultTab } from '@/components/hub/file/VaultTab'
import { useClientFile } from '@/hooks/useHub'
import { cn } from '@/lib/utils'

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'calendar', label: 'Calendar' },
  { key: 'approvals', label: 'Approvals' },
  { key: 'meetings', label: 'Meetings & MOMs' },
  { key: 'requests', label: 'Requests' },
  { key: 'work', label: 'Work' },
  { key: 'shoots', label: 'Shoots' },
  { key: 'timeline', label: 'Timeline' },
  { key: 'onboarding', label: 'Onboarding' },
  { key: 'portal', label: 'Portal' },
  // admin and the CEO only
  { key: 'vault', label: 'Vault' },
] as const
type Tab = (typeof TABS)[number]['key']

// A client's file in the CMS — everything a new SMM or CM needs to take over:
// who they are and who we deal with, our team and point of contact (now and
// before), this month's work, what is open on both sides, every meeting and
// MOM, requests, work, shoots, and the timeline.
export default function ClientPage() {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const asked = (TABS.find((t) => t.key === params.get('tab'))?.key || 'overview') as Tab
  const go = (t: Tab) => setParams(t === 'overview' ? {} : { tab: t }, { replace: true })
  const { data: f, isLoading, isError } = useClientFile(id)
  // The vault is for admin and the CEO only — anyone else lands on the overview.
  const tab: Tab = asked === 'vault' && !f?.can.vault ? 'overview' : asked
  const [dlg, setDlg] = useState<null | 'meeting' | 'request'>(null)

  return (
    <>
      <CmsNav />
      <main className="mx-auto grid w-full max-w-7xl gap-4 px-4 py-5 sm:px-6">
        <Link to="/" className="inline-flex w-fit items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" /> Clients
        </Link>
        {isLoading ? (
          <Skeleton className="h-32 rounded-2xl" />
        ) : isError || !f ? (
          <Empty>This client isn't one of yours, or it no longer exists.</Empty>
        ) : (
          <>
            <section className="flex flex-wrap items-center gap-4 rounded-2xl border border-border bg-card p-4">
              <ClientAvatar name={f.client.name} logoUrl={f.client.logoUrl} size="lg" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-black tracking-tight">{f.client.name}</h1>
                  {f.client.plan && <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-bold capitalize">{f.client.plan}</span>}
                  {f.client.workPaused && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-800">Paused</span>}
                </div>
                <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
                  {f.client.brandName && f.client.brandName !== f.client.name && <span>{f.client.brandName}</span>}
                  <span>{f.team ? f.team.title : 'No team yet'}</span>
                  {f.pointOfContact && <span>Point of contact: {f.pointOfContact.name}</span>}
                  {f.client.instagramHandle && (
                    <a href={`https://instagram.com/${f.client.instagramHandle.replace(/^@/, '')}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 hover:text-foreground">
                      <AtSign className="size-3.5" />
                      {f.client.instagramHandle.replace(/^@/, '')}
                    </a>
                  )}
                  {f.client.website && (
                    <a href={/^https?:/.test(f.client.website) ? f.client.website : `https://${f.client.website}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 hover:text-foreground">
                      <Globe className="size-3.5" /> Website
                    </a>
                  )}
                  <span className="text-xs">With us since {fmtDate(f.client.since)}</span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" asChild>
                  <Link to={`/clients/${f.client._id}/handover`}>
                    <ClipboardList className="size-4" /> Handover sheet
                  </Link>
                </Button>
                <Button size="sm" variant="outline" onClick={() => setDlg('request')}>
                  <MessageSquarePlus className="size-4" /> Log a request
                </Button>
                <Button size="sm" onClick={() => setDlg('meeting')}>
                  <CalendarPlus className="size-4" /> Book a meeting
                </Button>
              </div>
            </section>
            {f.handoverToRead && (
              <Link to={`/clients/${f.client._id}/handover`} className="flex items-center gap-3 rounded-2xl border border-primary/40 bg-primary/8 p-3 text-sm hover:bg-primary/12">
                <ClipboardList className="size-5 shrink-0 text-primary" />
                <span className="min-w-0 flex-1">
                  <b>{f.client.name} was handed over to you.</b> Read its handover sheet, then say so.
                </span>
              </Link>
            )}
            <nav aria-label="Client file" className="-mx-1 flex gap-1 overflow-x-auto px-1">
              {TABS.filter((t) => t.key !== 'vault' || f.can.vault).map((t) => {
                const n =
                  t.key === 'meetings'
                    ? f.meetings.momDue
                    : t.key === 'requests'
                      ? f.requests.length
                      : t.key === 'onboarding' && f.onboarding.started && !f.onboarding.complete
                        ? (f.onboarding.total || 0) - (f.onboarding.done || 0)
                        : 0
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => go(t.key)}
                    aria-current={tab === t.key ? 'page' : undefined}
                    className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-semibold', tab === t.key ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-secondary hover:text-foreground')}
                  >
                    {t.label}
                    {n > 0 && <span className={cn('rounded-full px-1.5 text-[10px] font-extrabold', t.key === 'meetings' ? 'bg-amber-500 text-white' : tab === t.key ? 'bg-background/20' : 'bg-secondary')}>{n}</span>}
                  </button>
                )
              })}
            </nav>
            {tab === 'overview' && <Overview f={f} onBook={() => setDlg('meeting')} onRequest={() => setDlg('request')} onMeetings={() => go('meetings')} />}
            {tab === 'calendar' && <CalendarView clientId={f.client._id} />}
            {tab === 'approvals' && <ApprovalsBoard clientId={f.client._id} />}
            {tab === 'meetings' && <MeetingsTab clientId={f.client._id} clientName={f.client.name} onBook={() => setDlg('meeting')} />}
            {tab === 'requests' && <RequestsTab clientId={f.client._id} onRequest={() => setDlg('request')} />}
            {tab === 'work' && <WorkTab clientId={f.client._id} />}
            {tab === 'shoots' && <ShootsTab clientId={f.client._id} />}
            {tab === 'timeline' && <TimelineTab clientId={f.client._id} />}
            {tab === 'portal' && <PortalTab clientId={f.client._id} />}
            {tab === 'onboarding' && <OnboardingTab clientId={f.client._id} clientName={f.client.name} />}
            {tab === 'vault' && f.can.vault && <VaultTab clientId={f.client._id} />}
            {dlg === 'meeting' && <MeetingDialog clientId={f.client._id} open onOpenChange={(v) => !v && setDlg(null)} onSaved={(m) => (m.isLogged ? go('meetings') : undefined)} />}
            {dlg === 'request' && <RequestDialog clientId={f.client._id} open onOpenChange={(v) => !v && setDlg(null)} />}
          </>
        )}
      </main>
    </>
  )
}
