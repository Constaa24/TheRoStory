import { describe, expect, it } from "vitest";
import { layoutPins } from "./layout";
import type { AtlasStory } from "./model";

const pin = (id: string, x: number, y: number) => ({ id, x, y }) as AtlasStory;
/** One plate unit per pixel, not zoomed: distances below are pixels. */
const lay = (stories: AtlasStory[], over: Partial<Parameters<typeof layoutPins>[0]> = {}) =>
  layoutPins({
    stories, shown: new Set(stories.map((s) => s.id)), stops: null, selected: null, spider: null,
    view: { k: 1, tx: 0, ty: 0 }, us: 1, ...over,
  });
const apart = (a: { sx: number; sy: number }, b: { sx?: number; sy?: number; x?: number | null; y?: number | null }) =>
  Math.hypot(a.sx - (b.sx ?? b.x!), a.sy - (b.sy ?? b.y!));

// Bucharest as it really is: many stories within a few pixels.
const city = [pin("a", 100, 100), pin("b", 104, 102), pin("c", 98, 97), pin("d", 101, 104)];
const far = pin("far", 300, 300);

describe("layoutPins", () => {
  it("merges pins that would overlap into one numbered cluster", () => {
    const { placed, clusters } = lay([...city, far]);
    expect(clusters).toHaveLength(1);
    expect(clusters[0].m.map((s) => s.id).sort()).toEqual(["a", "b", "c", "d"]);
    expect([...placed.keys()]).toEqual(["far"]);
  });

  it("keeps the chosen pin on its spot, with its neighbours' cluster beside it", () => {
    for (const { id } of city) {
      const { placed, clusters, legs } = lay([...city, far], { selected: id });
      const chosen = placed.get(id)!;
      const { x, y } = city.find((s) => s.id === id)!;
      expect(chosen).toMatchObject({ sx: x, sy: y });
      expect(clusters).toHaveLength(1);
      // The ring round a chosen pin (15) and a cluster's (17.5) don't touch.
      expect(apart(chosen, clusters[0])).toBeGreaterThan(32.5);
      expect(legs).toHaveLength(1);
    }
  });

  it("moves a single neighbour off the chosen pin even when both are on one spot", () => {
    const { placed, legs } = lay([pin("a", 50, 50), pin("b", 50, 50)], { selected: "b" });
    expect(placed.get("b")).toMatchObject({ sx: 50, sy: 50 });
    expect(apart(placed.get("b")!, placed.get("a")!)).toBeGreaterThan(25);
    expect(legs[0]).toMatchObject({ x1: 50, y1: 50 });
  });

  it("leaves pins that are clear of the chosen one where they belong", () => {
    const { placed, legs } = lay([pin("a", 50, 50), pin("b", 90, 50)], { selected: "a" });
    expect(placed.get("b")).toMatchObject({ sx: 90, sy: 50 });
    expect(legs).toHaveLength(0);
  });

  it("fans out a journey's stops that share a spot, so every number can be read", () => {
    const { placed, clusters, legs } = lay([...city, far], { stops: ["c", "far", "a", "b"], selected: "a" });
    expect(clusters).toHaveLength(0);
    const stops = ["c", "a", "b"].map((id) => placed.get(id)!);
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) expect(apart(stops[i], stops[j])).toBeGreaterThan(40);
    expect(legs).toHaveLength(3);
    expect(placed.get("far")).toMatchObject({ sx: 300, sy: 300, dim: false });
    expect(placed.get("d")).toMatchObject({ dim: true });
  });

  it("fans out the cluster the reader opened", () => {
    const key = lay(city).clusters[0].key;
    const { placed, clusters, legs } = lay([...city, far], { spider: key });
    expect(clusters).toHaveLength(0);
    expect(placed.size).toBe(5);
    expect(legs).toHaveLength(4);
  });

  it("follows the zoom, and leaves out stories with no place or filtered away", () => {
    const { placed } = lay([pin("a", 10, 10), pin("b", 20, 10), { ...pin("n", 0, 0), x: null, y: null }], {
      shown: new Set(["a", "n"]), view: { k: 3, tx: -5, ty: 7 },
    });
    expect([...placed.keys()]).toEqual(["a"]);
    expect(placed.get("a")).toMatchObject({ sx: 25, sy: 37 });
  });
});
