'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { parseAstats, runLocalAudioQa } = require('./audio-qa-runner');

function fakeSpawnFactory() {
  const calls = [];
  const spawnImpl = (executable, args, options) => {
    calls.push({ executable, args, options });
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => {};
    queueMicrotask(() => {
      if (args.includes('-show_streams')) {
        child.stdout.emit('data', JSON.stringify({
          format: { duration: '2.0' },
          streams: [{ codec_type: 'audio', codec_name: 'pcm_s16le', sample_rate: '48000', channels: 2 }]
        }));
        child.emit('close', 0);
      } else {
        child.stderr.emit('data', 'Parsed_astats_0\nPeak level dB: -3.2\nRMS level dB: -18.4\n');
        child.emit('close', 0);
      }
    });
    return child;
  };
  return { spawnImpl, calls };
}

test('parses realistic FFmpeg astats peak and RMS summary', () => {
  assert.deepEqual(parseAstats('Parsed_astats_0\nPeak level dB: -1.25\nRMS level dB: -20.5'), {
    peakDbfs: -1.25, rmsDbfs: -20.5
  });
  assert.deepEqual(parseAstats('Overall\nPeak level: -2.0\nRMS level: -19.0'), {
    peakDbfs: -2, rmsDbfs: -19
  });
  assert.deepEqual(parseAstats('no astats'), { peakDbfs: null, rmsDbfs: null });
});

test('runs local ffprobe then ffmpeg with shell disabled and reports measured levels', async () => {
  const { spawnImpl, calls } = fakeSpawnFactory();
  const report = await runLocalAudioQa({
    inputPath: '/tmp/synthetic.wav',
    ffprobePath: '/usr/bin/ffprobe',
    ffmpegPath: '/usr/bin/ffmpeg',
    spawnImpl
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].options.shell, false);
  assert.equal(calls[1].options.shell, false);
  assert.equal(report.measurementSource, 'local_ffmpeg_astats');
  assert.equal(report.peakDbfs, -3.2);
  assert.equal(report.rmsDbfs, -18.4);
  assert.equal(report.status, 'pass');
});

test('rejects remote, relative and option-like input paths before spawning', async () => {
  const { spawnImpl, calls } = fakeSpawnFactory();
  await assert.rejects(runLocalAudioQa({
    inputPath: 'https://example.invalid/audio.wav',
    ffprobePath: '/usr/bin/ffprobe',
    ffmpegPath: '/usr/bin/ffmpeg',
    spawnImpl
  }), /absolute local path/);
  await assert.rejects(runLocalAudioQa({
    inputPath: '-i',
    ffprobePath: '/usr/bin/ffprobe',
    ffmpegPath: '/usr/bin/ffmpeg',
    spawnImpl
  }), /absolute local path/);
  assert.equal(calls.length, 0);
});

test('rejects malformed ffprobe JSON and nonzero process exit', async () => {
  const badJsonSpawn = (executable, args) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.kill = () => {};
    queueMicrotask(() => { child.stdout.emit('data', '{bad'); child.emit('close', 0); });
    return child;
  };
  await assert.rejects(runLocalAudioQa({
    inputPath: '/tmp/synthetic.wav', ffprobePath: '/usr/bin/ffprobe',
    ffmpegPath: '/usr/bin/ffmpeg', spawnImpl: badJsonSpawn
  }), /invalid JSON/);

  const failedSpawn = (executable, args) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.kill = () => {};
    queueMicrotask(() => child.emit('close', 7));
    return child;
  };
  await assert.rejects(runLocalAudioQa({
    inputPath: '/tmp/synthetic.wav', ffprobePath: '/usr/bin/ffprobe',
    ffmpegPath: '/usr/bin/ffmpeg', spawnImpl: failedSpawn
  }), /exited with code 7/);
});
