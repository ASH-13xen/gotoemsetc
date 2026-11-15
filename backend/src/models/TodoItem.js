const { Schema, model } = require('mongoose');
const { TICKET_QUADRANT } = require('../config/constants');

// One item on a to-do list (services/todo.service.js).
//
// state: 'open' → 'done' (a member ticked it, waiting for the host's check)
//        → 'verified' (the host verified it, or ticked it themselves; on a
//        list with nobody else on it a tick is verified at once).
// The host can send a ticked item back ("not done") — it reopens with the
// host's note. An item made into a ticket follows it: verified when the
// ticket completes, reopened when it is rejected. Removing an item only
// hides it (removedAt); nothing is deleted.
const historySchema = new Schema(
  {
    at: { type: Date, default: Date.now },
    by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    action: { type: String, required: true },
    note: { type: String, trim: true },
  },
  { _id: false }
);

const todoItemSchema = new Schema(
  {
    list: { type: Schema.Types.ObjectId, ref: 'TodoList', required: true, index: true },
    text: { type: String, required: true, trim: true, maxlength: 500 },
    notes: { type: String, trim: true, maxlength: 5000, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    assignee: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    dueAt: { type: Date, default: null },
    quadrant: { type: String, enum: [...Object.values(TICKET_QUADRANT), null], default: null },
    state: { type: String, enum: ['open', 'done', 'verified'], default: 'open', index: true },
    doneBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    doneAt: { type: Date, default: null },
    verifiedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    verifiedAt: { type: Date, default: null },
    // The host's last "not done" — shown on the item until it is ticked again.
    sentBackNote: { type: String, trim: true, default: '' },
    // Made into a ticket.
    ticket: { type: Schema.Types.ObjectId, ref: 'Ticket', default: null, index: true },
    // Position in the list (smaller first); fractional, for drag-to-reorder.
    order: { type: Number, default: () => Date.now() },
    removedAt: { type: Date, default: null },
    removedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    history: [historySchema],
  },
  { timestamps: true }
);

module.exports = model('TodoItem', todoItemSchema);
