import fs from 'node:fs/promises';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg';

const execFileAsync = promisify(execFile);

const ROOT = process.cwd();
const PORTFOLIO_DIR = path.join(ROOT, 'portfolio');
const DISCIPLINES_PATH = path.join(ROOT, 'src', 'content', 'disciplines.json');
const OUTPUT_PUBLIC_DIR = path.join(ROOT, 'public', 'work');
const OUTPUT_JSON_PATH = path.join(ROOT, 'src', 'data', 'projects.generated.json');
const ASTRO_DATA_STORE = path.join(ROOT, '.astro', 'data-store.json');
const FFMPEG_PATH = ffmpegInstaller.path;

const IS_CI = Boolean(process.env.CI || process.env.NETLIFY);

const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const VIDEO_EXTS = new Set(['.mp4', '.webm']);
const UNSUPPORTED_EXTS = new Set(['.mov', '.mkv', '.heic', '.heif', '.svg', '.avi', '.gif', '.pdf', '.doc', '.docx']);

const DISCIPLINE_ALIASES = new Map([
  // Creative Design
  ['creative design', 'creative-design'],
  ['creative-design', 'creative-design'],
  ['graphic design', 'graphic-design'],
  ['graphic-design', 'graphic-design'],
  ['graphics', 'graphic-design'],
  ['graphic', 'graphic-design'],
  ['motion graphics', 'motion-graphics'],
  ['motion-graphics', 'motion-graphics'],
  ['motion', 'motion-graphics'],
  ['3d design', '3d-design'],
  ['3d-design', '3d-design'],
  ['3d', '3d-design'],

  // Digital Product & Experience Design
  ['digital product experience design', 'digital-product-experience-design'],
  ['digital product & experience design', 'digital-product-experience-design'],
  ['digital-product-experience-design', 'digital-product-experience-design'],
  ['ui ux design', 'ui-ux-design'],
  ['ui-ux design', 'ui-ux-design'],
  ['ui/ux design', 'ui-ux-design'],
  ['ui-ux-design', 'ui-ux-design'],
  ['ui ux', 'ui-ux-design'],
  ['ui-ux', 'ui-ux-design'],
  ['uiux', 'ui-ux-design'],
  ['product design', 'product-design'],
  ['product-design', 'product-design'],
  

  // Media & Content Production
  ['media content production', 'media-content-production'],
  ['media & content production', 'media-content-production'],
  ['media-content-production', 'media-content-production'],
  ['video editing', 'video-editing'],
  ['video-editing', 'video-editing'],
  ['video', 'video-editing'],
  ['videos', 'video-editing'],
  ['content creation', 'content-creation'],
  ['content-creation', 'content-creation'],
  ['content', 'content-creation'],

  // Marketing & Communications
  ['marketing communications', 'marketing-communications'],
  ['marketing & communications', 'marketing-communications'],
  ['marketing-communications', 'marketing-communications'],
  ['digital marketing', 'digital-marketing'],
  ['digital-marketing', 'digital-marketing'],
  ['marketing', 'digital-marketing'],
  ['branding', 'branding'],
  ['brand', 'branding'],
  ['content strategy', 'content-strategy'],
  ['content-strategy', 'content-strategy'],
]);

function normalizeKey(str) {
  return str
    .toLowerCase()
    .replace(/[_/]+/g, ' ')
    .replace(/&/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function slugify(str) {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'project';
}

function titleFromName(name) {
  return name
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function stripThumbSuffix(baseName) {
  return baseName
    .replace(/[-_\s]+(thumbnail|thumb|cover|poster)$/i, '')
    .replace(/[-_\s]+\d{3,5}x\d{3,5}$/i, '')
    .trim();
}

function isThumbLikeName(baseName) {
  return /[-_\s]+(thumbnail|thumb|cover|poster)$/i.test(baseName) ||
    /[-_\s]+\d{3,5}x\d{3,5}$/i.test(baseName);
}

async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true });
}

async function readDisciplines() {
  const raw = await fs.readFile(DISCIPLINES_PATH, 'utf8');
  const list = JSON.parse(raw);
  const byId = new Map();
  for (const d of list) {
    byId.set(d.id, d);
    DISCIPLINE_ALIASES.set(normalizeKey(d.id), d.id);
    DISCIPLINE_ALIASES.set(normalizeKey(d.name), d.id);
  }
  return byId;
}

function resolveDisciplineId(folderName, disciplinesById) {
  const norm = normalizeKey(folderName);
  const direct = DISCIPLINE_ALIASES.get(norm);
  if (direct && disciplinesById.has(direct)) return direct;
  const slug = slugify(folderName);
  if (disciplinesById.has(slug)) return slug;
  return null;
}

function parseInfoTxt(content, fallbackTitle) {
  const data = {
    title: fallbackTitle,
    year: '',
    role: '',
    tools: [],
    description: '',
    writeup: [],
    featured: false,
    figmaUrl: '',
    prototypeUrl: '',
  };

  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const bodyLines = [];
  let inHeader = true;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('#')) continue;

    if (inHeader) {
      if (!trimmed) {
        inHeader = false;
        continue;
      }
      const match = trimmed.match(/^([A-Za-z\s]+)\s*:\s*(.*)$/);
      if (match) {
        const key = match[1].trim().toLowerCase();
        const val = match[2].trim();
        if (key === 'title' && val) data.title = val;
        else if (key === 'year') data.year = val;
        else if (key === 'role') data.role = val;
        else if (key === 'tools') {
          data.tools = val ? val.split(',').map((t) => t.trim()).filter(Boolean) : [];
        } else if (key === 'description' || key === 'summary') data.description = val;
        else if (key === 'featured') data.featured = /^(true|yes|1)$/i.test(val);
        else if (key === 'figma url' || key === 'figma') data.figmaUrl = val;
        else if (key === 'prototype url' || key === 'prototype') data.prototypeUrl = val;
        continue;
      } else {
        inHeader = false;
      }
    }
    bodyLines.push(rawLine);
  }

  const bodyText= bodyLines.join('\n').trim();
  if (bodyText) {
    data.writeup = bodyText
      .split(/\n\s*\n+/)
      .map((p) => p.trim())
      .filter(Boolean);
  }

  return data;
}

async function writeInfoStubIfMissing(txtPath, title) {
  if (IS_CI || existsSync(txtPath)) return;
  const stub = [
    '# Edit any field below. Lines starting with # are ignored.',
    '# Leave a field empty to hide it on the website.',
    `Title: ${title}`,
    'Year: ',
    'Role: ',
    'Tools: ',
    'Description: ',
    '',
    '# Add write-up paragraphs below (separate paragraphs with a blank line).',
    '',
  ].join('\n');
  await fs.writeFile(txtPath, stub, 'utf8');
  console.log(`  [stub] Created ${path.relative(ROOT, txtPath)}`);
}

async function processImage(inputPath, outputDir, baseName, maxWidth = 1800) {
  const img = sharp(inputPath, { failOn: 'none' });
  const meta = await img.metadata();
  const hasAlpha = Boolean(meta.hasAlpha);
  const outExt = hasAlpha ? '.png' : '.jpg';
  const outPath = path.join(outputDir, `${baseName}${outExt}`);

  const pipeline = sharp(inputPath, { failOn: 'none' }).resize({ width: maxWidth, withoutEnlargement: true });
  if (hasAlpha) {
    await pipeline.png({ compressionLevel: 8 }).toFile(outPath);
  } else {
    await pipeline.jpeg({ quality: 84, mozjpeg: true }).toFile(outPath);
  }
  const outMeta = await sharp(outPath).metadata();
  return {
    fileName: `${baseName}${outExt}`,
    outPath,
    width: outMeta.width || 1200,
    height: outMeta.height || 800,
  };
}

async function makeThumbnail(inputPath, outputDir, baseName = 'thumb') {
  return processImage(inputPath, outputDir, baseName, 900);
}

async function getVideoDuration(videoPath) {
  try {
    await execFileAsync(FFMPEG_PATH, ['-i', videoPath]);
  } catch (err) {
    const stderr = String(err.stderr || '');
    const m = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (m) {
      return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    }
  }
  return 10;
}

async function extractBestVideoThumb(videoPath, outputDir) {
  const duration = await getVideoDuration(videoPath);
  const fractions = [0.15, 0.35, 0.55, 0.75];
  const candidates = [];

  for (let i = 0; i < fractions.length; i++) {
    const ts = Math.max(0.5, duration * fractions[i]).toFixed(2);
    const framePath = path.join(outputDir, `_frame_${i}.jpg`);
    try {
      await execFileAsync(FFMPEG_PATH, [
        '-y',
        '-ss', ts,
        '-i', videoPath,
        '-vframes', '1',
        '-q:v', '3',
        framePath,
      ]);
      if (existsSync(framePath)) {
        const stat = await fs.stat(framePath);
        candidates.push({ framePath, size: stat.size });
      }
    } catch {
      // skip frame if extraction failed
    }
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => b.size - a.size);
  const best = candidates[0].framePath;
  const thumb = await makeThumbnail(best, outputDir, 'thumb');

  for (const c of candidates) {
    await fs.rm(c.framePath, { force: true });
  }
  return thumb;
}

async function copyDirRecursive(src, dest) {
  await ensureDir(dest);
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDirRecursive(srcPath, destPath);
    } else {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

async function main() {
  console.log('Building portfolio from portfolio/ ...');
  await ensureDir(PORTFOLIO_DIR);
  await ensureDir(OUTPUT_PUBLIC_DIR);
  await ensureDir(path.dirname(OUTPUT_JSON_PATH));

  const disciplinesById = await readDisciplines();
  const projects = [];
  const activeSlugs = new Set();

  const topEntries = await fs.readdir(PORTFOLIO_DIR, { withFileTypes: true });

  for (const discEntry of topEntries) {
    if (!discEntry.isDirectory()) continue;
    if (discEntry.name.startsWith('_')) continue;

    const disciplineId = resolveDisciplineId(discEntry.name, disciplinesById);
    if (!disciplineId) {
      console.warn(`  [skip] Folder "${discEntry.name}" does not match any discipline in disciplines.json`);
      continue;
    }

    const disciplineInfo = disciplinesById.get(disciplineId);
    const discDir = path.join(PORTFOLIO_DIR, discEntry.name);
    const items = await fs.readdir(discDir, { withFileTypes: true });

    const looseImages = [];
    const looseVideos = [];
    const subFolders = [];

    for (const item of items) {
      if (item.name.startsWith('_')) continue;
      if (item.isDirectory()) {
        subFolders.push(item.name);
        continue;
      }
      const ext = path.extname(item.name).toLowerCase();
      if (ext === '.txt') continue;
      if (IMAGE_EXTS.has(ext)) looseImages.push(item.name);
      else if (VIDEO_EXTS.has(ext)) looseVideos.push(item.name);
      else if (UNSUPPORTED_EXTS.has(ext)) {
        console.warn(`  [skip] Unsupported file: ${discEntry.name}/${item.name}`);
      }
    }

    const thumbCandidates = new Map();
    const unmatchedThumbs = [];
    const projectImages = [];

    const videoBases = new Set(looseVideos.map((v) => normalizeKey(path.basename(v, path.extname(v)))));

    for (const imgName of looseImages) {
      const base = path.basename(imgName, path.extname(imgName));
      const stripped = stripThumbSuffix(base);
      const normStripped = normalizeKey(stripped);

      if (isThumbLikeName(base) || videoBases.has(normStripped)) {
        thumbCandidates.set(normStripped, imgName);
      } else {
        projectImages.push(imgName);
      }
    }

    const videoThumbMap = new Map();
    const videosWithoutThumb = [];
    const usedThumbFiles = new Set();

    for (const vidName of looseVideos) {
      const base = path.basename(vidName, path.extname(vidName));
      const normBase = normalizeKey(base);
      if (thumbCandidates.has(normBase)) {
        const tf = thumbCandidates.get(normBase);
        videoThumbMap.set(vidName, tf);
        usedThumbFiles.add(tf);
      } else {
        videosWithoutThumb.push(vidName);
      }
    }

    for (const [, tf] of thumbCandidates.entries()) {
      if (!usedThumbFiles.has(tf)) unmatchedThumbs.push(tf);
    }

    if (unmatchedThumbs.length === 1 && videosWithoutThumb.length === 1) {
      const soleThumb = unmatchedThumbs[0];
      const soleVideo = videosWithoutThumb[0];
      videoThumbMap.set(soleVideo, soleThumb);
      usedThumbFiles.add(soleThumb);
      console.log(`  [pair] Paired thumbnail "${soleThumb}" with video "${soleVideo}"`);
    } else if (unmatchedThumbs.length > 0) {
      for (const tf of unmatchedThumbs) {
        console.warn(`  [note] Thumbnail "${tf}" did not match any video. Rename it to match the video name + "-thumbnail".`);
      }
    }

    // 1. Loose Image Projects
    for (const imgName of projectImages) {
      const base = path.basename(imgName, path.extname(imgName));
      const slug = slugify(`${disciplineId}-${base}`);
      const outDir = path.join(OUTPUT_PUBLIC_DIR, slug);
      await ensureDir(outDir);

      const imgPath = path.join(discDir, imgName);
      const txtPath = path.join(discDir, `${base}.txt`);
      const fallbackTitle = titleFromName(base);

      let full;
      let thumb;
      try {
        full = await processImage(imgPath, outDir, 'image-1', 1800);
        thumb = await makeThumbnail(imgPath, outDir, 'thumb');
      } catch (err) {
        console.warn(`  [skip] Could not read image "${discEntry.name}/${imgName}" (${err.message})`);
        continue;
      }

      activeSlugs.add(slug);
      await writeInfoStubIfMissing(txtPath, fallbackTitle);
      const info = existsSync(txtPath)
        ? parseInfoTxt(await fs.readFile(txtPath, 'utf8'), fallbackTitle)
        : parseInfoTxt('', fallbackTitle);

      projects.push({
        title: info.title,
        slug,
        discipline: disciplineId,
        disciplineName: disciplineInfo.name,
        year: info.year || undefined,
        role: info.role || undefined,
        tools: info.tools,
        description: info.description,
        writeup: info.writeup,
        featured: info.featured,
          figmaUrl: info.figmaUrl || null,
          prototypeUrl: info.prototypeUrl || null,
        type: 'image',
        images: [`/work/${slug}/${full.fileName}`],
        videos: [],
        prototype: null,
        coverImage: `/work/${slug}/${thumb.fileName}`,
        thumbWidth: thumb.width,
        thumbHeight: thumb.height,
        thumbRatio: Number((thumb.width / thumb.height).toFixed(4)),
      });
    }

    // 2. Loose Video Projects
    for (const vidName of looseVideos) {
      const base = path.basename(vidName, path.extname(vidName));
      const slug = slugify(`${disciplineId}-${base}`);
      activeSlugs.add(slug);

      const outDir = path.join(OUTPUT_PUBLIC_DIR, slug);
      await ensureDir(outDir);

      const vidPath = path.join(discDir, vidName);
      const txtPath = path.join(discDir, `${base}.txt`);
      const fallbackTitle = titleFromName(base);

      await writeInfoStubIfMissing(txtPath, fallbackTitle);
      const info = existsSync(txtPath)
        ? parseInfoTxt(await fs.readFile(txtPath, 'utf8'), fallbackTitle)
        : parseInfoTxt('', fallbackTitle);

      const outVidPath = path.join(outDir, vidName);
      await fs.copyFile(vidPath, outVidPath);

      let thumb = null;
      if (videoThumbMap.has(vidName)) {
        try {
          const customThumbPath = path.join(discDir, videoThumbMap.get(vidName));
          thumb = await makeThumbnail(customThumbPath, outDir, 'thumb');
        } catch (err) {
          console.warn(`  [note] Custom thumb for "${vidName}" failed (${err.message}), extracting from video instead.`);
        }
      }
      if (!thumb) {
        thumb = await extractBestVideoThumb(vidPath, outDir);
      }

      const coverImage = thumb ? `/work/${slug}/${thumb.fileName}` : '/images/og-default.jpg';
      const thumbWidth = thumb ? thumb.width : 1280;
      const thumbHeight = thumb ? thumb.height : 720;

      projects.push({
        title: info.title,
        slug,
        discipline: disciplineId,
        disciplineName: disciplineInfo.name,
        year: info.year || undefined,
        role: info.role || undefined,
        tools: info.tools,
        description: info.description,
        writeup: info.writeup,
        featured: info.featured,
          figmaUrl: info.figmaUrl || null,
          prototypeUrl: info.prototypeUrl || null,
        type: 'video',
        images: [],
        videos: [`/work/${slug}/${vidName}`],
        prototype: null,
        coverImage,
        thumbWidth,
        thumbHeight,
        thumbRatio: Number((thumbWidth / thumbHeight).toFixed(4)),
      });
    }

    // 3. Folder Projects (e.g., UI/UX case studies)
    for (const folderName of subFolders) {
      const folderPath = path.join(discDir, folderName);
      const slug = slugify(`${disciplineId}-${folderName}`);
      activeSlugs.add(slug);

      const outDir = path.join(OUTPUT_PUBLIC_DIR, slug);
      await ensureDir(outDir);

      const txtPath = path.join(folderPath, 'info.txt');
      const fallbackTitle = titleFromName(folderName);
      await writeInfoStubIfMissing(txtPath, fallbackTitle);
      const info = existsSync(txtPath)
        ? parseInfoTxt(await fs.readFile(txtPath, 'utf8'), fallbackTitle)
        : parseInfoTxt('', fallbackTitle);

      const folderEntries = await fs.readdir(folderPath, { withFileTypes: true });
      const folderImages = [];
      const folderVideos = [];
      let coverSource = null;

      for (const fe of folderEntries) {
        if (fe.name.startsWith('_')) continue;
        if (fe.isFile()) {
          const ext = path.extname(fe.name).toLowerCase();
          if (IMAGE_EXTS.has(ext)) {
            if (/^cover\./i.test(fe.name)) coverSource = path.join(folderPath, fe.name);
            else folderImages.push(fe.name);
          } else if (VIDEO_EXTS.has(ext)) {
            folderVideos.push(fe.name);
          }
        }
      }

      folderImages.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      folderVideos.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

      const outImages = [];
      for (let i = 0; i < folderImages.length; i++) {
        try {
          const processed = await processImage(
            path.join(folderPath, folderImages[i]),
            outDir,
            `screen-${i + 1}`,
            1800
          );
          outImages.push(`/work/${slug}/${processed.fileName}`);
        } catch (err) {
          console.warn(`  [skip] Could not read image "${discEntry.name}/${folderName}/${folderImages[i]}" (${err.message})`);
        }
      }

      const outVideos = [];
      for (const fv of folderVideos) {
        await fs.copyFile(path.join(folderPath, fv), path.join(outDir, fv));
        outVideos.push(`/work/${slug}/${fv}`);
      }

      let prototype = null;
      const protoTxtPath = path.join(folderPath, 'prototype.txt');
      const protoDirPath = path.join(folderPath, 'prototype');

      if (existsSync(protoDirPath) && existsSync(path.join(protoDirPath, 'index.html'))) {
        await copyDirRecursive(protoDirPath, path.join(outDir, 'prototype'));
        prototype = { kind: 'local', src: `/work/${slug}/prototype/index.html` };
      } else if (existsSync(protoTxtPath)) {
        const rawUrl = (await fs.readFile(protoTxtPath, 'utf8')).trim();
        if (rawUrl) {
          prototype = { kind: 'embed', src: rawUrl };
        }
      }

      if (!coverSource && folderImages.length > 0) {
        coverSource = path.join(folderPath, folderImages[0]);
      }

      let thumb = null;
      if (coverSource) {
        try {
          thumb = await makeThumbnail(coverSource, outDir, 'thumb');
        } catch (err) {
          console.warn(`  [note] Cover image for "${folderName}" failed (${err.message}).`);
        }
      } else if (folderVideos.length > 0) {
        thumb = await extractBestVideoThumb(path.join(folderPath, folderVideos[0]), outDir);
      }

      const coverImage = thumb ? `/work/${slug}/${thumb.fileName}` : '/images/og-default.jpg';
      const thumbWidth = thumb ? thumb.width : 1280;
      const thumbHeight = thumb ? thumb.height : 720;

      projects.push({
        title: info.title,
        slug,
        discipline: disciplineId,
        disciplineName: disciplineInfo.name,
        year: info.year || undefined,
        role: info.role || undefined,
        tools: info.tools,
        description: info.description,
        writeup: info.writeup,
        featured: info.featured,
          figmaUrl: info.figmaUrl || null,
          prototypeUrl: info.prototypeUrl || null,
        type: 'folder',
        images: outImages,
        videos: outVideos,
        prototype,
        coverImage,
        thumbWidth,
        thumbHeight,
        thumbRatio: Number((thumbWidth / thumbHeight).toFixed(4)),
      });
    }
  }

  // Clean up output folders for removed projects
  const existingOut = await fs.readdir(OUTPUT_PUBLIC_DIR, { withFileTypes: true });
  for (const entry of existingOut) {
    if (entry.isDirectory() && !activeSlugs.has(entry.name)) {
      await fs.rm(path.join(OUTPUT_PUBLIC_DIR, entry.name), { recursive: true, force: true });
      console.log(`  [clean] Removed old project output: ${entry.name}`);
    }
  }

  await fs.writeFile(OUTPUT_JSON_PATH, JSON.stringify(projects, null, 2), 'utf8');

  if (existsSync(ASTRO_DATA_STORE)) {
    await fs.rm(ASTRO_DATA_STORE, { force: true });
  }

  console.log(`Done! Generated ${projects.length} project(s) -> src/data/projects.generated.json`);
}

main().catch((err) => {
  console.error('Portfolio build failed:', err);
  process.exit(1);
});