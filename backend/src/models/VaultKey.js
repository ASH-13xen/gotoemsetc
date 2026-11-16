const { Schema, model } = require('mongoose');

// The client vault's own key (services/hub/vaultCrypto.js). Every saved client
// password is encrypted with it. The key itself is only ever stored wrapped —
// encrypted — twice over:
//   - by the server's key (CLIENT_VAULT_KEY, else derived from
//     EXTRA_DETAILS_ENCRYPTION_KEY), so the vault opens by itself day to day;
//   - by the recovery code an admin saved, so a changed or lost server key
//     never loses the vault: an admin unlocks it with the code, and it is
//     wrapped again by the new server key. Nothing else is re-encrypted.
// One record (name: 'client-vault'); never deleted.
const vaultKeySchema = new Schema(
  {
    name: { type: String, required: true, unique: true },
    serverWrapped: { type: String, required: true },
    // A fingerprint of the server key that wrapped it — tells a changed key at a glance.
    serverKeyId: { type: String, required: true },
    recoveryWrapped: { type: String, default: null },
    recoverySalt: { type: String, default: null },
    recoverySetAt: { type: Date, default: null },
    recoverySetBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    // The last time it was unlocked with the recovery code.
    unlockedAt: { type: Date, default: null },
    unlockedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

module.exports = model('VaultKey', vaultKeySchema);
