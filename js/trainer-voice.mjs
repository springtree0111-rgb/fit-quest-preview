import { voiceTimings } from './voice-timings.mjs';

const settingsKey = 'fitquest-preview:trainer-voice';
const maleNames = /^(?:Microsoft )?(?:Ichiro|Keita|Otoya|Hattori)(?:\b|$)/i;
// One silent 8-bit PCM sample primes the same media element during an explicit timer action.
const silentPrimer = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQEAAACAAA==';

export function maleJapaneseVoices(voices) {
  return voices.filter(voice => voice.localService && /^ja(?:-|_|$)/i.test(voice.lang) && maleNames.test(voice.name));
}

export function createTrainerVoice(onStatus = () => {}) {
  const speech = window.speechSynthesis;
  const media = typeof window.Audio === 'function' ? new Audio() : null;
  const prepared = new Map();
  const pendingPacks = new Map();
  let choice;
  try { choice = localStorage.getItem(settingsKey); } catch {}
  choice ||= 'trainer';
  let volume = 1;
  let briefing = 'first';
  let previousChoice = choice === 'off' ? 'trainer' : choice;
  try {
    const settings = JSON.parse(localStorage.getItem(settingsKey + ':settings') ?? '{}');
    if (Number.isFinite(settings.volume) && settings.volume >= 0 && settings.volume <= 1) volume = settings.volume;
    if (['first', 'always', 'never'].includes(settings.briefing)) briefing = settings.briefing;
    if (typeof settings.previous === 'string' && settings.previous !== 'off') previousChoice = settings.previous;
  } catch {}
  let active;
  let primed = false;
  let serial = 0;
  let voiceListListener;
  let held = false;
  let continueMedia;

  function saveSettings() {
    try { localStorage.setItem(settingsKey + ':settings', JSON.stringify({ volume, briefing, previous: previousChoice })); } catch {}
  }

  function hold() {
    held = true;
    if (choice.startsWith('local:')) speech?.pause?.();
    if (active) media?.pause();
  }

  function resume() {
    held = false;
    if (choice.startsWith('local:')) speech?.resume?.();
    continueMedia?.();
  }

  function prepare(pack) {
    if (!media || choice !== 'trainer') return Promise.resolve(null);
    if (prepared.has(pack)) return Promise.resolve(prepared.get(pack));
    if (!pendingPacks.has(pack)) {
      const path = new URL('../content/voice/rc21-' + pack + '.mp3', import.meta.url);
      pendingPacks.set(pack, (async () => {
        try {
          let response = await fetch(path).catch(() => null);
          if (!response?.ok) response = await window.caches?.match(path.href);
          if (!response?.ok) return null;
          const blob = new Blob([await response.arrayBuffer()], { type: 'audio/mpeg' });
          const url = URL.createObjectURL(blob);
          prepared.set(pack, url);
          return url;
        } catch {
          return null;
        } finally {
          pendingPacks.delete(pack);
        }
      })());
    }
    return pendingPacks.get(pack);
  }

  async function unlock() {
    if (!media || choice !== 'trainer' || primed || active || media.src === silentPrimer) return;
    media.src = silentPrimer;
    try {
      await media.play();
      primed = true;
    } finally {
      if (media.src === silentPrimer) {
        media.pause();
        media.removeAttribute('src');
        media.load();
      }
    }
  }

  function stop() {
    serial++;
    held = false;
    continueMedia = undefined;
    active?.();
    active = undefined;
    if (choice.startsWith('local:')) speech?.cancel();
  }

  function setMode(value) {
    stop();
    choice = value;
    if (value !== 'off') previousChoice = value;
    try { localStorage.setItem(settingsKey, value); } catch {}
    saveSettings();
    void prepare('trainer');
  }

  function play(pack, key, text, rate, finish) {
    stop();
    const ticket = serial;
    function done(error) {
      if (ticket !== serial) return;
      if (error) onStatus('音声を再生できません。画面の案内をご利用ください。');
      finish?.();
    }
    if (choice === 'off') { done(); return; }
    if (choice.startsWith('local:')) {
      const voice = maleJapaneseVoices(speech?.getVoices() ?? []).find(item => item.voiceURI === choice.slice(6));
      if (!voice || !window.SpeechSynthesisUtterance) { done(true); return; }
      const utterance = new SpeechSynthesisUtterance(text);
      Object.assign(utterance, { lang: voice.lang, voice, rate, volume });
      utterance.onend = () => done();
      utterance.onerror = () => done(true);
      speech.speak(utterance);
      return;
    }
    const segment = voiceTimings[pack]?.[key];
    if (!media || !segment) { done(true); return; }
    const [start, duration] = segment;
    const end = start + duration;
    let startup;
    let interval;

    function cleanup() {
      clearTimeout(startup);
      clearInterval(interval);
      media.ontimeupdate = media.onended = media.onerror = null;
      media.pause();
      active = undefined;
      continueMedia = undefined;
    }
    function endPlayback(error = false) {
      if (ticket !== serial) return;
      cleanup();
      done(error);
      if (ticket === serial) serial++;
    }
    function checkPosition() {
      if (!media.seeking && media.currentTime >= end - 0.02) endPlayback();
    }

    function begin(url) {
      if (ticket !== serial) return;
      if (!url) { endPlayback(true); return; }
      try {
        if (media.src !== url) media.src = url;
        media.dataset.voicePack = pack;
        media.volume = volume;
        media.playbackRate = rate;
        media.currentTime = start;
        media.ontimeupdate = checkPosition;
        media.onended = () => endPlayback();
        media.onerror = () => endPlayback(true);
        continueMedia = () => {
          if (ticket !== serial || held) return;
          media.play().then(() => {
            if (ticket !== serial) return;
            primed = true;
            clearTimeout(startup);
            clearInterval(interval);
            interval = setInterval(checkPosition, 35);
            if (held) media.pause();
          }).catch(error => { if (!held && error.name !== 'AbortError') endPlayback(true); });
        };
        if (held) clearTimeout(startup);
        continueMedia();
      } catch {
        endPlayback(true);
      }
    }

    const url = prepared.get(pack);
    const priming = url ? null : unlock().catch(() => {});
    active = cleanup;
    startup = setTimeout(() => endPlayback(true), 4500);
    if (url) begin(url);
    else Promise.all([prepare(pack), priming]).then(([url]) => begin(url));
  }

  function mount(host) {
    if (voiceListListener) speech?.removeEventListener('voiceschanged', voiceListListener);
    const settings = host.querySelector('#trainer-voice');
    const level = host.querySelector('#voice-volume');
    const prep = host.querySelector('#voice-briefing');
    level.value = Math.round(volume * 100);
    prep.value = briefing;
    level.oninput = () => {
      volume = Number(level.value) / 100;
      if (media) media.volume = volume;
      saveSettings();
    };
    prep.onchange = () => { briefing = prep.value; saveSettings(); };
    const status = host.querySelector('#voice-choices-status');
    const fill = () => {
      if (!host.isConnected) {
        speech?.removeEventListener('voiceschanged', fill);
        return;
      }
      const voices = maleJapaneseVoices(speech?.getVoices() ?? []);
      const choices = [['trainer', '同梱の男性音声（標準）'], ['off', 'オフ（画面表示のみ）'],
        ...voices.map(voice => ['local:' + voice.voiceURI, voice.name + '（端末の男性音声）'])];
      if (!choices.some(([id]) => id === choice)) choices.push([choice, '選択した端末音声は利用できません']);
      settings.replaceChildren(...choices.map(([id, name]) => new Option(name, id)));
      settings.value = choice;
      status.textContent = voices.length ? '端末の男性音声も試聴できます。' :
        'このブラウザでは対応する端末男性音声が見つかりません。同梱音声を選ぶとオフラインでも聞けます。';
    };
    fill();
    voiceListListener = fill;
    speech?.addEventListener('voiceschanged', fill);
    settings.onchange = () => setMode(settings.value);
  }

  return { mount, play, prepare, stop, unlock, hold, resume, briefing: () => briefing,
    mode: () => choice, toggle: () => setMode(choice === 'off' ? previousChoice : 'off') };
}
