# Task Management — redesign plan

Status: **everything in this plan is built, not yet committed** (15 Nov 2026).
All six phases plus the items first left out:
- the Board view of Tickets (drag a card; it asks for what the step needs);
- the "due soon" flag (Schedule and due within 48 hours);
- Calendar Day and Agenda views, and the Show switches;
- light, paged ticket rows with the filters done on the server;
- title shortcuts in the composer (@person, #client, a day, !!) and the A key;
- drag-to-reorder in to-do lists;
- Shoots and Time in the new look.

Tested on the throwaway database copy only. Deploy order: backend, then
frontendfollowups, then frontendall.

One sidebar tab, **Task Management**, replaces three: Tickets, Task Calendar
and Weekly Calendar. Inside it: My work, Tickets, Clients, Shoots, Calendar,
the new To-do lists, Time and (CEO/admin) Reports. Raising a ticket becomes a
few seconds' job. Lists become compact and keyboard-friendly. A client's
month becomes a grid of small tiles you can select and start in bulk.
Tickets and to-dos both use the Eisenhower matrix (urgent × important).

What does **not** change: the pipelines and their steps, the step colours
(pink, red and yellow stay reserved), the permanent record, hours, the
timer, lineups, shoots, the CEO's review and who may do what. Only the
screens around them change, so nobody relearns the process.

Data rule (applies to every phase): additive only. New fields and new
collections. No migration rewrites a stored record. Old values are read as
a fallback, nothing is deleted (to-dos are archived, not deleted), and tests
run only on the throwaway database copy.

---

## 1. What is wrong today

| Where | Problem |
|---|---|
| Raising a ticket | One huge dialog: title, details, five large "kind" cards, team, 2–4 role pickers, approver, custom steps, due, client, repeat, priority, then a printer animation. Too many decisions before anything happens. |
| Board | A big gradient banner. Six tabs (For me, To start, Lineups, Raised by me, My team, All). A colour-guide card. Two columns of tall ticket cards with barcodes and tear lines: about 4 tickets per screen, hard to scan. To see one ticket you leave the list. |
| Clients month | Half the page is the plan form. The tickets are a long text list (44 rows for one client). Unlocking means opening each ticket. Bulk start exists only on the board's "To start" tab, where nobody looks. |
| Navigation | Tickets, Task Calendar and Weekly Calendar are separate sidebar items, built as two separate apps. Tickets has its own second menu (Board, Clients, Shoots, Time, Value, Submitted, Analysis). |
| Priority | Low/Normal/High/Urgent chips that say nothing about what to do first. |

---

## 2. The shape

```
Sidebar:  … EMS · Task Management · Client Management · HR Work …

Task Management
[My work 12] [Tickets] [Clients] [Shoots] [Calendar] [To-do 2] [Time] [Reports ▾]   🔍 Ctrl K   ⏱ TKT-0041 0:42   [+ New ▾]
```

- **One tab bar** for the whole section, sticky, 48px. Badges only where
  something waits on you: My work (waiting on you) and To-do (items to
  verify).
- **+ New ▾** is on every page: New ticket (`C`), New to-do (`T`), New list.
- **Ctrl K** opens a command palette: jump to a ticket by code or title, a
  client, a list or a page.
- **The timer pill** (as now) sits in the bar.
- **Reports ▾** (CEO/admin) holds Submitted, Analysis and Value.
- **Mobile:** the tabs scroll sideways; + New becomes a round button bottom
  right.

### Where it lives (architecture)

The whole section becomes **one app**: the existing `frontendfollowups`
remote, renamed in the UI and mounted at `/tasks`. The Weekly Calendar and
Task Calendar code moves into it from `frontendall`.

Why one app rather than the host drawing tabs over two apps:

- The quick-raise composer, the ticket drawer and "convert to-do to ticket"
  must work on every page, including Calendar and To-do. That only works in
  one app.
- One router and one data cache: raising a ticket from a to-do updates the
  board, the calendar and the client tiles at once.
- No more synthetic-popstate nudges between two routers.

Old links keep working. They are stored in notifications and emails, and
those records are never edited.

| Old | New |
|---|---|
| `/followups/*` | `/tasks/*` (same sub-path) |
| `/calendar?week=&user=&event=` | `/tasks/calendar?view=week&…` (query kept) |
| `/task-calendar` | `/tasks/calendar?view=month` |
| `/calendar-invite/:token` | unchanged, public, stays in the host |

The sidebar loses Tickets, Task Calendar and Weekly Calendar and gains
**Task Management**. `TASK_MANAGEMENT` is a company-wide switch that is on,
so everyone sees the tab, as everyone sees the Weekly Calendar today.

---

## 3. Shared building blocks (used on every page)

- **TicketRow**: one compact row (44–52px), described below. Replaces the
  big ticket card in every list.
- **TicketDrawer**: the ticket's detail as a right-hand pane or drawer, with
  ← → (or J / K) to move to the previous or next ticket in whatever list
  opened it. Used by Tickets, client tiles, Calendar, My work and linked
  to-dos.
- **Composer**: the new quick raise (§4).
- **QuadrantGlyph / QuadrantPicker**: a small 2×2 square with one cell
  filled. The position says which quadrant, so it never relies on colour
  and never competes with step colours.
- **BulkBar**: appears at the bottom when anything is selected. It shows
  "N selected" and the actions that apply to all of them.
- **Keyboard**:
  - J/K or ↑/↓ moves through a list.
  - Enter opens the item.
  - X selects; Shift+click selects a range.
  - A runs the primary action (advance / tick).
  - Esc closes.
  - `?` lists the shortcuts.
- **Look**:
  - Flat paper surfaces and hairline borders, as the theme already is.
  - Mono ticket codes; the step colour as a 3px left bar plus a small pill.
  - No gradient banners.
  - The barcode, QR and tear-line "ticket stub" stays only on the full
    ticket page and its print view, as the brand flavour.
  - The colour guide becomes a `?` popover in the toolbar.

---

## 4. Raising a ticket: the Composer

Goal: a General ticket in three actions (title, person, Enter). A reel for
a client in four (title, Reel, client, Enter).

```
┌─ New ticket ──────────────────────────────────────────────── Esc ┐
│  [ Fix the logo on the ALFREDO Diwali post                    ]  │
│  + Add details                                                   │
│                                                                  │
│  Kind      (●General) ( Reel ) ( Post ) ( Story ) ( Custom… )    │
│  For       [ (MV) Mansi Vishwakarma ▾ ]   Approver [ You ▾ ]     │
│  Due       [Today] [Tomorrow] [Fri] [Next Mon]  [📅 28 Nov 6:30 pm]│
│  Matrix    [▣▢] Do first   [▢▣] Schedule   [▢▢] Delegate  [▢▢] Later │
│            [▢▢]            [▢▢]            [▣▢]           [▢▣]   │
│  ▸ Client · Repeat · Links                                       │
│                                                                  │
│  ● Task created → ● Work done → ● Approved & closed              │
│                                       [ Raise ticket  Ctrl+Enter ]│
└──────────────────────────────────────────────────────────────────┘
```

Reel, Post or Story:

```
│  Kind      ( General ) (●Reel) ( Post ) ( Story ) ( Custom… )    │
│  Client    [ ALFREDO ▾ ]   team BRAVO, from its November plan     │
│  People    Bhavini (topic, script) → Suyash (shoot, edit) →      │
│            Mansi (upload)                               [Change] │
```

How it gets this short:

- **About 640px wide, not 6xl.** Kind is one row of pills, not five cards
  with paragraphs. The step trail is one line of dots at the bottom.
- **Client first for content tickets.** Choosing a client fills the team
  and every role from that client's month plan, which already stores
  people per role. People show as one line, and the pickers open only on
  [Change].
- **Due chips:** Today, Tomorrow, Friday, Next Monday, plus a date picker.
  The default stays tomorrow 6:30 pm.
- **Defaults remembered per person** (kept in the browser): last kind, last
  approver, last team.
- **The draft is kept** if the composer is closed by mistake.
- **Raise:** Ctrl+Enter. After raising, a toast says "TKT-0123 raised for
  Mansi" with [Open] and [Raise another], which keeps kind, client and
  people. The printer animation is dropped, or shrinks to the toast's
  ticket sliding in.
- **Raise from anywhere:**
  - + New, or `C`
  - a to-do's "Convert to ticket" (pre-filled)
  - a day on the Calendar (due that day)
  - a client's month ("+" tile, counted as an extra)
- **Phase 2 extra (optional):** typing shortcuts in the title, such as
  `@Mansi`, `#ALFREDO`, `fri` and `!!`. They show as chips under the box
  and can be removed.

Backend (additive):

- `raise` accepts `quadrant` and `client` (TaskClient id).
- A reel, post or story raised for a client whose month has a plan is made
  as an extra of that month, as the "+ Reel" button does now. It counts as
  9/8 and is never lost from the client's view.

---

## 5. Eisenhower matrix (tickets and to-dos)

|  | Urgent | Not urgent |
|---|---|---|
| **Important** | **Do first** | **Schedule** |
| **Not important** | **Delegate** | **Later** |

- **New field** `quadrant`: `do | schedule | delegate | later | null`, on
  Ticket and on TodoItem.
- **Old readers keep working.** Raising or editing also writes the
  matching `priority`: do → urgent, schedule → high, delegate → normal,
  later → low. Analysis, the CEO's pages and exports therefore stay
  unchanged.
- **Existing tickets are not rewritten.** Their quadrant is read from
  priority: urgent → Do first, high → Schedule, low → Later. Normal →
  **Not sorted**, because "normal" never said important or urgent. The
  matrix shows Not sorted as a tray beside the grid to drag from.
- **Matrix view:**
  - Shown on My work, Tickets and each to-do list.
  - Each quadrant is a box of compact rows.
  - Dragging between boxes changes the quadrant, if you may edit the
    ticket.
  - A Schedule item due within 48 hours gets a "due soon" chip. It is
    never moved by itself (§12, question 2).

---

## 6. Tickets: list and detail side by side

```
┌ Tickets ─────────────────────────────────────────────────────────────────────────────┐
│ [Needs me ▾ 12]  Client ▾  Kind ▾  Step ▾  Person ▾  Due ▾   🔍      ☰ List ▦ Board ⊞ Matrix │
├────────────────────────────────────────┬─────────────────────────────────────────────┤
│ OVERDUE · 2                            │ TKT-0037 · Reel · ALFREDO          [▣▢] Do first │
│ ▌TKT-0037 Reel 2 · ALFREDO      2d late │ Reel 2 · November 2026                       │
│ ▌ Topic written → you            (BS)  │ ●─●─○─○─○─○─○─○─○─○  now: Topic written      │
│ TODAY · 3                              │ ┌ Your move ──────────────────────────────┐ │
│▶▌TKT-0041 Reel 6 · ALFREDO      6:30 pm │ │ Approve the topic   [✓ Approve] [↶ Back] │ │
│ ▌ Task created → Bhavini         (BS)  │ └──────────────────────────────────────────┘ │
│ ▌TKT-0102 Invoice for October   6:30 pm │ Details · Links 2 · Hours 1h 20m · Record    │
│ THIS WEEK · 7                          │ …                                            │
│ …                                      │                        ‹ K  previous  next J › │
└────────────────────────────────────────┴─────────────────────────────────────────────┘
  3 selected   Start · Hand on · Reassign · Due date · Matrix · Hold                 ✕
```

- **The six tabs go.**
  - One **view** dropdown with counts: Needs me (default), Raised by me,
    My team, Everyone (CEO/admin).
  - Filters: Client, Kind, Step, Person, Due, Quadrant, Locked, Lineup.
  - "To start" becomes the **Locked** filter, and mostly lives in Clients.
  - "Lineups" becomes a **Lineup** filter and grouping.
  - Filters are kept in the URL, so a view can be bookmarked.
- **Grouping:** by Due (Overdue, Today, This week, Later; the default),
  Client, Step or Quadrant.
- **Row:**
  - Step-colour bar.
  - Code, title, and the client or team.
  - A small step pill with who holds it (avatar).
  - Due, shown relative and highlighted when late.
  - The quadrant glyph.
  - Two lines at most.
- **Detail pane:**
  - The current ticket page, compact.
  - A "Your move" card with the one primary action as a large button in
    the next step's colour, plus send back and reject.
  - Below, tabs: Details, Links, Hours, Record, Comments.
  - Timer, Hold and Reassign sit in a ⋯ menu.
  - Moving with J/K swaps the pane instantly; the neighbours are fetched
    ahead.
- **Bulk:**
  - Start, Hand on and Reassign; Due date, Matrix and Hold.
  - Each is checked ticket by ticket, and the result says "5 done, 1
    skipped: you're not on its step".
- **Board view (optional):**
  - Columns by phase, not by every step: Plan, Shoot, Edit, Approvals,
    Scheduled, Posted. General tickets use To do, Doing, Review and Done.
  - Dragging a card one column forward runs the advance, asking for a date
    or link if that step needs one.
  - Only the person on the step can drag, and backwards is never a drag.
- **Mobile:** the list alone. Tapping opens the ticket full screen, with
  swipe or ‹ › to move between tickets.
- **Full page** `/tasks/tickets/:id` stays (links, QR and print), restyled
  to match the pane.

Backend (additive):

- The list gets a light `view=row` projection, the new filters and cursor
  paging of 50.
- `POST /tickets/batch/reassign`, `/batch/edit` (due date, quadrant) and
  `/batch/hold`, each checked per ticket. `/start` (many, with a due date
  per ticket) and `/batch/advance` already exist.

---

## 7. Clients: a grid of small tiles

```
┌ Clients ─────────────────────────────────── November 2026  ‹ › ─────────────────────┐
│ 🔍 Search           │ ALFREDO  ·  Team BRAVO  ·  6 reels 6 posts 30 stories 2 festive │
│ ──────────────────  │ (BS) Bhavini CM · (MV) Mansi SMM · (UM) Uddeshy design ·        │
│▶ALFREDO      2/44 ◔ │ (SK) Suyash shoot & edit          [Edit plan] [Pause] [⋯]       │
│  42 to start · BRAVO│                                                                 │
│ CAFE ROMA   18/40 ◑ │ REELS  1 / 6 done                 [Select locked] [Start all]   │
│  3 overdue          │ ┌──┐ ┌──┐ ┌──┐ ┌──┐ ┌──┐ ┌──┐ ┌ + ┐                            │
│ …                   │ │ 1│ │ 2│ │3🔒│ │4🔒│ │5🔒│ │6🔒│ │   │                            │
│                     │ └──┘ └──┘ └──┘ └──┘ └──┘ └──┘ └───┘                            │
│                     │ POSTS  0 / 6   ▢ ▢ ▢ ▢ ▢ ▢ +                                     │
│                     │ STORIES 0 / 30  a month strip, one square per day:              │
│                     │  M T W T F S S                                                  │
│                     │  ▪ ▪ ▪ ▪ ▪ ▪ ▪   ▪ ▪ ▪ ▪ ▪ ▪ ▪  …                                │
│                     │ FESTIVE 0 / 2   ▪ ▪ +                                           │
│                     │ FROM EARLIER MONTHS  ▢ ▢                                        │
└─────────────────────┴─────────────────────────────────────────────────────────────────┘
  12 selected   Start 12… · Reassign · Due date · Hold                                ✕
```

- **Left rail:**
  - Each client shows done/total for the month as a small ring, its
    "to start" and "overdue" counts, and team and SMM.
  - "Needs attention" sorts first.
- **Header:**
  - The plan as one line of chips, and the people as avatars.
  - **Edit plan** opens the current plan form in a side sheet, so it no
    longer takes half the page.
- **Tiles:**
  - A tile is filled with its step's colour.
  - Locked tiles are faded, with a lock. Done tiles show a tick. Overdue
    tiles have a yellow ring, carried-over ones an amber corner, and
    removed ones are struck through.
  - Hovering or focusing a tile shows its code, step, who holds it and the
    due date.
  - Clicking opens the **TicketDrawer**, where ← → walk through that
    client's tiles.
- **Selecting:**
  - Use a tile's corner tick, Shift+click, or "Select locked" or "Start
    all" on a type.
  - The BulkBar then offers **Start N**, Reassign, Due date and Hold. This
    is the "unlock many at once" fix.
- **Start N** dialog:

```
┌ Start 6 reels ───────────────────────────────────────────────┐
│ Due dates  (●Spread over the month) ( Same date ) ( One by one ) │
│ From [ 3 Nov ]  to [ 28 Nov ]                                 │
│   Reel 1 → Mon 3 Nov, 6:30 pm                                 │
│   Reel 2 → Sat 8 Nov, 6:30 pm   …                             │
│ They go to Bhavini for the topic. Time starts counting now.    │
│                                               [ Start 6 ]     │
└───────────────────────────────────────────────────────────────┘
```

- **Stories** are laid out as the month's days, which suits daily stories.
- **"+" tile** at the end of each type makes an extra (today's "More than
  the plan" buttons).
- **Backend:** nothing new. The month endpoint gains `can.start` per ticket
  for the tile selection, and `/tickets/start` already takes a due date
  per ticket.

---

## 8. To-do lists (new)

```
┌ To-do ──────────────────────────────────────────────────────────────────────────────┐
│ VIEWS               │ Diwali shoot prep        Hosted by you · (MV) (SK)    [Share]   │
│  Today          4   │ [ + Add a to-do…   try "tomorrow" or "@Suyash"              ]  │
│  To verify      2   │ TO DO                                                          │
│  Assigned to me 3   │  ○ Book the studio for 12 Nov          (SK)  Tue  [▣▢]          │
│ MY LISTS            │  ○ Props list from the client          (MV)       [▢▣]  ⇢ Ticket│
│  Diwali shoot   5   │ WAITING FOR YOUR CHECK                                         │
│  Personal       3   │  ◐ Batteries charged — Suyash ticked it 2h ago  [✓ Verify] [↶]  │
│ SHARED WITH ME      │ DONE                                                           │
│  Office move    1   │  ● Confirm the makeup artist        verified by you, 14 Nov     │
│ + New list          │                                         ☰ List   ⊞ Matrix       │
└─────────────────────┴────────────────────────────────────────────────────────────────┘
```

### The rules

- **Lists:**
  - Anyone can make as many lists as they like.
  - The maker is the **host**; the host can hand that role to someone else.
- **Sharing:**
  - The host adds people. They see the list under "Shared with me" and
    are notified.
  - Members can add items (the host can switch this off per list).
  - Members tick items, and edit the items they added.
- **The tick has three states:**
  - **○ Open.**
  - **◐ Done, waiting for the host's check.** Amber: a member ticked it.
  - **● Verified.** Green and struck through: the host verified it, or
    ticked it themselves.
- **The host's check:**
  - The host sees **Verify** or **Not done**. Not done reopens the item
    with the host's note shown on it, and notifies the member.
  - On a personal list with no members, a tick is verified straight away.
- **Items can have:**
  - an assignee (a member)
  - a due date
  - a quadrant
  - notes
- **Order:** drag to reorder.
- **Removing:** removing an item, or archiving a list, hides it (with an
  "Archived" view). Nothing is deleted.
- **Convert to ticket:**
  - Opens the Composer pre-filled with the title, notes, due date,
    quadrant, and the assignee as "For".
  - Once raised, the item shows the ticket's live step, e.g.
    "TKT-0123 · Work done".
  - When the ticket completes, the item becomes verified (the ticket's
    approver already checked it). If the ticket is rejected, the item
    reopens with the reason.
- **Views:** Today (due today or overdue, across all lists), To verify
  (host), and Assigned to me. Each list has List and Matrix.
- **Quick add:** type and press Enter. `tomorrow`, `fri` or `28 nov` sets
  the due date and `@name` assigns. These show as removable chips before
  saving.
- **Notifications:**
  - added to a list
  - an item assigned to you
  - an item waiting for your check (host)
  - your item verified or sent back

### Data (new collections, additive)

```js
TodoList {
  title, color,
  host: User, hostEmployee: Employee,
  members: [{ user, employee, addedBy, addedAt }],
  membersCanAdd: Boolean (default true),
  archivedAt: Date | null,
  timestamps
}
TodoItem {
  list: TodoList (index), text, notes,
  createdBy: User, assignee: User | null,
  dueAt: Date | null, quadrant: 'do'|'schedule'|'delegate'|'later'|null,
  state: 'open' | 'done' | 'verified',
  doneBy, doneAt, verifiedBy, verifiedAt, sentBackNote,
  ticket: Ticket | null,            // when converted
  order: Number,                    // fractional, for drag-reorder
  removedAt: Date | null,           // hidden, never deleted
  history: [{ at, by, action, note }],
  timestamps
}
```

### API

- `GET/POST /todos/lists`
- `PATCH /todos/lists/:id` (rename, colour, membersCanAdd, archive)
- `POST /todos/lists/:id/members`
- `POST /todos/lists/:id/host`
- `GET/POST /todos/lists/:id/items`
- `PATCH /todos/items/:id`
- `POST /todos/items/:id/{tick,untick,verify,send-back,remove}`
- `POST /todos/items/:id/convert` (links the ticket)
- `GET /todos/views/{today,to-verify,assigned}`
- **Who may see a list:** the host and members only. Lists are private,
  even from the CEO, unless they are a member (§12, question 1).
- **Ticket link:** `ticket.service`'s complete and reject paths update any
  linked item.

---

## 9. Calendar: Weekly Calendar and Task Calendar together

- **One Calendar tab** with **Day · Week · Month · Agenda**.
- **Week** is today's Weekly Calendar: meetings, invites, find a time, and
  the "tickets to plan" tray with planned blocks.
- **Month** is today's Task Calendar: tickets on their due days, and the
  content schedule.
- **Layers** (toggle chips, remembered):
  - Meetings
  - My planned time
  - Tickets due
  - Content schedule
  - To-dos with a due date
  - Holidays and leave
- **Clicks:**
  - A ticket opens the TicketDrawer.
  - An empty day or slot offers New meeting or New ticket due then.
- **Person switcher:** CEO/admin, as now.

---

## 10. My work (the section's landing page)

- **Main:** one list of everything on you, ordered by quadrant then due:
  - tickets waiting on you
  - to-dos assigned to you
  - to-dos on your personal lists

  It has a List / Matrix toggle and the same rows and drawer as
  elsewhere.
- **Side column:**
  - Today's agenda: meetings and planned blocks.
  - **To verify:** to-dos ticked by members.
  - **To start:** locked client tickets, for Content Managers, Team Leads
    and the CEO, linking to Clients.
  - **Hours to confirm**, as the amber strip does today.
- **Until this phase is built,** the landing page is Tickets → Needs me.

---

## 11. Phases

Each phase ships on its own. Each one is:

- tested on the throwaway database copy
- reviewed from screenshots before commit
- committed only when you say

| # | Phase | What you get |
|---|---|---|
| 1 | **One tab** | The Task Management sidebar item and tab bar. Calendars moved in (Week/Month). All old links redirect. The screens are otherwise as today. |
| 2 | **Quick raise and the matrix** | The Composer everywhere (+ New, `C`). `quadrant` on tickets. Raising for a client counts it in the month. |
| 3 | **Clients tiles** | The rail, tiles, drawer with ← →, selection, Start N with spread due dates, and the plan in a side sheet. |
| 4 | **Tickets list and detail** | Row list with detail pane, the view dropdown and filters, keyboard, bulk bar and batch endpoints; Board and Matrix views; mobile. |
| 5 | **To-do lists** | Models, API, notifications, the three-pane UI, sharing and verification, convert to ticket, and the matrix. |
| 6 | **My work and polish** | The landing page, calendar layers, Shoots and Time restyled to match, Ctrl K palette, and a mobile pass. |

---

## 12. Decisions (15 Nov 2026)

1. **To-do privacy:** lists are private to the host and members. The CEO
   and admin see a list only if they are on it. (The answer was "yes ceo
   and admin", read as private from them too; to be confirmed.)
2. **Urgent** is chosen by hand. A Schedule item due within 48 hours gets
   a "due soon" chip and is never moved by itself.
3. **A reel, post or story raised for a client** counts as an extra in
   that client's month, as the "+ Reel" button does.
4. **Mock-ups first.** A clickable mock-up of the tab bar, Composer,
   Tickets, Clients and To-do is at
   https://claude.ai/artifact/9RH6ZqTQajNcvEk4keVNFu (private, made-up
   names). Building waits for the user's approval of the look.
