import { meets, progressOf, writableProgress } from './conditions.mjs';
import { chooseDialogue, drawTickets, markRead, markUnlocked, playable, presentation, unlocked } from './content-game.mjs';
import { button, createMedia, node } from './content-view.mjs';

const collectable = new Set(['item', 'outfit', 'accessory', 'reward']);
const discoverable = new Set(['character', 'profile', 'scenario', 'portrait', 'illustration', 'background', 'media', ...collectable]);
const listed = new Set(['character', 'scenario', ...collectable]);

export function mountContentPlay(host, library, player, save) {
  const { entries } = library;
  const media = createMedia(library);
  let busy = false;
  let playing;
  let message = '';
  let dialogue;
  const active = entry => presentation(entry, player()) === 'full';
  const buttonFor = (area, label, action) => button(area, label, async () => {
    if (busy) return;
    busy = true;
    try { await action(); }
    finally { busy = false; }
  });

  function show() {
    media.clear();
    host.replaceChildren();
    node('h2', 'コンテンツ', host);
    const status = node('p', message, host);
    status.setAttribute('role', 'status');
    if (playing) {
      const { entry, index } = playing;
      const scene = entry.data.scenes[index];
      node('h3', entry.name, host);
      const speaker = media.resolve(scene.speaker);
      if (speaker && active(speaker)) node('p', speaker.name, host);
      node('p', scene.text, host);
      for (const key of ['background', 'portrait', 'expression', 'pose', 'illustration', 'bgm', 'sound', 'voice']) {
        media.show(host, scene[key], active);
      }
      function openScene(next) {
        if (!meets(entry.data.scenes[next].unlock, player(), entry.id)) {
          message = '次のシーンは未解放です。';
          show();
          return;
        }
        message = '';
        playing.index = next;
        show();
      }
      for (const choice of scene.choices ?? []) {
        if (meets(choice.unlock, player(), entry.id)) {
          button(host, choice.label, () => openScene(entry.data.scenes.findIndex(item => item.id === choice.next)));
        }
      }
      if (index + 1 < entry.data.scenes.length) button(host, '次へ', () => openScene(index + 1));
      else buttonFor(host, '読み終える', async () => {
        const saved = await save(draft => {
          if (!playable(entry, draft) || !meets(scene.unlock, draft, entry.id)) return false;
          markRead(entry, draft);
          return true;
        });
        if (!saved) return;
        playing = undefined;
        message = 'シナリオを読み終えました。';
        show();
      });
      button(host, '一覧へ戻る', () => { playing = undefined; message = ''; show(); });
      return;
    }
    buttonFor(host, '新しいコンテンツを探す', async () => {
      let count = 0;
      const saved = await save(draft => {
        const changed = drawTickets(entries, draft);
        for (const entry of entries) {
          if (discoverable.has(entry.type) && !unlocked(entry, draft) && playable(entry, draft)) {
            markUnlocked(entry, draft);
            count++;
          }
        }
        return changed || count > 0;
      });
      message = saved && count ? '新たに解放 ' + count + '件' : '新しい解放はありません。';
      show();
    });
    async function talk(speakerId) {
      let selected;
      const saved = await save(draft => {
        const changed = drawTickets(entries, draft);
        selected = chooseDialogue(entries, draft, Math.random, speakerId);
        if (!selected) return changed;
        const character = entries.find(item => item.id === selected.data.character);
        markUnlocked(character, draft);
        markRead(selected, draft);
        writableProgress(draft).lastDialogue = selected.id;
        return true;
      });
      dialogue = saved ? selected : undefined;
      message = dialogue ? '' : '現在読める会話はありません。';
      show();
    }
    buttonFor(host, '会話する', () => talk());
    if (dialogue) {
      const speaker = media.resolve(dialogue.data.character);
      if (speaker && active(speaker)) node('h3', speaker.name, host);
      node('p', dialogue.data.text, host);
      for (const key of ['portrait', 'expression', 'voice']) media.show(host, dialogue.data[key], active);
    }
    for (const entry of entries.filter(item => listed.has(item.type))) {
      const state = player();
      const visible = presentation(entry, state);
      if (visible === 'hidden') continue;
      if (visible !== 'full') {
        node('p', visible === 'hint' ? (entry.hint || 'ヒントはありません。') : '未解放コンテンツ', host);
        continue;
      }
      const area = node('article', undefined, host);
      node('h3', entry.name, area);
      if (entry.data.description) node('p', entry.data.description, area);
      if (entry.type === 'character' && playable(entry, state)) {
        const profile = media.resolve(entry.data.profile);
        if (profile && active(profile)) node('p', profile.data.text, area);
        media.show(area, entry.data.portrait, active);
        buttonFor(area, 'このキャラクターと話す', () => talk(entry.id));
        const selected = progressOf(state).partner === entry.id;
        buttonFor(area, selected ? 'パートナーを解除' : 'パートナーに選択', async () => {
          await save(draft => {
            if (!playable(entry, draft)) return false;
            markUnlocked(entry, draft);
            writableProgress(draft).partner = selected ? null : entry.id;
            return true;
          });
          show();
        });
      }
      if (entry.type === 'scenario' && playable(entry, state) && meets(entry.data.scenes[0].unlock, state, entry.id)) {
        button(area, 'シナリオを読む', () => { playing = { entry, index: 0 }; message = ''; show(); });
      }
      if (collectable.has(entry.type)) {
        if (meets({ op: 'owned', id: entry.id }, state, entry.id)) node('p', '所持済み', area);
        else if (playable(entry, state)) buttonFor(area, '受け取る', async () => {
          await save(draft => {
            if (!playable(entry, draft) || meets({ op: 'owned', id: entry.id }, draft, entry.id)) return false;
            markRead(entry, draft);
            writableProgress(draft).owned.push(entry.id);
            if (entry.type === 'reward') draft.pt += entry.data.points ?? 0;
            return true;
          });
          show();
        });
      }
    }
  }
  show();
  return () => media.clear();
}
