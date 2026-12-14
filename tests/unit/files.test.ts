import { describe, expect, it } from "vitest";
import { FileLibrary } from "../../src/app/files";

describe("FileLibrary.remove", () => {
  it("removes one entry and returns it", () => {
    const lib = new FileLibrary();
    const a = lib.add({ name: "a", imageId: "img-a", width: 1, height: 1 });
    lib.add({ name: "b", imageId: "img-b", width: 1, height: 1 });
    expect(lib.remove(a.id)?.name).toBe("a");
    expect(lib.list.map((f) => f.name)).toEqual(["b"]);
    expect(lib.usesImage("img-a")).toBe(false);
    expect(lib.remove(a.id)).toBeUndefined();
  });
});

describe("FileLibrary.insert", () => {
  it("puts a removed entry back where it was, once", () => {
    const lib = new FileLibrary();
    lib.add({ name: "a", imageId: "img-a", width: 1, height: 1 });
    const b = lib.add({ name: "b", imageId: "img-b", width: 1, height: 1 });
    lib.add({ name: "c", imageId: "img-c", width: 1, height: 1 });
    lib.remove(b.id);
    lib.insert(b, 1);
    lib.insert(b, 0);
    expect(lib.list.map((f) => f.name)).toEqual(["a", "b", "c"]);
  });
});
