import { FLOW_STUDIO_VERSION } from '../version';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  compileDirectorPrompt,
  computeAudioVideoAlignment,
  groupProjectShotsIntoFlowTakes,
  parseAndValidateProjectJson,
  planFlowTimeline,
} from '../engine/promptCompiler';
import { INITIAL_PRESETS_COLLECTION, TITLE_SKIN_LABELS } from '../data/defaultPresets';
import {
  drawPlatformSafeZoneOverlay,
  renderCompositeFrame,
  splitChapterTitleParts,
  tokenizeSubtitleHighlights,
  wrapSubtitleLines,
} from '../engine/canvasRenderer';
import { BUILTIN_DEMO_BUNDLES, DEFAULT_V70_HEMOSTASIS_300S_BUNDLE, DEFAULT_V74_RELATIVITY_300S_BUNDLE } from '../data/demoProjects';
import { computeAudioFirstSplitWeights, splitCombinedPcmByShotWeights } from '../engine/ttsNarrationSynthesizer';
import { planChronologicalHarvestSelection } from '../engine/autoHarvestPlanner';
import { buildUniversalChromeExtensionFiles } from '../engine/universalExtensionBuilder';
import {
  getFfmpegRenderJobStatus,
  listHarvestedClipsFromDiskCache,
  matchProjectAudioFiles,
  clearHarvestedClipsDiskCache,
  resolveHarvestedClipDiskPath,
  saveHarvestedClipToDiskCache,
  scanProjectRenderedOutputs,
  syncHarvestedClipsManifestInDiskCache,
  saveTempUploadedBuffer,
  startFfmpegMasterRenderJob,
} from './win11FfmpegHub';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

test('v7.0 FFmpeg dissolve eliminates 1-frame previous-shot flash: all 72 frames (Red->Blue) transition monotonically with 100% Blue on final frame of Shot 1', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'v70_zero_flash_dissolve_'));
  const redClip = path.join(tmpRoot, 'red_3s.mp4');
  const blueClip = path.join(tmpRoot, 'blue_3s.mp4');
  const wavFile = path.join(tmpRoot, 'master_3s.wav');

  try {
    execFileSync('ffmpeg', [
      '-nostdin', '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=#FF0000:s=360x640:r=24:d=3.0',
      '-f', 'lavfi', '-i', 'sine=frequency=380:sample_rate=48000:d=3.0',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', redClip,
    ]);
    execFileSync('ffmpeg', [
      '-nostdin', '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=#0000FF:s=360x640:r=24:d=3.0',
      '-f', 'lavfi', '-i', 'sine=frequency=520:sample_rate=48000:d=3.0',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', blueClip,
    ]);
    execFileSync('ffmpeg', [
      '-nostdin', '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'sine=frequency=240:sample_rate=44100:d=3.0', '-ac', '2', wavFile,
    ]);

    const tRed = saveTempUploadedBuffer(fs.readFileSync(redClip), 'mp4');
    const tBlue = saveTempUploadedBuffer(fs.readFileSync(blueClip), 'mp4');
    const tWav = saveTempUploadedBuffer(fs.readFileSync(wavFile), 'wav');

    const started = startFfmpegMasterRenderJob(tmpRoot, {
      projectTitle: 'v7.0零闪帧单调性逐帧验证',
      width: 360,
      height: 640,
      fps: 24,
      totalDurationSec: 3.0,
      masterWavTempId: tWav,
      nativeVideoSfxVolumePercent: 80,
      segments: [
        {
          shotId: 's1',
          globalIndex: 1,
          actIndex: 1,
          effectiveDurationSec: 1.5,
          playbackRate: 1.0,
          videoTempId: tRed,
          videoOffsetInFileSec: 0,
          transitionToNext: 'dissolve',
        },
        {
          shotId: 's2',
          globalIndex: 2,
          actIndex: 1,
          effectiveDurationSec: 1.5,
          playbackRate: 1.0,
          videoTempId: tBlue,
          videoOffsetInFileSec: 0,
          transitionToNext: 'dip_dark',
        },
      ],
      overlayIntervals: [{ durationSec: 3.0, pngBase64: null }],
    });

    let snap = getFfmpegRenderJobStatus(started.jobId);
    const deadline = Date.now() + 45_000;
    while (Date.now() < deadline && snap && snap.status === 'running') {
      await new Promise((r) => setTimeout(r, 90));
      snap = getFfmpegRenderJobStatus(started.jobId);
    }
    assert.equal(snap?.status, 'done', `Dissolve render failed: ${snap?.error}`);
    const mp4Path = snap!.result!.mp4Path;

    // Decode ALL 72 center-crop 1x1 RGB frames in one deterministic pass!
    const rawFrames = execFileSync('ffmpeg', [
      '-nostdin', '-hide_banner', '-loglevel', 'error',
      '-i', mp4Path,
      '-vf', 'format=rgb24,crop=2:2:180:320',
      '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-',
    ]);
    const frameCount = Math.floor(rawFrames.length / 12);
    assert.equal(frameCount, 72, `Expected exact 72 frames (36+36), got ${frameCount}`);

    // Inspect frames 10..55 (covering pre-dissolve, entire 9-frame dissolve 27..35, and post-cut 36..55;
    // frames 0..8 and 60..71 have intro/outro dark fade on >=2.2s clips, here 1.5s has zero chapter fade)
    const rSeries: number[] = [];
    const bSeries: number[] = [];
    for (let f = 0; f < frameCount; f++) {
      rSeries.push(rawFrames[f * 12]);
      bSeries.push(rawFrames[f * 12 + 2]);
    }

    // Strict monotonicity across ALL 72 frames: Red NEVER spikes back up, Blue NEVER drops back down!
    for (let f = 1; f < frameCount; f++) {
      assert.ok(
        rSeries[f] <= rSeries[f - 1] + 3,
        `1-FRAME FLASH DETECTED at frame ${f}: Red jumped from ${rSeries[f - 1]} up to ${rSeries[f]}! Series=${JSON.stringify(rSeries.slice(24, 40))}`
      );
      assert.ok(
        bSeries[f] >= bSeries[f - 1] - 3,
        `1-FRAME FLASH DETECTED at frame ${f}: Blue dropped from ${bSeries[f - 1]} down to ${bSeries[f]}! Series=${JSON.stringify(bSeries.slice(24, 40))}`
      );
    }

    // Specifically verify Frame 35 (last frame of Shot 1) and Frame 36 (first frame of Shot 2) are both ~100% pure Blue!
    assert.ok(
      rSeries[35] <= 20 && bSeries[35] >= 225,
      `Final frame 35 of Shot 1 must reach 100% opaque Shot 2 (Blue) before cut, got R=${rSeries[35]}, B=${bSeries[35]}`
    );
    assert.ok(
      rSeries[36] <= 20 && bSeries[36] >= 225,
      `First frame 36 of Shot 2 must seamlessly stay 100% Blue, got R=${rSeries[36]}, B=${bSeries[36]}`
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('v7.0 FFmpeg selective transitionToNext="cut" produces razor-sharp 0-frame straight cut with zero ghost blending', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'v70_straight_cut_'));
  const redClip = path.join(tmpRoot, 'red_2s.mp4');
  const blueClip = path.join(tmpRoot, 'blue_2s.mp4');
  const wavFile = path.join(tmpRoot, 'master_3s.wav');

  try {
    execFileSync('ffmpeg', [
      '-nostdin', '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=#FF0000:s=360x640:r=24:d=2.5',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', redClip,
    ]);
    execFileSync('ffmpeg', [
      '-nostdin', '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=#0000FF:s=360x640:r=24:d=2.5',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', blueClip,
    ]);
    execFileSync('ffmpeg', [
      '-nostdin', '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'sine=frequency=240:sample_rate=44100:d=3.0', '-ac', '2', wavFile,
    ]);

    const tRed = saveTempUploadedBuffer(fs.readFileSync(redClip), 'mp4');
    const tBlue = saveTempUploadedBuffer(fs.readFileSync(blueClip), 'mp4');
    const tWav = saveTempUploadedBuffer(fs.readFileSync(wavFile), 'wav');

    const started = startFfmpegMasterRenderJob(tmpRoot, {
      projectTitle: 'v7.0利落硬切验证',
      width: 360,
      height: 640,
      fps: 24,
      totalDurationSec: 3.0,
      masterWavTempId: tWav,
      segments: [
        {
          shotId: 's1',
          globalIndex: 1,
          actIndex: 1,
          effectiveDurationSec: 1.5,
          playbackRate: 1.0,
          videoTempId: tRed,
          videoOffsetInFileSec: 0,
          transitionToNext: 'cut',
        },
        {
          shotId: 's2',
          globalIndex: 2,
          actIndex: 1,
          effectiveDurationSec: 1.5,
          playbackRate: 1.0,
          videoTempId: tBlue,
          videoOffsetInFileSec: 0,
          transitionToNext: 'cut',
        },
      ],
      overlayIntervals: [{ durationSec: 3.0, pngBase64: null }],
    });

    let snap = getFfmpegRenderJobStatus(started.jobId);
    const deadline = Date.now() + 45_000;
    while (Date.now() < deadline && snap && snap.status === 'running') {
      await new Promise((r) => setTimeout(r, 90));
      snap = getFfmpegRenderJobStatus(started.jobId);
    }
    assert.equal(snap?.status, 'done', `Cut render failed: ${snap?.error}`);

    const rawFrames = execFileSync('ffmpeg', [
      '-nostdin', '-hide_banner', '-loglevel', 'error',
      '-i', snap!.result!.mp4Path,
      '-vf', 'format=rgb24,crop=2:2:180:320',
      '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-',
    ]);
    // Frame 35 (last frame of Shot 1) must remain 100% pure Red, Frame 36 (first frame of Shot 2) immediately 100% pure Blue
    const r35 = rawFrames[35 * 12];
    const b35 = rawFrames[35 * 12 + 2];
    const r36 = rawFrames[36 * 12];
    const b36 = rawFrames[36 * 12 + 2];
    assert.ok(r35 > 220 && b35 < 25, `Frame 35 before straight cut must stay pure Red, got R=${r35}, B=${b35}`);
    assert.ok(b36 > 220 && r36 < 25, `Frame 36 after straight cut must switch cleanly to pure Blue, got R=${r36}, B=${b36}`);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('v7.0 DEFAULT_V70_HEMOSTASIS_300S_BUNDLE enforces 36-shot 4-gear variable rhythm (3.5s..14.6s), Two Iron Laws, 300.000s WAV silence-canyon sync, and 4-gear alignment', () => {
  const proj = DEFAULT_V70_HEMOSTASIS_300S_BUNDLE.project;
  assert.equal(proj.projectId, 'proj-hemostasis-v70-variablerhythm-300s');
  assert.equal(proj.shots.length, 36);
  assert.equal(proj.ingredients.length, 0);

  const sumDur = Math.round(proj.shots.reduce((a, s) => a + s.durationSec, 0) * 100) / 100;
  assert.equal(sumDur, 300.0, 'All 36 variable-rhythm shots must sum to exact 300.00s');

  const durs = proj.shots.map((s) => s.durationSec);
  const minDur = Math.min(...durs);
  const maxDur = Math.max(...durs);
  assert.ok(minDur <= 3.6, `Expected rapid_impact shots <= 3.6s, got min=${minDur}`);
  assert.ok(maxDur >= 13.7 && maxDur <= 14.8, `Expected deep_long_take/breathing_swell shots 13.7s..14.8s (<15s), got max=${maxDur}`);

  // Verify all 4 rhythm gears & all 3 transition modes are actively utilized
  const gearCounts = new Map<string, number>();
  const transCounts = new Map<string, number>();
  const forbiddenZh = ['光波', '发光', '金色穿孔', '珍珠微泡', '晨曦', '峡谷', '光环', '魔法'];
  const forbiddenEn = [
    'torpedo', 'constellation', 'cathedral', 'canyon', 'sunbeam', 'morning',
    'caustic', 'halo', 'glowing', 'neon', 'laser', 'magic', 'grappling hook',
    'scissors', 'concrete', 'rebar', 'scaffolding', 'scaffold',
  ];

  for (const s of proj.shots) {
    assert.ok(s.rhythmGear, `Shot ${s.id} missing rhythmGear`);
    assert.ok(s.shotScale, `Shot ${s.id} missing shotScale`);
    assert.ok(s.transitionToNext, `Shot ${s.id} missing transitionToNext`);
    gearCounts.set(s.rhythmGear!, (gearCounts.get(s.rhythmGear!) || 0) + 1);
    transCounts.set(s.transitionToNext!, (transCounts.get(s.transitionToNext!) || 0) + 1);

    for (const badZh of forbiddenZh) {
      assert.ok(!s.narrationZh.includes(badZh), `Forbidden misleading term "${badZh}" in ${s.id}: ${s.narrationZh}`);
    }
    const lowEn = s.flowPromptEn.toLowerCase();
    for (const badEn of forbiddenEn) {
      assert.ok(!lowEn.includes(badEn), `Forbidden non-biological term "${badEn}" in ${s.id}: ${s.flowPromptEn}`);
    }
    assert.ok(lowEn.includes('vertical 9:16'), `Shot ${s.id} must lock Vertical 9:16 portrait`);
    assert.ok(lowEn.includes('strictly no speech, no dialogue, no background music'), `Shot ${s.id} must preserve pure 3D spatial foley SFX`);
  }

  assert.equal(gearCounts.get('rapid_impact'), 11);
  assert.equal(gearCounts.get('narrative_drive'), 13);
  assert.equal(gearCounts.get('deep_long_take'), 7);
  assert.equal(gearCounts.get('breathing_swell'), 5);
  assert.equal(transCounts.get('cut'), 22);
  assert.equal(transCounts.get('dissolve'), 9);
  assert.equal(transCounts.get('dip_dark'), 5);

  // Verify 4-Gear Alignment Pacing & JSON roundtrip preservation
  const videos = proj.shots.map((s, idx) => ({
    id: `v70-vid-${idx + 1}`,
    fileName: `Shot_${idx + 1}.mp4`,
    objectUrl: `blob:v70_${idx + 1}`,
    naturalDurationSec: 15.0,
    width: 720,
    height: 1280,
    assignedTargetId: s.id,
  }));
  const narrations = proj.shots.map((s, idx) => ({
    id: `nar-split-${s.id}-${idx}`,
    fileName: `nar_${idx + 1}.wav`,
    objectUrl: `blob:a70_${idx + 1}`,
    durationSec: s.durationSec,
    assignedShotId: s.id,
  }));
  const plans = computeAudioVideoAlignment(proj.shots, videos, narrations, 'per_shot', true);
  assert.equal(plans.length, 36);
  assert.equal(plans[35].timelineEndSec, 300.0);
  for (const p of plans) {
    if (p.rhythmGear === 'rapid_impact') {
      assert.ok(p.playbackRate <= 1.24, `rapid_impact shot ${p.shotId} rate ${p.playbackRate} must stay <= 1.24x crisp punchy range`);
    } else if (p.rhythmGear === 'deep_long_take') {
      assert.ok(p.playbackRate >= 1.05 && p.playbackRate <= 1.35, `deep_long_take shot ${p.shotId} rate ${p.playbackRate} must span full 15s Veo choreography smoothly`);
    }
    assert.ok(p.transitionToNext, `Alignment plan ${p.shotId} must propagate transitionToNext`);
  }

  const parsedRoundtrip = parseAndValidateProjectJson(JSON.stringify(proj));
  assert.ok(parsedRoundtrip.ok && parsedRoundtrip.project);
  assert.equal(parsedRoundtrip.project!.shots[1].rhythmGear, 'rapid_impact');
  assert.equal(parsedRoundtrip.project!.shots[5].transitionToNext, 'dissolve');
  assert.equal(parsedRoundtrip.project!.shots[6].transitionToNext, 'dip_dark');

  // Verify compileDirectorPrompt includes v7.0 4-gear variable-rhythm & selective transition instructions
  const directorPrompt = compileDirectorPrompt({
    topic: proj.topic,
    visualStyle: INITIAL_PRESETS_COLLECTION.visualStyles[0],
    aspectRatio: INITIAL_PRESETS_COLLECTION.aspectRatios.find((a) => a.id === 'ar-9-16')!,
    effectiveWidth: 720,
    effectiveHeight: 1280,
    narrativeStyle: INITIAL_PRESETS_COLLECTION.narrativeStyles[0],
    targetDurationSec: 300,
    charsPerMinute: 215,
    flowStrategy: INITIAL_PRESETS_COLLECTION.flowStrategies.find((f) => f.id === 'fs-independent-fast')!,
    titleSubtitle: INITIAL_PRESETS_COLLECTION.titleSubtitles[0],
    activeGuardrails: INITIAL_PRESETS_COLLECTION.guardrails.filter((g) => g.enabled),
  });
  assert.ok(directorPrompt.includes('rapid_impact') && directorPrompt.includes('deep_long_take'));
  assert.ok(directorPrompt.includes('transitionToNext'));

  // Verify Chrome Extension v7.0.2 embeds DEFAULT_V70_HEMOSTASIS_300S_BUNDLE and auto-migrates v6.8/v6.9 savedProject
  const extFiles = buildUniversalChromeExtensionFiles(proj);
  const sidepanelJs = extFiles.find((f) => f.path === 'sidepanel.js')!.content;
  assert.ok(sidepanelJs.includes(`const SIDEPANEL_VER = '${FLOW_STUDIO_VERSION}';`));
  assert.ok(sidepanelJs.includes('proj-hemostasis-v70-variablerhythm-300s'));
  assert.ok(sidepanelJs.includes("res.savedProject.projectId === 'proj-human-immune-v68-purescience-compare-20s'"));

  // Verify auto_audio auto-matching & real 300.000s WAV zero-RMS silence canyons across all 35 cuts
  const matched = matchProjectAudioFiles(PROJECT_ROOT, {
    projectTitle: proj.title,
    narrationFile: proj.expectedAudioAssets?.narrationFile,
    bgmFile: proj.expectedAudioAssets?.bgmFile,
    keywords: proj.expectedAudioAssets?.keywords,
  });
  assert.equal(matched.narration?.fileName, '黄金300秒凝血史诗_v70变速纪实版_1倍原声旁白_Charon.wav');
  assert.equal(matched.bgm?.fileName, '黄金300秒凝血史诗_v70五乐章交响配乐_Lyria35.mp3');

  const wavPath = path.join(PROJECT_ROOT, 'auto_audio', '黄金300秒凝血史诗_v70变速纪实版_1倍原声旁白_Charon.wav');
  assert.ok(fs.existsSync(wavPath), `Mastered 300s WAV missing at ${wavPath}`);
  const buf = fs.readFileSync(wavPath);
  const sr = buf.readUInt32LE(24);
  const numCh = buf.readUInt16LE(22);
  let offset = 12;
  let dataSize = 0;
  while (offset < buf.length - 8) {
    const id = buf.toString('ascii', offset, offset + 4);
    const sz = buf.readUInt32LE(offset + 4);
    if (id === 'data') {
      offset += 8;
      dataSize = sz;
      break;
    }
    offset += 8 + sz;
  }
  const totalSamples = Math.floor(dataSize / (2 * numCh));
  assert.equal(Math.round((totalSamples / sr) * 1000) / 1000, 300.0, 'Mastered v7.0 WAV must equal exact 300.000s');

  let cumSec = 0;
  const winSamples = Math.floor(0.10 * sr); // +/- 100ms around every cut
  for (let i = 0; i < proj.shots.length - 1; i++) {
    cumSec = Math.round((cumSec + proj.shots[i].durationSec) * 100) / 100;
    const centerSample = Math.round(cumSec * sr);
    let sumSq = 0;
    let cnt = 0;
    for (let s = centerSample - winSamples; s <= centerSample + winSamples; s++) {
      const val = buf.readInt16LE(offset + s * 2 * numCh) / 32768;
      sumSq += val * val;
      cnt++;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, cnt));
    assert.ok(rms < 0.0005, `Cut #${i + 1} at ${cumSec}s must sit inside pure zero-RMS silence canyon, got RMS=${rms}`);
  }
});

test('v7.0.2 36-shot 9-row virtual-scroll harvest maps all 36 shots 1:1 and prevents partial top-only scans from scrambling Shot #17 into Shot #1', () => {
  const proj = DEFAULT_V70_HEMOSTASIS_300S_BUNDLE.project;
  // Simulate 36 Google Flow cards arranged 4 per row across 9 rows (index 0 = Shot #36 at top-left; index 35 = Shot #1 at bottom-right)
  const full36Canvas = Array.from({ length: 36 }, (_, gridIdx) => {
    const shotNumber = 36 - gridIdx; // 36 down to 1
    const row = Math.floor(gridIdx / 4);
    const col = gridIdx % 4;
    return {
      clipId: `flow_clip_${gridIdx + 1}`,
      url: `https://storage.googleapis.com/flow/vid_shot_${shotNumber}.mp4?sig=abc`,
      cleanUrl: `https://storage.googleapis.com/flow/vid_shot_${shotNumber}.mp4`,
      durationSec: 15,
      width: 720,
      height: 1280,
      visualTop: 76 + row * 266,
      visualLeft: 718 + col * 156,
      tileImgNorm: `https://lh3.googleusercontent.com/poster_shot_${shotNumber}`,
    };
  });

  const fullPlan = planChronologicalHarvestSelection(full36Canvas, proj, {}, { reachedCanvasBottom: true });
  assert.equal(fullPlan.topology, 'per_shot');
  assert.equal(fullPlan.selectedClips.length, 36);
  for (let i = 0; i < 36; i++) {
    assert.equal(fullPlan.selectedClips[i].assignedTargetId, proj.shots[i].id);
    assert.equal(fullPlan.selectedClips[i].cleanUrl, `https://storage.googleapis.com/flow/vid_shot_${i + 1}.mp4`);
  }

  // Simulate an interrupted top-only scan (reachedCanvasBottom = false) returning only top 20 newest cards (Shots #36..#17)
  const top20Only = full36Canvas.slice(0, 20);
  const partialPlan = planChronologicalHarvestSelection(top20Only, proj, {}, { reachedCanvasBottom: false });
  assert.equal(partialPlan.selectedClips.length, 20);
  assert.equal(partialPlan.selectedClips[0].assignedTargetId, 'hem-v70-s17', 'Oldest of top-20 must stay at Shot #17, never shift to Shot #1!');
  assert.equal(partialPlan.selectedClips[19].assignedTargetId, 'hem-v70-s36');

  // Verify computeAudioVideoAlignment never duplicates s17 video onto s01 when explicit shot IDs are bound
  const partialVideos = partialPlan.selectedClips.map((c, idx) => ({
    id: `pv-${idx}`,
    fileName: c.suggestedFileName,
    objectUrl: c.url,
    naturalDurationSec: 15,
    width: 720,
    height: 1280,
    assignedTargetId: c.assignedTargetId,
  }));
  const alignPlans = computeAudioVideoAlignment(proj.shots, partialVideos, [], 'per_shot', true);
  assert.equal(alignPlans[0].hasRealVideo, false, 'Unbound Shot #1 must NOT borrow Shot #17 video');
  assert.equal(alignPlans[16].hasRealVideo, true, 'Bound Shot #17 must match its exact video');
  assert.equal(alignPlans[35].hasRealVideo, true, 'Bound Shot #36 must match its exact video');

  // Verify extension content.js & background.js contain v7.0.2 Shadow-DOM + Wheel + Overlap-Anchor Harvester
  const extFiles = buildUniversalChromeExtensionFiles(proj);
  const contentJs = extFiles.find((f) => f.path === 'content.js')!.content;
  const bgJs = extFiles.find((f) => f.path === 'background.js')!.content;
  assert.ok(contentJs.includes('canElementActuallyScroll'));
  assert.ok(contentJs.includes('extractAnyCardPosterNorm'));
  assert.ok(contentJs.includes('virtualGlobalOffset'));
  assert.ok(contentJs.includes('snapshotLiveCardElementTops'));
  assert.ok(contentJs.includes('measureLiveCardElementShiftDy'));
  assert.ok(contentJs.includes('computeSafeUnoccludedCardHoverPoint'));
  assert.ok(contentJs.includes('CDP_MOUSE_WHEEL'));
  assert.ok(bgJs.includes("if (msg.type === 'CDP_MOUSE_WHEEL')"));
  assert.ok(bgJs.includes('forceReharvestAll: msg.forceReharvestAll !== false'));
});


test('v7.0.3 single-source version sync (zero stale v6.8/v6.9.0/127.0.2.1) & persistent local harvested-clip disk cache for instant volume re-synthesis', () => {
  const repoRoot = path.resolve(__dirname, '../..');
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as {
    version: string;
  };
  assert.equal(pkg.version, '7.4.2');
  assert.equal(FLOW_STUDIO_VERSION, pkg.version);

  // 1. Verify zero 127.0.2.1 typo or hardcoded stale server/header versions
  const startScript = fs.readFileSync(path.join(repoRoot, 'scripts/win11-start.mjs'), 'utf8');
  assert.ok(startScript.includes('http://127.0.0.1:${PORT}'), 'win11-start must bind 127.0.0.1');
  assert.ok(!startScript.includes('127.0.2.1'), 'win11-start must not contain 127.0.2.1');

  const serverSrc = fs.readFileSync(path.join(repoRoot, 'server.ts'), 'utf8');
  assert.ok(!serverSrc.includes('6.9.0'), 'server.ts must not contain hardcoded 6.9.0');
  assert.ok(serverSrc.includes('hubVersion: APP_VERSION'), 'server.ts must expose dynamic APP_VERSION');

  const topHeaderSrc = fs.readFileSync(path.join(repoRoot, 'src/components/TopHeader.tsx'), 'utf8');
  assert.ok(!topHeaderSrc.includes('>v6.8<'), 'TopHeader must not hardcode v6.8');
  assert.ok(topHeaderSrc.includes('v{FLOW_STUDIO_VERSION}'), 'TopHeader must render dynamic FLOW_STUDIO_VERSION');
  assert.ok(!/\blg:h-14\b/.test(topHeaderSrc), 'TopHeader must not lock fixed lg:h-14 height on flex-wrap header');
  assert.ok(topHeaderSrc.includes('min-h-14'), 'TopHeader must use adaptive min-h-14 so medium viewports never overlap below');

  for (const batName of [
    '1_首次安装环境与FFmpeg自检.bat',
    '2_启动_FlowStudio本地全自动中枢.bat',
    '4_初始化Git并推送到GitHub.bat',
    '5_一键应用Git升级补丁.bat',
  ]) {
    const batRaw = fs.readFileSync(path.join(repoRoot, batName));
    const batStr = batRaw.toString('utf8');
    assert.ok(!batStr.includes('v6.9.0'), `${batName} must not carry stale v6.9.0 window title`);
    assert.ok(batRaw.every((b) => b < 128), `${batName} must stay pure 7-bit ASCII`);
  }

  const extFiles = buildUniversalChromeExtensionFiles(DEFAULT_V70_HEMOSTASIS_300S_BUNDLE.project);
  for (const f of extFiles) {
    assert.ok(!f.content.includes('127.0.2.1'), `Extension file ${f.path} must not contain 127.0.2.1`);
  }
  const mf = JSON.parse(extFiles.find((f) => f.path === 'manifest.json')!.content) as {
    version: string;
    name: string;
    action: { default_title: string };
  };
  assert.equal(mf.version, FLOW_STUDIO_VERSION);
  assert.ok(mf.name.includes(`v${FLOW_STUDIO_VERSION}`));
  assert.ok(mf.action.default_title.includes(`v${FLOW_STUDIO_VERSION}`));

  // 2. Verify persistent local harvested-clip disk cache round-trip & path-traversal protection
  const tmpProjectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-v703-harvest-cache-'));
  try {
    const fakeMp4A = Buffer.alloc(128, 0x41);
    const fakeMp4B = Buffer.alloc(256, 0x42);
    saveHarvestedClipToDiskCache(tmpProjectRoot, {
      projectId: 'proj-v70-hemostasis-300s-9x16',
      assignedTargetId: 'shot-01',
      fileName: 'Shot_01_Rupture.mp4',
      topology: 'per_shot',
      naturalDurationSec: 8,
      width: 720,
      height: 1280,
      buffer: fakeMp4A,
    });
    saveHarvestedClipToDiskCache(tmpProjectRoot, {
      projectId: 'proj-v70-hemostasis-300s-9x16',
      assignedTargetId: 'shot-36',
      fileName: 'Shot_36_Finale.mp4',
      topology: 'per_shot',
      naturalDurationSec: 8,
      width: 720,
      height: 1280,
      buffer: fakeMp4B,
    });

    const manifest = listHarvestedClipsFromDiskCache(
      tmpProjectRoot,
      'proj-v70-hemostasis-300s-9x16'
    );
    assert.ok(manifest, 'Expected saved harvest cache manifest');
    assert.equal(manifest!.topology, 'per_shot');
    assert.equal(manifest!.clips.length, 2);
    assert.equal(manifest!.clips[0].assignedTargetId, 'shot-01');
    assert.equal(manifest!.clips[1].assignedTargetId, 'shot-36');

    const resolved01 = resolveHarvestedClipDiskPath(
      tmpProjectRoot,
      'proj-v70-hemostasis-300s-9x16',
      manifest!.clips[0].storedFile
    );
    assert.ok(resolved01 && fs.existsSync(resolved01));
    assert.equal(fs.readFileSync(resolved01!).byteLength, 128);

    // Reject path traversal or reading manifest.json via clip endpoint
    assert.equal(
      resolveHarvestedClipDiskPath(tmpProjectRoot, 'proj-v70-hemostasis-300s-9x16', '../evil.mp4'),
      null
    );
    assert.equal(
      resolveHarvestedClipDiskPath(tmpProjectRoot, 'proj-v70-hemostasis-300s-9x16', 'manifest.json'),
      null
    );
  } finally {
    fs.rmSync(tmpProjectRoot, { recursive: true, force: true });
  }
});


test('v7.1.0 full-lifecycle media persistence (manual upload clipId, reorder, target reassign, single delete, explicit clear) & rendered MP4 output discovery across F5 reloads', () => {
  const tmpProjectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-v710-persist-'));
  try {
    const projId = 'proj-v71-refresh-proof';
    // 1. Simulate manual drag-and-drop of 3 local video clips with distinct clipIds
    saveHarvestedClipToDiskCache(tmpProjectRoot, {
      projectId: projId,
      clipId: 'vid_1000_0',
      replaceByTarget: false,
      assignedTargetId: 'shot-01',
      fileName: 'Local_Clip_A.mp4',
      topology: 'per_shot',
      autoSpeedAlign: true,
      naturalDurationSec: 8,
      width: 720,
      height: 1280,
      buffer: Buffer.alloc(160, 0x11),
    });
    saveHarvestedClipToDiskCache(tmpProjectRoot, {
      projectId: projId,
      clipId: 'vid_1000_1',
      replaceByTarget: false,
      assignedTargetId: 'shot-02',
      fileName: 'Local_Clip_B.mp4',
      topology: 'per_shot',
      autoSpeedAlign: true,
      naturalDurationSec: 8,
      width: 720,
      height: 1280,
      buffer: Buffer.alloc(200, 0x22),
    });
    saveHarvestedClipToDiskCache(tmpProjectRoot, {
      projectId: projId,
      clipId: 'vid_1000_2',
      replaceByTarget: false,
      assignedTargetId: 'shot-03',
      fileName: 'Local_Clip_C.mp4',
      topology: 'per_shot',
      autoSpeedAlign: true,
      naturalDurationSec: 8,
      width: 720,
      height: 1280,
      buffer: Buffer.alloc(240, 0x33),
    });

    // 2. Simulate user reordering B before A, re-binding B -> shot-01 & A -> shot-02, and deleting C!
    const synced = syncHarvestedClipsManifestInDiskCache(tmpProjectRoot, {
      projectId: projId,
      topology: 'per_shot',
      autoSpeedAlign: false,
      items: [
        { clipId: 'vid_1000_1', assignedTargetId: 'shot-01', fileName: 'Local_Clip_B.mp4' },
        { clipId: 'vid_1000_0', assignedTargetId: 'shot-02', fileName: 'Local_Clip_A.mp4' },
      ],
    });
    assert.ok(synced, 'Synced manifest should be persisted');
    assert.equal(synced!.clips.length, 2, 'Deleted clip C must be removed from manifest');
    assert.equal(synced!.autoSpeedAlign, false, 'Updated autoSpeedAlign must persist');
    assert.equal(synced!.clips[0].clipId, 'vid_1000_1');
    assert.equal(synced!.clips[0].assignedTargetId, 'shot-01');
    assert.equal(synced!.clips[1].clipId, 'vid_1000_0');
    assert.equal(synced!.clips[1].assignedTargetId, 'shot-02');

    // Verify orphaned C binary file was garbage-collected on disk
    assert.equal(
      resolveHarvestedClipDiskPath(tmpProjectRoot, projId, 'vid_1000_2.mp4'),
      null,
      'Deleted clip C binary file must be cleaned from disk cache'
    );

    // Simulate F5 reload reading back from disk
    const reloaded = listHarvestedClipsFromDiskCache(tmpProjectRoot, projId);
    assert.ok(reloaded);
    assert.equal(reloaded!.clips.length, 2);
    assert.equal(reloaded!.clips[0].fileName, 'Local_Clip_B.mp4');

    // 3. Verify scanProjectRenderedOutputs discovers rendered Master MP4 versions for the active project
    const title = '皮肤划破后的黄金300秒：百亿血小板、纤维蛋白结网与血管重塑工程';
    const outDir1 = path.join(
      tmpProjectRoot,
      'output',
      '20261212_010000_皮肤划破后的黄金300秒_百亿血小板_纤维蛋白结网与血管重塑工程'
    );
    const outDir2 = path.join(
      tmpProjectRoot,
      'output',
      '20261212_011500_皮肤划破后的黄金300秒_百亿血小板_纤维蛋白结网与血管重塑工程'
    );
    const unrelatedDir = path.join(tmpProjectRoot, 'output', '20261212_011000_人体免疫史诗');
    fs.mkdirSync(outDir1, { recursive: true });
    fs.mkdirSync(outDir2, { recursive: true });
    fs.mkdirSync(unrelatedDir, { recursive: true });

    const mp4V1 = path.join(outDir1, '黄金300秒_v1_720p_Master.mp4');
    const mp4V2 = path.join(outDir2, '黄金300秒_v2_降人声_720p_Master.mp4');
    fs.writeFileSync(mp4V1, Buffer.alloc(4096, 0xaa));
    fs.utimesSync(mp4V1, new Date(1700000000000), new Date(1700000000000));
    fs.writeFileSync(mp4V2, Buffer.alloc(8192, 0xbb));
    fs.utimesSync(mp4V2, new Date(1700000600000), new Date(1700000600000));
    fs.writeFileSync(path.join(unrelatedDir, '免疫_Master.mp4'), Buffer.alloc(4096, 0xcc));

    const foundOutputs = scanProjectRenderedOutputs(tmpProjectRoot, title, 5);
    assert.equal(foundOutputs.length, 2, 'Must find both rendered versions and ignore unrelated projects');
    assert.equal(foundOutputs[0].fileName, '黄金300秒_v2_降人声_720p_Master.mp4', 'Newest render must be first');
    assert.equal(foundOutputs[1].fileName, '黄金300秒_v1_720p_Master.mp4');

    // 4. Verify explicit clear removes project video cache
    assert.equal(clearHarvestedClipsDiskCache(tmpProjectRoot, projId), true);
    assert.equal(listHarvestedClipsFromDiskCache(tmpProjectRoot, projId), null);
  } finally {
    fs.rmSync(tmpProjectRoot, { recursive: true, force: true });
  }
});


test('v7.2.0 cinema typography engine: 8 curated subtitle presets, 7 title skins, 2-tier chapter split, smart scientific keyword highlighting & balanced 9:16 wrapping', () => {
  // 1. Verify 8 curated presets & 7 title skins
  assert.equal(INITIAL_PRESETS_COLLECTION.titleSubtitles.length, 8);
  assert.equal(Object.keys(TITLE_SKIN_LABELS).length, 7);
  const presetIds = new Set(INITIAL_PRESETS_COLLECTION.titleSubtitles.map((p) => p.id));
  for (const expectedId of [
    'ts-timed-antimask',
    'ts-cinema-serif',
    'ts-tech-hud',
    'ts-editorial-mag',
    'ts-intro-cover-only',
    'ts-corner-persistent',
    'ts-clean-immersive',
    'ts-pure-raw-clean',
  ]) {
    assert.ok(presetIds.has(expectedId), `Missing built-in subtitle preset ${expectedId}`);
  }

  // 2. Verify two-tier chapter eyebrow + headline split & intro cover colon split
  const chap = splitChapterTitleParts('第一章·真皮破口与微动脉急缩', 1, false);
  assert.equal(chap.eyebrow, 'CHAPTER 01  ·  第一章');
  assert.equal(chap.headline, '真皮破口与微动脉急缩');
  assert.equal(chap.subheadline, '');

  const cover = splitChapterTitleParts(
    '皮肤划破后的黄金300秒：百亿血小板、纤维蛋白结网与血管重塑工程',
    1,
    true
  );
  assert.equal(cover.headline, '皮肤划破后的黄金300秒');
  assert.equal(cover.subheadline, '百亿血小板、纤维蛋白结网与血管重塑工程');

  // 3. Verify smart number/unit/quoted-term highlight tokenization preserves 100% verbatim text
  const line = '短短300秒内，百亿血小板筑起15微米“初级止血栓”';
  const tokens = tokenizeSubtitleHighlights(line, true);
  assert.equal(tokens.map((t) => t.text).join(''), line, 'Tokenizer must preserve exact text');
  const highlighted = tokens.filter((t) => t.isHighlight).map((t) => t.text);
  assert.ok(highlighted.includes('300秒'));
  assert.ok(highlighted.includes('百亿'));
  assert.ok(highlighted.includes('15微米'));
  assert.ok(highlighted.includes('“初级止血栓”'));

  // Disabled highlight returns single monochrome token
  const mono = tokenizeSubtitleHighlights(line, false);
  assert.equal(mono.length, 1);
  assert.equal(mono[0].isHighlight, false);

  // 4. Verify balanced 2-line comma split (<= 2*cap) & 3-line safety cap (> 2*cap) never split numbers from units
  const wrapped2 = wrapSubtitleLines('血管破口在0.1秒内触发急缩，瞬间把失血量压低70%', 16);
  assert.equal(wrapped2.length, 2);
  assert.equal(wrapped2.join(''), '血管破口在0.1秒内触发急缩，瞬间把失血量压低70%');
  assert.ok(wrapped2[0].endsWith('，'), 'Should prefer splitting cleanly right after Chinese comma');

  const wrapped3 = wrapSubtitleLines('血管破口在0.1秒内触发平滑肌剧烈反射收缩，瞬间把失血流速压低70%', 16);
  assert.equal(wrapped3.length, 3);
  assert.equal(wrapped3.join(''), '血管破口在0.1秒内触发平滑肌剧烈反射收缩，瞬间把失血流速压低70%');
});


test('v7.2.1 high-contrast dual-stroke platform safe-zone overlay renders mock UI labels in preview and auto-hides 100% during export', () => {
  const ops: string[] = [];
  const drawnTexts: string[] = [];
  const mockCtx = {
    save: () => ops.push('save'),
    restore: () => ops.push('restore'),
    clearRect: () => ops.push('clearRect'),
    fillRect: () => ops.push('fillRect'),
    strokeRect: () => ops.push('strokeRect'),
    beginPath: () => ops.push('beginPath'),
    closePath: () => ops.push('closePath'),
    moveTo: () => ops.push('moveTo'),
    lineTo: () => ops.push('lineTo'),
    quadraticCurveTo: () => ops.push('qCurve'),
    arc: () => ops.push('arc'),
    ellipse: () => ops.push('ellipse'),
    roundRect: () => ops.push('roundRect'),
    fill: () => ops.push('fill'),
    stroke: () => ops.push('stroke'),
    setLineDash: () => ops.push('setLineDash'),
    translate: () => {},
    rotate: () => {},
    scale: () => {},
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    measureText: (txt: string) => ({ width: txt.length * 14 }),
    fillText: (txt: string) => {
      drawnTexts.push(txt);
    },
    strokeText: () => {},
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    miterLimit: 10,
    globalAlpha: 1,
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetY: 0,
    textAlign: 'left',
    textBaseline: 'alphabetic',
  } as unknown as CanvasRenderingContext2D;

  const ar916 = INITIAL_PRESETS_COLLECTION.aspectRatios.find((a) => a.id === 'ar-9-16')!;
  drawPlatformSafeZoneOverlay(mockCtx, 1080, 1920, ar916);

  // Must draw dual-layer strokeRect (dark backing + bright dashed foreground) and clear Chinese UI zone labels
  const strokeRectCount = ops.filter((o) => o === 'strokeRect').length;
  assert.equal(strokeRectCount, 2, 'Safe-zone box must use dual-stroke (dark backing + bright foreground) for universal contrast');
  assert.ok(drawnTexts.some((t) => t.includes('安全净空参考')));
  assert.ok(drawnTexts.some((t) => t.includes('右侧图标 16%')));
  assert.ok(drawnTexts.some((t) => t.includes('底部账号 / 简介文案遮挡区 (20%)')));
  assert.ok(drawnTexts.includes('点赞') && drawnTexts.includes('评论'));

  // Verify renderCompositeFrame NEVER draws safe-zone overlay when isExporting === true even if showSafeZoneOverlay === true!
  drawnTexts.length = 0;
  const proj = DEFAULT_V70_HEMOSTASIS_300S_BUNDLE.project;
  const plans = computeAudioVideoAlignment(proj.shots, [], [], 'per_shot', true);
  renderCompositeFrame({
    ctx: mockCtx,
    canvasWidth: 1080,
    canvasHeight: 1920,
    currentTimeSec: 5.0,
    project: proj,
    visualStyle: INITIAL_PRESETS_COLLECTION.visualStyles[0],
    aspectRatio: ar916,
    titleSubtitle: INITIAL_PRESETS_COLLECTION.titleSubtitles[0],
    alignmentPlans: plans,
    subtitles: [],
    showSafeZoneOverlay: true,
    isExporting: true,
  });
  assert.ok(
    !drawnTexts.some((t) => t.includes('安全净空参考')),
    'Safe-zone overlay must be 100% hidden when isExporting is true'
  );
});


test('v7.3.0 zero shot-replay engine: all 36 shots of Golden 300s with native 8.0s Flow clips compute single-pass rates & real FFmpeg 8.0s->14.6s render never loops back to 0.0s', async () => {
  const proj = DEFAULT_V70_HEMOSTASIS_300S_BUNDLE.project;
  const native8sVideos = proj.shots.map((s, idx) => ({
    id: `v8s-${idx + 1}`,
    fileName: `Shot_${String(idx + 1).padStart(2, '0')}.mp4`,
    objectUrl: `blob:mock-${idx + 1}`,
    naturalDurationSec: 8.0,
    width: 720,
    height: 1280,
    assignedTargetId: s.id,
  }));

  const plans = computeAudioVideoAlignment(proj.shots, native8sVideos, [], 'per_shot', true);
  assert.equal(plans.length, 36);

  for (let i = 0; i < plans.length; i++) {
    const p = plans[i];
    const prevDissolveSec = i > 0 && plans[i - 1].transitionToNext === 'dissolve' ? 0.375 : 0;
    const shiftedStart = p.videoOffsetInFileSec + prevDissolveSec * p.playbackRate;
    const singlePassAvailSec = (8.0 - shiftedStart) / p.playbackRate;
    assert.ok(
      singlePassAvailSec >= p.effectiveDurationSec + 0.18,
      `Shot #${p.globalIndex} (${p.effectiveDurationSec}s, rate=${p.playbackRate}) would run out of 8.0s clip at ${singlePassAvailSec.toFixed(2)}s!`
    );
  }

  // Real FFmpeg pixel verification: encode an 8.0s split-color clip (0..4s pure Red, 4..8s pure Green)
  // into a 14.60s (350 frames @ 24fps) slot (even passing stale playbackRate=0.88 to verify server hard anti-loop clamp!)
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'v73_zero_replay_'));
  const split8sClip = path.join(tmpRoot, 'split_red4s_green4s.mp4');
  const wav15s = path.join(tmpRoot, 'voice_14_6s.wav');

  try {
    execFileSync('ffmpeg', [
      '-nostdin', '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=#FF0000:s=360x640:r=24:d=4.0',
      '-f', 'lavfi', '-i', 'color=c=#00FF00:s=360x640:r=24:d=4.0',
      '-f', 'lavfi', '-i', 'sine=frequency=320:sample_rate=48000:d=8.0',
      '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]',
      '-map', '[v]', '-map', '2:a',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', split8sClip,
    ]);
    execFileSync('ffmpeg', [
      '-nostdin', '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=14.6',
      '-c:a', 'pcm_s16le', wav15s,
    ]);

    const tVid = saveTempUploadedBuffer(fs.readFileSync(split8sClip), 'mp4');
    const tWav = saveTempUploadedBuffer(fs.readFileSync(wav15s), 'wav');

    const started = startFfmpegMasterRenderJob(tmpRoot, {
      projectTitle: 'v7.3零重播单程插帧慢放验证',
      width: 360,
      height: 640,
      fps: 24,
      totalDurationSec: 14.6,
      masterWavTempId: tWav,
      nativeVideoSfxVolumePercent: 100,
      segments: [
        {
          shotId: 's36',
          globalIndex: 36,
          actIndex: 5,
          effectiveDurationSec: 14.6,
          playbackRate: 0.88, // Intentionally pass old 0.88x floor to verify server auto-clamps to ~0.52x single-pass!
          videoTempId: tVid,
          videoOffsetInFileSec: 0,
          transitionToNext: 'dip_dark',
        },
      ],
      overlayIntervals: [{ durationSec: 14.6, pngBase64: null }],
    });

    let snap = getFfmpegRenderJobStatus(started.jobId);
    const deadline = Date.now() + 45_000;
    while (Date.now() < deadline && snap && snap.status === 'running') {
      await new Promise((r) => setTimeout(r, 90));
      snap = getFfmpegRenderJobStatus(started.jobId);
    }
    assert.equal(snap?.status, 'done', `v7.3 slow-mo render failed: ${snap?.error}`);

    const rawFrames = execFileSync('ffmpeg', [
      '-nostdin', '-hide_banner', '-loglevel', 'error',
      '-i', snap!.result!.mp4Path,
      '-vf', 'format=rgb24,crop=2:2:180:320',
      '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-',
    ]);
    const frameCount = Math.floor(rawFrames.length / 12);
    assert.equal(frameCount, 350, `Expected exact 350 frames (14.6s @ 24fps), got ${frameCount}`);

    // First half (e.g. frame 48 = 2.0s and frame 120 = 5.0s) must be Red
    for (const f of [48, 120]) {
      const r = rawFrames[f * 12];
      const g = rawFrames[f * 12 + 1];
      assert.ok(r >= 190 && g <= 45, `Expected Red in first half at frame ${f}, got R=${r}, G=${g}`);
    }

    // Second half all the way to t=13.8s (frames 210..332, right before final 0.48s fade-out) must stay 100% Green — NEVER loop back to Red!
    for (let f = 210; f <= 332; f += 12) {
      const r = rawFrames[f * 12];
      const g = rawFrames[f * 12 + 1];
      assert.ok(
        g >= 180 && r <= 45,
        `SHOT REPLAY LOOP DETECTED at frame ${f} (${(f / 24).toFixed(2)}s): expected second-half Green, but wrapped back to R=${r}, G=${g}!`
      );
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});


test('v7.3.0 hybrid variable-rhythm + 15s-25s+ video continuation (EXTEND_10S): timeline planning, ladder-card harvest filtering, and contiguous 1.0x take slicing within same chapter', () => {
  // 1. Verify flagship fs-hybrid-variable-extend preset plans mixed 4-8s INDEPENDENT cuts + 15s-24s NEW+EXTEND long takes
  const hybridStrategy = INITIAL_PRESETS_COLLECTION.flowStrategies.find(
    (s) => s.id === 'fs-hybrid-variable-extend'
  )!;
  assert.ok(hybridStrategy, 'Missing fs-hybrid-variable-extend preset');
  assert.equal(hybridStrategy.mode, 'hybrid_variable_extend');

  const planned300 = planFlowTimeline(300, hybridStrategy);
  const sum300 = planned300.reduce((acc, s) => acc + s.durationSec, 0);
  assert.equal(sum300, 300, 'planFlowTimeline must sum to exact 300s in hybrid_variable_extend mode');
  assert.ok(planned300.some((s) => s.flowAction === 'INDEPENDENT' && s.durationSec <= 5));
  assert.ok(planned300.some((s) => s.flowAction === 'INDEPENDENT' && s.durationSec >= 7 && s.durationSec <= 8));
  assert.ok(planned300.some((s) => s.flowAction === 'EXTEND_10S'), 'Must include EXTEND_10S video continuation slots');

  // 2. Build a 2-chapter, 9-shot hybrid project mixing INDEPENDENT 8s shots AND a 23s 3-step (NEW+2xEXTEND) + 16s 2-step (NEW+EXTEND) long take in the SAME chapters!
  const hybridProject = {
    ...DEFAULT_V70_HEMOSTASIS_300S_BUNDLE.project,
    projectId: 'proj-v73-hybrid-extend',
    title: 'v7.3四档变速与23s视频接续混排测试',
    totalDurationSec: 67,
    shots: [
      { ...DEFAULT_V70_HEMOSTASIS_300S_BUNDLE.project.shots[0], id: 'hy-s1', actIndex: 1, shotIndexInAct: 1, globalIndex: 1, flowAction: 'INDEPENDENT' as const, durationSec: 4.5, rhythmGear: 'rapid_impact' as const, transitionToNext: 'cut' as const },
      { ...DEFAULT_V70_HEMOSTASIS_300S_BUNDLE.project.shots[1], id: 'hy-s2', actIndex: 1, shotIndexInAct: 2, globalIndex: 2, flowAction: 'INDEPENDENT' as const, durationSec: 8.0, rhythmGear: 'narrative_drive' as const, transitionToNext: 'cut' as const },
      // 23.0s 3-step extended long take inside Act 1 (#3 NEW 8s + #4 EXTEND 8s + #5 EXTEND 7s), followed by another INDEPENDENT #6 inside Act 1!
      { ...DEFAULT_V70_HEMOSTASIS_300S_BUNDLE.project.shots[2], id: 'hy-s3', actIndex: 1, shotIndexInAct: 3, globalIndex: 3, flowAction: 'NEW_15S' as const, durationSec: 8.0, rhythmGear: 'deep_long_take' as const, transitionToNext: 'dissolve' as const },
      { ...DEFAULT_V70_HEMOSTASIS_300S_BUNDLE.project.shots[3], id: 'hy-s4', actIndex: 1, shotIndexInAct: 4, globalIndex: 4, flowAction: 'EXTEND_10S' as const, durationSec: 8.0, rhythmGear: 'deep_long_take' as const, transitionToNext: 'cut' as const },
      { ...DEFAULT_V70_HEMOSTASIS_300S_BUNDLE.project.shots[4], id: 'hy-s5', actIndex: 1, shotIndexInAct: 5, globalIndex: 5, flowAction: 'EXTEND_10S' as const, durationSec: 7.0, rhythmGear: 'deep_long_take' as const, transitionToNext: 'cut' as const },
      { ...DEFAULT_V70_HEMOSTASIS_300S_BUNDLE.project.shots[5], id: 'hy-s6', actIndex: 1, shotIndexInAct: 6, globalIndex: 6, flowAction: 'INDEPENDENT' as const, durationSec: 7.5, rhythmGear: 'narrative_drive' as const, transitionToNext: 'dip_dark' as const },
      // Act 2: 16.0s 2-step extended long take (#7 NEW 8s + #8 EXTEND 8s) + #9 INDEPENDENT 5.0s
      { ...DEFAULT_V70_HEMOSTASIS_300S_BUNDLE.project.shots[6], id: 'hy-s7', actIndex: 2, shotIndexInAct: 1, globalIndex: 7, flowAction: 'NEW_15S' as const, durationSec: 8.0, rhythmGear: 'deep_long_take' as const, transitionToNext: 'cut' as const },
      { ...DEFAULT_V70_HEMOSTASIS_300S_BUNDLE.project.shots[7], id: 'hy-s8', actIndex: 2, shotIndexInAct: 2, globalIndex: 8, flowAction: 'EXTEND_10S' as const, durationSec: 8.0, rhythmGear: 'breathing_swell' as const, transitionToNext: 'dissolve' as const },
      { ...DEFAULT_V70_HEMOSTASIS_300S_BUNDLE.project.shots[8], id: 'hy-s9', actIndex: 2, shotIndexInAct: 3, globalIndex: 9, flowAction: 'INDEPENDENT' as const, durationSec: 5.0, rhythmGear: 'rapid_impact' as const, transitionToNext: 'dip_dark' as const },
    ],
  };

  const takes = groupProjectShotsIntoFlowTakes(hybridProject.shots);
  assert.equal(takes.length, 6, '9 shots with 3 EXTEND_10S steps must group into exact 6 exported Flow takes');
  assert.equal(takes[2].plannedTotalSec, 23);
  assert.equal(takes[4].plannedTotalSec, 16);

  // Simulate Google Flow Main Canvas containing 9 cards (6 final takes + 3 un-extended intermediate base/mid ladder cards!)
  // Chronological creation order (oldest -> newest):
  // s1(8s), s2(8s), s3_base(8s), s4_mid(16s), s5_final(24s), s6(8s), s7_base(8s), s8_final(16s), s9(8s)
  const chronoCards = [
    { id: 'c_s1', dur: 8.0 },
    { id: 'c_s2', dur: 8.0 },
    { id: 'c_s3_base', dur: 8.0 },
    { id: 'c_s4_mid', dur: 16.0 },
    { id: 'c_s5_final24', dur: 24.0 },
    { id: 'c_s6', dur: 8.0 },
    { id: 'c_s7_base', dur: 8.0 },
    { id: 'c_s8_final16', dur: 16.0 },
    { id: 'c_s9', dur: 8.0 },
  ];
  // Grid is newest-first (top-left = newest c_s9)
  const newestFirstCanvas = [...chronoCards].reverse().map((c, gridPos) => ({
    clipId: c.id,
    url: `https://storage.googleapis.com/flow/${c.id}.mp4`,
    cleanUrl: `https://storage.googleapis.com/flow/${c.id}.mp4`,
    tileImgNorm: `https://lh3.googleusercontent.com/p_${c.id}`,
    durationSec: c.dur,
    width: 720,
    height: 1280,
    visualTop: 80 + Math.floor(gridPos / 4) * 260,
    visualLeft: 200 + (gridPos % 4) * 180,
  }));

  // Verify BOTH zero-fingerprint monotonic DP AND URL-fingerprinted harvesting pick the exact 6 final clips!
  const zeroFpHarvest = planChronologicalHarvestSelection(newestFirstCanvas, hybridProject, {}, { reachedCanvasBottom: true });
  assert.equal(zeroFpHarvest.topology, 'per_shot');
  assert.equal(zeroFpHarvest.droppedRetryClipCount, 3);
  assert.deepEqual(
    zeroFpHarvest.selectedClips.map((c) => c.clipId),
    ['c_s1', 'c_s2', 'c_s5_final24', 'c_s6', 'c_s8_final16', 'c_s9']
  );
  assert.deepEqual(
    zeroFpHarvest.selectedClips.map((c) => c.assignedTargetId),
    ['hy-s1', 'hy-s2', 'hy-s3', 'hy-s6', 'hy-s7', 'hy-s9']
  );
  assert.ok(zeroFpHarvest.selectedClips[2].suggestedFileName.startsWith('Take_03_to_05_'));

  const learnedFp: Record<string, string> = {
    'hy-s1': 'https://storage.googleapis.com/flow/c_s1.mp4',
    'hy-s2': 'https://storage.googleapis.com/flow/c_s2.mp4',
    'hy-s3': 'https://storage.googleapis.com/flow/c_s3_base.mp4',
    'hy-s4': 'https://storage.googleapis.com/flow/c_s4_mid.mp4',
    'hy-s5': 'https://storage.googleapis.com/flow/c_s5_final24.mp4',
    'hy-s6': 'https://storage.googleapis.com/flow/c_s6.mp4',
    'hy-s7': 'https://storage.googleapis.com/flow/c_s7_base.mp4',
    'hy-s8': 'https://storage.googleapis.com/flow/c_s8_final16.mp4',
    'hy-s9': 'https://storage.googleapis.com/flow/c_s9.mp4',
  };
  const fpHarvest = planChronologicalHarvestSelection(newestFirstCanvas, hybridProject, learnedFp, { reachedCanvasBottom: true });
  assert.deepEqual(
    fpHarvest.selectedClips.map((c) => c.clipId),
    ['c_s1', 'c_s2', 'c_s5_final24', 'c_s6', 'c_s8_final16', 'c_s9']
  );

  // 3. Verify computeAudioVideoAlignment slices the 24.0s extended clip contiguously across Shots #3, #4, #5 at unified 1.04x rate with internal 'cut' seams!
  const harvestedVideoItems = fpHarvest.selectedClips.map((c, idx) => ({
    id: `hv-${idx + 1}`,
    fileName: c.suggestedFileName,
    objectUrl: c.url,
    naturalDurationSec: c.durationSec,
    width: c.width,
    height: c.height,
    assignedTargetId: c.assignedTargetId,
  }));

  const aligned = computeAudioVideoAlignment(hybridProject.shots, harvestedVideoItems, [], 'per_shot', true);
  assert.equal(aligned.length, 9);
  assert.ok(aligned.every((a) => a.hasRealVideo), 'All 9 shots (including EXTEND_10S members) must report hasRealVideo=true');

  // Check 3-step 23s take (#3, #4, #5 sharing hv-3 of 24.0s)
  assert.equal(aligned[2].videoItemId, 'hv-3');
  assert.equal(aligned[3].videoItemId, 'hv-3');
  assert.equal(aligned[4].videoItemId, 'hv-3');
  assert.equal(aligned[2].playbackRate, aligned[3].playbackRate);
  assert.equal(aligned[3].playbackRate, aligned[4].playbackRate);
  assert.equal(aligned[2].videoOffsetInFileSec, 0);
  assert.ok(
    Math.abs(aligned[3].videoOffsetInFileSec - aligned[2].effectiveDurationSec * aligned[2].playbackRate) < 0.01,
    'Shot #4 must continue at exact tail timestamp of Shot #3 inside 24s extended video'
  );
  assert.ok(
    Math.abs(
      aligned[4].videoOffsetInFileSec -
        (aligned[3].videoOffsetInFileSec + aligned[3].effectiveDurationSec * aligned[3].playbackRate)
    ) < 0.01,
    'Shot #5 must continue at exact tail timestamp of Shot #4 inside 24s extended video'
  );
  assert.equal(aligned[2].transitionToNext, 'cut', 'Internal seam inside continuous extended take must be 0-frame cut, never double-dissolve!');
  assert.equal(aligned[3].transitionToNext, 'cut');
  // Shot #6 (same Act 1, right after extended take!) must bind to its own independent clip hv-4 at offset 0
  assert.equal(aligned[5].videoItemId, 'hv-4');
  assert.equal(aligned[5].videoOffsetInFileSec, 0);

  // 4. Verify exported Chrome extension contains hybrid take harvesting & intra-act detail-exit logic
  const extFiles = buildUniversalChromeExtensionFiles(hybridProject);
  const bgSrc = extFiles.find((f) => f.path.endsWith('background.js'))!.content;
  const spSrc = extFiles.find((f) => f.path.endsWith('sidepanel.js'))!.content;
  assert.ok(bgSrc.includes('isHybridTakeMode'), 'background.js must include hybrid extended take harvesting');
  assert.ok(
    spSrc.includes('const exitDetailOnNewAct = isShotMode && !rawIsExtend && idx > 0'),
    'sidepanel.js must exit Video Detail Timeline Editor whenever transitioning to a non-EXTEND shot, even within the same actIndex'
  );
});

test('v7.4.0 DEFAULT_V74_RELATIVITY_300S_BUNDLE: 37 shots / 25 hybrid extended Flow takes, pure geometric physics decoupling, 300.000s WAV zero-RMS silence-canyon split & 37-card ladder harvest', () => {
  assert.equal(FLOW_STUDIO_VERSION, '7.4.2');
  assert.ok(
    BUILTIN_DEMO_BUNDLES.some((b) => b.id === 'demo-cosmos-relativity-v74-300s'),
    'DEFAULT_V74_RELATIVITY_300S_BUNDLE must be registered in BUILTIN_DEMO_BUNDLES'
  );
  assert.equal(DEFAULT_V74_RELATIVITY_300S_BUNDLE.presetOverrides.flowStrategyId, 'fs-hybrid-variable-extend');
  assert.equal(DEFAULT_V74_RELATIVITY_300S_BUNDLE.presetOverrides.visualStyleId, 'vs-cosmos-nasa');

  const proj = DEFAULT_V74_RELATIVITY_300S_BUNDLE.project;
  assert.equal(proj.projectId, 'proj-relativity-lorentz-v74-hybrid-300s');
  assert.equal(proj.shots.length, 37);

  // 1. Validate standalone v2 blueprint JSON parses with 0 warnings
  const blueprintPath = path.resolve(
    PROJECT_ROOT,
    '../../output/光速不变的代价_洛伦兹变换300秒全案制片蓝图_v2.json'
  );
  assert.ok(fs.existsSync(blueprintPath), `Standalone v2 blueprint JSON must exist at ${blueprintPath}`);
  const parsed = parseAndValidateProjectJson(fs.readFileSync(blueprintPath, 'utf8'));
  assert.equal(parsed.ok, true, parsed.error || 'Blueprint JSON parse failed');
  assert.equal(parsed.warnings.length, 0, `Expected 0 validation warnings, got: ${parsed.warnings.join('; ')}`);
  assert.equal(parsed.project!.shots.length, 37);
  assert.equal(parsed.project!.totalDurationSec, 300);

  // 2. Verify 37 shots group into exact 25 exported Flow takes (15 INDEPENDENT + 8 two-step + 2 three-step 24.4s/28.2s)
  const takes = groupProjectShotsIntoFlowTakes(proj.shots);
  assert.equal(takes.length, 25, `Expected 25 exported Flow takes, got ${takes.length}`);
  const oneStep = takes.filter((t) => t.memberShots.length === 1);
  const twoStep = takes.filter((t) => t.memberShots.length === 2);
  const threeStep = takes.filter((t) => t.memberShots.length === 3);
  assert.equal(oneStep.length, 15);
  assert.equal(twoStep.length, 8);
  assert.equal(threeStep.length, 2);
  assert.equal(Math.round(threeStep[0].plannedTotalSec * 10) / 10, 24.4);
  assert.equal(Math.round(threeStep[1].plannedTotalSec * 10) / 10, 28.2);

  // 3. Verify Dual-Track Science Decoupling: zero algebraic letters/Greek symbols in narrationZh & zero formula/grid bleed in flowPromptEn
  for (const s of proj.shots) {
    assert.ok(!/[A-Za-zγμΔπ]/.test(s.narrationZh), `Shot ${s.id} narrationZh must contain zero algebraic symbols: ${s.narrationZh}`);
    assert.ok(
      !/\b(chalkboard|blackboard|equation|formula|wireframe|coins?)\b/i.test(s.flowPromptEn),
      `Shot ${s.id} flowPromptEn must contain zero formula/grid/metaphor bleed`
    );
    if (s.flowAction === 'EXTEND_10S') {
      assert.ok(s.flowPromptEn.startsWith('Omni Extend seamless continuation:'), `Shot ${s.id} EXTEND_10S must start with Omni Extend prefix`);
    } else {
      assert.ok(s.flowPromptEn.startsWith('Vertical 9:16'), `Shot ${s.id} must start with Vertical 9:16`);
    }
  }

  // 4. Verify auto_audio matching & real 300.000s WAV silence-canyon splitting
  const matched = matchProjectAudioFiles(PROJECT_ROOT, {
    projectTitle: proj.title,
    narrationFile: proj.expectedAudioAssets?.narrationFile,
    bgmFile: proj.expectedAudioAssets?.bgmFile,
    keywords: proj.expectedAudioAssets?.keywords,
  });
  assert.ok(matched.narration, 'Must auto-match 300.000s Relativity Charon WAV');
  assert.ok(matched.bgm, 'Must auto-match 305.000s Relativity Lyria 3.5 MP3');
  assert.equal(matched.narration!.fileName, '光速不变与洛伦兹变换_300秒硬核宇宙纪实_1倍原声旁白_Charon.wav');
  assert.equal(matched.bgm!.fileName, '光速不变与洛伦兹变换_300秒五乐章星际交响配乐_Lyria35.mp3');

  const wavBuf = fs.readFileSync(path.join(PROJECT_ROOT, 'auto_audio', matched.narration!.fileName));
  const sr = wavBuf.readUInt32LE(24);
  const channels = wavBuf.readUInt16LE(22);
  let dataOffset = 12;
  let dataBytes = 0;
  while (dataOffset + 8 <= wavBuf.length) {
    const chunkId = wavBuf.toString('ascii', dataOffset, dataOffset + 4);
    const chunkSize = wavBuf.readUInt32LE(dataOffset + 4);
    if (chunkId === 'data') {
      dataOffset += 8;
      dataBytes = chunkSize;
      break;
    }
    dataOffset += 8 + chunkSize + (chunkSize % 2);
  }
  const totalSamples = Math.floor(dataBytes / (2 * channels));
  assert.equal(Math.round((totalSamples / sr) * 1000) / 1000, 300.0, 'Mastered WAV must be exact 300.000s');

  const mono = new Float32Array(totalSamples);
  for (let i = 0; i < totalSamples; i++) {
    mono[i] = wavBuf.readInt16LE(dataOffset + i * 2 * channels) / 32768;
  }

  const splitWeights = computeAudioFirstSplitWeights(proj.shots, totalSamples / sr);
  const splitSegs = splitCombinedPcmByShotWeights(mono, sr, splitWeights, true);
  assert.equal(splitSegs.length, 37);
  assert.equal(
    splitSegs.reduce((acc, seg) => acc + seg.length, 0),
    totalSamples,
    '37 split audio segments must conserve 100% of 300.000s samples with 0.000s cumulative drift'
  );

  let cumSamples = 0;
  const checkWin = Math.round(sr * 0.12);
  for (let i = 0; i < 36; i++) {
    cumSamples += splitSegs[i].length;
    let sq = 0;
    let cnt = 0;
    for (let k = Math.max(0, cumSamples - checkWin); k < Math.min(totalSamples, cumSamples + checkWin); k++) {
      sq += mono[k] * mono[k];
      cnt++;
    }
    const rms = Math.sqrt(sq / Math.max(1, cnt));
    assert.ok(
      rms < 0.0005,
      `Relativity Cut #${i + 1} at ${(cumSamples / sr).toFixed(3)}s must sit inside pure zero-RMS silence canyon, got RMS=${rms}`
    );
  }

  // 5. Simulate all 37 generated cards on Google Flow Main Canvas (25 final takes + 12 intermediate ladder cards)
  // and verify planChronologicalHarvestSelection discards all 12 ladder cards and aligns all 37 shots to exact 300.00s!
  const chronoCards: Array<{ id: string; dur: number }> = [];
  for (const take of takes) {
    for (let step = 0; step < take.memberShots.length; step++) {
      chronoCards.push({
        id: `rel_take${take.takeIndex + 1}_step${step + 1}`,
        dur: (step + 1) * 8.0,
      });
    }
  }
  assert.equal(chronoCards.length, 37);
  const domVisualNewestFirst = [...chronoCards].reverse().map((c, idx) => ({
    clipId: c.id,
    url: `https://storage.googleapis.com/flow/${c.id}.mp4`,
    cleanUrl: `https://storage.googleapis.com/flow/${c.id}.mp4`,
    durationSec: c.dur,
    width: 720,
    height: 1280,
    domOrderIndex: idx,
    visualTop: Math.floor(idx / 4) * 320,
    visualLeft: (idx % 4) * 240,
  }));

  const harvested = planChronologicalHarvestSelection(domVisualNewestFirst, proj);
  assert.equal(harvested.topology, 'per_shot');
  assert.equal(harvested.selectedClips.length, 25, 'Must discard 12 un-extended base/mid ladder cards and harvest exact 25 final takes');
  for (let t = 0; t < 25; t++) {
    assert.equal(harvested.selectedClips[t].assignedTargetId, takes[t].leadShot.id);
    assert.equal(harvested.selectedClips[t].durationSec, takes[t].memberShots.length * 8.0);
  }

  const harvestedVideoItems = harvested.selectedClips.map((c, idx) => ({
    id: `rel-vid-${idx + 1}`,
    fileName: c.suggestedFileName,
    objectUrl: c.url,
    naturalDurationSec: c.durationSec,
    width: 720,
    height: 1280,
    assignedTargetId: c.assignedTargetId,
  }));
  const aligned37 = computeAudioVideoAlignment(proj.shots, harvestedVideoItems, [], 'per_shot', true);
  assert.equal(aligned37.length, 37);
  assert.equal(Math.round(aligned37[36].timelineEndSec * 100) / 100, 300.0);
  assert.ok(aligned37.every((p) => p.hasRealVideo && p.playbackRate >= 0.5 && p.playbackRate <= 1.7));
});

test('v7.4.1 universal Image<->Video auto-switching across all 5 launch buttons, anti-poison media tab scoring & 9:16 JSON import sync', () => {
  const files = buildUniversalChromeExtensionFiles(DEFAULT_V74_RELATIVITY_300S_BUNDLE.project);
  const contentJs = files.find((f) => f.path === 'content.js')?.content || '';
  const sidepanelJs = files.find((f) => f.path === 'sidepanel.js')?.content || '';
  const sidepanelHtml = files.find((f) => f.path === 'sidepanel.html')?.content || '';
  const manifestJson = JSON.parse(files.find((f) => f.path === 'manifest.json')?.content || '{}');

  assert.equal(manifestJson.version, '7.4.2');
  assert.ok(contentJs.includes('const pickBestMediaModeOption = (candidates, targetIsImage, excludeEl) =>'), 'scored media mode picker present');
  assert.ok(contentJs.includes('unwrapClickableToggleTarget'), 'unwraps mat-button-toggle inner button');
  assert.ok(contentJs.includes('const needAutoModeSwitch ='), 'RUN_STEP self-heals mismatched Image/Video mode before safety gate');
  assert.ok(contentJs.includes('beforeInfo.mode !== targetMode || midInfo.ratio !== aspectRatio'), 're-verifies aspect ratio after Image<->Video switch');
  assert.ok(sidepanelJs.includes('async function ensureStageFlowModeReady(tab, targetMode, stageLabel)'), 'stage & resume buttons share auto mode switcher');
  assert.ok(sidepanelJs.includes("rpAspect.includes('9-16') || rpAspect.includes('9:16')"), 'manual JSON import detects renderPlan.aspectRatioId ar-9-16');
  assert.ok(sidepanelHtml.includes('① 仅跑参考图 (自动切图)') && sidepanelHtml.includes('② 仅跑全片视频 (自动切视)'));
});

test('v7.4.2 zero-warning first-try Image<->Video mode switching: CDP_PREWARM infobar layout settle before getBoundingClientRect, 3-stage popover opener & silent auto-heal loop', () => {
  const files = buildUniversalChromeExtensionFiles(DEFAULT_V74_RELATIVITY_300S_BUNDLE.project);
  const backgroundJs = files.find((f) => f.path === 'background.js')?.content || '';
  const contentJs = files.find((f) => f.path === 'content.js')?.content || '';
  const sidepanelJs = files.find((f) => f.path === 'sidepanel.js')?.content || '';

  // 1. background.js pre-warms CDP & waits 240ms after newly attaching debugger so ~40px infobar viewport shift settles
  assert.ok(backgroundJs.includes("if (msg.type === 'CDP_PREWARM')"), 'background.js exposes CDP_PREWARM');
  assert.ok(backgroundJs.includes("sendCdp(tabId, 'Page.bringToFront', {})"), 'newly attached debugger brings Flow tab to front');
  assert.ok(backgroundJs.includes('newlyAttached: true'), 'ensureCdpAttached flags newlyAttached layout shift');

  // 2. content.js awaits ensureCdpViewportReady BEFORE measuring getCenterCoords in smartHardwareOrDomClick & hardwareFillPromptText
  const clickFnIdx = contentJs.indexOf('async function smartHardwareOrDomClick');
  assert.ok(clickFnIdx > 0, 'smartHardwareOrDomClick exists');
  const clickSlice = contentJs.slice(clickFnIdx, clickFnIdx + 420);
  assert.ok(
    clickSlice.indexOf('ensureCdpViewportReady(true)') > 0 &&
      clickSlice.indexOf('ensureCdpViewportReady(true)') < clickSlice.indexOf('getCenterCoords(el)'),
    'smartHardwareOrDomClick must pre-warm CDP and settle infobar layout BEFORE measuring getCenterCoords(el)'
  );

  // 3. autoSwitchFlowMediaMode uses 3-stage openModePopoverReliable, clickOverlayOptionReliable, avoidInsertButtons & 2-pass self-healing
  assert.ok(contentJs.includes('const openModePopoverReliable = async () =>'), '3-stage popover opener present');
  assert.ok(contentJs.includes('const clickOverlayOptionReliable = async (rawOpt, traceLabel) =>'), 'dual-mode option activator present');
  assert.ok(contentJs.includes('avoidInsertButtons: true'), 'settings overlay close avoids accidental insert/add buttons');

  // 4. sidepanel.js unifies btnFullPipeline & stage buttons on ensureStageFlowModeReady with silent autoHealAttempt + retry loop
  assert.ok(sidepanelJs.includes('if (autoHealAttempt < 1)'), 'ensureStageFlowModeReady performs silent auto-heal before showing red banner');
  assert.ok(sidepanelJs.includes("ensureStageFlowModeReady(tab, 'image', '阶段① 切换图片模式')"), 'btnFullPipeline Phase 1 uses unified self-healing switcher');
  assert.ok(sidepanelJs.includes("ensureStageFlowModeReady(tab, 'video', '阶段② 切换视频模式')"), 'btnFullPipeline Phase 2 uses unified self-healing switcher');
});
