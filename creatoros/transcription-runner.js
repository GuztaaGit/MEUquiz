'use strict';

/**
 * Optional local-only whisper.cpp runner.
 * No shell, network access, provider API, or automatic model download is used.
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const constants = require('node:fs').constants;
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { normalizeWhisperTranscript } = require('./transcription-adapter');
const { startOutputSizeGuard } = require('./transcription-output-guard');
const { readBoundedRegularFileNoFollow } = require('./transcription-safe-reader');

const MAX_TRANSCRIPT_BYTES = 20_000_000;
const MAX_STDERR_BYTES = 16_000;

async function resolveLocalFile(filePath, root, label, executable = false, requireInsideRoot = true) {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) {
    throw new Error(label + ' path must be absolute');
  }
  const realPath = await fs.realpath(filePath);
  if (requireInsideRoot && realPath !== root && !realPath.startsWith(root + path.sep)) {
    throw new Error(label + ' path is outside the allowed local workspace');
  }
  const stat = await fs.stat(realPath);
  if (!stat.isFile()) throw new Error(label + ' must be a regular file');
  if (executable) await fs.access(realPath, constants.X_OK);
  return realPath;
}

async function runWhisperCpp(options) {
  if (!options || typeof options !== 'object') throw new Error('runner options are required');
  const { binaryPath, modelPath, audioPath, outputDir, allowedRoot } = options;
  if (typeof allowedRoot !== 'string' || !path.isAbsolute(allowedRoot)) {
    throw new Error('allowedRoot must be an absolute local directory');
  }
  const root = await fs.realpath(allowedRoot);
  if (!(await fs.stat(root)).isDirectory()) throw new Error('allowedRoot must be a directory');

  // The executable may be a locally installed system binary; model/audio/output
  // remain confined to the explicit workspace and are never remote URLs.
  const binary = await resolveLocalFile(binaryPath, root, 'Whisper binary', true, false);
  const model = await resolveLocalFile(modelPath, root, 'Whisper model');
  const audio = await resolveLocalFile(audioPath, root, 'audio input');
  if (typeof outputDir !== 'string' || !path.isAbsolute(outputDir)) throw new Error('outputDir must be absolute');
  const output = await fs.realpath(outputDir);
  if (output !== root && !output.startsWith(root + path.sep)) throw new Error('output directory is outside the allowed workspace');
  if (!(await fs.stat(output)).isDirectory()) throw new Error('outputDir must be a directory');

  const timeoutMs = options.timeoutMs ?? 1_200_000;
  const maxOutputBytes = options.maxOutputBytes ?? MAX_TRANSCRIPT_BYTES;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 10 || timeoutMs > 1_200_000) throw new Error('timeoutMs is invalid');
  if (!Number.isInteger(maxOutputBytes) || maxOutputBytes < 1 || maxOutputBytes > MAX_TRANSCRIPT_BYTES) {
    throw new Error('maxOutputBytes is invalid');
  }

  const outputBase = path.join(output, 'creatoros-whisper-' + randomUUID());
  const transcriptFile = outputBase + '.json';
  const args = ['-m', model, '-f', audio, '-oj', '-of', outputBase];
  let stderr = '';
  try {
    await new Promise((resolve, reject) => {
      const child = spawn(binary, args, { cwd: root, shell: false, stdio: ['ignore', 'ignore', 'pipe'] });
      let settled = false;
      let stopOutputGuard = () => {};
      const finish = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        stopOutputGuard();
        error ? reject(error) : resolve();
      };
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        finish(new Error('local Whisper process timed out'));
      }, timeoutMs);

      // Whisper writes JSON directly to disk. Monitor that file while the
      // process runs so abnormal output is terminated before it grows without
      // bound. The close-time check closes the asynchronous polling race.
      stopOutputGuard = startOutputSizeGuard(
        transcriptFile,
        maxOutputBytes,
        () => child.kill('SIGKILL'),
        error => finish(error)
      );

      child.stderr.on('data', chunk => {
        if (stderr.length < MAX_STDERR_BYTES) stderr += chunk.toString('utf8').slice(0, MAX_STDERR_BYTES - stderr.length);
      });
      child.once('error', error => finish(new Error('unable to start local Whisper: ' + error.message)));
      child.once('close', async code => {
        if (code !== 0) return finish(new Error('local Whisper exited with code ' + code + (stderr ? ': ' + stderr.trim() : '')));
        try {
          const stat = await fs.lstat(transcriptFile);
          if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 1 || stat.size > maxOutputBytes) {
            return finish(new Error('local Whisper transcript output is missing, unsafe, or too large'));
          }
          finish();
        } catch {
          finish(new Error('local Whisper transcript output is missing or unsafe'));
        }
      });
    });

    const stat = await fs.lstat(transcriptFile);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 1 || stat.size > maxOutputBytes) {
      throw new Error('local Whisper transcript output is missing, unsafe, or too large');
    }
    const json = await readBoundedRegularFileNoFollow(transcriptFile, maxOutputBytes);
    const cues = normalizeWhisperTranscript(json, options.normalizeOptions || {});
    return { cues, cueCount: cues.length, transcriptPath: options.keepTranscript === true ? transcriptFile : null };
  } finally {
    if (options.keepTranscript !== true) await fs.unlink(transcriptFile).catch(() => {});
  }
}

module.exports = { runWhisperCpp };
