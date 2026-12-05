import { positionImage } from './avatar-visual.mjs';
import { commerce, commerceOf } from './commerce-state.mjs';
import { progressOf } from './conditions.mjs';
import { playable, presentation } from './content-game.mjs';
import { button, createMedia, field, node, options } from './content-view.mjs';
import { canMeet, characterRules, enabled, scenarioAvailable } from './social.mjs';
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

export function mountHomeSocial(host, library, player, save, refresh) {
  const media = createMedia(library);
  const modes = ['自分のアバター', 'パートナー', 'ツーショット', 'イベントイラスト'];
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
        const portrait = media.character(picture, partner.id, state, 'home', allow, [], {}, home?.portrait);
        if (portrait) positionImage(portrait.element, portrait.entry.data.stage);
        else positionImage(media.show(picture, home?.portrait, allow), media.resolve(home?.portrait)?.data.stage);
        if (p.home === 'pair') stage?.classList.add('stage-pair');
        if (home?.greeting) node('p', home.greeting, caption ?? area);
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

export function mountMemories(host, library, player, openStory, save) {
  const media = createMedia(library);
  const { entries } = library;
  const filters = node('div', undefined, host);
  node('h2', '思い出', filters);
  const character = field(filters, 'キャラクター', 'select');
  const type = field(filters, 'コンテンツ種別', 'select');
  const date = field(filters, '取得日');
  date.type = 'date';
  const favorites = field(filters, 'お気に入りのみ');
  favorites.type = 'checkbox';
  const result = node('div', undefined, host);
  const labels = { dialogue: '特別な会話', scenario: 'シナリオ', illustration: 'イラスト', seasonal: '記念イベント' };
  const allow = entry => publicContent(entries, entry, player());
  const visible = entries.filter(entry => labels[entry.type] && allow(entry) &&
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
  return () => media.clear();
}
