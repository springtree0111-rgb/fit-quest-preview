export function registerOffline(status, getState) {
  if (!('serviceWorker' in navigator)) {
    status.textContent = 'このブラウザではオフライン起動を準備できません。';
    return;
  }
  navigator.serviceWorker.register(new URL('../sw.js', import.meta.url))
    .then(registration => {
      const refresh = () => {
        status.replaceChildren();
        const waiting = registration.waiting;
        if (!waiting) {
          status.textContent = navigator.serviceWorker.controller ? 'オフライン起動の準備済み' : 'オフライン用データを準備中';
          return;
        }
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = 'アプリ更新を適用';
        button.onclick = () => {
          if (getState()?.session) {
            status.textContent = '筋トレ終了後に更新してください。';
            setTimeout(refresh, 3500);
            return;
          }
          button.disabled = true;
          navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
          waiting.postMessage('activate-preview-update');
        };
        status.append(button);
      };
      navigator.serviceWorker.addEventListener('controllerchange', refresh);
      registration.addEventListener('updatefound', () => registration.installing?.addEventListener('statechange', () => setTimeout(refresh, 0)));
      refresh();
    }).catch(() => { status.textContent = 'オフライン用データの準備に失敗しました。接続後に再読み込みしてください。'; });
}
