import { CmsNav } from '@/components/hub/CmsNav'
import { ApprovalsBoard } from '@/components/hub/Approvals'

// Client approvals across the clients you look after (your team's; every
// client for the CEO, admin and the Team Lead).
export default function ApprovalsPage() {
  return (
    <>
      <CmsNav />
      <main className="mx-auto grid w-full max-w-4xl gap-4 px-4 py-5 sm:px-6">
        <div>
          <h1 className="text-2xl font-black tracking-tight">Client approvals</h1>
          <p className="text-sm text-muted-foreground">Reels, posts and festive stories go to the client once the TL/CEO approves them. Their changes go back to the maker; their yes puts it on the calendar.</p>
        </div>
        <ApprovalsBoard />
      </main>
    </>
  )
}
