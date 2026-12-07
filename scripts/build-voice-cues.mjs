import { execFileSync } from 'node:child_process';
import { voiceTimings } from '../js/voice-timings.mjs';

const keys = ['1', '2', '3', 'launch', 'start', 'press', 'pull', 'raise', 'lower', 'pause', 'move', 'return', 'finish'];
for (const key of keys) {
  const [offset, duration] = voiceTimings.trainer[key];
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', 'content/voice/rc21-trainer.mp3',
    '-ss', String(offset), '-t', String(duration), '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '32k',
    'content/voice/rc61-cue-' + key + '.mp3']);
}
