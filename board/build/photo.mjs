import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {BoardError} from '../store.mjs';
import {fail} from './parties.mjs';

const exec = promisify(execFile);
export const maxPhoto = 8 * 1024 * 1024;
export const photoFormLimit = maxPhoto + 65536;
export const isPhotoUpload = path => /^\/build\/parties\/[1-9]\d{0,14}\/photo$/.test(path);

// Check declared dimensions before giving a phone photo to the platform decoder.
function checkJPEG(bytes) {
  const invalid = () => fail(400, 'Choose a valid JPEG photo of up to 36 megapixels.');
  if (bytes.length < 4 || bytes.readUInt16BE(0) !== 0xffd8) invalid();
  let pos = 2;
  while (pos + 4 <= bytes.length) {
    if (bytes[pos++] !== 0xff) invalid();
    while (bytes[pos] === 0xff) pos++;
    const marker = bytes[pos++];
    if (marker === 0xda || marker === 0xd9 || pos + 2 > bytes.length) invalid();
    const size = bytes.readUInt16BE(pos);
    if (size < 2 || pos + size > bytes.length) invalid();
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      if (size < 8) invalid();
      const height = bytes.readUInt16BE(pos + 3), width = bytes.readUInt16BE(pos + 5);
      if (!height || !width || height * width > 36000000) invalid();
      return;
    }
    pos += size;
  }
  invalid();
}

// Keep only decoded pixel data, palette and transparency. Drop all ancillary
// metadata including profiles, comments, timestamps, EXIF and text chunks.
function publicPNG(bytes) {
  if (bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw Error('Decoder returned invalid PNG');
  const chunks = [bytes.subarray(0, 8)];
  for (let pos = 8; pos + 12 <= bytes.length;) {
    const type = bytes.toString('ascii', pos + 4, pos + 8), end = pos + 12 + bytes.readUInt32BE(pos);
    if (end > bytes.length) break;
    if (['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND'].includes(type)) chunks.push(bytes.subarray(pos, end));
    if (type === 'IEND') return Buffer.concat(chunks);
    pos = end;
  }
  throw Error('Incomplete decoded PNG');
}

export async function readPhoto(req) {
  let form;
  try {
    form = await req.formData();
  } catch {
    fail(400, 'Choose a JPEG and enter a caption.');
  }
  const file = form.get('photo'), caption = form.get('caption');
  if (typeof caption !== 'string' || !caption.trim() || caption.trim().length > 400)
    fail(400, 'Describe the photo in up to 400 characters.');
  if (!file || typeof file === 'string' || !file.size || file.size > maxPhoto)
    fail(400, 'Choose a JPEG photo up to 8 MiB.');
  const bytes = Buffer.from(await file.arrayBuffer());
  checkJPEG(bytes);
  const dir = await mkdtemp(join(tmpdir(), 'bsz-photo-'));
  const input = join(dir, 'input.jpg'), output = join(dir, 'pixels.png');
  try {
    await writeFile(input, bytes, {mode: 0o600});
    const options = {timeout: 20000, maxBuffer: 65536};
    if (process.platform === 'darwin') {
      await exec(
          '/usr/bin/sips', ['--resampleHeightWidthMax', '1400', '-s', 'format', 'png', input, '--out', output],
          options);
    } else {
      const args = [
        '-limit', 'thread', '1', '-limit', 'memory', '128MiB', '-limit', 'disk', '256MiB', 'jpeg:' + input + '[0]',
        '-auto-orient', '-thumbnail', '1400x1400>', '-strip', 'png:' + output
      ];
      try {
        await exec('magick', args, options);
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
        await exec('convert', args, options);
      }
    }
    return {caption: caption.trim(), png: publicPNG(await readFile(output))};
  } catch (e) {
    if (e instanceof BoardError) throw e;
    if (e.code === 'ENOENT') fail(503, 'The host image decoder is unavailable. Retry after it is installed.');
    fail(422, 'The photo could not be decoded. Try another JPEG.');
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
}
