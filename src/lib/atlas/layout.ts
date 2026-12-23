import type { AtlasStory } from './model';

export type View = { k: number; tx: number; ty: number };
/** A story's pin: where it stands on the plate, and whether a journey dims it. */
export type Placed = AtlasStory & { sx: number; sy: number; dim: boolean };
export type Cluster = { key: string; x: number; y: number; m: Placed[] };
/** From a pin that had to step aside (x2, y2) back to its true place. */
export type Leg = { x1: number; y1: number; x2: number; y2: number };

/** On screen, in pixels. Pins closer than this merge into a cluster. */
const MERGE = 22;
/** A journey's stops carry their number, so they need a little more. */
const STOP_GAP = 30;
/** How far a pin, or a cluster, stands from the chosen one it would cover. */
const PIN_ASIDE = 29;
const CLUSTER_ASIDE = 37;

type Group = { x: number; y: number; m: Placed[] };

/** Puts together the pins that are within `reach` of one another. */
const gather = (pins: readonly Placed[], reach: number): Group[] => {
  const groups: Group[] = [];
  for (const p of pins) {
    const g = groups.find((c) => Math.hypot(c.x - p.sx, c.y - p.sy) < reach);
    if (!g) { groups.push({ x: p.sx, y: p.sy, m: [p] }); continue; }
    g.m.push(p);
    g.x = g.m.reduce((a, o) => a + o.sx, 0) / g.m.length;
    g.y = g.m.reduce((a, o) => a + o.sy, 0) / g.m.length;
  }
  return groups;
};

type Options = {
  stories: readonly AtlasStory[];
  shown: ReadonlySet<string>;
  /** The active journey's stops in order, or null. */
  stops: readonly string[] | null;
  selected: string | null;
  /** The key of the cluster the reader has fanned out, if any. */
  spider: string | null;
  view: View;
  /** Plate units per CSS pixel. */
  us: number;
};

/**
 * Where every pin stands at this zoom. Pins that would overlap merge into a
 * numbered cluster, but never the chosen story or a journey's stops: whatever
 * the reader is following stays in view. Stories that share a spot can't be
 * told apart by zooming, so a group the reader opens, and stops on one spot,
 * fan out round their centre, and anything standing on the chosen pin moves
 * to its side. Each pin that moved keeps a leg to its true place.
 */
export const layoutPins = ({ stories, shown, stops, selected, spider, view, us }: Options) => {
  const placed = new Map<string, Placed>();
  const clusters: Cluster[] = [];
  const legs: Leg[] = [];
  const spiderSet = new Set(spider?.split('|'));

  const loose: Placed[] = [];
  const stopPins: Placed[] = [];
  for (const s of stories) {
    if (s.x == null) continue;
    const isStop = !!stops?.includes(s.id);
    if (!isStop && !shown.has(s.id)) continue;
    const pin = { ...s, sx: s.x * view.k + view.tx, sy: s.y! * view.k + view.ty, dim: !!stops && !isStop };
    if (isStop) stopPins.push(pin);
    else if (pin.dim || (s.id === selected && !spiderSet.has(s.id))) placed.set(s.id, pin);
    else loose.push(pin);
  }

  const fan = ({ x, y, m }: Group) => {
    const n = m.length;
    const r = (n <= 2 ? 24 : n <= 4 ? 30 : 40) * us;
    m.forEach((pin, i) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / n + (n === 2 ? Math.PI / 2 : 0);
      const [sx, sy] = [x + r * Math.cos(a), y + r * Math.sin(a)];
      legs.push({ x1: pin.sx, y1: pin.sy, x2: sx, y2: sy });
      placed.set(pin.id, { ...pin, sx, sy });
    });
  };

  if (stops) {
    stopPins.sort((a, b) => stops.indexOf(a.id) - stops.indexOf(b.id));
    for (const g of gather(stopPins, STOP_GAP * us)) {
      if (g.m.length > 1) fan(g);
      else placed.set(g.m[0].id, g.m[0]);
    }
  }

  const chosen = !stops && selected ? placed.get(selected) : undefined;
  for (const g of gather(loose, MERGE * us)) {
    const { m } = g;
    if (m.length > 1 && m.some((s) => spiderSet.has(s.id))) { fan(g); continue; }
    let { x, y } = g;
    if (chosen) {
      const [dx, dy] = [x - chosen.sx, y - chosen.sy];
      const d = Math.hypot(dx, dy);
      const gap = (m.length > 1 ? CLUSTER_ASIDE : PIN_ASIDE) * us;
      if (d < gap) {
        // Straight away from it; on the very same spot, to its lower right.
        const [ux, uy] = d > 0.5 * us ? [dx / d, dy / d] : [0.8, 0.6];
        [x, y] = [chosen.sx + ux * gap, chosen.sy + uy * gap];
        legs.push({ x1: g.x, y1: g.y, x2: x, y2: y });
      }
    }
    if (m.length > 1) clusters.push({ key: m.map((s) => s.id).sort().join('|'), x, y, m });
    else placed.set(m[0].id, { ...m[0], sx: x, sy: y });
  }
  return { placed, legs, clusters };
};
