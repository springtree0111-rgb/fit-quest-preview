import { battlePace, playEffect, sceneReveal } from './experience.mjs';
import { avatarSprites } from './avatar-sprites.mjs';
import { commerceOf } from './commerce-state.mjs';
import { publicContent } from './social-view.mjs';
import { dayStart } from './game-clock.mjs';
import { choose, input } from './body-view.mjs';
import { button, createMedia, node } from './content-view.mjs';
import { progressOf } from './conditions.mjs';
import { mountNovel } from './novel.mjs';
import { canMeet, discoverCharacterContent, scenarioAvailable, selectSocialDialogue } from './social.mjs';
import { newPerson, socialOf, writableSocial } from './social-state.mjs';
import { areaBlock, areaPresentation, claimAdventure, companions, dateAt, discoverAreas, drawReward, freezePrize,
  equipGear, gearAllowed, randomAt, resolveAdventure, startAdventure, statsFor } from './rpg-adventure.mjs';
import { claimQuest, planRest, questCheck, questPeriod, questProgress, sealQuests } from './rpg-quests.mjs';
import { adventureModes } from './rpg-schema.mjs';
import { getKey, rpgOf, writableRpg } from './rpg-state.mjs';
import { isEnabled, rarities, rulesFor, slots, statKeys } from './rpg-stats.mjs';

const tabs = ['探索', '装備・持ち物', 'クエスト', '冒険履歴'];
const find = (entries, id, type) => entries.find(entry => entry.id === id && (!type || entry.type === type) && isEnabled(entry));

export function mountGuild(host, library, player, save, studio, lab, initialTab = tabs[0]) {
  let entries = lab ? structuredClone(library.entries) : library.entries;
  let tab = initialTab;
  let areaId;
  let detail;
  let recent;
  let shownRun;
  let finishedScene;
  let busy = false;
  let disposed = false;
  let simNow = Date.now();
  let seed = 0;
  let forced;
  let timer;
  let cleanupNovel;
  const avatar = avatarSprites(() => studio);
  const media = createMedia(library);
  const root = node('section', undefined, host);
  root.className = 'guild';
  node('h2', lab ? 'RPG検証' : '冒険者ギルド', root);
  const status = node('p', lab ? '検証中の変更はページを離れると消えます。' : '', root);
  status.setAttribute('role', 'status');
  const panel = node('div', undefined, root);
  const now = () => lab ? simNow : Date.now();
  const currentDay = () => dateAt(now());
  const allowedArt = entry => entry.type === 'character' || entry.data.art ?
    publicContent(entries, entry, player()) : allowedMedia(entry);
  const allowedMedia = entry => !socialOf(player()).privacy && entry.data.scope !== 'local' &&
    (entry.visibility === 'public' || progressOf(player()).unlocked.includes(entry.id));
  const state = () => rpgOf(player(), rulesFor(entries));

  async function run(change, success, failure = '現在は実行できません。', detail) {
    if (busy || disposed) return;
    busy = true;
    panel.inert = true;
    try {
      const ok = await save(draft => {
        if (!change(draft)) return false;
        sealQuests(entries, draft, currentDay(), studio, now());
        return true;
      }, detail);
      if (!disposed && ok) {
        render();
        status.textContent = success;
        if (detail?.reason === '冒険報酬') playEffect('reward');
        if (detail?.reason === 'クエスト報酬') playEffect('quest');
      } else if (!disposed) status.textContent = failure;
    } catch (error) {
      if (!disposed) status.textContent = error.message || failure;
    } finally {
      busy = false;
      panel.inert = false;
    }
  }
  const changeTab = name => { tab = name; areaId = undefined; detail = undefined; render(); };
  function render() {
    if (disposed) return;
    clearInterval(timer);
    cleanupNovel?.();
    cleanupNovel = undefined;
    media.clear();
    avatar.clear();
    panel.replaceChildren();
    const profile = player();
    const overview = statsFor(entries, profile, currentDay());
    const rpg = state();
    if (lab) labControls(rpg);
    const banner = node('header', undefined, panel);
    banner.className = 'guild-banner';
    const rank = ['見習い', '青銅', '銀', '金'][Math.min(3, Math.floor(Object.values(rpg.clears).reduce((a, b) => a + b, 0) / 3))];
    const summary = node('div', undefined, banner);
    node('p', '冒険者ランク ' + rank + ' · ' + profile.pt + ' PT', summary);
    node('p', '総合戦力 ' + overview.power.toFixed(1) + ' · ' +
      statKeys.map(key => key + ' ' + overview.stats[key]).join(' / '), summary);
    node('p', '装備 ' + (overview.gear.map(item => item.name).join('、') || 'なし'), summary);
    if (!socialOf(profile).privacy) {
      const partner = find(entries, progressOf(profile).partner, 'character');
      if (partner && canMeet(entries, partner, profile)) node('p', '選択中のパートナー ' + partner.name, summary);
      avatar.body(banner, profile.mode, studio?.style.view ?? 'front', '自分のアバター');
    }
    const toggles = node('div', undefined, panel);
    toggles.className = 'guild-tabs';
    for (const name of tabs) button(toggles, name, () => changeTab(name)).setAttribute('aria-pressed', String(tab === name));
    if (tab === 'クエスト') drawQuests(rpg);
    else if (tab === '装備・持ち物') drawGear(rpg, overview);
    else if (tab === '冒険履歴') drawHistory(rpg);
    else drawExplore(rpg, overview);
  }

  function drawExplore(rpg, overview) {
    if (rpg.active) return active(rpg.active);
    const last = rpg.history.find(row => row.id === recent);
    if (last) drawResult(panel, last);
    if (rpg.history.some(row => row.won && !row.claimed && row.id !== recent)) {
      button(panel, '未受領の冒険報酬を見る', () => changeTab('冒険履歴'));
    }
    if (areaId) return areaDetails(find(entries, areaId, 'area'), overview);
    node('h3', '冒険先', panel);
    button(panel, '新しいエリアを探す', () => run(draft => discoverAreas(entries, draft, currentDay()), '探索先を確認しました。', '新しいエリアはありません。'));
    const grid = node('div', undefined, panel);
    grid.className = 'area-grid';
    for (const area of entries.filter(entry => entry.type === 'area')) {
      const visibility = areaPresentation(area, entries, player(), currentDay());
      if (visibility === 'hidden') continue;
      if (visibility !== 'full') {
        const article = node('article', undefined, grid);
        article.className = 'area-card area-locked';
        node('p', visibility === 'hint' ? area.hint || '未解放のエリア' : '未発見のエリア', article);
        continue;
      }
      const card = node('article', undefined, grid);
      card.className = 'area-card';
      const thumbnail = media.show(card, area.data.background, allowedMedia);
      if (thumbnail) thumbnail.loading = 'lazy';
      node('h4', area.name, card);
      node('p', adventureModes[area.data.mode] + ' · 推奨戦力 ' + area.data.recommended, card);
      const cleared = getKey(rpg.clears, area.id, 0);
      node('small', [cleared ? 'クリア済み' : '未クリア', area.data.duration ? area.data.duration + '秒' : '即時',
        area.data.boss && cleared ? 'ボス挑戦可' : ''].filter(Boolean).join(' · '), card);
      if (area.data.base?.pt) node('small', '基本報酬 ' + area.data.base.pt + ' PT', card);
      button(card, '詳細', () => { areaId = area.id; render(); });
    }
  }

  function areaDetails(area, overview) {
    button(panel, '冒険先一覧に戻る', () => { areaId = undefined; render(); });
    if (!area || areaPresentation(area, entries, player(), currentDay()) !== 'full') return;
    node('h3', area.name, panel);
    media.show(panel, area.data.background, allowedMedia);
    node('p', area.data.description ?? '', panel);
    const duration = area.data.duration ? area.data.duration + '秒' : 'すぐに結果判定';
    node('p', adventureModes[area.data.mode] + ' · ' + duration + ' · 難易度 ' + area.data.difficulty, panel);
    if (area.data.recommendedStats) node('p', '推奨 ' + Object.entries(area.data.recommendedStats).map(([key, value]) => key + ' ' + value).join(' · '), panel);
    const options = companions(entries, player(), area, currentDay()).map(job => {
      const member = find(entries, job.data.character, 'character');
      return [member.id, member.name + ' · ' + job.name + '（' + job.data.speciality + '）'];
    });
    const partner = progressOf(player()).partner;
    const select = choose(panel, '冒険の同行者', [['', '1人で冒険'], ...options], options.some(([key]) => key === partner) ? partner : '');
    const formation = node('div', undefined, panel);
    formation.className = 'party-lineup';
    function showParty() {
      formation.replaceChildren();
      if (socialOf(player()).privacy) return;
      const self = node('figure', undefined, formation);
      avatar.body(self, player().mode, studio?.style.view ?? 'front', '編成中の主人公');
      node('figcaption', '自分 · 戦力 ' + overview.power.toFixed(1), self);
      const member = find(entries, select.value, 'character');
      if (member && canMeet(entries, member, player())) {
        const ally = node('figure', undefined, formation);
        media.character(ally, member.id, player(), 'battle', allowedArt);
        node('figcaption', select.selectedOptions[0].textContent, ally);
      }
    }
    showParty();
    const boss = area.data.boss && state().clears[area.id] && choose(panel, '探索の種類',
      [['normal', '通常探索'], ['boss', 'ボスに挑戦']], 'normal');
    const available = entries.filter(entry => entry.type === 'item' && entry.data.supply && isEnabled(entry) &&
      getKey(state().inventory, entry.id, 0) > 0);
    const supply = available.length && choose(panel, '出発時に使う補給品', [['', '使わない'], ...available.map(entry =>
      [entry.id, `${entry.name} × ${state().inventory[entry.id]}`])], '');
    const error = node('p', '', panel);
    const start = button(panel, 'この探索を開始', () => run(draft => {
      try { return startAdventure(entries, draft, area.id, select.value || null, now(), lab ? seed : undefined, undefined,
        { boss: boss?.value === 'boss', supply: supply?.value || undefined }); }
      catch (cause) { error.textContent = cause.message; return false; }
    }, '冒険を開始しました。'));
    function check() {
      error.textContent = areaBlock(entries, area, player(), select.value || null, currentDay(), overview);
      start.disabled = Boolean(error.textContent);
    }
    select.addEventListener('change', () => { check(); showParty(); });
    check();
  }

  function drawBattleStage(parent, runState) {
    const stage = node('div', undefined, parent);
    stage.className = 'rpg-encounter';
    media.show(stage, runState.background, allowedMedia)?.classList.add('battle-background');
    media.show(stage, runState.enemyAsset, allowedMedia)?.classList.add('battle-enemy');
    const privateMode = socialOf(player()).privacy;
    if (!privateMode) {
      avatar.body(stage, player().mode, studio?.style.view ?? 'front', '自分の戦闘アバター')?.classList.add('battle-avatar');
      const artwork = runState.companion && media.character(stage, runState.companion, player(), 'battle',
        allowedArt, [], {}, runState.portrait);
      if (!artwork) media.show(stage, runState.portrait, allowedMedia)?.classList.add('battle-companion');
      else artwork.element.classList.add('battle-companion');
    }
    if (!stage.children.length) stage.hidden = true;
    return stage;
  }

  function active(runState) {
    const privateMode = socialOf(player()).privacy;
    node('h3', '進行中 · ' + runState.name, panel);
    const stage = drawBattleStage(panel, runState);
    if (shownRun !== runState.id) {
      shownRun = runState.id;
      if (!stage.hidden && !commerceOf(player()).settings.simple) sceneReveal(stage, 'quiet', undefined, battlePace());
      playEffect(runState.logs.some(line => line.skill && (!line.private || !privateMode)) ? 'skill' : 'encounter');
    }
    const time = node('p', undefined, panel);
    const progress = node('progress', undefined, panel);
    progress.className = 'battle-progress';
    progress.setAttribute('aria-label', '探索の時間進捗');
    progress.max = Math.max(1, runState.ready - runState.started);
    const action = (label, choice) => button(panel, label, () => run(draft => {
      const ok = resolveAdventure(draft, runState.id, choice, now(), lab ? forced : undefined);
      if (ok) {
        const result = draft.rpg.history.at(-1);
        const reaction = runState.companion && selectSocialDialogue(entries, draft, runState.companion,
          [result.won ? 'expeditionWin' : 'expeditionReturn'], () => randomAt(runState.seed, 72));
        if (reaction) result.logs.push({ text: reaction.data.text, private: true });
        recent = runState.id;
        finishedScene = { runState, played: false };
        areaId = undefined;
      }
      return ok;
    }, '探索結果を確定しました。'));
    const buttons = runState.choices.length ? runState.choices.map(item =>
      action(privateMode && item.private ? '出来事への対応' : item.name, item.id)) : [action('結果を確定', null)];
    if (runState.event && (!privateMode || !runState.event.private)) node('p', runState.event.name, panel);
    const chronicle = node('div', undefined, panel);
    chronicle.className = 'expedition-chronicle';
    node('h4', '探索の記録', chronicle);
    for (const line of runState.logs) {
      if (line.private && privateMode) continue;
      const skill = line.skill && find(entries, line.skill, 'skill');
      if (skill) node('strong', skill.name, chronicle);
      node('p', line.text, chronicle);
    }
    function tick() {
      const remaining = Math.max(0, Math.ceil((runState.ready - now()) / 1000));
      progress.value = Math.min(progress.max, Math.max(0, progress.max - (runState.ready - now())));
      time.textContent = remaining ? 'あと ' + remaining + ' 秒' : '結果を確定できます。';
      for (const control of buttons) control.disabled = remaining > 0;
    }
    timer = setInterval(tick, 300);
    tick();
  }

  function drawPrize(parent, prize, preview = false) {
    node('p', prize.pt + ' PT' + (prize.xp && !socialOf(player()).privacy ? ' · 同行時の絆EXP ' + prize.xp : ''), parent);
    for (const item of prize.items) {
      if (socialOf(player()).privacy && (item.character || ['scenario', 'illustration'].includes(item.type))) continue;
      if (preview) {
        const definition = find(entries, item.id);
        if (!definition || areaPresentation(definition, entries, player(), currentDay()) !== 'full' ||
            (definition.data.character && !publicContent(entries, definition, player()))) {
          node('p', '未公開の報酬', parent);
          continue;
        }
      }
      node('p', item.name, parent);
    }
  }
  function drawResult(parent, result) {
    const section = node('article', undefined, parent);
    section.className = 'reward-card expedition-result';
    section.dataset.outcome = result.won ? 'win' : 'retreat';
    const heading = node('h4', result.name + ' · ' + (result.won ? 'クリア' : '安全に撤退'), section);
    if (finishedScene?.runState.id === result.id && !finishedScene.played) {
      finishedScene.played = true;
      heading.tabIndex = -1;
      queueMicrotask(() => {
        if (!section.isConnected) return;
        heading.focus({ preventScroll: true });
        section.scrollIntoView({ block: 'nearest' });
      });
      const stage = drawBattleStage(section, finishedScene.runState);
      stage.dataset.outcome = section.dataset.outcome;
      if (!stage.hidden) {
        const banner = node('p', result.won ? '勝利' : '安全に撤退', stage);
        banner.className = 'result-banner';
      }
      if (!stage.hidden && !commerceOf(player()).settings.simple) sceneReveal(stage, result.won ? 'reward' : 'quiet', undefined, battlePace());
      if (result.won) playEffect('victory');
    }
    const log = node('details', undefined, section);
    node('summary', '戦闘・探索ログ', log);
    for (const line of result.logs) {
      if (line.private && socialOf(player()).privacy) continue;
      node('p', line.text, log);
      const art = line.skill && entries.find(item => item.type === 'media' && item.data.character === result.companion &&
        item.data.art?.role === 'skill' && item.data.art.context === 'support');
      if (art) media.show(log, art.id, allowedArt);
    }
    if (!result.won) return;
    const firstBoss = result.first && result.boss;
    if (firstBoss || rarities.indexOf(result.rarity) >= rarities.indexOf('SR')) {
      const highlight = node('p', firstBoss ? 'ボス初討伐' : result.rarity + ' 報酬獲得', section);
      highlight.className = 'expedition-highlight';
    }
    if (result.companion && !socialOf(player()).privacy) {
      let artwork;
      const toggle = button(section, '勝利のイラストを見る', () => {
        if (artwork) {
          artwork.element.remove();
          artwork = undefined;
          toggle.textContent = '勝利のイラストを見る';
        } else {
          artwork = media.character(section, result.companion, player(), 'victory', allowedArt);
          if (artwork) toggle.textContent = 'イラストを閉じる';
          else toggle.hidden = true;
        }
      });
    }
    if (result.rarity) node('p', '追加報酬 ' + result.rarity, section);
    const loot = node('div', undefined, section);
    loot.className = 'expedition-prize';
    drawPrize(loot, result.prize);
    if (result.first && !firstBoss) node('p', 'エリア初回達成', loot);
    if (!result.claimed) button(section, '冒険報酬を受け取る', () =>
      run(draft => {
        if (!claimAdventure(draft, result.id, currentDay())) return false;
        if (result.companion) discoverCharacterContent(entries, draft, result.companion);
        return true;
      }, '冒険報酬を受け取りました。', undefined, { reason: '冒険報酬', ref: result.id }));
    else {
      node('p', '受領済み', section);
      if (!socialOf(player()).privacy) for (const item of result.prize.items.filter(item => item.type === 'scenario')) {
        const story = find(entries, item.id, 'scenario');
        if (!story || !progressOf(player()).unlocked.includes(story.id) || !scenarioAvailable(story, player())) continue;
        button(section, '冒険シナリオを読む', () => {
          panel.replaceChildren();
          cleanupNovel = mountNovel(panel, library, story, player, save, allowedMedia, () => render());
        });
      }
    }
  }

  function drawHistory(rpg) {
    node('h3', '冒険履歴', panel);
    node('p', '旧版のクリア累計 ' + rpg.legacyClears + '回', panel);
    const rows = [...rpg.history].reverse();
    const retained = [...rows.filter(row => row.won && !row.claimed), ...rows.filter(row => !row.won || row.claimed).slice(0, 30)];
    for (const result of retained) drawResult(panel, result);
    if (rows.length > retained.length) node('p', '受領済み・撤退の直近30件を表示しています。', panel);
  }

  function drawGear(rpg, overview) {
    node('h3', 'RPG装備', panel);
    for (const [slot, label] of Object.entries(slots)) {
      const area = node('article', undefined, panel);
      const equipped = overview.gear.find(entry => entry.data.slot === slot);
      node('h4', label + ' · ' + (equipped?.name ?? 'なし'), area);
      if (equipped) button(area, '外す', () => run(draft => equipGear(entries, draft, null, slot), '装備を外しました。'));
      for (const entry of entries.filter(entry => entry.type === 'gear' && isEnabled(entry) && entry.data.slot === slot &&
        getKey(rpg.inventory, entry.id, 0))) {
        node('p', entry.data.rarity + ' · ' + entry.name + ' · ' +
          Object.entries(entry.data.stats).map(([key, value]) => key + ' ' + value).join(' · '), area);
        media.show(area, entry.data.asset, allowedMedia);
        if (equipped?.id !== entry.id && gearAllowed(entry, player(), currentDay())) {
          const candidate = structuredClone(player());
          if (equipGear(entries, candidate, entry.id, slot)) {
            const after = statsFor(entries, candidate, currentDay());
            const differences = statKeys.filter(key => overview.stats[key] !== after.stats[key]).map(key =>
              key + ' ' + overview.stats[key] + ' → ' + after.stats[key]);
            node('small', differences.join(' · ') || '能力値の変化なし', area);
          }
          button(area, entry.name + 'を装備', () => run(draft => equipGear(entries, draft, entry.id), '装備を変更しました。'));
        }
      }
    }
    node('h3', 'アイテム・称号', panel);
    for (const [id, quantity] of Object.entries(rpg.inventory)) {
      const entry = find(entries, id);
      if (!entry || !quantity || !['item', 'title'].includes(entry.type)) continue;
      node('p', entry.name + ' × ' + quantity, panel);
      media.show(panel, entry.data.asset, allowedMedia);
    }
  }

  function drawQuests(rpg) {
    node('h3', 'クエスト', panel);
    for (const [key, earned] of Object.entries(rpg.quests).reverse()) {
      if (earned.claimed || (earned.private && socialOf(player()).privacy)) continue;
      const area = node('article', undefined, panel);
      area.className = 'quest-card quest-complete';
      node('h4', earned.name + ' · 達成済み', area);
      drawPrize(area, earned.prize);
      button(area, 'クエスト報酬を受け取る', () => run(draft => claimQuest(draft, key, currentDay()), 'クエスト報酬を受け取りました。', undefined, { reason: 'クエスト報酬', ref: key }));
    }
    for (const quest of entries.filter(entry => entry.type === 'quest' && entry.data.quest && isEnabled(entry))) {
      const config = quest.data.quest;
      const period = questPeriod(config, currentDay());
      if (!period || areaPresentation(quest, entries, player(), currentDay()) !== 'full') continue;
      const owner = config.character && find(entries, config.character, 'character');
      if (config.character && (!owner || !canMeet(entries, owner, player()) || socialOf(player()).privacy)) continue;
      const holder = getKey(rpg.quests, quest.id + ':' + period, null);
      if (holder && !holder.claimed) continue;
      const area = node('article', undefined, panel);
      area.className = 'quest-card';
      node('h4', quest.name, area);
      const paces = { permanent: '恒常', daily: '日次', weekly: '週次', monthly: '月次', long: '長期目標',
        first: '初回限定', seasonal: '期間限定', character: 'キャラクター専用' };
      node('p', paces[config.pace] + ' · ' + (holder?.claimed ? '受領済み' : questCheck(entries, quest, player(), currentDay(), studio) ? '達成可能' : '進行中'), area);
      button(area, 'クエスト詳細', () => { detail = detail === quest.id ? undefined : quest.id; render(); });
      const { completed, total } = questProgress(entries, quest, player(), currentDay(), studio);
      const meter = node('progress', undefined, area);
      meter.max = total;
      meter.value = completed;
      meter.setAttribute('aria-label', quest.name + 'の達成条件');
      node('small', '達成条件 ' + completed + ' / ' + total, area);
      if (detail === quest.id) {
        if (quest.data.description) node('p', quest.data.description, area);
        node('h5', '獲得予定報酬', area);
        drawPrize(area, freezePrize(config.prize, entries), true);
      }
    }
    const plan = node('article', undefined, panel);
    node('h3', '自分の運動・休養計画', plan);
    const week = input(plan, '週の筋トレ日数目標', rpg.plan.week, 'number');
    const long = input(plan, '長期の筋トレ回数目標', rpg.plan.long, 'number');
    button(plan, '目標を保存', () => run(draft => {
      const a = Number(week.value);
      const b = Number(long.value);
      if (!Number.isInteger(a) || a < 0 || a > 7 || !Number.isInteger(b) || b < 1 || b > 365) return false;
      Object.assign(writableRpg(draft, rulesFor(entries)).plan, { week: a, long: b });
      return true;
    }, '自分の目標を保存しました。'));
    const rest = input(plan, '休養日', currentDay(), 'date');
    button(plan, '休養日を予定に追加', () => run(draft => planRest(draft, entries, rest.value, false, currentDay()), '休養日を予定に追加しました。'));
    button(plan, '予定した休養を記録', () => run(draft => planRest(draft, entries, rest.value, true, currentDay()), '休養の自己申告を記録しました。'));
    if (rpg.plan.rest.length) node('p', '予定 ' + rpg.plan.rest.slice(-7).join('、'), plan);
  }

  function labControls(rpg) {
    const area = node('details', undefined, panel);
    area.open = true;
    node('summary', '検証条件を設定', area);
    const value = input(area, '全能力の元ポイント', '400', 'number');
    button(area, '検証能力を設定', () => run(draft => {
      const amount = Number(value.value);
      if (!Number.isSafeInteger(amount) || amount < 0) return false;
      const points = writableRpg(draft, rulesFor(entries)).points;
      for (const key of statKeys) points[key] = amount;
      return true;
    }, '検証能力を設定しました。'));
    const roll = input(area, '乱数シード', seed, 'number');
    roll.addEventListener('change', () => { seed = Number(roll.value) >>> 0; });
    const victory = choose(area, '戦闘結果の検証', [['', '通常'], ['win', '勝利'], ['lose', '撤退']], forced ?? '');
    victory.addEventListener('change', () => { forced = victory.value; });
    button(area, '1分進める', () => { simNow += 60000; render(); });
    button(area, '1日進める', () => { simNow += 86400000; render(); });
    const desired = input(area, '検証日', currentDay(), 'date');
    desired.addEventListener('change', () => {
      if (!desired.value) return;
      simNow = dayStart(desired.value);
      render();
    });
    const gear = choose(area, '検証で取得する装備', entries.filter(item => item.type === 'gear').map(item => [item.id, item.name]));
    // 既定値が空の場合は、一番上を選択する。
    if (!gear.value) gear.selectedIndex = 0;
    button(area, '検証装備を取得', () => run(draft => {
      writableRpg(draft, rulesFor(entries)).inventory[gear.value] = 1;
      return true;
    }, '検証装備を取得しました。'));
    button(area, '全エリア・同行者を検証用に解放', () => run(draft => {
      for (const item of entries) {
        if (item.type === 'area') { delete item.unlock; delete item.reveal; item.visibility = 'public'; }
        if (item.type === 'character') writableSocial(draft).people[item.id] = { ...newPerson(), met: true };
      }
      const data = writableRpg(draft, rulesFor(entries));
      data.found = entries.filter(item => item.type === 'area').map(item => item.id);
      return true;
    }, '検証用に解放しました。'));
    const selectedArea = choose(area, '調整する検証エリア', entries.filter(item => item.type === 'area').map(item => [item.id, item.name]), areaId);
    if (!selectedArea.value) selectedArea.selectedIndex = 0;
    const difficulty = input(area, '検証難易度', '1', 'number');
    button(area, '検証難易度を設定', () => {
      const number = Number(difficulty.value);
      if (number < 0.2 || number > 5 || !Number.isFinite(number)) return;
      find(entries, selectedArea.value).data.difficulty = number;
      status.textContent = '次の探索から難易度を変更します。';
    });
    const forcedEvent = choose(area, '確定させる検証イベント', [['', '通常'], ...entries.filter(item => item.type === 'rpgEvent').map(item => [item.id, item.name])], '');
    button(area, '検証イベントを設定', () => {
      const target = find(entries, selectedArea.value);
      target.data.events = forcedEvent.value ? [forcedEvent.value] : library.entries.find(item => item.id === target.id).data.events;
      if (forcedEvent.value) find(entries, forcedEvent.value).data.chance = 1;
      status.textContent = '次の探索のイベントを設定しました。';
    });
    const rarity = choose(area, '検証で確定するレアリティ', [['', '通常'], ...rarities.map(key => [key, key])], '');
    button(area, '検証レアリティを設定', () => {
      const entry = find(entries, selectedArea.value);
      const base = library.entries.find(item => item.id === entry.data.drops);
      const target = find(entries, entry.data.drops);
      if (!target) return;
      const rows = base.data.rows.filter(row => !rarity.value || row.rarity === rarity.value);
      if (!rows.length) { status.textContent = 'このテーブルに指定レアリティはありません。'; return; }
      target.data.rows = rows;
      target.data.minimum = rarity.value || base.data.minimum;
      target.data.pity = rarity.value ? undefined : base.data.pity;
      status.textContent = '次の探索分を設定しました。';
    });
    button(area, '抽選分布を1000回確認', () => {
      const table = find(entries, find(entries, selectedArea.value)?.data.drops);
      if (!table) return;
      const counts = Object.fromEntries(rarities.map(key => [key, 0]));
      for (let i = 0; i < 1000; i++) counts[drawReward(table.data, randomAt(seed + i, 4), 0).rarity]++;
      status.textContent = rarities.map(key => key + ' ' + counts[key] + '件').join(' · ');
    });
    const target = choose(area, '達成する検証クエスト', entries.filter(item => item.type === 'quest' && item.data.quest)
      .map(item => [item.id, item.name]));
    target.selectedIndex = 0;
    button(area, '検証クエストを達成', () => run(draft => {
      const quest = find(entries, target.value);
      quest.data.quest.goal = { op: 'all', conditions: [] };
      return sealQuests(entries, draft, currentDay(), studio, now());
    }, '検証クエストを達成しました。'));
  }

  render();
  return () => {
    disposed = true;
    clearInterval(timer);
    avatar.clear();
    cleanupNovel?.();
    media.clear();
  };
}
