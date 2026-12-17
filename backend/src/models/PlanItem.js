const { Schema, model } = require('mongoose');

// One task on someone's task calendar (services/planner.service.js): which day
// they mean to do it (or the buffer, day null), where it sits in that day's
// order, and how it got there. The work itself stays where it lives — a step
// of a ticket, a to-do, or (kind 'own') a task written on the calendar — so
// this only records the plan. One per person per ticket step (or to-do):
// re-used if the step comes back to them.
const historySchema = new Schema(
  {
    at: { type: Date, default: Date.now },
    by: { type: Schema.Types.ObjectId, ref: 'User', default: null }, // null: the planner itself
    byName: { type: String, trim: true },
    action: { type: String, required: true }, // added placed moved buffered locked unlocked carried done reopened gone estimate linked
    from: { type: String, default: null }, // a day, or null for the buffer
    to: { type: String, default: null },
    note: { type: String, trim: true },
  },
  { _id: false }
);

const planItemSchema = new Schema(
  {
    // Whose calendar: a login (the CEO's login may have no employee record).
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    employee: { type: Schema.Types.ObjectId, ref: 'Employee', default: null },
    kind: { type: String, enum: ['step', 'todo', 'own'], required: true },

    ticket: { type: Schema.Types.ObjectId, ref: 'Ticket', default: null, index: true },
    step: { type: String, default: null },
    todo: { type: Schema.Types.ObjectId, ref: 'TodoItem', default: null },
    title: { type: String, trim: true, maxlength: 300 },
    notes: { type: String, trim: true, maxlength: 3000, default: '' },

    day: { type: String, default: null }, // YYYY-MM-DD (India), null = the buffer
    order: { type: Number, default: 0 },
    // 'auto' = the planner put it there (it may move it again, but only when it
    // has to); 'self' / 'manager' = a person did (it never moves on its own).
    placedBy: { type: String, enum: ['auto', 'self', 'manager'], default: 'auto' },
    placedByUser: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    // Put on this day by the Team Lead, CEO or admin, and kept there: the
    // person can change its order in the day but not move it to another day.
    locked: { type: Boolean, default: false },
    lockedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    estimateMin: { type: Number, default: null, min: 0, max: 24 * 60 }, // null: the usual time
    // Waits for these tasks to be done (set by hand; a ticket's own steps are linked without this).
    waitsFor: [{ type: Schema.Types.ObjectId, ref: 'PlanItem' }],

    state: { type: String, enum: ['open', 'done', 'gone'], default: 'open', index: true },
    doneAt: { type: Date, default: null },
    doneDay: { type: String, default: null },
    goneReason: { type: String, trim: true },
    carried: { type: Number, default: 0 },
    carriedFrom: { type: String, default: null },
    pulledAt: { type: Date, default: null },
    readyNoted: { type: Boolean, default: false },
    history: [historySchema],
  },
  { timestamps: true }
);

planItemSchema.index({ user: 1, state: 1, day: 1, order: 1 });
planItemSchema.index({ user: 1, ticket: 1, step: 1 }, { unique: true, partialFilterExpression: { kind: 'step' } });
planItemSchema.index({ user: 1, todo: 1 }, { unique: true, partialFilterExpression: { kind: 'todo' } });

// Open screens are told when a plan changes (utils/liveBus.js).
require('../utils/liveBus').watch(planItemSchema, 'plan');

module.exports = model('PlanItem', planItemSchema);
