import { describe, expect, it } from "vitest";
import {
  MAX_TEXT_PIXELS,
  textImageFits,
  anchoredTransform,
  clampFontSize,
  clampOutlineWidth,
  DEFAULT_TEXT_STYLE,
  formatCount,
  keepInsideX,
  layoutText,
  LINE_HEIGHT,
  MAX_TEXT_LENGTH,
  normalizeHex,
  pasteFits,
  wrap,
  type TextStyle,
} from "../../src/model/text";
import { apply, layerToDoc, type Transform } from "../../src/model/transform";
import { EMPTY_DOC, findLayer, resizeCanvas, type Doc, type TextLayer } from "../../src/model/document";
import { History } from "../../src/commands/history";
import { addTextLayerCommand, editTextCommand } from "../../src/commands/text-commands";

// Every character is 10 px wide; a space too.
const measure = (s: string) => s.length * 10;
const style = (patch: Partial<TextStyle> = {}): TextStyle => ({ ...DEFAULT_TEXT_STYLE, size: 20, outlineWidth: 4, ...patch });

describe("wrap", () => {
  it("keeps a line that fits", () => {
    expect(wrap("hello world", 200, measure)).toEqual(["hello world"]);
  });
  it("breaks at spaces, keeping every character", () => {
    const lines = wrap("one two three four", 90, measure);
    expect(lines).toEqual(["one two ", "three ", "four"]);
    expect(lines.join("")).toBe("one two three four");
  });
  it("breaks a word too long for the box", () => {
    expect(wrap("abcdefghij", 40, measure)).toEqual(["abcd", "efgh", "ij"]);
    expect(wrap("hi abcdefgh", 40, measure)).toEqual(["hi ", "abcd", "efgh"]);
  });
  it("never wraps without a box", () => {
    expect(wrap("a very long line indeed", Infinity, measure)).toEqual(["a very long line indeed"]);
  });
});

describe("layoutText", () => {
  it("fits its text when there is no box, with room for the outline", () => {
    const l = layoutText("hello", style(), measure);
    expect(l.lines).toHaveLength(1);
    // pad = outline/2 + 8% of the size, rounded up
    expect(l.pad).toBe(2 + 2);
    expect(l.width).toBe(50 + 2 * l.pad);
    expect(l.height).toBe(Math.ceil(20 * LINE_HEIGHT + 2 * l.pad));
    expect(l.lines[0]).toMatchObject({ text: "hello", x: l.pad, width: 50 });
  });
  it("starts a new line at each line break", () => {
    const l = layoutText("top\nbottom text", style(), measure);
    expect(l.lines.map((x) => x.text)).toEqual(["top", "bottom text"]);
    expect(l.width).toBe(110 + 2 * l.pad);
    expect(l.lines[1]!.baseline - l.lines[0]!.baseline).toBeCloseTo(20 * LINE_HEIGHT);
  });
  it("wraps to a box and is the box's width", () => {
    const l = layoutText("one two three four", style(), measure, 98);
    expect(l.width).toBe(98);
    expect(l.lines.map((x) => x.text)).toEqual(["one two", "three", "four"]);
  });
  it("wraps at a maximum width but stays as narrow as its widest line (#74)", () => {
    const long = layoutText("one two three four", style(), measure, undefined, undefined, 98);
    expect(long.lines.map((x) => x.text)).toEqual(["one two", "three", "four"]);
    expect(long.width).toBe(70 + 2 * long.pad);
    const short = layoutText("hi", style(), measure, undefined, undefined, 98);
    expect(short.width).toBe(20 + 2 * short.pad);
  });
  it("lets a box win over a maximum width", () => {
    const l = layoutText("one two three four", style(), measure, 200, undefined, 98);
    expect(l.width).toBe(200);
    expect(l.lines).toHaveLength(1);
  });
  it("aligns lines left, centre and right inside the text area", () => {
    const text = "abcd\nab";
    const left = layoutText(text, style({ align: "left" }), measure);
    const center = layoutText(text, style({ align: "center" }), measure);
    const right = layoutText(text, style({ align: "right" }), measure);
    expect(left.lines.map((l) => l.x)).toEqual([4, 4]);
    expect(center.lines.map((l) => l.x)).toEqual([4, 14]);
    expect(right.lines.map((l) => l.x)).toEqual([4, 24]);
  });
  it("never has an empty size, even with no text", () => {
    const l = layoutText("", style(), measure);
    expect(l.width).toBeGreaterThan(0);
    expect(l.height).toBeGreaterThan(0);
  });
});

describe("the text length limit (#76)", () => {
  it("is 3,000 characters", () => {
    expect(MAX_TEXT_LENGTH).toBe(3000);
    expect(formatCount(MAX_TEXT_LENGTH)).toBe("3,000");
  });
  it("lets a paste in up to the limit, and no further", () => {
    expect(pasteFits("ab", 2, 2, "x".repeat(2998))).toBe(true);
    expect(pasteFits("ab", 2, 2, "x".repeat(2999))).toBe(false);
  });
  it("counts only what is left of the text outside the selection", () => {
    const full = "y".repeat(3000);
    expect(pasteFits(full, 0, 3000, "short")).toBe(true);
    expect(pasteFits(full, 10, 5, "abcde")).toBe(true);
    expect(pasteFits(full, 0, 4, "abcde")).toBe(false);
  });
  it("counts a Windows line break as one character, as the text box stores it", () => {
    expect(pasteFits("", 0, 0, "x".repeat(2998) + "\r\n")).toBe(true);
    expect(pasteFits("", 0, 0, "x".repeat(2999) + "\r\n")).toBe(true);
    expect(pasteFits("", 0, 0, "x".repeat(3000) + "\r")).toBe(false);
  });
});

describe("keepInsideX", () => {
  const t = (x: number, patch: Partial<Transform> = {}): Transform => ({ x, y: 50, scaleX: 1, scaleY: 1, rotation: 0, ...patch });
  it("leaves text that is inside the margins alone", () => {
    const at = t(200);
    expect(keepInsideX(at, 100, 400, 10)).toBe(at);
  });
  it("moves text that runs past either edge back inside the margin", () => {
    expect(keepInsideX(t(380), 100, 400, 10).x).toBe(340);
    expect(keepInsideX(t(20), 100, 400, 10).x).toBe(60);
  });
  it("centres text wider than the space between the margins", () => {
    expect(keepInsideX(t(50), 390, 400, 10).x).toBe(200);
  });
  it("counts the layer's scale and leaves rotated text alone", () => {
    expect(keepInsideX(t(380, { scaleX: 2 }), 50, 400, 10).x).toBe(340);
    const turned = t(380, { rotation: 0.3 });
    expect(keepInsideX(turned, 100, 400, 10)).toBe(turned);
  });
});

describe("anchoredTransform", () => {
  const corner = (t: Transform, w: number, h: number, lx: number, ly: number) => apply(layerToDoc(t, w, h), lx, ly);

  it("top-anchored centred text keeps its top edge's middle", () => {
    const t: Transform = { x: 100, y: 50, scaleX: 1, scaleY: 1, rotation: 0 };
    const n = anchoredTransform(t, { width: 80, height: 30 }, { width: 120, height: 60 }, "center", "top");
    expect(corner(n, 120, 60, 60, 0)).toEqual(corner(t, 80, 30, 40, 0));
  });
  it("bottom-anchored text grows upward", () => {
    const t: Transform = { x: 100, y: 200, scaleX: 1, scaleY: 1, rotation: 0 };
    const n = anchoredTransform(t, { width: 80, height: 30 }, { width: 80, height: 90 }, "center", "bottom");
    expect(n.y).toBe(170);
    expect(corner(n, 80, 90, 40, 90)).toEqual(corner(t, 80, 30, 40, 30));
  });
  it("keeps the aligned side on rotated, scaled and flipped layers", () => {
    const t: Transform = { x: 10, y: 20, scaleX: -1.5, scaleY: 2, rotation: 0.7 };
    for (const [align, lx] of [["left", 0], ["right", 1]] as const) {
      const n = anchoredTransform(t, { width: 40, height: 20 }, { width: 70, height: 50 }, align, "top");
      const [ax, ay] = corner(t, 40, 20, lx * 40, 0);
      const [bx, by] = corner(n, 70, 50, lx * 70, 0);
      expect(bx).toBeCloseTo(ax);
      expect(by).toBeCloseTo(ay);
    }
  });
});

describe("clamping", () => {
  it("font size and outline width stay in range; nonsense gets the default", () => {
    expect(clampFontSize(2)).toBe(4);
    expect(clampFontSize(5000)).toBe(1000);
    expect(clampFontSize(NaN)).toBe(DEFAULT_TEXT_STYLE.size);
    expect(clampOutlineWidth(-3)).toBe(0);
    expect(clampOutlineWidth(12.6)).toBe(13);
  });
  it("colours are #rrggbb", () => {
    expect(normalizeHex("FFaa00", "#000000")).toBe("#ffaa00");
    expect(normalizeHex("#12345", "#000000")).toBe("#000000");
  });
});

describe("text commands", () => {
  const layer: TextLayer = {
    id: "t1",
    kind: "text",
    name: "Text",
    visible: true,
    opacity: 1,
    blendMode: "normal",
    transform: { x: 50, y: 20, scaleX: 1, scaleY: 1, rotation: 0 },
    text: "hi",
    style: DEFAULT_TEXT_STYLE,
    anchor: "top",
    imageId: "img-a",
    width: 40,
    height: 30,
  };
  const start: Doc = resizeCanvas(EMPTY_DOC, 100, 100);

  it("adding and editing are undo steps that restore everything they changed", () => {
    const released: string[] = [];
    const h = new History(start, 200, (ids) => released.push(...ids));
    h.execute(addTextLayerCommand(layer));
    h.execute(editTextCommand("t1", { text: "hello", imageId: "img-b", width: 60, boxWidth: 80 }));
    expect(findLayer(h.doc, "t1")).toMatchObject({ text: "hello", imageId: "img-b", width: 60, boxWidth: 80 });
    h.undo();
    const back = findLayer(h.doc, "t1") as TextLayer;
    expect(back).toEqual(layer);
    expect("boxWidth" in back).toBe(false);
    h.redo();
    expect(findLayer(h.doc, "t1")).toMatchObject({ text: "hello", imageId: "img-b" });
    h.undo();
    h.undo();
    expect(h.doc.layers).toHaveLength(0);
    expect(released).toEqual([]);
  });

  it("an undone edit's image is freed when a new edit replaces it", () => {
    const released: string[] = [];
    const h = new History(start, 200, (ids) => released.push(...ids));
    h.execute(addTextLayerCommand(layer));
    h.execute(editTextCommand("t1", { text: "a", imageId: "img-b" }));
    h.undo();
    h.execute(editTextCommand("t1", { text: "c", imageId: "img-c" }));
    expect(released).toEqual(["img-b"]);
  });

  it("the replaced image is freed once the edit falls off the undo stack", () => {
    const released: string[] = [];
    const h = new History(start, 2, (ids) => released.push(...ids));
    h.execute(addTextLayerCommand(layer));
    h.execute(editTextCommand("t1", { text: "a", imageId: "img-b" }));
    h.execute(editTextCommand("t1", { text: "b", imageId: "img-c" }));
    // The add step fell off; img-a is still reachable by undoing the first edit.
    expect(released).toEqual([]);
    h.execute(editTextCommand("t1", { text: "c", imageId: "img-d" }));
    expect(released).toEqual(["img-a"]);
  });

  it("refuses an edit on a layer that isn't text", () => {
    const h = new History(start);
    expect(() => h.execute(editTextCommand("nope", { text: "x" }))).toThrow(/No text layer/);
  });
});

describe("text helpers", () => {
  it("adds room above and below for glyphs taller than the line", async () => {
    const { layoutText, DEFAULT_TEXT_STYLE } = await import("../../src/model/text");
    const style = { ...DEFAULT_TEXT_STYLE, size: 100, outlineWidth: 0 };
    const measure = (s: string) => s.length * 50;
    const plain = layoutText("A", style, measure);
    const tall = layoutText("A", style, measure, undefined, { ascent: 80, descent: 20, inkAscent: 120, inkDescent: 40 });
    expect(tall.padTop).toBeGreaterThan(plain.padTop);
    expect(tall.padBottom).toBeGreaterThan(plain.padBottom);
    expect(tall.lines[0]!.baseline - tall.padTop).toBeCloseTo(plain.lines[0]!.baseline - plain.padTop);
    expect(tall.height).toBe(plain.height + (tall.padTop - plain.padTop) + (tall.padBottom - plain.padBottom));
  });

  it("placePoint puts a layer's corner at a document point, rotated too", async () => {
    const { placePoint } = await import("../../src/model/text");
    const { apply, layerToDoc } = await import("../../src/model/transform");
    const t = { x: 0, y: 0, scaleX: -1, scaleY: 1, rotation: 0.7 };
    const placed = placePoint(t, 40, 20, 0, 1, [100, 50]);
    const [x, y] = apply(layerToDoc(placed, 40, 20), 0, 20);
    expect(x).toBeCloseTo(100);
    expect(y).toBeCloseTo(50);
  });

  it("names text layers after their first line", async () => {
    const { textLayerName } = await import("../../src/model/text");
    expect(textLayerName("  hello\nworld")).toBe("hello");
    expect(textLayerName("   ")).toBe("Text");
    const long = textLayerName("x".repeat(50));
    expect(long.length).toBe(32);
    expect(long.endsWith("…")).toBe(true);
  });

  it("sizes captions to the canvas", async () => {
    const { captionPreset } = await import("../../src/model/text");
    const p = captionPreset(1000, 800);
    expect(p.boxWidth).toBe(1000 - 2 * p.margin);
    expect(p.style).toMatchObject({ font: "Anton", align: "center", fill: "#ffffff", outline: "#000000" });
    expect(p.style.size).toBe(111);
  });
});

describe("textImageFits (#79)", () => {
  it("allows images up to the side limit and the pixel budget", () => {
    expect(textImageFits(8192, 4096, 8192)).toBe(true);
    expect(textImageFits(8193, 10, 8192)).toBe(false);
    expect(textImageFits(10, 8193, 8192)).toBe(false);
    expect(textImageFits(4096, 4096, 4096)).toBe(true);
    // Under the side limit, but too many pixels to hold.
    expect(textImageFits(8192, 8192, 16384)).toBe(false);
    expect(MAX_TEXT_PIXELS).toBe(8192 * 4096);
  });
});
