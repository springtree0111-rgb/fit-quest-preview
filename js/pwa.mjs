const preference = 'fitquest-preview:app-update';

export function registerOffline(status, getState) {
  const workers = navigator.serviceWorker;
  let registration;
  let panel;
  let message = '';
  let runningBuild;
  let checking = false;
  let applyRequested = false;
  let applying = false;
  let checked;
  try { checked = JSON.parse(localStorage.getItem(preference) ?? 'null'); } catch {}
  const version = document.getElementById('app-release').textContent;

  function updatePanel() {
    if (!panel?.isConnected) return;
    const rows = [
      ['現在のバージョン', version],
      ['最新公開バージョン', checked?.version ?? '未確認'],
      ['現在のビルド識別子', runningBuild ?? '確認中'],
      ['更新', registration?.waiting ? '適用できます' : registration?.installing ? 'ダウンロード中' :
        checked && runningBuild ? checked.build === runningBuild ? '最新版です' : '更新があります' : '未確認'],
      ['オフライン準備', workers?.controller ? '準備済み' : '未準備'],
      ['最終更新確認', checked?.at ? new Date(checked.at).toLocaleString('ja-JP') : '未確認'],
    ];
    const list = panel.querySelector('#app-update-info');
    list.replaceChildren(...rows.flatMap(([label, value]) => {
      const term = document.createElement('dt');
      const detail = document.createElement('dd');
      term.textContent = label;
      detail.textContent = value;
      return [term, detail];
    }));
    panel.querySelector('#app-update-message').textContent = message;
    panel.querySelector('#app-update-check').disabled = checking || applying;
  }

  function applyUpdate(event) {
    const waiting = registration?.waiting;
    if (!waiting || applying) return;
    applyRequested = false;
    if (getState()?.session) {
      message = '筋トレ終了後に更新してください。';
      status.textContent = message;
      updatePanel();
      setTimeout(refresh, 3500);
      return;
    }
    applying = true;
    if (event?.currentTarget) event.currentTarget.disabled = true;
    workers.addEventListener('controllerchange', () => location.reload(), { once: true });
    waiting.postMessage('activate-preview-update');
  }

  function refresh() {
    status.replaceChildren();
    if (!registration?.waiting) {
      status.textContent = workers?.controller ? 'オフライン起動の準備済み' : 'オフライン用データを準備中';
    } else {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'アプリ更新を適用';
      button.onclick = applyUpdate;
      status.append(button);
    }
    if (workers?.controller && !runningBuild) {
      const channel = new MessageChannel();
      const timer = setTimeout(() => channel.port1.close(), 2500);
      channel.port1.onmessage = event => {
        clearTimeout(timer);
        channel.port1.close();
        runningBuild = event.data;
        updatePanel();
      };
      workers.controller.postMessage('get-preview-build', [channel.port2]);
    }
    if (applyRequested && registration?.waiting && !checking) applyUpdate();
    updatePanel();
  }

  async function check() {
    if (checking) return;
    checking = true;
    message = '確認中…';
    updatePanel();
    try {
      if (!navigator.onLine) throw new Error('offline');
      const url = new URL('../app-release.json', import.meta.url);
      url.searchParams.set('check', Date.now());
      const response = await fetch(url, { cache: 'no-store' });
      if (!response.ok) throw new Error('Could not check app release');
      const latest = await response.json();
      if (!/^v[\w .-]{1,40}$/.test(latest.version) || !/^[a-f0-9]{20}$/.test(latest.build)) throw new Error('Release data invalid');
      checked = { version: latest.version, build: latest.build, at: Date.now() };
      try { localStorage.setItem(preference, JSON.stringify(checked)); } catch {}
      await registration?.update();
      const newer = registration?.waiting || registration?.installing || runningBuild && checked.build !== runningBuild;
      if (newer && getState()?.session) message = '筋トレ終了後に更新してください。';
      else if (newer) {
        applyRequested = Boolean(registration?.installing || registration?.waiting);
        message = applyRequested ? '更新を準備しています。' : '更新の準備ができませんでした。時間をおいて再確認してください。';
      } else message = '最新版です。';
    } catch {
      message = navigator.onLine ? '最新版の確認・準備に失敗しました。接続を確認して再試行してください。' :
        'オフラインです。接続後に最新版を確認してください。';
    } finally {
      checking = false;
      refresh();
    }
  }

  if (!workers) {
    status.textContent = 'このブラウザではオフライン起動を準備できません。';
  } else {
    workers.register(new URL('../sw.js', import.meta.url))
      .then(value => {
        registration = value;
        workers.addEventListener('controllerchange', () => { runningBuild = undefined; refresh(); });
        registration.addEventListener('updatefound', () => {
          registration.installing?.addEventListener('statechange', () => setTimeout(refresh, 0));
        });
        refresh();
      }).catch(() => { status.textContent = 'オフライン用データの準備に失敗しました。接続後に再読み込みしてください。'; });
  }

  return host => {
    panel = host;
    host.querySelector('#app-update-check').onclick = check;
    updatePanel();
  };
}
