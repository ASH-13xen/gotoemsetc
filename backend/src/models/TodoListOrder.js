const { Schema, model } = require('mongoose');

// The order one person keeps their to-do lists in (services/todo.service.js):
// each person drags their own lists — "My lists" and "Shared with me" — into
// the order they like, without changing anyone else's. Lists not in it (new
// ones) come after, oldest first.
const todoListOrderSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    lists: [{ type: Schema.Types.ObjectId, ref: 'TodoList' }],
  },
  { timestamps: true }
);

module.exports = model('TodoListOrder', todoListOrderSchema);
