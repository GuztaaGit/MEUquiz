'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';

function inside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative !== '' && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

function safeFilterPath(value, label) {
  if (typeof value !== 'string' || !path.isAbsolute(value) || !/^[A-Za-z0-9_./-]+$/.test(value) || value.split(/[\\/]/).includes('..')) {
    throw new Error(label + ' must be an absolute path safe for FFmpeg filter options');
  }
  return value;
}

function wrapText(value, maxChars, maxLines) {
  const words = String(value || '').trim().split(/\\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    if (word.length > maxChars) {
      if (line) lines.push(line);
      line = word.slice(0, maxChars);
      if (lines.length >= maxLines) break;
      continue;
    }
    if (line && line.length + 1 + word.length > maxChars) {
      lines.push(line);
      line = word;
      if (lines.length >= maxLines) break;
    } else {
      line = line ? line + ' ' + word : word;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines.slice(0, maxLines).join('\\n');
}

function buildSceneCardArgs(options = {}) {
  if (typeof options.workspaceRoot !== 'string' || !path.isAbsolute(options.workspaceRoot)) {
    throw new Error('workspaceRoot must be an absolute directory');
  }
  const root = fs.realpathSync(options.workspaceRoot);
  if (!fs.statSync(root).isDirectory()) throw new Error('workspaceRoot must be a directory');
  const duration = Number(options.durationSeconds);
  if (!Number.isFinite(duration) || duration < 1.5 || duration > 180) {
    throw new Error('durationSeconds must be between 1.5 and 180');
  }
  if (!Number.isInteger(options.index) || options.index < 0 || !Number.isInteger(options.total) || options.total < 2 || options.total > 12 || options.index >= options.total) {
    throw new Error('scene index and total are invalid');
  }
  const scene = options.scene;
  if (!scene || typeof scene !== 'object' || Array.isArray(scene)) throw new Error('scene must be an object');

  const output = path.resolve(options.outputPath || '');
  if (!path.isAbsolute(options.outputPath || '') || !inside(root, output)) throw new Error('outputPath must be inside workspaceRoot');
  const parent = fs.realpathSync(path.dirname(output));
  if (!inside(root, path.join(parent, path.basename(output)))) throw new Error('outputPath must be inside workspaceRoot');
  try {
    fs.lstatSync(output);
    throw new Error('outputPath already exists; refusing to overwrite');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const fontFile = safeFilterPath(options.fontFile || process.env.CREATOROS_FONT_FILE || DEFAULT_FONT, 'fontFile');
  if (!fs.statSync(fontFile).isFile()) throw new Error('fontFile does not exist');
  const titlePath = path.join(root, 'scene-' + options.index + '-title.txt');
  const captionPath = path.join(root, 'scene-' + options.index + '-caption.txt');
  const title = wrapText(scene.visual || scene.narration || 'Cena', 26, 7);
  const caption = wrapText(scene.caption || scene.narration || '', 32, 3);
  fs.writeFileSync(titlePath, title, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  fs.writeFileSync(captionPath, caption, { encoding: 'utf8', mode: 0o600, flag: 'wx' });

  const titleFile = safeFilterPath(titlePath, 'titleFile');
  const captionFile = safeFilterPath(captionPath, 'captionFile');
  const filter = [
    "drawbox=x='w*0.68+sin(t*0.6)*35':y=300:w=360:h=360:color=0x6d5df4@0.18:t=fill",
    "drawbox=x='w*0.12+sin(t*0.4)*25':y=1100:w=480:h=480:color=0x36c6c2@0.10:t=fill",
    'drawtext=fontfile=' + fontFile + ':textfile=' + titleFile + ':expansion=none:fontcolor=0xa8b0d5:fontsize=34:x=80:y=160:line_spacing=16:shadowcolor=black@0.4:shadowx=2:shadowy=2',
    'drawtext=fontfile=' + fontFile + ':textfile=' + captionFile + ':expansion=none:fontcolor=white:fontsize=42:x=80:y=1380:line_spacing=18:box=1:boxcolor=0x070a15@0.78:boxborderw=24'
  ].join(',');
  return [
    '-nostdin', '-hide_banner', '-loglevel', 'error', '-n',
    '-f', 'lavfi', '-i', 'color=c=0x10152f:s=1080x1920:r=30:d=' + duration,
    '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
    '-vf', filter,
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
    '-t', String(duration), '-r', '30', '-c:a', 'aac', '-b:a', '128k',
    '-shortest', '-movflags', '+faststart', output
  ];
}

module.exports = { buildSceneCardArgs, wrapText };
