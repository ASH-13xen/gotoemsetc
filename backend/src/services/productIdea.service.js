const ProductIdea = require('../models/ProductIdea');
const ApiError = require('../utils/ApiError');

// The Product ideas tab (models/ProductIdea.js). Everyone who can open the
// tab can add, edit and remove any idea — it's a small shared list.

const FIELDS = ['title', 'notes', 'tag', 'status'];
const pick = (body) => Object.fromEntries(FIELDS.filter((f) => body[f] !== undefined).map((f) => [f, body[f]]));

async function list() {
  return ProductIdea.find({ isDeleted: { $ne: true } })
    .select('-isDeleted -deletedAt -deletedBy')
    .sort({ createdAt: -1 })
    .lean();
}

async function create(body, user) {
  const idea = await ProductIdea.create({ ...pick(body), createdBy: user.id, createdByName: user.displayName || user.username });
  return idea.toObject();
}

async function update(id, body) {
  const idea = await ProductIdea.findOneAndUpdate({ _id: id, isDeleted: { $ne: true } }, { $set: pick(body) }, { returnDocument: 'after', runValidators: true }).lean();
  if (!idea) throw ApiError.notFound('Idea not found');
  return idea;
}

async function remove(id, user) {
  const idea = await ProductIdea.findOneAndUpdate(
    { _id: id, isDeleted: { $ne: true } },
    { $set: { isDeleted: true, deletedAt: new Date(), deletedBy: user.id } },
    { returnDocument: 'after' }
  ).lean();
  if (!idea) throw ApiError.notFound('Idea not found');
  return idea;
}

module.exports = { list, create, update, remove };
