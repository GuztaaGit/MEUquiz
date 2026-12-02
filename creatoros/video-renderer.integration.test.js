'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { renderVideoWithAudio } = require('./video-renderer');

function find(name) {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    const file = path.join(dir, name);
    try { fs.accessSync(file, fs.constants.X_OK); return file; } catch {}
  }
  return null;
}
function run(exe, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', done = false;
    const timer = setTimeout(() => { if (!done) p.kill('SIGKILL'); }, 45000);
    p.stdout.on('data', b => { stdout += b.toString(); if (Buffer.byteLength(stdout) > 65536) p.kill('SIGKILL'); });
    p.stderr.on('data', b => { stderr += b.toString(); if (Buffer.byteLength(stderr) > 65536) p.kill('SIGKILL'); });
    p.on('error', e => { done = true; clearTimeout(timer); reject(e); });
    p.on('close', code => { done = true; clearTimeout(timer); code === 0 ? resolve(stdout) : reject(new Error('synthetic FFmpeg exited ' + code + ': ' + stderr)); });
  });
}
const ffmpeg = process.env.FFMPEG_PATH || find('ffmpeg');
const ffprobe = process.env.FFPROBE_PATH || find('ffprobe');

test('muxes synthetic video and normalized synthetic audio into a probed MP4', {
  skip: !ffmpeg || !ffprobe ? 'FFmpeg and FFprobe required' : false
}, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'creatoros-render-e2e-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const video = path.join(root, 'synthetic-video.mp4');
  const audio = path.join(root, 'synthetic-audio.wav');
  const output = path.join(root, 'final.mp4');
  await run(ffmpeg, ['-nostdin', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=320x180:d=1', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video]);
  await run(ffmpeg, ['-nostdin', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-c:a', 'pcm_s16le', audio]);
  const result = await renderVideoWithAudio({ workspaceRoot: root, videoPath: video, audioPath: audio, outputPath: output, ffmpegPath: ffmpeg, timeoutMs: 60000 });
  assert.ok(result.bytes > 1000);
  const json = await run(ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,sample_rate,channels', '-of', 'json', output]);
  const meta = JSON.parse(json);
  assert.equal(meta.streams.filter(s => s.codec_type === 'video').length, 1);
  assert.equal(meta.streams.filter(s => s.codec_type === 'audio').length, 1);
  assert.equal(meta.streams.find(s => s.codec_type === 'video').codec_name, 'h264');
  assert.equal(meta.streams.find(s => s.codec_type === 'audio').codec_name, 'aac');
});
