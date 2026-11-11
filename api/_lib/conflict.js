// Write conflict (optimistic concurrency). Shared by store.js backends.
export class Conflict extends Error { constructor(m) { super(m || 'write conflict'); this.conflict = true; } }
