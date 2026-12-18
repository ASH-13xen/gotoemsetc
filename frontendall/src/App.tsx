import { lazy, Suspense } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Routes, Route, useLocation } from 'react-router-dom'
import { Toaster } from 'sonner'

import { ErrorBoundary } from '@/components/ErrorBoundary'
import { AuthProvider } from '@/context/AuthContext'
import { RequireAuth } from '@/components/auth/RequireAuth'
import { RequireAccess, RequireFeature } from '@/components/auth/RequireRole'
import LoginPage from '@/pages/LoginPage'
import DashboardPage from '@/pages/DashboardPage'
import AuditLogPage from '@/pages/AuditLogPage'
import PerformanceFlagsPage from '@/pages/PerformanceFlagsPage'
import OrgChartPage from '@/pages/OrgChartPage'
import EventsPage from '@/pages/EventsPage'
import EventDetailPage from '@/pages/EventDetailPage'
import CompanyCalendarPage from '@/pages/CompanyCalendarPage'
import CalendarInvitePage from '@/pages/CalendarInvitePage'
import SignDocumentPage from '@/pages/SignDocumentPage'
import VerifyDocumentPage from '@/pages/VerifyDocumentPage'
import MyDevicesPage from '@/pages/MyDevicesPage'
import ProductIdeasPage from '@/pages/ProductIdeasPage'
import InfluencersPage from '@/pages/InfluencersPage'
import FeedbackPage from '@/pages/FeedbackPage'
import { ShellLayout } from '@/components/layout/ShellLayout'
import { ensureRemoteStyles } from '@/lib/remoteStyles'

const RemoteEms = lazy(() => {
  ensureRemoteStyles('frontendems')
  return import('frontendems/App')
})
const RemoteSales = lazy(() => {
  ensureRemoteStyles('frontendsales')
  return import('frontendsales/App')
})
const RemoteFollowups = lazy(() => {
  ensureRemoteStyles('frontendfollowups')
  return import('frontendfollowups/App')
})
const RemoteHr = lazy(() => {
  ensureRemoteStyles('frontendhr')
  return import('frontendhr/App')
})
const RemoteOperations = lazy(() => {
  ensureRemoteStyles('frontendop')
  return import('frontendop/App')
})
const RemoteFinance = lazy(() => {
  ensureRemoteStyles('frontendfinance')
  return import('frontendfinance/App')
})

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false },
  },
})

function RemoteFallback() {
  return <div className="p-10 text-sm text-muted-foreground">Loading…</div>
}

// Old addresses, kept working for bookmarks, emails and saved links: the
// Tickets app (/followups/…), the Weekly Calendar (/calendar) and the Task
// Calendar (/task-calendar) all live in Task Management (/tasks) now. The
// rest of the path, the query and the hash are carried over.
function Moved({ from, to, view }: { from: string; to: string; view?: 'week' | 'month' }) {
  const { pathname, search, hash } = useLocation()
  const params = new URLSearchParams(search)
  if (view && !params.has('view')) params.set('view', view)
  const qs = params.toString()
  return <Navigate to={`${to}${pathname.slice(from.length)}${qs ? `?${qs}` : ''}${hash}`} replace />
}

export default function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              {/* From the Weekly Calendar invite email — no login needed. */}
              <Route path="/calendar-invite/:token" element={<CalendarInvitePage />} />
              {/* Signing a document from its email, and checking any signed copy — no login needed. */}
              <Route path="/sign/:token" element={<SignDocumentPage />} />
              <Route path="/verify" element={<VerifyDocumentPage />} />
              <Route path="/verify/:code" element={<VerifyDocumentPage />} />
              <Route
                path="/"
                element={
                  <RequireAuth>
                    <ShellLayout section="Dashboard">
                      <DashboardPage />
                    </ShellLayout>
                  </RequireAuth>
                }
              />
              <Route
                path="/my-devices"
                element={
                  <RequireAuth>
                    <ShellLayout section="My devices">
                      <MyDevicesPage />
                    </ShellLayout>
                  </RequireAuth>
                }
              />
              {/* The Weekly Calendar and the Task Calendar are Task
                  Management's Calendar now — week and month views. */}
              <Route path="/calendar" element={<Moved from="/calendar" to="/tasks/calendar" view="week" />} />
              <Route path="/task-calendar" element={<Moved from="/task-calendar" to="/tasks/calendar" view="month" />} />
              {/* The month view of holidays, half days and who's out — opened
                  from the dashboard calendar's "View full calendar" link. */}
              <Route
                path="/company-calendar"
                element={
                  <RequireAuth>
                    <ShellLayout section="Company Calendar">
                      <CompanyCalendarPage />
                    </ShellLayout>
                  </RequireAuth>
                }
              />
              <Route
                path="/events"
                element={
                  <RequireAuth>
                    <RequireAccess access="events">
                      <ShellLayout section="Event Management">
                        <EventsPage />
                      </ShellLayout>
                    </RequireAccess>
                  </RequireAuth>
                }
              />
              <Route
                path="/events/:id"
                element={
                  <RequireAuth>
                    <RequireAccess access="events">
                      <ShellLayout section="Event Management">
                        <EventDetailPage />
                      </ShellLayout>
                    </RequireAccess>
                  </RequireAuth>
                }
              />
              <Route
                path="/audit-log"
                element={
                  <RequireAuth>
                    <RequireAccess access="audit_log">
                      <ShellLayout section="Audit Log">
                        <AuditLogPage />
                      </ShellLayout>
                    </RequireAccess>
                  </RequireAuth>
                }
              />
              <Route
                path="/product-ideas"
                element={
                  <RequireAuth>
                    <RequireAccess access="product_ideas">
                      <ShellLayout section="Product ideas">
                        <ProductIdeasPage />
                      </ShellLayout>
                    </RequireAccess>
                  </RequireAuth>
                }
              />
              {/* The influencers we work with — everyone; the server hides the prices from those who may not see them. */}
              <Route
                path="/influencers"
                element={
                  <RequireAuth>
                    <ShellLayout section="Influencers">
                      <InfluencersPage />
                    </ShellLayout>
                  </RequireAuth>
                }
              />
              {/* Black Day and testimonials — everyone. */}
              <Route
                path="/feedback"
                element={
                  <RequireAuth>
                    <ShellLayout section="Feedback">
                      <FeedbackPage />
                    </ShellLayout>
                  </RequireAuth>
                }
              />
              <Route
                path="/organisation"
                element={
                  <RequireAuth>
                    <ShellLayout section="Organisation" fullBleed>
                      <OrgChartPage />
                    </ShellLayout>
                  </RequireAuth>
                }
              />
              <Route
                path="/performance-flags"
                element={
                  <RequireAuth>
                    <RequireAccess access="performance_flags_give">
                      <ShellLayout section="Performance Flags">
                        <PerformanceFlagsPage />
                      </ShellLayout>
                    </RequireAccess>
                  </RequireAuth>
                }
              />
              <Route
                path="/ems/*"
                element={
                  <RequireAuth>
                    <ShellLayout section="EMS">
                      <Suspense fallback={<RemoteFallback />}>
                        <RemoteEms basename="/ems" />
                      </Suspense>
                    </ShellLayout>
                  </RequireAuth>
                }
              />
              {/* The CMS: client files, meetings and MOMs, client requests, TAT
                  — on the same clients and tickets as Task Management. Each
                  person sees their team's clients (the server decides). */}
              <Route
                path="/cms/*"
                element={
                  <RequireAuth>
                    <RequireFeature feature="CMS">
                      <ShellLayout section="CMS" wide>
                        <Suspense fallback={<RemoteFallback />}>
                          <RemoteSales basename="/cms" />
                        </Suspense>
                      </ShellLayout>
                    </RequireFeature>
                  </RequireAuth>
                }
              />
              {/* The old Client Management's address. */}
              <Route path="/sales/*" element={<Moved from="/sales" to="/cms" />} />
              {/* Task Management: tickets, client work, shoots, time and the
                  calendar. Open to everyone — the calendar is everyone's. */}
              <Route
                path="/tasks/*"
                element={
                  <RequireAuth>
                    <ShellLayout section="Task Management" wide>
                      <Suspense fallback={<RemoteFallback />}>
                        <RemoteFollowups basename="/tasks" />
                      </Suspense>
                    </ShellLayout>
                  </RequireAuth>
                }
              />
              <Route path="/followups/*" element={<Moved from="/followups" to="/tasks" />} />
              <Route
                path="/hr/*"
                element={
                  <RequireAuth>
                    <RequireAccess access="hrms">
                      <ShellLayout section="HR Work">
                        <Suspense fallback={<RemoteFallback />}>
                          <RemoteHr basename="/hr" />
                        </Suspense>
                      </ShellLayout>
                    </RequireAccess>
                  </RequireAuth>
                }
              />
              <Route
                path="/operations/*"
                element={
                  <RequireAuth>
                    <RequireAccess access="operations">
                      <ShellLayout section="Operations">
                        <Suspense fallback={<RemoteFallback />}>
                          <RemoteOperations basename="/operations" />
                        </Suspense>
                      </ShellLayout>
                    </RequireAccess>
                  </RequireAuth>
                }
              />
              <Route
                path="/finance/*"
                element={
                  <RequireAuth>
                    <RequireAccess access="finance">
                      <ShellLayout section="Finance">
                        <Suspense fallback={<RemoteFallback />}>
                          <RemoteFinance basename="/finance" />
                        </Suspense>
                      </ShellLayout>
                    </RequireAccess>
                  </RequireAuth>
                }
              />
            </Routes>
          </BrowserRouter>
          <Toaster richColors position="top-right" />
        </AuthProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  )
}
