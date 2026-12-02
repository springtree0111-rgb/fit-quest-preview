import { parsePackage, planImport } from './content-schema.mjs';

function dimensions(bytes, mime) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (i, n) => String.fromCharCode(...bytes.subarray(i, i + n));
  if (mime === 'image/png') return bytes.length >= 24 && bytes[0] === 137 &&
    ascii(1, 3) === 'PNG' && ascii(12, 4) === 'IHDR' ? [view.getUint32(16), view.getUint32(20)] : null;
  if (mime === 'image/gif') return bytes.length >= 10 && ['GIF87a', 'GIF89a'].includes(ascii(0, 6)) ?
    [view.getUint16(6, true), view.getUint16(8, true)] : null;
  if (mime === 'image/webp') {
    if (bytes.length < 30 || ascii(0, 4) !== 'RIFF' || ascii(8, 4) !== 'WEBP') return null;
    const chunk = ascii(12, 4);
    if (chunk === 'VP8X') return [1 + (view.getUint32(24, true) & 0xffffff), 1 + (view.getUint32(26, true) >>> 8)];
    if (chunk === 'VP8L' && bytes[20] === 47) {
      const bits = view.getUint32(21, true);
      return [1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff)];
    }
    if (chunk === 'VP8 ' && bytes[23] === 157 && bytes[24] === 1 && bytes[25] === 42) {
      return [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff];
    }
    return null;
  }
  if (mime === 'image/jpeg' && bytes[0] === 255 && bytes[1] === 216) {
    for (let pos = 2; pos + 4 < bytes.length;) {
      if (bytes[pos++] !== 255) return null;
      const marker = bytes[pos++];
      if (marker === 255) { pos--; continue; }
      if (marker === 217 || marker === 218) break;
      const size = view.getUint16(pos);
      if (size < 2 || pos + size > bytes.length) break;
      if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker) && size >= 7) {
        return [view.getUint16(pos + 5), view.getUint16(pos + 3)];
      }
      pos += size;
    }
  }
  return null;
}

function requiredIds(condition) {
  if (['read', 'owned'].includes(condition?.op)) return [condition.id];
  return condition?.op === 'all' ? condition.conditions.flatMap(requiredIds) : [];
}

export function validateAuthorPackage(raw, library) {
  const errors = [];
  const warnings = [];
  let plan;
  let pkg;
  try {
    pkg = parsePackage(raw);
    plan = planImport(library, pkg);
  } catch (error) {
    return { errors: [error.message], warnings, information: [], plan: null };
  }
  for (const entry of pkg.entries) {
    const { data, type } = entry;
    if (type === 'media' && data.availability === 'pending') warnings.push(entry.id + ' ・ 素材未同梱');
    if (type === 'media' && data.scope === 'local') warnings.push(entry.id + ' ・ 端末限定素材');
    if (type === 'media' && data.base64 && data.mime.startsWith('image/')) {
      const bytes = Uint8Array.from(atob(data.base64), char => char.charCodeAt(0));
      const size = dimensions(bytes, data.mime);
      if (!size || size.some(side => side < 1 || side > 4096) || size[0] * size[1] > 12000000) {
        errors.push(entry.id + ' ・ 画像形式または寸法（最大4096px・1,200万画素）');
      }
    }
    if (type === 'dropTable') {
      const weight = data.rows.reduce((n, item) => n + item.weight, 0);
      if (!Number.isFinite(weight) || weight <= 0) errors.push(entry.id + ' ・ 抽選重みの合計');
    }
  }
  const graph = new Map(plan.next.entries.map(entry => [entry.id, requiredIds(entry.unlock)]));
  const visited = new Set();
  const active = new Set();
  // Iterative traversal keeps imported condition chains off the JS call stack.
  for (const { id } of pkg.entries) {
    const todo = [[id, false]];
    while (todo.length) {
      const [key, done] = todo.pop();
      if (done) { active.delete(key); visited.add(key); continue; }
      if (active.has(key)) { errors.push(key + ' ・ 必須解放条件の循環'); continue; }
      if (visited.has(key)) continue;
      active.add(key);
      todo.push([key, true], ...(graph.get(key) ?? []).map(next => [next, false]));
    }
  }
  return { errors, warnings, information: ['追加 ' + plan.added + '件、更新 ' + plan.updated + '件'],
    plan: errors.length ? null : plan };
}
