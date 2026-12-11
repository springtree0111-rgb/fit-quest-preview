import { chooseReaction, homeEffects, motionAllowed, playEffect, sceneReveal } from './experience.mjs';
import { dialogueArtContext } from './character-art.mjs';
import { gameDay } from './game-clock.mjs';
import { positionImage } from './avatar-visual.mjs';
import { commerce, commerceOf } from './commerce-state.mjs';
import { progressOf } from './conditions.mjs';
import { playable, presentation } from './content-game.mjs';
import { button, createMedia, field, node, options } from './content-view.mjs';
import { canMeet, characterRules, enabled, scenarioAvailable } from './social.mjs';
import { shotCategory } from './shot-categories.mjs';
import { sealRewards } from './operations.mjs';
import { homeModes, socialOf, writableSocial } from './social-state.mjs';

export const publicContent = (entries, entry, state) => {
  if (!enabled(entry) || socialOf(state).privacy) return false;
  const owner = entry.data.character;
  if (owner && !entries.some(item => item.type === 'character' && item.id === owner && canMeet(entries, item, state))) {
    return false;
  }
  if (entry.type === 'media' && entry.data.art) {
    return entry.data.art.role !== 'source' && playable(entry, state) &&
      (Boolean(owner) || entry.visibility === 'public' || presentation(entry, state) === 'full');
  }
  if (entry.type === 'scenario' && entry.data.autoDiscover && scenarioAvailable(entry, state)) return true;
  return entry.type === 'character' ? canMeet(entries, entry, state) : presentation(entry, state) === 'full';
};

const reactions = new Map();

export function mountTouchReaction(picture, caption, entries, character, player, paint, home = false) {
  const label = character.name + 'に声をかける';
  const trigger = button(picture, label, () => {
    const state = player();
    if (!publicContent(entries, character, state) || home && !homeEffects().reactions) return;
    const date = gameDay();
    const now = performance.now();
    let history = reactions.get(character.id);
    if (!history || history.date !== date) {
      history = { date, seen: new Set(), last: -Infinity };
      reactions.set(character.id, history);
    }
    if (now - history.last < 700) return;
    history.last = now;
    const line = chooseReaction(entries, state, character.id, history.seen, date);
    if (!line) {
      if (!home || homeEffects().dialogue) caption.textContent = '続きは交流で話せます。';
      return;
    }
    history.seen.add(line.id);
    if (!home || homeEffects().dialogue) caption.textContent = line.data.text;
    paint(line);
    if (motionAllowed() && !commerceOf(state).settings.simple) {
      picture.querySelector('img')?.animate?.([{ opacity: .8 }, { opacity: 1 }], { duration: 280 });
    }
  });
  trigger.className = 'touch-reaction';
  caption.setAttribute('aria-live', 'polite');
}

export function mountHomeSocial(host, library, player, save, refresh) {
  const media = createMedia(library);
  const modes = ['主人公アバター', 'パートナー', 'ツーショット', 'イベントイラスト'];
  const { entries } = library;
  const area = node('div', undefined, host);
  function draw() {
    media.clear();
    area.replaceChildren();
    const state = player();
    const p = socialOf(state);
    const allow = entry => publicContent(entries, entry, player());
    const partner = media.resolve(progressOf(state).partner);
    const hero = document.querySelector('.hero');
    const stage = hero?.querySelector('.home-stage');
    const caption = hero?.querySelector('.stage-caption');
    if (p.home !== 'avatar') stage?.querySelector('.avatar')?.remove();
    if (p.home === 'partner' || p.home === 'pair') {
      node('h2', p.home === 'pair' ? 'ツーショット' : 'パートナー', area);
      if (p.home === 'pair') node('p', '自分のアバター', area);
      if (partner && allow(partner)) {
        node('p', partner.name, area);
        const home = characterRules(entries, partner.id)?.home;
        if (stage) media.show(stage, home?.background, allow)?.classList.add('stage-backdrop', 'partner-backdrop');
        const picture = node('div', undefined, stage ?? area);
        picture.className = 'home-social-picture avatar-figure';
        function paint(line) {
          if (line && Object.hasOwn(picture.dataset, 'fixedArt')) return;
          picture.querySelector('img')?.remove();
          const style = line?.data ?? {};
          const context = line ? dialogueArtContext(style.contexts?.[0]) : 'home';
          const portrait = media.character(picture, partner.id, player(), context, allow,
            [style.expression, style.pose, style.portrait], style, home?.portrait);
          if (portrait) positionImage(portrait.element, portrait.entry.data.stage);
          else positionImage(media.show(picture, home?.portrait, allow), media.resolve(home?.portrait)?.data.stage);
        }
        paint();
        if (p.home === 'pair') stage?.classList.add('stage-pair');
        const greeting = node('p', homeEffects().dialogue ? home?.greeting ?? '' : '', caption ?? area);
        greeting.className = 'reaction-caption';
        mountTouchReaction(picture, greeting, entries, partner, player, paint, true);
      } else node('p', 'パートナーを選択すると表示できます。', area);
    }
    if (p.home === 'illustration') {
      const illustrations = entries.filter(entry => entry.type === 'illustration' && Object.hasOwn(p.memories, entry.id) && allow(entry));
      const item = illustrations.find(entry => entry.id === p.homeIllustration) ?? illustrations[0];
      if (item) {
        const picture = node('div', undefined, stage ?? area);
        picture.className = 'home-event-picture avatar-figure';
        positionImage(media.show(picture, item.id, allow), item.data.stage);
        const picker = field(area, 'ホームのイラスト', 'select');
        options(picker, illustrations.map(entry => [entry.id, entry.name]));
        picker.value = item.id;
        picker.addEventListener('change', async () => {
          if (await save(draft => { writableSocial(draft).homeIllustration = picker.value; return true; })) refresh();
        });
      } else node('p', '表示できるイベントイラストはありません。', area);
    }
    const mode = field(area, 'ホームの表示', 'select');
    options(mode, homeModes.map((value, i) => [value, modes[i]]));
    mode.value = p.home;
    mode.addEventListener('change', async () => {
      if (await save(draft => { writableSocial(draft).home = mode.value; return true; })) refresh();
    });
  }
  draw();
  return () => media.clear();
}

function mountServiceShots(host, library, player, save) {
  const { entries } = library;
  const media = createMedia(library);
  const panel = node('details', undefined, host);
  node('summary', 'サービスショット', panel);
  const filters = node('div', undefined, panel);
  filters.className = 'gallery-filters';
  const character = field(filters, 'ショットのキャラクター', 'select');
  const category = field(filters, 'シチュエーション', 'select');
  const favorites = field(filters, 'ショットのお気に入りのみ');
  favorites.type = 'checkbox';
  const results = node('div', undefined, panel);
  results.className = 'service-shots';
  const viewer = node('dialog', undefined, panel);
  viewer.setAttribute('aria-label', 'サービスショット拡大');
  const controls = node('div', undefined, viewer);
  controls.className = 'gallery-viewer-controls';
  const close = button(controls, '閉じる', () => viewer.close());
  const back = button(controls, '前の画像', () => enlargeAt(current - 1));
  const next = button(controls, '次の画像', () => enlargeAt(current + 1));
  const counter = node('small', '', controls);
  counter.setAttribute('aria-live', 'polite');
  const full = node('div', undefined, viewer);
  const enlarged = createMedia(library);
  viewer.addEventListener('close', () => { enlarged.clear(); full.replaceChildren(); });

  const allow = entry => publicContent(entries, entry, player());
  const collected = (entry, state) => publicContent(entries, entry, state) &&
    Object.hasOwn(socialOf(state).memories, entry.id);
  let owned = [];
  let shown = [];
  let current = -1;

  function enlargeAt(index) {
    const entry = shown[index];
    if (!entry || !collected(entry, player())) return;
    enlarged.clear();
    full.replaceChildren();
    if (!enlarged.show(full, entry.id, allow)) return;
    current = index;
    back.disabled = index === 0;
    next.disabled = index === shown.length - 1;
    counter.textContent = (index + 1) + ' / ' + shown.length;
    if (!viewer.open) { viewer.showModal(); close.focus(); }
    if (!commerceOf(player()).read.includes(entry.id)) void save(draft => {
      if (!collected(entry, draft)) return false;
      const read = commerce(draft).read;
      if (read.includes(entry.id)) return false;
      read.push(entry.id);
      return true;
    }).then(changed => {
      const caption = results.querySelectorAll('article small')[index];
      if (changed && caption && shown[index] === entry) caption.textContent =
        [shotCategory(entry), socialOf(player()).memories[entry.id].date].filter(Boolean).join(' · ');
    });
  }
  function refreshFilters() {
    const previousOwner = character.value;
    const previousCategory = category.value;
    owned = entries.filter(entry => shotCategory(entry) && collected(entry, player()));
    const owners = new Set(owned.map(entry => entry.data.character ?? 'self'));
    const categories = new Set(owned.map(shotCategory));
    character.replaceChildren();
    category.replaceChildren();
    options(character, [['', 'すべて'], ...(owners.has('self') ? [['self', '主人公']] : []),
      ...entries.filter(entry => entry.type === 'character' && owners.has(entry.id) && allow(entry))
        .map(entry => [entry.id, entry.name])]);
    options(category, [['', 'すべて'], ...Array.from(categories, key => [key, key])]);
    if (owners.has(previousOwner)) character.value = previousOwner;
    if (categories.has(previousCategory)) category.value = previousCategory;
  }
  const available = entries.filter(entry => entry.type !== 'rewardRule' || entry.id.startsWith('shot-reward-'));
  const status = node('p', undefined, filters);
  status.setAttribute('role', 'status');
  const collect = button(filters, '達成済みのショットを受け取る', async () => {
    collect.disabled = true;
    try {
      const changed = await save(draft => !socialOf(draft).privacy && sealRewards(available, draft));
      status.textContent = changed ? 'サービスショットを獲得しました。' : '新しく受け取れるショットはありません。';
      refreshFilters();
      draw();
      if (changed) {
        playEffect('reward');
        const newest = results.querySelector('article');
        if (newest && !commerceOf(player()).settings.simple) sceneReveal(newest, 'reward');
      }
    } finally {
      collect.disabled = false;
    }
  });
  refreshFilters();
  function draw() {
    media.clear();
    results.replaceChildren();
    const state = player();
    const saved = commerceOf(state);
    const ordered = [...owned].sort((a, b) => (saved.acquired[b.id]?.at ?? 0) - (saved.acquired[a.id]?.at ?? 0));
    shown = [];
    for (const entry of ordered) {
      if (!collected(entry, state) || (character.value && character.value !== (entry.data.character ?? 'self')) ||
          (category.value && category.value !== shotCategory(entry))) continue;
      const favorite = saved.favorites.includes(entry.id);
      if (favorites.checked && !favorite) continue;
      const fresh = !saved.read.includes(entry.id);
      const card = node('article', undefined, results);
      node('h3', entry.name, card);
      node('small', [shotCategory(entry), socialOf(state).memories[entry.id].date, fresh ? '新規獲得' : ''].filter(Boolean).join(' · '), card);
      const thumb = media.show(card, entry.id, allow);
      if (thumb) thumb.loading = 'lazy';
      const index = shown.length;
      shown.push(entry);
      const enlarge = button(card, '拡大する', () => enlargeAt(index));
      if (!thumb) enlarge.disabled = true;
      button(card, favorite ? 'お気に入り解除' : 'お気に入り登録', async () => {
        if (await save(draft => {
          if (!collected(entry, draft)) return false;
          const list = commerce(draft).favorites;
          const index = list.indexOf(entry.id);
          if (index < 0) list.push(entry.id);
          else list.splice(index, 1);
          return true;
        })) draw();
      });
      const isHome = socialOf(state).home === 'illustration' && socialOf(state).homeIllustration === entry.id;
      const home = button(card, isHome ? 'ホームに表示中' : 'ホームに設定', async () => {
        if (await save(draft => {
          if (!collected(entry, draft)) return false;
          const social = writableSocial(draft);
          social.home = 'illustration';
          social.homeIllustration = entry.id;
          return true;
        })) draw();
      });
      home.disabled = isHome;
    }
    if (!results.children.length) node('p', '閲覧できるサービスショットはありません。', results);
  }
  for (const filter of [character, category, favorites]) filter.addEventListener('change', draw);
  panel.addEventListener('toggle', () => { if (panel.open) draw(); });
  return () => { media.clear(); enlarged.clear(); };
}

export function mountMemories(host, library, player, openStory, save) {
  const media = createMedia(library);
  const { entries } = library;
  const filters = node('div', undefined, host);
  node('h2', '思い出', filters);
  const cleanShots = socialOf(player()).privacy ? undefined : mountServiceShots(host, library, player, save);
  const character = field(filters, 'キャラクター', 'select');
  const type = field(filters, 'コンテンツ種別', 'select');
  const date = field(filters, '取得日');
  date.type = 'date';
  const favorites = field(filters, 'お気に入りのみ');
  favorites.type = 'checkbox';
  const result = node('div', undefined, host);
  const labels = { dialogue: '特別な会話', scenario: 'シナリオ', illustration: 'イラスト', seasonal: '記念イベント' };
  const allow = entry => publicContent(entries, entry, player());
  const visible = entries.filter(entry => labels[entry.type] && !entry.data.shotCategory && allow(entry) &&
    Object.hasOwn(socialOf(player()).memories, entry.id));
  options(character, [['', 'すべて'], ...entries.filter(entry =>
    entry.type === 'character' && allow(entry) &&
    visible.some(item => socialOf(player()).memories[item.id].character === entry.id))
    .map(entry => [entry.id, entry.name])]);
  options(type, [['', 'すべて'], ...Object.entries(labels)]);
  function draw() {
    media.clear();
    result.replaceChildren();
    for (const entry of visible) {
      const state = player();
      const remembered = socialOf(state).memories[entry.id];
      const favorite = commerceOf(state).favorites.includes(entry.id);
      if ((character.value && character.value !== remembered.character) ||
          (type.value && type.value !== entry.type) || (date.value && date.value !== remembered.date)) continue;
      if (favorites.checked && !favorite) continue;
      const card = node('article', undefined, result);
      node('h3', entry.name, card);
      if (remembered.date) node('small', remembered.date, card);
      if (entry.type === 'scenario' || entry.type === 'illustration') {
        button(card, favorite ? 'お気に入り解除' : 'お気に入り登録', async () => {
          if (await save(draft => {
            if (!publicContent(entries, entry, draft) || !Object.hasOwn(socialOf(draft).memories, entry.id)) return false;
            const saved = commerce(draft).favorites;
            if (favorite && saved.includes(entry.id)) saved.splice(saved.indexOf(entry.id), 1);
            else if (!favorite && !saved.includes(entry.id)) saved.push(entry.id);
            else return false;
            return true;
          })) draw();
        });
      }
      if (entry.type === 'illustration') {
        const selected = socialOf(state).home === 'illustration' && socialOf(state).homeIllustration === entry.id;
        const setHome = button(card, selected ? 'ホームに表示中' : 'ホームに設定', async () => {
          if (await save(draft => {
            if (!publicContent(entries, entry, draft) || !Object.hasOwn(socialOf(draft).memories, entry.id)) return false;
            const social = writableSocial(draft);
            social.home = 'illustration';
            social.homeIllustration = entry.id;
            return true;
          })) draw();
        });
        setHome.disabled = selected;
      }
      if (entry.type === 'scenario') button(card, '読み返す', () => openStory(entry));
      else button(card, '思い出を見る', () => {
        if (card.querySelector('.memory-details')) return;
        const details = node('div', undefined, card);
        details.className = 'memory-details';
        if (entry.data.text ?? entry.data.description) node('p', entry.data.text ?? entry.data.description, details);
        if (entry.type === 'illustration') media.show(details, entry.id, allow);
      });
    }
    if (!result.children.length) node('p', '表示できる思い出はありません。', result);
  }
  for (const filter of [character, type, date, favorites]) filter.addEventListener('change', draw);
  draw();
  return () => { media.clear(); cleanShots?.(); };
}
