import { catalog } from './catalog.mjs';
import { formGuides } from './form-guides.mjs';
import { installFormZoom, renderFormGuide } from './form-view.mjs';

document.getElementById('review-list').replaceChildren(...formGuides.map(({ id, status }) => {
  const item = document.createElement('li');
  const link = document.createElement('a');
  link.href = '#review-' + id;
  link.textContent = catalog[id].name + ' · ' + status;
  item.append(link);
  return item;
}));
document.getElementById('review-guides').innerHTML = formGuides.map(({ id }) => renderFormGuide(id, { review: true })).join('');
installFormZoom();
