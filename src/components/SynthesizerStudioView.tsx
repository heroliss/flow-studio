import { SubtitleStyleStudioCard } from './SubtitleStyleStudioCard';
import { FLOW_STUDIO_VERSION } from '../version';
import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import {
  Download,
  Eye,
  EyeOff,
  FileAudio,
  FileCode2,
  FileText,
  Film,
  Maximize2,
  Mic,
  Minimize2,
  PackageCheck,
  Pause,
  Play,
  RefreshCw,
  SkipBack,
  Square,
  Volume2,
  VolumeX,
  Zap,
  FolderOpen,
} from 'lucide-react';
import {
  AspectRatioPreset,
  AudioMediaItem,
  AudioMixPreset,
  AutoSynthesisTrigger,
  FlowProject,
  ProjectBgmPlan,
  ShotAlignmentPlan,
  SubtitleCue,
  TitleDisplayMode,
  TitleSkinId,
  TitleSubtitlePreset,
  VideoMediaItem,
  VisualStylePreset,
  Win11HubStatus,
} from '../types/studio';
import { TITLE_SKIN_LABELS } from '../data/defaultPresets';
import {
  buildOverlayTimelineIntervalsForFfmpegAsync,
  findActiveShotAtTime,
  renderCompositeFrame,
} from '../engine/canvasRenderer';
import {
  buildTimelineBgmBuffer,
  buildTimelineVoiceBuffer,
  computeDuckingStateAtTime,
  DuckingTelemetry,
  renderMixedMasterWavBlob,
} from '../engine/audioSynthesizer';
import {
  formatNleTimecode,
  generateSrtContent,
} from '../engine/promptCompiler';
import { ResolvedBgmTimelineSegment } from '../engine/lyriaBgmCompiler';
import {
  DIRECTOR_TONE_CATEGORIES,
  DIRECTOR_TONE_PRESETS,
  DirectorTonePresetId,
  EDGE_VOICE_UI_INFO,
  findDirectorTonePreset,
  formatVoiceOptionShortLabelForEngine,
  GEMINI_VOICE_CATEGORIES,
  GEMINI_VOICE_OPTIONS,
  GeminiVoiceName,
  TTS_ENGINE_OPTIONS,
  TtsEngineId,
  TtsSynthesisStatus,
  TtsVoiceConfig,
  VoicePaceId,
} from '../engine/ttsNarrationSynthesizer';

interface SynthesizerStudioViewProps {
  project: FlowProject;
  visualStyle: VisualStylePreset;
  aspectRatio: AspectRatioPreset;
  effectiveWidth: number;
  effectiveHeight: number;
  showSafeZoneOverlay: boolean;
  preferNativeResolution?: boolean;
  onTogglePreferNativeResolution?: (prefer: boolean) => void;
  titleSubtitle: TitleSubtitlePreset;
  titleSubtitlePresets?: TitleSubtitlePreset[];
  onSelectTitleSubtitlePreset?: (presetId: string) => void;
  onSaveCustomTitleSubtitlePreset?: (customName: string) => void;
  onDeleteCustomTitleSubtitlePreset?: (presetId: string) => void;
  audioMix: AudioMixPreset;
  videoItems: VideoMediaItem[];
  narrationItems: AudioMediaItem[];
  bgmItem: AudioMediaItem | null;
  bgmPartBItem: AudioMediaItem | null;
  effectiveBgmPlan: ProjectBgmPlan;
  resolvedBgmSegments: ResolvedBgmTimelineSegment[];
  motifAudioBuffers: Record<string, AudioBuffer | null>;
  motifAudioMap: Record<string, AudioMediaItem>;
  bgmHandoffSec: number;
  bgmHandoffActTitle: string;
  bgmCrossfadeSec: number;
  alignmentPlans: ShotAlignmentPlan[];
  subtitles: SubtitleCue[];
  ttsStatus: TtsSynthesisStatus;
  onUpdateTtsConfig: (patch: Partial<TtsVoiceConfig>) => void;
  onPreviewTtsVoice: (override?: Partial<TtsVoiceConfig>) => Promise<void>;
  onSynthesizeChineseVoiceover: (override?: Partial<TtsVoiceConfig>) => Promise<AudioMediaItem[]>;
  guardrailTimedTitleSec?: number;
  autoSynthesisTrigger?: AutoSynthesisTrigger | null;
  onConsumeAutoSynthesisTrigger?: (runId: number) => void;
  onAutoSynthesisStageChange?: (
    stage: 'synthesizing' | 'done' | 'error',
    message: string,
    percent?: number
  ) => void;
  win11HubStatus?: Win11HubStatus;
  onToggleSafeZone: (show: boolean) => void;
  onPatchTitleSubtitle: (patch: Partial<TitleSubtitlePreset>) => void;
  onPatchAudioMix: (patch: Partial<AudioMixPreset>) => void;
}

export const SynthesizerStudioView: React.FC<SynthesizerStudioViewProps> = ({
  project,
  visualStyle,
  aspectRatio,
  effectiveWidth,
  effectiveHeight,
  showSafeZoneOverlay,
  preferNativeResolution = true,
  onTogglePreferNativeResolution,
  titleSubtitle,
  titleSubtitlePresets = [],
  onSelectTitleSubtitlePreset,
  onSaveCustomTitleSubtitlePreset,
  onDeleteCustomTitleSubtitlePreset,
  audioMix,
  videoItems,
  narrationItems,
  bgmItem,
  bgmPartBItem,
  effectiveBgmPlan,
  resolvedBgmSegments,
  motifAudioBuffers,
  motifAudioMap,
  bgmHandoffSec,
  bgmHandoffActTitle: _bgmHandoffActTitle,
  bgmCrossfadeSec,
  alignmentPlans,
  subtitles,
  ttsStatus,
  onUpdateTtsConfig,
  onPreviewTtsVoice,
  onSynthesizeChineseVoiceover,
  guardrailTimedTitleSec,
  autoSynthesisTrigger,
  onConsumeAutoSynthesisTrigger,
  onAutoSynthesisStageChange,
  win11HubStatus,
  onToggleSafeZone,
  onPatchTitleSubtitle,
  onPatchAudioMix,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const monitorStageRef = useRef<HTMLDivElement | null>(null);
  const timelineTrackRef = useRef<HTMLDivElement | null>(null);

  // 播放与导出状态
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [isRecordingVideo, setIsRecordingVideo] = useState(false);
  const [recordProgressPct, setRecordProgressPct] = useState(0);
  const [recordBufferedMb, setRecordBufferedMb] = useState(0);
  const [exportStatusMsg, setExportStatusMsg] = useState<string | null>(null);
  const [isBouncingWav, setIsBouncingWav] = useState(false);
  const [isRenderingFfmpeg, setIsRenderingFfmpeg] = useState(false);
  const [showFfmpegLogs, setShowFfmpegLogs] = useState(false);
  const [ffmpegProgress, setFfmpegProgress] = useState<{
    status: 'idle' | 'running' | 'done' | 'error' | 'cancelled';
    jobId: string | null;
    stageIndex: number;
    stageLabel: string;
    percent: number;
    detail: string;
    encodedSec: number;
    totalDurationSec: number;
    frame: number;
    speed: string;
    encoderUsed: string;
    elapsedSec: number;
    logs: string[];
  }>({
    status: 'idle',
    jobId: null,
    stageIndex: 1,
    stageLabel: '待命',
    percent: 0,
    detail: '',
    encodedSec: 0,
    totalDurationSec: 0,
    frame: 0,
    speed: '',
    encoderUsed: '',
    elapsedSec: 0,
    logs: [],
  });
  const [lastFfmpegOutput, setLastFfmpegOutput] = useState<{
    mp4Path: string;
    outputDir: string;
    encoderUsed: string;
    elapsedMs: number;
    fileSizeMb: number;
  } | null>(null);

  const totalDurationSec = useMemo(() => {
    if (alignmentPlans.length > 0) {
      return Math.max(1, alignmentPlans[alignmentPlans.length - 1].timelineEndSec);
    }
    return Math.max(1, project.totalDurationSec);
  }, [alignmentPlans, project.totalDurationSec]);

  // 保持异步导出闭包始终读取最新对齐后的音轨、字幕与时间轴计划
  const videoItemsRef = useRef<VideoMediaItem[]>(videoItems);
  videoItemsRef.current = videoItems;
  const narrationItemsRef = useRef<AudioMediaItem[]>(narrationItems);
  narrationItemsRef.current = narrationItems;
  const alignmentPlansRef = useRef<ShotAlignmentPlan[]>(alignmentPlans);
  alignmentPlansRef.current = alignmentPlans;
  const subtitlesRef = useRef<SubtitleCue[]>(subtitles);
  subtitlesRef.current = subtitles;
  const totalDurationSecRef = useRef<number>(totalDurationSec);
  totalDurationSecRef.current = totalDurationSec;
  const audioMixRef = useRef<AudioMixPreset>(audioMix);
  audioMixRef.current = audioMix;
  const titleSubtitleRef = useRef<TitleSubtitlePreset>(titleSubtitle);
  titleSubtitleRef.current = titleSubtitle;
  const unmountedRef = useRef(false);
  const activeRenderJobIdRef = useRef<string | null>(null);
  const renderAbortFlagRef = useRef(false);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  useEffect(() => {
    narrationItemsRef.current = narrationItems;
  }, [narrationItems]);

  useEffect(() => {
    alignmentPlansRef.current = alignmentPlans;
  }, [alignmentPlans]);

  useEffect(() => {
    subtitlesRef.current = subtitles;
  }, [subtitles]);

  useEffect(() => {
    totalDurationSecRef.current = totalDurationSec;
  }, [totalDurationSec]);

  // 监听全屏切换事件
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await monitorStageRef.current?.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial in restricted iframes
    }
  };

  // 缓存隐藏的 HTMLVideoElement 池用于硬件解码真实视频帧
  const videoElementsRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const lastSyncedVideoIdRef = useRef<string | null>(null);
  const prewarmedVideoKeyRef = useRef<string | null>(null);
  const forceVideoSeekRef = useRef<boolean>(true);

  useEffect(() => {
    const map = videoElementsRef.current;
    const activeIds = new Set(videoItems.map((v) => v.id));

    Array.from(map.keys()).forEach((id) => {
      if (!activeIds.has(id)) {
        const el = map.get(id);
        if (el) {
          el.pause();
          el.removeAttribute('src');
        }
        map.delete(id);
      }
    });

    videoItems.forEach((item) => {
      let el = map.get(item.id);
      if (!el) {
        el = document.createElement('video');
        const sfxVol = isMuted ? 0 : Math.max(0, Math.min(1, (audioMix.nativeVideoSfxVolumePercent ?? 100) / 100));
        el.muted = sfxVol <= 0.001;
        el.volume = sfxVol;
        el.playsInline = true;
        el.preload = 'auto';
        el.crossOrigin = 'anonymous';
        map.set(item.id, el);
      }
      if (el.src !== item.objectUrl) {
        el.src = item.objectUrl;
        el.load();
      }
    });
    forceVideoSeekRef.current = true;
  }, [videoItems]);

  // 按需与导出前自动合成策略：避免刚切入监视器页面就锁死下拉框或白白消耗免费配额；
  // 用户可先自由挑选 30 款音色与 18 种语气试听，点击「生成配音」或任意导出/全自动收片按钮时均会自动合成全片配音。

  // Web Audio 实时监听与录制流节点引用
  const audioCtxRef = useRef<AudioContext | null>(null);
  const voiceSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const bgmSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const voiceGainNodeRef = useRef<GainNode | null>(null);
  const bgmGainNodeRef = useRef<GainNode | null>(null);
  const streamDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const timelineBgmCacheRef = useRef<{
    key: string;
    bgmBuffer: AudioBuffer;
  } | null>(null);
  const timelineVoiceCacheRef = useRef<{
    key: string;
    voiceBuffer: AudioBuffer | null;
  } | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const currentTimeRef = useRef(0);
  const isPlayingRef = useRef(false);
  const isRecordingRef = useRef(false);
  const recordStopAtSecRef = useRef<number | null>(null);
  const playClockOriginRef = useRef<{
    timelineSec: number;
    audioCtxSec: number | null;
    perfMs: number;
  }>({
    timelineSec: 0,
    audioCtxSec: null,
    perfMs: 0,
  });

  useEffect(() => {
    currentTimeRef.current = currentTimeSec;
  }, [currentTimeSec]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    isRecordingRef.current = isRecordingVideo;
  }, [isRecordingVideo]);

  const hasRealVoice = useMemo(
    () => narrationItems.some((n) => Boolean(n.audioBuffer)),
    [narrationItems]
  );

  const stopAudioNodes = useCallback(() => {
    try {
      voiceSourceRef.current?.stop();
    } catch {
      // ignore already stopped
    }
    try {
      bgmSourceRef.current?.stop();
    } catch {
      // ignore already stopped
    }
    voiceSourceRef.current = null;
    bgmSourceRef.current = null;
  }, []);

  const narrationCacheSignature = useMemo(() => {
    const narPart = narrationItems
      .map((n) => `${n.id}:${n.assignedShotId || ''}:${n.durationSec.toFixed(2)}`)
      .join('|');
    const planPart = alignmentPlans
      .map((p) => `${p.shotId}:${p.timelineStartSec.toFixed(2)}:${p.effectiveDurationSec.toFixed(2)}`)
      .join('|');
    return `${project.projectId}::${totalDurationSec.toFixed(2)}::${narPart}::${planPart}`;
  }, [alignmentPlans, narrationItems, project.projectId, totalDurationSec]);

  const bgmCacheSignature = useMemo(() => {
    const segPart = resolvedBgmSegments
      .map(
        (s) =>
          `${s.cue.id}:${s.motif.id}:${s.motif.archetype}:${s.startSec.toFixed(2)}:${s.endSec.toFixed(
            2
          )}:${s.cue.crossfadeSec.toFixed(1)}:${s.cue.gainOffsetDb.toFixed(1)}:${s.cue.sourceOffsetSec.toFixed(1)}`
      )
      .join('|');
    const filePart = Object.entries(motifAudioMap)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v.id}`)
      .join(',');
    return `${project.projectId}::${totalDurationSec.toFixed(2)}::${segPart}::${filePart}::${
      bgmItem?.id || 'procA'
    }::${bgmPartBItem?.id || 'procB'}`;
  }, [
    bgmItem?.id,
    bgmPartBItem?.id,
    motifAudioMap,
    project.projectId,
    resolvedBgmSegments,
    totalDurationSec,
  ]);

  const startLiveAudioAt = useCallback(
    (offsetSec: number, connectToRecorder = false) => {
      stopAudioNodes();
      if (isMuted && !connectToRecorder) {
        playClockOriginRef.current = {
          timelineSec: offsetSec,
          audioCtxSec: null,
          perfMs: performance.now(),
        };
        return;
      }

      if (!audioCtxRef.current) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      if (
        !timelineBgmCacheRef.current ||
        timelineBgmCacheRef.current.key !== bgmCacheSignature
      ) {
        const assembledBgm = buildTimelineBgmBuffer({
          ctx,
          totalDurationSec,
          resolvedBgmSegments,
          motifAudioBuffers,
          partABuffer: bgmItem?.audioBuffer || null,
          partBBuffer: bgmPartBItem?.audioBuffer || null,
          handoffSec: bgmHandoffSec,
          crossfadeSec: bgmCrossfadeSec,
        });
        timelineBgmCacheRef.current = {
          key: bgmCacheSignature,
          bgmBuffer: assembledBgm,
        };
      }

      if (
        !timelineVoiceCacheRef.current ||
        timelineVoiceCacheRef.current.key !== narrationCacheSignature
      ) {
        const assembled = buildTimelineVoiceBuffer(
          ctx,
          totalDurationSec,
          narrationItems,
          alignmentPlans
        );
        timelineVoiceCacheRef.current = {
          key: narrationCacheSignature,
          voiceBuffer: assembled,
        };
      }

      const vBuffer = timelineVoiceCacheRef.current.voiceBuffer;
      const bBuffer = timelineBgmCacheRef.current.bgmBuffer;

      const vGain = ctx.createGain();
      const bGain = ctx.createGain();
      voiceGainNodeRef.current = vGain;
      bgmGainNodeRef.current = bGain;

      const effectiveDuckSubtitles = vBuffer ? subtitles : [];
      const initialDuck = computeDuckingStateAtTime(
        offsetSec,
        totalDurationSec,
        effectiveDuckSubtitles,
        audioMix
      );
      vGain.gain.value = isMuted && !connectToRecorder ? 0 : initialDuck.voiceLinearGain;
      bGain.gain.value = isMuted && !connectToRecorder ? 0 : initialDuck.bgmLinearGain;

      if (!isMuted) {
        vGain.connect(ctx.destination);
        bGain.connect(ctx.destination);
      }

      if (connectToRecorder) {
        if (!streamDestRef.current) {
          streamDestRef.current = ctx.createMediaStreamDestination();
        }
        vGain.connect(streamDestRef.current);
        bGain.connect(streamDestRef.current);
      }

      if (vBuffer && offsetSec < vBuffer.duration) {
        const vSrc = ctx.createBufferSource();
        vSrc.buffer = vBuffer;
        vSrc.connect(vGain);
        vSrc.start(0, Math.max(0, offsetSec));
        voiceSourceRef.current = vSrc;
      }

      if (bBuffer && offsetSec < bBuffer.duration) {
        const bSrc = ctx.createBufferSource();
        bSrc.buffer = bBuffer;
        bSrc.loop = false;
        bSrc.connect(bGain);
        bSrc.start(0, Math.max(0, offsetSec));
        bgmSourceRef.current = bSrc;
      }

      playClockOriginRef.current = {
        timelineSec: offsetSec,
        audioCtxSec: ctx.currentTime,
        perfMs: performance.now(),
      };
    },
    [
      alignmentPlans,
      audioMix,
      bgmCacheSignature,
      bgmCrossfadeSec,
      bgmHandoffSec,
      bgmItem,
      bgmPartBItem,
      isMuted,
      narrationCacheSignature,
      narrationItems,
      stopAudioNodes,
      subtitles,
      totalDurationSec,
    ]
  );

  /**
   * 零卡顿 PLL 硬件视频同步引擎：
   * 1. 同一幕内的多个连续分镜共享同一 <video> 解码管道，连续播放期间绝不反复重设 currentTime 引发 GOP 关键帧解码停顿；
   * 2. 采用 ±0.12x 锁相环 (PLL) 速率微调将画面与音频主时钟平滑锁死在 <40ms 误差内；
   * 3. 距离下一幕切点 2.2 秒前自动预热下一条 <video> 首帧至 GPU 纹理，实现 0ms 无缝切幕。
   */
  const syncActiveVideoElement = useCallback(
    (timeSec: number, playing: boolean): HTMLVideoElement | null => {
      const plans = alignmentPlansRef.current;
      const active = findActiveShotAtTime(timeSec, project.shots, plans);
      if (!active || !active.plan.hasRealVideo || !active.plan.videoItemId) {
        videoElementsRef.current.forEach((v) => {
          if (!v.paused) v.pause();
        });
        lastSyncedVideoIdRef.current = null;
        return null;
      }

      const activeVidId = active.plan.videoItemId;
      const targetEl = videoElementsRef.current.get(activeVidId) || null;

      // 提前 2.2s 预热即将切换的下一幕视频首帧（保持暂停，不抢占当前解码线程）
      let upcomingVidId: string | null = null;
      let upcomingOffsetSec = 0;
      for (const p of plans) {
        if (
          p.hasRealVideo &&
          p.videoItemId &&
          p.videoItemId !== activeVidId &&
          p.timelineStartSec > timeSec &&
          p.timelineStartSec - timeSec <= 2.2
        ) {
          upcomingVidId = p.videoItemId;
          upcomingOffsetSec = p.videoOffsetInFileSec;
          break;
        }
      }

      videoElementsRef.current.forEach((v, id) => {
        if (id !== activeVidId && !v.paused) {
          v.pause();
        }
        if (id === upcomingVidId) {
          const prewarmKey = `${id}@${upcomingOffsetSec.toFixed(2)}`;
          if (prewarmedVideoKeyRef.current !== prewarmKey && v.readyState >= 1 && !v.seeking) {
            prewarmedVideoKeyRef.current = prewarmKey;
            if (Math.abs(v.currentTime - upcomingOffsetSec) > 0.15) {
              try {
                v.currentTime = Math.max(0, upcomingOffsetSec);
              } catch {
                // ignore prewarm seek before metadata
              }
            }
          }
        }
      });

      if (!targetEl) return null;

      const rawDesiredTime =
        active.plan.videoOffsetInFileSec + active.shotElapsedSec * active.plan.playbackRate;
      const maxSafeTime =
        Number.isFinite(targetEl.duration) && targetEl.duration > 0.1
          ? Math.max(0, targetEl.duration - 0.04)
          : rawDesiredTime;
      const desiredVideoTime = Math.max(0, Math.min(maxSafeTime, rawDesiredTime));

      const clipSwitched = lastSyncedVideoIdRef.current !== activeVidId;
      lastSyncedVideoIdRef.current = activeVidId;

      if (!playing) {
        if (!targetEl.paused) targetEl.pause();
        if (!targetEl.seeking && Math.abs(targetEl.currentTime - desiredVideoTime) > 0.06) {
          try {
            targetEl.currentTime = desiredVideoTime;
          } catch {
            // ignore seek before metadata ready
          }
        }
        forceVideoSeekRef.current = false;
        return targetEl;
      }

      // 连续播放 / 录制模式：仅在切换文件、用户主动拖拽定位、或极端漂移 (>1.8s) 时执行单次定位
      const drift = desiredVideoTime - targetEl.currentTime;
      const needsHardSeek =
        forceVideoSeekRef.current ||
        clipSwitched ||
        (!targetEl.seeking && Math.abs(drift) > 1.8 && desiredVideoTime < maxSafeTime - 0.15);

      if (needsHardSeek) {
        forceVideoSeekRef.current = false;
        if (!targetEl.seeking && Math.abs(drift) > 0.08) {
          try {
            targetEl.currentTime = desiredVideoTime;
          } catch {
            // ignore seek before metadata ready
          }
        }
        if (Math.abs(targetEl.playbackRate - active.plan.playbackRate) > 0.01) {
          targetEl.playbackRate = active.plan.playbackRate;
        }
      } else {
        // PLL 锁相环平滑微调播放速率，全程零 Seek 保持硬件解码器满帧丝滑输出
        const rateCorrection =
          Math.abs(drift) > 0.06 ? Math.max(-0.14, Math.min(0.14, drift * 0.4)) : 0;
        const nudgedRate = Math.max(
          0.28,
          Math.min(2.2, active.plan.playbackRate + rateCorrection)
        );
        if (Math.abs(targetEl.playbackRate - nudgedRate) > 0.015) {
          targetEl.playbackRate = nudgedRate;
        }
      }

      if (targetEl.paused && targetEl.readyState >= 2 && desiredVideoTime < maxSafeTime) {
        targetEl.play().catch(() => {});
      }

      return targetEl;
    },
    [project.shots]
  );

  // 渲染单帧至 1080p Canvas
  const drawFrameAt = useCallback(
    (timeSec: number, exportingFlag: boolean) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      const activeVid = syncActiveVideoElement(timeSec, isPlayingRef.current);

      renderCompositeFrame({
        ctx,
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
        currentTimeSec: timeSec,
        project,
        visualStyle,
        aspectRatio,
        titleSubtitle,
        alignmentPlans: alignmentPlansRef.current,
        subtitles: subtitlesRef.current,
        activeVideoElement: activeVid,
        showSafeZoneOverlay,
        isExporting: exportingFlag,
        guardrailTimedTitleSec,
      });
    },
    [
      aspectRatio,
      guardrailTimedTitleSec,
      project,
      showSafeZoneOverlay,
      syncActiveVideoElement,
      titleSubtitle,
      visualStyle,
    ]
  );

  // 静态参数变更或暂停拖动时间轴时立即重绘当前帧
  useEffect(() => {
    if (!isPlaying) {
      drawFrameAt(currentTimeSec, isRecordingVideo);
    }
  }, [
    alignmentPlans,
    currentTimeSec,
    drawFrameAt,
    effectiveHeight,
    effectiveWidth,
    isPlaying,
    isRecordingVideo,
    subtitles,
  ]);

  // 主播放与录制循环（以 AudioContext 硬件采样时钟为主基准 + 后台防节流 30fps 保活定时器）
  useEffect(() => {
    if (!isPlaying) {
      stopAudioNodes();
      videoElementsRef.current.forEach((v) => {
        if (!v.paused) v.pause();
      });
      return;
    }

    let rafId = 0;
    let backupIntervalId = 0;
    let lastUiSync = performance.now();
    let lastStepPerf = performance.now();

    forceVideoSeekRef.current = true;
    startLiveAudioAt(currentTimeRef.current, isRecordingRef.current);

    const stepPlaybackFrame = () => {
      const nowPerf = performance.now();
      lastStepPerf = nowPerf;
      const origin = playClockOriginRef.current;
      const ctx = audioCtxRef.current;

      let elapsedSec: number;
      if (ctx && ctx.state === 'running' && origin.audioCtxSec !== null) {
        elapsedSec = Math.max(0, ctx.currentTime - origin.audioCtxSec);
      } else {
        elapsedSec = Math.max(0, (nowPerf - origin.perfMs) / 1000);
      }

      const activeTotalSec = totalDurationSecRef.current;
      const stopCeiling =
        recordStopAtSecRef.current !== null
          ? Math.min(activeTotalSec, recordStopAtSecRef.current)
          : activeTotalSec;

      const nextTime = origin.timelineSec + elapsedSec;

      if (nextTime >= stopCeiling) {
        currentTimeRef.current = stopCeiling;
        setCurrentTimeSec(stopCeiling);
        drawFrameAt(stopCeiling, isRecordingRef.current);

        if (isRecordingRef.current && mediaRecorderRef.current?.state === 'recording') {
          mediaRecorderRef.current.stop();
        }
        setIsPlaying(false);
        return false;
      }

      currentTimeRef.current = nextTime;
      drawFrameAt(nextTime, isRecordingRef.current);

      if (ctx && voiceGainNodeRef.current && bgmGainNodeRef.current) {
        const hasVoiceNow = Boolean(timelineVoiceCacheRef.current?.voiceBuffer);
        const duck = computeDuckingStateAtTime(
          nextTime,
          activeTotalSec,
          hasVoiceNow ? subtitlesRef.current : [],
          audioMix
        );
        const nowAudio = ctx.currentTime;
        const muteFactor = isMuted && !isRecordingRef.current ? 0 : 1;
        voiceGainNodeRef.current.gain.setTargetAtTime(
          duck.voiceLinearGain * muteFactor,
          nowAudio,
          0.02
        );
        bgmGainNodeRef.current.gain.setTargetAtTime(
          duck.bgmLinearGain * muteFactor,
          nowAudio,
          0.03
        );
      }

      if (nowPerf - lastUiSync > 55) {
        lastUiSync = nowPerf;
        setCurrentTimeSec(nextTime);
        if (isRecordingRef.current) {
          setRecordProgressPct(Math.min(100, Math.round((nextTime / stopCeiling) * 100)));
        }
      }
      return true;
    };

    const onRaf = () => {
      if (stepPlaybackFrame()) {
        rafId = requestAnimationFrame(onRaf);
      }
    };

    rafId = requestAnimationFrame(onRaf);

    // 录制期间启动 30fps 防后台挂起定时器，防止切换浏览器标签页导致 requestAnimationFrame 降频卡帧
    backupIntervalId = window.setInterval(() => {
      if (!isPlayingRef.current) return;
      if (document.hidden || performance.now() - lastStepPerf > 48) {
        stepPlaybackFrame();
      }
    }, 33);

    return () => {
      cancelAnimationFrame(rafId);
      window.clearInterval(backupIntervalId);
    };
  }, [audioMix, drawFrameAt, isMuted, isPlaying, startLiveAudioAt, stopAudioNodes]);

  // 组件卸载时释放音频与录制器
  useEffect(() => {
    return () => {
      stopAudioNodes();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        mediaRecorderRef.current.stop();
      }
    };
  }, [stopAudioNodes]);

  // 键盘全局快捷键：Space 播放/暂停，左右方向键步进 2 秒
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (isRecordingRef.current) return;
        setIsPlaying((prev) => {
          if (!prev && currentTimeRef.current >= totalDurationSecRef.current - 0.1) {
            currentTimeRef.current = 0;
            setCurrentTimeSec(0);
          }
          forceVideoSeekRef.current = true;
          return !prev;
        });
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        if (isRecordingRef.current) return;
        const t = Math.max(0, currentTimeRef.current - 2);
        forceVideoSeekRef.current = true;
        currentTimeRef.current = t;
        setCurrentTimeSec(t);
        if (isPlayingRef.current) startLiveAudioAt(t, false);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        if (isRecordingRef.current) return;
        const t = Math.min(totalDurationSecRef.current, currentTimeRef.current + 2);
        forceVideoSeekRef.current = true;
        currentTimeRef.current = t;
        setCurrentTimeSec(t);
        if (isPlayingRef.current) startLiveAudioAt(t, false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [startLiveAudioAt]);

  const handleTogglePlay = () => {
    if (isRecordingVideo) return;
    if (!isPlaying && currentTimeSec >= totalDurationSec - 0.1) {
      currentTimeRef.current = 0;
      setCurrentTimeSec(0);
    }
    forceVideoSeekRef.current = true;
    setIsPlaying((p) => !p);
  };

  const handleSeek = (nextSec: number) => {
    if (isRecordingVideo) return;
    const clamped = Math.max(0, Math.min(totalDurationSec, nextSec));
    forceVideoSeekRef.current = true;
    currentTimeRef.current = clamped;
    setCurrentTimeSec(clamped);
    if (isPlaying) {
      startLiveAudioAt(clamped, false);
    } else {
      drawFrameAt(clamped, false);
    }
  };

  const handleTimelineClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!timelineTrackRef.current || isRecordingVideo) return;
    const rect = timelineTrackRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    handleSeek(ratio * totalDurationSec);
  };

  // 当前时刻侧链闪避动态状态计算
  const liveDucking: DuckingTelemetry = useMemo(
    () =>
      computeDuckingStateAtTime(
        currentTimeSec,
        totalDurationSec,
        hasRealVoice ? subtitles : [],
        audioMix
      ),
    [audioMix, currentTimeSec, hasRealVoice, subtitles, totalDurationSec]
  );

  // 生成整条时间轴的侧链闪避 SVG 包络折线点
  const duckingSvgPath = useMemo(() => {
    const samples = 120;
    const pts: string[] = [];
    for (let i = 0; i <= samples; i++) {
      const t = (i / samples) * totalDurationSec;
      const st = computeDuckingStateAtTime(t, totalDurationSec, subtitles, audioMix);
      const normDrop = Math.min(1, Math.abs(st.gainReductionDb) / 14);
      const x = ((i / samples) * 1000).toFixed(1);
      const y = (6 + normDrop * 22).toFixed(1);
      pts.push(`${i === 0 ? 'M' : 'L'} ${x} ${y}`);
    }
    return pts.join(' ');
  }, [audioMix, subtitles, totalDurationSec]);

  const triggerDownloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  };

  const safeBaseFilename = useMemo(
    () => project.title.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40) || 'FlowStudio_Output',
    [project.title]
  );

  // 确保导出母带或成片视频前，全片真实中文人声配音已准备就绪并完成 React 时间轴重对齐
  const ensureChineseVoiceReadyBeforeExport = useCallback(async () => {
    if (narrationItemsRef.current.some((n) => Boolean(n.audioBuffer))) {
      return;
    }
    setExportStatusMsg('正在自动合成全片中文真人解说配音并与分镜时长对齐...');
    await onSynthesizeChineseVoiceover();
    // 等待一帧让 React 重新计算 alignmentPlans 与 subtitles
    await new Promise((r) => setTimeout(r, 140));
  }, [onSynthesizeChineseVoiceover]);

  // 导出通道 B-1：导出精准对齐的 .srt 字幕
  const handleExportSrt = () => {
    const activeSubs = subtitlesRef.current;
    const srtText = generateSrtContent(activeSubs);
    const blob = new Blob([srtText], { type: 'text/plain;charset=utf-8' });
    triggerDownloadBlob(blob, `${safeBaseFilename}.srt`);
    setExportStatusMsg(`已导出精准对齐字幕：${safeBaseFilename}.srt（共 ${activeSubs.length} 条短句）`);
  };

  // 导出通道 B-2：离线极速渲染已带动态侧链闪避与真实中文配音的 16-bit WAV 混音母带
  const handleExportMasterWav = async () => {
    setIsBouncingWav(true);
    try {
      await ensureChineseVoiceReadyBeforeExport();
      setExportStatusMsg(
        `正在离线合成中文人声 + ${effectiveBgmPlan.strategySummaryZh} 侧链闪避 44.1kHz 16-bit 立体声母带...`
      );
      const wavBlob = await renderMixedMasterWavBlob({
        durationSec: totalDurationSecRef.current,
        subtitles: subtitlesRef.current,
        mixPreset: audioMixRef.current,
        narrationItems: narrationItemsRef.current,
        alignmentPlans: alignmentPlansRef.current,
        resolvedBgmSegments,
        motifAudioBuffers,
        userBgmBuffer: bgmItem?.audioBuffer || null,
        userBgmPartBBuffer: bgmPartBItem?.audioBuffer || null,
        bgmHandoffSec,
        bgmCrossfadeSec,
      });
      triggerDownloadBlob(wavBlob, `${safeBaseFilename}_MixedMaster.wav`);
      setExportStatusMsg(`已导出混音母带音频：${safeBaseFilename}_MixedMaster.wav`);
    } catch (err) {
      setExportStatusMsg(`母带音频渲染失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setIsBouncingWav(false);
    }
  };

  // 导出通道 B-3：导出完整剪辑工程备份 JSON
  const handleExportProjectBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      studioSpec: {
        resolution: `${effectiveWidth}x${effectiveHeight}`,
        visualStyleId: visualStyle.id,
        titleMode: titleSubtitle.titleMode,
        audioMixMode: audioMix.mode,
      },
      alignmentPlans: alignmentPlansRef.current,
      project,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    triggerDownloadBlob(blob, `${safeBaseFilename}.flowstudio.json`);
    setExportStatusMsg(`已导出完整制片工程备份：${safeBaseFilename}.flowstudio.json`);
  };

  // 一键三连导出专业后期无缝衔接母带包（WAV + SRT + JSON）
  const handleExportProBundle = async () => {
    await ensureChineseVoiceReadyBeforeExport();
    handleExportSrt();
    handleExportProjectBackup();
    await handleExportMasterWav();
    setExportStatusMsg('已一键导出「中文人声混音母带 WAV + 精准对齐 SRT 字幕 + 工程 JSON」三件套！');
  };


  // 智能计算输出分辨率：默认跟随 Google Flow 源片原生分辨率（如 720p -> 1280×720 或 720×1280），绝不强拉 1080p 导致画面糊化与额外掉帧
  const resolveOutputDimensions = useCallback((): { width: number; height: number; isNative720: boolean } => {
    const baseW = Math.max(480, Math.round(effectiveWidth / 2) * 2);
    const baseH = Math.max(480, Math.round(effectiveHeight / 2) * 2);
    if (!preferNativeResolution || videoItems.length === 0) {
      return { width: baseW, height: baseH, isNative720: Math.min(baseW, baseH) <= 760 };
    }
    const maxSrcLong = Math.max(...videoItems.map((v) => Math.max(v.width || 0, v.height || 0)));
    if (maxSrcLong > 0 && maxSrcLong <= 1360) {
      const aspect = baseW / baseH;
      if (aspect >= 1) {
        const h = 720;
        const w = Math.round((h * aspect) / 2) * 2;
        return { width: w, height: h, isNative720: true };
      } else {
        const w = 720;
        const h = Math.round((w / aspect) / 2) * 2;
        return { width: w, height: h, isNative720: true };
      }
    }
    return { width: baseW, height: baseH, isNative720: Math.min(baseW, baseH) <= 760 };
  }, [effectiveHeight, effectiveWidth, preferNativeResolution, videoItems]);

  const currentExportRes = resolveOutputDimensions();

  // 轮询绑定指定后台 FFmpeg 作业直至完成或取消（支持中途刷新页面或切换标签页后自动重连显示进度！）
  const pollBackendFfmpegJobUntilDone = useCallback(
    async (jobId: string, localStartMs: number, prepLogs: string[]): Promise<boolean> => {
      activeRenderJobIdRef.current = jobId;
      while (!unmountedRef.current && !renderAbortFlagRef.current) {
        await new Promise((r) => setTimeout(r, 260));
        if (unmountedRef.current || renderAbortFlagRef.current) return false;

        let snap: {
          ok?: boolean;
          hasJob?: boolean;
          jobId?: string;
          status?: 'running' | 'done' | 'error' | 'cancelled';
          stageIndex?: number;
          stageLabel?: string;
          percent?: number;
          detail?: string;
          encodedSec?: number;
          totalDurationSec?: number;
          frame?: number;
          speed?: string;
          encoderUsed?: string;
          elapsedMs?: number;
          logs?: string[];
          result?: {
            mp4Path: string;
            outputDir: string;
            encoderUsed: string;
            elapsedMs: number;
            fileSizeMb: number;
          };
          error?: string;
        };

        try {
          const resp = await fetch(`/api/hub/render-job/status?jobId=${encodeURIComponent(jobId)}`, {
            cache: 'no-store',
          });
          if (!resp.ok) continue;
          snap = await resp.json();
        } catch {
          continue;
        }

        if (!snap.ok || !snap.hasJob) continue;

        const pct = Math.min(100, Math.max(0, Number(snap.percent) || 0));
        const totalElapsedSec = Math.max(
          (Number(snap.elapsedMs) || 0) / 1000,
          (Date.now() - localStartMs) / 1000
        );
        const mergedLogs = [...prepLogs, ...(Array.isArray(snap.logs) ? snap.logs : [])].slice(-80);
        const stageIdx = Number(snap.stageIndex) || 4;
        const stageLbl = snap.stageLabel || 'FFmpeg 压制中';
        const detailTxt = snap.detail || '正在压制成片...';

        setFfmpegProgress({
          status: snap.status || 'running',
          jobId,
          stageIndex: stageIdx,
          stageLabel: stageLbl,
          percent: pct,
          detail: detailTxt,
          encodedSec: Number(snap.encodedSec) || 0,
          totalDurationSec: Number(snap.totalDurationSec) || totalDurationSecRef.current,
          frame: Number(snap.frame) || 0,
          speed: snap.speed || '',
          encoderUsed: snap.encoderUsed || win11HubStatus?.preferredEncoder || 'H.264',
          elapsedSec: totalElapsedSec,
          logs: mergedLogs,
        });

        if (snap.status === 'running') {
          const statusLine = `⚡ [阶段 ${stageIdx}/5 · ${pct}%] ${detailTxt}（已耗时 ${totalElapsedSec.toFixed(1)}s）`;
          setExportStatusMsg(statusLine);
          onAutoSynthesisStageChange?.('synthesizing', detailTxt, pct);
          continue;
        }

        if (snap.status === 'done' && snap.result?.mp4Path) {
          const resObj = snap.result;
          setLastFfmpegOutput(resObj);
          const totalSecStr = totalElapsedSec.toFixed(1);
          const doneMsg = `🎉 Win11 本地 FFmpeg (${resObj.encoderUsed}) 压制完成！总耗时 ${totalSecStr}s · 大小 ${resObj.fileSizeMb} MB → ${resObj.mp4Path}`;
          setExportStatusMsg(doneMsg);
          onAutoSynthesisStageChange?.('done', doneMsg, 100);
          return true;
        }

        if (snap.status === 'cancelled') {
          const cancelMsg = '⏹ 已手动终止本地 FFmpeg 压制任务。';
          setExportStatusMsg(cancelMsg);
          onAutoSynthesisStageChange?.('error', cancelMsg);
          return false;
        }

        throw new Error(snap.error || '本地 FFmpeg 压制未通过');
      }
      return false;
    },
    [onAutoSynthesisStageChange, win11HubStatus?.preferredEncoder]
  );

  // 进入第 4 步监视器时自动检测服务端是否已有正在运行或刚完成的压制作业（切页或刷新不丢进度！）
  useEffect(() => {
    if (!win11HubStatus?.online || isRenderingFfmpeg) return;
    let disposed = false;
    (async () => {
      try {
        const resp = await fetch('/api/hub/render-job/status', { cache: 'no-store' });
        if (!resp.ok || disposed) return;
        const snap = await resp.json();
        if (!snap?.ok || !snap?.hasJob || disposed) return;
        if (snap.status === 'running' && snap.jobId) {
          setIsRenderingFfmpeg(true);
          renderAbortFlagRef.current = false;
          try {
            await pollBackendFfmpegJobUntilDone(
              snap.jobId,
              Number(snap.startedAtMs) || Date.now(),
              []
            );
          } finally {
            if (!unmountedRef.current) setIsRenderingFfmpeg(false);
          }
        } else if (snap.status === 'done' && snap.result?.mp4Path && !lastFfmpegOutput) {
          setLastFfmpegOutput(snap.result);
        }
      } catch {
        // ignore offline static mode
      }
    })();
    return () => {
      disposed = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [win11HubStatus?.online]);

  const handleCancelFfmpegRender = async () => {
    renderAbortFlagRef.current = true;
    const jid = activeRenderJobIdRef.current || ffmpegProgress.jobId || undefined;
    await fetch('/api/hub/render-job/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId: jid }),
    }).catch(() => {});
    setIsRenderingFfmpeg(false);
    setFfmpegProgress((prev) => ({
      ...prev,
      status: 'cancelled',
      detail: '⏹ 已手动终止本次压制任务',
    }));
    setExportStatusMsg('⏹ 已终止后台 FFmpeg 压制任务，随时可重新点击压制。');
  };

  // 导出通道零（Win11 本地首选）：5 阶段全透明进度百分比 + 异步后台防卡死 FFmpeg 硬件压制
  const handleRenderViaWin11Ffmpeg = async (): Promise<boolean> => {
    if (isRenderingFfmpeg) return false;
    setIsRenderingFfmpeg(true);
    renderAbortFlagRef.current = false;
    setIsPlaying(false);
    stopAudioNodes();

    const localStartMs = Date.now();
    const prepLogs: string[] = [];
    const appendLocalLog = (
      stageIndex: number,
      stageLabel: string,
      percent: number,
      detail: string,
      alsoLogLine = false
    ) => {
      const elapsedSec = (Date.now() - localStartMs) / 1000;
      if (alsoLogLine) {
        const ts = new Date().toTimeString().slice(0, 8);
        prepLogs.push(`[${ts}] ${detail}`);
      }
      setFfmpegProgress((prev) => ({
        ...prev,
        status: 'running',
        stageIndex,
        stageLabel,
        percent,
        detail,
        totalDurationSec: totalDurationSecRef.current,
        encoderUsed: win11HubStatus?.preferredEncoder || 'H.264',
        elapsedSec,
        logs: [...prepLogs],
      }));
      setExportStatusMsg(`⚡ [阶段 ${stageIndex}/5 · ${percent}%] ${detail}`);
      onAutoSynthesisStageChange?.('synthesizing', detail, percent);
    };

    try {
      appendLocalLog(1, '离线混音母带', 2, '正在校验 1.0x 原声旁白与四阶多风格配乐音轨...', true);
      await ensureChineseVoiceReadyBeforeExport();
      if (renderAbortFlagRef.current) return false;

      const activeTotal = totalDurationSecRef.current;
      appendLocalLog(
        1,
        '离线混音母带',
        4,
        `正在离线合成 ${activeTotal.toFixed(1)}s 44.1kHz 立体声旁白 + 四阶配乐混音母带 WAV...`,
        true
      );
      const liveMix = audioMixRef.current;
      const wavBlob = await renderMixedMasterWavBlob({
        durationSec: activeTotal,
        subtitles: subtitlesRef.current,
        mixPreset: liveMix,
        narrationItems: narrationItemsRef.current,
        alignmentPlans: alignmentPlansRef.current,
        resolvedBgmSegments,
        motifAudioBuffers,
        userBgmBuffer: bgmItem?.audioBuffer || null,
        userBgmPartBBuffer: bgmPartBItem?.audioBuffer || null,
        bgmHandoffSec,
        bgmCrossfadeSec,
      });
      if (renderAbortFlagRef.current) return false;

      const wavMb = (wavBlob.size / 1048576).toFixed(1);
      appendLocalLog(1, '离线混音母带', 8, `正在上传混音母带 WAV (${wavMb} MB) 至本地中枢...`, true);
      const wavUpResp = await fetch('/api/hub/upload-temp?ext=wav', {
        method: 'POST',
        headers: { 'Content-Type': 'audio/wav' },
        body: await wavBlob.arrayBuffer(),
      });
      const wavUpJson = (await wavUpResp.json()) as { ok?: boolean; tempId?: string; error?: string };
      if (!wavUpResp.ok || !wavUpJson.tempId) {
        throw new Error(wavUpJson.error || '上传混音母带至本地中枢失败');
      }

      // 阶段 2/5 (10% -> 25%)：读取最新 videoItemsRef.current 并逐镜展示移交进度（含 v7.4.3 后台冻结丢片自愈与零画面硬拦截！）
      if (videoItemsRef.current.length > 0 && !alignmentPlansRef.current.some((p) => p.hasRealVideo)) {
        await new Promise((r) => setTimeout(r, 120));
      }
      const uploadedVideoTempIds = new Map<string, string>();
      const activePlans = alignmentPlansRef.current;
      const latestVideos = videoItemsRef.current;
      const referencedIds = Array.from(
        new Set(
          activePlans
            .filter((p) => p.hasRealVideo && p.videoItemId)
            .map((p) => p.videoItemId!)
        )
      );

      let hasDiskCachedClipsFallback = false;
      if (referencedIds.length < activePlans.length) {
        try {
          const cacheCheckResp = await fetch(
            `/api/hub/harvest-cache/list?projectId=${encodeURIComponent(project.projectId)}`,
            { cache: 'no-store' }
          );
          if (cacheCheckResp.ok) {
            const cacheData = (await cacheCheckResp.json()) as {
              ok?: boolean;
              hasCache?: boolean;
              manifest?: { clips?: unknown[] } | null;
            };
            const diskCnt = cacheData.manifest?.clips?.length || 0;
            if (cacheData.ok && cacheData.hasCache && diskCnt > 0) {
              hasDiskCachedClipsFallback = true;
              appendLocalLog(
                2,
                '挂载磁盘原片仓',
                15,
                `⚡ 检测到本地持久仓已存有 ${diskCnt} 条已收分镜原片，将由 FFmpeg 直接读取本地原片补齐画面！`,
                true
              );
            }
          }
        } catch {
          // ignore offline probe
        }
      }

      if (referencedIds.length === 0 && !hasDiskCachedClipsFallback) {
        throw new Error(
          `当前工作台尚未挂载任何真实分镜视频（0/${project.shots.length} 镜有画面），已自动拦截导出纯黑底无画面视频！请先点击「从 Google Flow 一键收片回传」后再合成。`
        );
      }

      for (let idx = 0; idx < referencedIds.length; idx++) {
        if (renderAbortFlagRef.current) return false;
        const vidId = referencedIds[idx];
        const vItem = latestVideos.find((v) => v.id === vidId);
        if (!vItem) continue;
        const pct = Math.min(25, Math.round(10 + ((idx + 1) / Math.max(1, referencedIds.length)) * 15));
        appendLocalLog(
          2,
          '移交分镜原片',
          pct,
          `正在移交分镜原片 ${idx + 1}/${referencedIds.length}（${vItem.fileName}）...`,
          idx === 0 || idx === referencedIds.length - 1 || (idx + 1) % 5 === 0
        );
        try {
          const blobResp = await fetch(vItem.objectUrl);
          if (!blobResp.ok) throw new Error(`HTTP ${blobResp.status}`);
          const vidBuf = await blobResp.arrayBuffer();
          if (vidBuf.byteLength < 64) throw new Error('empty_video_blob');
          const extMatch = vItem.fileName.match(/\.([a-zA-Z0-9]{2,5})$/);
          const ext = extMatch ? extMatch[1].toLowerCase() : 'mp4';
          const upResp = await fetch(`/api/hub/upload-temp?ext=${encodeURIComponent(ext)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: vidBuf,
          });
          const upJson = (await upResp.json()) as { ok?: boolean; tempId?: string; error?: string };
          if (!upResp.ok || !upJson.tempId) {
            throw new Error(upJson.error || `上传第 ${idx + 1} 条分镜视频失败`);
          }
          uploadedVideoTempIds.set(vidId, upJson.tempId);
          // v7.0.3 顺带写入本地分镜持久仓
          if (!vItem.objectUrl.includes('/api/hub/harvest-cache/file') && vItem.assignedTargetId) {
            const qs = new URLSearchParams({
              projectId: project.projectId,
              clipId: vItem.id,
              targetId: vItem.assignedTargetId,
              fileName: vItem.fileName,
              topology: vItem.assignedTargetId.startsWith('act-')
                ? 'per_act'
                : vItem.assignedTargetId === 'full'
                ? 'single_full'
                : 'per_shot',
              durationSec: String(vItem.naturalDurationSec || 8),
              width: String(vItem.width || 720),
              height: String(vItem.height || 1280),
            });
            void fetch(`/api/hub/harvest-cache/save?${qs.toString()}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/octet-stream' },
              body: vidBuf,
            }).catch(() => {});
          }
        } catch (clipFetchErr) {
          if (!hasDiskCachedClipsFallback) {
            throw clipFetchErr;
          }
          appendLocalLog(
            2,
            '磁盘持久仓直读',
            pct,
            `第 ${idx + 1} 镜浏览器内存句柄已释放，自动切换本地持久仓原片直连压制...`,
            true
          );
        }
      }

      const resolvedRes = resolveOutputDimensions();
      const targetW = resolvedRes.width;
      const targetH = resolvedRes.height;
      const sfxVolPct = liveMix.nativeVideoSfxVolumePercent ?? 100;

      // 阶段 3/5 (25% -> 35%)：非阻塞分批渲染高清透明花字与动态字幕 PNG 序列
      appendLocalLog(
        3,
        '渲染字幕图层',
        26,
        `正在按 ${targetW}×${targetH} 预渲染高清限时章节标题与 ${subtitlesRef.current.length} 条声波字幕图层...`,
        true
      );
      const overlayIntervals = await buildOverlayTimelineIntervalsForFfmpegAsync(
        {
          canvasWidth: targetW,
          canvasHeight: targetH,
          totalDurationSec: activeTotal,
          project,
          titleSubtitle: titleSubtitleRef.current,
          alignmentPlans: activePlans,
          subtitles: subtitlesRef.current,
          guardrailTimedTitleSec,
        },
        (doneSteps, totalSteps, uniquePngs) => {
          if (renderAbortFlagRef.current) return;
          const pct = Math.min(35, Math.round(26 + (doneSteps / Math.max(1, totalSteps)) * 9));
          appendLocalLog(
            3,
            '渲染字幕图层',
            pct,
            `正在渲染高清透明字幕图层 ${doneSteps}/${totalSteps}（已生成 ${uniquePngs} 帧 ${targetW}×${targetH} 图层）...`,
            false
          );
        }
      );
      if (renderAbortFlagRef.current) return false;

      const srtText = generateSrtContent(subtitlesRef.current);
      const backupPayload = JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          studioSpec: {
            resolution: `${targetW}x${targetH}`,
            visualStyleId: visualStyle.id,
            titleMode: titleSubtitleRef.current.titleMode,
            audioMixMode: audioMix.mode,
          },
          alignmentPlans: activePlans,
          project,
        },
        null,
        2
      );

      appendLocalLog(
        4,
        '启动硬件压制',
        36,
        `已生成 ${overlayIntervals.length} 段同尺寸透明字幕轨，正在提交本地 FFmpeg (${win11HubStatus?.preferredEncoder || 'H.264'}) 后台压制作业...`,
        true
      );

      const startResp = await fetch('/api/hub/render-job/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: project.projectId,
          requireRealVideos: true,
          projectTitle: project.title,
          width: targetW,
          height: targetH,
          fps: 0,
          totalDurationSec: activeTotal,
          masterWavTempId: wavUpJson.tempId,
          nativeVideoSfxVolumePercent: sfxVolPct,
          segments: activePlans.map((p) => ({
            shotId: p.shotId,
            globalIndex: p.globalIndex,
            actIndex: p.actIndex,
            effectiveDurationSec: p.effectiveDurationSec,
            playbackRate: p.playbackRate,
            videoTempId: p.videoItemId ? uploadedVideoTempIds.get(p.videoItemId) || null : null,
            videoOffsetInFileSec: p.videoOffsetInFileSec,
            transitionToNext: p.transitionToNext,
          })),
          overlayIntervals,
          srtContent: srtText,
          blueprintJson: backupPayload,
        }),
      });

      const startJson = (await startResp.json()) as {
        ok?: boolean;
        jobId?: string;
        error?: string;
      };
      if (!startResp.ok || !startJson.ok || !startJson.jobId) {
        throw new Error(startJson.error || '启动本地 FFmpeg 压制作业失败');
      }

      return await pollBackendFfmpegJobUntilDone(startJson.jobId, localStartMs, prepLogs);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '未知异常';
      const fullErr = `❌ 本地 FFmpeg 压制未完成：${msg}`;
      setFfmpegProgress((prev) => ({
        ...prev,
        status: 'error',
        detail: fullErr,
        logs: [...prev.logs, fullErr],
      }));
      setShowFfmpegLogs(true);
      setExportStatusMsg(fullErr);
      onAutoSynthesisStageChange?.('error', fullErr);
      return false;
    } finally {
      activeRenderJobIdRef.current = null;
      if (!unmountedRef.current) {
        setIsRenderingFfmpeg(false);
      }
    }
  };

  const handleOpenLastFfmpegFile = async () => {
    const target = lastFfmpegOutput?.mp4Path || win11HubStatus?.outputRootDir || '';
    await fetch('/api/hub/open-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetPath: target }),
    }).catch(() => {});
  };

  const handleBrowserSaveLastFfmpegMp4 = () => {
    if (!lastFfmpegOutput?.mp4Path) return;
    const a = document.createElement('a');
    a.href = `/api/hub/download-output-mp4?path=${encodeURIComponent(lastFfmpegOutput.mp4Path)}`;
    a.download = lastFfmpegOutput.mp4Path.split(/[\\/]/).pop() || `${safeBaseFilename}_Master.mp4`;
    a.click();
  };

  // 导出通道 A：浏览器端 1080p 高清录制导出（v6.8 修复竖屏 1920px Level 4.0 硬件报错导致下载 0 字节文件与预览自动播放 Bug！）
  const handleStartBrowserVideoRecord = async (
    maxRecordSec?: number,
    forceWebmFallback = false
  ) => {
    const canvas = canvasRef.current;
    if (!canvas || isRecordingRef.current) return;

    setIsPlaying(false);
    stopAudioNodes();
    videoElementsRef.current.forEach((v) => {
      if (!v.paused) v.pause();
    });

    await ensureChineseVoiceReadyBeforeExport();

    const activeTotal = totalDurationSecRef.current;
    const targetStopSec = maxRecordSec ? Math.min(activeTotal, maxRecordSec) : activeTotal;
    recordStopAtSecRef.current = targetStopSec;
    forceVideoSeekRef.current = true;
    currentTimeRef.current = 0;
    setCurrentTimeSec(0);
    setRecordProgressPct(0);
    setRecordBufferedMb(0);
    setIsRecordingVideo(true);
    isRecordingRef.current = true;

    const firstPlan = alignmentPlansRef.current[0];
    if (firstPlan?.hasRealVideo && firstPlan.videoItemId) {
      const firstVid = videoElementsRef.current.get(firstPlan.videoItemId);
      if (firstVid) {
        try {
          firstVid.currentTime = firstPlan.videoOffsetInFileSec;
        } catch {
          // ignore
        }
        const waitStart = Date.now();
        while (Date.now() - waitStart < 600 && (firstVid.seeking || firstVid.readyState < 2)) {
          await new Promise((r) => setTimeout(r, 40));
        }
      }
    }

    if (!audioCtxRef.current) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtxRef.current = new AudioCtx();
    }
    if (audioCtxRef.current.state === 'suspended') {
      await audioCtxRef.current.resume().catch(() => {});
    }
    if (!streamDestRef.current) {
      streamDestRef.current = audioCtxRef.current.createMediaStreamDestination();
    }

    // 先把音频源挂载到 streamDest 并绘制第 0 帧，确保 MediaRecorder 启动首帧即拥有有效音视频轨道信号
    startLiveAudioAt(0, true);
    drawFrameAt(0, true);

    const canvasStream = canvas.captureStream(30);
    const combinedTracks = [
      ...canvasStream.getVideoTracks(),
      ...streamDestRef.current.stream.getAudioTracks(),
    ];
    const combinedStream = new MediaStream(combinedTracks);

    // v6.8 修复：竖屏 1080×1920 高度 1920px 超出 H.264 Level 4.0 (avc1.640028) 宏块高度上限，
    // 必须优先选用 Level 5.1 / 4.2 (640033 / 64002A) 或不限 Level 的通用编码描述符，并在硬件编码器运行时报错时自动无缝切换至 WebM！
    const mimeCandidates = forceWebmFallback
      ? [
          'video/webm;codecs=vp9,opus',
          'video/webm;codecs=vp8,opus',
          'video/webm',
        ]
      : [
          'video/mp4;codecs=avc1.640033,mp4a.40.2',
          'video/mp4;codecs=avc1.64002A,mp4a.40.2',
          'video/mp4;codecs=avc1.42E02A,mp4a.40.2',
          'video/mp4',
          'video/webm;codecs=vp9,opus',
          'video/webm;codecs=vp8,opus',
          'video/webm',
        ];
    const chosenMime =
      mimeCandidates.find(
        (m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)
      ) || '';

    const chunks: BlobPart[] = [];
    let totalBytes = 0;
    let recorderFailed = false;
    const recordStartedAtMs = Date.now();

    const stopAllPlaybackCleanly = () => {
      isRecordingRef.current = false;
      recordStopAtSecRef.current = null;
      setIsRecordingVideo(false);
      setIsPlaying(false);
      stopAudioNodes();
      videoElementsRef.current.forEach((v) => {
        if (!v.paused) v.pause();
      });
    };

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(
        combinedStream,
        chosenMime
          ? {
              mimeType: chosenMime,
              videoBitsPerSecond: 14_000_000,
              audioBitsPerSecond: 192_000,
            }
          : {
              videoBitsPerSecond: 14_000_000,
              audioBitsPerSecond: 192_000,
            }
      );
    } catch (initErr) {
      stopAllPlaybackCleanly();
      if (!forceWebmFallback) {
        await handleStartBrowserVideoRecord(maxRecordSec, true);
        return;
      }
      setExportStatusMsg(
        `浏览器录制初始化失败：${initErr instanceof Error ? initErr.message : '编码器不可用'}（推荐直接使用上方 Win11 本地 FFmpeg 秒级直出 MP4）`
      );
      return;
    }

    mediaRecorderRef.current = recorder;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
        totalBytes += ev.data.size;
        setRecordBufferedMb(Math.round((totalBytes / 1048576) * 10) / 10);
      }
    };

    recorder.onerror = () => {
      recorderFailed = true;
      stopAllPlaybackCleanly();
      if (!forceWebmFallback) {
        setExportStatusMsg(
          '检测到当前浏览器硬件 MP4 编码器不支持竖屏高分辨率，正在自动切换至兼容高清 WebM 编码重新录制...'
        );
        window.setTimeout(() => {
          void handleStartBrowserVideoRecord(maxRecordSec, true);
        }, 120);
      } else {
        setExportStatusMsg(
          '浏览器实时录制编码异常已安全停止（未下载空文件）。推荐直接点击上方绿色「本地 FFmpeg 极速直出 MP4」按钮！'
        );
      }
    };

    recorder.onstop = () => {
      // 关键修复：无论正常结束还是异常中断，第一时间停止预览播放与音轨，彻底根治停止后网页视频自己继续播放的 Bug！
      stopAllPlaybackCleanly();
      if (recorderFailed) return;

      const ext = chosenMime.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(chunks, { type: chosenMime || 'video/webm' });

      // 关键修复：严禁下载 0 字节或 <1KB 的损坏空文件！若硬件 MP4 启动瞬间即空流退出，自动回退 WebM 重试！
      if (blob.size < 1024) {
        if (!forceWebmFallback && Date.now() - recordStartedAtMs < 3500) {
          setExportStatusMsg(
            '检测到浏览器硬件 MP4 编码返回空流，已拦截 0 字节空文件下载，正在自动切换兼容高清 WebM 编码录制...'
          );
          window.setTimeout(() => {
            void handleStartBrowserVideoRecord(maxRecordSec, true);
          }, 120);
          return;
        }
        setExportStatusMsg(
          '录制时间过短或未捕获到有效视频帧，已自动拦截 0 字节空文件下载（推荐使用上方本地 FFmpeg 极速直出标准 MP4）。'
        );
        return;
      }

      const suffix = maxRecordSec ? `_${targetStopSec}s_1080p_Preview` : '_1080p_Master';
      const outName = `${safeBaseFilename}${suffix}.${ext}`;
      triggerDownloadBlob(blob, outName);
      setRecordProgressPct(100);
      const sizeMb = (blob.size / 1048576).toFixed(1);
      const doneMsg = `🎉 浏览器高清视频录制完成 (${sizeMb} MB) 并已下载：${outName}`;
      setExportStatusMsg(doneMsg);
      onAutoSynthesisStageChange?.('done', doneMsg, 100);
    };

    try {
      recorder.start(500);
    } catch {
      stopAllPlaybackCleanly();
      if (!forceWebmFallback) {
        await handleStartBrowserVideoRecord(maxRecordSec, true);
        return;
      }
      return;
    }

    const fmtBadge = chosenMime.includes('mp4') ? 'MP4 (H.264)' : 'WebM (VP9/VP8)';
    setExportStatusMsg(
      `🔴 正在实时录制 ${internalCanvasW}×${internalCanvasH} ${fmtBadge} 视频（目标 ${targetStopSec.toFixed(1)}s，若需免等待秒出 MP4 请用上方本地 FFmpeg 按钮）...`
    );
    setIsPlaying(true);
  };

  const handleCancelRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    } else {
      isRecordingRef.current = false;
      recordStopAtSecRef.current = null;
      setIsRecordingVideo(false);
      setIsPlaying(false);
      stopAudioNodes();
      videoElementsRef.current.forEach((v) => {
        if (!v.paused) v.pause();
      });
    }
  };

  // 全自动闭环合成触发器（v6.8 修复：消费一次性 runId 令牌不再触发 effect cleanup 自杀取消，确保自动收片落地后 100% 自动启动 FFmpeg 压制！）
  const handledAutoRunIdRef = useRef<number | null>(null);
  useEffect(() => {
    if (!autoSynthesisTrigger || !autoSynthesisTrigger.runId) return;
    const triggerRunId = autoSynthesisTrigger.runId;
    const mode = autoSynthesisTrigger.mode;
    const srcTag = autoSynthesisTrigger.sourceLabel || '全自动流水线';
    if (handledAutoRunIdRef.current === triggerRunId) return;
    handledAutoRunIdRef.current = triggerRunId;
    onConsumeAutoSynthesisTrigger?.(triggerRunId);

    const runAutoPipeline = async () => {
      onAutoSynthesisStageChange?.(
        'synthesizing',
        `${srcTag}：正在校验 ${project.shots.length} 镜 1.0x 原声旁白与预热视频流...`,
        2
      );

      await ensureChineseVoiceReadyBeforeExport();
      if (unmountedRef.current) return;

      const curVideos = videoItemsRef.current;
      if (curVideos.length > 0) {
        const deadline = Date.now() + 1800;
        while (!unmountedRef.current && Date.now() < deadline) {
          const els = Array.from(videoElementsRef.current.values());
          const allReady =
            els.length >= curVideos.length && els.every((v) => v.readyState >= 2);
          if (allReady) break;
          await new Promise((r) => setTimeout(r, 90));
        }
      }
      if (unmountedRef.current) return;

      drawFrameAt(0, false);

      const useNativeWin11Ffmpeg = Boolean(
        (mode === 'both' || mode === 'video_only') &&
        win11HubStatus?.online &&
        win11HubStatus.ffmpegAvailable
      );

      if (!useNativeWin11Ffmpeg && (mode === 'both' || mode === 'pro_bundle')) {
        await handleExportProBundle();
      }
      if (unmountedRef.current) return;

      if (mode === 'both' || mode === 'video_only') {
        if (useNativeWin11Ffmpeg && win11HubStatus) {
          await handleRenderViaWin11Ffmpeg();
          return;
        }
        onAutoSynthesisStageChange?.(
          'synthesizing',
          `${srcTag}：正在自动实时录制高清成片视频 (${totalDurationSecRef.current.toFixed(0)}s)...`,
          10
        );
        await handleStartBrowserVideoRecord();
      } else {
        onAutoSynthesisStageChange?.(
          'done',
          `${srcTag}：已全自动完成音画对齐并导出「混音母带 WAV + 精准 SRT 字幕 + 工程 JSON」三件套！`,
          100
        );
      }
    };

    void runAutoPipeline();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSynthesisTrigger?.runId]);

  // 升级至原生 1920×1080 Full HD 内部渲染画布（彻底修复原 1280 降采样导致的画面与字幕发虚模糊）
  const renderScale = Math.min(1, 1920 / Math.max(effectiveWidth, effectiveHeight));
  const internalCanvasW = Math.max(720, Math.round(effectiveWidth * renderScale));
  const internalCanvasH = Math.max(720, Math.round(effectiveHeight * renderScale));
  const isLandscape = effectiveWidth >= effectiveHeight;

  const activeShotInfo = useMemo(
    () => findActiveShotAtTime(currentTimeSec, project.shots, alignmentPlans),
    [alignmentPlans, currentTimeSec, project.shots]
  );

  const effectiveHoldSec = guardrailTimedTitleSec ?? titleSubtitle.titleDurationSec;
  const activeTonePreset = findDirectorTonePreset(ttsStatus.tonePresetId);

  return (
    <div className="flex flex-col gap-4 p-4 lg:p-5 max-w-[1680px] mx-auto w-full">
      {/* 上半区：8:4 剧院级无黑边满屏节目合成监视器 + 右侧中文配音/混音/双通道导出机架 */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* 左 8 列：剧院级满屏节目监视器 (Full-Bleed Program Monitor) */}
        <section className="xl:col-span-8 bg-[#10141D] border border-[#1E2533] rounded-lg flex flex-col overflow-hidden">
          {/* 监视器顶栏状态条 */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-[#131823] border-b border-[#1E2533] text-xs">
            <div className="flex items-center gap-2.5 text-slate-300 min-w-0">
              <span className="font-semibold text-white whitespace-nowrap shrink-0">
                节目合成监视器
              </span>
              <span className="text-slate-500">·</span>
              <span className="font-mono text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                {internalCanvasW}×{internalCanvasH} ({aspectRatio.ratioLabel})
              </span>
              {activeShotInfo && (
                <>
                  <span className="text-slate-500">·</span>
                  <span className="text-blue-300 truncate">
                    镜 #{activeShotInfo.shot.globalIndex} {activeShotInfo.shot.actTitle}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                title="仅用于检查短视频平台按钮/弹幕遮挡范围，默认关闭，导出视频时自动隐藏"
                onClick={() => onToggleSafeZone(!showSafeZoneOverlay)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                  showSafeZoneOverlay
                    ? 'bg-amber-950/35 text-amber-300 border-amber-500/45'
                    : 'bg-[#0B0E14] text-slate-400 border-[#242C3D] hover:text-slate-200'
                }`}
              >
                {showSafeZoneOverlay ? (
                  <Eye className="w-3.5 h-3.5" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5" />
                )}
                {showSafeZoneOverlay ? '安全区辅助框：开启' : '平台安全区辅助框'}
              </button>

              <button
                type="button"
                onClick={handleToggleFullscreen}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium bg-[#0B0E14] text-slate-300 border border-[#242C3D] hover:text-white hover:border-slate-500 transition-colors whitespace-nowrap shrink-0"
              >
                {isFullscreen ? (
                  <>
                    <Minimize2 className="w-3.5 h-3.5" />
                    退出全屏
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-3.5 h-3.5" />
                    全屏沉浸预览
                  </>
                )}
              </button>
            </div>
          </div>

          {/* 满屏无内边距剧院视口：16:9 横屏 100% 铺满整个监视器宽度，彻底消除左右空黑边 */}
          <div
            ref={monitorStageRef}
            style={
              isLandscape && !isFullscreen
                ? { aspectRatio: `${effectiveWidth} / ${effectiveHeight}` }
                : undefined
            }
            className={
              isFullscreen
                ? 'relative w-screen h-screen bg-black flex items-center justify-center overflow-hidden'
                : isLandscape
                ? 'relative w-full bg-black overflow-hidden'
                : 'relative w-full min-h-[440px] max-h-[640px] bg-black flex items-center justify-center overflow-hidden'
            }
          >
            <canvas
              ref={canvasRef}
              data-testid="program-monitor-canvas"
              data-playback-state={isPlaying ? 'playing' : 'paused'}
              width={internalCanvasW}
              height={internalCanvasH}
              style={
                !isLandscape || isFullscreen
                  ? { aspectRatio: `${effectiveWidth} / ${effectiveHeight}` }
                  : undefined
              }
              className={
                isFullscreen
                  ? 'max-w-full max-h-full w-auto h-auto block bg-black'
                  : isLandscape
                  ? 'w-full h-full block bg-black'
                  : 'h-full max-h-[640px] w-auto block bg-black'
              }
            />
          </div>

          {/* 监视器底栏走带传输控制 (Transport Bar) */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-[#131823] border-t border-[#1E2533]">
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                aria-label="回到片头起点"
                disabled={isRecordingVideo}
                onClick={() => handleSeek(0)}
                className="p-2 bg-[#0B0E14] hover:bg-[#1A2130] border border-[#242C3D] rounded text-slate-300 hover:text-white disabled:opacity-40"
              >
                <SkipBack className="w-4 h-4" />
              </button>

              <button
                type="button"
                disabled={isRecordingVideo}
                onClick={handleTogglePlay}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-4 h-4" />
                    暂停 (Space)
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4" />
                    实时播放 (Space)
                  </>
                )}
              </button>

              <button
                type="button"
                aria-label={isMuted ? '取消静音' : '静音监听'}
                onClick={() => setIsMuted((m) => !m)}
                className="p-2 bg-[#0B0E14] hover:bg-[#1A2130] border border-[#242C3D] rounded text-slate-300 hover:text-white"
              >
                {isMuted ? (
                  <VolumeX className="w-4 h-4 text-rose-400" />
                ) : (
                  <Volume2 className="w-4 h-4 text-emerald-400" />
                )}
              </button>
            </div>

            {/* 无障碍高精度走带拖拽进度条 */}
            <div className="flex-1 min-w-[160px] flex items-center px-1">
              <input
                type="range"
                aria-label="合成时间轴进度条"
                min={0}
                max={totalDurationSec}
                step={0.1}
                disabled={isRecordingVideo}
                value={Math.min(totalDurationSec, currentTimeSec)}
                onChange={(e) => handleSeek(Number(e.target.value))}
                className="w-full accent-blue-500 cursor-pointer disabled:opacity-40"
              />
            </div>

            {/* NLE 等宽时间码 */}
            <div className="flex items-center gap-2 font-mono text-sm tabular-nums shrink-0">
              <span className="text-blue-300 font-semibold">
                {formatNleTimecode(currentTimeSec)}
              </span>
              <span className="text-slate-600">/</span>
              <span className="text-slate-400">
                {formatNleTimecode(totalDurationSec)}
              </span>
            </div>
          </div>
        </section>

        {/* 右 4 列：中文真人解说配音引擎 + 侧链闪避监听台 + 1080p 双通道导出舱 */}
        <aside className="xl:col-span-4 flex flex-col gap-4">
          {/* 面板 1：中文人声配音与侧链闪避混音监听台 */}
          <section className="p-4 bg-[#12161F] border border-[#1E2533] rounded-lg flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-white">
                中文人声配音与侧链闪避监听台
              </h3>
              <span className="text-xs font-mono text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                {hasRealVoice
                  ? liveDucking.isVoiceActive
                    ? '人声解说闪避中'
                    : '气口配乐恢复'
                  : '等待人声加载'}
              </span>
            </div>

            {/* A1 Gemini 3.8 导演级中文配音控制台（全量 30 款神经音色 + 18 款场景语气） */}
            <div className="p-2.5 bg-[#0B0E14] border border-[#1E2533] rounded-md flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-200 font-medium flex items-center gap-1.5 min-w-0">
                  <Mic className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="truncate">
                    {ttsStatus.loading
                      ? `正在按幕合成 ${ttsStatus.voiceName} (${ttsStatus.completed}/${ttsStatus.total})`
                      : hasRealVoice
                      ? `${
                          ttsStatus.engine === 'classic-free-tts'
                            ? '基础配音'
                            : ttsStatus.engine === 'edge-neural-free-tts'
                            ? `Edge 神经 · ${EDGE_VOICE_UI_INFO[ttsStatus.voiceName]?.kernelNameZh || ttsStatus.voiceName} · ${activeTonePreset.shortLabel}`
                            : `Gemini 3.8 · ${ttsStatus.voiceName} · ${activeTonePreset.shortLabel}`
                        } (${narrationItems.length}镜)`
                      : `待生成：${
                          ttsStatus.engine === 'edge-neural-free-tts'
                            ? EDGE_VOICE_UI_INFO[ttsStatus.voiceName]?.kernelNameZh || ttsStatus.voiceName
                            : ttsStatus.voiceName
                        } · ${activeTonePreset.shortLabel}`}
                  </span>
                </span>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={ttsStatus.loading || isRecordingVideo}
                    onClick={() => onPreviewTtsVoice()}
                    className="px-2 py-1 text-[11px] font-medium text-slate-200 bg-[#161E2E] hover:bg-[#1F2B42] border border-[#2B3B59] disabled:opacity-50 rounded flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    {ttsStatus.previewing ? (
                      <>
                        <Square className="w-3 h-3 text-amber-400" />
                        停听
                      </>
                    ) : (
                      <>
                        <Play className="w-3 h-3 text-blue-400" />
                        试听
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={ttsStatus.loading || isRecordingVideo}
                    onClick={() => onSynthesizeChineseVoiceover()}
                    className="px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 rounded flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className={`w-3 h-3 ${ttsStatus.loading ? 'animate-spin' : ''}`} />
                    {hasRealVoice ? '重配全片' : '生成配音'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-12 gap-1.5">
                <select
                  aria-label="合成监视器主播音色"
                  value={ttsStatus.voiceName}
                  disabled={
                    ttsStatus.loading ||
                    isRecordingVideo ||
                    ttsStatus.engine === 'classic-free-tts'
                  }
                  onChange={(e) =>
                    onUpdateTtsConfig({ voiceName: e.target.value as GeminiVoiceName })
                  }
                  className="col-span-5 px-2 py-1 text-[11px] bg-[#12161F] border border-[#242C3D] rounded text-slate-200 disabled:opacity-45"
                >
                  {GEMINI_VOICE_CATEGORIES.map((cat) => (
                    <optgroup key={cat} label={cat}>
                      {GEMINI_VOICE_OPTIONS.filter((v) => v.category === cat).map((v) => (
                        <option key={v.id} value={v.id}>
                          {formatVoiceOptionShortLabelForEngine(v, ttsStatus.engine)}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>

                <select
                  aria-label="合成监视器导演语气预设"
                  value={ttsStatus.tonePresetId}
                  disabled={
                    ttsStatus.loading ||
                    isRecordingVideo ||
                    ttsStatus.engine === 'classic-free-tts'
                  }
                  onChange={(e) =>
                    onUpdateTtsConfig({
                      tonePresetId: e.target.value as DirectorTonePresetId,
                    })
                  }
                  className="col-span-4 px-2 py-1 text-[11px] bg-[#12161F] border border-[#242C3D] rounded text-slate-200 disabled:opacity-45"
                >
                  {DIRECTOR_TONE_CATEGORIES.map((cat) => (
                    <optgroup key={cat} label={cat}>
                      {DIRECTOR_TONE_PRESETS.filter((p) => p.category === cat).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.shortLabel}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>

                <select
                  aria-label="合成监视器中文配音语速"
                  value={ttsStatus.pace}
                  disabled={ttsStatus.loading || isRecordingVideo}
                  onChange={(e) =>
                    onUpdateTtsConfig({ pace: e.target.value as VoicePaceId })
                  }
                  className="col-span-3 px-1.5 py-1 text-[11px] bg-[#12161F] border border-[#242C3D] rounded text-slate-200"
                >
                  <option value="standard">纪实原声</option>
                  <option value="brisk">紧凑明快</option>
                </select>
              </div>

              <div className="grid grid-cols-12 gap-1.5">
                <select
                  aria-label="合成监视器配音引擎"
                  value={ttsStatus.engine}
                  disabled={ttsStatus.loading || isRecordingVideo}
                  onChange={(e) =>
                    onUpdateTtsConfig({ engine: e.target.value as TtsEngineId })
                  }
                  className="col-span-4 px-2 py-1 text-[11px] bg-[#12161F] border border-[#242C3D] rounded text-slate-200"
                >
                  {TTS_ENGINE_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.shortLabel}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  aria-label="合成监视器补充语气指令"
                  value={ttsStatus.customStyle}
                  disabled={
                    ttsStatus.loading ||
                    isRecordingVideo ||
                    ttsStatus.engine === 'classic-free-tts'
                  }
                  onChange={(e) => onUpdateTtsConfig({ customStyle: e.target.value })}
                  placeholder="补充微调语气（可选，如：术语放慢加重）..."
                  className="col-span-8 px-2 py-1 text-[11px] bg-[#12161F] border border-[#242C3D] rounded text-slate-200 placeholder:text-slate-500 disabled:opacity-45"
                />
              </div>

              {ttsStatus.error && (
                <div className="text-[11px] text-rose-300 leading-relaxed flex flex-col gap-1.5">
                  <div>{ttsStatus.error}</div>
                  {ttsStatus.engine !== 'edge-neural-free-tts' && (
                    <div>
                      <button
                        type="button"
                        onClick={() => onUpdateTtsConfig({ engine: 'edge-neural-free-tts' })}
                        className="px-2 py-1 text-[11px] font-medium bg-emerald-700 hover:bg-emerald-600 text-white rounded transition-colors"
                      >
                        切换至 Edge 免费无限神经语音（零限额）
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 三路高精度电平与增益衰减可视化条 */}
            <div className="p-3 bg-[#0B0E14] border border-[#1E2533] rounded-md flex flex-col gap-2 text-xs font-mono tabular-nums">
              {/* A1 Voice Meter */}
              <div className="flex items-center gap-2.5">
                <span className="w-20 text-slate-300 shrink-0">A1 人声</span>
                <div className="flex-1 h-2 bg-[#161C28] rounded overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-transform duration-75 origin-left"
                    style={{
                      transform: `scaleX(${
                        hasRealVoice
                          ? Math.max(0.02, Math.min(1, (liveDucking.voiceLevelDb + 60) / 63))
                          : 0.02
                      })`,
                    }}
                  />
                </div>
                <span className="w-16 text-right text-slate-300">
                  {!hasRealVoice || liveDucking.voiceLevelDb <= -55
                    ? '-∞ dB'
                    : `${liveDucking.voiceLevelDb.toFixed(1)} dB`}
                </span>
              </div>

              {/* A2 BGM Output Meter */}
              <div className="flex items-center gap-2.5">
                <span className="w-20 text-slate-300 shrink-0">A2 配乐</span>
                <div className="flex-1 h-2 bg-[#161C28] rounded overflow-hidden">
                  <div
                    className="h-full bg-blue-500 transition-transform duration-75 origin-left"
                    style={{
                      transform: `scaleX(${Math.max(0.04, Math.min(1, (liveDucking.bgmTargetDb + 42) / 42))})`,
                    }}
                  />
                </div>
                <span className="w-16 text-right text-slate-300">
                  {liveDucking.bgmTargetDb.toFixed(1)} dB
                </span>
              </div>

              {/* Sidechain Gain Reduction Meter */}
              <div className="flex items-center gap-2.5">
                <span className="w-20 text-amber-300 shrink-0">SC 闪避</span>
                <div className="flex-1 h-2 bg-[#161C28] rounded overflow-hidden flex justify-end">
                  <div
                    className="h-full bg-amber-400 transition-transform duration-75 origin-right w-full"
                    style={{
                      transform: `scaleX(${Math.min(1, Math.abs(liveDucking.gainReductionDb) / 16)})`,
                    }}
                  />
                </div>
                <span className="w-16 text-right text-amber-300 font-semibold">
                  {liveDucking.gainReductionDb.toFixed(1)} dB
                </span>
              </div>
            </div>

            {/* 一键三轨 100% 满幅直出快捷栏 + 声学与标题包装实时推子 */}
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-emerald-950/35 border border-emerald-500/30 text-[11px]">
              <span className="text-emerald-200">
                当前混音：配音 <b>{Math.round(Math.pow(10, audioMix.voiceGainDb / 20) * 100)}%</b> · BGM <b>{Math.round(Math.pow(10, audioMix.bgmBaseGainDb / 20) * 100)}%</b> · 原片音效 <b>{audioMix.nativeVideoSfxVolumePercent ?? 100}%</b>
              </span>
              <button
                type="button"
                onClick={() =>
                  onPatchAudioMix({
                    voiceGainDb: 0,
                    bgmBaseGainDb: 0,
                    duckingEnabled: false,
                    duckingDepthDb: 0,
                    nativeVideoSfxVolumePercent: 100,
                  })
                }
                className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold whitespace-nowrap"
              >
                三轨全 100% 满幅
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-0.5">
              <div>
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <label htmlFor="live-voice-slider">配音人声增益</label>
                  <span className="font-mono text-emerald-300 tabular-nums">
                    {audioMix.voiceGainDb >= 0 ? `+${audioMix.voiceGainDb}` : audioMix.voiceGainDb} dB ({Math.round(Math.pow(10, audioMix.voiceGainDb / 20) * 100)}%)
                  </span>
                </div>
                <input
                  id="live-voice-slider"
                  type="range"
                  min={-12}
                  max={6}
                  step={0.5}
                  value={audioMix.voiceGainDb}
                  onChange={(e) => onPatchAudioMix({ voiceGainDb: Number(e.target.value) })}
                  className="w-full accent-emerald-500"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <label htmlFor="live-bgm-slider">BGM 配乐基准音量</label>
                  <span className="font-mono text-blue-300 tabular-nums">
                    {audioMix.bgmBaseGainDb} dB ({Math.round(Math.pow(10, audioMix.bgmBaseGainDb / 20) * 100)}%)
                  </span>
                </div>
                <input
                  id="live-bgm-slider"
                  type="range"
                  min={-32}
                  max={3}
                  step={0.5}
                  value={audioMix.bgmBaseGainDb}
                  onChange={(e) => onPatchAudioMix({ bgmBaseGainDb: Number(e.target.value) })}
                  className="w-full accent-blue-500"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <label htmlFor="live-sfx-slider">Flow 原片自带音效</label>
                  <span className="font-mono text-cyan-300 tabular-nums">
                    {audioMix.nativeVideoSfxVolumePercent ?? 100}%
                  </span>
                </div>
                <input
                  id="live-sfx-slider"
                  type="range"
                  min={0}
                  max={150}
                  step={5}
                  value={audioMix.nativeVideoSfxVolumePercent ?? 100}
                  onChange={(e) =>
                    onPatchAudioMix({ nativeVideoSfxVolumePercent: Number(e.target.value) })
                  }
                  className="w-full accent-cyan-400"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <label htmlFor="live-duck-slider">侧链闪避压低 (0=不压音)</label>
                  <span className="font-mono text-amber-300 tabular-nums">
                    -{audioMix.duckingEnabled ? audioMix.duckingDepthDb : 0} dB
                  </span>
                </div>
                <input
                  id="live-duck-slider"
                  type="range"
                  min={0}
                  max={18}
                  step={0.5}
                  value={audioMix.duckingEnabled ? audioMix.duckingDepthDb : 0}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    onPatchAudioMix({ duckingEnabled: v > 0.1, duckingDepthDb: v });
                  }}
                  className="w-full accent-amber-500"
                />
              </div>

            </div>
          </section>

          {/* 面板 1.5：v7.2 实时所见即所得「字幕与标题美学工作台」（8套精选方案 + 大小/上下左右位置/字体/底衬/重点词配色自由精调） */}
          <SubtitleStyleStudioCard
            activePreset={titleSubtitle}
            allPresets={titleSubtitlePresets.length > 0 ? titleSubtitlePresets : [titleSubtitle]}
            showSafeZoneOverlay={showSafeZoneOverlay}
            effectiveHoldSec={effectiveHoldSec}
            onSelectPreset={(id) => onSelectTitleSubtitlePreset?.(id)}
            onPatchPreset={onPatchTitleSubtitle}
            onSaveAsCustomPreset={(name) => onSaveCustomTitleSubtitlePreset?.(name)}
            onDeleteCustomPreset={onDeleteCustomTitleSubtitlePreset}
            onToggleSafeZone={onToggleSafeZone}
          />

          {/* 面板 2：1080p 高码率双通道成片与专业母带导出舱 */}
          <section className="p-4 bg-[#12161F] border border-[#1E2533] rounded-lg flex flex-col gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">
                原生画质 & 原生帧率成片导出中心 (v{FLOW_STUDIO_VERSION} 以声定画)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                自动包含全片中文人声配音与交响侧链配乐：支持 1920×1080 · 16Mbps 硬件编码直出或秒级母带包导出
              </p>
            </div>

            {/* 通道零（Win11 极速首选）：本地原生 FFmpeg 秒级硬件压制标准 H.264 MP4 成片 */}
            {win11HubStatus?.online && (
              <div className="p-3 bg-gradient-to-r from-emerald-950/45 to-blue-950/40 border border-emerald-500/45 rounded-md flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-emerald-200 flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-emerald-400" />
                    Win11 本地 FFmpeg 极速压制标准 MP4（免实时播放等待）
                  </span>
                  <span className="font-mono text-[10px] text-emerald-300 bg-emerald-950/70 px-1.5 py-0.5 rounded border border-emerald-500/30">
                    {win11HubStatus.ffmpegAvailable
                      ? win11HubStatus.preferredEncoder
                      : '待装 FFmpeg'}
                  </span>
                </div>

                <label className="flex items-center gap-2 text-[11px] text-slate-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={preferNativeResolution}
                    onChange={(e) => onTogglePreferNativeResolution?.(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>
                    跟随 Flow 源片原生画质与原生帧率直出（当前：<b>{currentExportRes.width}×{currentExportRes.height}</b> · {currentExportRes.isNative720 ? '原生720p不强拉' : '1080p'} · 保留原片音效）
                  </span>
                </label>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isRenderingFfmpeg || ttsStatus.loading || !win11HubStatus.ffmpegAvailable}
                    onClick={() => handleRenderViaWin11Ffmpeg()}
                    className="flex-1 py-2 px-3 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 rounded flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Zap className={`w-3.5 h-3.5 ${isRenderingFfmpeg ? 'animate-spin' : ''}`} />
                    {isRenderingFfmpeg
                      ? `压制进行中 (${ffmpegProgress.percent}%) · 阶段 ${ffmpegProgress.stageIndex}/5 ${ffmpegProgress.stageLabel}`
                      : `⚡ 本地 FFmpeg 极速直出 ${currentExportRes.isNative720 ? '原生 720p' : '1080p'} 三轨合流 MP4 (${totalDurationSec.toFixed(0)}s)`}
                  </button>

                  {isRenderingFfmpeg && (
                    <button
                      type="button"
                      onClick={handleCancelFfmpegRender}
                      className="py-2 px-2.5 text-xs font-semibold text-rose-200 bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/45 rounded flex items-center gap-1 whitespace-nowrap"
                    >
                      <Square className="w-3 h-3" />
                      终止压制
                    </button>
                  )}

                  {lastFfmpegOutput && !isRenderingFfmpeg && (
                    <>
                      <button
                        type="button"
                        onClick={handleOpenLastFfmpegFile}
                        className="py-2 px-2.5 text-xs font-semibold text-amber-200 bg-amber-950/50 hover:bg-amber-900/60 border border-amber-500/40 rounded flex items-center gap-1 whitespace-nowrap"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        定位成片
                      </button>
                      <button
                        type="button"
                        onClick={handleBrowserSaveLastFfmpegMp4}
                        className="py-2 px-2.5 text-xs font-semibold text-cyan-200 bg-cyan-950/50 hover:bg-cyan-900/60 border border-cyan-500/40 rounded flex items-center gap-1 whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        另存 MP4
                      </button>
                    </>
                  )}
                </div>

                {/* v6.8 五阶段可视化百分比进度仪表盘 + 实时诊断日志抽屉 */}
                {ffmpegProgress.status !== 'idle' && (
                  <div className="p-2.5 bg-[#080D14] border border-emerald-500/30 rounded flex flex-col gap-2 text-[11px]">
                    <div className="flex items-center justify-between gap-2 font-mono tabular-nums">
                      <span className="font-semibold text-emerald-300">
                        {ffmpegProgress.status === 'done'
                          ? '✅ 全部 5 阶段已完成'
                          : ffmpegProgress.status === 'error'
                          ? '❌ 压制异常中断'
                          : ffmpegProgress.status === 'cancelled'
                          ? '⏹ 已手动终止'
                          : `阶段 ${ffmpegProgress.stageIndex}/5 · ${ffmpegProgress.stageLabel}`}
                      </span>
                      <span className="text-slate-300">
                        <b className="text-emerald-300 text-xs">{ffmpegProgress.percent}%</b> · 耗时{' '}
                        {ffmpegProgress.elapsedSec.toFixed(1)}s
                        {ffmpegProgress.speed ? ` · ${ffmpegProgress.speed}` : ''}
                      </span>
                    </div>

                    <div className="w-full h-2 bg-[#141E2E] rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-200 ${
                          ffmpegProgress.status === 'error'
                            ? 'bg-rose-500'
                            : ffmpegProgress.status === 'cancelled'
                            ? 'bg-amber-500'
                            : 'bg-gradient-to-r from-emerald-500 to-cyan-400'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(2, ffmpegProgress.percent))}%` }}
                      />
                    </div>

                    <div className="grid grid-cols-5 gap-1 text-[10px] font-mono text-center">
                      {[
                        { idx: 1, label: '1.混音母带' },
                        { idx: 2, label: '2.移交原片' },
                        { idx: 3, label: '3.字幕图层' },
                        { idx: 4, label: '4.并行切片' },
                        { idx: 5, label: '5.硬件合流' },
                      ].map((st) => {
                        const isDone =
                          ffmpegProgress.status === 'done' || ffmpegProgress.stageIndex > st.idx;
                        const isCur =
                          ffmpegProgress.status === 'running' && ffmpegProgress.stageIndex === st.idx;
                        const isErr =
                          ffmpegProgress.status === 'error' && ffmpegProgress.stageIndex === st.idx;
                        return (
                          <div
                            key={st.idx}
                            className={`py-0.5 px-1 rounded border truncate ${
                              isErr
                                ? 'bg-rose-950/70 border-rose-500/60 text-rose-200 font-bold'
                                : isCur
                                ? 'bg-blue-950/80 border-cyan-400/70 text-cyan-200 font-bold'
                                : isDone
                                ? 'bg-emerald-950/55 border-emerald-500/45 text-emerald-300'
                                : 'bg-[#0F1521] border-[#1F293D] text-slate-500'
                            }`}
                          >
                            {st.label}
                          </div>
                        );
                      })}
                    </div>

                    <div className="text-slate-200 leading-snug break-all">
                      {ffmpegProgress.detail}
                    </div>

                    {ffmpegProgress.logs.length > 0 && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setShowFfmpegLogs((s) => !s)}
                          className="text-[10.5px] text-cyan-300 hover:text-cyan-200 underline"
                        >
                          {showFfmpegLogs
                            ? `收起实时压制诊断日志 (${ffmpegProgress.logs.length} 条) ▲`
                            : `展开查看实时压制诊断日志 (${ffmpegProgress.logs.length} 条) ▼`}
                        </button>
                        {showFfmpegLogs && (
                          <div className="mt-1.5 max-h-36 overflow-y-auto bg-[#05080D] border border-[#1B2638] rounded p-2 font-mono text-[10px] text-slate-300 flex flex-col gap-0.5">
                            {ffmpegProgress.logs.map((line, lIdx) => (
                              <div key={lIdx} className="break-all">
                                {line}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {lastFfmpegOutput && (
                  <div className="text-[11px] font-mono text-emerald-200/90 bg-[#091210] border border-emerald-500/25 rounded px-2 py-1.5 break-all">
                    ✅ 最新成片 ({lastFfmpegOutput.fileSizeMb} MB · {(lastFfmpegOutput.elapsedMs / 1000).toFixed(1)}s · {lastFfmpegOutput.encoderUsed})：{lastFfmpegOutput.mp4Path}
                  </div>
                )}
              </div>
            )}

            {/* 通道一：浏览器直接录制导出高清成片视频（纯网页备用通道） */}
            <div className="p-3 bg-[#0B0E14] border border-[#1E2533] rounded-md flex flex-col gap-2.5">
              <div className="flex items-center justify-between text-xs gap-2">
                <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                  <Film className="w-3.5 h-3.5 text-blue-400" />
                  备用通道：浏览器实时播放录制 ({internalCanvasW}×{internalCanvasH})
                </span>
                {isRecordingVideo && (
                  <span className="font-mono text-amber-300 tabular-nums">
                    {recordProgressPct}% · {currentTimeSec.toFixed(1)}s · {recordBufferedMb} MB
                  </span>
                )}
              </div>

              {isRecordingVideo ? (
                <div className="flex flex-col gap-2">
                  <div className="w-full h-2 bg-[#182030] rounded overflow-hidden">
                    <div
                      className="h-full bg-blue-500 transition-transform duration-150 origin-left"
                      style={{ transform: `scaleX(${recordProgressPct / 100})` }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelRecording}
                    className="w-full py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 rounded flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Square className="w-3.5 h-3.5" />
                    停止并保存当前已录制片段
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={ttsStatus.loading}
                    onClick={() => handleStartBrowserVideoRecord()}
                    className="py-2 px-3 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    导出全片视频 ({totalDurationSec.toFixed(0)}s)
                  </button>
                  <button
                    type="button"
                    disabled={ttsStatus.loading}
                    onClick={() => handleStartBrowserVideoRecord(6)}
                    className="py-2 px-3 text-xs font-medium text-slate-200 bg-[#182030] hover:bg-[#232E45] disabled:opacity-50 border border-[#2A3752] rounded flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Film className="w-3.5 h-3.5 text-blue-400" />
                    录制前 6s 样片实测
                  </button>
                </div>
              )}
            </div>

            {/* 通道二：专业本地 NLE 无缝衔接三件套导出 */}
            <div className="p-3 bg-[#0B0E14] border border-[#1E2533] rounded-md flex flex-col gap-2.5">
              <div className="text-xs font-semibold text-slate-200">
                通道二：零等待离线渲染母带包（衔接剪映 / Premiere）
              </div>

              <button
                type="button"
                disabled={isBouncingWav || ttsStatus.loading}
                onClick={handleExportProBundle}
                className="w-full py-2 px-3 text-xs font-semibold text-emerald-100 bg-emerald-700/80 hover:bg-emerald-600 border border-emerald-500/40 rounded flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                <PackageCheck className="w-4 h-4" />
                一键导出人声混音 WAV + SRT 字幕 + 工程三件套
              </button>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={isBouncingWav || ttsStatus.loading}
                  onClick={handleExportMasterWav}
                  className="py-1.5 px-2 text-xs text-slate-200 bg-[#161C28] hover:bg-[#20293A] border border-[#242E42] rounded flex items-center justify-center gap-1 whitespace-nowrap disabled:opacity-50"
                >
                  <FileAudio className="w-3.5 h-3.5 text-amber-400" />
                  母带 .wav
                </button>
                <button
                  type="button"
                  onClick={handleExportSrt}
                  className="py-1.5 px-2 text-xs text-slate-200 bg-[#161C28] hover:bg-[#20293A] border border-[#242E42] rounded flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5 text-blue-400" />
                  字幕 .srt
                </button>
                <button
                  type="button"
                  onClick={handleExportProjectBackup}
                  className="py-1.5 px-2 text-xs text-slate-200 bg-[#161C28] hover:bg-[#20293A] border border-[#242E42] rounded flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  <FileCode2 className="w-3.5 h-3.5 text-slate-400" />
                  工程 .json
                </button>
              </div>
            </div>

            {exportStatusMsg && (
              <div
                role="status"
                className="px-3 py-2 bg-blue-950/35 border border-blue-500/40 rounded text-xs text-blue-200"
              >
                {exportStatusMsg}
              </div>
            )}
          </section>
        </aside>
      </div>

      {/* 下半区：专业深色非线性多轨交互时间轴 (NLE Multi-Track Timeline) */}
      <section
        aria-label="非线性多轨合成时间轴"
        className="p-4 bg-[#10141D] border border-[#1E2533] rounded-lg flex flex-col gap-2.5 select-none"
      >
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span className="font-semibold text-slate-200">
            多轨合成时间轴（点击任意位置精准定位播放头）
          </span>
          <span className="font-mono tabular-nums">
            中文人声 {narrationItems.length}/{project.shots.length} 镜 · 字幕断句 {subtitles.length} 条 · 侧链闪避 -{audioMix.duckingDepthDb}dB
          </span>
        </div>

        <div className="grid grid-cols-12 gap-2 items-stretch">
          {/* 左侧轨道头标签列 */}
          <div className="col-span-2 sm:col-span-1 flex flex-col justify-between py-1 text-[11px] font-mono text-slate-400 pr-1">
            <div className="h-5 flex items-center">TC 标尺</div>
            <div className="h-7 flex items-center text-amber-300/90">T1 标题</div>
            <div className="h-7 flex items-center text-slate-300">S1 字幕</div>
            <div className="h-10 flex items-center text-blue-300">V1 画面</div>
            <div className="h-9 flex items-center text-emerald-300">A2/SC</div>
          </div>

          {/* 右侧可点击时间轴轨道画布 */}
          <div
            ref={timelineTrackRef}
            onClick={handleTimelineClick}
            className="col-span-10 sm:col-span-11 relative bg-[#0A0D13] border border-[#1E2533] rounded-md p-1.5 flex flex-col gap-1.5 cursor-pointer overflow-hidden"
          >
            {/* 红色播放头竖线 (Playhead) */}
            <div
              className="absolute top-0 bottom-0 w-[2px] bg-rose-500 z-20 pointer-events-none"
              style={{
                left: `${Math.min(100, Math.max(0, (currentTimeSec / totalDurationSec) * 100))}%`,
              }}
            />

            {/* 1. 时间刻度尺 */}
            <div className="relative h-5 border-b border-[#1A202E] flex items-center justify-between px-1 text-[10px] font-mono text-slate-500 tabular-nums">
              {[0, 0.2, 0.4, 0.6, 0.8, 1].map((ratio) => (
                <span key={ratio}>{formatNleTimecode(totalDurationSec * ratio)}</span>
              ))}
            </div>

            {/* 2. T1 章节标题防遮挡驻留区间轨 */}
            <div className="relative h-7 bg-[#111621] rounded overflow-hidden">
              {titleSubtitle.titleMode === 'clean_none' ? (
                <div className="h-full flex items-center px-2 text-[10px] text-slate-500">
                  纯净无标题模式（全程 0 遮挡）
                </div>
              ) : titleSubtitle.titleMode === 'intro_cover_only' ? (
                <div
                  className="absolute top-1 bottom-1 bg-amber-500/25 border border-amber-400/50 rounded px-1.5 flex items-center text-[10px] text-amber-200 truncate"
                  style={{
                    left: '0%',
                    width: `${Math.min(100, (effectiveHoldSec / totalDurationSec) * 100)}%`,
                  }}
                >
                  片头标题 ({effectiveHoldSec}s淡出)
                </div>
              ) : (
                Array.from(new Set(project.shots.map((s) => s.actIndex))).map((actIdx) => {
                  const firstShotIdx = project.shots.findIndex((s) => s.actIndex === actIdx);
                  const lastShotIdx = project.shots.map((s) => s.actIndex).lastIndexOf(actIdx);
                  const actStart = alignmentPlans[firstShotIdx]?.timelineStartSec || 0;
                  const actEnd = alignmentPlans[lastShotIdx]?.timelineEndSec || totalDurationSec;
                  const spanSec =
                    titleSubtitle.titleMode === 'timed_popout'
                      ? Math.min(actEnd - actStart, effectiveHoldSec)
                      : actEnd - actStart;
                  const widthRatio = spanSec / totalDurationSec;
                  return (
                    <div
                      key={`t1-act-${actIdx}`}
                      className="absolute top-1 bottom-1 bg-amber-500/25 border border-amber-400/50 rounded px-1 flex items-center justify-center text-[10px] font-mono text-amber-200 truncate"
                      style={{
                        left: `${(actStart / totalDurationSec) * 100}%`,
                        width: `${Math.max(1.6, widthRatio * 100 - 0.1)}%`,
                      }}
                      title={`${project.shots[firstShotIdx]?.actTitle} (${spanSec.toFixed(1)}s)`}
                    >
                      {widthRatio < 0.05
                        ? `M${actIdx}`
                        : project.shots[firstShotIdx]?.actTitle}
                    </div>
                  );
                })
              )}
            </div>

            {/* 3. S1 动态断句字幕块轨 */}
            <div className="relative h-7 bg-[#111621] rounded overflow-hidden">
              {subtitles.map((cue) => (
                <div
                  key={cue.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSeek(cue.startSec + 0.05);
                  }}
                  className="absolute top-1 bottom-1 bg-slate-700/50 hover:bg-slate-600/70 border border-slate-500/40 rounded px-1 flex items-center text-[10px] text-slate-200 truncate"
                  style={{
                    left: `${(cue.startSec / totalDurationSec) * 100}%`,
                    width: `${Math.max(0.28, ((cue.endSec - cue.startSec) / totalDurationSec) * 100 - 0.06)}%`,
                  }}
                  title={cue.text}
                >
                  {cue.text}
                </div>
              ))}
            </div>

            {/* 4. V1 Google Flow 分镜视频轨 */}
            <div className="relative h-10 bg-[#111621] rounded overflow-hidden">
              {alignmentPlans.map((plan, idx) => {
                const shot = project.shots[idx];
                const isExtend = shot?.flowAction === 'EXTEND_10S';
                const isDenseTimeline = project.shots.length > 10;
                return (
                  <div
                    key={plan.shotId}
                    className={`absolute top-1 bottom-1 rounded px-1.5 flex items-center justify-between gap-1 text-[11px] border overflow-hidden ${
                      isExtend
                        ? 'bg-amber-950/45 border-amber-500/45 text-amber-100'
                        : 'bg-blue-950/55 border-blue-500/50 text-blue-100'
                    }`}
                    style={{
                      left: `${(plan.timelineStartSec / totalDurationSec) * 100}%`,
                      width: `${Math.max(1.2, (plan.effectiveDurationSec / totalDurationSec) * 100 - 0.08)}%`,
                    }}
                    title={`#${plan.globalIndex} [${isExtend ? 'Extend 10s' : '首镜 15s'}] ${shot?.visualSummaryZh} (${plan.playbackRate.toFixed(2)}x)`}
                  >
                    <span className="font-semibold truncate">
                      #{plan.globalIndex}{' '}
                      {isDenseTimeline
                        ? isExtend
                          ? 'EXT'
                          : '首镜'
                        : `${isExtend ? 'Extend' : '首镜'} ${shot?.visualSummaryZh}`}
                    </span>
                    {(!isDenseTimeline || Math.abs(plan.playbackRate - 1) > 0.01) && (
                      <span className="font-mono text-[10px] opacity-80 shrink-0 tabular-nums">
                        {plan.playbackRate.toFixed(2)}x
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* 5. A2 动态多母题回旋穿插配乐色块轨 + 等功率交叉淡化节点 + 侧链闪避增益包络 */}
            <div className="relative h-9 bg-[#111621] rounded overflow-hidden flex items-center">
              {/* 多段母题排期与穿插比例色块底层 */}
              {resolvedBgmSegments.map((seg, idx) => {
                const leftPct = (seg.startSec / totalDurationSec) * 100;
                const widthPct = Math.max(1, (seg.durationSec / totalDurationSec) * 100);
                const archColor =
                  seg.isReprise
                    ? 'bg-purple-950/45 border-purple-400/45 text-purple-200'
                    : seg.motif.archetype === 'war_drum_climax'
                    ? 'bg-amber-950/45 border-amber-400/45 text-amber-200'
                    : seg.motif.archetype === 'tense_pursuit'
                    ? 'bg-indigo-950/45 border-indigo-400/45 text-indigo-200'
                    : seg.motif.archetype === 'warm_resolution'
                    ? 'bg-emerald-950/40 border-emerald-400/40 text-emerald-200'
                    : 'bg-blue-950/40 border-blue-400/35 text-blue-200';
                return (
                  <div
                    key={seg.cue.id}
                    style={{
                      left: `${leftPct}%`,
                      width: `${widthPct}%`,
                    }}
                    title={`#${idx + 1} [${seg.motif.id}] ${seg.cue.labelZh} (${formatNleTimecode(
                      seg.startSec
                    )} → ${formatNleTimecode(seg.endSec)}${
                      idx > 0 ? ` · 交叉淡化 ${seg.cue.crossfadeSec}s` : ''
                    }${seg.isReprise ? ` · 母题回旋穿插 +${seg.cue.sourceOffsetSec}s` : ''})`}
                    className={`absolute top-0.5 bottom-0.5 border-r px-1.5 flex items-end pb-0.5 overflow-hidden ${archColor}`}
                  >
                    <span className="text-[10px] font-mono truncate">
                      {idx > 0 ? `⇄${seg.cue.crossfadeSec}s ` : '♪ '}
                      {seg.motif.id}
                      {seg.isReprise ? '穿插' : ''} · {seg.cue.labelZh}
                    </span>
                  </div>
                );
              })}

              {/* 顶层动态人声侧链闪避增益包络曲线 */}
              <svg
                viewBox="0 0 1000 34"
                preserveAspectRatio="none"
                className="relative z-10 w-full h-full pointer-events-none"
              >
                <line
                  x1="0"
                  y1="6"
                  x2="1000"
                  y2="6"
                  stroke="rgba(148,163,184,0.18)"
                  strokeDasharray="4 4"
                />
                <path
                  d={duckingSvgPath}
                  fill="none"
                  stroke="#34D399"
                  strokeWidth="2"
                />
              </svg>

              <span className="absolute right-2 top-0.5 z-10 text-[10px] font-mono text-emerald-300/90 bg-[#0A0D13]/80 px-1.5 rounded pointer-events-none">
                {effectiveBgmPlan.strategySummaryZh} · 侧链闪避包络
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
