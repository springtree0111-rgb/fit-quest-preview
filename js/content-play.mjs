import { playEffect } from './experience.mjs';
import { bundledArt } from './bundled-art.mjs';
import { dialogueArtContext } from './character-art.mjs';
import { recordTalkDay } from './commerce-state.mjs';
import { gameDay } from './game-clock.mjs';
import { mountNovel } from './novel.mjs';
import { attendEvent, eventAvailable, characterMet, characterRules, discoverCharacterContent, improveRelationship, partnerAllowed, scenarioAvailable, selectSocialDialogue, setPartner, remember, recordDialogue } from './social.mjs';
import { personOf, socialOf, writableSocial } from './social-state.mjs';
import { mountMemories, mountTouchReaction, publicContent } from './social-view.mjs';
import { meets, progressOf, writableProgress } from './conditions.mjs';
import { chooseDialogue, drawTickets, markRead, markUnlocked, playable, presentation, unlocked } from './content-game.mjs';
import { button, createMedia, node } from './content-view.mjs';

const collectable = new Set(['item', 'outfit', 'accessory', 'reward']);
const discoverable = new Set(['character', 'profile', 'scenario', 'portrait', 'illustration', 'background', 'media', ...collectable]);
const listed = new Set(['character', 'scenario', 'seasonal', ...collectable]);

export function mountContentPlay(host, library, player, save) {
  const { entries } = library;
  const media = createMedia(library);
  let busy = false;
  let cleanNovel;
  let cleanMemories;
  let detail;
  let section = '仲間';
  let message = '';
  let bondChange;
  const lastEvent = socialOf(player()).lastEvent;
  let dialogue = entries.find(entry => entry.id === lastEvent?.dialogue && publicContent(entries, entry, player()));
  const active = entry => publicContent(entries, entry, player());
  function launch(entry) {
    const state = player();
    if (!active(entry) || !scenarioAvailable(entry, state)) return;
    const bookmark = entry.data.scenes.find(scene => scene.id === socialOf(state).bookmarks[entry.id]);
    if (![bookmark, entry.data.scenes[0]].some(scene => scene && meets(scene.unlock, state, entry.id))) {
      message = '閲覧できる場面がありません。';
      if (library.memoriesOnly) node('p', message, host); else show();
      return;
    }
    cleanMemories?.();
    host.replaceChildren();
    cleanNovel = mountNovel(host, library, entry, player, save, active, text => {
      cleanNovel?.();
      cleanNovel = undefined;
      message = text ?? '';
      if (library.memoriesOnly) {
        host.replaceChildren();
        cleanMemories = mountMemories(host, library, player, launch, save);
      } else show();
    });
    host.querySelector('.novel-panel')?.scrollIntoView({ block: 'start' });
  }
  const buttonFor = (area, label, action) => button(area, label, async () => {
    if (busy) return;
    busy = true;
    try { await action(); }
    finally { busy = false; }
  });

  function show() {
    cleanMemories?.();
    cleanMemories = undefined;
    media.clear();
    host.replaceChildren();
    host.classList.add('social-hall');
    const lobby = node('header', undefined, host);
    node('h2', '交流の広場', lobby);
    const tabs = node('div', undefined, host);
    tabs.className = 'game-tabs';
    for (const name of ['仲間', 'エピソード', '思い出']) {
      const tab = button(tabs, name, () => { section = name; show(); });
      tab.setAttribute('aria-pressed', String(section === name));
    }
    const status = node('p', message, host);
    status.setAttribute('role', 'status');
    status.className = 'social-status';
    const notices = node('details', undefined, host);
    node('summary', 'お知らせ・解放確認', notices);
    const social = socialOf(player());
    if (social.notices.some(id => entries.some(entry => entry.id === id && active(entry)))) {
      node('p', '新しいイベント・報酬があります。', notices);
      buttonFor(notices, '通知を確認済みにする', async () => {
        await save(draft => { writableSocial(draft).notices = []; return true; });
        show();
      });
    }
    const discover = buttonFor(host, '新しいコンテンツを探す', async () => {
      let count = 0;
      const saved = await save(draft => {
        const changed = drawTickets(entries, draft);
        for (const entry of entries) {
          if (!discoverable.has(entry.type) || entry.data.art || entry.data.linkedOnly ||
              unlocked(entry, draft) || !playable(entry, draft)) continue;
          if (entry.type === 'character' && characterRules(entries, entry.id) && !characterMet(entries, entry, draft)) continue;
          const owner = entries.find(item => item.id === entry.data.character && item.type === 'character');
          if (owner && !characterMet(entries, owner, draft)) continue;
          markUnlocked(entry, draft);
          if (entry.type === 'illustration') remember(entry, draft);
          if (owner && ['scenario', 'illustration'].includes(entry.type)) {
            const notices = writableSocial(draft).notices;
            if (!notices.includes(entry.id)) notices.push(entry.id);
          }
          count++;
        }
        return changed || count > 0;
      });
      message = saved && count ? '新たに解放 ' + count + '件' : '新しい解放はありません。';
      show();
    });
    async function talk(speakerId) {
      let selected;
      let beforeAffinity;
      let previousNotices;
      const saved = await save(draft => {
        const changed = drawTickets(entries, draft);
        const candidates = entries.filter(entry => entry.type !== 'dialogue' || (
          entries.some(character => character.id === entry.data.character && characterMet(entries, character, draft))));
        const preview = chooseDialogue(candidates, draft, Math.random, speakerId, ['outfit', 'seasonal', 'rest']);
        if (!preview) return changed;
        const now = Date.now();
        beforeAffinity = personOf(draft, preview.data.character).affinity;
        previousNotices = new Set(socialOf(draft).notices);
        recordTalkDay(draft, preview.data.character, gameDay(now), now);
        const gains = improveRelationship(entries, draft, preview.data.character, 'talk', gameDay(now));
        selected = (gains.length ? selectSocialDialogue(candidates, draft, preview.data.character, gains) : null) ??
          recordDialogue(preview, draft);
        discoverCharacterContent(entries, draft, preview.data.character);
        return true;
      }, { source: 'interaction', reason: 'キャラクター交流', ref: speakerId ?? '' });
      dialogue = saved ? selected : undefined;
      bondChange = undefined;
      if (dialogue) {
        const id = dialogue.data.character;
        const change = personOf(player(), id).affinity - beforeAffinity;
        const unlocked = socialOf(player()).notices.some(item => !previousNotices.has(item) &&
          entries.some(entry => entry.id === item && entry.data.character === id && active(entry)));
        if (change > 0 || unlocked) {
          bondChange = { id, change, unlocked };
          playEffect('bond');
        }
      }
      message = dialogue ? '' : '現在読める会話はありません。';
      show();
      host.querySelector('.social-dialogue')?.scrollIntoView({ block: 'nearest' });
    }
    if (section === '思い出') {
      cleanMemories = mountMemories(host, library, player, launch, save);
      return;
    }
    if (section === '仲間') buttonFor(host, '会話する', () => talk());
    const cast = node('div', undefined, host);
    cast.className = 'social-cards';
    host.insertBefore(cast, notices);
    host.append(discover, notices);
    if (dialogue && section === '仲間') {
      const scene = node('div', undefined, host);
      scene.className = 'social-dialogue';
      const speaker = media.resolve(dialogue.data.character);
      if (speaker && active(speaker)) node('h3', speaker.name, scene);
      node('p', dialogue.data.text, scene);
      if (bondChange?.change > 0) {
        const badge = node('p', '親密度 +' + bondChange.change, scene);
        badge.className = 'bond-gain';
      }
      if (bondChange?.unlocked) button(scene, '新着エピソードを見る', () => { section = 'エピソード'; show(); });
      const { character, expression, pose, portrait, voice, outfit } = dialogue.data;
      const context = dialogueArtContext(dialogue.data.contexts?.[0]);
      media.character(scene, character, player(), context, active, [expression, pose, portrait],
        { outfit, expression, pose });
      media.show(scene, voice, active);
      host.insertBefore(scene, discover);
    }
    for (const entry of entries.filter(item => listed.has(item.type))) {
      const state = player();
      const visible = active(entry) ? 'full' : presentation(entry, state);
      const owner = entries.find(item => item.id === entry.data.character && item.type === 'character');
      const unmet = entry.type === 'character' ? !characterMet(entries, entry, state) :
        owner && !characterMet(entries, owner, state);
      if (visible === 'hidden' || (unmet && visible === 'full') ||
          (entry.type === 'seasonal' && !eventAvailable(entry, state))) continue;
      if (visible !== 'full') {
        node('p', visible === 'hint' ? (entry.hint || 'ヒントはありません。') : '未解放コンテンツ', host);
        continue;
      }
      if (section === 'エピソード' && !['scenario', 'seasonal'].includes(entry.type)) continue;
      const area = node('article', undefined, entry.type === 'character' ? cast : host);
      node('h3', entry.name, area);
      if (entry.data.description) node('p', entry.data.description, area);
      if (entry.type === 'character' && active(entry)) {
        area.className = 'social-card';
        const stats = personOf(state, entry.id);
        const stage = (characterRules(entries, entry.id)?.stages ?? []).filter(item => item.min <= stats.affinity)
          .sort((a, b) => b.min - a.min)[0];
        const selected = progressOf(state).partner === entry.id;
        const portrait = node('div', undefined, area);
        portrait.className = 'social-portrait';
        const art = media.character(portrait, entry.id, state, detail === entry.id ? 'rest' : 'profile', active);
        if (art) art.element.loading = 'lazy';
        const reaction = node('p', '', area);
        reaction.className = 'reaction-caption';
        mountTouchReaction(portrait, reaction, entries, entry, player, line => {
          portrait.querySelector('img')?.remove();
          media.character(portrait, entry.id, player(), dialogueArtContext(line.data.contexts?.[0]), active,
            [line.data.expression, line.data.pose, line.data.portrait], line.data);
        });
        const badge = node('p', [stage?.label ?? '交流中', selected ? 'パートナー' : '',
          social.notices.some(id => entries.some(item => item.id === id && item.data.character === entry.id && active(item)))
            ? '新着エピソード' : ''].filter(Boolean).join(' · '), area);
        badge.className = 'social-badge';
        node('p', `親密度 ${stats.affinity} / 100`, area);
        const affinity = node('progress', undefined, area);
        affinity.value = stats.affinity;
        affinity.max = 100;
        affinity.setAttribute('aria-label', entry.name + 'との親密度');
        if (detail === entry.id) area.classList.add('social-card-open');
        button(area, detail === entry.id ? '詳細を閉じる' : 'プロフィール・交流履歴', () => {
          detail = detail === entry.id ? undefined : entry.id;
          show();
        });
        if (detail === entry.id) {
          const profile = media.resolve(entry.data.profile);
          if (profile && (!profile.data.character || profile.data.character === entry.id) &&
              (active(profile) || meets(profile.unlock, state, profile.id))) {
            node('p', profile.data.text, area);
            const fields = { age: '年齢', bodyType: '体型', temperament: '性格', speechStyle: '口調',
              romanceStyle: '恋愛でのアプローチ', occupation: '職業', fantasyRole: 'ファンタジーでの役割' };
            for (const [key, label] of Object.entries(fields)) {
              if (profile.data[key] !== undefined) node('p', label + '　' + profile.data[key], area);
            }
          }
          const angles = entries.filter(item => item.type === 'media' && item.data.character === entry.id &&
            ['side', 'back'].includes(item.data.art?.role) && (item.data.base64 || bundledArt(item)) && active(item));
          for (const angle of angles) {
            const label = angle.data.art.role === 'side' ? '側面' : '背面';
            const view = node('details', undefined, area);
            node('summary', label + 'の画像', view);
            view.addEventListener('toggle', () => {
              if (view.open && !view.querySelector('img')) media.show(view, angle.id, active);
            });
          }
          const expressions = new Map();
          for (const item of entries) {
            if (item.type !== 'media' || item.data.character !== entry.id || item.data.art?.role !== 'expression' || !active(item)) continue;
            const asset = item.data.base64 ? item.id : bundledArt(item);
            if (asset && (!expressions.has(asset) || !item.data.art.context)) expressions.set(asset, item);
          }
          if (expressions.size) {
            const gallery = node('details', undefined, area);
            node('summary', '表情差分', gallery);
            gallery.addEventListener('toggle', () => {
              if (!gallery.open || gallery.querySelector('img')) return;
              const grid = node('div', undefined, gallery);
              grid.className = 'avatar-review';
              for (const expression of expressions.values()) {
                const figure = node('figure', undefined, grid);
                media.show(figure, expression.id, active);
                node('figcaption', expression.name, figure);
              }
            });
          }
          node('p', `親密度 ${stats.affinity} / 100 · 絆レベル ${stats.level} · 絆EXP ${stats.xp}`, area);
          if (stage) node('p', stage.label, area);
          for (const kind of stats.events.slice(-8).reverse()) {
            const labels = { encounter: '遭遇', train: '筋トレ', finish: '筋トレ完了', talk: '日常交流',
              story: 'シナリオ', adventure: '冒険', event: 'イベント' };
            node('p', kind.date + ' · ' + labels[kind.kind], area);
          }
          for (const item of entries.filter(item => item.data.character === entry.id && active(item))) {
            if (item.type === 'scenario' && scenarioAvailable(item, state)) {
              button(area, item.name + 'を読む', () => launch(item));
            }
            if (item.type === 'illustration' && Object.hasOwn(socialOf(state).memories, item.id)) {
              button(area, item.name + 'を見る', () => media.show(area, item.id, active));
            }
          }
        }
        buttonFor(area, 'このキャラクターと話す', () => talk(entry.id));
        if (selected || partnerAllowed(entries, state, entry)) {
          buttonFor(area, selected ? 'パートナーを解除' : 'パートナーに選択', async () => {
            if (await save(draft => setPartner(entries, draft, selected ? null : entry.id))) {
              const event = socialOf(player()).lastEvent;
              dialogue = entries.find(item => item.id === event?.dialogue);
              show();
            }
          });
        } else node('p', 'パートナー未解放', area);
      }
      if (entry.type === 'scenario' && active(entry) && scenarioAvailable(entry, state) &&
          meets(entry.data.scenes[0].unlock, state, entry.id)) {
        const resumed = Object.hasOwn(socialOf(state).bookmarks, entry.id);
        button(area, resumed ? '続きを読む' : 'シナリオを読む', () => launch(entry));
      }
      if (entry.type === 'seasonal' && !progressOf(state).read.includes(entry.id)) {
        buttonFor(area, 'イベントに参加', async () => {
          if (await save(draft => attendEvent(entries, draft, entry))) {
            message = 'イベントを思い出に登録しました。';
            show();
          }
        });
      }
      if (collectable.has(entry.type)) {
        if (meets({ op: 'owned', id: entry.id }, state, entry.id)) {
          node('p', '所持済み', area);
          if (entry.type === 'outfit') {
            const worn = socialOf(state).worn === entry.id;
            buttonFor(area, worn ? '着用を解除' : '衣装を着用扱いにする', async () => {
              await save(draft => {
                if (!meets({ op: 'owned', id: entry.id }, draft, entry.id)) return false;
                writableSocial(draft).worn = worn ? null : entry.id;
                return true;
              });
              show();
            });
          }
        } else if (playable(entry, state) && entry.data.wardrobe?.price === undefined) buttonFor(area, '受け取る', async () => {
          await save(draft => {
            if (!playable(entry, draft) || meets({ op: 'owned', id: entry.id }, draft, entry.id)) return false;
            markRead(entry, draft);
            writableProgress(draft).owned.push(entry.id);
            if (entry.type === 'reward') draft.pt += entry.data.points ?? 0;
            return true;
          }, { reason: 'コンテンツ報酬', ref: entry.id });
          show();
        });
      }
    }
  }
  if (library.memoriesOnly) {
    if (dialogue) node('p', dialogue.data.text, host);
    cleanMemories = mountMemories(host, library, player, launch, save);
  } else show();
  return () => { cleanNovel?.(); cleanMemories?.(); media.clear(); };
}
