import { playEffect } from './experience.mjs';
import { officialAvatar } from './official-avatar.mjs';
import { avatarSprites as images } from './avatar-sprites.mjs';
import { assetEditor } from './avatar-image-editor.mjs';
import { cutoutAsset, defaultPlacement, extraAsset, placementFor, positionImage, saveCutout, validPlacement, writableVisuals } from './avatar-visual.mjs';
import { playable } from './content-game.mjs';
import { publicContent } from './social-view.mjs';
import { commerce, commerceOf } from './commerce-state.mjs';
import { applyBase, baseAsset, faceKeys, restoreBase } from './avatar-base.mjs';
import { buildBasePackage, readBasePackage } from './avatar-base-files.mjs';
import { dayStart } from './game-clock.mjs';
import { muscles } from './catalog.mjs';
import { avatarExperience, growthProgress, growthThresholds, levelsFor, todayKey } from './avatar-growth.mjs';
import { allReadings, approvedGarmentAsset, approveImage, assetBlob, daysFrom, displayedImage, fixedFields, generationRequest, latestImage, modes, restoreImage,
  updateStatus, validThresholds, views } from './avatar-model.mjs';
import { downloadBlob, exportStudio, imageAsset, importStudio } from './avatar-files.mjs';
import { clearUnused } from './avatar-store.mjs';
import { choose, comparison, filePicker, input, measurementsPanel, photosPanel, readingDetails } from './body-view.mjs';
import { button, createMedia, field, jsonDownload, node } from './content-view.mjs';
import { canMeet } from './social.mjs';
import { mountProtagonist } from './home-presence.mjs';
import { homeReactions } from './home-reactions.mjs';
import { festivalPhase } from './operations.mjs';
import { socialOf, writableSocial } from './social-state.mjs';
import { availableGarments, dress, garmentImage, homeGarmentImage, ownedGarment, purchaseGarment, wearingForHome } from './wardrobe.mjs';

const angles = Object.entries(views).slice(0, 3);
const modeOptions = Object.entries(modes);
const template = view => new URL('../content/avatar/' + view + '.png', import.meta.url).href;
const BODY_CAPTION = '画像は端末内に保存します。PNG・JPEG・WebP、8 MiB以内、各辺4096px以下・1200万画素以下。';

function bodyAngles(host, single, painter, studio, mode, view) {
  const controls = node('div', undefined, host);
  controls.className = 'avatar-angle-controls';
  const gallery = node('div', undefined, host);
  gallery.className = 'avatar-angle-grid';
  gallery.hidden = true;
  const labels = [['side', '側面'], ['front', '正面'], ['back', '背面']];
  let selected = view;
  let triple = true;
  function currentGrowth(direction) {
    const id = displayedImage(studio, mode, direction, true).asset;
    return studio.images.findLast(image => image.mode === mode && image.view === direction && image.asset === id);
  }
  const snapshot = currentGrowth(view);
  function render() {
    if (gallery.hidden) return;
    gallery.replaceChildren();
    gallery.classList.toggle('angle-single', !triple);
    for (const [direction, label] of triple ? labels : labels.filter(([key]) => key === selected)) {
      const figure = node('figure', undefined, gallery);
      figure.dataset.angle = direction;
      const candidate = currentGrowth(direction);
      const sameStage = snapshot ? candidate && muscles.every(part => candidate.levels[part] === snapshot.levels[part] &&
        (candidate.xp?.[part] ?? null) === (snapshot.xp?.[part] ?? null)) : !candidate;
      if (sameStage || direction === view || studio.visuals?.variant === 'official') {
        painter.body(figure, mode, direction, modes[mode] + '・三面図 ' + label);
      } else node('p', 'この成長段階の画像は未登録です。', figure);
      node('figcaption', label, figure);
    }
  }
  const display = button(controls, '身体の三面図', () => {
    gallery.hidden = !gallery.hidden;
    for (const item of single) item.hidden = !gallery.hidden;
    display.textContent = gallery.hidden ? '身体の三面図' : '通常表示に戻る';
    directions.hidden = gallery.hidden;
    if (!gallery.hidden) {
      triple = matchMedia('(min-width: 690px)').matches;
      render();
    }
  });
  const directions = node('div', undefined, controls);
  directions.hidden = true;
  for (const [direction, label] of [labels[1], labels[0], labels[2]]) {
    button(directions, label, () => { selected = direction; triple = false; render(); });
  }
  button(directions, '3方向を並べる', () => { triple = true; render(); });
}

function homeBackgrounds(entries, state) {
  return entries.filter(entry => entry.type === 'background' && publicContent(entries, entry, state) && playable(entry, state));
}

function homeVariant(studio) {
  const { view } = studio.style;
  const variant = studio.visuals?.variant;
  return variant === 'base' ? baseAsset(studio, view) : view === 'front' && extraAsset(studio, variant);
}

export function mountHomePreview(host, studio, state) {
  const view = studio.style.view;
  if (!host || socialOf(state).privacy || socialOf(state).home !== 'avatar' ||
      wearingForHome(studio, state, 'avatar') || studio.visuals?.variant && studio.visuals.variant !== 'official' ||
      studio.visuals?.variant !== 'official' && displayedImage(studio, state.mode, view, true).asset) return;
  const stage = host.querySelector('.home-stage');
  const figure = node('div', undefined, stage);
  figure.className = 'home-preview home-own-picture avatar-figure';
  figure.setAttribute('aria-hidden', 'true');
  const image = node('img', undefined, figure);
  image.alt = '';
  image.decoding = 'async';
  image.fetchPriority = 'high';
  image.src = officialAvatar(view, true);
}

export function mountAvatarHome(host, studio, state, library, best = false) {
  if (!host || socialOf(state).privacy) return () => {};
  const media = createMedia(library);
  const painter = images(() => studio);
  const stage = host.querySelector('.home-stage');
  stage.querySelector('.home-preview')?.remove();
  host.dataset.sceneTheme = commerceOf(state).settings.theme;
  const selected = socialOf(state).home;
  const warnings = node('div', undefined, host);
  warnings.className = 'home-avatar-warnings';
  const allow = item => publicContent(library.entries, item, state);
  const place = (image, key) => positionImage(image, studio.visuals?.placement['image-' + key] ?? placementFor(studio, selected));
  const background = extraAsset(studio, 'background');
  const sceneId = studio.visuals?.backdrop;
  let scene;
  if (sceneId === 'local-image' && background && Object.hasOwn(studio.assets, background)) {
    scene = painter.paint(stage, background, '');
  } else if (sceneId && homeBackgrounds(library.entries, state).some(item => item.id === sceneId)) {
    scene = media.show(stage, sceneId, allow);
  } else if (!sceneId && selected === 'avatar') {
    const backdrop = state.mode === 'game' ? 'guild' : 'gym';
    scene = media.show(stage, 'official-background-media-' + backdrop, allow);
  }
  if (scene) {
    stage.querySelectorAll('.partner-backdrop').forEach(item => item.remove());
    scene.classList.add('stage-backdrop');
  }
  const outfit = library.entries.find(entry => entry.id === wearingForHome(studio, state, selected) &&
    entry.enabled && !entry.deleted && ownedGarment(entry, state));
  const combination = garmentImage(outfit, studio.style);
  let clearPresence;
  const viewAtStart = studio.style.view;
  let direction = viewAtStart;
  const level = Math.max(...Object.values(levelsFor(state, studio.thresholds ?? undefined)));
  function appearance(view) {
    const style = { ...studio.style, view };
    const { asset, styleFallback } = displayedImage(studio, state.mode, view, true);
    const variant = studio.visuals?.variant === 'base' ? baseAsset(studio, view) :
      view === viewAtStart ? homeVariant(studio) : undefined;
    const official = studio.visuals?.variant === 'official';
    const id = official ? undefined : variant || asset;
    const tailored = state.mode === 'game' && !studio.visuals?.variant && outfit?.data.wardrobe?.gameBase &&
      approvedGarmentAsset(studio, view, outfit.id, style);
    const shown = selected === 'avatar' && (outfit?.data.wardrobe?.gameBase || !official) ?
      homeGarmentImage(outfit, style, { mode: state.mode, customImage: id, level }) : undefined;
    return { id, variant, official, tailored, shown, styleFallback };
  }
  const original = appearance(viewAtStart);
  const available = ['front', 'side', 'back'].filter(view => {
    if (view === viewAtStart) return true;
    if (studio.visuals?.variant && !['official', 'base'].includes(studio.visuals.variant)) return false;
    const next = appearance(view);
    if (Boolean(original.tailored) !== Boolean(next.tailored) || original.shown?.method !== next.shown?.method) return false;
    if (next.shown?.method === 'full' && !original.tailored) return true;
    const source = (variant, key) => studio.images.findLast(image =>
      image.asset === (variant.tailored || variant.id) && image.mode === state.mode && image.view === key);
    const from = source(original, viewAtStart);
    const to = source(next, view);
    if (from || to) return Boolean(from && to && from.design === to.design && from.outfit === to.outfit &&
      from.pose === to.pose && from.expression === to.expression && from.background === to.background &&
      muscles.every(part => to.levels[part] === from.levels[part] && (to.xp?.[part] ?? null) === (from.xp?.[part] ?? null)));
    return (!original.id && !next.id) || Boolean(studio.base &&
      original.id === studio.base.assets[viewAtStart] && next.id === studio.base.assets[view]);
  });

  function ownPicture(figure, view = viewAtStart) {
    const mode = state.mode;
    const { id, variant, official, tailored, shown, styleFallback } = appearance(view);
    const initial = !figure;
    if (!figure) {
      figure = node('div', undefined, stage);
      figure.className = 'avatar-figure home-own-picture';
    }
    const currentImages = [...figure.querySelectorAll('img:not([data-retiring])')];
    stage.querySelector('.avatar')?.remove();
    const clothing = shown?.method === 'full' && media.show(figure, shown.asset, allow);
    const body = clothing || painter.paint(figure, tailored || id, modes[mode] + 'アバター ' + views[view], view, true);
    if (body && (clothing || tailored)) body.dataset.homeOutfit = '';
    place(body, clothing ? shown.asset : tailored || id || view);
    if (shown?.method === 'layer') {
      const layer = media.show(figure, shown.asset, allow);
      place(layer, id ?? view);
      if (layer) { layer.classList.add('avatar-layer'); layer.dataset.homeOutfit = ''; }
    }
    if (currentImages.length) {
      const replacements = [...figure.querySelectorAll('img')].filter(image => !currentImages.includes(image) && !image.hasAttribute('data-retiring'));
      for (const image of currentImages) image.dataset.retiring = '';
      void Promise.allSettled(replacements.map(image => image.decode())).then(() => {
        for (const old of currentImages) old.remove();
      });
    }
    if (selected !== 'avatar' || !initial) return figure;
    if (studio.visuals?.variant && !official && !variant) node('small', 'この視点に登録済みの差分はありません。', host);
    if (!official && !variant && styleFallback) node('small', '選択したポーズ・表情・背景の画像がないため、同じ視点の最新画像を表示しています。', host);
    if (outfit?.data.wardrobe?.gameBase) {
      const stateLabel = tailored || clothing ? '着用中' : 'プレビューのみ · ホームは身体画像を表示中';
      node('small', outfit.name + ' · ' + stateLabel, warnings);
    } else if (outfit && !combination) node('small', '選択した衣装の対応画像はありません。', warnings);
    if (mode === 'game' && shown?.level !== undefined && level > shown.level) {
      node('small', '衣装画像の更新が可能です。現在の画像を表示しています。', host);
    }
    if (mode === 'game' && updateStatus(studio, state, view).due) node('p', '週間アバター更新を作成できます。', host);
    return figure;
  }

  if (selected === 'avatar') {
    const figure = ownPicture();
    const caption = node('p', '', stage.querySelector('.stage-caption'));
    caption.className = 'reaction-caption';
    caption.setAttribute('aria-live', 'polite');
    const trigger = node('button', '', figure);
    trigger.type = 'button';
    trigger.className = 'home-protagonist-touch';
    trigger.setAttribute('aria-label', '主人公に声をかける');
    const dock = node('div', undefined, host);
    dock.className = 'home-avatar-dock';
    const display = node('span', views[direction], dock);
    const hint = node('span', available.length > 1 ? 'タップで反応・左右スワイプで向きを変更' : 'タップで反応', dock);
    hint.id = 'home-avatar-gesture-hint';
    trigger.setAttribute('aria-describedby', hint.id);
    trigger.setAttribute('aria-keyshortcuts', 'ArrowLeft ArrowRight');
    let reaction, reactionTimer, pending, previousReaction;
    const clearReaction = () => {
      pending = undefined;
      clearTimeout(reactionTimer);
      reaction?.remove();
      reaction = undefined;
      delete figure.dataset.reacting;
    };
    const showReaction = async animate => {
      const body = figure.querySelector('img.studio-image:not([data-retiring])');
      // Test the rendered art, including legacy official art resolved to the current sprite.
      // Growth XP or an unequipped outfit must not suppress expressions for this same sprite.
      if (body?.src !== officialAvatar(direction, true) || figure.querySelector('img[data-home-outfit]:not([data-retiring])')) return;
      const availableReactions = homeReactions.filter(item =>
        item.avatar === 'official-base' && item.outfit === 'base' && item.view === direction);
      const alternatives = availableReactions.filter(item => item.id !== previousReaction);
      const choices = alternatives.length ? alternatives : availableReactions;
      let roll = Math.random() * choices.reduce((total, item) => total + item.weight, 0);
      const choice = choices.find(item => (roll -= item.weight) < 0);
      if (!choice) return;
      const image = new Image();
      image.alt = '主人公 · ' + choice.label;
      image.className = 'home-avatar-reaction';
      place(image, appearance(direction).id ?? direction);
      pending = image;
      image.src = choice.src;
      try { await image.decode(); } catch { return; }
      if (pending !== image || !figure.isConnected || document.hidden) return;
      clearReaction();
      reaction = image;
      previousReaction = choice.id;
      figure.dataset.reacting = choice.id;
      figure.prepend(image);
      if (animate) image.animate?.([{ opacity: .78 }, { opacity: 1 }], { duration: 150 });
      reactionTimer = setTimeout(clearReaction, choice.durationMs);
    };
    display.setAttribute('aria-live', 'polite');
    const settings = host.closest('.home-layout').querySelector('#home-scene-settings');
    const openSettings = () => { settings.open = true; settings.querySelector('summary').focus(); };
    const turn = delta => {
      if (available.length < 2) return;
      clearReaction();
      direction = available[(available.indexOf(direction) + delta + available.length) % available.length];
      ownPicture(figure, direction);
      display.textContent = views[direction];
    };
    const festival = library.entries.some(entry => entry.type === 'festival' && publicContent(library.entries, entry, state) &&
      festivalPhase(entry, state) === 'active');
    const actualOutfit = figure.querySelector('img[data-home-outfit]') ? outfit?.id : undefined;
    clearPresence = mountProtagonist({ figure, caption, menu: openSettings, turn, showReaction, clearReaction, state, outfit: actualOutfit, best, festival });
  }
  else if (selected === 'partner' || selected === 'pair') {
    const partner = stage.querySelector('.home-social-picture');
    if (partner) {
      const id = extraAsset(studio, selected);
      if (id && Object.hasOwn(studio.assets, id)) {
        partner.querySelectorAll('img').forEach(image => image.remove());
        partner.dataset.fixedArt = '';
        place(painter.paint(partner, id, selected === 'pair' ? 'ツーショット画像' : 'パートナー全身画像'), id);
        if (selected === 'pair') stage.classList.remove('stage-pair');
      } else {
        if (combination?.method === 'full') {
          const image = media.show(partner, combination.asset, allow);
          if (image) {
            for (const old of partner.querySelectorAll('img')) if (old !== image) old.remove();
            partner.dataset.fixedArt = '';
            place(image, combination.asset);
          }
        } else if (studio.visuals?.placement[selected]) {
          place(partner.querySelector('img'), selected);
        }
        if (combination?.method === 'layer') {
          const layer = media.show(partner, combination.asset, allow);
          if (layer) { partner.dataset.fixedArt = ''; place(layer, selected); }
        }
        if (selected === 'pair') ownPicture();
      }
      if (outfit && !combination) node('small', '選択した衣装の対応画像はありません。', warnings);
    }
  } else if (selected === 'illustration') {
    const id = extraAsset(studio, 'illustration');
    let figure = stage.querySelector('.home-event-picture');
    if (id && Object.hasOwn(studio.assets, id)) {
      if (!figure) {
        figure = node('div', undefined, stage);
        figure.className = 'home-event-picture avatar-figure';
      }
      figure.replaceChildren();
      place(painter.paint(figure, id, '端末内のイベントイラスト'), id);
    } else if (studio.visuals?.placement.illustration) place(figure?.querySelector('img'), selected);
  }
  return () => { clearPresence?.(); painter.clear(); media.clear(); };
}

export function mountStudio(host, repo, getPlayer, library, savePlayer, lab, onChange = () => {}, initialPanel = '成長・画像更新') {
  let studio;
  let busy = false;
  let disposed = false;
  let tab = initialPanel === '背景変更' ? '着せ替え' : initialPanel;
  let openBackdrop = initialPanel === '背景変更';
  const directlyOpened = initialPanel === '着せ替え' || openBackdrop;
  let wardrobeFilter = '';
  let mode = getPlayer().mode;
  let view = 'front';
  let simDate = todayKey();
  let selectedRequest;
  let archiveA;
  let archiveB;
  const painter = images(() => studio);
  const editorURLs = new Set();
  const clearEditors = () => { editorURLs.forEach(url => URL.revokeObjectURL(url)); editorURLs.clear(); };
  const trackedURL = blob => {
    const url = URL.createObjectURL(blob);
    if (disposed) URL.revokeObjectURL(url);
    else editorURLs.add(url);
    return url;
  };
  const media = createMedia(library);
  const tabs = node('div', undefined, host);
  tabs.className = 'studio-tabs';
  if (directlyOpened) {
    tabs.hidden = true;
    host.closest('section').querySelector('h2').textContent = '着せ替え';
  }
  const status = node('p', '読み込み中…', host);
  status.setAttribute('role', 'status');
  const panel = node('div', undefined, host);
  const report = text => { status.textContent = text; };
  const timestamp = () => lab ? dayStart(simDate) : Date.now();
  function currentDay() { return lab ? simDate : todayKey(); }

  async function run(operation) {
    if (busy || disposed) return;
    busy = true;
    panel.inert = true;
    try { await operation(); }
    catch (error) {
      if (!disposed) report(error.name === 'QuotaExceededError'
        ? '保存容量不足です。以前のデータは維持されています。' : error.message || '処理に失敗しました。');
    } finally { panel.inert = false; busy = false; }
  }
  async function commit(change, message, source) {
    studio = await repo.commit(studio.revision, draft => { change(draft); return draft; });
    onChange(studio, source);
    if (!disposed) {
      render();
      report(message);
    }
  }

  for (const name of ['成長・画像更新', '成長アルバム', '身体測定', '身体写真', '着せ替え', '設定・バックアップ']) {
    const control = button(tabs, name, () => { if (studio && !busy) { tab = name; render(); } });
    control.dataset.studioTab = name;
  }

  function selectors(parent) {
    const type = choose(parent, 'アバターモード', modeOptions, mode);
    const angle = choose(parent, 'アバターの視点', angles, view);
    type.addEventListener('change', () => { mode = type.value; render(); });
    angle.addEventListener('change', () => { view = angle.value; render(); });
  }

  function render() {
    if (disposed) return;
    clearEditors();
    painter.clear();
    media.clear();
    panel.replaceChildren();
    for (const control of tabs.querySelectorAll('button')) control.setAttribute('aria-pressed', String(control.dataset.studioTab === tab));
    if (lab) {
      const controls = node('div', undefined, panel);
      const date = input(controls, '検証の日付', simDate, 'date');
      date.addEventListener('change', () => { if (date.value) { simDate = date.value; render(); } });
      button(controls, '7日進める', () => { simDate = daysFrom(simDate, 7); render(); });
      button(controls, '次の保存を容量不足にする', () => { repo.failNext(); report('検証用の容量不足を予約しました。'); });
      button(controls, '次の画像取り込みを失敗させる', () => { lab.failImage = true; report('検証用の取り込み失敗を予約しました。'); });
      const xp = input(controls, '検証用の全身XP', '180', 'number');
      button(controls, '検証XPを設定', () => {
        const value = Number(xp.value);
        if (!Number.isSafeInteger(value) || value < 0) return report('0以上の整数のXPを指定してください。');
        for (const part of muscles) lab.player.xp[part] = value;
        render();
      });
      const part = choose(controls, '検証部位', muscles.map(part => [part, part]), muscles[0]);
      const level = input(controls, '検証用レベル', '2', 'number');
      button(controls, '検証レベルを設定', () => {
        const thresholds = studio.thresholds ?? growthThresholds;
        const amount = thresholds[Number(level.value)];
        if (amount === undefined) return report('現在の上限内の整数レベルを指定してください。');
        lab.player.xp[part.value] = amount;
        render();
      });
    }
    const context = { studio, player: getPlayer(), date: currentDay(), commit, run, paint: painter.paint };
    if (tab === '身体測定') measurementsPanel(panel, context);
    else if (tab === '身体写真') photosPanel(panel, context);
    else if (tab === '成長アルバム') album();
    else if (tab === '着せ替え') wardrobe();
    else if (tab === '設定・バックアップ') settings();
    else growth();
  }

  function growth() {
    selectors(panel);
    const state = getPlayer();
    const previous = latestImage(studio, mode, view);
    const baseline = displayedImage(studio, mode, view).asset;
    const official = studio.visuals?.variant === 'official';
    const displayBase = official ? undefined : baseline;
    const image = painter.paint(panel, displayBase, modes[mode] + 'の最新画像', view, true);
    button(panel, official ? '端末内の最新表示に戻す' : '公式の三面を使用', () => run(() => commit(draft => {
      writableVisuals(draft).variant = official ? null : 'official';
    }, '主人公の表示素材を切り替えました。')));
    if (image) {
      image.classList.add('alpha-preview');
      const source = node('small', undefined, panel);
      const describe = () => { source.textContent = '表示素材 ' + image.dataset.avatarOrigin + (displayBase ? ' · ' + displayBase : ''); };
      image.addEventListener('load', describe);
      describe();
      bodyAngles(panel, [image], painter, studio, mode, view);
    }
    const pending = updateStatus(studio, state, view, currentDay(), timestamp());
    if (mode === 'game') {
      node('h3', 'ゲーム内の部位別成長', panel);
      node('p', '部位別EXPは主人公の身体画像の目安です。冒険で使う基礎能力は冒険者ギルドで確認できます。', panel);
      node('p', pending.due ? '週間更新が可能です。' : pending.changed ? '更新まで ' + pending.daysLeft + ' 日' : '画像更新の条件を満たす成長はありません。', panel);
      const list = node('ul', undefined, panel);
      list.className = 'avatar-growth-list';
      const thresholds = studio.thresholds ?? growthThresholds;
      const experience = avatarExperience(state);
      const latestDay = Object.keys(state.avatarGrowth?.days ?? {}).sort().at(-1);
      for (const part of muscles) {
        const { xp, level, nextXp, cap } = growthProgress(experience[part], thresholds);
        const last = (previous?.levels ?? studio.initialLevels)[part];
        const tile = node('li', undefined, list);
        node('strong', `${part} · ${xp} XP · Lv.${level}/${cap}`, tile);
        const progress = node('progress', undefined, tile);
        progress.max = nextXp ? thresholds[level + 1] - thresholds[level] : 1;
        progress.value = nextXp ? xp - thresholds[level] : 1;
        progress.setAttribute('aria-label', part + 'の成長進捗');
        node('small', `${nextXp ? '次まで ' + nextXp + ' XP' : '最高段階'} · 前回の画像 Lv.${last}`, tile);
        const recent = latestDay && state.avatarGrowth.days[latestDay][part];
        if (recent) node('small', `直近の成長 +${recent} XP（${latestDay}）`, tile);
      }
      if (pending.due) button(panel, '週間リクエストを作成', () => create(false));
      if (baseline) cutoutEditor(baseline);
    } else {
      node('p', 'リアル画像は手動で更新します。身体測定値で自動変形しません。', panel);
      if (baseline) cutoutEditor(baseline);
      else node('small', '公式の現実型アバターは透過画像を表示しています。', panel);
    }
    button(panel, '手動リクエストを作成', () => create(true));

    function create(manual) {
      run(() => commit(draft => {
        const request = generationRequest(draft, state, mode, view, currentDay(), crypto.randomUUID(), manual, timestamp());
        draft.requests.push(request);
        selectedRequest = request.id;
      }, '生成リクエストを作成しました。'));
    }

    node('h3', '生成リクエスト履歴', panel);
    const rows = studio.requests.filter(request => request.mode === mode && request.view === view).slice().reverse();
    if (!rows.length) return;
    const states = { pending: '生成待ち', generated: '生成済み・承認待ち', applied: '適用済み', rejected: '却下' };
    const picker = choose(panel, '生成リクエスト', rows.map(r => [r.id, r.date + ' · ' + states[r.status]]),
      rows.some(r => r.id === selectedRequest) ? selectedRequest : rows[0].id);
    picker.addEventListener('change', () => { selectedRequest = picker.value; render(); });
    const request = rows.find(item => item.id === picker.value);
    if (request.createdAt) node('p', '依頼 ' + new Date(request.createdAt).toLocaleString('ja-JP'), panel);
    if (request.changedParts?.length) node('p', '画像に反映する部位 ' + request.changedParts.join('・'), panel);
    const summary = node('details', undefined, panel);
    node('summary', '生成指示文', summary);
    node('pre', request.prompt, summary);
    button(panel, 'リクエストJSONを出力', () => jsonDownload('fitquest-request-' + request.id + '.json', request));
    button(panel, '生成指示文を出力', () => downloadBlob('fitquest-prompt.txt', new Blob([request.prompt], { type: 'text/plain' })));
    for (const [label, id, filename] of [['基準画像を出力', request.reference, 'reference'], ['前回画像を出力', request.previous, 'previous'],
      ...(request.master && request.master !== request.reference ? [['マスター資料を出力', request.master, 'master-reference']] : [])]) {
      button(panel, label, () => run(async () => {
        if (!confirm('非公開画像の場合があります。画像を端末へ書き出しますか？')) return;
        const asset = Object.hasOwn(studio.assets, id) ? studio.assets[id] : undefined;
        if (id && !asset) throw new Error('参照画像がこの端末にありません。画像込みのバックアップを復元してください。');
        const blob = asset ? assetBlob(asset) : await fetch(officialAvatar(request.view, true) ?? template(request.view)).then(response => response.blob());
        downloadBlob(filename + '.' + blob.type.split('/')[1], blob);
      }));
    }
    const upload = filePicker(panel, '生成済み画像ファイル');
    button(panel, '生成画像を取り込む', () => run(async () => {
      if (lab?.failImage) { lab.failImage = false; throw new Error('テスト用の取り込み失敗です。'); }
      const asset = await imageAsset(upload.files[0]);
      return attach(asset);
    }));
    if (lab) button(panel, 'ダミー生成画像を取り込む', () => run(async () =>
      attach(await imageAsset(await fetch(template(request.view)).then(response => response.blob())))));
    function attach(asset) {
      return commit(draft => {
        const target = draft.requests.find(item => item.id === request.id);
        const id = crypto.randomUUID();
        draft.assets[id] = asset;
        target.asset = id;
        target.status = 'generated';
        selectedRequest = target.id;
      }, '画像を取り込みました。プレビューを確認してください。');
    }
    if (request.status === 'generated') {
      const review = node('div', undefined, panel);
      review.className = 'avatar-review';
      painter.paint(review, baseAsset(studio, view), '初期画像', view);
      painter.paint(review, request.previous, '前回画像', view);
      painter.paint(review, request.asset, '承認前の生成画像プレビュー');
      if (request.currentXp) node('p', '依頼時のゲーム内XP・レベル ' + muscles.map(part =>
        part + ' ' + request.currentXp[part] + ' XP / Lv.' + request.current[part]).join('・'), panel);
      button(panel, '承認して適用', () => run(() => {
        if (!confirm('この画像を適用して成長アルバムへ登録しますか？')) return;
        return commit(draft => approveImage(draft, request.id, currentDay(), timestamp()), '画像を適用しました。', 'avatar');
      }));
    }
    if (request.status === 'generated' || request.status === 'pending') {
      button(panel, '生成結果を却下', () => run(() => commit(draft => {
        const target = draft.requests.find(item => item.id === request.id);
        target.status = 'rejected';
        target.asset = null;
      }, '生成結果を却下しました。以前の画像を維持します。')));
    }
  }

  function cutoutEditor(source) {
    const section = node('details', undefined, panel);
    const avatarLabel = mode === 'real' ? '現実型' : 'ゲーム型';
    node('summary', avatarLabel + 'の透過差分', section);
    node('p', 'この方向の画像と同じ寸法の透過PNG・WebPを選びます。適用後も原本と成長履歴は残ります。', section);
    const file = input(section, '透過画像ファイル', '', 'file');
    file.accept = 'image/png,image/webp';
    const preview = node('div', undefined, section);
    file.onchange = () => preview.replaceChildren();
    const apply = candidate => commit(draft =>
      saveCutout(draft, source, candidate), avatarLabel + 'の透過差分を保存しました。');
    button(section, '端末内で背景を消す', () => run(async () => {
      preview.replaceChildren();
      const asset = studio.assets[source];
      const original = new Image();
      original.src = trackedURL(assetBlob(asset));
      await original.decode();
      if (!preview.isConnected) return;
      node('p', '消したい背景をなぞります。原本を表示してやり直すこともできます。', preview);
      const brush = input(preview, '消しゴムの太さ', '24', 'range');
      brush.min = '4';
      brush.max = '90';
      const canvas = node('canvas', undefined, preview);
      canvas.className = 'alpha-preview cutout-canvas';
      canvas.setAttribute('aria-label', '背景を消す画像');
      canvas.width = asset.width;
      canvas.height = asset.height;
      canvas.style.maxWidth = `min(26rem, calc(60svh * ${asset.width / asset.height}))`;
      const ctx = canvas.getContext('2d');
      const reset = () => {
        ctx.globalCompositeOperation = 'source-over';
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(original, 0, 0);
      };
      reset();
      let start;
      function erase(event) {
        const rect = canvas.getBoundingClientRect();
        const scale = canvas.width / rect.width;
        const point = [(event.clientX - rect.left) * scale, (event.clientY - rect.top) * scale];
        ctx.globalCompositeOperation = 'destination-out';
        ctx.lineWidth = Number(brush.value) * scale;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(...(start ?? [point[0] - .1, point[1]]));
        ctx.lineTo(...point);
        ctx.stroke();
        start = point;
      }
      canvas.onpointerdown = event => {
        if (event.button !== 0 || start) return;
        canvas.setPointerCapture(event.pointerId);
        erase(event);
      };
      canvas.onpointermove = event => { if (start && canvas.hasPointerCapture(event.pointerId)) erase(event); };
      canvas.onpointerup = canvas.onlostpointercapture = () => { start = undefined; };
      button(preview, '原本からやり直す', reset);
      button(preview, '表示中の透過差分を適用', () => run(async () => {
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        const candidate = await imageAsset(blob, { requireAlpha: true });
        if (canvas.isConnected) await apply(candidate);
      }));
    }));
    button(section, '透過差分を確認', () => run(async () => {
      const selected = file.files[0];
      const candidate = await imageAsset(selected, { requireAlpha: true });
      if (file.files[0] !== selected || !preview.isConnected) return;
      const original = studio.assets[source];
      if (candidate.width !== original.width || candidate.height !== original.height) {
        throw new Error('元の画像と同じ寸法にしてください。');
      }
      preview.replaceChildren();
      const img = node('img', undefined, preview);
      img.alt = '透過差分のプレビュー';
      img.src = trackedURL(assetBlob(candidate));
      img.className = 'studio-image alpha-preview';
      button(preview, 'この透過差分を適用', () => run(() => apply(candidate)));
    }));
    if (cutoutAsset(studio, source) !== source) {
      button(section, 'この方向の原本に戻す', () => run(() => commit(draft => {
        delete draft.visuals.cutouts[source];
      }, avatarLabel + 'の表示を原本に戻しました。')));
    }
  }

  function album() {
    selectors(panel);
    node('h3', modes[mode] + 'の成長アルバム', panel);
    const rows = studio.images.filter(image => image.mode === mode && image.view === view).slice().reverse();
    const baseline = { id: 'initial', date: studio.base?.installed ?? studio.date, asset: baseAsset(studio, view), levels: mode === 'game' ? studio.initialLevels : null };
    const labels = [...rows.map(row => [row.id, row.date + ' · ' + row.id.slice(0, 6)]), [baseline.id, '初期画像']];
    const first = choose(panel, 'アルバム比較 1', labels, archiveA ?? 'initial');
    const second = choose(panel, 'アルバム比較 2', labels, archiveB ?? rows[0]?.id ?? 'initial');
    if (!first.value) first.value = 'initial';
    if (!second.value) second.value = rows[0]?.id ?? 'initial';
    const target = node('div', undefined, panel);
    function showComparison() {
      target.replaceChildren();
      const a = rows.find(row => row.id === first.value) ?? baseline;
      const b = rows.find(row => row.id === second.value) ?? baseline;
      comparison(target, a, b, (parent, item) => {
        painter.paint(parent, item.asset, modes[mode] + ' · ' + item.date, view);
        node('p', item.date, parent);
        if (item.targetDate) node('p', '生成対象日 ' + item.targetDate, parent);
        if (mode === 'game') {
          node('p', 'ゲーム内レベル ' + muscles.map(part => part + ' ' + item.levels[part]).join(' · '), parent);
          if (item.workout) node('p', '生成依頼時の筋トレ ' + item.workout.sessions + '回 · 最終 ' + (item.workout.lastDate ?? '記録なし') + ' · ' + (item.workout.sets ?? 0) + 'セット', parent);
        }
        for (const row of allReadings(studio, getPlayer()).filter(row => row.date === (item.targetDate ?? item.date))) {
          node('p', '現実の身体測定', parent);
          readingDetails(parent, row);
        }
      });
      if (mode === 'game') node('p', '比較1 → 2のゲーム内レベル差 ' +
        muscles.map(part => part + ' ' + (b.levels[part] - a.levels[part])).join(' · '), target);
    }
    first.addEventListener('change', () => { archiveA = first.value; showComparison(); });
    second.addEventListener('change', () => { archiveB = second.value; showComparison(); });
    button(panel, '初期画像と比較', () => { first.value = 'initial'; second.value = rows[0]?.id ?? 'initial'; showComparison(); });
    button(panel, '前回画像と比較', () => { first.value = rows[1]?.id ?? 'initial'; second.value = rows[0]?.id ?? 'initial'; showComparison(); });
    showComparison();
    for (const row of rows) {
      const item = node('article', undefined, panel);
      node('h4', row.date + ' · ' + views[row.view], item);
      if (row.appliedAt) node('p', '適用 ' + new Date(row.appliedAt).toLocaleString('ja-JP'), item);
      button(item, 'この画像に復元', () => run(() => {
        if (!confirm('この画像を最新表示に戻しますか？')) return;
        return commit(draft => restoreImage(draft, row.id, currentDay(), timestamp()), '画像を復元しました。');
      }));
    }
  }

  function wardrobe() {
    if (!directlyOpened) node('h3', '着せ替え', panel);
    const state = getPlayer();
    const characters = library.entries.filter(entry => entry.type === 'character' && canMeet(library.entries, entry, state));
    const subject = choose(panel, '衣装の対象', [['self', '自分のアバター'], ...characters.flatMap(entry =>
      [[entry.id, entry.name], ['pair-' + entry.id, entry.name + 'とのペア']])], studio.style.subject);
    if (!subject.value) subject.value = 'self';
    const angle = choose(panel, 'ホームの視点', angles, studio.style.view);
    const appearance = node('details', undefined, panel);
    node('summary', 'ポーズ・表情の詳細設定', appearance);
    const pose = input(appearance, 'ポーズ', studio.style.pose);
    const expression = input(appearance, '表情', studio.style.expression);
    const background = input(appearance, '背景', studio.style.background);
    const detail = node('details', undefined, panel);
    node('summary', '背景・画角・位置', detail);
    detail.open = openBackdrop;
    openBackdrop = false;
    const backdrop = choose(detail, 'ホーム背景', [['', 'テーマの背景'],
      ...(extraAsset(studio, 'background') ? [['local-image', '端末内の背景']] : []),
      ...homeBackgrounds(library.entries, state).map(item => [item.id, item.name])], studio.visuals?.backdrop ?? '');
    const variant = choose(detail, '本人の画像差分', [['', '最新の画像'], ['base', '初期画像'], ['official', '公式アバターを表示'], ['pose', 'ポーズ差分'], ['outfit', '衣装差分']], studio.visuals?.variant ?? '');
    const keys = [['avatar', '本人'], ['partner', 'パートナー'], ['pair', 'ツーショット'], ['illustration', 'イベントイラスト']];
    const image = homeVariant(studio) || displayedImage(studio, state.mode, studio.style.view, true).asset;
    if (image) keys.push(['image-' + image, '現在の本人画像']);
    const target = choose(detail, '位置設定の対象', keys, 'avatar');
    const zoom = input(detail, '表示倍率（％）', 100, 'number');
    const x = input(detail, '水平位置（％）', 0, 'number');
    const y = input(detail, '垂直位置（％）', 0, 'number');
    const framing = choose(detail, '画角', [['full', '全身'], ['upper', '上半身']], 'full');
    const setControls = value => { zoom.value = value.zoom; x.value = value.x; y.value = value.y; framing.value = value.framing; };
    target.onchange = () => setControls(placementFor(studio, target.value));
    setControls(placementFor(studio, target.value));
    button(detail, '初期位置に戻す', () => setControls(defaultPlacement));
    button(detail, '背景と画角を保存', () => run(() => {
      const placement = { zoom: zoom.valueAsNumber, x: x.valueAsNumber, y: y.valueAsNumber, framing: framing.value };
      if (!validPlacement(placement) || !target.value) throw new Error('倍率は70〜160、位置は−35〜35の整数を入力してください。');
      return commit(draft => {
        const visuals = writableVisuals(draft);
        visuals.placement[target.value] = placement;
        visuals.backdrop = backdrop.value || null;
        visuals.variant = variant.value || null;
      }, '背景と画角を保存しました。');
    }));
    const preview = node('figure', undefined, panel);
    preview.className = 'wardrobe-preview';
    const scene = node('div', undefined, preview);
    scene.className = 'wardrobe-scene';
    const previewStatus = node('figcaption', '', preview);
    previewStatus.setAttribute('aria-live', 'polite');
    let trying;
    const filter = choose(panel, '衣装の表示', [['', 'すべて'], ['owned', '所持済み'], ['favorite', 'お気に入り']], wardrobeFilter);
    function previewOutfit() {
      scene.replaceChildren();
      const paper = backdrop.value === 'local-image' ? painter.paint(scene, extraAsset(studio, 'background'), '') :
        media.show(scene, backdrop.value || 'official-background-' + (state.mode === 'game' ? 'guild' : 'gym'),
          entry => publicContent(library.entries, entry, state));
      paper?.classList.add('wardrobe-backdrop');
      const style = { view: angle.value, pose: pose.value, expression: expression.value, background: background.value };
      const entry = trying ?? library.entries.find(item => item.id === studio.wardrobe[subject.value] && ownedGarment(item, state));
      const self = subject.value === 'self';
      const combination = garmentImage(entry, style);
      const tailored = self && state.mode === 'game' && !studio.visuals?.variant && approvedGarmentAsset(studio, style.view, entry?.id, style);
      const canLayer = self && combination?.method === 'layer';
      if (canLayer) painter.body(scene, state.mode, style.view, '現在のアバター');
      const image = tailored ? painter.paint(scene, tailored, entry.name) :
        media.show(scene, combination?.asset, item => publicContent(library.entries, item, state));
      if (canLayer) image?.classList.add('wardrobe-layer');
      if (!image && !canLayer && self) painter.body(scene, state.mode, style.view, '現在のアバター');
      previewStatus.textContent = trying ? trying.name + (image ? ' · 試着中' : ' · この条件の画像はありません') :
        '衣装を選ぶと試着できます。背景の変更もここで確認できます。';
    }
    backdrop.addEventListener('change', previewOutfit);
    const list = node('div', undefined, panel);
    list.className = 'wardrobe-items';
    function saveStyle() {
      return commit(draft => Object.assign(draft.style, {
        subject: subject.value, view: angle.value, pose: pose.value, expression: expression.value, background: background.value,
      }), '表示設定を保存しました。');
    }
    button(panel, '表示設定を保存', () => run(saveStyle));
    function draw() {
      media.clear();
      previewOutfit();
      list.replaceChildren();
      const garments = availableGarments(library.entries, state, subject.value, id => characters.some(entry => entry.id === id));
      if (studio.wardrobe[subject.value]) button(list, '衣装を外す', () => run(() => commit(draft => {
        delete draft.wardrobe[subject.value];
        if (subject.value === 'self') draft.style.outfit = null;
      }, '衣装を外しました。')));
      const favorites = commerceOf(state).favorites;
      const filtered = garments.filter(entry => !filter.value || (filter.value === 'owned' ? ownedGarment(entry, state) : favorites.includes(entry.id)));
      if (!filtered.length) node('p', '条件に当てはまる衣装はありません。', list);
      for (const entry of filtered) {
        const card = node('article', undefined, list);
        node('h4', entry.name, card);
        if (entry.data.wardrobe?.category) node('p', entry.data.wardrobe.category, card);
        const rarity = commerceOf(state).acquired[entry.id]?.rarity ?? entry.data.rarity;
        if (rarity) {
          const label = node('small', rarity, card);
          label.className = 'rarity-' + rarity;
        }
        if (entry.data.wardrobe?.source) node('p', entry.data.wardrobe.source, card);
        const style = { view: angle.value, pose: pose.value, expression: expression.value, background: background.value };
        const combination = garmentImage(entry, style);
        const level = Math.max(...Object.values(levelsFor(state, studio.thresholds ?? undefined)));
        const imageForMode = displayedImage(studio, state.mode, style.view, true).asset;
        const exact = state.mode === 'game' && !studio.visuals?.variant && approvedGarmentAsset(studio, style.view, entry.id, style);
        const fitting = !entry.data.wardrobe?.gameBase || exact || homeGarmentImage(entry, style, {
          mode: state.mode, customImage: studio.visuals?.variant === 'official' ? null : homeVariant(studio) || imageForMode, level,
        });
        if (combination) {
          const preview = exact ? painter.paint(card, exact, entry.name) : media.show(card, combination.asset);
          if (preview) preview.loading = 'lazy';
        } else if (exact) painter.paint(card, exact, entry.name);
        else node('p', 'このポーズ・視点の対応画像はありません。', card);
        if (!fitting) node('p', 'プレビューのみ · この身体画像・視点に対応する衣装差分が必要です。', card);
        if (ownedGarment(entry, state)) {
          button(card, '試着する', () => {
            trying = entry;
            previewOutfit();
            preview.scrollIntoView({ block: 'nearest' });
          });
          button(card, favorites.includes(entry.id) ? 'お気に入り解除' : 'お気に入り登録', () => run(async () => {
            if (await savePlayer(draft => {
              const collection = commerce(draft).favorites;
              const index = collection.indexOf(entry.id);
              if (index === -1) collection.push(entry.id);
              else collection.splice(index, 1);
              return true;
            })) render();
          }));
          if (studio.wardrobe[subject.value] === entry.id) node('p', fitting ? '着用中' : '衣装選択済み · ホームには未適用', card);
          else button(card, fitting ? '着用する' : 'プレビュー用に選ぶ', () => run(async () => {
            await commit(draft => dress(draft, entry, getPlayer(), subject.value),
              fitting ? '衣装を変更しました。' : 'プレビュー用の衣装を選択しました。');
            if (fitting) playEffect('outfit');
          }));
          if (!fitting && state.mode === 'game' && entry.data.wardrobe?.gameBase) {
            button(card, '成長画像用の衣装差分を依頼', () => run(() => commit(draft => {
              dress(draft, entry, getPlayer(), 'self');
              Object.assign(draft.style, style);
              const request = generationRequest(draft, getPlayer(), 'game', style.view,
                currentDay(), crypto.randomUUID(), true, timestamp(), entry.name);
              draft.requests.push(request);
              selectedRequest = request.id;
              mode = 'game';
              view = style.view;
              tab = '成長・画像更新';
              tabs.hidden = false;
            }, '差分の依頼を保存しました。画像の取り込みと承認後にホームで使えます。')));
          }
        } else if (entry.data.wardrobe?.price !== undefined) {
          button(card, entry.data.wardrobe.price + ' PTで購入', () => run(async () => {
            if (!await savePlayer(draft => purchaseGarment(entry, draft), { reason: '衣装購入', ref: entry.id })) throw new Error('購入できません。条件とポイントを確認してください。');
            report('衣装を購入しました。');
            render();
          }));
        }
      }
    }
    subject.addEventListener('change', () => { trying = undefined; draw(); });
    filter.addEventListener('change', () => { wardrobeFilter = filter.value; draw(); });
    for (const control of [angle, pose, expression]) control.addEventListener('change', draw);
    draw();
  }

  function settings() {
    node('h3', '固定設定と週間更新', panel);
    const fixed = Object.fromEntries(Object.entries(fixedFields).map(([key, label]) =>
      [key, input(panel, label, studio.fixed[key])]));
    const interval = input(panel, '画像更新間隔（日）', studio.interval, 'number');
    interval.min = '1';
    interval.max = '90';
    const step = input(panel, '同レベル内で必要な進捗差（ポイント）', studio.progressStep ?? 20, 'number');
    step.min = '1';
    step.max = '100';
    const thresholds = input(panel, '成長に必要な累計XP（カンマ区切り）', (studio.thresholds ?? growthThresholds).join(', '));
    button(panel, '固定設定を保存', () => run(() => {
      const values = thresholds.value.split(',').map(value => Number(value.trim()));
      if (!step.checkValidity() || !Number.isInteger(step.valueAsNumber)) throw new Error('進捗差は1〜100の整数を指定してください。');
      if (!validThresholds(values)) throw new Error('0から始まる昇順のXPを設定してください。');
      return commit(draft => {
        draft.thresholds = values;
        draft.interval = Number(interval.value);
        draft.progressStep = step.valueAsNumber;
        draft.fixed = Object.fromEntries(Object.entries(fixed).map(([key, control]) => [key, control.value]));
      }, '固定設定を保存しました。');
    }));
    node('p', BODY_CAPTION, panel);
    const file = filePicker(panel, '非公開の基準画像ファイル');
    button(panel, '基準画像を登録', () => run(async () => {
      const asset = await imageAsset(file.files[0]);
      return commit(draft => {
        const id = crypto.randomUUID();
        draft.assets[id] = asset;
        draft.reference = id;
      }, '基準画像を登録しました。');
    }));
    if (studio.reference) painter.paint(panel, studio.reference, '登録した基準画像');
    node('h3', '非公開の本人アバター', panel);
    if (studio.base) {
      node('p', '基準デザイン版 ' + studio.base.version, panel);
      button(panel, '本人・ゲームをホームに設定', () => run(async () => {
        const saved = await savePlayer(draft => {
          draft.mode = 'game';
          writableSocial(draft).home = 'avatar';
          return true;
        });
        if (!saved) throw new Error('ホームの設定を保存できませんでした。');
        report('ホームの表示を設定しました。');
      }));
    } else {
      const sheet = filePicker(panel, '本人デザイン資料（1280×853）');
      button(panel, '端末内で切り出してパッケージ作成', () => run(async () => {
        report('端末内で素材を切り出しています…');
        const pkg = await buildBasePackage(sheet.files[0]);
        if (disposed) return;
        jsonDownload('fitquest-private-avatar-base.json', pkg);
        report('非公開パッケージを作成しました。保存先のファイルを確認してください。');
      }));
      const pkgFile = input(panel, '非公開アバターパッケージJSON', '', 'file');
      pkgFile.accept = '.json,application/json';
      button(panel, '非公開パッケージを検証・登録', () => run(async () => {
        report('画像と参照を検証中…');
        const pkg = await readBasePackage(pkgFile.files[0]);
        const { width, height } = pkg.assets.front;
        if (disposed || !confirm('3方向の初期画像（' + width + '×' + height + '）と独立した顔素材・マスターを端末に登録しますか？')) return;
        view = 'front';
        return commit(draft => applyBase(draft, pkg, currentDay()), '初期画像を登録しました。過去の画像履歴と進行は維持されています。');
      }));
    }
    {
      const gallery = node('details', undefined, panel);
      node('summary', '顔アイコンと表情', gallery);
      gallery.addEventListener('toggle', () => {
        if (!gallery.open || gallery.querySelector('img')) return;
        const grid = node('div', undefined, gallery);
        grid.className = 'avatar-review';
        const labels = ['顔アイコン', '通常', '笑顔', '驚き', '考え中', '照れ', '意欲'];
        faceKeys.forEach((key, i) => {
          const id = baseAsset(studio, key);
          const item = node('figure', undefined, grid);
          painter.paint(item, id, labels[i], key);
          node('figcaption', labels[i], item);
        });
      });
    }
    assetEditor(panel, studio, run, commit, trackedURL);
    node('h3', '端末バックアップ', panel);
    node('p', '筋トレ・ゲーム内XP・所持衣装は、アプリ設定のプレイヤーバックアップも保存してください。', panel);
    const include = input(panel, '非公開画像もバックアップに含める', '', 'checkbox');
    button(panel, 'アバターバックアップを出力', () => run(async () => {
      if (include.checked && !confirm('身体写真や非公開画像を含むファイルを書き出しますか？')) return;
      jsonDownload('fitquest-avatar-backup.json', await exportStudio(studio, include.checked));
      report('アバターバックアップを出力しました。');
    }));
    const backup = input(panel, 'アバターバックアップJSON', '', 'file');
    backup.accept = '.json,application/json';
    button(panel, 'バックアップを復元', () => run(async () => {
      const next = await importStudio(backup.files[0]);
      if (!confirm('アバターと身体管理の記録をバックアップの内容に置き換えますか？')) return;
      return commit(draft => {
        next.assets = { ...draft.assets, ...next.assets };
        Object.assign(draft, restoreBase(draft, next));
      }, 'アバターバックアップを復元しました。');
    }));
    button(panel, '未参照の画像を削除', () => run(() => {
      if (!confirm('履歴・写真・リクエストから参照されていない画像だけを削除しますか？')) return;
      return commit(clearUnused, '未参照の画像を削除しました。');
    }));
  }

  run(async () => {
    studio = await repo.read();
    view = studio.style.view;
    report(lab ? '検証データはページ移動後に破棄されます。' : directlyOpened ? '' : BODY_CAPTION);
    render();
  });
  return () => { disposed = true; clearEditors(); painter.clear(); media.clear(); };
}
