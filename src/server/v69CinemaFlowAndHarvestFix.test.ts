import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { computeAudioVideoAlignment } from '../engine/promptCompiler';
import { DEFAULT_V68_PURE_SCIENCE_IMMUNE_BUNDLE } from '../data/demoProjects';
import { buildUniversalChromeExtensionFiles } from '../engine/universalExtensionBuilder';
import {
  getFfmpegRenderJobStatus,
  saveTempUploadedBuffer,
  startFfmpegMasterRenderJob,
} from './win11FfmpegHub';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

test('v6.9 Action-Arc Pacing covers 68%-100% of 15s Veo clips at <=1.42x with climax lead-in offset while locking 166.84s audio timeline', () => {
  const shots = DEFAULT_V68_PURE_SCIENCE_IMMUNE_BUNDLE.project.shots;
  const videos = shots.map((s, idx) => ({
    id: `vid-${idx + 1}`,
    fileName: `Shot_${idx + 1}.mp4`,
    objectUrl: `blob:v${idx + 1}`,
    naturalDurationSec: 15.0,
    width: 720,
    height: 1280,
    assignedTargetId: s.id,
  }));
  const narrations = shots.map((s, idx) => ({
    id: `nar-split-${s.id}-${idx}`,
    fileName: `nar_${idx + 1}.wav`,
    objectUrl: `blob:a${idx + 1}`,
    durationSec: s.durationSec,
    assignedShotId: s.id,
  }));

  const plans = computeAudioVideoAlignment(shots, videos, narrations, 'per_shot', true);
  assert.equal(plans.length, 20);
  assert.equal(plans[19].timelineEndSec, 166.84, 'Master Audio-First duration must stay exact 166.84s');

  for (const p of plans) {
    assert.ok(p.playbackRate >= 1.15 && p.playbackRate <= 1.42, `Rate ${p.playbackRate} must stay in natural 1.15x-1.42x documentary range`);
    const coveredPlusOffset = p.videoOffsetInFileSec + p.effectiveDurationSec * p.playbackRate;
    assert.ok(
      coveredPlusOffset >= 10.0 && coveredPlusOffset <= 15.05,
      `Shot #${p.globalIndex} should reach deep into the 10s-15s climax/completion zone, got ${coveredPlusOffset.toFixed(2)}s`
    );
  }
});

test('v6.9 Chrome extension enforces cleanUrl cryptographic object-path check, coordinate-safe grid scan, and in-flight Stop/Resume guard', () => {
  const files = buildUniversalChromeExtensionFiles(DEFAULT_V68_PURE_SCIENCE_IMMUNE_BUNDLE.project);
  const contentJs = files.find((f) => f.path === 'content.js')!.content;
  const bgJs = files.find((f) => f.path === 'background.js')!.content;
  const spJs = files.find((f) => f.path === 'sidepanel.js')!.content;

  assert.ok(contentJs.includes('matchesExpectedCleanUrl(info.url)'), 'REFRESH_FLOW_CLIP_URL must enforce cleanUrl identity gate');
  assert.ok(contentJs.includes("candidateUrl = '__WRONG_CLIP__'"), 'Must reject mismatched cards instead of downloading duplicate clips');
  assert.ok(contentJs.includes('foundSoFar: discovered.length'));
  assert.ok(!contentJs.includes('if (cardKeySig && prev.cardKeySig && cardKeySig === prev.cardKeySig) return true;'));
  assert.ok(!bgJs.includes('Object.values(ckSt)[0]'));
  assert.ok(bgJs.includes('REFRESH_FLOW_CLIP_URL') && bgJs.includes('/api/hub/harvest-cache/save?'));
  assert.ok(spJs.includes('检测到 Google Flow 云端仍有在途渲染卡片'));
  assert.ok(spJs.includes('triggerHarvestToStudioNow(null, true)'));

  const appSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'App.tsx'), 'utf8');
  const ssvSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'components', 'SynthesizerStudioView.tsx'), 'utf8');
  assert.ok(appSrc.includes('userTunedAudioMixProjectIdRef'));
  assert.ok(appSrc.includes("message: '自动收片暂未检出可用成片，已复位待命'"));
  assert.ok(ssvSrc.includes('const liveMix = audioMixRef.current;'));
});

test('v6.9 FFmpeg pipeline renders true 0.25s (6-frame) intra-chapter optical cross-dissolve + sfx micro-fades with exact frame conservation', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'v69_optical_dissolve_'));
  const redClip = path.join(tmpRoot, 'red_3s.mp4');
  const blueClip = path.join(tmpRoot, 'blue_3s.mp4');
  const wavFile = path.join(tmpRoot, 'master_3s.wav');

  try {
    execFileSync('ffmpeg', [
      '-nostdin', '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=#FF0000:s=720x1280:r=24:d=3.0',
      '-f', 'lavfi', '-i', 'sine=frequency=400:sample_rate=48000:d=3.0',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', redClip,
    ]);
    execFileSync('ffmpeg', [
      '-nostdin', '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=#0000FF:s=720x1280:r=24:d=3.0',
      '-f', 'lavfi', '-i', 'sine=frequency=520:sample_rate=48000:d=3.0',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', blueClip,
    ]);
    execFileSync('ffmpeg', [
      '-nostdin', '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'sine=frequency=260:sample_rate=44100:d=3.0', '-ac', '2', wavFile,
    ]);

    const tRed = saveTempUploadedBuffer(fs.readFileSync(redClip), 'mp4');
    const tBlue = saveTempUploadedBuffer(fs.readFileSync(blueClip), 'mp4');
    const tWav = saveTempUploadedBuffer(fs.readFileSync(wavFile), 'wav');

    const started = startFfmpegMasterRenderJob(tmpRoot, {
      projectTitle: 'v6.9光学叠化转场验证',
      width: 720,
      height: 1280,
      fps: 0,
      totalDurationSec: 3.0,
      masterWavTempId: tWav,
      nativeVideoSfxVolumePercent: 65,
      segments: [
        {
          shotId: 's1',
          globalIndex: 1,
          actIndex: 1,
          effectiveDurationSec: 1.5,
          playbackRate: 1.0,
          videoTempId: tRed,
          videoOffsetInFileSec: 0,
        },
        {
          shotId: 's2',
          globalIndex: 2,
          actIndex: 1,
          effectiveDurationSec: 1.5,
          playbackRate: 1.0,
          videoTempId: tBlue,
          videoOffsetInFileSec: 0,
        },
      ],
      overlayIntervals: [{ durationSec: 3.0, pngBase64: null }],
    });

    let snap = getFfmpegRenderJobStatus(started.jobId);
    const deadline = Date.now() + 45_000;
    while (Date.now() < deadline && snap && snap.status === 'running') {
      await new Promise((r) => setTimeout(r, 100));
      snap = getFfmpegRenderJobStatus(started.jobId);
    }

    assert.equal(snap?.status, 'done', `Render failed: ${snap?.error}`);
    const mp4Path = snap!.result!.mp4Path;

    const probeJson = JSON.parse(
      execFileSync(
        'ffprobe',
        [
          '-v', 'error', '-count_frames',
          '-show_entries', 'stream=codec_type,nb_read_frames',
          '-of', 'json', mp4Path,
        ],
        { encoding: 'utf8' }
      )
    );
    const vStream = probeJson.streams.find((s: { codec_type: string }) => s.codec_type === 'video');
    assert.equal(Number(vStream.nb_read_frames), 72, 'Exact 72 frames (36+36) must be conserved with zero drift');

    const sampleRgb = (timeSec: number): [number, number, number] => {
      const raw = execFileSync('ffmpeg', [
        '-nostdin', '-hide_banner', '-loglevel', 'error',
        '-ss', timeSec.toFixed(3), '-i', mp4Path,
        '-vf', 'format=rgb24,crop=2:2:360:640',
        '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-',
      ]);
      return [raw[0], raw[1], raw[2]];
    };

    const [rEarly, , bEarly] = sampleRgb(0.5);
    assert.ok(rEarly > 200 && bEarly < 40, `Expected pure Red before dissolve at t=0.50s, got R=${rEarly}, B=${bEarly}`);

    const [rMid, , bMid] = sampleRgb(1.375);
    assert.ok(
      rMid > 45 && bMid > 45,
      `Expected blended Red+Blue optical cross-dissolve at t=1.375s, got R=${rMid}, B=${bMid}`
    );

    const [rLate, , bLate] = sampleRgb(2.0);
    assert.ok(bLate > 200 && rLate < 40, `Expected pure Blue in Shot 2 at t=2.00s, got R=${rLate}, B=${bLate}`);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
