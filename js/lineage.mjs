const id = value => typeof value === 'string' && /^[a-f0-9-]{32,72}$/.test(value);
const maxParents = 512;

export function validLineage(value) {
  return value && id(value.series) && id(value.head) && Array.isArray(value.parents) &&
    value.parents.length <= maxParents && value.parents.every(id) &&
    new Set(value.parents).size === value.parents.length && !value.parents.includes(value.head) &&
    typeof value.device === 'string' && value.device.length <= 40 &&
    Number.isSafeInteger(value.savedAt) && value.savedAt >= 0 && value.savedAt <= 8640000000000000;
}

export async function legacyLineage(player) {
  const { revision, ...progress } = player;
  const bytes = new TextEncoder().encode(JSON.stringify(progress));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const head = Array.from(hash, value => value.toString(16).padStart(2, '0')).join('');
  return { series: head, head, parents: [], device: '', savedAt: 0 };
}

export async function advanceLineage(previous, device, now = Date.now()) {
  const base = previous?.lineage ?? (previous ? await legacyLineage(previous) : null);
  const head = crypto.randomUUID();
  return { series: base?.series ?? head, head,
    parents: base ? [...base.parents, base.head].slice(-maxParents) : [], device, savedAt: now };
}

export const lineageOf = player => player.lineage ?? legacyLineage(player);

export function compareLineage(current, incoming) {
  if (!current) return 'empty';
  if (!incoming) return 'unknown';
  if (current.series !== incoming.series) return 'different';
  if (current.head === incoming.head) return 'identical';
  if (incoming.parents.includes(current.head)) return 'newer';
  if (current.parents.includes(incoming.head)) return 'older';
  const local = new Set([current.head, ...current.parents]);
  return incoming.parents.some(id => local.has(id)) ? 'diverged' : 'unknown';
}

export const deviceLabelKey = 'fitquest-preview:device-label';
