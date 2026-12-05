import type { PhaseSize } from './thread';

const PHASE_HEADING = /^(#{1,3})[ \t]+\S+[ \t]+\d+[ \t]*[:.\-–\u2014][ \t]*(.+)$/gm;
/**
 * The plan's phases: each numbered heading at the shallowest level used starts a phase, which runs to the next
 * (or the end); numbered sub-headings (`### Step 1: …`) stay inside their phase.
 */
export function parsePhases(markdown: string): { title: string; text: string; builder?: string; size?: PhaseSize }[] {
  const all = [...markdown.matchAll(PHASE_HEADING)];
  const top = Math.min(...all.map((h) => h[1].length)); // a numbered sub-heading may come before Phase 1
  const heads = all.filter((h) => h[1].length === top);
  return heads.map((h, i) => {
    // The heading may end with " (@username)" and " [minor]" / " [major]", in either order.
    let title = h[2].trim();
    let builder: string | undefined;
    let size: PhaseSize | undefined;
    for (let m: RegExpExecArray | null; (m = /\s+(?:\(@([a-z0-9_-]{1,64})\)|\[([Mm]inor|[Mm]ajor)\])$/.exec(title));) {
      if (m[1]) builder ??= m[1];
      else size ??= m[2].toLowerCase() as PhaseSize;
      title = title.slice(0, m.index).trim();
    }
    return { title, text: markdown.slice(h.index, heads[i + 1]?.index ?? markdown.length).trim(), ...(builder && { builder }), ...(size && { size }) };
  });
}

