import { CmsNav } from '@/components/hub/CmsNav'
import { CalendarView } from '@/components/hub/CalendarView'

// The content calendar — every client you look after, or one team's
// together, a month at a time.
export default function CalendarPage() {
  return (
    <>
      <CmsNav />
      <main className="mx-auto grid w-full max-w-7xl gap-4 px-4 py-5 sm:px-6">
        <div>
          <p className="text-xs font-semibold text-muted-foreground">CMS</p>
          <h1 className="text-2xl font-black tracking-tight">Calendar</h1>
          <p className="text-sm text-muted-foreground">What goes out when. Drag a post onto a day — its ticket in Task Management moves with it, and its due date follows.</p>
        </div>
        <CalendarView />
      </main>
    </>
  )
}
