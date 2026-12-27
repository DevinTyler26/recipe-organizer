type Owned = { ownerId: string };

// Reads can overlap live pulses, reconnects and optimistic edits. Use logical
// order so even writes that finish in the same millisecond invalidate old reads.
export class ShoppingListSync {
  private sequence = 0;
  private applied = 0;
  private pending = new Map<string, number>();
  private settled = new Map<string, number>();
  private tail = Promise.resolve();

  invalidateReads() {
    this.applied = ++this.sequence;
  }

  isPending(ownerId: string) {
    return this.pending.has(ownerId);
  }

  write<T>(operations: Owned[], send: () => Promise<T>) {
    const owners = new Set(operations.map(({ ownerId }) => ownerId));
    for (const owner of owners) {
      this.pending.set(owner, (this.pending.get(owner) ?? 0) + 1);
    }
    const result = this.tail.then(send).finally(() => {
      for (const owner of owners) {
        const remaining = this.pending.get(owner)! - 1;
        if (remaining) this.pending.set(owner, remaining);
        else this.pending.delete(owner);
        this.settled.set(owner, ++this.sequence);
      }
    });
    this.tail = result.then(() => undefined, () => undefined);
    return result;
  }

  startRead() {
    const started = ++this.sequence;
    return <T extends Owned>(incoming: T[], current: T[], offline: Owned[]) => {
      if (started <= this.applied) return null;
      this.applied = started;
      const protectedOwners = new Set(offline.map(({ ownerId }) => ownerId));
      const preserved = new Map<string, T>();
      for (const list of current) {
        const id = list.ownerId;
        if (protectedOwners.has(id) || this.isPending(id) ||
            (this.settled.get(id) ?? 0) > started) {
          preserved.set(id, list);
        }
      }
      const merged = incoming.map((list) => {
        const local = preserved.get(list.ownerId);
        preserved.delete(list.ownerId);
        return local ?? list;
      });
      return merged.concat([...preserved.values()]);
    };
  }
}
