import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { computeAudioVideoAlignment } from '../engine/promptCompiler';
import { buildUniversalChromeExtensionFiles } from '../engine/universalExtensionBuilder';
import { DEFAULT_V70_HEMOSTASIS_300S_BUNDLE } from '../data/demoProjects';
import {
  renderMasterMp4WithLocalFfmpeg,
  saveHarvestedClipToDiskCache,
  saveTempUploadedBuffer,
} from './win11FfmpegHub';

const execFileAsync = promisify(execFile);

function makeSineWav(durationSec = 2.0, sampleRate = 44100): Buffer {
  const numSamples = Math.floor(durationSec * sampleRate);
  const dataBytes = numSamples * 4;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < numSamples; i++) {
    const s = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 8000);
    buf.writeInt16LE(s, 44 + i * 4);
    buf.writeInt16LE(s, 44 + i * 4 + 2);
  }
  return buf;
}

test('v7.4.3 exported extension scripts pass JS syntax parse and include direct Service Worker disk persistence + sidepanel shot.id preservation', () => {
  const files = buildUniversalChromeExtensionFiles(DEFAULT_V70_HEMOSTASIS_300S_BUNDLE.project);
  const bg = files.find((f) => f.path === 'background.js')?.content || '';
  const sp = files.find((f) => f.path === 'sidepanel.js')?.content || '';
  const ct = files.find((f) => f.path === 'content.js')?.content || '';

  // Syntax validation
  assert.doesNotThrow(() => new Function(bg), 'background.js must have valid JS syntax');
  assert.doesNotThrow(() => new Function(sp), 'sidepanel.js must have valid JS syntax');
  assert.doesNotThrow(() => new Function(ct), 'content.js must have valid JS syntax');

  // Key v7.4.3 anti-blank-video safeguards
  assert.ok(
    bg.includes('/api/hub/harvest-cache/save?'),
    'background.js Service Worker must persist harvested blobs directly to Win11 Hub disk'
  );
  assert.ok(
    !bg.includes('if (urlAgeMs > 52000)'),
    'background.js must not pre-emptively click into detail view at 52s before trying direct signed URL fetch'
  );
  assert.ok(
    bg.includes('await chrome.tabs.reload(t.id)'),
    'background.js must wake discarded 127.0.0.1:3000 workbench tabs'
  );
  assert.ok(
    sp.includes("id: s.id || ('shot-' + (idx + 1))"),
    'sidepanel.js JSON import must preserve shot.id'
  );
  assert.ok(
    sp.includes('/api/hub/push-blueprint'),
    'sidepanel.js JSON import must auto-sync full blueprint to local Win11 Hub'
  );
});

test('v7.4.3 computeAudioVideoAlignment matches mixed custom shot.id and positional shot-N bindings 100% without dropping frames', () => {
  const shots = [
    {
      id: 'dino-v2-s01',
      globalIndex: 1,
      actIndex: 1,
      shotIndexInAct: 1,
      flowAction: 'INDEPENDENT' as const,
      durationSec: 9.0,
      actTitle: '序幕',
      visualSummaryZh: '镜头1',
      flowPromptEn: 'Shot 1',
      narrationZh: '解说1',
      ingredientRefs: [],
      cameraMovement: '推进',
    },
    {
      id: 'dino-v2-s02',
      globalIndex: 2,
      actIndex: 1,
      shotIndexInAct: 2,
      flowAction: 'INDEPENDENT' as const,
      durationSec: 9.5,
      actTitle: '序幕',
      visualSummaryZh: '镜头2',
      flowPromptEn: 'Shot 2',
      narrationZh: '解说2',
      ingredientRefs: [],
      cameraMovement: '推进',
    },
  ];

  // Video 1 bound to custom id 'dino-v2-s01', Video 2 bound to sidepanel fallback 'shot-2'
  const mixedVideos = [
    {
      id: 'v1',
      fileName: 'Shot_01.mp4',
      objectUrl: 'blob:1',
      naturalDurationSec: 15,
      width: 720,
      height: 1280,
      assignedTargetId: 'dino-v2-s01',
    },
    {
      id: 'v2',
      fileName: 'Shot_02.mp4',
      objectUrl: 'blob:2',
      naturalDurationSec: 15,
      width: 720,
      height: 1280,
      assignedTargetId: 'shot-2',
    },
  ];

  const plans = computeAudioVideoAlignment(shots, mixedVideos, [], 'per_shot', true);
  assert.equal(plans.length, 2);
  assert.equal(plans[0].hasRealVideo, true);
  assert.equal(plans[0].videoItemId, 'v1');
  assert.equal(plans[1].hasRealVideo, true, 'Shot #2 with positional shot-2 binding must NOT be dropped');
  assert.equal(plans[1].videoItemId, 'v2');
});

test('v7.4.3 renderMasterMp4WithLocalFfmpeg blocks 0-video blank render when requireRealVideos=true and auto-recovers real video from _harvested_clips when videoTempId is null', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'flowstudio_v743_test_'));
  try {
    const wavId1 = saveTempUploadedBuffer(makeSineWav(2.0), 'wav');

    // 1) With 0 videos on disk and videoTempId: null, requireRealVideos: true MUST reject instead of producing blank #0D1322 MP4
    await assert.rejects(
      () =>
        renderMasterMp4WithLocalFfmpeg(tmpRoot, {
          projectId: 'cretaceous-showoffs-photoreal-v2',
          requireRealVideos: true,
          projectTitle: '零画面拦截测试',
          width: 720,
          height: 1280,
          fps: 24,
          totalDurationSec: 2.0,
          masterWavTempId: wavId1,
          segments: [
            {
              shotId: 'dino-v2-s01',
              globalIndex: 1,
              actIndex: 1,
              effectiveDurationSec: 2.0,
              playbackRate: 1.0,
              videoTempId: null,
              videoOffsetInFileSec: 0,
            },
          ],
          overlayIntervals: [{ durationSec: 2.0, pngBase64: null }],
        }),
      /未检测到任何已回传落盘的真实分镜视频/
    );

    // 2) Simulate Service Worker having persisted bright red video directly to _harvested_clips/cretaceous-showoffs-photoreal-v2/ with targetId 'shot-1'
    const redClipPath = path.join(tmpRoot, 'sw_red_clip.mp4');
    await execFileAsync('ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=#E11D48:s=360x640:r=24:d=3.0',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      redClipPath,
    ]);
    saveHarvestedClipToDiskCache(tmpRoot, {
      projectId: 'cretaceous-showoffs-photoreal-v2',
      clipId: 'vid_sw_1',
      assignedTargetId: 'shot-1',
      fileName: 'Shot_01.mp4',
      topology: 'per_shot',
      naturalDurationSec: 3.0,
      width: 360,
      height: 640,
      buffer: fs.readFileSync(redClipPath),
    });

    const wavId2 = saveTempUploadedBuffer(makeSineWav(2.0), 'wav');
    // Frontend passes videoTempId: null (simulating discarded background tab), shotId: 'dino-v2-s01'
    const res = await renderMasterMp4WithLocalFfmpeg(tmpRoot, {
      projectId: 'cretaceous-showoffs-photoreal-v2',
      requireRealVideos: true,
      projectTitle: '磁盘自愈有画面测试',
      width: 360,
      height: 640,
      fps: 24,
      totalDurationSec: 2.0,
      masterWavTempId: wavId2,
      segments: [
        {
          shotId: 'dino-v2-s01',
          globalIndex: 1,
          actIndex: 1,
          effectiveDurationSec: 2.0,
          playbackRate: 1.0,
          videoTempId: null,
          videoOffsetInFileSec: 0,
        },
      ],
      overlayIntervals: [{ durationSec: 2.0, pngBase64: null }],
    });

    assert.ok(fs.existsSync(res.mp4Path), 'Synthesized MP4 must exist');
    // Sample pixel color of frame 1 to prove it rendered the bright red harvested clip (#E11D48), NOT #0D1322 dark fallback!
    const { stdout: rawRgb } = await execFileAsync(
      'ffmpeg',
      ['-v', 'error', '-i', res.mp4Path, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
      { encoding: 'buffer', maxBuffer: 10 * 1024 * 1024 }
    );
    const r = rawRgb[0];
    const b = rawRgb[2];
    assert.ok(r > 180 && b < 120, `Expected bright red video pixel from disk-cached clip, got R=${r}, B=${b}`);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
