/*
  Makes web-sized copies of the placeholder pictures for the preview.

      npm run placeholders

  Reads   <main folder>/art/placeholders/   (other people's work, never in git)
  Writes  web/public/placeholders/          (git-ignored)

  It also copies the things that take real work to remake, if they exist in
  art/placeholders/derived/: the traced mascot and the music cut with its
  list of note hits. Those are made by trace-mascot.py, cut-music.py and
  find-hits.py in this folder.

  Lane worktrees do not contain the pictures, so the script looks for them in
  this order: the YRSK_ART_DIR setting, ../art/placeholders next to web/, then
  the main checkout that this worktree belongs to.
*/
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(webDir, 'public', 'placeholders');

/** Longest side, in pixels, per folder. Wide pictures fill a screen; the rest sit in cards. */
const SIZES = {
  A_yorushika: 1200,
  B_scenery_4k: 1920,
  C_portrait_phone: 1440,
  D_mascot_sprites: 900,
};
const THUMB = 480;

async function hasPictures(dir) {
  if (!existsSync(dir)) return false;
  return existsSync(path.join(dir, 'A_yorushika')) || existsSync(path.join(dir, 'D_mascot_sprites'));
}

async function findArtDir() {
  const candidates = [];
  if (process.env.YRSK_ART_DIR) candidates.push(process.env.YRSK_ART_DIR);
  candidates.push(path.resolve(webDir, '..', 'art', 'placeholders'));
  try {
    const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
      cwd: webDir,
      encoding: 'utf8',
    }).trim();
    candidates.push(path.join(path.dirname(common), 'art', 'placeholders'));
  } catch {
    // not a git checkout: fine
  }
  for (const dir of candidates) {
    if (await hasPictures(dir)) return dir;
  }
  return null;
}

async function main() {
  const artDir = await findArtDir();
  if (!artDir) {
    console.log('No placeholder pictures found. The site still runs: every slot shows its plain stand-in.');
    console.log('Set YRSK_ART_DIR to the folder that holds A_yorushika, B_scenery_4k, ... and run again.');
    return;
  }
  console.log(`Reading ${artDir}`);
  const manifest = { made: new Date().toISOString(), pictures: [] };

  for (const [folder, longSide] of Object.entries(SIZES)) {
    const from = path.join(artDir, folder);
    if (!existsSync(from)) continue;
    const to = path.join(outDir, folder);
    await mkdir(to, { recursive: true });
    for (const file of await readdir(from)) {
      if (!/\.(jpe?g|png|webp)$/i.test(file)) continue;
      const name = file.replace(/\.[^.]+$/, '');
      const source = path.join(from, file);
      const image = sharp(source, { limitInputPixels: false }).rotate();
      const meta = await image.metadata();
      const full = path.join(to, `${name}.webp`);
      const thumb = path.join(to, `${name}.thumb.webp`);
      const resize = { width: longSide, height: longSide, fit: 'inside', withoutEnlargement: true };
      const info = await image.clone().resize(resize).webp({ quality: 80, alphaQuality: 90 }).toFile(full);
      await image
        .clone()
        .resize({ width: THUMB, height: THUMB, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 72 })
        .toFile(thumb);
      manifest.pictures.push({
        folder,
        name,
        src: `/placeholders/${folder}/${name}.webp`,
        thumb: `/placeholders/${folder}/${name}.thumb.webp`,
        width: info.width,
        height: info.height,
        alpha: Boolean(meta.hasAlpha),
      });
      console.log(`  ${folder}/${name}.webp  ${info.width}x${info.height}  ${(info.size / 1024).toFixed(0)} KB`);
    }
  }

  // Traced mascot and the music cut: copied as they are.
  const derived = path.join(artDir, 'derived');
  const copies = [
    ['mascot-guitar.svg', 'mascot-guitar.svg'],
    [path.join('audio', 'music-placeholder.m4a'), path.join('audio', 'music-placeholder.m4a')],
    [path.join('audio', 'music-placeholder.hits.json'), path.join('audio', 'music-placeholder.hits.json')],
  ];
  for (const [fromName, toName] of copies) {
    const source = path.join(derived, fromName);
    if (!existsSync(source)) {
      console.log(`  (missing) derived/${fromName}`);
      continue;
    }
    const target = path.join(outDir, toName);
    await mkdir(path.dirname(target), { recursive: true });
    await cp(source, target);
    const size = (await stat(target)).size;
    console.log(`  ${toName}  ${(size / 1024).toFixed(0)} KB`);
  }

  await writeFile(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 1));
  console.log(`Wrote ${manifest.pictures.length} pictures to ${outDir}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
