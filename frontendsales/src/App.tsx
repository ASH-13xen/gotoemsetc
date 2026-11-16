import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Routes, Route } from 'react-router-dom'
import { Toaster } from 'sonner'

import { ErrorBoundary } from '@/components/ErrorBoundary'
import { AuthProvider } from '@/context/AuthContext'
import { RequireAuth } from '@/components/auth/RequireAuth'
import LoginPage from '@/pages/LoginPage'
import ClientsPage from '@/pages/cms/ClientsPage'
import ClientPage from '@/pages/cms/ClientPage'
import PointsPage from '@/pages/cms/PointsPage'
import TatPage from '@/pages/cms/TatPage'
import CalendarPage from '@/pages/cms/CalendarPage'
import TodayPage from '@/pages/cms/TodayPage'
import ApprovalsPage from '@/pages/cms/ApprovalsPage'
import HandoverPage from '@/pages/cms/HandoverPage'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false },
  },
})

interface AppProps {
  // Set when mounted inside frontendall's shell ("/cms") so this app's
  // internal routes resolve under that prefix instead of the domain root.
  basename?: string
}

// The CMS — client files, meetings and MOMs, client requests and TAT
// (backend services/hub). It works on the same clients, month plans and
// tickets as Task Management, which it links into. Who sees which client
// (their team's; every client for the CEO, admin and the Team Lead) is
// decided by the server.
export default function App({ basename }: AppProps = {}) {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <BrowserRouter basename={basename}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/" element={<RequireAuth><ClientsPage /></RequireAuth>} />
              <Route path="/clients/:id" element={<RequireAuth><ClientPage /></RequireAuth>} />
              <Route path="/clients/:id/handover" element={<RequireAuth><HandoverPage /></RequireAuth>} />
              <Route path="/points" element={<RequireAuth><PointsPage /></RequireAuth>} />
              <Route path="/tat" element={<RequireAuth><TatPage /></RequireAuth>} />
              <Route path="/calendar" element={<RequireAuth><CalendarPage /></RequireAuth>} />
              <Route path="/today" element={<RequireAuth><TodayPage /></RequireAuth>} />
              <Route path="/approvals" element={<RequireAuth><ApprovalsPage /></RequireAuth>} />
              {/* The old Client Management's calendar pages. */}
              <Route path="/calendars/*" element={<Navigate to="/" replace />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
          <Toaster richColors position="top-right" />
        </AuthProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  )
}
