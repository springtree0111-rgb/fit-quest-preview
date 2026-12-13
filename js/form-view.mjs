import { avatarFormPairs } from './form-illustrations.mjs';
import { catalog } from './catalog.mjs';
import { exerciseGuides } from './exercise-guides.mjs';
import { formDiagram, muscleDiagram } from './form-diagrams.mjs';
import { formGuides, formReviewDate, formSources } from './form-guides.mjs';

const escape = value => String(value).replace(/[&<>"']/g, symbol =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[symbol]);

const poseImage = (id, end) => avatarFormPairs[id] ?
  './content/forms/' + avatarFormPairs[id][Number(end)] + '.webp' : formDiagram(id, end);

export const formCardImage = id => exerciseGuides[id] ? './content/forms/' + exerciseGuides[id].images.start.filename : poseImage(id, true);
export const hasFormGuide = id => Boolean(exerciseGuides[id] ?? formGuides[id]);

export function formArtStatus(id) {
  if (exerciseGuides[id]) return '';
  if (avatarFormPairs[id]) return '主人公イラストあり';
  if (formGuides[id].status === 'モード照合待ち') return '器具モード確認待ち・方向図あり';
  return formDiagram(id, false) ? 'イラスト確認待ち・模式図あり' : '使用器具の資料待ち';
}

export function workoutFormIllustrations(id) {
  const guide = exerciseGuides[id];
  if (guide) return '<div class="guide-workout-poses form-illustrations">' +
    ['start', 'end'].map(role => guideFigure({ ...guide.images[role], caption: role === 'start' ? '開始姿勢' : '終了姿勢' }, 'guide-workout-' + id)).join('') + '</div>';
  const mobile = '<div class="mobile-poses form-illustrations">' + [false, true].map(end => {
    const url = poseImage(id, end);
    const title = end ? '終了姿勢' : '開始姿勢';
    return url ? figure(url, title, 'mobile-' + id + '-' + Number(end), undefined, 'mobile-' + id) :
      '<figure class="mobile-pose-placeholder"><figcaption>' + title + '</figcaption><small>画像なし</small></figure>';
  }).join('') + '</div>';
  if (!avatarFormPairs[id]) return mobile;
  const { name } = catalog[id];
  return mobile + `<details class="workout-form-preview" data-detail="form-art-${id}">
    <summary>姿勢イラストを見る</summary>
    <div class="form-illustrations">${[false, true].map(end => figure(poseImage(id, end),
      name + 'の' + poseLabel(id, end), 'workout-' + id + (end ? '-end' : '-start'))).join('')}</div>
  </details>`;
}

const poseLabel = (id, end) => end ? id === 11 ? '下げた姿勢' : '負荷を動かした姿勢' : '開始姿勢';

function figure(url, title, id, dimensions, group, caption = title) {
  return `<figure data-form-asset="${escape(id)}"${group ? ' data-form-group="' + escape(group) + '"' : ''}>
    <button type="button" class="form-zoom" aria-label="${escape(title)}を拡大">
      <img src="${escape(url)}" alt="${escape(title)}"${dimensions ? ' width="' + dimensions.width + '" height="' + dimensions.height + '"' : ''} loading="lazy" decoding="async">
    </button><figcaption>${escape(caption)}</figcaption></figure>`;
}

function section(label, content, id) {
  return `<section${id ? ' id="' + escape(id) + '"' : ''}><h3>${label}</h3>${content}</section>`;
}

const text = value => `<p>${escape(value)}</p>`;
const pictureTypes = {
  4: 'ダンベルでの動作例',
  11: '自重での動作例',
  13: '上から見た股関節の外転',
  17: '上から見た股関節の内転',
};

export const guideFigure = (image, id) => figure('./content/forms/' + image.filename, image.alt,
  image.filename, image, id, image.caption);

const guideList = (values, tag, item = escape) =>
  '<' + tag + '>' + values.map(value => '<li>' + item(value) + '</li>').join('') + '</' + tag + '>';

export function workoutQuickGuide(guide, id) {
  return '<details data-detail="quick-guide-' + id + '"><summary>フォームの簡易確認</summary>' +
    guideList(guide.quick, 'ol', ({ title, text }) => '<strong>' + escape(title) + '</strong>：' + escape(text)) +
    text(guide.quickWarning) + '</details>';
}

const categoryLabels = { form: 'フォーム', setup: '器具調節', muscles: '筋肉', safety: '注意点' };

function guideTabs(id, contents) {
  const keys = Object.keys(categoryLabels);
  const tabId = key => 'guide-tab-' + id + '-' + key;
  const panelId = key => 'guide-panel-' + id + '-' + key;
  const tablist = '<div class="guide-tabs" role="tablist" aria-label="フォームのカテゴリ">' +
    keys.map((key, i) => '<button type="button" role="tab" id="' + tabId(key) +
      '" aria-controls="' + panelId(key) + '" aria-selected="' + (i === 0) + '" tabindex="' +
      (i === 0 ? '0' : '-1') + '">' + categoryLabels[key] + '</button>').join('') + '</div>';
  const panels = keys.map((key, i) => '<div role="tabpanel" id="' + panelId(key) +
    '" aria-labelledby="' + tabId(key) + '" tabindex="0"' + (i ? ' hidden' : '') + '>' +
    contents[key] + '</div>').join('');
  return { tablist, panels };
}

function guidePage(id, { active, review, approved, contents, references }) {
  const name = escape(catalog[id].name);
  const refId = 'guide-references-' + id;
  const className = 'form-page' + (approved ? ' approved-guide' : '') + (review ? '' : ' compact-form');
  const { tablist, panels } = guideTabs(id, contents);
  const back = active ? '筋トレ記録に戻る' : '種目一覧に戻る';
  return '<article class="' + className + '" data-exercise-id="' + id + '">' +
    (review ? '<h2 id="review-' + id + '">' + name + '</h2>' + (approved ? tablist : '') :
      '<div class="form-toolbar"><button type="button" data-action="backExercise" aria-label="' + back + '">戻る</button>' +
      '<h2 id="form-heading" tabindex="-1">' + name + '</h2><button type="button" data-form-reference="' + refId +
      '" aria-haspopup="dialog">参考資料</button></div>' + tablist) +
    (review && !approved ? Object.values(contents).join('') : panels) +
    (review ? '<details id="' + refId + '"><summary>参考資料・科学的根拠</summary>' + references + '</details>' :
      '<dialog class="form-reference-dialog" id="' + refId + '" aria-labelledby="form-reference-title">' +
      '<header><h2 id="form-reference-title">参考資料・科学的根拠</h2><form method="dialog"><button>閉じる</button></form></header>' +
      references + '<p><a href="./forms.html" target="_blank" rel="noopener noreferrer">全種目のフォーム比較（別タブ）</a></p></dialog>') +
    '</article>';
}

function renderApprovedGuide(id, guide, { active, tempo, memo, review }) {
  const refsId = 'guide-references-' + id;
  const renderBlocks = blocks => blocks.map(([type, value]) => {
    switch (type) {
      case 'poses': return '<div class="form-illustrations">' +
        ['start', 'end'].map(role => guideFigure(guide.images[role], 'guide-detail-' + id)).join('') + '</div>';
      case 'image': return guideFigure(guide.images[value]);
      case 'heading': return '<h4>' + escape(value) + '</h4>';
      case 'list': return guideList(value, 'ul');
      case 'ordered': return guideList(value, 'ol');
      case 'table': {
        const [heading, ...rows] = value;
        return '<table class="guide-table"><thead><tr>' +
          heading.map(cell => '<th scope="col">' + escape(cell) + '</th>').join('') + '</tr></thead><tbody>' +
          rows.map(row => '<tr>' + row.map((cell, index) => index === 0 ?
            '<th scope="row">' + escape(cell) + '</th>' : '<td>' + escape(cell) + '</td>').join('') + '</tr>').join('') +
          '</tbody></table>';
      }
      default: return text(value).replace('references.md', '<a href="#' + refsId + '" data-form-reference="' + refsId + '">references.md</a>');
    }
  }).join('');
  const currentTempo = tempo ? text('現在の設定 ' + tempo.join(' / ') + ' 秒') : '';
  const legend = '<p class="form-legend">' + guide.legend.map(({ color, muscles, role }) =>
    '<span class="guide-swatch" style="--guide-swatch:' + escape(color) + '">' +
    escape(muscles.join('・') + '（' + role + '）') + '</span>').join('') + '</p>';
  const contents = Object.fromEntries(guide.tabs.map(({ key, sections }) => [key,
    sections.map(({ title, blocks }) => section(escape(title), renderBlocks(blocks) +
      (key === 'form' && title.startsWith('動作テンポ') ? currentTempo : '') +
      (key === 'setup' && memo ? '<p class="form-personal-note"><strong>固定メモ</strong> ' + escape(memo) + '</p>' : '') +
      (key === 'muscles' ? legend : ''))).join('')]));
  const { date, entries, limits } = guide.references;
  const references = renderBlocks(guide.overview) + text('確認日 ' + date) +
    guideList(entries, 'ul', ref => '<strong>' + escape(ref.id + ' ' + ref.title) + '</strong>' +
      ref.citation.map(text).join('') + text(ref.note) +
      ref.urls.map((href, i) => '<a href="' + escape(href) + '" target="_blank" rel="noopener noreferrer">' +
        escape(ref.id + ' 参考資料' + (i ? '（別の掲載先）' : '')) + '</a>').join(' ')) +
    '<h3>資料とイラストの限界</h3>' + guideList(limits, 'ul');
  return guidePage(id, { active, review, approved: true, contents, references });
}

function selectGuideTab(tab) {
  const tabs = tab.parentElement.querySelectorAll('[role="tab"]');
  for (const item of tabs) {
    item.setAttribute('aria-selected', String(item === tab));
    item.tabIndex = item === tab ? 0 : -1;
    document.getElementById(item.getAttribute('aria-controls')).hidden = item !== tab;
  }
  tab.focus({ preventScroll: true });
  if (tab.closest('.compact-form')) window.scrollTo(0, 0);
}



export function renderFormGuide(id, { active = false, tempo, memo, review = false } = {}) {
  if (exerciseGuides[id]) return renderApprovedGuide(id, exerciseGuides[id], { active, tempo, memo, review });
  const form = formGuides[id];
  const { name } = catalog[id];
  const renderPose = (end, description) => {
    const label = poseLabel(id, end);
    const src = poseImage(id, end);
    return `<div><h4>${label}</h4>${src ? figure(src, name + 'の' + label, 'rc51-' + id + (end ? '-end' : '-start')) : ''}${text(description)}</div>`;
  };
  const phases = ['負荷を動かす', '収縮位置で止める', '戻す', '切り返しで止める'];
  const phaseList = values => `<dl class="form-tempo">${phases.map((phase, index) =>
    `<div><dt>${phase}</dt><dd>${values[index]} 秒</dd></div>`).join('')}</dl>`;
  const sources = [...new Set([...form.sources, 'anatomy', 'tempo', 'safety'])].map(key => {
    const [title, href] = formSources[key];
    return `<li><a href="${href}" target="_blank" rel="noopener noreferrer">${title}</a></li>`;
  }).join('');
  const hasPoses = Boolean(poseImage(id, false));
  const supplement = avatarFormPairs[id] && formDiagram(id, false) ? `<details class="form-mechanics">
    <summary>動作の仕組み・模式図</summary>
    <div class="form-diagrams">${[false, true].map(end => figure(formDiagram(id, end),
      name + 'の模式図・' + poseLabel(id, end), 'rc51-' + id + (end ? '-end-schematic' : '-start-schematic'))).join('')}</div>
    <small>濃い青は身体、茶色は支持面・握り・ローラー、緑の矢印は主な動きの方向です。</small>
  </details>` : '';
  const note = hasPoses ? (pictureTypes[id] ?? (avatarFormPairs[id] ?
    '参照資料の構造をもとにした主人公の姿勢例です。現地の操作図で器具の設定を確認してください。' :
    '支持面・身体の位置・負荷を動かす方向を示す模式図')) :
    '使用器具の形式を確認中です。姿勢の画像が利用可能になるまで、使う器具の表示と手順を照合してください。';
  const contents = {
    form: section('正しいフォーム', `
      <div class="form-illustrations">${renderPose(false, form.start)}${renderPose(true, form.end)}</div>
      <p class="form-picture-note">${escape(note)}</p>
      <p class="form-cue">${escape(form.cue)}</p>
      <dl class="form-facts"><div><dt>負荷を動かす</dt><dd>${escape(form.effort)}</dd></div>
      <div><dt>元に戻す</dt><dd>${escape(form.returnMotion)}</dd></div>
      <div><dt>呼吸</dt><dd>${escape(form.breath)}</dd></div></dl>
      ${supplement}${hasPoses && !avatarFormPairs[id] ? '<small>濃い青は身体、茶色は支持面・握り・ローラー、緑の矢印は主な動きの方向です。</small>' : ''}`) +
      section('動作テンポ', '<p>フォームを保ちやすいアプリの推奨例です。</p>' + phaseList(form.tempo) +
        (tempo ? '<details><summary>現在設定されているテンポ</summary>' + phaseList(tempo) + '</details>' : '')) +
      section('意識するポイント', text(form.technique)),
    setup: section('マシン・器具の調整', text(form.equipment) + text(form.setup) +
      (memo ? '<p class="form-personal-note"><strong>固定メモ</strong> ' + escape(memo) + '</p>' : '')),
    muscles: section('対象筋肉', `
      <dl class="form-facts"><div><dt>目的</dt><dd>${escape(form.purpose)}</dd></div>
      <div><dt>主働筋</dt><dd>${escape(form.primary)}</dd></div>
      <div><dt>補助・安定</dt><dd>${escape(form.support)}</dd></div></dl>
      <details class="form-muscles"><summary>対象筋肉の図解</summary>
      ${figure(muscleDiagram(form.mainMuscles, form.helperMuscles), name + 'の対象筋肉の正面・背面図', 'rc51-' + id + '-muscles')}
      <p class="form-legend"><span class="form-main">主働筋の領域</span><span class="form-support">補助筋の領域</span></p>
      <small>左が正面、右が背面です。深い位置にある筋肉を含む名称は上の一覧を参照してください。</small></details>`),
    safety: section('よくある間違いと直し方', text(form.errors)) +
      section('安全上の注意点', text(form.safety) +
        '<p>鋭い痛み、しびれ、めまい、胸の圧迫感、強い息苦しさがあれば運動を中止してください。</p>'),
  };
  const references = text(form.status + (form.model ? ' ・ ' + form.model : '')) +
    text('資料確認日 ' + formReviewDate) +
    text('現地で確認する箇所　' + form.photoRequest) + '<ul>' + sources + '</ul>';
  return guidePage(id, { active, review, contents, references });
}

export function installFormZoom() {
  const dialog = document.createElement('dialog');
  dialog.className = 'form-image-dialog';
  dialog.innerHTML = '<h2 id="form-image-heading"></h2><div class="guide-image-controls">' +
    '<button type="button" data-zoom="previous">前の姿勢</button><button type="button" data-zoom="next">次の姿勢</button>' +
    '<button type="button" data-zoom="out" aria-label="画像を縮小">−</button>' +
    '<button type="button" data-zoom="in" aria-label="画像を拡大">＋</button>' +
    '<button type="button" data-zoom="close">閉じる</button></div>' +
    '<div class="guide-image-viewport"><img alt=""></div>';
  dialog.setAttribute('aria-labelledby', 'form-image-heading');
  const heading = dialog.querySelector('h2');
  const close = dialog.querySelector('[data-zoom="close"]');
  const previous = dialog.querySelector('[data-zoom="previous"]');
  const next = dialog.querySelector('[data-zoom="next"]');
  const viewport = dialog.querySelector('.guide-image-viewport');
  const picture = viewport.querySelector('img');
  let trigger, pictures, position, scale = 1, pinch;

  function magnify(value) {
    scale = Math.max(1, Math.min(4, value));
    viewport.style.setProperty('--guide-image-scale', scale);
  }

  function show(index) {
    position = (index + pictures.length) % pictures.length;
    const thumb = pictures[position];
    picture.src = thumb.src;
    picture.alt = thumb.alt;
    heading.textContent = thumb.alt;
    previous.hidden = next.hidden = pictures.length < 2;
    magnify(1);
    viewport.scrollTo(0, 0);
  }

  dialog.addEventListener('click', event => {
    switch (event.target.dataset.zoom) {
      case 'previous': show(position - 1); break;
      case 'next': show(position + 1); break;
      case 'in': magnify(scale * 1.35); break;
      case 'out': magnify(scale / 1.35); break;
      case 'close': dialog.close(); break;
    }
  });
  const distance = touches => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
  viewport.addEventListener('touchmove', event => {
    if (event.touches.length !== 2) return;
    event.preventDefault();
    const span = distance(event.touches);
    pinch ??= { span, scale };
    magnify(pinch.scale * span / Math.max(1, pinch.span));
  }, { passive: false });
  viewport.addEventListener('touchend', () => { pinch = undefined; });
  viewport.addEventListener('touchcancel', () => { pinch = undefined; });
  dialog.addEventListener('close', () => {
    picture.removeAttribute('src');
    trigger?.focus({ preventScroll: true });
  });
  document.body.append(dialog);
  document.addEventListener('click', event => {
    const reference = event.target.closest('[data-form-reference]');
    if (reference) {
      const info = document.getElementById(reference.dataset.formReference);
      if (info) {
        event.preventDefault();
        if (info instanceof HTMLDialogElement) {
          if (!info.open) info.showModal();
        } else {
          info.open = true;
          info.scrollIntoView({ block: 'start' });
        }
      }
      return;
    }
    const tab = event.target.closest('.guide-tabs > [role="tab"]');
    if (tab) selectGuideTab(tab);
    const button = event.target.closest('button.form-zoom');
    const thumb = button?.querySelector('img');
    if (!thumb || dialog.open) return;
    trigger = button;
    const group = button.closest('[data-form-group]')?.dataset.formGroup;
    pictures = group ? [...button.closest('.form-illustrations').querySelectorAll('[data-form-group] img')] : [thumb];
    show(pictures.indexOf(thumb));
    dialog.showModal();
    close.focus();
  });
  document.addEventListener('keydown', event => {
    const tab = event.target.closest?.('.guide-tabs > [role="tab"]');
    if (!tab || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const tabs = [...tab.parentElement.querySelectorAll('[role="tab"]')];
    const index = tabs.indexOf(tab);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 :
      (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    selectGuideTab(tabs[next]);
  });
}
