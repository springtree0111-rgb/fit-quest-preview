import { voiceTimings } from './voice-timings.mjs';
import { guideVoiceTimings } from './guide-voice-timings.mjs';

const trainerURL = new URL('../content/voice/rc21-trainer.mp3', import.meta.url).href;
const guideClip = (pack, key) => new URL('../content/voice/' + pack + '-' + key + '.wav', import.meta.url).href;
const settingsKey = 'fitquest-preview:trainer-voice';
const maleNames = /^(?:Microsoft )?(?:Ichiro|Keita|Otoya|Hattori)(?:\b|$)/i;
// One silent 8-bit PCM sample primes the same media element during an explicit timer action.
const silentPrimer = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQEAAACAAA==';

export function maleJapaneseVoices(voices) {
  return voices.filter(voice => voice.localService && /^ja(?:-|_|$)/i.test(voice.lang) && maleNames.test(voice.name));
}

export function createTrainerVoice(onStatus = () => {}, onPlayback = () => {}, onInterrupt = () => {}) {
  const speech = window.speechSynthesis;
  const AudioContext = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  const media = typeof window.Audio === 'function' ? new Audio() : null;
  let choice;
  try { choice = localStorage.getItem(settingsKey); } catch {}
  choice ||= 'trainer';
  let volume = 1;
  let briefing = 'always';
  let preparationSeconds = 5;
  let restSeconds = 90;
  let storedSettings = {};
  let previousChoice = choice === 'off' ? 'trainer' : choice;
  try {
    const settings = JSON.parse(localStorage.getItem(settingsKey + ':settings') ?? '{}') ?? {};
    storedSettings = settings;
    if (Number.isFinite(settings.volume) && settings.volume >= 0 && settings.volume <= 1) volume = settings.volume;
    if (settings.briefing === 'never' || (settings.briefing === 'first' && settings.briefingVersion === 1)) briefing = settings.briefing;
    if (Number.isInteger(settings.preparationSeconds) && settings.preparationSeconds >= 0 && settings.preparationSeconds <= 30) preparationSeconds = settings.preparationSeconds;
    if (Number.isInteger(settings.restSeconds) && settings.restSeconds >= 15 && settings.restSeconds <= 600) restSeconds = settings.restSeconds;
    if (typeof settings.previous === 'string' && settings.previous !== 'off') previousChoice = settings.previous;
  } catch {}
  let audio;
  let cueBuffer;
  let loadingCues;
  const guideBuffers = new Map();
  const guideMedia = new Map();
  const guideLoads = new Set();
  let tones = false;
  try { tones = localStorage.getItem(settingsKey + ':tones') === 'true'; } catch {}
  let active;
  let primed = false;
  let serial = 0;
  let voiceListListener;
  let held = false;
  let continueMedia;

  function saveSettings() {
    try { localStorage.setItem(settingsKey + ':settings', JSON.stringify({ ...storedSettings, volume, briefing, briefingVersion: 1,
      preparationSeconds, restSeconds, previous: previousChoice })); } catch {}
  }

  // The previous default was saved even when only the volume or voice changed.
  if (storedSettings.briefing === 'first' && storedSettings.briefingVersion !== 1) saveSettings();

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
    onPlayback();
    if (choice.startsWith('local:')) speech?.cancel();
  }

  function setMode(value) {
    stop();
    choice = value;
    if (value !== 'off') previousChoice = value;
    try { localStorage.setItem(settingsKey, value); } catch {}
    saveSettings();
  }

  function loadGuideClip(pack, key) {
    const url = guideClip(pack, key);
    if (!guideMedia.has(url)) {
      const pending = fetch(url).then(response => {
        if (!response.ok) throw new Error('Guide audio fetch failed');
        return response.blob();
      }).then(blob => {
        const clip = { blob, url: URL.createObjectURL(blob) };
        guideMedia.set(url, clip);
        return clip;
      }).catch(() => { guideMedia.delete(url); });
      guideMedia.set(url, pending);
    }
    return guideMedia.get(url);
  }

  function preloadGuide(pack) {
    if (choice !== 'trainer' || !guideVoiceTimings[pack]) return;
    for (const key of Object.keys(guideVoiceTimings[pack])) loadGuideClip(pack, key);
  }

  function prepareCues(pack) {
    preloadGuide(pack);
    if (choice !== 'trainer' && !tones) return;
    if (!AudioContext) return;
    try {
      if (!audio) {
        audio = new AudioContext();
        audio.addEventListener('statechange', () => {
          if (audio.state === 'interrupted') onInterrupt();
        });
      }
      if (audio.state !== 'running') audio.resume().catch(() => {});
      if (choice === 'trainer' && guideVoiceTimings[pack]) {
        for (const key of Object.keys(guideVoiceTimings[pack])) {
          if (key === 'preparation' || key === 'finish') continue;
          const url = guideClip(pack, key);
          if (guideBuffers.has(url) || guideLoads.has(url)) continue;
          guideLoads.add(url);
          Promise.resolve(loadGuideClip(pack, key)).then(clip => clip.blob.arrayBuffer())
            .then(bytes => audio.decodeAudioData(bytes)).then(decoded => guideBuffers.set(url, decoded))
            .catch(() => {}).finally(() => guideLoads.delete(url));
        }
      } else if (choice === 'trainer' && !cueBuffer && !loadingCues) {
        loadingCues = fetch(trainerURL).then(response => {
          if (!response.ok) throw new Error('Audio fetch failed');
          return response.arrayBuffer();
        }).then(bytes => audio.decodeAudioData(bytes)).then(decoded => { cueBuffer = decoded; })
          .catch(() => {}).finally(() => { loadingCues = undefined; });
      }
    } catch { /* The media element is also available for clip playback. */ }
  }

  function cue(key, text, rate, remaining, pack = 'trainer') {
    if (remaining < 120) return;
    if (choice === 'off' && (!tones || audio?.state !== 'running')) return;
    const dedicated = guideVoiceTimings[pack]?.[key];
    const buffer = dedicated ? guideBuffers.get(guideClip(pack, key)) : cueBuffer;
    if (choice !== 'off' && (choice !== 'trainer' || !buffer || audio?.state !== 'running')) {
      play(pack, key, text, rate, undefined, remaining);
      return;
    }
    stop();
    const ticket = serial;
    const tone = choice === 'off';
    const source = tone ? audio.createOscillator() : audio.createBufferSource();
    const gain = audio.createGain();
    const startAt = audio.currentTime;
    const [offset, length] = dedicated ? [0, dedicated] : voiceTimings.trainer[key];
    const duration = tone ? Math.min(.105, remaining / 1000) : Math.min(length / rate, remaining / 1000);
    if (tone) {
      source.frequency.value = key === 'start' || key === 'finish' ? 660 : typeof key === 'number' ? 440 : 520;
    } else {
      source.buffer = buffer;
      source.playbackRate.value = rate;
    }
    gain.gain.value = tone ? .055 : volume;
    if (gain.gain.value > 0) {
      gain.gain.setValueAtTime(gain.gain.value, startAt + Math.max(0, duration - .015));
      gain.gain.linearRampToValueAtTime(0, startAt + duration);
    }
    source.connect(gain);
    gain.connect(audio.destination);
    const disconnect = () => { source.disconnect(); gain.disconnect(); };
    active = () => {
      source.onended = null;
      try { source.stop(); } catch {}
      disconnect();
    };
    source.onended = () => {
      if (ticket !== serial) return;
      disconnect();
      active = undefined;
      onPlayback();
    };
    try {
      if (tone) source.start(startAt);
      else source.start(startAt, offset);
      source.stop(startAt + duration);
      onPlayback();
    } catch {
      active = undefined;
      disconnect();
      if (!tone) play(pack, key, text, rate, undefined, remaining);
    }
  }

  function play(pack, key, text, rate, finish, remaining) {
    stop();
    const ticket = serial;
    function done(error) {
      if (ticket !== serial) return;
      if (error) onStatus('音声を再生できません。画面の案内をご利用ください。');
      finish?.(error);
    }
    if (choice === 'off') { done(); return; }
    if (choice.startsWith('local:')) {
      const voice = maleJapaneseVoices(speech?.getVoices() ?? []).find(item => item.voiceURI === choice.slice(6));
      if (!voice || !window.SpeechSynthesisUtterance) { done(true); return; }
      const utterance = new SpeechSynthesisUtterance(text);
      Object.assign(utterance, { lang: voice.lang, voice, rate, volume });
      const end = error => {
        if (ticket !== serial) return;
        active = undefined;
        onPlayback();
        done(error);
      };
      const limit = remaining === undefined ? undefined : setTimeout(() => {
        if (ticket === serial) stop();
      }, remaining);
      utterance.onend = () => { clearTimeout(limit); end(false); };
      utterance.onerror = () => { clearTimeout(limit); end(true); };
      active = () => { clearTimeout(limit); speech.cancel(); };
      onPlayback();
      speech.speak(utterance);
      return;
    }
    const dedicated = guideVoiceTimings[pack]?.[key];
    const segment = dedicated ? [0, dedicated] : voiceTimings[pack]?.[key];
    if (!media || !segment) { done(true); return; }
    const isolated = pack === 'trainer' && (remaining !== undefined || key === 'launch');
    const [offset, duration] = segment;
    const start = isolated ? 0 : offset;
    const clip = dedicated ? loadGuideClip(pack, key) : undefined;
    const end = start + duration;
    let startup;
    let interval;
    let cutoff;
    let started = false;

    function cleanup() {
      clearTimeout(startup);
      clearInterval(interval);
      clearTimeout(cutoff);
      media.ontimeupdate = media.onended = media.onerror = null;
      media.pause();
      active = undefined;
      continueMedia = undefined;
      onPlayback();
    }
    function endPlayback(error = false) {
      if (ticket !== serial) return;
      cleanup();
      done(error);
      if (ticket === serial) serial++;
    }
    function checkPosition() {
      if (started && !media.seeking && media.currentTime >= end - 0.02) endPlayback();
    }

    function begin(url) {
      if (ticket !== serial) return;
      try {
        if (media.src !== url) media.src = url;
        media.dataset.voicePack = pack;
        if (isolated || dedicated) media.dataset.voiceCue = key;
        else delete media.dataset.voiceCue;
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
            started = true;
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

    active = cleanup;
    onPlayback();
    startup = setTimeout(() => endPlayback(true), 4500);
    if (remaining !== undefined) cutoff = setTimeout(() => endPlayback(!started && !held), remaining);
    if (dedicated) {
      // Some WebKit builds open the media URL outside the worker. The cached Blob stays in this document.
      if (clip.url) begin(clip.url);
      else clip.then(result => begin(result?.url ?? guideClip(pack, key)));
    } else {
      const name = isolated ? 'rc61-cue-' + key : 'rc21-' + pack;
      begin(new URL('../content/voice/' + name + '.mp3', import.meta.url).href);
    }
  }

  function mount(host) {
    if (voiceListListener) speech?.removeEventListener('voiceschanged', voiceListListener);
    const settings = host.querySelector('#trainer-voice');
    const level = host.querySelector('#voice-volume');
    const prep = host.querySelector('#voice-briefing');
    const cueTones = host.querySelector('#voice-cue-tones');
    cueTones.checked = tones;
    cueTones.onchange = () => {
      tones = cueTones.checked;
      try { localStorage.setItem(settingsKey + ':tones', String(tones)); } catch {}
    };
    level.value = Math.round(volume * 100);
    prep.value = briefing;
    level.oninput = () => {
      volume = Number(level.value) / 100;
      if (media) media.volume = volume;
      saveSettings();
    };
    const seconds = host.querySelector('#voice-preparation-seconds');
    seconds.value = preparationSeconds;
    seconds.onchange = () => {
      if (seconds.checkValidity() && seconds.value !== '') {
        preparationSeconds = seconds.valueAsNumber;
        saveSettings();
      }
      seconds.value = preparationSeconds;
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

  return { mount, play, cue, prepareCues, preloadGuide, stop, unlock, hold, resume, playing: () => Boolean(active), briefing: () => briefing,
    workoutSettings: () => ({ briefing, preparationSeconds, restSeconds }),
    setWorkoutSettings: settings => {
      ({ briefing, preparationSeconds, restSeconds } = settings);
      saveSettings();
    },
    mode: () => choice, toggle: () => setMode(choice === 'off' ? previousChoice : 'off') };
}
