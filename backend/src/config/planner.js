// The task calendar (services/planner): the numbers its first plan is made
// from. Tune them here; nothing else needs to change.

// How many working days a step usually takes, counted back from the piece's
// posting date (or its due date when it has none) to give each step a target
// day: "uploaded" lands on the posting day, "scheduled" a day before it, and so
// on. A step missing here takes 1 day.
const STEP_DAYS = {
  // reels
  poa: 1,
  topic: 1,
  topic_approved: 0,
  script: 1,
  script_approved: 0,
  poa_approved: 1,
  plan_client_approved: 2,
  shoot_planned: 0,
  shot: 1,
  data_transferred: 0,
  edited: 2,
  cm_approved: 1,
  lead_approved: 0,
  sent_to_client: 0,
  client_approved: 2,
  scheduled: 1,
  uploaded: 1,
  // posts and stories
  designed: 2,
  smm_approved: 1,
  // one-off tasks
  done: 0,
  closed: 0,
};

// The usual time a step takes, in minutes, before someone has done enough of
// them for their own average to be used (LEARN_AFTER finished examples).
const ESTIMATE_MIN = {
  poa: 45,
  topic: 30,
  script: 45,
  shoot_planned: 0,
  shot: 120,
  data_transferred: 20,
  edited: 180,
  designed: 90,
  sent_to_client: 10,
  scheduled: 15,
  uploaded: 10,
  done: 60,
};
const APPROVAL_MIN = 15; // every approval step
const STORY_DESIGN_MIN = 30; // a story's "designed" step
const TODO_MIN = 30;
const OWN_MIN = 30;
const LEARN_AFTER = 5;
const LEARN_DAYS = 60;

// How far ahead the first plan reaches; work due later waits in the buffer.
const HORIZON_DAYS = 14;
// How many days back the calendar shows (what was done).
const BACK_DAYS = 7;

module.exports = { STEP_DAYS, ESTIMATE_MIN, APPROVAL_MIN, STORY_DESIGN_MIN, TODO_MIN, OWN_MIN, LEARN_AFTER, LEARN_DAYS, HORIZON_DAYS, BACK_DAYS };
