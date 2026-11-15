const { Schema, model } = require('mongoose');

// A to-do list (services/todo.service.js). Whoever makes it is the host; the
// host shares it with members. Only the host and members ever see it — not the
// CEO or admin, unless they are on it. A list is archived, never deleted.
const memberSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    addedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    addedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const todoListSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    color: { type: String, trim: true, default: '#3f5bc8' },
    host: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    members: [memberSchema],
    // Members may add items (the host always can).
    membersCanAdd: { type: Boolean, default: true },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

todoListSchema.index({ 'members.user': 1 });

module.exports = model('TodoList', todoListSchema);
