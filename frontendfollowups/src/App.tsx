import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Routes, Route } from 'react-router-dom'
import { Toaster } from 'sonner'

import { ErrorBoundary } from '@/components/ErrorBoundary'
import { AuthProvider } from '@/context/AuthContext'
import { RequireAuth } from '@/components/auth/RequireAuth'
import LoginPage from '@/pages/LoginPage'
import TicketsBoardPage from '@/pages/TicketsBoardPage'
import TicketPage from '@/pages/TicketPage'
import SubmittedPage from '@/pages/SubmittedPage'
import AnalysisPage from '@/pages/AnalysisPage'
import { CalendarItemPage, StoriesPage } from '@/pages/CalendarTicketPages'
import TimePage from '@/pages/TimePage'
import ShootsPage from '@/pages/ShootsPage'
import ValuePage from '@/pages/ValuePage'
import { ClientMonthPage, ClientsPage } from '@/pages/ClientsPage'
import CalendarPage from '@/pages/CalendarPage'
import TodoPage from '@/pages/TodoPage'
import MyWorkPage from '@/pages/MyWorkPage'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false },
  },
})

interface AppProps {
  // Set when mounted inside frontendall's shell (e.g. "/followups") so this
  // app's internal routes resolve under that prefix instead of the domain root.
  basename?: string
}

// Task Management — tickets (see backend services/ticket.service.js), client
// work, shoots, time and the calendar (the meetings week and the due-tickets
// month, once the main app's Weekly and Task Calendars). The old
// personal/team/event task screens were replaced; their records are untouched
// in the database.
export default function App({ basename }: AppProps = {}) {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <BrowserRouter basename={basename}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              {/* Task Management opens on My work. */}
              <Route path="/" element={<Navigate to="/my-work" replace />} />
              <Route path="/my-work" element={<RequireAuth><MyWorkPage /></RequireAuth>} />

              <Route path="/tickets" element={<RequireAuth><TicketsBoardPage /></RequireAuth>} />
              <Route path="/tickets/:id" element={<RequireAuth><TicketPage /></RequireAuth>} />
              {/* Meetings by the week and due tickets by the month (?view=week|month). */}
              <Route path="/calendar" element={<RequireAuth><CalendarPage /></RequireAuth>} />
              {/* To-do lists — a host's lists, shared with members. */}
              <Route path="/todos" element={<RequireAuth><TodoPage /></RequireAuth>} />
              <Route path="/calendar/items/:id" element={<RequireAuth><CalendarItemPage /></RequireAuth>} />
              <Route path="/calendar/stories/:id" element={<RequireAuth><StoriesPage /></RequireAuth>} />
              <Route path="/submitted" element={<RequireAuth><SubmittedPage /></RequireAuth>} />
              <Route path="/analysis" element={<RequireAuth><AnalysisPage /></RequireAuth>} />
              <Route path="/clients" element={<RequireAuth><ClientsPage /></RequireAuth>} />
              <Route path="/clients/:id" element={<RequireAuth><ClientMonthPage /></RequireAuth>} />
              <Route path="/shoots" element={<RequireAuth><ShootsPage /></RequireAuth>} />
              <Route path="/time" element={<RequireAuth><TimePage /></RequireAuth>} />
              <Route path="/value" element={<RequireAuth><ValuePage /></RequireAuth>} />
              {/* Old task links land on the board. */}
              <Route path="*" element={<Navigate to="/tickets" replace />} />
            </Routes>
          </BrowserRouter>
          <Toaster richColors position="top-right" />
        </AuthProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  )
}
