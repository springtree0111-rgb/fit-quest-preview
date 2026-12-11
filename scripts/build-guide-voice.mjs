import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';

const [recordPath, outputPath] = process.argv.slice(2);
if (!recordPath || !outputPath) throw new Error('Usage: node scripts/build-guide-voice.mjs <candidate-guide.json> <new-output-directory>');
const { guide } = JSON.parse(await readFile(recordPath, 'utf8'));
if (guide.voice.speaker !== '玄野武宏' || !/^guide-[a-z0-9-]+$/.test(guide.voice.pack) ||
    !Object.keys(guide.voice.lines).every(key => /^[a-z][a-z0-9-]*$/.test(key))) {
  throw new Error('Invalid candidate voice pack');
}

const port = Number(process.env.FITQUEST_GUIDE_VOICE_PORT ?? 50271);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid VOICEVOX port');
const engine = 'http://127.0.0.1:' + port;
const output = resolve(outputPath);
const timings = {};
await mkdir(output);

async function request(path, options) {
  const response = await fetch(engine + path, options);
  if (!response.ok) throw new Error(path.split('?')[0] + ': HTTP ' + response.status);
  return response;
}

const speakers = await (await request('/speakers')).json();
const engineVersion = await (await request('/version')).json();
{
  const { voice } = guide;
  const speaker = speakers.find(entry => entry.name === voice.speaker)
    ?.styles.find(style => style.name === voice.style);
  if (!speaker) throw new Error('VOICEVOX style unavailable: ' + voice.speaker + ' ' + voice.style);
  const lines = { preparation: voice.preparation, 3: voice.countdown[0], 2: voice.countdown[1],
    1: voice.countdown[2], ...voice.lines, finish: voice.finish };
  timings[voice.pack] = {};
  for (const [key, text] of Object.entries(lines)) {
    const params = new URLSearchParams({ speaker: speaker.id, text });
    const query = await (await request('/audio_query?' + params, { method: 'POST' })).json();
    Object.assign(query, { speedScale: 1, pitchScale: 0, intonationScale: 1, volumeScale: 1, outputStereo: false });
    if (key !== 'preparation' && key !== 'finish') {
      Object.assign(query, { prePhonemeLength: 0.02, postPhonemeLength: 0.03 });
    }
    const wav = Buffer.from(await (await request('/synthesis?speaker=' + speaker.id, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(query),
    })).arrayBuffer());
    if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 36, 40) !== 'data') {
      throw new Error('Unexpected WAV layout for ' + key);
    }
    timings[voice.pack][key] = Number((wav.readUInt32LE(40) / wav.readUInt32LE(28)).toFixed(4));
    await writeFile(join(output, voice.pack + '-' + key + '.wav'), wav);
  }
  console.log('VOICEVOX ' + engineVersion + ' — ' + voice.speaker + ' ' + voice.style + ' (ID ' + speaker.id + ')',
    timings[voice.pack]);
}
await writeFile(join(output, 'timings.json'), JSON.stringify(timings, null, 2) + '\n');
