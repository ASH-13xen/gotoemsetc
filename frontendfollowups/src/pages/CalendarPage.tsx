import { useSearchParams } from 'react-router-dom'
import { TicketNav } from '@/components/layout/TicketNav'
import { calendarViewOf } from '@/components/calendar/CalendarSwitch'
import { LayerChips, useLayers } from '@/components/calendar/layers'
import WeekCalendarPage from '@/pages/calendar/WeekCalendarPage'
import MonthCalendarPage from '@/pages/calendar/MonthCalendarPage'
import AgendaView from '@/pages/calendar/AgendaView'
import TaskDaysView from '@/pages/calendar/TaskDaysView'

// Task Management's Calendar: Tasks (the task calendar — each person's days
// with their tasks in order, and the buffer; the default), Day and Week
// (meetings, events, blocked time and planned ticket time — once the Weekly
// Calendar), Month (due tickets — once the Task Calendar) and Agenda (the next
// two weeks as a list), switched with ?view=tasks|day|week|month|agenda. The
// switches choose what shows in the other views.
// Old /calendar and /task-calendar links are sent here by the main app.
export default function CalendarPage() {
  const [params] = useSearchParams()
  const view = calendarViewOf(params)
  const { layers, toggle } = useLayers()
  const chips = <LayerChips layers={layers} onToggle={toggle} className="mb-3" />
  return (
    <>
      <TicketNav />
      {view === 'tasks' ? (
        <main className="w-full">
          <TaskDaysView />
        </main>
      ) : view === 'week' || view === 'day' ? (
        <main className="w-full px-4 py-5 sm:px-6">
          {chips}
          <WeekCalendarPage key={view} layers={layers} singleDay={view === 'day'} />
        </main>
      ) : (
        <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6">
          {chips}
          {view === 'month' ? <MonthCalendarPage layers={layers} /> : <AgendaView layers={layers} />}
        </main>
      )}
    </>
  )
}
