import { motionAllowed, playEffect } from './experience.mjs';
import { field, node, button, options, createMedia, jsonDownload } from './content-view.mjs';
import { commerce, commerceOf, transact, validBirthday } from './commerce-state.mjs';
import { meets } from './conditions.mjs';
import { scenarioAvailable } from './social.mjs';
import { DAY_MS, GAME_ZONE, dayStart, gameDay } from './game-clock.mjs';
import { applyPrize, equipGear, freezePrize, openChests, ownsPrize } from './rpg-adventure.mjs';
import { categories, awardTypes } from './operations-schema.mjs';
import { bulletinDetails, bulletins, buyOffer, claimStage, collectOffers, enterFestival, festivalPhase, festivalWindow, lookup, offerBlock, sealFestivals, visibility } from './operations.mjs';
import { claimQuest } from './rpg-quests.mjs';
import { getKey } from './rpg-state.mjs';
import { rarities, rulesFor } from './rpg-stats.mjs';
import { mountNovel } from './novel.mjs';
import { decode } from './storage.mjs';
import { parsePackage, planImport } from './content-schema.mjs';
import { socialOf } from './social-state.mjs';

const panels = ['宝箱', 'ショップ', '交換所', 'イベント', '所持品', 'お知らせ', 'PT履歴', '表示設定'];
const pairs = values => values.map(v => [v, v]);
const dateLabel = value => new Intl.DateTimeFormat('ja-JP', { timeZone: GAME_ZONE, dateStyle: 'medium', timeStyle: 'short' }).format(value);

export function dashboard(host, entries, player) {
  const data = commerceOf(player);
  host.hidden = !data.settings.dashboard;
  host.replaceChildren();
  if (host.hidden) return;
  const counts = [
    ['boxes', data.chests.filter(row => row.opened === null).length, '未開封の宝箱'],
    ['news', bulletins(entries, player).filter(row => !data.read.includes(row.id)).length, '未読のお知らせ'],
    ['events', entries.filter(row => row.type === 'festival' && visibility(entries, row, player) === 'full' && festivalPhase(row, player) === 'active').length, '開催中のイベント'],
    ['quests', Object.values(player.rpg?.quests ?? {}).filter(row => !row.claimed && (!socialOf(player).privacy || !row.private)).length, 'クエスト報酬'],
  ].filter(([key, n]) => n && data.settings.dashboardParts?.[key] !== false).slice(0, 3);
  const open = node('button', counts.length ? counts.map(([, n, label]) => label + ' ' + n).join(' ・ ') : 'ショップ・宝箱・イベント', host);
  open.type = 'button';
  open.dataset.action = 'go';
  open.dataset.id = '運営メニュー';
}

export function mountOperations(host, entries, player, save, lab, initialPanel) {
  let panel = panels.includes(initialPanel) ? initialPanel : '宝箱';
  let filters = {};
  let preview = null;
  let feedback = '';
  let nowOverride;
  let packageBase;
  let closed = false;
  let busy = false;
  let cleanupNovel;
  let opened = [];
  let skip = false;
  let ledgerLimit = 40;
  let confirm = null;
  const now = () => nowOverride ?? Date.now();
  const media = createMedia({ entries });
  const acquisition = (data, id) => getKey(data.acquired, id, null);
  const safeMedia = item => item.data.scope !== 'local' && visibility(entries, item, player(), now()) === 'full';

  async function perform(change, detail) {
    if (closed || busy) return;
    busy = true;
    const stamp = now();
    try {
      const saved = await save(draft => {
        if (!change(draft, stamp)) return false;
        if (lab) sealFestivals(entries, draft, stamp);
        return true;
      }, detail);
      if (saved && detail?.reason === '宝箱開封') playEffect('chest');
      feedback = saved ? '保存しました。' : '変更は保存されませんでした。';
    } catch (error) {
      feedback = error.message;
    } finally {
      busy = false;
      if (!closed) render();
    }
  }

  function select(parent, key, label, values) {
    const input = field(parent, label, 'select');
    options(input, [['', 'すべて'], ...values]);
    input.value = filters[key] ?? '';
    input.addEventListener('change', () => { filters[key] = input.value; render(); });
  }

  function listPanel(body, state, data) {
    const offers = panel === 'ショップ' || panel === '交換所';
    const stars = entry => entry.data.rarity ?? 'N';
    const matching = offers ? collectOffers(entries, state, now()).filter(entry => (entry.data.channel ?? 'shop') ===
      (panel === 'ショップ' ? 'shop' : 'exchange')) :
      entries.filter(entry => awardTypes.includes(entry.type) && entry.type !== 'chest' && entry.type !== 'reward' &&
        entry.data.scope !== 'local' && !entry.data.linkedOnly && visibility(entries, entry, state, now()) !== 'hidden');
    const full = matching.filter(entry => visibility(entries, entry, state, now()) === 'full' &&
      (!offers || visibility(entries, lookup(entries, entry.data.product), state, now()) === 'full'));
    const target = entry => offers ? lookup(entries, entry.data.product) : entry;
    const owner = entry => entry.data.character ?? target(entry)?.data.character ?? target(entry)?.data.wardrobe?.character;
    const category = entry => offers ? entry.data.category : TYPES_FOR_ITEMS[entry.type] ?? 'その他';
    const bar = node('div', undefined, body);
    bar.className = 'ops-filters';
    select(bar, 'category', 'カテゴリ', pairs(categories));
    const people = [...new Set(full.map(owner).filter(Boolean))];
    if (people.length) select(bar, 'character', 'キャラクター', people.map(id => [id, lookup(entries, id)?.name ?? '交流済み']));
    select(bar, 'rarity', 'レアリティ', pairs(rarities));
    select(bar, 'owned', '所持状態', [['yes', '所持済み'], ['no', '未所持']]);
    select(bar, 'favorite', 'お気に入り', [['yes', '登録済み']]);
    if (!offers) {
      const known = full.map(target);
      node('p', '公開済みの所持品 ' + known.filter(item => ownsPrize(state, item.id, item.type)).length + ' / ' + known.length, body);
      select(bar, 'event', 'イベント', [...new Set(full.map(entry => acquisition(data, entry.id)?.event).filter(Boolean))]
        .flatMap(id => { const row = lookup(entries, id); return visibility(entries, row, state, now()) === 'full' ? [[id, row.name]] : []; }));
      select(bar, 'day', '取得日', [...new Set(full.flatMap(entry => acquisition(data, entry.id) ? [gameDay(acquisition(data, entry.id).at)] : []))].sort().reverse().map(day => [day, day]));
    }
    select(bar, 'sort', '並べ替え', offers ? [['price', '価格が低い順'], ['new', '新着順']] : [['new', '取得が新しい順']]);
    const rows = full.filter(entry => {
      const values = { category: category(entry), character: owner(entry), rarity: stars(entry),
        owned: ownsPrize(state, target(entry).id, target(entry).type) ? 'yes' : 'no', favorite: data.favorites.includes(entry.id) ? 'yes' : 'no',
        event: acquisition(data, entry.id)?.event, day: acquisition(data, entry.id) && gameDay(acquisition(data, entry.id).at) };
      return Object.entries(filters).every(([key, value]) => key === 'sort' || !value || values[key] === value);
    });
    if (filters.sort === 'price') rows.sort((a, b) => a.data.price - b.data.price);
    if (filters.sort === 'new') rows.sort((a, b) => offers ?
      Date.parse(b.data.releaseAt ?? b.data.startAt ?? '2000-01-01') - Date.parse(a.data.releaseAt ?? a.data.startAt ?? '2000-01-01') :
      (acquisition(data, b.id)?.at ?? 0) - (acquisition(data, a.id)?.at ?? 0));
    if (offers) node('p', '所持PT ' + state.pt + ' PT', body).className = 'shop-balance';
    const shelf = node('div', undefined, body);
    shelf.className = 'shop-shelf';
    if (!rows.length) node('p', '表示できる項目がありません。', shelf);
    for (const entry of rows) {
      const item = target(entry);
      const card = node('article', undefined, shelf);
      card.className = 'ops-card rarity-' + stars(entry);
      const image = entry.data.asset ?? item.data.asset ?? item.data.wardrobe?.images?.find(row => row.view === 'front')?.asset;
      const thumbnail = !socialOf(state).privacy && media.show(card, image, safeMedia);
      if (thumbnail) { thumbnail.loading = 'lazy'; thumbnail.classList.add('shop-thumb'); }
      node('h3', entry.name, card);
      const isOwned = ownsPrize(state, item.id, item.type);
      const reason = offers ? offerBlock(entries, state, entry, now()) : '';
      node('p', [stars(entry), category(entry), offers ? entry.data.price + ' PT' : '', isOwned ? '所持済み' : '',
        entry.data.festival ? 'イベント商品' : '', offers && !reason ? '入手可能' : ''].filter(Boolean).join(' ・ '), card);
      if (acquisition(data, item.id)) node('small', '取得 ' + dateLabel(acquisition(data, item.id).at), card);
      button(card, preview === entry.id ? 'プレビューを閉じる' : 'プレビュー', () => {
        preview = preview === entry.id ? null : entry.id; confirm = null; render();
      });
      button(card, data.favorites.includes(entry.id) ? 'お気に入り解除' : 'お気に入り登録', () => perform(draft => {
        const favorites = commerce(draft).favorites;
        if (favorites.includes(entry.id)) favorites.splice(favorites.indexOf(entry.id), 1);
        else favorites.push(entry.id);
        return true;
      }));
      if (preview !== entry.id) {
        if (reason && !isOwned) node('small', reason, card);
        continue;
      }
      if (entry.data.description || item.data.description) node('p', entry.data.description ?? item.data.description, card);
      if (thumbnail) thumbnail.classList.add('shop-thumb-expanded');
      else if (!media.show(card, image, safeMedia)) node('p', 'この商品の素材は表示できません。', card);
      if (!offers) {
        const origin = lookup(entries, acquisition(data, item.id)?.event);
        const sources = collectOffers(entries, state, now()).filter(offer => offer.data.product === item.id &&
          visibility(entries, offer, state, now()) === 'full');
        if (visibility(entries, origin, state, now()) === 'full') node('p', '入手元 · ' + origin.name, card);
        else if (sources.length) node('p', '入手方法 · ' + sources.map(offer => offer.data.channel === 'exchange' ? '交換所' : 'ショップ').join(' / '), card);
        else if (item.data.wardrobe?.price !== undefined) node('p', '入手方法 · アバター設定', card);
      }
      if (offers) {
        if (reason) node('p', reason, card);
        else if (confirm === entry.id) {
          node('p', entry.data.price + ' PTを使用します。', card);
          button(card, '確定する', () => { confirm = null; void perform((draft, at) => buyOffer(entries, draft, entry.id, at)); });
          button(card, 'キャンセル', () => { confirm = null; render(); });
        } else button(card, panel === '交換所' ? '交換確認' : '購入確認', () => { confirm = entry.id; render(); });
      }
      if (isOwned && item.type === 'gear') button(card, '装備する', () => perform(draft => equipGear(entries, draft, item.id, item.data.slot)));
      if (isOwned && item.type === 'theme') button(card, '適用する', () => perform(draft => {
        commerce(draft).settings.theme = item.data.palette; return true;
      }));
      if (isOwned && item.type === 'outfit') {
        const dress = node('button', 'アバター設定で着用する', card);
        dress.dataset.action = 'go'; dress.dataset.id = '身体とアバター';
      }
      if (isOwned && item.type === 'scenario' && scenarioAvailable(item, state) &&
          meets(item.data.scenes[0].unlock, state, item.id)) button(card, 'シナリオを読む', () => {
        cleanupNovel?.();
        cleanupNovel = mountNovel(host, { entries }, item, player, save, safeMedia, render);
      });
    }
    if (!Object.values(filters).some(Boolean)) for (const item of matching.filter(entry => !full.includes(entry))) {
      const level = visibility(entries, item, state, now());
      const hint = level === 'hint' ? item.hint : undefined;
      node('p', hint || '詳細未公開', body);
    }
  }

  function chestPanel(body, state, data) {
    const pending = data.chests.filter(row => row.opened === null);
    const open = ids => perform((draft, at) => {
      const before = draft.pt;
      const result = openChests(draft, ids, at, rulesFor(entries));
      if (!result.length) return false;
      opened = result.map(row => row.id);
      skip = false;
      transact(draft, before, '宝箱開封', ids.length === 1 ? ids[0] : '一括開封', at);
      return true;
    }, { reason: '宝箱開封' });
    if (!pending.length) node('p', '未開封の宝箱はありません。', body);
    if (pending.length > 1) button(body, 'すべて開封', () => open(pending.map(row => row.id)));
    const history = data.chests.filter(row => row.opened !== null);
    if (history.length) {
      const archive = node('details', undefined, body);
      node('summary', '開封履歴', archive);
      for (const row of [...history].reverse()) {
        const definition = lookup(entries, row.definition);
        node('p', dateLabel(row.opened) + ' ・ ' +
          (visibility(entries, definition, state, now()) === 'full' ? row.name : '獲得済み宝箱'), archive);
      }
    }
    for (const row of pending) {
      const card = node('article', undefined, body); card.className = 'ops-card';
      const def = lookup(entries, row.definition);
      node('h3', visibility(entries, def, state, now()) === 'full' ? def.name : '獲得済み宝箱', card);
      if (visibility(entries, def, state, now()) === 'full') media.show(card, row.effects.asset, safeMedia);
      card.classList.add('chest-card');
      button(card, '宝箱を開く', () => open([row.id]));
    }
    const results = data.chests.filter(row => opened.includes(row.id) && row.opened !== null);
    if (!results.length) return;
    const canReveal = !skip && !data.settings.simple && motionAllowed() && results.some(row => row.effects.effect === 'glow');
    if (canReveal) button(body, '演出をスキップ', () => { skip = true; render(); });
    for (const row of results) {
      const card = node('article', undefined, body);
      card.className = 'ops-card ops-result rarity-' + row.rarity +
        (canReveal && row.effects.effect === 'glow' ? ' ops-reveal' : '');
      node('h3', row.rarity + ' ・ 獲得報酬', card);
      if (!socialOf(state).privacy) {
        const image = media.show(card, row.effects.asset, safeMedia);
        if (image) image.classList.add('chest-result-art');
      }
      if (socialOf(state).privacy) node('p', '内容はプライバシーモード解除後に表示できます。', card);
      else for (const result of row.result) {
        const definition = lookup(entries, result.id);
        const allowed = !result.id || visibility(entries, definition, state, now()) === 'full';
        node('p', (allowed ? result.label : '報酬') + ' ・ ' + (result.duplicate ? '重複' : '新規獲得'), card);
        if (allowed && !result.duplicate && ['outfit', 'illustration'].includes(definition?.type)) {
          const art = media.show(card, definition.data.asset ?? definition.data.wardrobe?.images?.find(item => item.view === 'front')?.asset, safeMedia);
          if (art) {
            art.classList.add('chest-prize-art');
            if (art.tagName === 'IMG') button(card, '獲得画像を拡大', () => {
              const viewer = node('dialog', undefined, card);
              viewer.className = 'prize-viewer';
              viewer.setAttribute('aria-label', '獲得画像');
              button(viewer, '閉じる', () => viewer.close()).focus();
              const enlarged = art.cloneNode();
              viewer.append(enlarged);
              viewer.addEventListener('close', () => viewer.remove(), { once: true });
              viewer.showModal();
            });
          }
          const link = node('button', definition.type === 'outfit' ? '試着・装備を見る' : '思い出・ギャラリーへ', card);
          link.type = 'button';
          if (definition.type === 'outfit') link.dataset.action = 'openWardrobe';
          else { link.dataset.action = 'go'; link.dataset.id = 'コレクション'; }
        }
      }
      if (!skip && !data.settings.simple && !socialOf(state).privacy && data.settings.sound) {
        const refs = [row.effects.sound, row.effects.bgm].filter(Boolean);
        if (refs.length) button(card, '開封音を再生', () => {
          for (const id of refs) media.show(card, id, safeMedia)?.play().catch(() => {});
        });
      }
    }
  }

  function eventPanel(body, state, data) {
    if (!socialOf(state).privacy && entries.some(event => event.type === 'festival' && event.data.birthday)) {
      const settings = node('details', undefined, body);
      node('summary', '誕生日イベントの設定', settings);
      const input = field(settings, '月日（MM-DD）');
      input.value = data.settings.birthday ?? '';
      input.placeholder = '04-15';
      input.autocomplete = 'off';
      input.maxLength = 5;
      button(settings, '月日を保存', () => perform(draft => {
        if (!input.value) delete commerce(draft).settings.birthday;
        else if (validBirthday(input.value)) commerce(draft).settings.birthday = input.value;
        else throw new Error('月日を MM-DD の形式で入力してください。');
        return true;
      }));
    }
    const compatible = entries.filter(entry => entry.type === 'festival' && visibility(entries, entry, state, now()) !== 'hidden');
    if (!compatible.length) node('p', '公開中のイベントはありません。', body);
    const labels = { active: '開催中', upcoming: '開催予定', ended: '開催終了', permanent: '恒常公開' };
    for (const group of Object.keys(labels)) {
      const candidates = compatible.filter(event => festivalPhase(event, state, now()) === group);
      if (!candidates.length) continue;
      node('h3', labels[group], body);
      for (const event of candidates) {
        const card = node('article', undefined, body); card.className = 'ops-card';
        if (visibility(entries, event, state, now()) !== 'full') {
          node('p', visibility(entries, event, state, now()) === 'hint' && event.hint || '詳細未公開のイベント', card);
          continue;
        }
        const d = event.data;
        node('h4', event.name + (d.original ? ' ・ 復刻' : ''), card);
        const window = festivalWindow(event, now(), state);
        const stopping = getKey(data.events, event.id, null)?.until ?? Date.parse(window.endAt);
        node('p', (d.world === 'real' ? '現実世界' : 'ファンタジー世界') + ' ・ ' +
          (group === 'active' && stopping > now() ? '残り約 ' + Math.ceil((stopping - now()) / DAY_MS) + ' 日' : dateLabel(Date.parse(window.startAt))), card);
        button(card, preview === event.id ? '詳細を閉じる' : 'イベント詳細', () => { preview = preview === event.id ? null : event.id; render(); });
        if (preview !== event.id) continue;
        if (d.description && !socialOf(state).privacy) node('p', d.description, card);
        media.show(card, d.background ?? d.asset, safeMedia);
        if (d.bgm && data.settings.sound && !socialOf(state).privacy) media.show(card, d.bgm, safeMedia);
        for (const id of d.links ?? []) {
          const linked = lookup(entries, id);
          if (visibility(entries, linked, state, now()) !== 'full') continue;
          node('p', linked.name, card);
          if (linked.type === 'scenario' && ownsPrize(state, linked.id, linked.type) &&
              scenarioAvailable(linked, state) && meets(linked.data.scenes[0].unlock, state, linked.id)) {
            button(card, 'シナリオを読む', () => {
              cleanupNovel?.();
              cleanupNovel = mountNovel(host, { entries }, linked, player, save, safeMedia, render);
            });
          }
          if (linked.type === 'quest') {
            const claims = Object.entries(state.rpg?.quests ?? {}).filter(([, receipt]) => receipt.id === linked.id && !receipt.claimed);
            for (const [key] of claims) button(card, 'クエスト報酬を受け取る', () =>
              perform((draft, at) => claimQuest(draft, key, gameDay(at)), { reason: 'クエスト報酬', ref: linked.id }));
          }
          if (linked.type === 'illustration' && ownsPrize(state, linked.id, linked.type)) media.show(card, linked.id, safeMedia);
        }
        if (collectOffers(entries, state, now()).some(offer => offer.data.festival === event.id)) button(card, 'イベントの販売・交換を見る', () => {
          panel = group === 'active' ? 'ショップ' : '交換所'; filters = {}; preview = null; render();
        });
        const progress = getKey(data.events, event.id, null);
        if (!progress && ['active', 'permanent'].includes(group)) button(card, '参加する', () => perform((draft, at) => enterFestival(entries, draft, event.id, at)));
        if (group === 'ended' && d.afterPolicy === 'ticket') button(card, '復刻アイテムを使う', () => perform((draft, at) => enterFestival(entries, draft, event.id, at, true)));
        for (const [id, stage] of Object.entries(progress?.stages ?? {})) {
          node('p', socialOf(state).privacy ? 'イベント報酬' : stage.name, card);
          if (stage.claimed === null) button(card, 'イベント報酬を受け取る', () => perform((draft, at) => claimStage(entries, draft, event.id, id, at)));
          else node('small', '受領済み', card);
        }
      }
    }
  }

  function render() {
    if (closed) return;
    cleanupNovel?.(); cleanupNovel = undefined;
    media.clear();
    host.replaceChildren();
    const state = player();
    const data = commerceOf(state);
    host.dataset.theme = data.settings.theme;
    node('h2', lab ? '運営検証' : '収集とイベント', host);
    if (lab) {
      node('p', 'この画面の操作はページを離れると消去されます。', host);
      const day = field(host, '日本時間の検証日'); day.type = 'date'; day.value = gameDay(now());
      day.onchange = () => { if (day.value) { nowOverride = dayStart(day.value); render(); } };
      const time = field(host, '日本時間の時刻'); time.type = 'time'; time.step = 1;
      time.value = new Date(now() + 9 * 3600000).toISOString().slice(11, 19);
      time.onchange = () => { if (time.value) { const [h, m, s = 0] = time.value.split(':').map(Number);
        nowOverride = dayStart(day.value) + (h * 3600 + m * 60 + s) * 1000; render(); } };
      button(host, '検証用PTを加算', () => perform((draft, at) => {
        const before = draft.pt; draft.pt += 2000; transact(draft, before, '検証用PT', '', at); return true;
      }));
      const box = field(host, '取得する宝箱', 'select');
      options(box, entries.filter(row => row.type === 'chest' && visibility(entries, row, state, now()) === 'full').map(row => [row.id, row.name]));
      const rarity = field(host, '検証用レアリティ', 'select'); options(rarity, [['', '通常抽選'], ...pairs(rarities)]);
      button(host, '検証用宝箱を取得', () => perform((draft, at) => {
        const prize = freezePrize({ items: [box.value] }, entries, 0, at);
        if (!prize.items.length) return false;
        if (rarity.value) {
          prize.items[0].table.rows = prize.items[0].table.rows.filter(row => row.rarity === rarity.value);
          prize.items[0].table.minimum = rarity.value;
          prize.items[0].table.pity = undefined;
        }
        return Boolean(applyPrize(draft, prize, gameDay(at), { now: at }).length);
      }));
      button(host, '検証用バックアップ出力', () => jsonDownload('fitquest-ops-lab.json', state));
      const restore = field(host, '検証用バックアップ復元'); restore.type = 'file'; restore.accept = '.json';
      restore.onchange = async () => {
        try {
          const restored = decode(await restore.files[0].text());
          if (!restored) throw new Error('バックアップを読み込めません。');
          if (window.confirm('検証データを復元しますか？')) await perform(draft => {
            for (const key of Object.keys(draft)) delete draft[key];
            Object.assign(draft, restored); return true;
          });
        } catch (error) { feedback = error.message; render(); }
      };
      const update = field(host, '検証用パッケージを確認'); update.type = 'file'; update.accept = '.json';
      update.onchange = async () => {
        try {
          const pkg = parsePackage(await update.files[0].text());
          if (!packageBase) throw new Error('この検証では管理画面から更新計画を確認してください。');
          const plan = planImport(packageBase, pkg);
          if (window.confirm('検証用ライブラリに取り込みますか？')) packageBase = plan.next;
          feedback = '追加 ' + plan.added + ' 件、更新 ' + plan.updated + ' 件';
        } catch (error) { feedback = error.message; }
        render();
      };
    }
    const controls = node('div', undefined, host); controls.className = 'ops-tabs';
    for (const name of panels) {
      const control = button(controls, name, () => { panel = name; preview = null; confirm = null; filters = {}; render(); });
      control.setAttribute('aria-pressed', String(panel === name));
    }
    const status = node('p', feedback, host); status.setAttribute('role', 'status');
    const body = node('div', undefined, host);
    node('h3', panel, body);
    if (panel === '宝箱') chestPanel(body, state, data);
    else if (panel === 'イベント') eventPanel(body, state, data);
    else if (['ショップ', '交換所', '所持品'].includes(panel)) listPanel(body, state, data);
    else if (panel === 'PT履歴') {
      node('p', '残高 ' + state.pt + ' PT', body);
      if (!data.ledger.length) node('p', '記録された取引はありません。', body);
      for (const row of data.ledger.slice(-ledgerLimit).reverse()) node('p', [dateLabel(row.at), row.reason, (row.delta > 0 ? '+' : '') +
        row.delta + ' PT', '残高 ' + row.balance + ' PT'].join(' ・ '), body);
      if (data.ledger.length > ledgerLimit) button(body, 'さらに取引を表示', () => { ledgerLimit += 40; render(); });
    } else if (panel === 'お知らせ') {
      for (const row of bulletins(entries, state, now())) {
        const card = node('article', undefined, body); card.className = 'ops-card';
        const full = bulletinDetails(entries, row, state, now());
        node('h4', full && !row.data.summaryOnly ? row.name :
          visibility(entries, row, state, now()) === 'hint' && row.hint || '更新のお知らせ', card);
        if (full && !row.data.summaryOnly && !socialOf(state).privacy) {
          node('p', row.data.text, card);
          media.show(card, row.data.asset, safeMedia);
        }
        if (!data.read.includes(row.id)) button(card, '既読にする', () => perform(draft => {
          const ids = commerce(draft).read;
          if (ids.includes(row.id)) return false;
          ids.push(row.id); return true;
        }));
      }
    } else {
      for (const [key, label] of [['sound', '開封音'], ['simple', '演出の簡略化'], ['dashboard', 'ホームの運営情報']]) {
        const input = field(body, label); input.type = 'checkbox'; input.checked = data.settings[key];
        input.onchange = () => perform(draft => { commerce(draft).settings[key] = input.checked; return true; });
      }
      for (const [key, label] of [['boxes', '宝箱'], ['news', 'お知らせ'], ['events', 'イベント'], ['quests', 'クエスト報酬']]) {
        const input = field(body, 'ホームに表示：' + label);
        input.type = 'checkbox';
        input.checked = data.settings.dashboardParts?.[key] !== false;
        input.onchange = () => perform(draft => {
          const parts = commerce(draft).settings.dashboardParts ??= {};
          parts[key] = input.checked;
          return true;
        });
      }
      button(body, '標準テーマに戻す', () => perform(draft => { commerce(draft).settings.theme = 'standard'; return true; }));
    }
  }

  return Object.assign(() => { closed = true; cleanupNovel?.(); media.clear(); }, {
    start(library) { packageBase = library; render(); },
  });
}

const TYPES_FOR_ITEMS = {
  outfit: '衣装', accessory: '衣装', gear: '装備', item: 'アイテム',
  background: '演出素材', media: '演出素材', pose: '演出素材', expression: '演出素材',
  scenario: 'シナリオ',
};
