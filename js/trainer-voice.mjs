import { voiceTimings } from './voice-timings.mjs';

const settingsKey = 'fitquest-preview:trainer-voice';
const maleNames = /^(?:Microsoft )?(?:Ichiro|Keita|Otoya|Hattori)(?:\b|$)/i;

export function maleJapaneseVoices(voices) {
  return voices.filter(voice => voice.localService && /^ja(?:-|_|$)/i.test(voice.lang) && maleNames.test(voice.name));
}

export function createTrainerVoice(onStatus = () => {}) {
  const speech = window.speechSynthesis;
  const Audio = window.AudioContext ?? window.webkitAudioContext;
  const buffers = new Map();
  let choice;
  try { choice = localStorage.getItem(settingsKey); } catch {}
  choice ||= 'trainer';
  let context;
  let active;
  let serial = 0;
  let voiceListListener;

  async function unlock() {
    if (!Audio || choice !== 'trainer') return;
    context ??= new Audio();
    if (context.state !== 'running') await context.resume();
  }

  function stop() {
    serial++;
    if (active) active.stop();
    active = undefined;
    if (choice.startsWith('local:')) speech?.cancel();
  }

  function setMode(value) {
    stop();
    choice = value;
    try { localStorage.setItem(settingsKey, value); } catch {}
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
      Object.assign(utterance, { lang: voice.lang, voice, rate });
      utterance.onend = () => done();
      utterance.onerror = () => done(true);
      speech.speak(utterance);
      return;
    }
    const segment = voiceTimings[pack]?.[key];
    if (!Audio || !segment) { done(true); return; }
    try {
      const resumed = unlock();
      if (!buffers.has(pack)) {
        const path = new URL('../content/voice/' + pack + '.mp3', import.meta.url);
        const decoded = fetch(path).then(response => {
          if (!response.ok) throw new Error('Voice file unavailable');
          return response.arrayBuffer();
        }).then(bytes => context.decodeAudioData(bytes)).catch(error => {
          buffers.delete(pack);
          throw error;
        });
        buffers.set(pack, decoded);
        if (buffers.size > 4) buffers.delete(buffers.keys().next().value);
      }
      Promise.all([resumed, buffers.get(pack)]).then(([, buffer]) => {
        if (ticket !== serial) return;
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = rate;
        source.connect(context.destination);
        active = source;
        source.onended = () => {
          source.disconnect();
          if (active === source) active = undefined;
          done();
        };
        source.start(0, segment[0], segment[1]);
      }).catch(() => done(true));
    } catch {
      done(true);
    }
  }

  function mount(host) {
    if (voiceListListener) speech?.removeEventListener('voiceschanged', voiceListListener);
    const settings = host.querySelector('#trainer-voice');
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

  return { mount, play, stop, unlock, mode: () => choice };
}
