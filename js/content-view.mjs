export function node(tag, text, parent) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  parent?.append(element);
  return element;
}

export function button(parent, label, action) {
  const element = node('button', label, parent);
  element.type = 'button';
  element.addEventListener('click', action);
  return element;
}

export function field(parent, label, tag = 'input') {
  const container = node('label', label, parent);
  return node(tag, undefined, container);
}

export function options(select, values) {
  for (const [value, label] of values) {
    const option = node('option', label, select);
    option.value = value;
  }
}

export function jsonDownload(name, value) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value)], { type: 'application/json' }));
  const link = node('a', undefined, document.body);
  link.href = url;
  link.download = name;
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function createMedia(library) {
  const urls = new Map();
  const entries = new Map(library.entries.map(entry => [entry.id, entry]));
  return {
    clear() {
      for (const url of urls.values()) URL.revokeObjectURL(url);
      urls.clear();
    },
    resolve(id) {
      const entry = entries.get(id);
      return entry?.enabled && !entry.deleted ? entry : undefined;
    },
    show(parent, id, allow = () => true) {
      const entry = this.resolve(id);
      if (!entry || !allow(entry)) return;
      const asset = entry.type === 'media' ? entry : this.resolve(entry.data.asset);
      if (!asset || !allow(asset) || asset.data.availability === 'pending') return;
      const { mime, base64 } = asset.data;
      if (!urls.has(asset.id)) {
        const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
        urls.set(asset.id, URL.createObjectURL(new Blob([bytes], { type: mime })));
      }
      const kind = mime.split('/')[0];
      const element = node({ image: 'img', video: 'video', audio: 'audio' }[kind], undefined, parent);
      if (kind === 'image') element.alt = entry.name;
      else { element.controls = true; element.preload = 'none'; }
      element.src = urls.get(asset.id);
      return element;
    },
  };
}
