import { ShoppingListSync } from "@/lib/shopping-list-sync";

const local = { ownerId: "owner", cups: 5 };
const stale = { ...local, cups: 2 };
const shared = { ownerId: "friend", cups: 6 };

describe("shopping list refresh", () => {
  it("refreshes other lists while preserving edits through the last queued write", async () => {
    const sync = new ShoppingListSync();
    const sent: number[] = [];
    const first = sync.write([local], async () => { sent.push(1); });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const second = sync.write([local], async () => {
      sent.push(2);
      await gate;
    });

    expect(sync.startRead()([stale, shared], [local], [])).toEqual([local, shared]);
    await first;
    const pulse = sync.startRead();
    expect(pulse([shared], [local], [])).toEqual([shared, local]);
    const beforeCommit = sync.startRead();
    release();
    await second;
    expect(sent).toEqual([1, 2]);
    expect(beforeCommit([stale], [local], [])).toEqual([local]);
    const combined = { ...local, cups: 8 };
    expect(sync.startRead()([combined], [local], [])).toEqual([combined]);
  });

  it("ignores out-of-order GETs and reads from a prior connection", () => {
    const sync = new ShoppingListSync();
    const poll = sync.startRead();
    expect(sync.startRead()([local], [stale], [])).toEqual([local]);
    expect(poll([stale], [local], [])).toBeNull();
    const oldConnection = sync.startRead();
    sync.invalidateReads();
    expect(oldConnection([stale], [local], [])).toBeNull();
  });

  it("protects an offline queue during reconnect and adopts the server total once", async () => {
    const sync = new ShoppingListSync();
    const reconnect = sync.startRead();
    expect(reconnect([stale, shared], [local], [local])).toEqual([local, shared]);
    const older = sync.startRead();
    await sync.write([local], async () => undefined);
    expect(older([stale], [local], [])).toEqual([local]);
    expect(sync.startRead()([local], [local], [])).toEqual([local]);
  });

  it("continues after a failed write", async () => {
    const sync = new ShoppingListSync();
    const failed = sync.write([local], async () => { throw Error("offline"); });
    const next = sync.write([local], async () => "saved");
    await expect(failed).rejects.toThrow("offline");
    await expect(next).resolves.toBe("saved");
    expect(sync.isPending(local.ownerId)).toBe(false);
  });
});
