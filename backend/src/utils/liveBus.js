const { EventEmitter } = require('events');

// "Something changed" for the screens that show work as it happens (the live
// team board, My work, client progress — routes/board.routes.js streams it).
// Every save or update of a watched collection, from anywhere in the app,
// tells the bus which kind of thing changed; nothing about the change itself
// is sent, so a screen simply fetches again what it is allowed to see. One
// process only: a second server would need its own source of changes.
const bus = new EventEmitter();
bus.setMaxListeners(0);

function changed(kind) {
  bus.emit('change', kind);
}

// Called by a model file before it builds its model.
function watch(schema, kind) {
  const fire = () => changed(kind);
  schema.post('save', fire);
  schema.post(['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'deleteOne', 'deleteMany'], fire);
  schema.post('insertMany', fire);
}

module.exports = { bus, changed, watch };
