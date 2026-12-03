'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { renderVideoWithAudio } = require('../../creatoros/video-renderer');
const { runVideoJob } = require('../job-runtime');

function find(name) {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    const candidate = path.resolve(dir || '.', name);
    try { fs.accessSync(candidate, fs.constants.X_OK); return candidate; } catch {}
  }
  return null;
}
const ffmpeg = find('ffmpeg'), ffprobe = find('ffprobe');

test('synthetic queued job processes and completes with an FFprobe-validated MP4', { timeout: 60000, skip: !ffmpeg || !ffprobe ? 'FFmpeg and FFprobe required' : false }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'creatoros-job-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const video = path.join(dir, 'video.mp4'), audio = path.join(dir, 'audio.wav'), final = path.join(dir, 'final.mp4');
  execFileSync(ffmpeg, ['-nostdin','-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=blue:s=320x180:d=1','-an','-c:v','libx264','-pix_fmt','yuv420p',video], {timeout: 30000});
  execFileSync(ffmpeg, ['-nostdin','-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=440:duration=1','-c:a','pcm_s16le',audio], {timeout: 30000});
  const states = ['queued'];
  const callback = async (_job, status) => states.push(status === 'rendering' ? 'processing' : status === 'ready' ? 'completed' : status);
  const job = {job_id: 'synthetic-job'};
  const result = await runVideoJob(job, {
    callback,
    render: async () => {
      await callback(job, 'rendering');
      await renderVideoWithAudio({workspaceRoot: dir, videoPath: video, audioPath: audio, outputPath: final, ffmpegPath: ffmpeg});
      await callback(job, 'ready');
    }
  });
  assert.equal(result.status, 'completed');
  assert.deepEqual(states, ['queued', 'processing', 'completed']);
  const probe = JSON.parse(execFileSync(ffprobe, ['-v','error','-show_entries','format=format_name,duration:stream=codec_type,codec_name','-of','json',final], {encoding:'utf8',timeout:30000}));
  assert.match(probe.format.format_name, /mp4/);
  assert.ok(Number(probe.format.duration) > 0);
  assert.equal(probe.streams.find(s => s.codec_type === 'video').codec_name, 'h264');
  assert.equal(probe.streams.find(s => s.codec_type === 'audio').codec_name, 'aac');
});
