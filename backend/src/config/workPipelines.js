// The work pipelines (from the client's sheets, November 2026): Reel, Post,
// Story and General — read by utils/ticketPipeline.js beside the older
// tables, which stay only so tickets made on them still show correctly.
//
// A step: { key, label (once reached), actor (who it waits on), color (the
// ticket's colour once it is reached), approval (a check, not work — its
// time is a short review), lineupAfter (reaching it puts the ticket in that
// lineup: done with a phase, waiting for the next to begin, nobody holding
// it, no time counting), needsDate / needsLink (asked when completing it),
// terminal }.
//
// Actors:
//   planner  — the team's Content Manager, the Team Lead or the CEO
//   tl_ceo   — the Team Lead or the CEO
//   { type: 'assignment', field } — the person named on the ticket for that
//              role: designer, shooter (videographer), editor,
//              contentManager, smm
//   raised_for / approver — General: the person doing it; whoever approves
//              (chosen when raising, else the raiser)
//   smm_or_cm — the ticket's Social Media Manager or its Content Manager
//   client   — the client, in their portal (services/portal); or our people
//              recording the client's word given elsewhere (the SMM, the
//              Content Manager, the Team Lead, the CEO)
// The CEO and admin may complete any step (as today).
//
// Client approval, as the old Client Management had it: reels, posts and
// festive stories go to the client after the TL/CEO approves them; daily
// stories don't. The client's changes send the piece back to its maker, so
// the Content Manager and the TL approve it again on its way back out.

const COLOR = {
  // A ticket's type — its colour when made.
  general: '#9ca3af', // grey
  reel: '#e1ad01', // mustard yellow
  post: '#f97316', // orange
  story: '#795548', // brown (story and festive story)
  meeting: '#111827', // black (meetings on the Weekly Calendar)
  // Steps reached.
  shoot: '#2563eb', // blue
  dataTransfer: '#06b6d4', // cyan
  workDone: '#22c55e', // green
  cmApproved: '#800000', // maroon
  leadApproved: '#1e3a8a', // dark blue
  clientTransfer: '#8fdc35', // toxic frog — sent to the client
  clientApproved: '#a855f7', // purple — approved by the client
  scheduled: '#007fff', // azure blue
  uploaded: '#e6d9b8', // cream
  // Overrides.
  changes: '#ff4fbf', // neon pink — sent back
  rejected: '#ff1f3d', // neon red
  overdue: '#e6ff00', // neon yellow
};

const PLANNER = { type: 'planner' };
const TL_CEO = { type: 'tl_ceo' };
const as = (field) => ({ type: 'assignment', field });

// Sent with the link to what the client sees; approved in their portal.
// (`client`: a step about the client — no hours, and changes asked at it go
// back past it to the maker.)
const CLIENT_STEPS = [
  { key: 'sent_to_client', label: 'Sent to client', actor: { type: 'smm_or_cm' }, color: COLOR.clientTransfer, needsLink: true, client: true },
  { key: 'client_approved', label: 'Approved by client', actor: { type: 'client' }, color: COLOR.clientApproved, approval: true, client: true, lineupAfter: 'calendar' },
];

const CALENDAR_STEPS = [
  { key: 'scheduled', label: 'Scheduled', actor: as('contentManager'), color: COLOR.scheduled, needsDate: true },
  { key: 'uploaded', label: 'Uploaded', actor: as('smm'), color: COLOR.uploaded, needsLink: true, terminal: true },
];

// A reel after its plan of action: the shoot, the edit, the approvals, the
// client's and posting — the same on both reel tables.
const REEL_AFTER_POA = [
  // Both reached through a shoot (services/shootSession.service.js), or one
  // reel at a time by its videographer on My work (services/board.service.js).
  { key: 'shoot_planned', label: 'Shoot planned', actor: as('shooter'), color: COLOR.shoot, viaShoot: true },
  { key: 'shot', label: 'Shot', actor: as('shooter'), color: COLOR.shoot, viaShoot: true },
  { key: 'data_transferred', label: 'Data transferred', actor: as('shooter'), color: COLOR.dataTransfer, needsLink: true, lineupAfter: 'editing' },
  { key: 'edited', label: 'Edited', actor: as('editor'), color: COLOR.workDone },
  { key: 'cm_approved', label: 'Approved by Content Manager', actor: as('contentManager'), color: COLOR.cmApproved, approval: true },
  { key: 'lead_approved', label: 'Approved by TL/CEO', actor: TL_CEO, color: COLOR.leadApproved, approval: true },
  ...CLIENT_STEPS,
  ...CALENDAR_STEPS,
];
const REEL_PHASES_AFTER_POA = [
  { key: 'shoot', label: 'Shoot', from: 'shoot_planned', to: 'data_transferred' },
  { key: 'edit', label: 'Edit', from: 'edited', to: 'uploaded' },
];

const PIPELINES = {
  // Reels made before 15 Dec 2026: the topic and the script each written and
  // approved. Kept so those reels carry on exactly as they were.
  reel_v2: {
    name: 'Reel',
    typeColor: COLOR.reel,
    description: 'Plan of action, shoot, then edit — up to posting.',
    phases: [{ key: 'poa', label: 'Plan of action', from: 'topic', to: 'script_approved' }, ...REEL_PHASES_AFTER_POA],
    steps: [
      { key: 'created', label: 'Task created', actor: null, color: COLOR.reel },
      { key: 'topic', label: 'Topic written', actor: PLANNER, color: COLOR.workDone },
      { key: 'topic_approved', label: 'Topic approved', actor: TL_CEO, color: COLOR.leadApproved, approval: true },
      { key: 'script', label: 'Script written', actor: PLANNER, color: COLOR.workDone },
      { key: 'script_approved', label: 'Script approved', actor: TL_CEO, color: COLOR.leadApproved, approval: true, lineupAfter: 'shoot' },
      ...REEL_AFTER_POA,
    ],
  },
  // Reels from 15 Dec 2026 (the client's word): the plan of action — topic
  // and script together — written once and approved once.
  reel_v3: {
    name: 'Reel',
    typeColor: COLOR.reel,
    description: 'Plan of action (topic and script, one approval), shoot, then edit — up to posting.',
    phases: [{ key: 'poa', label: 'Plan of action', from: 'poa', to: 'poa_approved' }, ...REEL_PHASES_AFTER_POA],
    steps: [
      { key: 'created', label: 'Task created', actor: null, color: COLOR.reel },
      { key: 'poa', label: 'POA written (topic and script)', actor: PLANNER, color: COLOR.workDone },
      { key: 'poa_approved', label: 'POA approved', actor: TL_CEO, color: COLOR.leadApproved, approval: true, lineupAfter: 'shoot' },
      ...REEL_AFTER_POA,
    ],
  },
  post_v2: {
    name: 'Post',
    typeColor: COLOR.post,
    description: 'Designing, the Social Media Manager’s and TL/CEO approval, then posting.',
    steps: [
      { key: 'created', label: 'Task created', actor: null, color: COLOR.post },
      { key: 'designed', label: 'Designed', actor: as('designer'), color: COLOR.workDone },
      { key: 'smm_approved', label: 'Approved by Social Media Manager', actor: as('smm'), color: COLOR.cmApproved, approval: true },
      { key: 'lead_approved', label: 'Approved by TL/CEO', actor: TL_CEO, color: COLOR.leadApproved, approval: true },
      ...CLIENT_STEPS,
      ...CALENDAR_STEPS,
    ],
  },
  story_v2: {
    name: 'Story',
    typeColor: COLOR.story,
    description: 'The Social Media Manager makes it, the Content Manager and TL/CEO approve, then posting.',
    steps: [
      { key: 'created', label: 'Task created', actor: null, color: COLOR.story },
      { key: 'designed', label: 'Story made', actor: as('smm'), color: COLOR.workDone },
      { key: 'cm_approved', label: 'Approved by Content Manager', actor: as('contentManager'), color: COLOR.cmApproved, approval: true },
      { key: 'lead_approved', label: 'Approved by TL/CEO', actor: TL_CEO, color: COLOR.leadApproved, approval: true, lineupAfter: 'calendar' },
      ...CALENDAR_STEPS,
    ],
  },
  general: {
    name: 'General',
    typeColor: COLOR.general,
    description: 'Someone does the work; the approver (you, unless you choose someone) approves and closes it.',
    steps: [
      { key: 'created', label: 'Task created', actor: null, color: COLOR.general },
      { key: 'done', label: 'Work done', actor: { type: 'raised_for' }, color: COLOR.workDone },
      { key: 'closed', label: 'Approved & closed', actor: { type: 'approver' }, color: COLOR.uploaded, approval: true, terminal: true },
    ],
  },
};

// Where a ticket waits between phases, and how it leaves.
const LINEUPS = {
  shoot: { label: 'Shoot lineup', leaves: 'when a shoot is planned with it' },
  editing: { label: 'Editing lineup', leaves: 'when the editor starts editing' },
  calendar: { label: 'Calendar lineup', leaves: 'when the Content Manager schedules it' },
  posting: { label: 'Scheduled', leaves: 'on its posting date' },
  shoot_day: { label: 'Shoot planned', leaves: 'on the shoot day' },
  hold: { label: 'On hold', leaves: 'when it is resumed' },
};

// What each assignment field is called.
const ROLE_LABEL = {
  designer: 'Designer',
  shooter: 'Videographer',
  editor: 'Video Editor',
  contentManager: 'Content Manager',
  smm: 'Social Media Manager',
};

// A festive story goes to the client, as festive pieces always did; a daily
// story doesn't.
const FESTIVE_STORY_STEPS = (() => {
  const steps = PIPELINES.story_v2.steps;
  const lead = steps.findIndex((s) => s.key === 'lead_approved');
  return [...steps.slice(0, lead), { ...steps[lead], lineupAfter: undefined }, ...CLIENT_STEPS, ...steps.slice(lead + 1)];
})();

// The steps a ticket follows (its pipeline's — a festive story's own).
function stepsOf(ticket) {
  if (ticket?.pipeline === 'story_v2' && ticket?.deliverable?.type === 'festiveStories') return FESTIVE_STORY_STEPS;
  return PIPELINES[ticket?.pipeline]?.steps || [];
}

// What the screens count (services/board.service.js): each pipeline's steps
// grouped into the stages the client tracks — "6 POA, 6 shoots, 6 edits, 6
// approvals". A stage is done once its last step that the piece has is
// reached (a daily story has no client steps, so its approval ends at the
// TL/CEO's).
const APPROVAL_STEPS = ['cm_approved', 'smm_approved', 'lead_approved', 'sent_to_client', 'client_approved'];
const POSTED_STEPS = ['scheduled', 'uploaded'];
const STAGES = {
  reel_v2: [
    { key: 'poa', label: 'POA', steps: ['topic', 'topic_approved', 'script', 'script_approved'] },
    { key: 'shoot', label: 'Shoot', steps: ['shoot_planned', 'shot', 'data_transferred'] },
    { key: 'edit', label: 'Edit', steps: ['edited'] },
    { key: 'approval', label: 'Approval', steps: APPROVAL_STEPS },
    { key: 'posted', label: 'Posted', steps: POSTED_STEPS },
  ],
  reel_v3: [
    { key: 'poa', label: 'POA', steps: ['poa', 'poa_approved'] },
    { key: 'shoot', label: 'Shoot', steps: ['shoot_planned', 'shot', 'data_transferred'] },
    { key: 'edit', label: 'Edit', steps: ['edited'] },
    { key: 'approval', label: 'Approval', steps: APPROVAL_STEPS },
    { key: 'posted', label: 'Posted', steps: POSTED_STEPS },
  ],
  post_v2: [
    { key: 'design', label: 'Design', steps: ['designed'] },
    { key: 'approval', label: 'Approval', steps: APPROVAL_STEPS },
    { key: 'posted', label: 'Posted', steps: POSTED_STEPS },
  ],
  story_v2: [
    { key: 'design', label: 'Make', steps: ['designed'] },
    { key: 'approval', label: 'Approval', steps: APPROVAL_STEPS },
    { key: 'posted', label: 'Posted', steps: POSTED_STEPS },
  ],
};

// Every reel table (the older two-approval one and the one-approval POA).
const REEL_PIPELINES = ['reel_v2', 'reel_v3'];
const isReel = (key) => REEL_PIPELINES.includes(key);
// The step a reel waits at in the shoot lineup (its plan of action approved).
const shootLineupStep = (ticket) => (stepsOf(ticket).find((s) => s.lineupAfter === 'shoot') || {}).key || 'script_approved';

module.exports = { COLOR, PIPELINES, LINEUPS, ROLE_LABEL, CLIENT_STEPS, STAGES, REEL_PIPELINES, isReel, shootLineupStep, stepsOf, isWorkPipeline: (key) => Boolean(PIPELINES[key]) };
