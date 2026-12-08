import { catalog } from './catalog.mjs';
import { formArtStatus, hasFormGuide, installFormZoom, renderFormGuide } from './form-view.mjs';

const guideIds = catalog.map((_, id) => id).filter(hasFormGuide);

document.getElementById('review-list').replaceChildren(...guideIds.map(id => {
  const item = document.createElement('li');
  const link = document.createElement('a');
  link.href = '#review-' + id;
  const status = formArtStatus(id);
  link.textContent = status ? catalog[id].name + ' · ' + status : catalog[id].name;
  item.append(link);
  return item;
}));
document.getElementById('review-guides').innerHTML = guideIds.map(id => renderFormGuide(id, { review: true })).join('');
installFormZoom();
