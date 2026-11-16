import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import { getApprovals, getMe, getNeeds } from '@/lib/api'
import { getToken, keepClient } from '@/lib/portal'
import { applyTheme } from '@/lib/theme'
import { Shell } from '@/components/Shell'
import { Loading, WhoProvider } from '@/components/ui'
import Login from '@/pages/Login'
import Home from '@/pages/Home'
import ApprovalsPage from '@/pages/Approvals'
import VaultPage from '@/pages/Vault'
import { AccountPage, CalendarPage, InvoicesPage, MeetingsPage, RequestsPage, ShootsPage, TodoPage, WorkPage } from '@/pages/Pages'

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true, staleTime: 30_000 } } })

// Signed in: the client's portal, in their look.
function Portal() {
  const me = useQuery({ queryKey: ['me'], queryFn: getMe })
  const needs = useQuery({ queryKey: ['needs'], queryFn: getNeeds, enabled: me.isSuccess })
  const approvals = useQuery({ queryKey: ['approvals'], queryFn: getApprovals, enabled: me.isSuccess })
  useEffect(() => {
    if (!me.data) return
    applyTheme(me.data.theme)
    document.title = `${me.data.client.name} · portal`
  }, [me.data])
  if (!me.data) return <div className="mx-auto max-w-5xl p-6">{me.isError ? <p className="text-sm text-muted">Could not load your portal. Try again in a moment.</p> : <Loading />}</div>
  const todo = (needs.data?.points || []).filter((n) => !n.done).length + (needs.data?.gettingStarted || []).filter((s) => !s.done).length
  return (
    <WhoProvider people={me.data.people}>
      <Shell me={me.data} todo={todo} approve={approvals.data?.waiting.length || 0}>
        <Routes>
          <Route path="/" element={<Home me={me.data} />} />
          <Route path="/approvals" element={<ApprovalsPage />} />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/meetings" element={<MeetingsPage />} />
          <Route path="/todo" element={<TodoPage />} />
          <Route path="/requests" element={<RequestsPage />} />
          <Route path="/work" element={<WorkPage />} />
          <Route path="/shoots" element={<ShootsPage />} />
          <Route path="/invoices" element={<InvoicesPage />} />
          <Route path="/vault" element={<VaultPage />} />
          <Route path="/account" element={<AccountPage me={me.data} />} />
          <Route path="*" element={<Navigate to={keepClient('/')} replace />} />
        </Routes>
      </Shell>
    </WhoProvider>
  )
}

// Checked on every visit — signing in or out takes effect at once.
function Gate() {
  return getToken() ? <Portal /> : <Navigate to={keepClient('/login')} replace />
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/*" element={<Gate />} />
        </Routes>
      </BrowserRouter>
      <Toaster position="top-center" richColors />
    </QueryClientProvider>
  )
}
