import { ChildProcess, execFile, execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

const execFileAsync = promisify(execFile);

export interface OverlayIntervalPayload {
  durationSec: number;
  pngBase64: string | null; // null represents a fully transparent interval
}

export interface FfmpegSegmentPlanPayload {
  shotId: string;
  globalIndex: number;
  actIndex: number;
  effectiveDurationSec: number;
  playbackRate: number;
  videoTempId?: string | null;
  videoOffsetInFileSec: number;
  bgHexColor?: string;
  transitionToNext?: 'cut' | 'dissolve' | 'dip_dark';
}

export interface FfmpegMasterRenderRequest {
  projectId?: string;
  requireRealVideos?: boolean;
  projectTitle: string;
  width: number;
  height: number;
  fps?: number;
  totalDurationSec: number;
  masterWavTempId?: string | null;
  nativeVideoSfxVolumePercent?: number; // 默认 100：完整保留 100% Google Flow 视频原生立体声音效
  applyVocalClarityEq?: boolean;
  segments: FfmpegSegmentPlanPayload[];
  overlayIntervals: OverlayIntervalPayload[];
  srtContent?: string;
  blueprintJson?: string;
}

export interface FfmpegProbeInfo {
  available: boolean;
  versionLine: string;
  preferredEncoder: 'h264_nvenc' | 'h264_qsv' | 'h264_amf' | 'libx264';
  checkedAtMs: number;
}

export interface RecentDownloadMediaEntry {
  fileName: string;
  ext: string;
  kind: 'audio' | 'video';
  sizeBytes: number;
  modifiedAtMs: number;
  sourceDir?: 'auto_audio' | 'downloads';
}

export interface AutoMatchedAudioAsset {
  fileName: string;
  sourceDir: 'auto_audio' | 'downloads';
  sizeBytes: number;
  modifiedAtMs: number;
  archivedToAutoAudio: boolean;
  movedFromExternalDir?: string;
  sourceRemoved?: boolean;
}

export interface IngestDownloadedAudioResult {
  ok: boolean;
  moved: boolean;
  skippedReason?: string;
  fileName?: string;
  destPath?: string;
  sourceRemoved?: boolean;
  learnedDir?: string;
}

export interface AutoMatchAudioResult {
  autoAudioDir: string;
  narration: AutoMatchedAudioAsset | null;
  bgm: AutoMatchedAudioAsset | null;
  motifs: Record<string, AutoMatchedAudioAsset>;
}

// 1x1 Fully transparent RGBA PNG (68 bytes)
const BLANK_1X1_RGBA_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=',
  'base64'
);

let cachedFfmpegProbe: FfmpegProbeInfo | null = null;

function sanitizeFileStem(raw: string): string {
  const cleaned = String(raw || 'FlowStudio_Master')
    .replace(/[\\/:*?"<>|：；，、\r\n\t]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned || 'FlowStudio_Master';
}

function crc32PngBuffer(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32PngBuffer(crcInput), 0);
  return Buffer.concat([lenBuf, crcInput, crcBuf]);
}

const cachedBlankPngByDim = new Map<string, Buffer>();

/**
 * v6.6 生成与画布同尺寸 (如 720×1280 / 1080×1920) 的全透明 RGBA PNG，
 * 彻底消除旧版 1×1 ov_blank.png 与 720×1280 字幕 PNG 在 FFmpeg 7.x concat 滤镜中引发的百次分辨率动态切换卡死！
 */
export function createTransparentRgbaPng(width: number, height: number): Buffer {
  const w = Math.max(2, Math.round(width));
  const h = Math.max(2, Math.round(height));
  const key = `${w}x${h}`;
  const hit = cachedBlankPngByDim.get(key);
  if (hit) return hit;

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // 8-bit
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rawZeroScanlines = Buffer.alloc((1 + w * 4) * h); // all 0 = filter 0 + transparent RGBA
  const idat = zlib.deflateSync(rawZeroScanlines, { level: 1 });
  const png = Buffer.concat([
    sig,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', idat),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
  if (cachedBlankPngByDim.size > 8) cachedBlankPngByDim.clear();
  cachedBlankPngByDim.set(key, png);
  return png;
}

function formatTimestampFolder(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(
    d.getMinutes()
  )}${pad(d.getSeconds())}`;
}

export function getHubTempDir(): string {
  const dir = path.join(os.tmpdir(), 'flow-studio-win11-hub-temp');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getHubOutputRootDir(projectRootDir: string): string {
  const dir = path.join(projectRootDir, 'output');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getHubAutoAudioDir(projectRootDir: string): string {
  const dir = path.join(projectRootDir, 'auto_audio');
  fs.mkdirSync(dir, { recursive: true });
  const guidePath = path.join(dir, '00_音轨自动识别说明.txt');
  if (!fs.existsSync(guidePath)) {
    try {
      fs.writeFileSync(
        guidePath,
        [
          '====================================================================',
          ' Flow Studio v7.0 · 音轨自动挂载专属热目录 (auto_audio/)',
          '====================================================================',
          '1. 全自动零手动挂载：',
          '   - 从 Gemini 聊天框直接点击下载配音 (.wav) 与配乐 (.mp3) 到浏览器默认 Downloads 目录，',
          '     或放入本 auto_audio/ 文件夹，Flow Studio 工作台均可在 3 秒内按文件名自动识别、',
          '     自动归档备份到本目录、并自动切分挂载到时间轴（无需打开素材仓手动上传！）。',
          '',
          '2. 通用命名自动识别规则（任意新项目均适用）：',
          '   - 配音旁白文件：文件名包含项目标题关键词 + 「旁白 / 配音 / 解说 / 原声 / voice / tts / narration」',
          '     （或直接命名为 auto_narration.wav / 旁白.wav）',
          '   - 背景配乐文件：文件名包含项目标题关键词 + 「配乐 / 音乐 / 四阶 / bgm / lyria / music / score」',
          '     （或直接命名为 auto_bgm.mp3 / 配乐.mp3；多母题支持 _M1.mp3 / _M2.mp3）',
          '',
        ].join('\r\n'),
        'utf8'
      );
    } catch {
      // Ignore read-only environments
    }
  }
  return dir;
}

let cachedDetectedDownloadDirs: string[] | null = null;

function detectWindowsCustomDownloadDirs(): string[] {
  const dirs: string[] = [];
  if (process.platform === 'win32') {
    // 1. Check Windows 11 Registry User Shell Folders ({374DE290-123F-4565-9164-39C4925E467B} = Downloads)
    try {
      const regOut = execFileSync(
        'reg',
        [
          'query',
          'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders',
          '/v',
          '{374DE290-123F-4565-9164-39C4925E467B}',
        ],
        { encoding: 'utf8', timeout: 1800, stdio: ['ignore', 'pipe', 'ignore'] }
      );
      const m = regOut.match(/REG_(?:EXPAND_)?SZ\s+(.+)$/im);
      if (m && m[1]) {
        const expanded = m[1]
          .trim()
          .replace(/%USERPROFILE%/gi, os.homedir())
          .replace(/%LOCALAPPDATA%/gi, process.env.LOCALAPPDATA || '');
        if (expanded && fs.existsSync(expanded)) {
          dirs.push(path.resolve(expanded));
        }
      }
    } catch {
      // Ignore registry lookup errors
    }

    // 2. Read Chrome & Edge User Data Preferences JSON ("download": { "default_directory": "..." })
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const browserPrefCandidates = [
      path.join(localAppData, 'Google', 'Chrome', 'User Data', 'Default', 'Preferences'),
      path.join(localAppData, 'Google', 'Chrome', 'User Data', 'Profile 1', 'Preferences'),
      path.join(localAppData, 'Microsoft', 'Edge', 'User Data', 'Default', 'Preferences'),
      path.join(localAppData, 'Microsoft', 'Edge', 'User Data', 'Profile 1', 'Preferences'),
    ];
    for (const prefFile of browserPrefCandidates) {
      try {
        if (!fs.existsSync(prefFile)) continue;
        const raw = fs.readFileSync(prefFile, 'utf8');
        const parsed = JSON.parse(raw) as { download?: { default_directory?: string } };
        const customDir = parsed?.download?.default_directory;
        if (typeof customDir === 'string' && customDir.trim() && fs.existsSync(customDir.trim())) {
          dirs.push(path.resolve(customDir.trim()));
        }
      } catch {
        // Ignore locked or malformed browser Preferences
      }
    }
  }
  const stdDl = path.resolve(path.join(os.homedir(), 'Downloads'));
  dirs.push(stdDl);
  return Array.from(new Set(dirs));
}

function getLearnedBrowserDirsFilePath(projectRootDir: string): string {
  return path.join(getHubAutoAudioDir(projectRootDir), '.learned_browser_dirs.json');
}

export function rememberBrowserDownloadDir(projectRootDir: string, dirPath: string): void {
  if (!dirPath || !dirPath.trim()) return;
  try {
    const resolved = path.resolve(dirPath.trim());
    const autoDir = path.resolve(getHubAutoAudioDir(projectRootDir));
    if (resolved.toLowerCase() === autoDir.toLowerCase()) return;
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) return;

    const storePath = getLearnedBrowserDirsFilePath(projectRootDir);
    let existing: string[] = [];
    if (fs.existsSync(storePath)) {
      try {
        const arr = JSON.parse(fs.readFileSync(storePath, 'utf8'));
        if (Array.isArray(arr)) existing = arr.filter((x) => typeof x === 'string');
      } catch {
        existing = [];
      }
    }
    const next = [
      resolved,
      ...existing.filter((d) => path.resolve(d).toLowerCase() !== resolved.toLowerCase()),
    ].slice(0, 8);
    fs.writeFileSync(storePath, JSON.stringify(next, null, 2), 'utf8');
  } catch {
    // Ignore persistence errors
  }
}

export function getCandidateBrowserDownloadDirs(projectRootDir?: string): string[] {
  if (!cachedDetectedDownloadDirs) {
    cachedDetectedDownloadDirs = detectWindowsCustomDownloadDirs();
  }
  const learned: string[] = [];
  if (projectRootDir) {
    try {
      const storePath = getLearnedBrowserDirsFilePath(projectRootDir);
      if (fs.existsSync(storePath)) {
        const arr = JSON.parse(fs.readFileSync(storePath, 'utf8'));
        if (Array.isArray(arr)) {
          for (const d of arr) {
            if (typeof d === 'string' && d.trim() && fs.existsSync(d.trim())) {
              learned.push(path.resolve(d.trim()));
            }
          }
        }
      }
    } catch {
      // Ignore
    }
  }
  const autoResolved = projectRootDir ? path.resolve(getHubAutoAudioDir(projectRootDir)).toLowerCase() : '';
  const merged: string[] = [];
  const seenLower = new Set<string>();
  for (const d of [...learned, ...cachedDetectedDownloadDirs]) {
    const low = path.resolve(d).toLowerCase();
    if (autoResolved && low === autoResolved) continue;
    if (seenLower.has(low)) continue;
    seenLower.add(low);
    merged.push(path.resolve(d));
  }
  return merged;
}

export function getUserDownloadsDir(projectRootDir?: string): string {
  const dirs = getCandidateBrowserDownloadDirs(projectRootDir);
  return dirs[0] || path.join(os.homedir(), 'Downloads');
}

/**
 * 跨盘符安全剪切移动（Cut / Move）：
 * 同盘优先原子 renameSync；跨盘（如 C:\Downloads -> D:\FlowStudio\auto_audio）或目标已存在时，
 * 先写入临时文件并 100% 校验字节大小一致，覆盖目标后立即 unlinkSync 删除原下载目录冗余文件！
 */
export function cutMoveFileToAutoAudioSync(
  srcFullPath: string,
  destFullPath: string
): { moved: boolean; sourceRemoved: boolean } {
  const resolvedSrc = path.resolve(srcFullPath);
  const resolvedDest = path.resolve(destFullPath);
  if (resolvedSrc.toLowerCase() === resolvedDest.toLowerCase()) {
    return { moved: true, sourceRemoved: false };
  }
  if (!fs.existsSync(resolvedSrc)) {
    return { moved: fs.existsSync(resolvedDest), sourceRemoved: false };
  }
  const srcStat = fs.statSync(resolvedSrc);
  if (!srcStat.isFile() || srcStat.size < 256) {
    return { moved: false, sourceRemoved: false };
  }

  fs.mkdirSync(path.dirname(resolvedDest), { recursive: true });

  // Fast path: same-volume atomic move when destination does not yet exist
  if (!fs.existsSync(resolvedDest)) {
    try {
      fs.renameSync(resolvedSrc, resolvedDest);
      return { moved: true, sourceRemoved: true };
    } catch {
      // Fall through to cross-volume verified copy + unlink (e.g. EXDEV across C: and D:)
    }
  }

  const tmpDest = `${resolvedDest}.moving_${process.pid}_${Date.now()}`;
  try {
    fs.copyFileSync(resolvedSrc, tmpDest);
    const copiedStat = fs.statSync(tmpDest);
    if (copiedStat.size !== srcStat.size) {
      try { fs.unlinkSync(tmpDest); } catch {}
      return { moved: false, sourceRemoved: false };
    }
    fs.renameSync(tmpDest, resolvedDest);
  } catch {
    try { if (fs.existsSync(tmpDest)) fs.unlinkSync(tmpDest); } catch {}
    return { moved: false, sourceRemoved: false };
  }

  let sourceRemoved = false;
  try {
    fs.unlinkSync(resolvedSrc);
    sourceRemoved = true;
  } catch {
    // Brief Windows Defender / antivirus file-handle lock fallback will clean up on next retry
    sourceRemoved = !fs.existsSync(resolvedSrc);
  }
  return { moved: true, sourceRemoved };
}

export async function cutMoveFileToAutoAudioWithRetry(
  srcFullPath: string,
  destFullPath: string,
  maxAttempts = 6
): Promise<{ moved: boolean; sourceRemoved: boolean }> {
  let last = { moved: false, sourceRemoved: false };
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    last = cutMoveFileToAutoAudioSync(srcFullPath, destFullPath);
    if (last.moved && (last.sourceRemoved || !fs.existsSync(srcFullPath))) {
      return { moved: true, sourceRemoved: true };
    }
    if (last.moved && fs.existsSync(srcFullPath)) {
      try {
        fs.unlinkSync(srcFullPath);
        return { moved: true, sourceRemoved: true };
      } catch {
        // Wait briefly for Windows antivirus post-download scan lock to release
      }
    }
    await new Promise((r) => setTimeout(r, 220 * attempt));
  }
  return last;
}

/**
 * 探测本地 FFmpeg 是否可用，并自动实测当前机器真正可运行的硬件 H.264 编码器
 * （避免仅出现在 ffmpeg -encoders 列表但当前无对应显卡驱动导致报错，逐一用 1 帧空画面实测！）
 */
export async function probeLocalFfmpegCapabilities(forceRefresh = false): Promise<FfmpegProbeInfo> {
  if (!forceRefresh && cachedFfmpegProbe && Date.now() - cachedFfmpegProbe.checkedAtMs < 60_000) {
    return cachedFfmpegProbe;
  }

  try {
    const { stdout } = await execFileAsync('ffmpeg', ['-version'], { timeout: 5000 });
    const firstLine = (stdout.split(/\r?\n/)[0] || 'ffmpeg').trim();

    const candidates: ('h264_nvenc' | 'h264_qsv' | 'h264_amf')[] = [
      'h264_nvenc',
      'h264_qsv',
      'h264_amf',
    ];
    let selected: FfmpegProbeInfo['preferredEncoder'] = 'libx264';

    for (const enc of candidates) {
      try {
        const testArgs: string[] = [
          '-nostdin',
          '-hide_banner',
          '-loglevel',
          'error',
          '-f',
          'lavfi',
          '-i',
          'color=c=black:s=720x1280:d=0.1:r=24',
          '-frames:v',
          '2',
          '-c:v',
          enc,
          '-profile:v',
          'high',
          ...(enc === 'h264_amf' ? [] : ['-bf', '0']),
          '-pix_fmt',
          'yuv420p',
          '-f',
          'null',
          '-',
        ];
        await execFileAsync('ffmpeg', testArgs, { timeout: 4500, windowsHide: true });
        selected = enc;
        break;
      } catch {
        // Current GPU encoder not active on this machine, continue checking next
      }
    }

    cachedFfmpegProbe = {
      available: true,
      versionLine: firstLine,
      preferredEncoder: selected,
      checkedAtMs: Date.now(),
    };
    return cachedFfmpegProbe;
  } catch {
    cachedFfmpegProbe = {
      available: false,
      versionLine: '',
      preferredEncoder: 'libx264',
      checkedAtMs: Date.now(),
    };
    return cachedFfmpegProbe;
  }
}

/**
 * 扫描用户 Windows Downloads 目录中最近下载的音视频文件（方便一键吸纳刚从 Gemini 聊天框下载的 TTS .wav 或 Lyria .mp3）
 */
function scanMediaInDirectory(
  dirPath: string,
  sourceDir: 'auto_audio' | 'downloads'
): (RecentDownloadMediaEntry & { fullPath: string })[] {
  try {
    if (!fs.existsSync(dirPath)) return [];
    const names = fs.readdirSync(dirPath);
    const matched: (RecentDownloadMediaEntry & { fullPath: string })[] = [];

    for (const fileName of names) {
      // Skip Chrome incomplete downloads (.crdownload / .tmp)
      if (/\.(crdownload|part|tmp)$/i.test(fileName)) continue;
      const ext = path.extname(fileName).toLowerCase();
      const isAudio = ['.wav', '.mp3', '.m4a', '.ogg', '.flac', '.aac'].includes(ext);
      const isVideo = ['.mp4', '.webm', '.mov', '.mkv'].includes(ext);
      if (!isAudio && !isVideo) continue;

      try {
        const fullPath = path.join(dirPath, fileName);
        const stat = fs.statSync(fullPath);
        if (!stat.isFile() || stat.size < 256) continue;
        matched.push({
          fileName,
          ext,
          kind: isAudio ? 'audio' : 'video',
          sizeBytes: stat.size,
          modifiedAtMs: stat.mtimeMs,
          sourceDir,
          fullPath,
        });
      } catch {
        // Ignore locked/inaccessible files
      }
    }
    matched.sort((a, b) => b.modifiedAtMs - a.modifiedAtMs);
    return matched;
  } catch {
    return [];
  }
}

export function scanRecentDownloadsMedia(
  maxItems = 18,
  projectRootDir?: string
): RecentDownloadMediaEntry[] {
  const autoItems = projectRootDir
    ? scanMediaInDirectory(getHubAutoAudioDir(projectRootDir), 'auto_audio')
    : [];
  const candidateDlDirs = getCandidateBrowserDownloadDirs(projectRootDir);
  const dlItems = candidateDlDirs.flatMap((d) => scanMediaInDirectory(d, 'downloads'));
  const seen = new Set<string>();
  const combined: RecentDownloadMediaEntry[] = [];
  for (const item of [...autoItems, ...dlItems]) {
    const key = `${item.sourceDir}:${item.fileName}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const { fullPath: _fp, ...pub } = item;
    combined.push(pub);
  }
  combined.sort((a, b) => {
    if (a.sourceDir !== b.sourceDir) {
      return a.sourceDir === 'auto_audio' ? -1 : 1;
    }
    return b.modifiedAtMs - a.modifiedAtMs;
  });
  return combined.slice(0, maxItems);
}

function normalizeAudioCompareStem(fileName: string): string {
  const ext = path.extname(fileName);
  const base = path.basename(fileName, ext);
  return base
    .replace(/\s*\(\d+\)\s*$/, '')
    .replace(/[\s_\-·：:]+/g, '')
    .toLowerCase();
}

function matchesExpectedFileHint(candidateName: string, hintName?: string): boolean {
  if (!hintName || !hintName.trim()) return false;
  if (candidateName.toLowerCase() === hintName.trim().toLowerCase()) return true;
  const candStem = normalizeAudioCompareStem(candidateName);
  const hintStem = normalizeAudioCompareStem(hintName.trim());
  return Boolean(candStem && hintStem && (candStem === hintStem || candStem.includes(hintStem)));
}

/**
 * v6.1 双目录智能音轨自动发现与归档引擎：
 * 同时扫描 <项目根目录>/auto_audio/（最高优先级）与 Windows 默认 Downloads/ 目录，
 * 支持蓝图 expectedAudioAssets 精确文件名（兼容浏览器 (1)/(2) 后缀）、项目标题关键词+角色词、以及固定槽位名自动匹配，
 * 并将 Downloads 中命中的音轨自动备份归档至 auto_audio/！
 */
export function matchProjectAudioFiles(
  projectRootDir: string,
  query: {
    projectTitle?: string;
    narrationFile?: string;
    bgmFile?: string;
    keywords?: string[];
    downloadsDirOverride?: string;
  }
): AutoMatchAudioResult {
  const autoDir = getHubAutoAudioDir(projectRootDir);
  const dlDirs = query.downloadsDirOverride
    ? [query.downloadsDirOverride]
    : getCandidateBrowserDownloadDirs(projectRootDir);

  const autoCandidates = scanMediaInDirectory(autoDir, 'auto_audio').filter(
    (m) => m.kind === 'audio' || (m.ext === '.mp4' && /lyria|bgm|配乐|music/i.test(m.fileName))
  );
  const dlCandidates = dlDirs
    .flatMap((d) => scanMediaInDirectory(d, 'downloads'))
    .filter(
      (m) =>
        !/mixedmaster/i.test(m.fileName) &&
        (m.kind === 'audio' || (m.ext === '.mp4' && /lyria|bgm|配乐|music/i.test(m.fileName)))
    );
  const cleanAutoCandidates = autoCandidates.filter((m) => !/mixedmaster/i.test(m.fileName));
  const allPools = [...cleanAutoCandidates, ...dlCandidates];

  const titlePrefix = String(query.projectTitle || '')
    .split(/[：:|·\-—\s]/)[0]
    .trim()
    .slice(0, 12);
  const kwTokens = [
    ...(Array.isArray(query.keywords) ? query.keywords : []),
    ...(titlePrefix.length >= 2 ? [titlePrefix] : []),
  ]
    .map((k) => k.trim().toLowerCase())
    .filter((k) => k.length >= 2);

  const hasProjectKeyword = (name: string): boolean => {
    if (kwTokens.length === 0) return true;
    const low = name.toLowerCase();
    return kwTokens.some((kw) => low.includes(kw));
  };

  const isNarrationRoleName = (name: string): boolean =>
    /(旁白|配音|解说|原声|人声|narration|voice|tts)/i.test(name) &&
    !/(配乐|四阶|lyria|bgm)/i.test(name);

  const isBgmRoleName = (name: string): boolean =>
    /(配乐|背景音|音乐|四阶|母题|bgm|lyria|music|score)/i.test(name);

  const archiveIfFromDownloads = (
    hit: (RecentDownloadMediaEntry & { fullPath: string }) | undefined,
    preferredName?: string
  ): AutoMatchedAudioAsset | null => {
    if (!hit) return null;
    let archived = hit.sourceDir === 'auto_audio';
    let finalName = hit.fileName;
    let finalSource: 'auto_audio' | 'downloads' = hit.sourceDir || 'downloads';

    let movedFromExternalDir: string | undefined;
    let sourceRemoved: boolean | undefined;

    if (hit.sourceDir === 'downloads') {
      const cleanTargetName =
        preferredName && path.extname(preferredName).toLowerCase() === hit.ext
          ? path.basename(preferredName)
          : hit.fileName.replace(/\s*\(\d+\)(?=\.[^.]+$)/, '');
      const destPath = path.join(autoDir, cleanTargetName);
      const srcParentDir = path.dirname(hit.fullPath);
      rememberBrowserDownloadDir(projectRootDir, srcParentDir);
      const cutRes = cutMoveFileToAutoAudioSync(hit.fullPath, destPath);
      if (cutRes.moved) {
        archived = true;
        finalName = cleanTargetName;
        finalSource = 'auto_audio';
        movedFromExternalDir = srcParentDir;
        sourceRemoved = cutRes.sourceRemoved;
      }
    }

    return {
      fileName: finalName,
      sourceDir: finalSource,
      sizeBytes: hit.sizeBytes,
      modifiedAtMs: hit.modifiedAtMs,
      archivedToAutoAudio: archived,
      movedFromExternalDir,
      sourceRemoved,
    };
  };

  const narHit =
    allPools.find((m) => matchesExpectedFileHint(m.fileName, query.narrationFile)) ||
    cleanAutoCandidates.find((m) => /^(auto_narration|narration|voice|旁白|配音)\./i.test(m.fileName)) ||
    cleanAutoCandidates.find((m) => hasProjectKeyword(m.fileName) && isNarrationRoleName(m.fileName)) ||
    dlCandidates.find(
      (m) =>
        kwTokens.length > 0 &&
        hasProjectKeyword(m.fileName) &&
        isNarrationRoleName(m.fileName) &&
        Date.now() - m.modifiedAtMs < 48 * 3600_000
    );

  const bgmHit =
    allPools.find((m) => m !== narHit && matchesExpectedFileHint(m.fileName, query.bgmFile)) ||
    cleanAutoCandidates.find((m) => m !== narHit && /^(auto_bgm|bgm|music|配乐|背景音乐)\./i.test(m.fileName)) ||
    cleanAutoCandidates.find((m) => m !== narHit && hasProjectKeyword(m.fileName) && isBgmRoleName(m.fileName)) ||
    dlCandidates.find(
      (m) =>
        m !== narHit &&
        kwTokens.length > 0 &&
        hasProjectKeyword(m.fileName) &&
        isBgmRoleName(m.fileName) &&
        Date.now() - m.modifiedAtMs < 48 * 3600_000
    );

  const motifs: Record<string, AutoMatchedAudioAsset> = {};
  for (const slot of ['M1', 'M2', 'M3', 'M4']) {
    const slotRe = new RegExp(`(?:^|[\s_\-·])${slot}(?:[\s_\-·.]|$)`, 'i');
    const slotHit = cleanAutoCandidates.find(
      (m) => m !== narHit && hasProjectKeyword(m.fileName) && slotRe.test(m.fileName)
    );
    const resolved = archiveIfFromDownloads(slotHit);
    if (resolved) motifs[slot] = resolved;
  }

  const narration = archiveIfFromDownloads(narHit, query.narrationFile);
  const bgm = archiveIfFromDownloads(bgmHit, query.bgmFile);
  if (bgm && !motifs.M1) {
    motifs.M1 = bgm;
  }

  return {
    autoAudioDir: autoDir,
    narration,
    bgm,
    motifs,
  };
}

/**
 * v6.2 接收来自 Chrome/Edge 扩展 chrome.downloads API 捕获的【真实浏览器落盘绝对路径】，
 * 自动学习用户浏览器的真实保存目录，并将属于本流程的配音/配乐直接【剪切 (Move)】至 auto_audio/，
 * 做到原下载目录 0 冗余残留、任意自定义盘符/目录 100% 自适应！
 */
export async function ingestBrowserDownloadedAudio(
  projectRootDir: string,
  payload: {
    fullSourcePath: string;
    fromGeminiOrigin?: boolean;
    projectTitle?: string;
    narrationFile?: string;
    bgmFile?: string;
    keywords?: string[];
  }
): Promise<IngestDownloadedAudioResult> {
  const rawSrc = String(payload.fullSourcePath || '').trim();
  if (!rawSrc) {
    return { ok: false, moved: false, skippedReason: 'empty_source_path' };
  }
  const resolvedSrc = path.resolve(rawSrc);
  if (!fs.existsSync(resolvedSrc)) {
    return { ok: false, moved: false, skippedReason: 'file_not_found' };
  }
  if (/\.(crdownload|part|tmp)$/i.test(resolvedSrc)) {
    return { ok: false, moved: false, skippedReason: 'download_incomplete' };
  }

  const baseName = path.basename(resolvedSrc);
  if (/mixedmaster/i.test(baseName)) {
    return { ok: true, moved: false, skippedReason: 'ignored_mixed_master_export' };
  }

  const ext = path.extname(baseName).toLowerCase();
  const isPureAudio = ['.wav', '.mp3', '.m4a', '.ogg', '.flac', '.aac'].includes(ext);
  const isLyriaMp4 = ext === '.mp4' && /(lyria|bgm|配乐|四阶|母题|music|score)/i.test(baseName);
  if (!isPureAudio && !isLyriaMp4) {
    return { ok: true, moved: false, skippedReason: 'not_target_audio_format' };
  }

  const srcDir = path.dirname(resolvedSrc);
  const autoDir = getHubAutoAudioDir(projectRootDir);
  rememberBrowserDownloadDir(projectRootDir, srcDir);

  if (path.resolve(srcDir).toLowerCase() === path.resolve(autoDir).toLowerCase()) {
    return {
      ok: true,
      moved: true,
      fileName: baseName,
      destPath: resolvedSrc,
      sourceRemoved: false,
      learnedDir: srcDir,
    };
  }

  const matchesNarHint = matchesExpectedFileHint(baseName, payload.narrationFile);
  const matchesBgmHint = matchesExpectedFileHint(baseName, payload.bgmFile);

  const titlePrefix = String(payload.projectTitle || '')
    .split(/[：:|·\-—\s]/)[0]
    .trim()
    .slice(0, 12);
  const kwTokens = [
    ...(Array.isArray(payload.keywords) ? payload.keywords : []),
    ...(titlePrefix.length >= 2 ? [titlePrefix] : []),
  ]
    .map((k) => k.trim().toLowerCase())
    .filter((k) => k.length >= 2);

  const hasKw =
    kwTokens.length > 0 && kwTokens.some((kw) => baseName.toLowerCase().includes(kw));
  const hasWorkflowAudioTag =
    /(旁白|配音|解说|原声|人声|配乐|四阶|母题|以声定画|charon|lyria|bgm|narration|tts)/i.test(
      baseName
    );

  // 安全防误删护栏：仅剪切来自 Gemini 网页下载、或命中蓝图 expectedAudioAssets、或命中工程名+音轨角色词的音频，绝不动用户的私人普通音乐！
  const isEligibleToCut =
    Boolean(payload.fromGeminiOrigin) ||
    matchesNarHint ||
    matchesBgmHint ||
    (hasKw && hasWorkflowAudioTag) ||
    /^(auto_narration|auto_bgm)\./i.test(baseName);

  if (!isEligibleToCut) {
    return {
      ok: true,
      moved: false,
      skippedReason: 'unrelated_personal_audio_preserved',
      learnedDir: srcDir,
    };
  }

  let cleanTargetName = baseName.replace(/\s*\(\d+\)(?=\.[^.]+$)/, '');
  if (matchesNarHint && payload.narrationFile && path.extname(payload.narrationFile).toLowerCase() === ext) {
    cleanTargetName = path.basename(payload.narrationFile);
  } else if (matchesBgmHint && payload.bgmFile && path.extname(payload.bgmFile).toLowerCase() === ext) {
    cleanTargetName = path.basename(payload.bgmFile);
  }

  const destPath = path.join(autoDir, cleanTargetName);
  const moveRes = await cutMoveFileToAutoAudioWithRetry(resolvedSrc, destPath);
  return {
    ok: moveRes.moved,
    moved: moveRes.moved,
    fileName: cleanTargetName,
    destPath,
    sourceRemoved: moveRes.sourceRemoved,
    learnedDir: srcDir,
  };
}

export function saveTempUploadedBuffer(buf: Buffer, extHint = 'bin'): string {
  const safeExt = String(extHint || 'bin').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'bin';
  const tempId = `tmp_${Date.now()}_${crypto.randomBytes(5).toString('hex')}.${safeExt}`;
  const fullPath = path.join(getHubTempDir(), tempId);
  fs.writeFileSync(fullPath, buf);
  return tempId;
}

export function resolveTempUploadedPath(tempId: string): string | null {
  if (!tempId || !/^tmp_[0-9]+_[a-f0-9]+\.[a-zA-Z0-9]+$/.test(tempId)) {
    return null;
  }
  const fullPath = path.join(getHubTempDir(), tempId);
  return fs.existsSync(fullPath) ? fullPath : null;
}

/**
 * v6.3 立即回收本次 FFmpeg 合成已消费完毕的临时上传媒体 (tmp_*.mp4 / tmp_*.wav)，杜绝 C 盘 Temp 空间累积泄漏
 */
export function removeConsumedTempUploadedFiles(
  tempIds: Array<string | null | undefined>
): number {
  let removed = 0;
  const uniqueIds = new Set(
    (tempIds || []).filter((id): id is string => typeof id === 'string' && id.length > 0)
  );
  for (const id of uniqueIds) {
    const resolved = resolveTempUploadedPath(id);
    if (resolved) {
      try {
        fs.rmSync(resolved, { force: true });
        removed++;
      } catch {
        // Ignore locked or already deleted file
      }
    }
  }
  return removed;
}

/**
 * v6.3 定期清扫超过 maxAgeMs (默认 45 分钟) 的孤立临时缓冲文件与中断作业目录
 */

export interface CachedHarvestClipEntry {
  clipId: string;
  assignedTargetId: string;
  fileName: string;
  storedFile: string;
  naturalDurationSec: number;
  width: number;
  height: number;
  byteLength: number;
  savedAtMs: number;
}

export interface CachedHarvestProjectManifest {
  projectId: string;
  topology: 'per_act' | 'per_shot' | 'single_full';
  autoSpeedAlign?: boolean;
  updatedAtMs: number;
  clips: CachedHarvestClipEntry[];
}

export interface ScannedProjectRenderedOutput {
  mp4Path: string;
  fileName: string;
  folderName: string;
  fileSizeMb: number;
  modifiedAtMs: number;
}

function sanitizeHarvestCacheToken(raw: string, fallback: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 96);
  return cleaned || fallback;
}

export function getHarvestedClipsCacheRootDir(projectRootDir: string): string {
  const dir = path.join(getHubOutputRootDir(projectRootDir), '_harvested_clips');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function saveHarvestedClipToDiskCache(
  projectRootDir: string,
  params: {
    projectId: string;
    clipId?: string;
    replaceByTarget?: boolean;
    assignedTargetId: string;
    fileName: string;
    topology?: 'per_act' | 'per_shot' | 'single_full';
    autoSpeedAlign?: boolean;
    naturalDurationSec?: number;
    width?: number;
    height?: number;
    buffer: Buffer;
  }
): CachedHarvestClipEntry {
  if (!params.buffer || params.buffer.byteLength < 16) {
    throw new Error('Empty harvested video buffer');
  }
  const cacheRoot = getHarvestedClipsCacheRootDir(projectRootDir);
  const safeProj = sanitizeHarvestCacheToken(params.projectId, 'default_project');
  const projDir = path.join(cacheRoot, safeProj);
  fs.mkdirSync(projDir, { recursive: true });

  const resolvedClipId = params.clipId
    ? sanitizeHarvestCacheToken(params.clipId, 'clip_1')
    : sanitizeHarvestCacheToken(params.assignedTargetId, 'shot_1');
  const extMatch = String(params.fileName || '').match(/\.([a-zA-Z0-9]{2,5})$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'mp4';
  const storedFile = `${resolvedClipId}.${ext}`;
  const fullClipPath = path.join(projDir, storedFile);
  fs.writeFileSync(fullClipPath, params.buffer);

  const manifestPath = path.join(projDir, 'manifest.json');
  let manifest: CachedHarvestProjectManifest = {
    projectId: params.projectId,
    topology: params.topology || 'per_shot',
    autoSpeedAlign: params.autoSpeedAlign !== false,
    updatedAtMs: Date.now(),
    clips: [],
  };
  if (fs.existsSync(manifestPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as CachedHarvestProjectManifest;
      if (parsed && Array.isArray(parsed.clips)) {
        manifest = {
          ...parsed,
          topology:
            (parsed.topology as string) === 'full_single' ? 'single_full' : parsed.topology || 'per_shot',
          clips: parsed.clips.map((c) => ({
            ...c,
            clipId: c.clipId || sanitizeHarvestCacheToken(c.assignedTargetId, 'shot_1'),
          })),
        };
      }
    } catch {
      // Overwrite corrupted manifest
    }
  }

  const entry: CachedHarvestClipEntry = {
    clipId: resolvedClipId,
    assignedTargetId: params.assignedTargetId,
    fileName: params.fileName || storedFile,
    storedFile,
    naturalDurationSec: Number(params.naturalDurationSec) > 0 ? Number(params.naturalDurationSec) : 8,
    width: Number(params.width) > 0 ? Number(params.width) : 720,
    height: Number(params.height) > 0 ? Number(params.height) : 1280,
    byteLength: params.buffer.byteLength,
    savedAtMs: Date.now(),
  };

  const replaceTarget = params.replaceByTarget ?? !params.clipId;
  const existingIdx = manifest.clips.findIndex((c) =>
    replaceTarget
      ? c.assignedTargetId === params.assignedTargetId || c.clipId === resolvedClipId
      : c.clipId === resolvedClipId
  );
  if (existingIdx >= 0) {
    const prevStored = manifest.clips[existingIdx].storedFile;
    if (prevStored && prevStored !== storedFile) {
      try {
        fs.rmSync(path.join(projDir, path.basename(prevStored)), { force: true });
      } catch {
        // ignore
      }
    }
    manifest.clips[existingIdx] = entry;
  } else {
    manifest.clips.push(entry);
  }
  if (params.topology) {
    manifest.topology = params.topology;
  }
  if (typeof params.autoSpeedAlign === 'boolean') {
    manifest.autoSpeedAlign = params.autoSpeedAlign;
  }
  manifest.updatedAtMs = entry.savedAtMs;
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

  // Keep at most the 6 most-recently-updated project cache folders so disk stays bounded
  try {
    const dirs = fs
      .readdirSync(cacheRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => {
        const full = path.join(cacheRoot, d.name);
        let mtime = 0;
        try {
          mtime = fs.statSync(path.join(full, 'manifest.json')).mtimeMs;
        } catch {
          try {
            mtime = fs.statSync(full).mtimeMs;
          } catch {
            mtime = 0;
          }
        }
        return { name: d.name, full, mtime };
      })
      .sort((a, b) => b.mtime - a.mtime);
    for (const stale of dirs.slice(6)) {
      if (stale.name !== safeProj) {
        fs.rmSync(stale.full, { recursive: true, force: true });
      }
    }
  } catch {
    // Ignore pruning errors
  }

  return entry;
}

export function syncHarvestedClipsManifestInDiskCache(
  projectRootDir: string,
  params: {
    projectId: string;
    topology: 'per_act' | 'per_shot' | 'single_full';
    autoSpeedAlign?: boolean;
    items: Array<{
      clipId: string;
      assignedTargetId: string;
      fileName?: string;
    }>;
  }
): CachedHarvestProjectManifest | null {
  if (!params.projectId) return null;
  const cacheRoot = getHarvestedClipsCacheRootDir(projectRootDir);
  const safeProj = sanitizeHarvestCacheToken(params.projectId, 'default_project');
  const projDir = path.join(cacheRoot, safeProj);
  const manifestPath = path.join(projDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) return null;

  let existing: CachedHarvestProjectManifest;
  try {
    existing = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as CachedHarvestProjectManifest;
    if (!existing || !Array.isArray(existing.clips)) return null;
  } catch {
    return null;
  }

  const byClipId = new Map<string, CachedHarvestClipEntry>();
  const byTargetId = new Map<string, CachedHarvestClipEntry>();
  for (const c of existing.clips) {
    const cid = c.clipId || sanitizeHarvestCacheToken(c.assignedTargetId, 'shot_1');
    byClipId.set(cid, { ...c, clipId: cid });
    byTargetId.set(c.assignedTargetId, { ...c, clipId: cid });
  }

  const nextClips: CachedHarvestClipEntry[] = [];
  const usedStoredFiles = new Set<string>();

  for (const it of params.items) {
    const safeCid = sanitizeHarvestCacheToken(it.clipId, '');
    const matched = (safeCid && byClipId.get(safeCid)) || byTargetId.get(it.assignedTargetId);
    if (!matched) continue;
    if (usedStoredFiles.has(matched.storedFile)) continue;
    usedStoredFiles.add(matched.storedFile);
    nextClips.push({
      ...matched,
      clipId: safeCid || matched.clipId,
      assignedTargetId: it.assignedTargetId,
      fileName: it.fileName || matched.fileName,
    });
  }

  // Delete orphaned video files removed by the user
  for (const old of existing.clips) {
    if (old.storedFile && !usedStoredFiles.has(old.storedFile)) {
      try {
        fs.rmSync(path.join(projDir, path.basename(old.storedFile)), { force: true });
      } catch {
        // ignore
      }
    }
  }

  if (nextClips.length === 0) {
    try {
      fs.rmSync(projDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
    return null;
  }

  const updated: CachedHarvestProjectManifest = {
    projectId: params.projectId,
    topology: params.topology || existing.topology || 'per_shot',
    autoSpeedAlign:
      typeof params.autoSpeedAlign === 'boolean'
        ? params.autoSpeedAlign
        : existing.autoSpeedAlign !== false,
    updatedAtMs: Date.now(),
    clips: nextClips,
  };
  fs.writeFileSync(manifestPath, JSON.stringify(updated, null, 2), 'utf8');
  return updated;
}

export function clearHarvestedClipsDiskCache(
  projectRootDir: string,
  projectId: string
): boolean {
  if (!projectId) return false;
  const cacheRoot = getHarvestedClipsCacheRootDir(projectRootDir);
  const safeProj = sanitizeHarvestCacheToken(projectId, 'default_project');
  const projDir = path.join(cacheRoot, safeProj);
  if (!fs.existsSync(projDir)) return false;
  try {
    fs.rmSync(projDir, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}

export function listHarvestedClipsFromDiskCache(
  projectRootDir: string,
  projectId: string
): CachedHarvestProjectManifest | null {
  if (!projectId) return null;
  const cacheRoot = getHarvestedClipsCacheRootDir(projectRootDir);
  const safeProj = sanitizeHarvestCacheToken(projectId, 'default_project');
  const projDir = path.join(cacheRoot, safeProj);
  const manifestPath = path.join(projDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as CachedHarvestProjectManifest;
    if (!parsed || !Array.isArray(parsed.clips)) return null;
    const validClips = parsed.clips
      .filter((c) => {
        if (!c || !c.storedFile || path.basename(c.storedFile) !== c.storedFile) return false;
        const fp = path.join(projDir, c.storedFile);
        return fs.existsSync(fp);
      })
      .map((c) => ({
        ...c,
        clipId: c.clipId || sanitizeHarvestCacheToken(c.assignedTargetId, 'shot_1'),
      }));
    if (validClips.length === 0) return null;
    return {
      ...parsed,
      topology:
        (parsed.topology as string) === 'full_single' ? 'single_full' : parsed.topology || 'per_shot',
      clips: validClips,
    };
  } catch {
    return null;
  }
}

export function resolveHarvestedClipDiskPath(
  projectRootDir: string,
  projectId: string,
  storedFile: string
): string | null {
  if (!projectId || !storedFile) return null;
  const safeFile = path.basename(storedFile);
  if (!safeFile || safeFile !== storedFile || safeFile === 'manifest.json') return null;
  const cacheRoot = path.resolve(getHarvestedClipsCacheRootDir(projectRootDir));
  const safeProj = sanitizeHarvestCacheToken(projectId, 'default_project');
  const resolved = path.resolve(cacheRoot, safeProj, safeFile);
  if (!resolved.toLowerCase().startsWith(cacheRoot.toLowerCase() + path.sep.toLowerCase())) {
    return null;
  }
  return fs.existsSync(resolved) ? resolved : null;
}

/**
 * v7.1 扫描 output/ 目录下属于指定工程标题的历史已导出成片 MP4（按最新时间降序），刷新页面也能清晰展示已出片成果
 */
export function scanProjectRenderedOutputs(
  projectRootDir: string,
  projectTitle: string,
  maxResults = 5
): ScannedProjectRenderedOutput[] {
  if (!projectTitle || !projectTitle.trim()) return [];
  const outRoot = getHubOutputRootDir(projectRootDir);
  if (!fs.existsSync(outRoot)) return [];
  const safeStem = sanitizeFileStem(projectTitle);
  if (!safeStem) return [];

  const results: ScannedProjectRenderedOutput[] = [];
  try {
    const dirs = fs.readdirSync(outRoot, { withFileTypes: true });
    for (const d of dirs) {
      if (!d.isDirectory() || d.name.startsWith('_')) continue;
      if (!d.name.includes(safeStem)) continue;
      const folderPath = path.join(outRoot, d.name);
      let files: fs.Dirent[] = [];
      try {
        files = fs.readdirSync(folderPath, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const f of files) {
        if (!f.isFile() || !/\.mp4$/i.test(f.name)) continue;
        const fullMp4 = path.join(folderPath, f.name);
        try {
          const st = fs.statSync(fullMp4);
          if (st.size < 1024) continue;
          results.push({
            mp4Path: fullMp4,
            fileName: f.name,
            folderName: d.name,
            fileSizeMb: Math.round((st.size / (1024 * 1024)) * 100) / 100,
            modifiedAtMs: st.mtimeMs,
          });
        } catch {
          // ignore
        }
      }
    }
  } catch {
    return [];
  }

  results.sort((a, b) => b.modifiedAtMs - a.modifiedAtMs);
  return results.slice(0, Math.max(1, maxResults));
}

export function pruneStaleHubTempFiles(maxAgeMs = 45 * 60 * 1000): number {
  let pruned = 0;
  try {
    const dir = getHubTempDir();
    const now = Date.now();
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const ent of entries) {
      if (!ent.name.startsWith('tmp_') && !ent.name.startsWith('job_')) continue;
      const fullPath = path.join(dir, ent.name);
      try {
        const st = fs.statSync(fullPath);
        if (now - st.mtimeMs >= maxAgeMs) {
          fs.rmSync(fullPath, { recursive: true, force: true });
          pruned++;
        }
      } catch {
        // Ignore concurrent deletion
      }
    }
  } catch {
    // Ignore read errors
  }
  return pruned;
}

export interface FfmpegMasterRenderResult {
  mp4Path: string;
  wavPath: string | null;
  srtPath: string | null;
  jsonPath: string | null;
  outputDir: string;
  encoderUsed: string;
  elapsedMs: number;
  fileSizeMb: number;
}

export interface FfmpegRenderProgressSnapshot {
  jobId: string;
  status: 'running' | 'done' | 'error' | 'cancelled';
  stageIndex: number; // 1..5
  stageTotal: number;
  stageLabel: string;
  percent: number; // 0..100
  detail: string;
  encodedSec: number;
  totalDurationSec: number;
  currentClip: number;
  totalClips: number;
  frame: number;
  speed: string;
  encoderUsed: string;
  startedAtMs: number;
  elapsedMs: number;
  logs: string[];
  result?: FfmpegMasterRenderResult;
  error?: string;
}

interface InternalRenderJobRecord {
  snapshot: FfmpegRenderProgressSnapshot;
  cancelled: boolean;
  activeChildren: Set<ChildProcess>;
}

const renderJobsMap = new Map<string, InternalRenderJobRecord>();
let latestRenderJobId: string | null = null;

function pushJobLog(rec: InternalRenderJobRecord | null, text: string): void {
  const ts = new Date().toTimeString().slice(0, 8);
  const line = `[${ts}] ${text}`;
  if (rec) {
    rec.snapshot.logs.push(line);
    if (rec.snapshot.logs.length > 80) rec.snapshot.logs.shift();
    rec.snapshot.elapsedMs = Date.now() - rec.snapshot.startedAtMs;
  }
  if (process.env.NODE_ENV !== 'test') {
    console.log(`[Flow Studio FFmpeg] ${line}`);
  }
}

export function getFfmpegRenderJobStatus(jobId?: string): FfmpegRenderProgressSnapshot | null {
  const id = jobId && renderJobsMap.has(jobId) ? jobId : latestRenderJobId;
  if (!id) return null;
  const rec = renderJobsMap.get(id);
  if (!rec) return null;
  if (rec.snapshot.status === 'running') {
    rec.snapshot.elapsedMs = Date.now() - rec.snapshot.startedAtMs;
  }
  return {
    ...rec.snapshot,
    logs: [...rec.snapshot.logs],
  };
}

function killChildTreeSafely(child: ChildProcess): void {
  if (process.platform === 'win32' && child.pid) {
    try {
      spawn('taskkill', ['/F', '/T', '/PID', String(child.pid)], {
        stdio: 'ignore',
        windowsHide: true,
      }).unref();
    } catch {
      // ignore
    }
  }
  try {
    child.kill('SIGKILL');
  } catch {
    // ignore
  }
}

export function cancelFfmpegRenderJob(jobId?: string): boolean {
  const id = jobId && renderJobsMap.has(jobId) ? jobId : latestRenderJobId;
  if (!id) return false;
  const rec = renderJobsMap.get(id);
  if (!rec || rec.snapshot.status !== 'running') return false;
  rec.cancelled = true;
  rec.snapshot.status = 'cancelled';
  rec.snapshot.error = '用户已手动终止本次压制任务';
  rec.snapshot.detail = '已终止后台 FFmpeg 进程并清理临时缓冲';
  pushJobLog(rec, '⏹ 已收到手动取消指令，正在终止活跃 FFmpeg 子进程...');
  for (const child of rec.activeChildren) {
    killChildTreeSafely(child);
  }
  rec.activeChildren.clear();
  return true;
}

interface RunFfmpegOptions {
  stepTag?: string;
  stallTimeoutMs?: number;
  activeChildren?: Set<ChildProcess>;
  isCancelled?: () => boolean;
  onProgress?: (info: { encodedSec: number; frame: number; speed: string }) => void;
}

function parseFfmpegOutTimeStr(val: string): number {
  const m = val.trim().match(/^(\d+):(\d+):(\d+(?:\.\d+)?)$/);
  if (!m) return 0;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

function runFfmpegProcess(
  rawArgs: string[],
  opts: RunFfmpegOptions = {}
): Promise<{ stderr: string }> {
  return new Promise((resolve, reject) => {
    if (opts.isCancelled?.()) {
      reject(new Error('压制任务已取消'));
      return;
    }

    const args = rawArgs[0] === '-nostdin' ? rawArgs : ['-nostdin', ...rawArgs];
    const child = spawn('ffmpeg', args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    opts.activeChildren?.add(child);

    let settled = false;
    let lastActivityMs = Date.now();
    const stallLimitMs = Math.max(12_000, opts.stallTimeoutMs ?? 90_000);

    const errChunks: string[] = [];
    let stdoutRemainder = '';
    let latestFrame = 0;
    let latestEncodedSec = 0;
    let latestSpeed = '';

    const watchdog = setInterval(() => {
      if (settled) return;
      if (opts.isCancelled?.()) {
        settled = true;
        clearInterval(watchdog);
        opts.activeChildren?.delete(child);
        killChildTreeSafely(child);
        reject(new Error('压制任务已取消'));
        return;
      }
      if (Date.now() - lastActivityMs > stallLimitMs) {
        settled = true;
        clearInterval(watchdog);
        opts.activeChildren?.delete(child);
        killChildTreeSafely(child);
        const tagPrefix = opts.stepTag ? `[${opts.stepTag}] ` : '';
        const errTail = errChunks.join('').trim().slice(-240);
        const diagTail = errTail ? `（诊断日志: ${errTail}）` : '';
        reject(
          new Error(
            `${tagPrefix}FFmpeg 子进程超过 ${Math.round(stallLimitMs / 1000)}s 无响应或编码器会话阻塞，已触发防卡死保护（最后进度: ${latestFrame} 帧 / ${latestEncodedSec.toFixed(2)}s）${diagTail}`
          )
        );
      }
    }, 1500);

    child.stdout?.on('data', (chunk: Buffer) => {
      lastActivityMs = Date.now();
      if (!opts.onProgress) return;
      stdoutRemainder += chunk.toString('utf8');
      const lines = stdoutRemainder.split(/\r?\n/);
      stdoutRemainder = lines.pop() || '';
      let touched = false;
      for (const line of lines) {
        const eq = line.indexOf('=');
        if (eq <= 0) continue;
        const k = line.slice(0, eq).trim();
        const v = line.slice(eq + 1).trim();
        if (k === 'frame') {
          const fn = parseInt(v, 10);
          if (Number.isFinite(fn) && fn >= 0) {
            latestFrame = fn;
            touched = true;
          }
        } else if (k === 'out_time_us' || k === 'out_time_ms') {
          const us = parseFloat(v);
          if (Number.isFinite(us) && us >= 0) {
            latestEncodedSec = us / 1_000_000;
            touched = true;
          }
        } else if (k === 'out_time' && v && !v.startsWith('N/A') && !v.startsWith('-')) {
          const sec = parseFfmpegOutTimeStr(v);
          if (sec > 0) {
            latestEncodedSec = sec;
            touched = true;
          }
        } else if (k === 'speed' && v && v !== 'N/A') {
          latestSpeed = v;
          touched = true;
        } else if (k === 'progress' && touched) {
          opts.onProgress({
            encodedSec: latestEncodedSec,
            frame: latestFrame,
            speed: latestSpeed,
          });
        }
      }
      if (touched) {
        opts.onProgress({
          encodedSec: latestEncodedSec,
          frame: latestFrame,
          speed: latestSpeed,
        });
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      lastActivityMs = Date.now();
      errChunks.push(chunk.toString('utf8'));
      if (errChunks.length > 120) errChunks.shift();
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearInterval(watchdog);
      opts.activeChildren?.delete(child);
      reject(err);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearInterval(watchdog);
      opts.activeChildren?.delete(child);
      const stderrText = errChunks.join('');
      if (code === 0) {
        resolve({ stderr: stderrText });
      } else {
        const tagPrefix = opts.stepTag ? `[${opts.stepTag}] ` : '';
        reject(new Error(`${tagPrefix}FFmpeg 退出码 ${code}：${stderrText.slice(-700)}`));
      }
    });
  });
}

export interface ProbedMediaStreamInfo {
  durationSec: number;
  fps: number;
  width: number;
  height: number;
  hasAudio: boolean;
}

/**
 * v6.9 当系统未将 ffprobe.exe 加入 PATH 或 Windows Defender 扫描锁导致 ffprobe 超时时，
 * 直接解析 `ffmpeg -hide_banner -i <file>` 输出的 stderr 元信息，确保源时长、原生帧率与原生音轨 100% 精准识别！
 */
export function parseFfmpegStderrMediaInfo(stderrText: string): ProbedMediaStreamInfo {
  const text = String(stderrText || '');
  let durationSec = 0;
  const durMatch = text.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/i);
  if (durMatch) {
    durationSec =
      Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3]);
  }

  let width = 0;
  let height = 0;
  let fps = 24;
  const videoLineMatch = text.match(/Stream\s+#\d+:\d+[^\r\n]*Video:([^\r\n]+)/i);
  if (videoLineMatch) {
    const vLine = videoLineMatch[1];
    const dimMatch = vLine.match(/(?:^|[,\s])(\d{2,5})x(\d{2,5})(?=[,\s]|$)/);
    if (dimMatch) {
      width = Number(dimMatch[1]) || 0;
      height = Number(dimMatch[2]) || 0;
    }
    const fpsMatch = vLine.match(/(\d+(?:\.\d+)?)\s*fps/i) || vLine.match(/(\d+(?:\.\d+)?)\s*tbr/i);
    if (fpsMatch) {
      const rawFps = parseFloat(fpsMatch[1]);
      if (Number.isFinite(rawFps) && rawFps > 0) {
        fps = Math.max(15, Math.min(60, Math.round(rawFps * 100) / 100));
      }
    }
  }

  const hasAudio = /Stream\s+#\d+:\d+[^\r\n]*Audio:/i.test(text);
  return {
    durationSec: Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0,
    fps,
    width,
    height,
    hasAudio,
  };
}

async function probeMediaStreamInfo(filePath: string): Promise<ProbedMediaStreamInfo> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration:stream=codec_type,width,height,r_frame_rate,avg_frame_rate',
        '-of',
        'json',
        filePath,
      ],
      { timeout: 15_000, windowsHide: true }
    );
    const parsed = JSON.parse(stdout) as {
      format?: { duration?: string };
      streams?: Array<{
        codec_type?: string;
        width?: number;
        height?: number;
        r_frame_rate?: string;
        avg_frame_rate?: string;
      }>;
    };
    const dur = parseFloat(parsed.format?.duration || '0');
    const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
    const vStream = streams.find((s) => s.codec_type === 'video');
    const hasAudio = streams.some((s) => s.codec_type === 'audio');

    const parseRate = (rateStr?: string): number => {
      if (!rateStr) return 0;
      const parts = rateStr.split('/');
      if (parts.length === 2) {
        const num = parseFloat(parts[0]);
        const den = parseFloat(parts[1]);
        if (Number.isFinite(num) && Number.isFinite(den) && den > 0) return num / den;
      }
      const direct = parseFloat(rateStr);
      return Number.isFinite(direct) ? direct : 0;
    };

    const rawFps = parseRate(vStream?.avg_frame_rate) || parseRate(vStream?.r_frame_rate) || 24;
    const clampedFps = Math.max(15, Math.min(60, Math.round(rawFps * 100) / 100));

    return {
      durationSec: Number.isFinite(dur) && dur > 0 ? dur : 0,
      fps: clampedFps,
      width: Number(vStream?.width) || 0,
      height: Number(vStream?.height) || 0,
      hasAudio,
    };
  } catch {
    // Fallback to `ffmpeg -i` stderr inspection when ffprobe is absent or temporarily locked
    try {
      await execFileAsync('ffmpeg', ['-nostdin', '-hide_banner', '-i', filePath], {
        timeout: 12_000,
        windowsHide: true,
      });
    } catch (ffErr: unknown) {
      const stderr =
        ffErr && typeof ffErr === 'object' && 'stderr' in ffErr
          ? String((ffErr as { stderr?: unknown }).stderr || '')
          : '';
      if (stderr) {
        return parseFfmpegStderrMediaInfo(stderr);
      }
    }
    return { durationSec: 0, fps: 24, width: 0, height: 0, hasAudio: false };
  }
}

/**
 * 构建 FFmpeg concat 图像序列格式的透明字幕/标题叠加轨（保留导出以兼容历史单元测试）
 */
export function writeOverlayConcatDemuxerFiles(
  workDir: string,
  intervals: OverlayIntervalPayload[],
  fallbackTotalSec: number,
  targetWidth?: number,
  targetHeight?: number
): string {
  const validIntervals =
    Array.isArray(intervals) && intervals.length > 0
      ? intervals
      : [{ durationSec: Math.max(1, fallbackTotalSec), pngBase64: null }];

  let blankW = targetWidth && targetWidth >= 16 ? Math.round(targetWidth) : 0;
  let blankH = targetHeight && targetHeight >= 16 ? Math.round(targetHeight) : 0;
  if (!blankW || !blankH) {
    for (const item of validIntervals) {
      if (item.pngBase64 && item.pngBase64.length > 48) {
        const stripped = item.pngBase64.replace(/^data:image\/png;base64,/i, '');
        const buf = Buffer.from(stripped.slice(0, 64), 'base64');
        if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50) {
          blankW = buf.readUInt32BE(16);
          blankH = buf.readUInt32BE(20);
          break;
        }
      }
    }
  }
  if (!blankW || !blankH) {
    blankW = 720;
    blankH = 1280;
  }

  const blankPath = path.join(workDir, 'ov_blank.png');
  fs.writeFileSync(blankPath, createTransparentRgbaPng(blankW, blankH));

  const uniquePngMap = new Map<string, string>();
  const lines: string[] = ['ffconcat version 1.0'];
  let lastFilePath = blankPath;

  let idx = 0;
  for (const item of validIntervals) {
    const dur = Math.max(0.04, Number(item.durationSec) || 0.04);
    let imgPath = blankPath;

    if (item.pngBase64 && item.pngBase64.length > 32) {
      const stripped = item.pngBase64.replace(/^data:image\/png;base64,/i, '');
      const hash = crypto.createHash('sha1').update(stripped).digest('hex').slice(0, 16);
      const existing = uniquePngMap.get(hash);
      if (existing) {
        imgPath = existing;
      } else {
        idx++;
        imgPath = path.join(workDir, `ov_${String(idx).padStart(3, '0')}.png`);
        fs.writeFileSync(imgPath, Buffer.from(stripped, 'base64'));
        uniquePngMap.set(hash, imgPath);
      }
    }

    const posixPath = imgPath.replace(/\\/g, '/').replace(/'/g, "'\\''");
    lines.push(`file '${posixPath}'`);
    lines.push(`duration ${dur.toFixed(4)}`);
    lastFilePath = imgPath;
  }

  const lastPosix = lastFilePath.replace(/\\/g, '/').replace(/'/g, "'\\''");
  lines.push(`file '${lastPosix}'`);

  const concatTxtPath = path.join(workDir, 'overlay_timeline.ffconcat');
  fs.writeFileSync(concatTxtPath, lines.join('\n') + '\n', 'utf8');
  return concatTxtPath;
}

interface ActiveOverlayWindow {
  startSec: number;
  endSec: number;
  pngPath: string;
}

/**
 * v6.9 提取去重后的非空 RGBA PNG 透明字幕/标题时间窗并合并相邻重复帧，
 * 供各分镜按局部时间轴单帧直叠（彻底绕过 FFmpeg 7.x overlay_timeline.ffconcat 多图序列分离器开销与死锁隐患！）
 */
function extractActiveOverlayWindows(
  workDir: string,
  intervals: OverlayIntervalPayload[]
): ActiveOverlayWindow[] {
  const activeWindows: ActiveOverlayWindow[] = [];
  const uniquePngMap = new Map<string, string>();
  let cursorSec = 0;
  let fileIdx = 0;

  for (const item of Array.isArray(intervals) ? intervals : []) {
    const dur = Math.max(0.02, Number(item.durationSec) || 0.04);
    const winStart = cursorSec;
    const winEnd = cursorSec + dur;
    cursorSec = winEnd;

    if (item.pngBase64 && item.pngBase64.length > 32) {
      const stripped = item.pngBase64.replace(/^data:image\/png;base64,/i, '');
      const hash = crypto.createHash('sha1').update(stripped).digest('hex').slice(0, 16);
      let pngPath = uniquePngMap.get(hash);
      if (!pngPath) {
        fileIdx++;
        pngPath = path.join(workDir, `ov_${String(fileIdx).padStart(3, '0')}.png`);
        fs.writeFileSync(pngPath, Buffer.from(stripped, 'base64'));
        uniquePngMap.set(hash, pngPath);
      }
      const prev = activeWindows[activeWindows.length - 1];
      if (prev && prev.pngPath === pngPath && Math.abs(prev.endSec - winStart) < 0.002) {
        prev.endSec = winEnd;
      } else {
        activeWindows.push({ startSec: winStart, endSec: winEnd, pngPath });
      }
    }
  }
  return activeWindows;
}

function appendUnifiedH264EncoderArgs(
  args: string[],
  encoder: FfmpegProbeInfo['preferredEncoder'],
  shortEdge: number,
  gop: number
): void {
  const bitrate = shortEdge <= 760 ? '8M' : '14M';
  if (encoder === 'h264_nvenc') {
    args.push(
      '-c:v',
      'h264_nvenc',
      '-preset',
      'p4',
      '-rc',
      'vbr',
      '-cq',
      '20',
      '-b:v',
      bitrate,
      '-profile:v',
      'high',
      '-bf',
      '0',
      '-g',
      String(gop)
    );
  } else if (encoder === 'h264_qsv') {
    args.push(
      '-c:v',
      'h264_qsv',
      '-global_quality',
      '21',
      '-b:v',
      bitrate,
      '-profile:v',
      'high',
      '-bf',
      '0',
      '-g',
      String(gop)
    );
  } else if (encoder === 'h264_amf') {
    args.push(
      '-c:v',
      'h264_amf',
      '-quality',
      'balanced',
      '-b:v',
      bitrate,
      '-profile:v',
      'high',
      '-g',
      String(gop)
    );
  } else {
    args.push(
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '19',
      '-profile:v',
      'high',
      '-bf',
      '0',
      '-g',
      String(gop)
    );
  }
}

/**
 * 启动异步后台 FFmpeg 压制任务并立即返回 jobId（前端每 250ms 轮询实时百分比、当前分镜、帧率倍速与诊断日志）
 */
export function startFfmpegMasterRenderJob(
  projectRootDir: string,
  req: FfmpegMasterRenderRequest
): FfmpegRenderProgressSnapshot {
  if (latestRenderJobId) {
    const prev = renderJobsMap.get(latestRenderJobId);
    if (prev && prev.snapshot.status === 'running') {
      cancelFfmpegRenderJob(latestRenderJobId);
    }
  }

  const jobId = `ffjob_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const totalClips = Array.isArray(req.segments) && req.segments.length > 0 ? req.segments.length : 1;
  const totalDur = Math.max(1, Number(req.totalDurationSec) || 10);

  const rec: InternalRenderJobRecord = {
    cancelled: false,
    activeChildren: new Set(),
    snapshot: {
      jobId,
      status: 'running',
      stageIndex: 4,
      stageTotal: 5,
      stageLabel: '分镜硬件压制与字幕直烧',
      percent: 36,
      detail: `已接收 ${totalClips} 条分镜与混音母带，正在探测硬件编码器...`,
      encodedSec: 0,
      totalDurationSec: totalDur,
      currentClip: 0,
      totalClips,
      frame: 0,
      speed: '',
      encoderUsed: 'probing',
      startedAtMs: Date.now(),
      elapsedMs: 0,
      logs: [],
    },
  };

  if (renderJobsMap.size > 16) {
    const oldest = renderJobsMap.keys().next().value;
    if (oldest) renderJobsMap.delete(oldest);
  }
  renderJobsMap.set(jobId, rec);
  latestRenderJobId = jobId;
  pushJobLog(rec, `🚀 启动本地压制作业 ${jobId}（共 ${totalClips} 镜 · 目标时长 ${totalDur.toFixed(2)}s · v7.0 零闪帧变速纪实管线）`);

  void renderMasterMp4WithLocalFfmpeg(projectRootDir, req, rec)
    .then((result) => {
      if (rec.cancelled) return;
      rec.snapshot.status = 'done';
      rec.snapshot.stageIndex = 5;
      rec.snapshot.stageLabel = '成片压制完成';
      rec.snapshot.percent = 100;
      rec.snapshot.encodedSec = totalDur;
      rec.snapshot.encoderUsed = result.encoderUsed;
      rec.snapshot.elapsedMs = result.elapsedMs;
      rec.snapshot.result = result;
      rec.snapshot.detail = `🎉 压制成功 (${result.fileSizeMb} MB · ${(result.elapsedMs / 1000).toFixed(1)}s) → ${result.mp4Path}`;
      pushJobLog(rec, rec.snapshot.detail);
    })
    .catch((err) => {
      if (rec.cancelled) return;
      const msg = err instanceof Error ? err.message : '未知压制错误';
      rec.snapshot.status = 'error';
      rec.snapshot.error = msg;
      rec.snapshot.detail = `❌ 压制失败：${msg}`;
      pushJobLog(rec, rec.snapshot.detail);
    });

  return { ...rec.snapshot, logs: [...rec.snapshot.logs] };
}

/**
 * Win11 本地原生硬件加速 FFmpeg H.264 MP4 母带合成主引擎
 * v6.9 根治 FFmpeg 7.1.1 调度器死锁架构：
 * 1) 100% 移除 FFmpeg 7.x 存在上游死锁缺陷的滤镜（用 -stream_loop -1 + 精确采样静音底轨替代）；
 * 2) 阶段 4 直接在每个分镜切片上单帧直叠对应时间窗的 RGBA 标题/字幕图层，并用 GPU (h264_nvenc) 一次性编码为 CFR .mov (H.264 -bf 0 + 无损 48kHz PCM)；
 * 3) 阶段 5 采用 `-c:v copy` 毫秒级流拷贝视频轨 + 三轨满幅混音 (100% 原声旁白 + 100% 四阶配乐 + 100% Flow 原生立体声音效)，全程输出 `-progress pipe:1` 帧级实时遥测！
 */
export async function renderMasterMp4WithLocalFfmpeg(
  projectRootDir: string,
  req: FfmpegMasterRenderRequest,
  jobRec: InternalRenderJobRecord | null = null
): Promise<FfmpegMasterRenderResult> {
  const startedAt = Date.now();
  const probe = await probeLocalFfmpegCapabilities();
  if (!probe.available) {
    throw new Error(
      '本地未检测到 FFmpeg 可执行程序。请先双击项目根目录的「1_首次安装环境与FFmpeg自检.bat」一键安装 FFmpeg。'
    );
  }

  const outW = Math.max(360, Math.round((Number(req.width) || 1280) / 2) * 2);
  const outH = Math.max(360, Math.round((Number(req.height) || 720) / 2) * 2);
  const shortEdge = Math.min(outW, outH);
  const requestedFps = Number(req.fps) || 0;
  const sfxPercent =
    typeof req.nativeVideoSfxVolumePercent === 'number' && Number.isFinite(req.nativeVideoSfxVolumePercent)
      ? Math.max(0, Math.min(200, req.nativeVideoSfxVolumePercent))
      : 100;
  const sfxLinearGain = sfxPercent / 100;
  const totalDur = Math.max(1, Number(req.totalDurationSec) || 10);
  const safeStem = sanitizeFileStem(req.projectTitle);

  if (jobRec) {
    jobRec.snapshot.encoderUsed = probe.preferredEncoder;
    pushJobLog(
      jobRec,
      `已就绪编码器: ${probe.preferredEncoder} · 输出规格: ${outW}×${outH} · 原片音效: ${sfxPercent}%`
    );
  }

  const workDir = fs.mkdtempSync(path.join(getHubTempDir(), 'job_'));

  try {
    const srcWav = req.masterWavTempId ? resolveTempUploadedPath(req.masterWavTempId) : null;

    const segments =
      Array.isArray(req.segments) && req.segments.length > 0
        ? req.segments
        : [
            {
              shotId: 'shot-1',
              globalIndex: 1,
              actIndex: 1,
              effectiveDurationSec: totalDur,
              playbackRate: 1,
              videoTempId: null,
              videoOffsetInFileSec: 0,
            },
          ];

    // 0.9 v7.4.3 磁盘持久仓零丢帧直连兜底：当浏览器后台标签页被省电冻结/丢弃导致前端未上传临时分镜 (videoTempId 为空) 时，
    // 直接从本地 output/_harvested_clips/<projectId>/ 持久仓按分镜 ID 或序号挂载原片，彻底杜绝合成出 #0D1322 无画面黑底空视频！
    const resolveDiskCachedManifestForJob = (): CachedHarvestProjectManifest | null => {
      if (req.projectId) {
        const exact = listHarvestedClipsFromDiskCache(projectRootDir, req.projectId);
        if (exact && exact.clips.length > 0) return exact;
      }
      if (segments.length > 1) {
        try {
          const cacheRoot = getHarvestedClipsCacheRootDir(projectRootDir);
          const dirs = fs
            .readdirSync(cacheRoot, { withFileTypes: true })
            .filter((d) => d.isDirectory())
            .map((d) => {
              const mPath = path.join(cacheRoot, d.name, 'manifest.json');
              let mtime = 0;
              try {
                mtime = fs.statSync(mPath).mtimeMs;
              } catch {
                mtime = 0;
              }
              return { name: d.name, mtime };
            })
            .filter((d) => d.mtime > 0)
            .sort((a, b) => b.mtime - a.mtime);
          for (const d of dirs) {
            const cand = listHarvestedClipsFromDiskCache(projectRootDir, d.name);
            if (cand && cand.clips.length === segments.length) {
              return cand;
            }
          }
        } catch {
          // ignore cache scan errors
        }
      }
      return null;
    };

    const diskFallbackManifest = segments.some((s) => !s.videoTempId || !resolveTempUploadedPath(s.videoTempId))
      ? resolveDiskCachedManifestForJob()
      : null;

    const resolveSegmentSourceVideoPath = (seg: FfmpegSegmentPlanPayload, segIdx: number): string | null => {
      const fromTemp = seg.videoTempId ? resolveTempUploadedPath(seg.videoTempId) : null;
      if (fromTemp) return fromTemp;
      if (!diskFallbackManifest || diskFallbackManifest.clips.length === 0) return null;
      const posAliasA = `shot-${segIdx + 1}`;
      const posAliasB = seg.globalIndex ? `shot-${seg.globalIndex}` : posAliasA;
      const actAlias = `act-${seg.actIndex || 1}`;
      const hit =
        (seg.shotId ? diskFallbackManifest.clips.find((c) => c.assignedTargetId === seg.shotId) : undefined) ||
        diskFallbackManifest.clips.find(
          (c) => c.assignedTargetId === posAliasA || c.assignedTargetId === posAliasB
        ) ||
        (diskFallbackManifest.topology === 'per_act'
          ? diskFallbackManifest.clips.find((c) => c.assignedTargetId === actAlias)
          : undefined) ||
        (diskFallbackManifest.clips.length === segments.length ? diskFallbackManifest.clips[segIdx] : undefined);
      if (!hit) return null;
      return resolveHarvestedClipDiskPath(projectRootDir, diskFallbackManifest.projectId, hit.storedFile);
    };

    const preResolvedSegPaths = segments.map((seg, idx) => resolveSegmentSourceVideoPath(seg, idx));
    const realResolvedVideoCount = preResolvedSegPaths.filter(Boolean).length;
    if (req.requireRealVideos && realResolvedVideoCount === 0) {
      throw new Error(
        `当前未检测到任何已回传落盘的真实分镜视频（0/${segments.length} 镜有画面），已自动拦截导出无画面黑底视频！请在侧边栏或工作台点击「从 Google Flow 一键收片回传」后再合成。`
      );
    }
    if (diskFallbackManifest && realResolvedVideoCount > 0 && jobRec) {
      const fromDiskCount = segments.filter(
        (s, idx) => (!s.videoTempId || !resolveTempUploadedPath(s.videoTempId)) && Boolean(preResolvedSegPaths[idx])
      ).length;
      if (fromDiskCount > 0) {
        pushJobLog(
          jobRec,
          `⚡ 磁盘持久仓自愈生效：已直接从 output/_harvested_clips/${diskFallbackManifest.projectId}/ 零损耗挂载 ${fromDiskCount}/${segments.length} 条原片！`
        );
      }
    }

    // 1. 预先探测所有源分镜真实时长、原生帧率与音轨（内置 ffprobe 15s 防扫毒超时 + ffmpeg -i 兜底解析）
    const streamInfoCache = new Map<string, ProbedMediaStreamInfo>();
    let detectedSourceFps = 0;
    for (let sIdx = 0; sIdx < segments.length; sIdx++) {
      if (jobRec?.cancelled) throw new Error('压制任务已取消');
      const p = preResolvedSegPaths[sIdx];
      if (p && !streamInfoCache.has(p)) {
        const info = await probeMediaStreamInfo(p);
        streamInfoCache.set(p, info);
        if (!detectedSourceFps && info.fps >= 15) {
          detectedSourceFps = info.fps;
        }
      }
    }
    const fps =
      requestedFps > 0
        ? Math.max(15, Math.min(60, Math.round(requestedFps * 100) / 100))
        : detectedSourceFps || 24;
    const gop = Math.max(12, Math.round(fps));
    const timescale = Math.max(12_000, Math.round(fps * 1000));

    // 2. 构建无累积舍入误差的全局帧守恒网格（确保 20 镜拼接后总帧数与总音频采样数 0.000ms 零漂移！）
    let cumNominalSec = 0;
    const segmentGrid = segments.map((seg, idx) => {
      const rawDur = Math.max(0.2, Number(seg.effectiveDurationSec) || 5);
      const startFrame = Math.round(cumNominalSec * fps);
      cumNominalSec += rawDur;
      const endFrame = Math.max(startFrame + 1, Math.round(cumNominalSec * fps));
      const segFrames = endFrame - startFrame;
      const exactSegDur = segFrames / fps;
      const shotStartSec = startFrame / fps;
      const shotEndSec = endFrame / fps;
      return { seg, idx, segFrames, exactSegDur, shotStartSec, shotEndSec };
    });
    const exactGridTotalDur =
      segmentGrid.length > 0 ? segmentGrid[segmentGrid.length - 1].shotEndSec : totalDur;

    // 3. 提取去重后的非空 RGBA PNG 字幕与章节标题时间窗
    const activeOverlays = extractActiveOverlayWindows(workDir, req.overlayIntervals);

    // 3.5 v7.0 根治转场 1 帧闪回 + 专业纪录片「直切 / 零闪回光学叠化 / 乐章黑场呼吸」三模态选择性转场网格：
    //     - 根治 v6.9 叠化末尾闪 1 帧上镜画面根因：
    //       1) 叠化源流 [xf_next] 采样增加 +0.25s 缓冲帧余量（绝不在末帧提前触发 EOF）；
    //       2) Alpha 渐显时长精确锁定为 `(curDissolveFrames - 1) / fps`，确保第 i 镜最后一帧严格达到 100.0% 下一镜不透明度（0.0% 上一镜残留）；
    //       3) overlay 强制使用 `eof_action=repeat`（严禁 `eof_action=pass` 回落显示底层上一镜！）；
    //       4) 第 i+1 镜起始偏移顺延 `(curDissolveFrames / fps) * rate`，实现帧级单调连续接力！
    //     - 支持分镜级 `transitionToNext`: 'cut' (0帧利落硬切 + 35ms防爆音) | 'dissolve' (9帧=0.375s@24fps零闪回叠化) | 'dip_dark' (跨章乐章黑场呼吸)。
    const baseDissolveFrames = Math.max(6, Math.round(fps * 0.375));

    interface ResolvedSegSourceMeta {
      srcVideoPath: string | null;
      srcTotalDur: number;
      hasUsableSourceAudio: boolean;
      rate: number;
      needRate: boolean;
      baseStartOffset: number;
    }

    const resolvedSources: ResolvedSegSourceMeta[] = [];
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const srcVideoPath = preResolvedSegPaths[i] || null;
      if (srcVideoPath) {
        const srcInfo =
          streamInfoCache.get(srcVideoPath) || (await probeMediaStreamInfo(srcVideoPath));
        streamInfoCache.set(srcVideoPath, srcInfo);
        const srcTotalDur = srcInfo.durationSec;
        const hasUsableSourceAudio = Boolean(srcInfo.hasAudio && sfxLinearGain > 0.001);
        const rate = Math.max(0.28, Math.min(2.0, Number(seg.playbackRate) || 1));
        const needRate = Math.abs(rate - 1.0) >= 0.005;
        const baseStartOffset = Math.max(
          0,
          srcTotalDur > 0.4
            ? Math.min(Number(seg.videoOffsetInFileSec) || 0, Math.max(0, srcTotalDur - 0.25))
            : Number(seg.videoOffsetInFileSec) || 0
        );
        resolvedSources.push({
          srcVideoPath,
          srcTotalDur,
          hasUsableSourceAudio,
          rate,
          needRate,
          baseStartOffset,
        });
      } else {
        resolvedSources.push({
          srcVideoPath: null,
          srcTotalDur: 0,
          hasUsableSourceAudio: false,
          rate: 1.0,
          needRate: false,
          baseStartOffset: 0,
        });
      }
    }

    const resolvedTransitionModes: ('cut' | 'dissolve' | 'dip_dark')[] = segments.map((seg, i) => {
      if (i >= segments.length - 1) return 'dip_dark';
      const nextSeg = segments[i + 1];
      const sameAct = (seg.actIndex || 1) === (nextSeg.actIndex || 1);
      const explicit = seg.transitionToNext;
      if (explicit === 'cut') return 'cut';
      if (explicit === 'dip_dark') return 'dip_dark';
      const canPhysicallyDissolve = Boolean(
        resolvedSources[i].srcVideoPath &&
        resolvedSources[i + 1].srcVideoPath &&
        segmentGrid[i].exactSegDur >= 1.1 &&
        segmentGrid[i + 1].exactSegDur >= 1.1
      );
      if (explicit === 'dissolve') {
        return canPhysicallyDissolve ? 'dissolve' : sameAct ? 'cut' : 'dip_dark';
      }
      // 未显式指定 transitionToNext 时保持向下兼容：跨幕默认 dip_dark，同幕实拍默认零闪回光学叠化
      if (!sameAct) return 'dip_dark';
      return canPhysicallyDissolve ? 'dissolve' : 'cut';
    });

    const dissolveFramesToNext: number[] = segments.map((_, i) => {
      if (resolvedTransitionModes[i] !== 'dissolve' || i >= segments.length - 1) return 0;
      const maxSafe = Math.floor(
        Math.min(segmentGrid[i].segFrames, segmentGrid[i + 1].segFrames) * 0.42
      );
      return maxSafe >= 4 ? Math.min(baseDissolveFrames, maxSafe) : 0;
    });

    // v7.3 实拍视频零重播硬门禁：
    // 对所有真实 Flow 视频片段 (srcTotalDur >= 1.8s)，结合本镜精确声长与前导叠化帧消耗，自动钳制单程最大允许速率，
    // 从数学根源上确保 (srcTotalDur - startOffset) / rate >= exactSegDur + 0.21，100% 杜绝跳回 0.00s 重放第二遍！
    for (let i = 0; i < segments.length; i++) {
      const meta = resolvedSources[i];
      if (!meta.srcVideoPath || meta.srcTotalDur < 1.8) continue;
      const availSrcSec = Math.max(0, meta.srcTotalDur - meta.baseStartOffset);
      if (availSrcSec < 1.8) continue;
      const prevDissolveSec = (i > 0 ? dissolveFramesToNext[i - 1] : 0) / fps;
      const maxSinglePassRate =
        availSrcSec / (segmentGrid[i].exactSegDur + prevDissolveSec + 0.22);
      if (meta.rate > maxSinglePassRate) {
        meta.rate = Math.max(0.28, Math.floor(maxSinglePassRate * 995) / 1000);
        meta.needRate = Math.abs(meta.rate - 1.0) >= 0.005;
      }
    }

    const buildFfmpegAtempoFilters = (playbackRate: number): string[] => {
      const clamped = Math.max(0.28, Math.min(2.0, playbackRate));
      if (clamped >= 0.5) {
        return [`atempo=${clamped.toFixed(5)}`];
      }
      const stage = Math.max(0.5, Math.sqrt(clamped));
      return [`atempo=${stage.toFixed(5)}`, `atempo=${stage.toFixed(5)}`];
    };

    // 阶段 4/5 (36% -> 88%)：零死锁分镜标准化 + 电影级光学柔切转场 + 分镜级单帧字幕直烧 + GPU 硬件直编 CFR .mov
    const normalizedSegPaths = new Array<string>(segments.length);
    const segProgressSec = new Float64Array(segments.length);
    const segFramesDone = new Int32Array(segments.length);
    let completedSegs = 0;
    let activeSegmentEncoder: FfmpegProbeInfo['preferredEncoder'] = probe.preferredEncoder;
    const encodersUsedSet = new Set<FfmpegProbeInfo['preferredEncoder']>();

    const updateLiveStage4Telemetry = (activeClipIdx: number, speed: string) => {
      if (!jobRec || jobRec.cancelled) return;
      let sumSec = 0;
      let sumFrames = 0;
      for (let k = 0; k < segments.length; k++) {
        sumSec += segProgressSec[k];
        sumFrames += segFramesDone[k];
      }
      const clampedSec = Math.min(exactGridTotalDur, sumSec);
      const ratio = Math.min(1, clampedSec / Math.max(0.5, exactGridTotalDur));
      const pct = Math.min(88, Math.max(36, Math.round(36 + ratio * 52)));
      const speedBadge = speed ? ` · 速度 ${speed}` : '';
      const dispShotNum = segments[activeClipIdx]?.globalIndex || activeClipIdx + 1;

      jobRec.snapshot.stageIndex = 4;
      jobRec.snapshot.stageLabel = `${activeSegmentEncoder} 柔切转场与字幕直烧`;
      jobRec.snapshot.encoderUsed = activeSegmentEncoder;
      jobRec.snapshot.encodedSec = Math.round(clampedSec * 10) / 10;
      jobRec.snapshot.frame = sumFrames;
      if (speed) jobRec.snapshot.speed = speed;
      jobRec.snapshot.percent = pct;
      jobRec.snapshot.detail = `正在 ${activeSegmentEncoder} 压制镜 #${dispShotNum}（已完成 ${completedSegs}/${segments.length} 镜 · ${clampedSec.toFixed(1)}s / ${exactGridTotalDur.toFixed(1)}s${speedBadge}）`;
    };

    const runSingleSegmentEncodeAttempt = async (
      i: number,
      encoderToUse: FfmpegProbeInfo['preferredEncoder']
    ): Promise<string> => {
      if (jobRec?.cancelled) throw new Error('压制任务已取消');
      const { seg, exactSegDur, shotStartSec, shotEndSec } = segmentGrid[i];
      const exactSamples = Math.max(480, Math.round(exactSegDur * 48000));
      const segOutPath = path.join(workDir, `seg_${String(i + 1).padStart(3, '0')}.mov`);

      const curMeta = resolvedSources[i];
      const { srcVideoPath, srcTotalDur, hasUsableSourceAudio, rate, needRate } = curMeta;
      const prevDissolveFrames = i > 0 ? dissolveFramesToNext[i - 1] : 0;
      const curDissolveFrames = dissolveFramesToNext[i];
      const prevDissolveDurSec = prevDissolveFrames / fps;
      const curDissolveDurSec = curDissolveFrames / fps;
      const hasTailDissolve = curDissolveFrames > 0;
      const nextMeta = hasTailDissolve ? resolvedSources[i + 1] : null;

      // 若上一镜末尾已光学叠化了本镜开头的 prevDissolveFrames (第 0..N-1 帧)，则本镜精准从第 N 帧 (prevDissolveDurSec*rate) 无缝接续！
      const rawShiftedStart =
        curMeta.baseStartOffset + (prevDissolveFrames > 0 ? prevDissolveDurSec * rate : 0);
      const startOffset =
        srcTotalDur > 0.45
          ? rawShiftedStart < srcTotalDur - 0.2
            ? rawShiftedStart
            : rawShiftedStart % Math.max(0.25, srcTotalDur)
          : curMeta.baseStartOffset;

      // 筛选落在本分镜时间窗内的透明标题与字幕 PNG（转换为分镜局部时间戳 0..exactSegDur）
      const shotOverlays = activeOverlays
        .filter((ov) => ov.endSec > shotStartSec + 0.008 && ov.startSec < shotEndSec - 0.008)
        .map((ov) => ({
          localStart: Math.max(0, ov.startSec - shotStartSec),
          localEnd: Math.min(exactSegDur, ov.endSec - shotStartSec),
          pngPath: ov.pngPath,
        }))
        .filter((ov) => ov.localEnd - ov.localStart >= 0.015);

      const args: string[] = [
        '-y',
        '-hide_banner',
        '-loglevel',
        'warning',
        '-progress',
        'pipe:1',
        '-nostats',
      ];

      if (srcVideoPath) {
        const availAfterRate =
          srcTotalDur > 0.2 ? Math.max(0, srcTotalDur - startOffset) / rate : 0;
        const needsLoop = srcTotalDur <= 0.2 || availAfterRate < exactSegDur + 0.2;
        const inputReadCapSec = Math.max(0.8, exactSegDur * rate + 0.45);

        if (needsLoop) {
          args.push('-stream_loop', '-1');
        }
        if (startOffset > 0.005) {
          args.push('-ss', startOffset.toFixed(3));
        }
        args.push('-t', inputReadCapSec.toFixed(3), '-i', srcVideoPath);
      } else {
        const bgHex = /^#[0-9a-fA-F]{6}$/.test(seg.bgHexColor || '')
          ? seg.bgHexColor!
          : '#0D1322';
        args.push(
          '-f',
          'lavfi',
          '-i',
          `color=c=${bgHex}:s=${outW}x${outH}:r=${fps}:d=${(exactSegDur + 0.2).toFixed(4)}`
        );
      }

      // 输入 #1：精确长度立体声静音基准轨（无需 apad 即可确保 48kHz PCM 采样数 100% 严丝合缝）
      args.push(
        '-f',
        'lavfi',
        '-t',
        (exactSegDur + 0.2).toFixed(4),
        '-i',
        'anullsrc=channel_layout=stereo:sample_rate=48000'
      );

      // 输入 #2（可选，仅光学叠化分镜挂载）：下一镜开头预览帧，额外预留 +0.55s 读取余量确保绝不提前断流闪帧
      if (hasTailDissolve && nextMeta && nextMeta.srcVideoPath) {
        const nextAvail =
          nextMeta.srcTotalDur > 0.2
            ? Math.max(0, nextMeta.srcTotalDur - nextMeta.baseStartOffset) / nextMeta.rate
            : 0;
        const nextNeedLoop =
          nextMeta.srcTotalDur <= 0.2 || nextAvail < curDissolveDurSec + 0.35;
        const nextCapSec = Math.max(0.75, (curDissolveDurSec + 0.35) * nextMeta.rate + 0.35);
        if (nextNeedLoop) {
          args.push('-stream_loop', '-1');
        }
        if (nextMeta.baseStartOffset > 0.005) {
          args.push('-ss', nextMeta.baseStartOffset.toFixed(3));
        }
        args.push('-t', nextCapSec.toFixed(3), '-i', nextMeta.srcVideoPath);
      }

      const firstOverlayInputIdx = hasTailDissolve && nextMeta?.srcVideoPath ? 3 : 2;
      for (const ov of shotOverlays) {
        args.push('-i', ov.pngPath);
      }

      // 跨章乐章边界 (dip_dark) 与片头/片尾柔和呼吸黑场（仅对 >=2.2s 镜头启用；直切 'cut' 与光学叠化 'dissolve' 零黑场遮罩）
      const chapterFadeFilters: string[] = [];
      if (exactSegDur >= 2.2) {
        const isFirstShot = i === 0;
        const isLastShot = i === segments.length - 1;
        const prevWasDipDark = i > 0 && resolvedTransitionModes[i - 1] === 'dip_dark';
        const curIsDipDark = !isLastShot && resolvedTransitionModes[i] === 'dip_dark';

        if (isFirstShot) {
          chapterFadeFilters.push('fade=t=in:st=0:d=0.30');
        } else if (prevWasDipDark) {
          chapterFadeFilters.push('fade=t=in:st=0:d=0.30');
        }
        if (isLastShot) {
          chapterFadeFilters.push(
            `fade=t=out:st=${Math.max(0, exactSegDur - 0.48).toFixed(4)}:d=0.48`
          );
        } else if (curIsDipDark) {
          chapterFadeFilters.push(
            `fade=t=out:st=${Math.max(0, exactSegDur - 0.34).toFixed(4)}:d=0.34`
          );
        }
      }

      const filterParts: string[] = [];
      const ptsFactor = (1 / rate).toFixed(5);
      const needSmoothSlowMoInterp = Boolean(srcVideoPath && rate < 0.86 && srcTotalDur >= 1.8);
      const baseVf = srcVideoPath
        ? [
            `scale=${outW}:${outH}:force_original_aspect_ratio=increase`,
            `crop=${outW}:${outH}`,
            'setsar=1',
            ...(needRate ? [`setpts=${ptsFactor}*(PTS-STARTPTS)`] : []),
            ...(needSmoothSlowMoInterp
              ? [`framerate=fps=${fps}:interp_start=16:interp_end=240:scene=100`]
              : []),
            `fps=${fps}`,
            'format=yuv420p',
            ...chapterFadeFilters,
          ].join(',')
        : ['setsar=1,format=yuv420p', ...chapterFadeFilters].join(',');

      const preOverlayLabel = shotOverlays.length === 0 ? '[outv]' : '[v0]';

      if (hasTailDissolve && nextMeta && nextMeta.srcVideoPath) {
        const nextPtsFactor = (1 / nextMeta.rate).toFixed(5);
        const dissolveStartFrame = Math.max(0, segmentGrid[i].segFrames - curDissolveFrames);
        const dissolveStartSec = dissolveStartFrame / fps;
        // 关键零闪帧公式：在 curDissolveFrames 帧窗口的第 (N-1) 帧（即本镜最后一帧）精确抵达 alpha=1.0 (100% 下一镜)，
        // 同时给 trim 预留 +0.25s 缓冲帧并配合 eof_action=repeat，彻底杜绝末帧回落显示上一镜！
        const fadeRampDurSec = Math.max(1 / fps, (curDissolveFrames - 1) / fps);
        const trimCushionSec = curDissolveDurSec + 0.25;
        const enableGateSec = Math.max(0, dissolveStartSec - 0.0005);
        const nextVf = [
          ...(nextMeta.needRate ? [`setpts=${nextPtsFactor}*(PTS-STARTPTS)`] : []),
          `scale=${outW}:${outH}:force_original_aspect_ratio=increase`,
          `crop=${outW}:${outH}`,
          'setsar=1',
          `fps=${fps}`,
          `trim=duration=${trimCushionSec.toFixed(6)}`,
          'setpts=PTS-STARTPTS',
          'format=rgba',
          `fade=t=in:st=0:d=${fadeRampDurSec.toFixed(6)}:alpha=1`,
          `setpts=PTS+${dissolveStartSec.toFixed(6)}/TB`,
        ].join(',');

        filterParts.push(`[0:v]${baseVf}[basev]`);
        filterParts.push(`[2:v]${nextVf}[xf_next]`);
        filterParts.push(
          `[basev][xf_next]overlay=0:0:eof_action=repeat:enable='gte(t,${enableGateSec.toFixed(6)})',format=yuv420p${preOverlayLabel}`
        );
      } else {
        filterParts.push(`[0:v]${baseVf}${preOverlayLabel}`);
      }

      if (shotOverlays.length > 0) {
        for (let k = 0; k < shotOverlays.length; k++) {
          const ov = shotOverlays[k];
          const ovInputIdx = firstOverlayInputIdx + k;
          const inLabel = `[v${k}]`;
          const isLast = k === shotOverlays.length - 1;
          const outLabel = isLast ? '[outv]' : `[v${k + 1}]`;
          filterParts.push(`[${ovInputIdx}:v]format=rgba,scale=${outW}:${outH}[ov${k}]`);
          filterParts.push(
            `${inLabel}[ov${k}]overlay=0:0:eof_action=repeat:enable='between(t,${ov.localStart.toFixed(4)},${ov.localEnd.toFixed(4)})'${isLast ? ',format=yuv420p' : ''}${outLabel}`
          );
        }
      }

      if (hasUsableSourceAudio) {
        // 直切硬剪 ('cut') 采用 35ms 极短防爆音微淡化保留快剪冲击力；叠化与跨章黑场采用 0.18s~0.22s 柔和声学过渡
        const prevMode = i > 0 ? resolvedTransitionModes[i - 1] : 'dip_dark';
        const curMode = resolvedTransitionModes[i];
        const afadeIn = Math.min(prevMode === 'cut' ? 0.035 : 0.18, exactSegDur * 0.2);
        const afadeOut = Math.min(curMode === 'cut' ? 0.035 : 0.22, exactSegDur * 0.2);
        const afadeOutStart = Math.max(0, exactSegDur - afadeOut);
        const sfxChain = [
          ...(needRate ? ['asetpts=PTS-STARTPTS', ...buildFfmpegAtempoFilters(rate)] : []),
          'aformat=sample_rates=48000:channel_layouts=stereo',
          `atrim=end_sample=${exactSamples}`,
          'asetpts=PTS-STARTPTS',
          `afade=t=in:st=0:d=${afadeIn.toFixed(4)}`,
          `afade=t=out:st=${afadeOutStart.toFixed(4)}:d=${afadeOut.toFixed(4)}`,
        ].join(',');
        filterParts.push(
          `[1:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=end_sample=${exactSamples},asetpts=PTS-STARTPTS[sil]`,
          `[0:a]${sfxChain}[sfx_in]`,
          `[sil][sfx_in]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[outa]`
        );
      } else {
        filterParts.push(
          `[1:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=end_sample=${exactSamples},asetpts=PTS-STARTPTS[outa]`
        );
      }

      const filterComplex = filterParts.join(';');
      if (filterComplex.length > 1800) {
        const fcScriptPath = path.join(workDir, `fc_seg_${String(i + 1).padStart(3, '0')}.txt`);
        fs.writeFileSync(fcScriptPath, filterComplex, 'utf8');
        args.push('-filter_complex_script', fcScriptPath);
      } else {
        args.push('-filter_complex', filterComplex);
      }

      args.push(
        '-map',
        '[outv]',
        '-map',
        '[outa]',
        '-dn',
        '-sn',
        '-t',
        exactSegDur.toFixed(6),
        '-fps_mode',
        'cfr'
      );

      appendUnifiedH264EncoderArgs(args, encoderToUse, shortEdge, gop);

      args.push(
        '-video_track_timescale',
        String(timescale),
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'pcm_s16le',
        '-ar',
        '48000',
        '-ac',
        '2',
        segOutPath
      );

      const dispShotNum = seg.globalIndex || i + 1;
      await runFfmpegProcess(args, {
        stepTag: `分镜 #${dispShotNum}/${segments.length} (${encoderToUse})`,
        stallTimeoutMs: encoderToUse === 'libx264' ? 90_000 : 45_000,
        activeChildren: jobRec?.activeChildren,
        isCancelled: () => Boolean(jobRec?.cancelled),
        onProgress: (info) => {
          segProgressSec[i] = Math.min(exactSegDur, Math.max(0, info.encodedSec));
          segFramesDone[i] = Math.max(0, info.frame);
          updateLiveStage4Telemetry(i, info.speed);
        },
      });

      return segOutPath;
    };

    const normalizeSingleSegment = async (i: number): Promise<void> => {
      if (jobRec?.cancelled) throw new Error('压制任务已取消');
      const { seg, segFrames, exactSegDur } = segmentGrid[i];
      let usedEnc: FfmpegProbeInfo['preferredEncoder'] = activeSegmentEncoder;
      let segOutPath = '';

      try {
        segOutPath = await runSingleSegmentEncodeAttempt(i, usedEnc);
      } catch (err) {
        if (jobRec?.cancelled) throw err;
        if (usedEnc !== 'libx264') {
          if (i > 0) {
            // Brief retry on transient GPU session contention before falling back to CPU libx264
            await new Promise((r) => setTimeout(r, 320));
            try {
              segOutPath = await runSingleSegmentEncodeAttempt(i, usedEnc);
            } catch (retryErr) {
              if (jobRec?.cancelled) throw retryErr;
              const reason = retryErr instanceof Error ? retryErr.message.slice(0, 120) : '硬件会话忙';
              activeSegmentEncoder = 'libx264';
              usedEnc = 'libx264';
              pushJobLog(
                jobRec,
                `⚠️ 硬件编码器会话繁忙 (${reason})，已自动无缝切换至 CPU 多核 libx264 继续压制...`
              );
              segOutPath = await runSingleSegmentEncodeAttempt(i, 'libx264');
            }
          } else {
            const reason = err instanceof Error ? err.message.slice(0, 120) : '硬件编码受限';
            activeSegmentEncoder = 'libx264';
            usedEnc = 'libx264';
            pushJobLog(
              jobRec,
              `⚠️ 首镜 ${probe.preferredEncoder} 探测回退 (${reason})，全片统一使用 CPU 多核 libx264 压制...`
            );
            segOutPath = await runSingleSegmentEncodeAttempt(i, 'libx264');
          }
        } else {
          throw err;
        }
      }

      encodersUsedSet.add(usedEnc);
      normalizedSegPaths[i] = segOutPath;
      segProgressSec[i] = exactSegDur;
      segFramesDone[i] = segFrames;
      completedSegs++;
      updateLiveStage4Telemetry(i, '');

      if (jobRec && !jobRec.cancelled) {
        jobRec.snapshot.currentClip = completedSegs;
        pushJobLog(
          jobRec,
          `[分镜 ${completedSegs}/${segments.length} · ${jobRec.snapshot.percent}%] 已压制镜 #${seg.globalIndex || i + 1} (${exactSegDur.toFixed(2)}s · ${segFrames}帧 · ${usedEnc})`
        );
      }
    };

    // 先单独压制首镜完成真实画幅硬件会话校验，随后双路并行高速压制其余分镜
    if (segments.length > 0) {
      await normalizeSingleSegment(0);
    }
    if (segments.length > 1) {
      let nextSegCursor = 1;
      const workerConcurrency = Math.min(2, segments.length - 1);
      const segWorker = async () => {
        while (nextSegCursor < segments.length) {
          if (jobRec?.cancelled) throw new Error('压制任务已取消');
          const idx = nextSegCursor++;
          await normalizeSingleSegment(idx);
        }
      };
      await Promise.all(Array.from({ length: workerConcurrency }, () => segWorker()));
    }

    // 写入统一规格 .mov (H.264 -bf 0 + 48kHz PCM) 无损拼接清单
    const segConcatPath = path.join(workDir, 'segments.ffconcat');
    const segConcatLines = ['ffconcat version 1.0'];
    for (const p of normalizedSegPaths) {
      segConcatLines.push(`file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`);
    }
    fs.writeFileSync(segConcatPath, segConcatLines.join('\n') + '\n', 'utf8');

    const resBadge = shortEdge <= 760 ? '720p' : '1080p';
    const tempMp4Path = path.join(workDir, `${safeStem}_${resBadge}_Master.mp4`);

    // 阶段 5/5 (88% -> 99%)：视频轨 `-c:v copy` 秒级无损总装 + 三轨 100% 满幅音频合流（若混用过编码器则自动回退统一重编）
    const buildFinalMuxArgs = (
      videoMode: 'copy' | FfmpegProbeInfo['preferredEncoder']
    ): string[] => {
      const args: string[] = [
        '-y',
        '-hide_banner',
        '-loglevel',
        'warning',
        '-progress',
        'pipe:1',
        '-nostats',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        segConcatPath,
      ];

      if (srcWav) {
        args.push('-i', srcWav);
      } else {
        args.push(
          '-f',
          'lavfi',
          '-t',
          exactGridTotalDur.toFixed(4),
          '-i',
          'anullsrc=channel_layout=stereo:sample_rate=48000'
        );
      }

      const audioFilterComplex = [
        `[0:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${sfxLinearGain.toFixed(4)}[sfx]`,
        `[1:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=1.0000[vb]`,
        `[sfx][vb]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.96:attack=5:release=50:level=false[outa]`,
      ].join(';');

      args.push(
        '-filter_complex',
        audioFilterComplex,
        '-map',
        '0:v:0',
        '-map',
        '[outa]',
        '-dn',
        '-sn'
      );

      if (videoMode === 'copy') {
        args.push('-c:v', 'copy');
      } else {
        appendUnifiedH264EncoderArgs(args, videoMode, shortEdge, gop);
        args.push('-pix_fmt', 'yuv420p');
      }

      args.push(
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-ar',
        '48000',
        '-ac',
        '2',
        '-t',
        exactGridTotalDur.toFixed(4),
        '-movflags',
        '+faststart',
        tempMp4Path
      );
      return args;
    };

    const makeMuxProgressHandler = (encLabel: string) => {
      let lastLoggedPctBucket = -1;
      return (info: { encodedSec: number; frame: number; speed: string }) => {
        if (!jobRec || jobRec.cancelled) return;
        const clampedSec = Math.max(0, Math.min(exactGridTotalDur, info.encodedSec));
        const ratio = Math.min(1, clampedSec / Math.max(0.5, exactGridTotalDur));
        const pct = Math.min(99, Math.max(89, Math.round(88 + ratio * 11)));
        const speedBadge = info.speed ? ` · 速度 ${info.speed}` : '';
        jobRec.snapshot.stageIndex = 5;
        jobRec.snapshot.stageLabel = `${encLabel} 三轨无损总装`;
        jobRec.snapshot.encoderUsed = encLabel;
        jobRec.snapshot.encodedSec = Math.round(clampedSec * 10) / 10;
        if (info.frame > 0) jobRec.snapshot.frame = info.frame;
        if (info.speed) jobRec.snapshot.speed = info.speed;
        jobRec.snapshot.percent = pct;
        jobRec.snapshot.detail = `正在总装三轨音频与成片 MP4：${clampedSec.toFixed(1)}s / ${exactGridTotalDur.toFixed(1)}s（${encLabel}${speedBadge}）`;
        const bucket = Math.floor((ratio * 100) / 34);
        if (bucket > lastLoggedPctBucket && ratio > 0.05) {
          lastLoggedPctBucket = bucket;
          pushJobLog(
            jobRec,
            `[总装 ${pct}%] 已合流 ${clampedSec.toFixed(1)}s / ${exactGridTotalDur.toFixed(1)}s (${encLabel}${speedBadge})`
          );
        }
      };
    };

    let encoderUsed: string = activeSegmentEncoder;
    const canStreamCopyVideo = encodersUsedSet.size <= 1;

    if (jobRec && !jobRec.cancelled) {
      jobRec.snapshot.stageIndex = 5;
      jobRec.snapshot.stageLabel = `${encoderUsed} 三轨无损总装`;
      jobRec.snapshot.percent = 89;
      jobRec.snapshot.detail = `正在执行三轨 100% 满幅混音与 MP4 快速总装 (${outW}×${outH} · ${fps}fps)...`;
      pushJobLog(jobRec, jobRec.snapshot.detail);
    }

    if (canStreamCopyVideo) {
      try {
        await runFfmpegProcess(buildFinalMuxArgs('copy'), {
          stepTag: '终极三轨无损总装 (-c:v copy)',
          stallTimeoutMs: 60_000,
          activeChildren: jobRec?.activeChildren,
          isCancelled: () => Boolean(jobRec?.cancelled),
          onProgress: makeMuxProgressHandler(encoderUsed),
        });
      } catch (copyErr) {
        if (jobRec?.cancelled) throw copyErr;
        const reason = copyErr instanceof Error ? copyErr.message.slice(0, 120) : '流拷贝回退';
        encoderUsed = 'libx264';
        if (jobRec) {
          jobRec.snapshot.encoderUsed = 'libx264';
          pushJobLog(
            jobRec,
            `⚠️ 快速流拷贝总装触发安全重编兜底 (${reason})，正在统一输出标准 H.264 MP4...`
          );
        }
        await runFfmpegProcess(buildFinalMuxArgs('libx264'), {
          stepTag: '终极三轨重编兜底 (libx264)',
          stallTimeoutMs: 180_000,
          activeChildren: jobRec?.activeChildren,
          isCancelled: () => Boolean(jobRec?.cancelled),
          onProgress: makeMuxProgressHandler('libx264'),
        });
      }
    } else {
      encoderUsed = 'libx264';
      await runFfmpegProcess(buildFinalMuxArgs('libx264'), {
        stepTag: '跨编码器统一总装 (libx264)',
        stallTimeoutMs: 180_000,
        activeChildren: jobRec?.activeChildren,
        isCancelled: () => Boolean(jobRec?.cancelled),
        onProgress: makeMuxProgressHandler('libx264'),
      });
    }

    const tempStat = fs.statSync(tempMp4Path);
    if (!tempStat.isFile() || tempStat.size < 1024) {
      throw new Error('生成的 MP4 文件体积异常 (<1KB)，请检查磁盘剩余空间');
    }

    // 原子交付：待 MP4 100% 压制校验完成后，一次性创建输出目录并写入附属工程与成片（保证成片 MP4 永远最新且绝无半成品残余文件夹！）
    const outputRoot = getHubOutputRootDir(projectRootDir);
    const jobFolderName = `${formatTimestampFolder()}_${safeStem}`;
    const outputDir = path.join(outputRoot, jobFolderName);
    fs.mkdirSync(outputDir, { recursive: true });

    let jsonPath: string | null = null;
    if (req.blueprintJson && req.blueprintJson.trim()) {
      jsonPath = path.join(outputDir, `${safeStem}_Blueprint.flowstudio.json`);
      fs.writeFileSync(jsonPath, req.blueprintJson, 'utf8');
    }

    let srtPath: string | null = null;
    if (req.srtContent && req.srtContent.trim()) {
      srtPath = path.join(outputDir, `${safeStem}_Subtitles.srt`);
      fs.writeFileSync(srtPath, req.srtContent, 'utf8');
    }

    let wavPath: string | null = null;
    if (srcWav) {
      wavPath = path.join(outputDir, `${safeStem}_MixedMaster.wav`);
      fs.copyFileSync(srcWav, wavPath);
    }

    const mp4Path = path.join(outputDir, `${safeStem}_${resBadge}_Master.mp4`);
    fs.copyFileSync(tempMp4Path, mp4Path);

    const stat = fs.statSync(mp4Path);
    const fileSizeMb = Math.round((stat.size / (1024 * 1024)) * 100) / 100;

    return {
      mp4Path,
      wavPath,
      srtPath,
      jsonPath,
      outputDir,
      encoderUsed,
      elapsedMs: Date.now() - startedAt,
      fileSizeMb,
    };
  } finally {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {
      // Ignore temp cleanup errors
    }
    try {
      const consumedIds: Array<string | null | undefined> = [
        req.masterWavTempId,
        ...(Array.isArray(req.segments) ? req.segments.map((s) => s.videoTempId) : []),
      ];
      removeConsumedTempUploadedFiles(consumedIds);
      pruneStaleHubTempFiles();
    } catch {
      // Ignore temp cleanup errors
    }
  }
}

/**
 * 在 Windows 11 资源管理器中打开并高亮选中生成的成片（跨平台安全）
 */
export function openPathInOsExplorer(targetPath: string): boolean {
  if (!targetPath || !fs.existsSync(targetPath)) return false;
  try {
    const stat = fs.statSync(targetPath);
    if (process.platform === 'win32') {
      if (stat.isFile()) {
        spawn('explorer.exe', [`/select,${path.win32.normalize(targetPath)}`], {
          detached: true,
          stdio: 'ignore',
        }).unref();
      } else {
        spawn('explorer.exe', [path.win32.normalize(targetPath)], {
          detached: true,
          stdio: 'ignore',
        }).unref();
      }
      return true;
    }
    if (process.platform === 'darwin') {
      spawn('open', stat.isFile() ? ['-R', targetPath] : [targetPath], {
        detached: true,
        stdio: 'ignore',
      }).unref();
      return true;
    }
    spawn('xdg-open', [stat.isFile() ? path.dirname(targetPath) : targetPath], {
      detached: true,
      stdio: 'ignore',
    }).unref();
    return true;
  } catch {
    return false;
  }
}
