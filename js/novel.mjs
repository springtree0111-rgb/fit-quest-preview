import { gameVolume, motionAllowed, useSceneMusic } from './experience.mjs';
import { commerceOf } from './commerce-state.mjs';
import { positionImage } from './avatar-visual.mjs';
import { meets } from './conditions.mjs';
import { finishScenario, scenarioAvailable } from './social.mjs';
import { socialOf, writableSocial } from './social-state.mjs';
import { button, createMedia, field, node, options } from './content-view.mjs';

export function mountNovel(host, library, entry, player, save, allow, close) {
  const media = createMedia(library);
  const scenes = entry.data.scenes;
  const savedIndex = scenes.findIndex(scene => scene.id === socialOf(player()).bookmarks[entry.id]);
  const allowed = scene => scene && meets(scene.unlock, player(), entry.id);
  let index = savedIndex >= 0 && allowed(scenes[savedIndex]) ? savedIndex : 0;
  let textTimer;
  let autoTimer;
  let disposed = false;
  let busy = false;
  let auto = false;
  let fullText = false;
  let musicId;
  const audioHost = node('div', undefined, host);
  const panel = node('div', undefined, host);
  panel.className = 'novel-panel';

  function clearTimers() {
    clearInterval(textTimer);
    clearTimeout(autoTimer);
  }

  function move(next) {
    if (busy || !allowed(scenes[next])) return;
    persist(async () => {
      if (!await save(draft => {
        if (!scenarioAvailable(entry, draft) || !meets(scenes[next].unlock, draft, entry.id)) return false;
        Object.defineProperty(writableSocial(draft).bookmarks, entry.id,
          { value: scenes[next].id, configurable: true, enumerable: true, writable: true });
        return true;
      }) || disposed) return;
      index = next;
      draw();
    });
  }

  async function persist(action) {
    if (busy || disposed) return;
    busy = true;
    try { await action(); }
    finally { busy = false; }
  }

  function showTrack(area, id, kind) {
    const level = kind ? gameVolume(kind) : 1;
    if (!level) return;
    const track = media.show(area, id, allow);
    if (!track || track.tagName !== 'AUDIO') return;
    track.dataset.gameTrack = kind ?? '';
    track.volume = socialOf(player()).volume * level;
    track.loop = kind === 'music';
    if (track.loop) {
      useSceneMusic(true);
      track.addEventListener('error', () => useSceneMusic(false), { once: true });
    }
    track.play()?.catch(() => {});
  }

  function draw() {
    clearTimers();
    const hadFocus = panel.contains(document.activeElement) && document.activeElement.matches(':focus-visible');
    panel.replaceChildren();
    const simple = commerceOf(player()).settings.simple || !motionAllowed();
    const scene = scenes[index];
    node('h3', entry.name, panel);
    const stage = node('div', undefined, panel);
    stage.className = 'novel-stage' + (!simple && scene.transition === 'fade' ? ' novel-fade' : '');
    const background = media.show(stage, scene.background, allow);
    if (background) background.className = 'novel-background';
    if (scene.cast) {
      for (const sprite of scene.cast) {
        const character = media.resolve(sprite.character);
        if (!character || !allow(character)) continue;
        const { expression, pose, portrait, outfit } = sprite;
        const artwork = media.character(stage, character.id, player(), 'story', allow,
          [expression, pose, portrait], { expression, pose, outfit });
        if (artwork) {
          artwork.element.className = 'novel-sprite novel-' + sprite.position;
          positionImage(artwork.element, artwork.entry.data.stage);
        }
      }
    } else {
      const ids = [scene.expression, scene.pose, scene.portrait];
      if (scene.speaker) {
        media.character(stage, scene.speaker, player(), 'story', allow, ids, scene)?.element.classList.add('novel-sprite');
      } else media.show(stage, ids.find(Boolean), allow)?.classList.add('novel-sprite');
    }
    const illustration = media.show(stage, scene.illustration, allow);
    if (illustration) {
      illustration.classList.add('novel-cg');
      stage.querySelectorAll('.novel-sprite').forEach(sprite => { sprite.hidden = true; });
      illustration.addEventListener('error', () =>
        stage.querySelectorAll('.novel-sprite').forEach(sprite => { sprite.hidden = false; }), { once: true });
    }
    if (!stage.children.length) stage.hidden = true;
    if (musicId !== scene.bgm) {
      musicId = scene.bgm;
      audioHost.replaceChildren();
      useSceneMusic(false);
      showTrack(audioHost, musicId, 'music');
    }
    const effects = node('div', undefined, panel);
    showTrack(effects, scene.sound, 'effects');
    showTrack(effects, scene.voice);
    const speaker = media.resolve(scene.speaker);
    const dialogue = node('div', undefined, panel);
    dialogue.className = 'novel-dialogue';
    const caption = node('div', undefined, dialogue);
    caption.className = 'novel-speaker';
    if (speaker && allow(speaker)) node('p', speaker.name, caption);
    node('small', `${index + 1} / ${scenes.length}`, caption);
    const line = node('button', undefined, dialogue);
    line.type = 'button';
    line.className = 'novel-line';
    line.setAttribute('aria-label', '台詞を進める');
    if (hadFocus) line.focus({ preventScroll: true });
    const chars = Array.from(scene.text);
    let shown = 0;
    const delay = simple ? 0 : socialOf(player()).speed;
    fullText = delay === 0;
    function reveal() {
      clearInterval(textTimer);
      line.textContent = scene.text;
      fullText = true;
      if (auto && allowed(scenes[index + 1])) autoTimer = setTimeout(() => move(index + 1), 1600);
    }
    if (fullText) reveal();
    else textTimer = setInterval(() => {
      line.textContent = chars.slice(0, ++shown).join('');
      if (shown >= chars.length) reveal();
    }, delay);
    const advance = () => fullText ? move(index + 1) : reveal();
    line.addEventListener('click', advance);
    stage.addEventListener('click', advance);
    const controls = node('div', undefined, dialogue);
    controls.className = 'novel-controls';
    // 既存シナリオの分岐データは引き続き利用できる。
    for (const choice of scene.choices ?? []) {
      if (meets(choice.unlock, player(), entry.id)) button(controls, choice.label, () => move(scenes.findIndex(item => item.id === choice.next)));
    }
    if (allowed(scenes[index + 1])) button(controls, '次へ', () => move(index + 1));
    else if (index + 1 < scenes.length) node('p', '次のシーンは未解放です。', controls);
    else button(controls, '読み終える', () => persist(async () => {
      if (await save(draft => meets(scene.unlock, draft, entry.id) && finishScenario(library.entries, draft, entry), { reason: 'シナリオ読了', ref: entry.id, source: 'interaction' }) && !disposed) {
        close('シナリオを読み終えました。');
      }
    }));
    const autoplay = button(controls, auto ? 'オート停止' : 'オート再生', () => {
      auto = !auto;
      autoplay.textContent = auto ? 'オート停止' : 'オート再生';
      autoplay.setAttribute('aria-pressed', String(auto));
      clearTimeout(autoTimer);
      if (auto && fullText && allowed(scenes[index + 1])) autoTimer = setTimeout(() => move(index + 1), 1600);
    });
    autoplay.setAttribute('aria-pressed', String(auto));
    button(controls, 'スキップ', () => {
      let next = index;
      while (allowed(scenes[next + 1])) next++;
      if (next > index) move(next); else reveal();
    });
    const log = node('details', undefined, panel);
    node('summary', 'バックログ', log);
    log.addEventListener('toggle', () => {
      const summary = log.querySelector('summary');
      log.replaceChildren(summary);
      if (!log.open) return;
      for (const shownScene of scenes.slice(0, index + 1).filter(allowed)) {
        const character = media.resolve(shownScene.speaker);
        node('p', (character && allow(character) ? character.name + '　' : '') + shownScene.text, log);
      }
    });
    const speed = field(panel, '文字表示速度', 'select');
    options(speed, [['0', '一括表示'], ['15', '速い'], ['25', '標準'], ['55', 'ゆっくり']]);
    speed.value = String(delay);
    speed.addEventListener('change', () => persist(async () => {
      if (await save(draft => { writableSocial(draft).speed = Number(speed.value); return true; }) && !disposed) draw();
    }));
    button(controls, '一覧へ戻る', () => close());
    const volume = field(panel, '音量');
    volume.type = 'range';
    volume.min = '0';
    volume.max = '1';
    volume.step = '0.1';
    volume.value = String(socialOf(player()).volume);
    volume.addEventListener('input', () => {
      for (const audio of host.querySelectorAll('audio,video')) {
        audio.volume = Number(volume.value) * (audio.dataset.gameTrack ? gameVolume(audio.dataset.gameTrack) : 1);
      }
    });
    volume.addEventListener('change', () => persist(() => save(draft => {
      writableSocial(draft).volume = Number(volume.value);
      return true;
    })));
  }
  draw();
  return () => {
    disposed = true;
    useSceneMusic(false);
    clearTimers();
    for (const audio of host.querySelectorAll('audio,video')) audio.pause();
    media.clear();
  };
}
