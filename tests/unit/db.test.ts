import { describe, expect, it } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { QueueDb, blobKey } from "../../src/shared/db";
import { job } from "./helpers";

describe("QueueDb", () => {
  it("jobs, blobs and kv; deleteJob also deletes the job's files", async () => {
    const db = await QueueDb.open(new IDBFactory());
    await db.putJobs([job("a"), job("b")]);
    await db.putBlob(blobKey("src", "a"), new Blob([new Uint8Array([1, 2, 3])]));
    await db.putBlob(blobKey("out", "a"), new Blob(["out"]));
    await db.setKV("order", ["b", "a"]);

    expect((await db.allJobs()).map((j) => j.id).sort()).toEqual(["a", "b"]);
    const blob = await db.getBlob(blobKey("src", "a"));
    expect(new Uint8Array(await blob!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect(await db.getKV("order")).toEqual(["b", "a"]);

    await db.deleteJob("a");
    expect((await db.allJobs()).map((j) => j.id)).toEqual(["b"]);
    expect(await db.blobKeys()).toEqual([]);
    db.close();
  });
});
