import { computeProsodicSpeechWeight, findAcousticClauseCutSeconds } from './ttsNarrationSynthesizer';
/**
 * 零 API 导演指令编译器 & Google Flow 时序规划与字幕对齐纯逻辑引擎
 * 核心红线：100% 前端确定性算法与模板编译，零后台大语言模型 API 调用
 */

import {
  VisualStylePreset,
  AspectRatioPreset,
  NarrativeStylePreset,
  FlowStrategyPreset,
  TitleSubtitlePreset,
  DirectorGuardrail,
  ExpectedAudioAssets,
  FlowActionType,
  FlowProject,
  FlowShot,
  FlowIngredient,
  SubtitleCue,
  VideoMediaItem,
  AudioMediaItem,
  VideoImportTopology,
  ShotAlignmentPlan,
  ShotScaleType,
  ShotRhythmGear,
  ShotTransitionType,
  BgmMotif,
  BgmProceduralArchetype,
  BgmStructureTemplateId,
  BgmTimelineCue,
  ProjectBgmPlan,
  ProjectVoicePlan,
  ProjectRenderPlan,
  TitleDisplayMode,
  TitleSkinId,
} from '../types/studio';
import {
  buildProjectBgmPlan,
  ensureVoiceoverSafeLyriaPrompt,
  LYRIA_BGM_GENRE_PRESETS,
  LyriaBgmGenreId,
} from './lyriaBgmCompiler';

export interface PlannedShotSlot {
  globalIndex: number;
  actIndex: number;
  shotIndexInAct: number;
  flowAction: FlowActionType;
  durationSec: number;
}

export interface FlowTakeGroup {
  takeIndex: number;
  actIndex: number;
  leadShot: FlowShot;
  leadShotIndex: number;
  lastShot: FlowShot;
  lastShotIndex: number;
  memberShots: FlowShot[];
  memberShotIndices: number[];
  isExtendedTake: boolean;
  plannedTotalSec: number;
}

/**
 * 将项目分镜列表按 Google Flow 实际导出视频条数聚类为「拍摄镜头组 (FlowTakeGroup)」：
 * - 每遇到 `NEW_15S` 或 `INDEPENDENT`（或第 1 镜）开启一个新的导出镜头组；
 * - 紧随其后的连续 1~N 条 `EXTEND_10S` 归入同一连续接续长镜头组（例如 8s 首镜 + 8s Extend + 8s Extend = 24s 超长连贯镜头）。
 */
export function groupProjectShotsIntoFlowTakes(shots: FlowShot[]): FlowTakeGroup[] {
  const takes: FlowTakeGroup[] = [];
  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i];
    const isExtend = i > 0 && shot.flowAction === 'EXTEND_10S';
    if (!isExtend || takes.length === 0) {
      takes.push({
        takeIndex: takes.length,
        actIndex: shot.actIndex || 1,
        leadShot: shot,
        leadShotIndex: i,
        lastShot: shot,
        lastShotIndex: i,
        memberShots: [shot],
        memberShotIndices: [i],
        isExtendedTake: false,
        plannedTotalSec: Math.max(1, Number(shot.durationSec) || 8),
      });
    } else {
      const cur = takes[takes.length - 1];
      cur.lastShot = shot;
      cur.lastShotIndex = i;
      cur.memberShots.push(shot);
      cur.memberShotIndices.push(i);
      cur.isExtendedTake = true;
      cur.plannedTotalSec =
        Math.round((cur.plannedTotalSec + Math.max(1, Number(shot.durationSec) || 8)) * 100) / 100;
    }
  }
  return takes;
}

/**
 * 根据目标总时长与 Google Flow 镜头编排策略，规划每一幕与每一镜的精确动作和秒数
 * 严格遵循 Google Flow 限制：首镜新建上限 15s (firstShotMaxSec)，Omni Extend 单段上限 10s (extendShotMaxSec)
 */
export function planFlowTimeline(
  totalDurationSec: number,
  strategy: FlowStrategyPreset
): PlannedShotSlot[] {
  const clampedTotal = Math.max(10, Math.min(1800, Math.round(totalDurationSec)));
  const firstMax = Math.max(5, Math.min(15, strategy.firstShotMaxSec || 15));
  const extendMax = Math.max(4, Math.min(10, strategy.extendShotMaxSec || 10));
  const slots: PlannedShotSlot[] = [];

  if (strategy.mode === 'single_take_extend') {
    // ② 一镜到底全程接续：1 个首镜新建 (≤15s) + N 个 Omni Extend (≤10s)
    let remaining = clampedTotal;
    let shotInAct = 1;
    const firstDur = Math.min(firstMax, remaining);
    slots.push({
      globalIndex: 1,
      actIndex: 1,
      shotIndexInAct: shotInAct++,
      flowAction: 'NEW_15S',
      durationSec: firstDur,
    });
    remaining -= firstDur;

    while (remaining > 0) {
      // 避免最后剩 1~2 秒过短碎片，若剩余 <= extendMax 直接收尾，若剩余如 12s 则拆为 6s + 6s
      let seg = Math.min(extendMax, remaining);
      if (remaining > extendMax && remaining - extendMax < 4) {
        seg = Math.ceil(remaining / 2);
      }
      slots.push({
        globalIndex: slots.length + 1,
        actIndex: 1,
        shotIndexInAct: shotInAct++,
        flowAction: 'EXTEND_10S',
        durationSec: seg,
      });
      remaining -= seg;
    }
    return slots;
  }

  if (strategy.mode === 'hybrid_variable_extend') {
    // ⑥ 四档变速混排模式：短中镜 (4s~8s) 采用独立新建快剪，15s~24s 超长镜头自动采用「首镜新建 (8s) + 1~2×EXTEND_10S (7s~8s)」视频无缝接续！
    const targetChapterSec = Math.max(24, strategy.targetActDurationSec || 55);
    const actCount = Math.max(1, Math.round(clampedTotal / targetChapterSec));
    const baseClipSec = Math.max(6, Math.min(8, strategy.independentShotSec || 8));
    const extStepSec = Math.max(5, Math.min(8, extendMax));
    let remainingTotal = clampedTotal;

    for (let act = 1; act <= actCount; act++) {
      const actsLeft = actCount - act + 1;
      const actBudget =
        act === actCount ? remainingTotal : Math.max(16, Math.round(remainingTotal / actsLeft));
      remainingTotal -= actBudget;

      let actRem = actBudget;
      let shotInAct = 1;

      // 1) 章首疾速冲击短镜 (rapid_impact: 4s~5s 独立快切)
      if (actRem >= 22) {
        const rapidSec = actRem >= 46 ? 5 : 4;
        slots.push({
          globalIndex: slots.length + 1,
          actIndex: act,
          shotIndexInAct: shotInAct++,
          flowAction: 'INDEPENDENT',
          durationSec: rapidSec,
        });
        actRem -= rapidSec;
      }

      // 2) 中段交替编排：叙事推进独立中镜 (7s~8s) + 沉浸奇观超长接续镜头 (16s~24s = 8s NEW_15S + 1~2×8s EXTEND_10S)
      while (actRem > 0) {
        if (actRem >= 36) {
          // 先走一条 8s 叙事推进独立中镜，再走一条 16s 双段无缝接续长镜头 (8s + 8s)
          const midSec = Math.min(baseClipSec, 8);
          slots.push({
            globalIndex: slots.length + 1,
            actIndex: act,
            shotIndexInAct: shotInAct++,
            flowAction: 'INDEPENDENT',
            durationSec: midSec,
          });
          actRem -= midSec;

          const startSec = Math.min(firstMax, baseClipSec);
          const ext1Sec = Math.min(extendMax, extStepSec);
          slots.push({
            globalIndex: slots.length + 1,
            actIndex: act,
            shotIndexInAct: shotInAct++,
            flowAction: 'NEW_15S',
            durationSec: startSec,
          });
          slots.push({
            globalIndex: slots.length + 1,
            actIndex: act,
            shotIndexInAct: shotInAct++,
            flowAction: 'EXTEND_10S',
            durationSec: ext1Sec,
          });
          actRem -= startSec + ext1Sec;
        } else if (actRem >= 21 && actRem <= 25) {
          // 21s~25s 史诗三段式超长接续镜头 (8s NEW_15S + 8s EXTEND_10S + 5~9s EXTEND_10S)
          const startSec = Math.min(firstMax, 8);
          const remAfterStart = actRem - startSec;
          const ext1Sec = Math.min(extendMax, Math.ceil(remAfterStart / 2));
          const ext2Sec = remAfterStart - ext1Sec;
          slots.push({
            globalIndex: slots.length + 1,
            actIndex: act,
            shotIndexInAct: shotInAct++,
            flowAction: 'NEW_15S',
            durationSec: startSec,
          });
          slots.push({
            globalIndex: slots.length + 1,
            actIndex: act,
            shotIndexInAct: shotInAct++,
            flowAction: 'EXTEND_10S',
            durationSec: ext1Sec,
          });
          slots.push({
            globalIndex: slots.length + 1,
            actIndex: act,
            shotIndexInAct: shotInAct++,
            flowAction: 'EXTEND_10S',
            durationSec: ext2Sec,
          });
          actRem = 0;
        } else if (actRem >= 13 && actRem <= 20) {
          // 13s~20s 双段无缝接续长镜头 (8s NEW_15S + 5~10s EXTEND_10S，收束章节留白气口)
          const startSec = Math.min(firstMax, Math.max(7, actRem - Math.min(extendMax, 9)));
          const extSec = actRem - startSec;
          slots.push({
            globalIndex: slots.length + 1,
            actIndex: act,
            shotIndexInAct: shotInAct++,
            flowAction: 'NEW_15S',
            durationSec: startSec,
          });
          slots.push({
            globalIndex: slots.length + 1,
            actIndex: act,
            shotIndexInAct: shotInAct++,
            flowAction: 'EXTEND_10S',
            durationSec: extSec,
          });
          actRem = 0;
        } else if (actRem > 25) {
          // 26s~35s：拆为 1 条 7~8s 独立推进镜 + 剩余 18~24s 超长接续收尾镜头
          const midSec = Math.min(8, Math.max(6, actRem - 18));
          slots.push({
            globalIndex: slots.length + 1,
            actIndex: act,
            shotIndexInAct: shotInAct++,
            flowAction: 'INDEPENDENT',
            durationSec: midSec,
          });
          actRem -= midSec;
        } else {
          // <= 12s：若 > 9s 则拆成 2 条紧凑独立镜 (如 5s + 6s)，确保单条独立镜严守 <= 8.5s 原生舒适区
          if (actRem > 9) {
            const firstHalf = Math.floor(actRem / 2);
            slots.push({
              globalIndex: slots.length + 1,
              actIndex: act,
              shotIndexInAct: shotInAct++,
              flowAction: 'INDEPENDENT',
              durationSec: firstHalf,
            });
            actRem -= firstHalf;
          } else {
            slots.push({
              globalIndex: slots.length + 1,
              actIndex: act,
              shotIndexInAct: shotInAct++,
              flowAction: 'INDEPENDENT',
              durationSec: actRem,
            });
            actRem = 0;
          }
        }
      }
    }
    return slots;
  }

  if (strategy.mode === 'independent_fast') {
    // ③ 独立分镜快剪模式：每镜均为独立新建镜头
    const unitSec = Math.max(3, Math.min(firstMax, strategy.independentShotSec || 8));
    let remaining = clampedTotal;
    let actIdx = 1;
    while (remaining > 0) {
      let seg = Math.min(unitSec, remaining);
      if (remaining > unitSec && remaining - unitSec < 3) {
        seg = Math.min(firstMax, remaining);
      }
      slots.push({
        globalIndex: slots.length + 1,
        actIndex: actIdx++,
        shotIndexInAct: 1,
        flowAction: 'INDEPENDENT',
        durationSec: seg,
      });
      remaining -= seg;
    }
    return slots;
  }

  // ① 按幕连贯长镜头（默认推荐）& ④ 单镜级别手动改写基底
  // 按 targetActDurationSec（例如 25s = 15s + 10s，或 35s = 15s + 10s + 10s）自动分幕
  const targetActSec = Math.max(firstMax, strategy.targetActDurationSec || 25);
  const actCount = Math.max(1, Math.round(clampedTotal / targetActSec));
  let remainingTotal = clampedTotal;

  for (let act = 1; act <= actCount; act++) {
    const actsLeft = actCount - act + 1;
    const actBudget = act === actCount ? remainingTotal : Math.max(10, Math.round(remainingTotal / actsLeft));
    remainingTotal -= actBudget;

    let actRem = actBudget;
    let shotInAct = 1;
    const firstDur = Math.min(firstMax, actRem);
    slots.push({
      globalIndex: slots.length + 1,
      actIndex: act,
      shotIndexInAct: shotInAct++,
      flowAction: 'NEW_15S',
      durationSec: firstDur,
    });
    actRem -= firstDur;

    while (actRem > 0) {
      let seg = Math.min(extendMax, actRem);
      if (actRem > extendMax && actRem - extendMax < 4) {
        seg = Math.ceil(actRem / 2);
      }
      slots.push({
        globalIndex: slots.length + 1,
        actIndex: act,
        shotIndexInAct: shotInAct++,
        flowAction: 'EXTEND_10S',
        durationSec: seg,
      });
      actRem -= seg;
    }
  }

  return slots;
}

export interface CompilerInputConfig {
  topic: string;
  extraNotes?: string;
  visualStyle: VisualStylePreset;
  aspectRatio: AspectRatioPreset;
  effectiveWidth: number;
  effectiveHeight: number;
  narrativeStyle: NarrativeStylePreset;
  targetDurationSec: number;
  charsPerMinute: number;
  flowStrategy: FlowStrategyPreset;
  titleSubtitle: TitleSubtitlePreset;
  activeGuardrails: DirectorGuardrail[];
}

/**
 * 编译全案制片蓝图（v2）导演指令：
 * 让 AI 一次性统筹规划「一致性主体池 + 分幕镜头脚本 + 中文配音选角与语气 + 动态多母题回旋穿插配乐排期表」
 */
export function compileDirectorPrompt(config: CompilerInputConfig): string {
  const slots = planFlowTimeline(config.targetDurationSec, config.flowStrategy);
  const totalPlannedSec = slots.reduce((acc, s) => acc + s.durationSec, 0);
  const totalTargetChars = Math.round((totalPlannedSec / 60) * config.charsPerMinute);
  const actTotal = new Set(slots.map((s) => s.actIndex)).size;
  const exportFileCount = slots.filter((s) => s.flowAction !== 'EXTEND_10S').length;

  const subjectGuardrail = config.activeGuardrails.find((g) => g.linkedBehavior?.enforceIngredientsCount);
  const ingredientCount = subjectGuardrail?.paramValue || 2;

  const slotScheduleLines = slots
    .map((s) => {
      const targetChars = Math.max(8, Math.round((s.durationSec / 60) * config.charsPerMinute));
      const actionTag =
        s.flowAction === 'NEW_15S'
          ? `Google Flow 首镜新建 (${s.durationSec}s, 上限15s)`
          : s.flowAction === 'EXTEND_10S'
          ? `Google Flow Omni Extend 无缝接续上一镜尾帧 (${s.durationSec}s, 上限10s)`
          : `Google Flow 独立新建分镜 (${s.durationSec}s)`;
      return `  - 总第 ${s.globalIndex} 镜 [第 ${s.actIndex} 幕 · 镜 ${s.shotIndexInAct}] | flowAction: "${s.flowAction}" | durationSec: ${s.durationSec} | 操作类型: ${actionTag} | 建议旁白字数: 约 ${targetChars} 字`;
    })
    .join('\n');

  const guardrailsBlock =
    config.activeGuardrails.length > 0
      ? config.activeGuardrails
          .map((g, idx) => {
            const paramInfo =
              g.paramValue !== undefined ? `（设定参数：${g.paramLabel || '阈值'} = ${g.paramValue}${g.paramUnit || ''}）` : '';
            return `${idx + 1}. 【${g.label}】${paramInfo}：${g.promptDirective}`;
          })
          .join('\n')
      : '1. 【标准制片规范】：保持画面主体清晰、动作连贯，英文视觉提示词准确描述光线与机位。';

  const bgmSizingGuidance =
    totalPlannedSec <= 75 || actTotal <= 1
      ? `当前为 ${totalPlannedSec}s 短片（${actTotal} 幕）：建议设计 1 首高质感主母题 ("M1") 贯通全片。`
      : totalPlannedSec <= 140 || actTotal <= 3
      ? `当前为 ${totalPlannedSec}s 中短片（${actTotal} 幕）：建议设计 2~3 首情绪递进母题 ("M1" 铺垫 -> "M2" 高潮 -> 可选 "M3" 尾奏)，按章节转折配置 2.0s 交叉淡化。`
      : `当前为 ${totalPlannedSec}s 多幕长片（共 ${actTotal} 幕）：严禁死板只用一两首歌循环！请采用好莱坞 Leitmotif 主题回旋穿插手法——设计 3~4 首独立音乐母题 ("M1" 潜伏脉冲、"M2" 紧迫交锋、"M3" 战鼓高潮、"M4" 温暖余韵)，在 cues 排期表中编排 4~${Math.min(8, actTotal)} 段章节配乐，并主动安排至少 1~2 处前序母题的「回旋穿插重现」（例如 M1 -> M2 -> M1 穿插重现并设 sourceOffsetSec: 20 切入新乐句 -> M3 决战高潮 -> M4 余韵）！`;

  return `你现在是一位精通 Google Flow (Veo) 影视工业、Gemini 3.8 神经配音与 Lyria 3.5 电影交响配乐的总导演与全案制片架构师。请根据以下制片规格书，为主题《${config.topic.trim() || '待定主题'}》一次性统筹策划并输出一套可直接粘贴进《Flow Studio 工作台》实现「零人工介入全流程自动出片」的 v2 全案制片蓝图 JSON。

====================
一、核心选题与创作立项
====================
- 创作主题：${config.topic.trim() || '请围绕硬核视觉科普展开'}
${config.extraNotes?.trim() ? `- 补充创作意图与细节要求：${config.extraNotes.trim()}\n` : ''}- 目标成片总时长：${totalPlannedSec} 秒（共划分为 ${actTotal} 幕、${slots.length} 个镜头槽位，预计在 Google Flow 中仅需导出 ${exportFileCount} 条视频文件）
- 画幅与分辨率规范：${config.aspectRatio.name}（${config.effectiveWidth}×${config.effectiveHeight}，画幅比 ${config.aspectRatio.ratioLabel}，构图请留意：${config.aspectRatio.safeZone.platformHint}）

====================
二、视觉基因与叙事节奏规范
====================
- 视觉画风设定：${config.visualStyle.name}
  · 英文画风前缀基因（必须自然融入每条英文 Prompt）：${config.visualStyle.promptPrefix}
  · 英文画风后缀基因：${config.visualStyle.promptSuffix}
  · 严禁出现的负向元素（Negative）：${config.visualStyle.negativePrompt}
  · 机位与布光基调：${config.visualStyle.lightingAndCamera}
- 叙事文风与节奏：${config.narrativeStyle.name}
  · 文风指令：${config.narrativeStyle.toneInstruction}
  · 开篇黄金钩子策略：${config.narrativeStyle.hookStrategy}
  · 语速控制：约 ${config.charsPerMinute} 字/分钟，全片中文旁白总字数严格控制在 ${totalTargetChars} 字左右（误差不超过 ±12%），确保按正常语速朗读刚好贴合每镜秒数！
- 标题包装协同策略：${config.titleSubtitle.name}（请为每一幕提炼一个精悍有力、不超过 12 字的 \`actTitle\` 章节标题）

====================
三、导演特殊制片红线与「解说词 × 画面提示词双轨严格解耦」铁律（必须 100% 严格执行）
====================
${guardrailsBlock}

【双轨严格解耦补充强制规范（防误导观众 & 防带偏视频生成模型）】
- 轨道 A · 中文解说词 (\`narrationZh\`) 真实性边界：
  1. 允许并鼓励使用边界清晰的显性动作/职能比喻（如“像失控的鱼雷群一样”“像钥匙对准唯一锁孔”“特种敢死队”），观众一听便知是形象比喻，绝不会误当成物理事实；
  2. 严禁在科普解说中混入让人难以分辨真假的虚构 CGI 假色、伪物理发光/能量词、失真材质词或违背解剖常识的宏观自然景物（例如严禁写成“释放杀菌酶光波”“构筑发光环形突触”“金色穿孔素蛋白环”“青色凋亡酶”“高举特征晶体”“化作珍珠微泡”“披上金色光环”“温暖的晨曦光束洒满峡谷”等误导性伪科学描述）！除非该颜色在真实肉眼/光学下确实如此（如富含血红蛋白的红细胞呈红色、清澈淋巴液呈淡黄色透明），否则一律用真实生物物理结构与机制描述！
- 轨道 B · 英文视频生成提示词 (\`flowPromptEn\`) 纯物理视觉独立性：
  1. 严禁把中文解说里的修辞比喻词或文学意象词直译进 \`flowPromptEn\`（绝对禁止出现 \`torpedo\`, \`constellation\`, \`cathedral\`, \`canyon\`, \`morning sunbeams\`, \`caustic light shafts\`, \`halo\`, \`glowing energy wave\` 等词），否则会严重带偏 Veo 生成海底阳光峡谷、外太空星云或科幻激光特效！
  2. \`flowPromptEn\` 必须完全立足真实物理与解剖学尺度：明确写出各细胞/组织的微米级尺寸对比（如 \`1.5-micrometer rod bacilli\` vs \`2.5-micrometer platelets\` vs \`7.5-micrometer biconcave discoid red blood cells\` vs \`13-micrometer three-lobed nucleus neutrophils\` vs \`22-micrometer macrophages\`）、湿润半透明磷脂双分子层次表面散射、真实生理流体环境及虚拟光纤暗场微距照明；同时要求核心物理动作在镜头窗口内完整呈现并自然收势，杜绝动作未完半途硬切！

【v7.3 专业纪录片四档变速剪辑 × 15s+ 视频接续超长镜头 × 景别递进与选择性转场语法】
- 严禁全片所有镜头采用相近秒数（如清一色 7~8 秒等长切换）！同时必须尊重 Google Flow (Veo) 的原生出片物理特性——**单次独立生成原片时长约 \`8.0s\`，而通过 \`EXTEND_10S\` 视频接续能力可无缝延长出 \`15s ~ 25s+\` 的一镜到底真长镜头**：
  1. \`"rapid_impact"\`（疾速冲击短镜，3.5s ~ 5.2s，单条 \`"INDEPENDENT"\`，配 11~18 字短促有力解说）：用于突发撕裂、高压喷涌、受体瞬间勾连等高能瞬态，直切硬剪；
  2. \`"narrative_drive"\`（叙事推进中镜，6.5s ~ 8.6s，单条 \`"INDEPENDENT"\`，配 22~30 字因果解说）：1:1 完美贴合 Google Flow 原生 8s 视频黄金舒适区；若选用纯独立快剪模式且过程较长，请拆分为两个互补景别（如中景推进 + 微距特写），避免单条独立无延长镜头超过 \`8.8s\`；
  3. \`"deep_long_take"\`（沉浸纪实长镜 / \`15s~24s\` 超长接续镜头）：当需要呈现 \`13s ~ 24s\` 复杂连续微观奇观（如细胞骨架连续变形、三维纤维蛋白完整结网、血管出芽吻合贯通）时，请优先使用**视频接续组合**——先排 1 条 \`"NEW_15S"\` (\`7s~8s\`) 作为长镜头起始段，紧跟 \`1~2\` 条 \`"EXTEND_10S"\` (\`7s~8s\`/条，英文词以 \`"Omni Extend seamless continuation:"\` 开头，组内衔接 \`transitionToNext\` 设为 \`"cut"\` 无缝直连)，即可在 Google Flow 中合成一条 \`15s ~ 24s\` 满帧 1.0x 原速超长镜头！
  4. \`"breathing_swell"\`（章节留白呼吸镜，安排在每幕尾声，可单独成镜或作为超长接续镜头的收尾 \`"EXTEND_10S"\` 段）：解说收束后预留 2.2s ~ 2.8s 纯交响乐高潮与 3D 生理环境音效留白，让观众消化震撼画面。
- 专业景别交替（写入 \`shotScale\`: \`"EWS"\`大全景 | \`"WS"\`远景 | \`"MS"\`中景 | \`"MCU"\`中近景 | \`"CU"\`特写 | \`"ECU"\`超微距大特写）：相邻镜头必须形成鲜明景别反差或动作顺接（例如 \`EWS\` 宏观潜入 -> \`CU\` 破口特写 -> \`WS\` 喷涌全景 -> \`ECU\` 分子级受体扣合），杜绝连续三镜停留在同一中景！
- 选择性电影转场语法（写入 \`transitionToNext\`，严禁全片滥用叠化）：
  · \`"cut"\`（占全片约 70%~75%）：危机快剪、动作顺接（Match-on-Action）、跨尺度景别跳切一律使用 0 帧利落直切；
  · \`"dissolve"\`（占全片约 15%~20%）：仅在延时聚合生长、缓慢组织重塑或同景深温柔漫游时使用零闪回光学叠化；
  · \`"dip_dark"\`（仅用于每幕最后一镜）：配合章节交响留白柔和淡入黑场，开启下一乐章。

====================
四、Google Flow 严格分幕与镜头槽位规划表（请严格按此槽位数量、flowAction 与秒数输出）
====================
编排模式：${config.flowStrategy.name}
注意 Google Flow 核心物理机制：
1. \`ingredients\`（主体一致性基准参考图资产池）：请按“一核心角色/道具一净图（干净单主体背景）”原则设计 ${ingredientCount} 张以上核心基准图（ID 命名为 "ING_01", "ING_02", "ING_03"...），提供高细节纯英文生图提示词 \`imagePromptEn\`。Google Flow 单镜最多支持同时挂载 **3 张** Ingredients：不同章节请按实际出场主体在 \`ingredientRefs\` 中精准绑定不同 ID；双/三主体同框交锋镜头请同时绑定多张（如 \`["ING_02", "ING_03"]\`，单镜最多 3 张）！
2. 当 \`flowAction\` 为 \`"NEW_15S"\` 或 \`"INDEPENDENT"\` 时：代表开启新章节首镜，英文 \`flowPromptEn\` 必须完整声明画幅（${config.aspectRatio.ratioLabel}）、环境光、本幕挂载的所有核心主体引用（如 \`Using @ING_02 and @ING_03 ...\`）及具体起始物理动作。
3. 当 \`flowAction\` 为 \`"EXTEND_10S"\` 时：代表点进上一镜生成的视频详情中做 Google Flow 延长（Extend）无缝连续接续！英文 \`flowPromptEn\` 必须以 \`"Omni Extend seamless continuation:"\` 开头，紧扣上一镜尾帧自然推进动作（若延长中途有新主体首次入画，也在 \`ingredientRefs\` 中补挂该新主体 ID）！

镜头排期槽位清单：
${slotScheduleLines}

====================
五、全自动配音选角 (voicePlan) 与动态多母题穿插配乐 (bgmPlan) 总规划规范
====================
1. \`voicePlan\`（Gemini 3.8 神经中文配音规划）：
   - \`voiceName\` 从官方音色中择优指定：男低音 \`"Charon"\`(BBC权威纪实) / \`"Orus"\`(史诗历史) / \`"Umbriel"\`(深空悬疑) / \`"Enceladus"\`(温润电台)；男中音 \`"Fenrir"\`(电影预告爆发力) / \`"Rasalgethi"\`(硬核学者) / \`"Algieba"\`(科技发布会)；活力男声 \`"Puck"\`(爆款科普)；知性女中音 \`"Kore"\`(生命科学权威女声) / \`"Aoede"\`(人文艺术) / \`"Vindemiatrix"\`(温柔治愈)；灵动女声 \`"Zephyr"\`(前沿科技女声) / \`"Pulcherrima"\`(悬疑解说女声)。
   - \`tonePresetId\` 从以下官方预设 ID 择优指定：\`"bbc_nature_epic"\` | \`"cosmos_mystery"\` | \`"fast_hardcore_sci"\` | \`"history_civilization"\` | \`"blockbuster_trailer"\` | \`"true_crime_suspense"\` | \`"film_commentary"\` | \`"late_night_healing"\` | \`"travel_poetic"\` | \`"guofeng_classic"\` | \`"tech_keynote"\` | \`"news_anchor"\` | \`"tvc_luxury"\` | \`"viral_hook"\` | \`"lifestyle_review"\` | \`"wuxia_fantasy"\` | \`"kids_story"\` | \`"course_mentor"\`。
   - \`pace\`：沉稳叙事填 \`"standard"\`，快节奏爆款填 \`"brisk"\`。
2. \`bgmPlan\`（Lyria 3.5 动态多母题曲库 + 多段回旋穿插排期）：
   - ${bgmSizingGuidance}
   - 每个 \`motif\` 的 \`archetype\` 必须从 4 种交响声学原型中选一：\`"suspense_pulse"\`(低沉大提琴+低音心跳脉冲) | \`"tense_pursuit"\`(低弦八分断奏追击+帧鼓) | \`"war_drum_climax"\`(宏大交响定音战鼓+圆号宽弦高潮) | \`"warm_resolution"\`(温暖大提琴长音+低音毛毡钢琴尾奏)。
   - 每条英文 \`lyriaPromptEn\` 必须严守「不抢人声铁律」：重低频与宽声场铺底（deep cello, double bass, synth bass pulse, orchestral war drums, warm string pads），严禁人声吟唱（NO vocals, NO choir）与 1k-4kHz 尖锐独奏（NO high trumpet solo, NO electric guitar solo, NO piercing violin lead）。
   - \`cues\` 必须按幕序号从第 1 幕连续覆盖至第 ${actTotal} 幕无断档，首段 \`crossfadeSec\` 为 0，后续交接段设 \`2.0\`~` +
    `\`3.0\` 秒等功率交叉淡化；当同一 \`motifId\` 在后文再次穿插重现时，请将 \`sourceOffsetSec\` 设为 \`18\`~\`28\` 秒以切入全新乐句。

====================
六、输出格式要求（仅输出纯 JSON 代码块，严禁夹杂多余解释文字）
====================
请严格按照以下 v2 全案蓝图 JSON Schema 输出合法 JSON（所有键名使用双引号，字符串内勿出现未转义换行或非法双引号）：

\`\`\`json
{
  "projectId": "flow-proj-custom",
  "title": "填写极具吸引力的成片主标题",
  "topic": "${(config.topic.trim() || '待定主题').replace(/"/g, '\\"')}",
  "synopsis": "一句话概括全片核心视觉脉络与叙事亮点",
  "totalDurationSec": ${totalPlannedSec},
  "estimatedWordCount": ${totalTargetChars},
  "voicePlan": {
    "voiceName": "Charon",
    "tonePresetId": "bbc_nature_epic",
    "pace": "standard",
    "customStyle": "开篇悬念压低胸腔共鸣，高潮反击段落增强咬字爆发力，术语清晰沉稳"
  },
  "bgmPlan": {
    "genreId": "micro_life_epic",
    "templateId": "ai_adaptive",
    "strategySummaryZh": "简述本片几首母题如何随剧情递进与回旋穿插",
    "motifs": [
      {
        "id": "M1",
        "name": "母题 M1 · 暗流潜伏脉冲",
        "archetype": "suspense_pulse",
        "bpm": 76,
        "moodZh": "76 BPM · 低沉合成器心跳脉冲与大提琴悬疑铺垫",
        "lyriaPromptEn": "Full-length 2m45s dark cinematic documentary underscore, 76 BPM in D minor, deep analog synth bass pulse, brooding low cello ostinato, warm dark string pads, strictly NO vocals, NO choir, NO high trumpet solo, NO electric guitar solo."
      }
    ],
    "cues": [
      {
        "id": "cue-1",
        "motifId": "M1",
        "labelZh": "开篇 · 潜伏铺垫",
        "startActIndex": 1,
        "endActIndex": ${actTotal},
        "crossfadeSec": 0,
        "gainOffsetDb": 0,
        "sourceOffsetSec": 0
      }
    ]
  },
  "ingredients": [
    {
      "id": "ING_01",
      "name": "主体中文名称",
      "role": "主体角色定位（如：核心主角基准 / 空间服装基准）",
      "imagePromptEn": "Detailed English reference image generation prompt matching visual style, clean frame no text...",
      "notesZh": "中文一致性要点说明"
    }
  ],
  "shots": [
    {
      "id": "shot-1",
      "actIndex": 1,
      "shotIndexInAct": 1,
      "globalIndex": 1,
      "flowAction": "${slots[0]?.flowAction || 'NEW_15S'}",
      "durationSec": ${slots[0]?.durationSec || 15},
      "actTitle": "第一幕章节短标题",
      "visualSummaryZh": "中文具象画面说明：明确写出画面里谁在做哪个具体物理动作，与旁白严丝合缝",
      "flowPromptEn": "Complete English Google Flow prompt referencing @ING_01, matching style prefix/suffix, concrete physical motion, camera movement, clean frame without text...",
      "narrationZh": "本镜时间段对应的精准字数中文旁白解说词",
      "shotScale": "CU",
      "rhythmGear": "narrative_drive",
      "transitionToNext": "cut",
      "ingredientRefs": ["ING_01"],
      "cameraMovement": "机位运动说明（如：固定三脚架全景 / 微距稳速推轨）"
    }
  ]
}
\`\`\``;
}

export interface JsonParseResult {
  ok: boolean;
  project?: FlowProject;
  warnings: string[];
  error?: string;
}

const VALID_ARCHETYPES = new Set<BgmProceduralArchetype>([
  'suspense_pulse',
  'tense_pursuit',
  'war_drum_climax',
  'warm_resolution',
]);

const VALID_TEMPLATES = new Set<BgmStructureTemplateId>([
  'ai_adaptive',
  'single_through',
  'dual_relay',
  'three_act_arc',
  'rondo_interleave',
]);

const VALID_TITLE_MODES = new Set<TitleDisplayMode>([
  'timed_popout',
  'minimal_corner_bar',
  'intro_cover_only',
  'clean_none',
]);

const VALID_TITLE_SKINS = new Set<TitleSkinId>([
  'doc_black_gold',
  'viral_contrast',
  'modern_white_shadow',
  'tech_cyan_glow',
  'clean_course_card',
]);

const VALID_SHOT_SCALES = new Set<ShotScaleType>(['EWS', 'WS', 'MS', 'MCU', 'CU', 'ECU']);
const VALID_RHYTHM_GEARS = new Set<ShotRhythmGear>([
  'rapid_impact',
  'narrative_drive',
  'deep_long_take',
  'breathing_swell',
]);
const VALID_TRANSITIONS = new Set<ShotTransitionType>(['cut', 'dissolve', 'dip_dark']);

/**
 * 将当前完整工程导出为可一键粘贴复现的 v2 全案制片蓝图 JSON 字符串
 */
export function serializeFullBlueprintJson(
  project: FlowProject,
  fallbackVoicePlan?: ProjectVoicePlan
): string {
  const effectiveBgmPlan =
    project.bgmPlan && project.bgmPlan.motifs.length > 0 && project.bgmPlan.cues.length > 0
      ? project.bgmPlan
      : buildProjectBgmPlan(project);
  const fullPayload: FlowProject = {
    ...project,
    voicePlan: project.voicePlan || fallbackVoicePlan,
    bgmPlan: effectiveBgmPlan,
  };
  return JSON.stringify(fullPayload, null, 2);
}

/**
 * 强容错 v2 全案蓝图 JSON 导入解析与 Google Flow 时长合规校准器
 * 同时支持完整 v2 全案蓝图（含 voicePlan + 多母题穿插 bgmPlan + renderPlan）与旧版 v1 剧本 JSON（自动智能补全自适应多段 BGM 方案）
 */
export function parseAndValidateProjectJson(rawText: string): JsonParseResult {
  const warnings: string[] = [];
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, warnings, error: '粘贴内容为空，请粘贴全案蓝图或外部模型生成的 JSON 工程代码。' };
  }

  // 1. 提取 ```json ... ``` 或首个 { ... 最后一个 }
  let candidate = trimmed;
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    candidate = fenceMatch[1].trim();
  } else {
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      candidate = trimmed.slice(firstBrace, lastBrace + 1);
    }
  }

  // 2. 修复常见大模型 JSON 尾随逗号问题
  const cleaned = candidate.replace(/,\s*([}\]])/g, '$1');

  let rawObj: Record<string, unknown>;
  try {
    rawObj = JSON.parse(cleaned) as Record<string, unknown>;
  } catch (err) {
    const msg = err instanceof Error ? err.message : '未知语法错误';
    return {
      ok: false,
      warnings,
      error: `JSON 语法解析失败（${msg}）。请检查输出是否完整包含闭合花括号 "}" 且字符串内无未转义英文双引号。`,
    };
  }

  if (!rawObj || typeof rawObj !== 'object' || !Array.isArray(rawObj.shots) || rawObj.shots.length === 0) {
    return {
      ok: false,
      warnings,
      error: 'JSON 结构缺失有效的 "shots" 镜头数组（至少需要包含 1 个镜头）。',
    };
  }

  const rawIngredients = Array.isArray(rawObj.ingredients) ? rawObj.ingredients : [];
  const ingredients: FlowIngredient[] = rawIngredients.map((item: unknown, idx: number) => {
    const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    return {
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `ING_0${idx + 1}`,
      name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : `基准主体 ${idx + 1}`,
      role: typeof obj.role === 'string' ? obj.role : '主体一致性参考基准',
      imagePromptEn: typeof obj.imagePromptEn === 'string' ? obj.imagePromptEn : '',
      notesZh: typeof obj.notesZh === 'string' ? obj.notesZh : '',
    };
  });

  const shots: FlowShot[] = rawObj.shots.map((item: unknown, idx: number) => {
    const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    let action: FlowActionType = 'NEW_15S';
    const rawAction = String(obj.flowAction || '').toUpperCase();
    if (rawAction.includes('EXTEND')) {
      action = 'EXTEND_10S';
    } else if (rawAction.includes('INDEP')) {
      action = 'INDEPENDENT';
    } else {
      action = 'NEW_15S';
    }

    let dur = Number(obj.durationSec);
    if (!Number.isFinite(dur) || dur <= 0) {
      dur = action === 'EXTEND_10S' ? 10 : 15;
      warnings.push(`第 ${idx + 1} 镜缺失有效秒数，已自动设为 ${dur}s。`);
    }

    // 校验 Google Flow 物理上限
    if (action === 'NEW_15S' && dur > 15) {
      warnings.push(`第 ${idx + 1} 镜 (NEW_15S) 时长 ${dur}s 超过 Google Flow 首镜 15s 上限，已自动钳制为 15s。`);
      dur = 15;
    } else if (action === 'EXTEND_10S' && dur > 10) {
      warnings.push(`第 ${idx + 1} 镜 (EXTEND_10S) 时长 ${dur}s 超过 Google Flow Extend 10s 上限，已自动钳制为 10s。`);
      dur = 10;
    }

    const actIndex = Math.max(1, Number(obj.actIndex) || 1);
    const shotIndexInAct = Math.max(1, Number(obj.shotIndexInAct) || idx + 1);

    return {
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `shot-${idx + 1}`,
      actIndex,
      shotIndexInAct,
      globalIndex: idx + 1,
      flowAction: action,
      durationSec: Math.round(dur * 100) / 100,
      actTitle: typeof obj.actTitle === 'string' && obj.actTitle.trim() ? obj.actTitle.trim() : `第 ${actIndex} 幕`,
      visualSummaryZh: typeof obj.visualSummaryZh === 'string' ? obj.visualSummaryZh : '',
      flowPromptEn: typeof obj.flowPromptEn === 'string' ? obj.flowPromptEn : '',
      narrationZh: typeof obj.narrationZh === 'string' ? obj.narrationZh : '',
      ingredientRefs: Array.isArray(obj.ingredientRefs)
        ? obj.ingredientRefs.map((r) => String(r))
        : [],
      cameraMovement: typeof obj.cameraMovement === 'string' ? obj.cameraMovement : '稳定机位',
      shotScale: VALID_SHOT_SCALES.has(obj.shotScale as ShotScaleType)
        ? (obj.shotScale as ShotScaleType)
        : undefined,
      rhythmGear: VALID_RHYTHM_GEARS.has(obj.rhythmGear as ShotRhythmGear)
        ? (obj.rhythmGear as ShotRhythmGear)
        : undefined,
      transitionToNext: VALID_TRANSITIONS.has(obj.transitionToNext as ShotTransitionType)
        ? (obj.transitionToNext as ShotTransitionType)
        : undefined,
      fedCompleted: Boolean(obj.fedCompleted),
    };
  });

  const computedTotalSec = shots.reduce((acc, s) => acc + s.durationSec, 0);
  const computedWords = shots.reduce((acc, s) => acc + s.narrationZh.replace(/\s+/g, '').length, 0);

  // 3. 解析可选的 voicePlan（全自动配音选角与导演语气）
  let voicePlan: ProjectVoicePlan | undefined;
  if (rawObj.voicePlan && typeof rawObj.voicePlan === 'object') {
    const vp = rawObj.voicePlan as Record<string, unknown>;
    voicePlan = {
      voiceName: typeof vp.voiceName === 'string' && vp.voiceName.trim() ? vp.voiceName.trim() : 'Charon',
      tonePresetId:
        typeof vp.tonePresetId === 'string' && vp.tonePresetId.trim() ? vp.tonePresetId.trim() : 'bbc_nature_epic',
      pace: vp.pace === 'brisk' ? 'brisk' : 'standard',
      customStyle: typeof vp.customStyle === 'string' ? vp.customStyle.trim().slice(0, 240) : '',
    };
  }

  // 4. 解析可选的 renderPlan（画幅/标题皮肤/混音参数联动）
  let renderPlan: ProjectRenderPlan | undefined;
  if (rawObj.renderPlan && typeof rawObj.renderPlan === 'object') {
    const rp = rawObj.renderPlan as Record<string, unknown>;
    renderPlan = {
      visualStyleId: typeof rp.visualStyleId === 'string' ? rp.visualStyleId.trim() : undefined,
      aspectRatioId: typeof rp.aspectRatioId === 'string' ? rp.aspectRatioId.trim() : undefined,
      titleMode: VALID_TITLE_MODES.has(rp.titleMode as TitleDisplayMode)
        ? (rp.titleMode as TitleDisplayMode)
        : undefined,
      titleSkin: VALID_TITLE_SKINS.has(rp.titleSkin as TitleSkinId)
        ? (rp.titleSkin as TitleSkinId)
        : undefined,
      bgmBaseGainDb:
        typeof rp.bgmBaseGainDb === 'number' && Number.isFinite(rp.bgmBaseGainDb)
          ? Math.max(-36, Math.min(0, rp.bgmBaseGainDb))
          : undefined,
      duckingDepthDb:
        typeof rp.duckingDepthDb === 'number' && Number.isFinite(rp.duckingDepthDb)
          ? Math.max(0, Math.min(24, rp.duckingDepthDb))
          : undefined,
    };
  }

  let expectedAudioAssets: ExpectedAudioAssets | undefined;
  if (rawObj.expectedAudioAssets && typeof rawObj.expectedAudioAssets === 'object') {
    const ea = rawObj.expectedAudioAssets as Record<string, unknown>;
    const motifFiles: Record<string, string> = {};
    if (ea.motifFiles && typeof ea.motifFiles === 'object') {
      for (const [k, v] of Object.entries(ea.motifFiles as Record<string, unknown>)) {
        if (typeof v === 'string' && v.trim()) motifFiles[k.trim()] = v.trim();
      }
    }
    expectedAudioAssets = {
      narrationFile: typeof ea.narrationFile === 'string' && ea.narrationFile.trim() ? ea.narrationFile.trim() : undefined,
      bgmFile: typeof ea.bgmFile === 'string' && ea.bgmFile.trim() ? ea.bgmFile.trim() : undefined,
      motifFiles: Object.keys(motifFiles).length > 0 ? motifFiles : undefined,
      keywords: Array.isArray(ea.keywords)
        ? ea.keywords.map((k) => String(k).trim()).filter(Boolean)
        : undefined,
    };
  }

  const baseProject: FlowProject = {
    projectId: typeof rawObj.projectId === 'string' && rawObj.projectId.trim() ? rawObj.projectId.trim() : `proj-${Date.now()}`,
    title: typeof rawObj.title === 'string' && rawObj.title.trim() ? rawObj.title.trim() : '未命名 Flow 制片工程',
    topic: typeof rawObj.topic === 'string' ? rawObj.topic : '',
    synopsis: typeof rawObj.synopsis === 'string' ? rawObj.synopsis : '',
    createdAt: new Date().toISOString(),
    totalDurationSec: Math.round(computedTotalSec * 100) / 100,
    estimatedWordCount: computedWords,
    ingredients,
    shots,
    voicePlan,
    renderPlan,
    expectedAudioAssets,
  };

  // 5. 解析与安全加固多母题穿插 bgmPlan；若导入的是未带 bgmPlan 的 v1 JSON，自动按时长与分幕生成自适应多段 BGM 计划
  const uniqueActs = Array.from(new Set(shots.map((s) => s.actIndex))).sort((a, b) => a - b);
  const minAct = uniqueActs[0] || 1;
  const maxAct = uniqueActs[uniqueActs.length - 1] || 1;

  let bgmPlan: ProjectBgmPlan | undefined;
  if (rawObj.bgmPlan && typeof rawObj.bgmPlan === 'object') {
    const bp = rawObj.bgmPlan as Record<string, unknown>;
    const rawMotifs = Array.isArray(bp.motifs) ? bp.motifs : [];
    const rawCues = Array.isArray(bp.cues) ? bp.cues : [];

    const motifs: BgmMotif[] = rawMotifs
      .map((item: unknown, idx: number) => {
        const m = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        const id = typeof m.id === 'string' && m.id.trim() ? m.id.trim() : `M${idx + 1}`;
        const rawArch = String(m.archetype || '');
        const archetype: BgmProceduralArchetype = VALID_ARCHETYPES.has(rawArch as BgmProceduralArchetype)
          ? (rawArch as BgmProceduralArchetype)
          : idx === 0
          ? 'suspense_pulse'
          : 'war_drum_climax';
        const bpm =
          typeof m.bpm === 'number' && Number.isFinite(m.bpm)
            ? Math.max(50, Math.min(160, Math.round(m.bpm)))
            : archetype === 'war_drum_climax'
            ? 108
            : archetype === 'tense_pursuit'
            ? 96
            : archetype === 'warm_resolution'
            ? 68
            : 76;
        const corePrompt =
          typeof m.lyriaPromptEn === 'string' && m.lyriaPromptEn.trim()
            ? m.lyriaPromptEn.trim()
            : `Full-length cinematic documentary underscore (${archetype}, ${bpm} BPM) for "${baseProject.title}".`;
        return {
          id,
          name: typeof m.name === 'string' && m.name.trim() ? m.name.trim() : `母题 ${id}`,
          archetype,
          bpm,
          moodZh: typeof m.moodZh === 'string' && m.moodZh.trim() ? m.moodZh.trim() : `${bpm} BPM 电影配乐母题`,
          lyriaPromptEn: ensureVoiceoverSafeLyriaPrompt(corePrompt),
        };
      })
      .slice(0, 8);

    if (motifs.length > 0 && rawCues.length > 0) {
      const motifIdSet = new Set(motifs.map((m) => m.id));
      const defaultMotifId = motifs[0].id;
      const cues: BgmTimelineCue[] = rawCues.map((item: unknown, idx: number) => {
        const c = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        const reqMotif = typeof c.motifId === 'string' ? c.motifId.trim() : defaultMotifId;
        const motifId = motifIdSet.has(reqMotif) ? reqMotif : defaultMotifId;
        const sAct = Math.max(minAct, Math.min(maxAct, Math.round(Number(c.startActIndex) || minAct)));
        const eAct = Math.max(sAct, Math.min(maxAct, Math.round(Number(c.endActIndex) || sAct)));
        const crossfadeSec =
          idx === 0
            ? 0
            : typeof c.crossfadeSec === 'number' && Number.isFinite(c.crossfadeSec)
            ? Math.max(0.5, Math.min(6, Number(c.crossfadeSec.toFixed(1))))
            : 2.0;
        const gainOffsetDb =
          typeof c.gainOffsetDb === 'number' && Number.isFinite(c.gainOffsetDb)
            ? Math.max(-8, Math.min(6, Number(c.gainOffsetDb.toFixed(1))))
            : 0;
        const sourceOffsetSec =
          typeof c.sourceOffsetSec === 'number' && Number.isFinite(c.sourceOffsetSec)
            ? Math.max(0, Math.min(120, Number(c.sourceOffsetSec.toFixed(1))))
            : 0;

        return {
          id: typeof c.id === 'string' && c.id.trim() ? c.id.trim() : `cue-${idx + 1}`,
          motifId,
          labelZh:
            typeof c.labelZh === 'string' && c.labelZh.trim()
              ? c.labelZh.trim()
              : `第 ${idx + 1} 段配乐 (${motifId})`,
          startActIndex: sAct,
          endActIndex: eAct,
          crossfadeSec,
          gainOffsetDb,
          sourceOffsetSec,
        };
      });

      const validGenre = LYRIA_BGM_GENRE_PRESETS.some((g) => g.id === bp.genreId)
        ? (bp.genreId as LyriaBgmGenreId)
        : undefined;
      const validTemplate = VALID_TEMPLATES.has(bp.templateId as BgmStructureTemplateId)
        ? (bp.templateId as BgmStructureTemplateId)
        : 'ai_adaptive';
      const interleaveCount = cues.length - new Set(cues.map((c) => c.motifId)).size;

      bgmPlan = {
        genreId: validGenre,
        templateId: validTemplate,
        strategySummaryZh:
          typeof bp.strategySummaryZh === 'string' && bp.strategySummaryZh.trim()
            ? bp.strategySummaryZh.trim()
            : `${motifs.length} 首独立母题编排 ${cues.length} 段章节配乐${
                interleaveCount > 0 ? `（含 ${interleaveCount} 处回旋穿插）` : ''
              }`,
        customNotesEn: typeof bp.customNotesEn === 'string' ? bp.customNotesEn.slice(0, 240) : '',
        motifs,
        cues,
      };
    }
  }

  if (!bgmPlan) {
    bgmPlan = buildProjectBgmPlan(baseProject);
  }

  const project: FlowProject = {
    ...baseProject,
    bgmPlan,
  };

  return {
    ok: true,
    project,
    warnings,
  };
}

/**
 * 智能按标点断句并将每镜旁白按字数占比精确映射到时间轴动态字幕轨
 */
export function buildTimelineSubtitles(
  shots: FlowShot[],
  alignmentPlans: ShotAlignmentPlan[],
  maxCharsPerLine = 16,
  smartSplit = true,
  narrationItems?: AudioMediaItem[]
): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  let cueCounter = 1;
  const safeMax = Math.max(8, Math.min(36, maxCharsPerLine));

  shots.forEach((shot, idx) => {
    const plan = alignmentPlans[idx];
    const startSec = plan ? plan.timelineStartSec : shots.slice(0, idx).reduce((a, b) => a + b.durationSec, 0);
    const durationSec = plan ? plan.effectiveDurationSec : shot.durationSec;
    const rawText = (shot.narrationZh || '').trim();
    if (!rawText || durationSec <= 0.1) return;

    // v6.5 双层语义声学断句：
    // 第一层：保留真实标点（，、；：。！？）气口分组，用于声波真实换气静音谷吸附；
    // 第二层：对超过 safeMax 的无标点长从句做视觉均衡换行，在其所属标点子句的声学时间窗内按音节比例平滑切分（避免在连读词中间乱吸静音谷！）
    interface ClauseSubtitleGroup {
      subLines: string[];
      clauseWeight: number;
    }
    const clauseGroups: ClauseSubtitleGroup[] = [];

    if (!smartSplit) {
      const flatLines: string[] = [];
      for (let i = 0; i < rawText.length; i += safeMax) {
        const seg = rawText.slice(i, i + safeMax).trim();
        if (seg) flatLines.push(seg);
      }
      if (flatLines.length > 0) {
        clauseGroups.push({
          subLines: flatLines,
          clauseWeight: flatLines.reduce((acc, l) => acc + computeProsodicSpeechWeight(l), 0),
        });
      }
    } else {
      const rawClauses = rawText
        .split(/([，。！？；：、,.!?;:]+)/)
        .reduce<string[]>((acc, part) => {
          if (!part) return acc;
          if (/^[，。！？；：、,.!?;:]+$/.test(part)) {
            const keepPunct = part.match(/[！？!?]+/);
            if (keepPunct && acc.length > 0) {
              acc[acc.length - 1] += keepPunct[0];
            }
          } else {
            const cleanPart = part.trim();
            if (cleanPart) acc.push(cleanPart);
          }
          return acc;
        }, []);

      for (const clause of rawClauses) {
        const subLines: string[] = [];
        if (clause.length <= safeMax) {
          subLines.push(clause);
        } else {
          const chunks = Math.ceil(clause.length / safeMax);
          const targetLen = Math.ceil(clause.length / chunks);
          let pos = 0;
          while (pos < clause.length) {
            if (clause.length - pos <= safeMax) {
              const tail = clause.slice(pos).trim();
              if (tail) subLines.push(tail);
              break;
            }
            let cut = Math.min(clause.length, pos + targetLen);
            if (cut < clause.length && /^[”’》）)"'\]]/.test(clause[cut])) {
              cut += 1;
            } else if (cut > pos + 2 && /[“‘《（("'\[]$/.test(clause[cut - 1])) {
              cut -= 1;
            } else {
              const openIdx = clause.lastIndexOf('“', cut - 1);
              const closeIdx = clause.indexOf('”', cut);
              if (openIdx > pos + 2 && closeIdx !== -1 && closeIdx - openIdx <= 9) {
                cut = openIdx;
              }
            }
            const sub = clause.slice(pos, cut).trim();
            if (sub) subLines.push(sub);
            pos = cut;
          }
        }
        if (subLines.length > 0) {
          const hasStrongEnd = /[！？!?]$/.test(clause);
          clauseGroups.push({
            subLines,
            clauseWeight: computeProsodicSpeechWeight(clause) + (hasStrongEnd ? 1.8 : 0.9),
          });
        }
      }
    }

    const phrases = clauseGroups.flatMap((g) => g.subLines).filter((p) => p.length > 0);
    if (phrases.length === 0) return;

    // 1. 若当前镜头已绑定真实人声 AudioBuffer，第一层先在真实标点换气谷底精确切分各从句，第二层在从句内部按音节平滑展开视觉折行
    const validVoiceItems = Array.isArray(narrationItems)
      ? narrationItems.filter((item) => Boolean(item.audioBuffer))
      : [];
    const matchedShotAudio =
      validVoiceItems.find((n) => n.assignedShotId === shot.id) ||
      (validVoiceItems.length === shots.length && !validVoiceItems[idx]?.assignedShotId
        ? validVoiceItems[idx]
        : undefined);

    const phraseWeights = phrases.map((p) => {
      const hasStrongEnd = /[！？!?]$/.test(p);
      return computeProsodicSpeechWeight(p) + (hasStrongEnd ? 1.8 : 0.9);
    });

    if (matchedShotAudio && matchedShotAudio.audioBuffer) {
      const buf = matchedShotAudio.audioBuffer;
      const sr = buf.sampleRate || 44100;
      const pcm = buf.getChannelData(0);
      const naturalDur = buf.length / sr;
      const speedFit = 1.0;

      const clauseCutSecs = findAcousticClauseCutSeconds(
        pcm,
        sr,
        clauseGroups.map((g) => g.clauseWeight)
      );

      let localPhraseIdx = 0;
      clauseGroups.forEach((group, gIdx) => {
        const cStart = (clauseCutSecs[gIdx] ?? 0) / speedFit;
        const cEnd = (clauseCutSecs[gIdx + 1] ?? naturalDur / speedFit) / speedFit;
        const cSpan = Math.max(0.16, cEnd - cStart);

        if (group.subLines.length === 1) {
          const cueStart = Math.min(startSec + durationSec - 0.08, startSec + Math.max(0, cStart));
          const cueEnd = Math.min(
            startSec + durationSec,
            Math.max(cueStart + 0.16, startSec + cEnd)
          );
          cues.push({
            id: `cue-${shot.id}-${localPhraseIdx++}`,
            shotId: shot.id,
            index: cueCounter++,
            startSec: Math.round(cueStart * 1000) / 1000,
            endSec: Math.round(cueEnd * 1000) / 1000,
            text: group.subLines[0],
          });
        } else {
          // 无标点长从句折行：严格按无标点纯汉字音节权重在 [cStart, cEnd] 内平滑分配，并在 ±65ms 微半径内轻贴音节包络谷底
          const subWeights = group.subLines.map((sl) =>
            Math.max(1.5, sl.replace(/[\s，。！？；：、,.!?;:“”‘’《》（）()\[\]—…-]+/g, '').length)
          );
          const sumSubW = subWeights.reduce((a, b) => a + b, 0);
          let cumSubW = 0;
          let prevSubSec = cStart;
          const microHalfWin = Math.max(4, Math.floor(sr * 0.01));
          const microRadiusSamples = Math.floor(sr * 0.065);

          group.subLines.forEach((sl, sIdx) => {
            let nextSubSec = cEnd;
            if (sIdx < group.subLines.length - 1) {
              cumSubW += subWeights[sIdx];
              const idealSec = cStart + (cumSubW / sumSubW) * cSpan;
              const centerSample = Math.round(idealSec * sr);
              const lo = Math.max(
                Math.round((prevSubSec + 0.18) * sr),
                centerSample - microRadiusSamples,
                microHalfWin
              );
              const hi = Math.min(
                Math.round((cEnd - 0.18 * (group.subLines.length - 1 - sIdx)) * sr),
                centerSample + microRadiusSamples,
                pcm.length - microHalfWin - 1
              );
              let bestSample = centerSample;
              if (lo < hi) {
                let bestE = Infinity;
                const hopS = Math.max(1, Math.floor(sr * 0.004));
                for (let sp = lo; sp <= hi; sp += hopS) {
                  let e = 0;
                  for (let j = sp - microHalfWin; j < sp + microHalfWin; j++) {
                    e += pcm[j] * pcm[j];
                  }
                  const rmsLocal = Math.sqrt(e / (microHalfWin * 2));
                  const sc = rmsLocal + 0.04 * (Math.abs(sp - centerSample) / Math.max(1, microRadiusSamples));
                  if (sc < bestE) {
                    bestE = sc;
                    bestSample = sp;
                  }
                }
              }
              nextSubSec = Math.max(prevSubSec + 0.16, Math.min(cEnd - 0.16, bestSample / sr));
            }

            const cueStart = Math.min(startSec + durationSec - 0.08, startSec + Math.max(0, prevSubSec));
            const cueEnd = Math.min(
              startSec + durationSec,
              Math.max(cueStart + 0.16, startSec + nextSubSec)
            );
            cues.push({
              id: `cue-${shot.id}-${localPhraseIdx++}`,
              shotId: shot.id,
              index: cueCounter++,
              startSec: Math.round(cueStart * 1000) / 1000,
              endSec: Math.round(cueEnd * 1000) / 1000,
              text: sl,
            });
            prevSubSec = nextSubSec;
          });
        }
      });
      return;
    }

    // 2. 无逐镜 AudioBuffer 时：采用「人声真实播放时长窗口 + 汉语韵律标点气口补偿」替代原纯字数均分
    const activeSpeechWindowSec =
      plan && plan.narrationDurationSec > 0.3
        ? Math.min(durationSec, plan.narrationDurationSec)
        : durationSec;
    const padStart = Math.min(0.16, activeSpeechWindowSec * 0.035);
    const padEnd = Math.min(0.20, activeSpeechWindowSec * 0.04);
    const usableSpan = Math.max(0.2, activeSpeechWindowSec - padStart - padEnd);
    const totalWeight = phraseWeights.reduce((sum, w) => sum + w, 0);

    let cursor = startSec + padStart;
    phrases.forEach((phrase, pIdx) => {
      const weight = phraseWeights[pIdx];
      const segDur =
        pIdx === phrases.length - 1
          ? Math.max(0.18, startSec + activeSpeechWindowSec - padEnd - cursor)
          : (usableSpan * weight) / totalWeight;
      const end = cursor + segDur;

      cues.push({
        id: `cue-${shot.id}-${pIdx}`,
        shotId: shot.id,
        index: cueCounter++,
        startSec: Math.round(cursor * 1000) / 1000,
        endSec: Math.round(end * 1000) / 1000,
        text: phrase,
      });
      cursor = end;
    });
  });

  return cues;
}

/**
 * 智能音画对齐与微变速（Auto Micro-Speed Alignment）计算引擎
 * 兼容三种视频导入拓扑：逐镜碎片视频 (`per_shot`)、Google Flow 按幕长镜头视频 (`per_act`)、整条完整视频 (`single_full`)
 */
export function computeAudioVideoAlignment(
  shots: FlowShot[],
  videoItems: VideoMediaItem[],
  narrationItems: AudioMediaItem[],
  topology: VideoImportTopology,
  autoSpeedAlign: boolean
): ShotAlignmentPlan[] {
  const plans: ShotAlignmentPlan[] = [];
  if (shots.length === 0) return plans;

  // 检查是否存在整轨旁白
  const fullNarration = narrationItems.find((n) => n.assignedShotId === 'full' || narrationItems.length === 1 && !n.assignedShotId);
  const totalScriptWords = Math.max(
    1,
    shots.reduce((acc, s) => acc + computeProsodicSpeechWeight(s.narrationZh), 0)
  );

  // 预先按幕统计剧本秒数占比，供按幕导入 (`per_act`) 与整条导入 (`single_full`) 切分源视频偏移
  const totalScriptSec = Math.max(1, shots.reduce((acc, s) => acc + s.durationSec, 0));

  let timelineCursor = 0;

  // 预先计算每一镜的目标旁白时长与以声定画槽位时长，供 15s+ 多段 Extend 接续长镜头组按真实声长精确切分连续偏移！
  const precomputedVoiceMeta = shots.map((shot, sIdx) => {
    const effectiveShotId = shot.id || `shot-${shot.globalIndex || sIdx + 1}`;
    let targetAudioSec = shot.durationSec;
    const perShotNarration = narrationItems.find(
      (n) => Boolean(n.assignedShotId) && (n.assignedShotId === effectiveShotId || (shot.id && n.assignedShotId === shot.id))
    );
    if (perShotNarration && perShotNarration.durationSec > 0.2) {
      targetAudioSec = perShotNarration.durationSec;
    } else if (fullNarration && fullNarration.durationSec > 0.5) {
      const shotWordWeight = computeProsodicSpeechWeight(shot.narrationZh);
      targetAudioSec = (fullNarration.durationSec * shotWordWeight) / totalScriptWords;
    }
    const isLosslessMasterSplit = Boolean(
      perShotNarration && typeof perShotNarration.id === 'string' && perShotNarration.id.startsWith('nar-split-')
    );
    const breathPad =
      perShotNarration && perShotNarration.durationSec > 0.2 && !isLosslessMasterSplit ? 0.16 : 0;
    const desiredAudioSec = Math.max(1.0, Math.round((targetAudioSec + breathPad) * 1000) / 1000);
    return { targetAudioSec, desiredAudioSec };
  });

  // 跟踪每个源视频内部消费偏移 & 构建 15s+ 连续接续镜头组 (FlowTakeGroup) 映射表
  const videoInternalOffsets: Record<string, number> = {};
  const validShotIdsSet = new Set(shots.map((s) => s.id));
  const hasExplicitShotVideoBindings =
    topology === 'per_shot' &&
    videoItems.some((v) => Boolean(v.assignedTargetId && validShotIdsSet.has(v.assignedTargetId)));

  const flowTakes = groupProjectShotsIntoFlowTakes(shots);
  const shotToTakeMap = new Map<number, FlowTakeGroup>();
  for (const take of flowTakes) {
    for (const sIdx of take.memberShotIndices) {
      shotToTakeMap.set(sIdx, take);
    }
  }
  const positionalTakeMode =
    topology === 'per_shot' &&
    !hasExplicitShotVideoBindings &&
    flowTakes.length < shots.length &&
    videoItems.length === flowTakes.length;

  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i];
    const { targetAudioSec, desiredAudioSec } = precomputedVoiceMeta[i];
    const parentTake = shotToTakeMap.get(i);

    // 2. 查找匹配的源视频片段及该镜分摊的源视频自然时长
    let matchedVideo: VideoMediaItem | undefined;
    let sourceVideoSliceSec = shot.durationSec;
    let offsetInFileSec = 0;
    let isSharedExtendedTakeMember = false;
    let isInternalExtendSeamToNext = false;

    if (topology === 'per_shot') {
      const posAliasA = `shot-${i + 1}`;
      const posAliasB = shot.globalIndex ? `shot-${shot.globalIndex}` : posAliasA;
      const directBound =
        (shot.id ? videoItems.find((v) => v.assignedTargetId === shot.id) : undefined) ||
        videoItems.find((v) => v.assignedTargetId === posAliasA || v.assignedTargetId === posAliasB);
      // 检查是否属于一条 15s~25s+ 多段 Extend 无缝接续长镜头组（由首镜绑定整条延长后的合并长视频）
      const takeHasSeparateTrailingBindings =
        parentTake &&
        parentTake.isExtendedTake &&
        parentTake.memberShots
          .slice(1)
          .some((ms) => videoItems.some((v) => v.assignedTargetId === ms.id));

      if (parentTake && parentTake.isExtendedTake && !takeHasSeparateTrailingBindings) {
        const leadVideo = hasExplicitShotVideoBindings
          ? videoItems.find((v) => v.assignedTargetId === parentTake.leadShot.id)
          : videoItems.find((v) => v.assignedTargetId === parentTake.leadShot.id) ||
            (positionalTakeMode ? videoItems[parentTake.takeIndex] : videoItems[parentTake.leadShotIndex]);

        if (leadVideo && leadVideo.naturalDurationSec > 0.2) {
          matchedVideo = leadVideo;
          isSharedExtendedTakeMember = true;
          isInternalExtendSeamToNext = i < parentTake.lastShotIndex;

          const memberWeights = parentTake.memberShotIndices.map((mIdx) =>
            autoSpeedAlign
              ? precomputedVoiceMeta[mIdx].desiredAudioSec
              : Math.max(0.5, shots[mIdx].durationSec)
          );
          const totalTakeWeight = Math.max(
            0.5,
            memberWeights.reduce((acc, w) => acc + w, 0)
          );
          const posInTake = parentTake.memberShotIndices.indexOf(i);
          const prevWeightSum = memberWeights
            .slice(0, Math.max(0, posInTake))
            .reduce((acc, w) => acc + w, 0);
          const curWeight = memberWeights[Math.max(0, posInTake)] ?? desiredAudioSec;

          offsetInFileSec = (leadVideo.naturalDurationSec * prevWeightSum) / totalTakeWeight;
          sourceVideoSliceSec = (leadVideo.naturalDurationSec * curWeight) / totalTakeWeight;
        }
      }

      if (!isSharedExtendedTakeMember) {
        // v7.0.1 严格对位保护：一旦素材仓存在显式分镜 ID 绑定，缺漏分镜必须保持未绑定（绝不回退抓 videoItems[i] 导致张冠李戴错位！）
        matchedVideo = hasExplicitShotVideoBindings
          ? directBound
          : directBound || (positionalTakeMode && parentTake ? videoItems[parentTake.takeIndex] : videoItems[i]);
        if (matchedVideo && matchedVideo.naturalDurationSec > 0.2) {
          sourceVideoSliceSec = matchedVideo.naturalDurationSec;
          offsetInFileSec = 0;
        }
      }
    } else if (topology === 'per_act') {
      const actKey = `act-${shot.actIndex}`;
      const uniqueActs = Array.from(new Set(shots.map((s) => s.actIndex)));
      const actOrderIdx = uniqueActs.indexOf(shot.actIndex);
      matchedVideo =
        videoItems.find((v) => v.assignedTargetId === actKey) ||
        (actOrderIdx >= 0 ? videoItems[actOrderIdx] : undefined);

      if (matchedVideo && matchedVideo.naturalDurationSec > 0.2) {
        const actShots = shots.filter((s) => s.actIndex === shot.actIndex);
        const actScriptSum = Math.max(1, actShots.reduce((a, b) => a + b.durationSec, 0));
        sourceVideoSliceSec = (matchedVideo.naturalDurationSec * shot.durationSec) / actScriptSum;
        offsetInFileSec = videoInternalOffsets[matchedVideo.id] || 0;
        videoInternalOffsets[matchedVideo.id] = offsetInFileSec + sourceVideoSliceSec;
      }
    } else {
      // single_full 整条长视频模式
      matchedVideo = videoItems[0];
      if (matchedVideo && matchedVideo.naturalDurationSec > 0.2) {
        sourceVideoSliceSec = (matchedVideo.naturalDurationSec * shot.durationSec) / totalScriptSec;
        offsetInFileSec = videoInternalOffsets[matchedVideo.id] || 0;
        videoInternalOffsets[matchedVideo.id] = offsetInFileSec + sourceVideoSliceSec;
      }
    }

    // 3. 计算最终生效时长与播放变速倍率
    let effectiveDurationSec = shot.durationSec;
    let playbackRate = 1.0;

    if (autoSpeedAlign) {
      effectiveDurationSec = desiredAudioSec;

      if (matchedVideo && sourceVideoSliceSec > 0.2) {
        const rawRate = sourceVideoSliceSec / desiredAudioSec;
        if (isSharedExtendedTakeMember) {
          // 15s~25s+ 连续 Extend 长镜头组：全组各分镜共享恒定连续速率与严丝合缝的连续时间轴切片（绝不在接续点跳速或裁头去尾！）
          if (rawRate >= 1.0) {
            playbackRate = Math.round(Math.min(1.38, rawRate) * 100) / 100;
          } else {
            const prevPlan = i > 0 ? plans[i - 1] : undefined;
            const prevUsesDissolve = Boolean(
              prevPlan &&
                prevPlan.videoItemId !== matchedVideo.id &&
                (prevPlan.transitionToNext === 'dissolve' ||
                  (!prevPlan.transitionToNext && prevPlan.actIndex === shot.actIndex))
            );
            const dissolveLeadPad = prevUsesDissolve ? 0.40 : 0;
            const safeNoLoopRate =
              sourceVideoSliceSec / (desiredAudioSec + dissolveLeadPad + 0.24);
            playbackRate = Math.max(
              0.32,
              Math.min(0.99, Math.floor(Math.min(rawRate, safeNoLoopRate) * 100) / 100)
            );
          }
          // 依据统一取整后的 playbackRate 精确锁死连续偏移，确保下一段 EXTEND_10S 从上一镜尾帧 0 误差顺接
          if (parentTake) {
            const posInTake = parentTake.memberShotIndices.indexOf(i);
            if (posInTake > 0) {
              const prevInTakePlan = plans[i - 1];
              if (prevInTakePlan && prevInTakePlan.videoItemId === matchedVideo.id) {
                offsetInFileSec =
                  prevInTakePlan.videoOffsetInFileSec +
                  prevInTakePlan.effectiveDurationSec * prevInTakePlan.playbackRate;
              }
            } else {
              offsetInFileSec = 0;
            }
          }
        } else if (topology === 'per_shot' && rawRate > 1.0) {
          // v7.0「四档变速纪实流速 + 分档动作弧精准取景」引擎：
          if (shot.rhythmGear === 'rapid_impact') {
            const MAX_RAPID_IMPACT_RATE = 1.24;
            playbackRate = Math.round(Math.min(MAX_RAPID_IMPACT_RATE, rawRate) * 100) / 100;
            const coveredSourceSec = desiredAudioSec * playbackRate;
            const excessSourceSec = Math.max(0, sourceVideoSliceSec - coveredSourceSec);
            if (excessSourceSec > 0.8) {
              offsetInFileSec = Math.round(Math.min(0.45, Math.max(0.30, excessSourceSec * 0.05)) * 1000) / 1000;
            }
          } else {
            const MAX_DOC_NATURAL_RATE = 1.42;
            playbackRate = Math.round(Math.min(MAX_DOC_NATURAL_RATE, rawRate) * 100) / 100;
            const coveredSourceSec = desiredAudioSec * playbackRate;
            const excessSourceSec = Math.max(0, sourceVideoSliceSec - coveredSourceSec);
            if (excessSourceSec > 1.2) {
              offsetInFileSec = Math.round(Math.min(1.1, excessSourceSec * 0.26) * 1000) / 1000;
            }
          }
        } else if (rawRate >= 1.0) {
          playbackRate = Math.round(Math.min(1.35, rawRate) * 100) / 100;
        } else if (sourceVideoSliceSec >= 1.8) {
          // v7.3 零重播单程丝滑慢放引擎：
          // 当原片（如 Google Flow 原生 8.0s 片段）配入 9.4s~14.6s 长解说槽位时，彻底解除旧版 0.88x 硬下限截断，
          // 自动预留同章光学叠化前导帧余量，计算精确单程不循环慢放倍率（配合 FFmpeg 时域插帧以 24fps 一次丝滑走完，绝不跳回 0.00s 重播第二次！）
          const prevPlan = i > 0 ? plans[i - 1] : undefined;
          const prevUsesDissolve = Boolean(
            prevPlan &&
              (prevPlan.transitionToNext === 'dissolve' ||
                (!prevPlan.transitionToNext && prevPlan.actIndex === shot.actIndex))
          );
          const dissolveLeadPad = prevUsesDissolve ? 0.40 : 0;
          const safeSinglePassRate =
            sourceVideoSliceSec / (desiredAudioSec + dissolveLeadPad + 0.24);
          playbackRate = Math.max(
            0.32,
            Math.min(0.99, Math.floor(Math.min(rawRate, safeSinglePassRate) * 100) / 100)
          );
        } else {
          playbackRate = Math.round(Math.max(0.88, rawRate) * 100) / 100;
        }

        // 全局单程防耗尽护栏：无论 rawRate >= 1.0（如 8.0s 原片配 7.1s~7.9s 紧邻槽位）还是 < 1.0，
        // 均确保扣去 offsetInFileSec 与前导叠化帧后，单遍可用画面时长 >= desiredAudioSec + 0.24s，前后端 100% 零循环重播！
        if (!isSharedExtendedTakeMember && topology === 'per_shot' && sourceVideoSliceSec >= 1.8) {
          const prevPlan = i > 0 ? plans[i - 1] : undefined;
          const prevUsesDissolve = Boolean(
            prevPlan &&
              (prevPlan.transitionToNext === 'dissolve' ||
                (!prevPlan.transitionToNext && prevPlan.actIndex === shot.actIndex))
          );
          const dissolveLeadPad = prevUsesDissolve ? 0.40 : 0;
          const ffmpegTailAndDissolvePad = sourceVideoSliceSec < 11.0 ? dissolveLeadPad + 0.24 : 0;
          const availFromOffset = Math.max(0.5, sourceVideoSliceSec - offsetInFileSec);
          const maxNoExhaustRate =
            Math.floor((availFromOffset / (desiredAudioSec + ffmpegTailAndDissolvePad)) * 100) / 100;
          if (playbackRate > maxNoExhaustRate) {
            playbackRate = Math.max(0.32, maxNoExhaustRate);
          }
        }
      }
    } else {
      // 不开启自动变速时，若已导入视频则按源视频原始切片时长 1.0x 原速播放
      effectiveDurationSec = matchedVideo
        ? Math.max(1.0, Math.round(sourceVideoSliceSec * 100) / 100)
        : shot.durationSec;
      playbackRate = 1.0;
    }

    const start = Math.round(timelineCursor * 1000) / 1000;
    const end = Math.round((timelineCursor + effectiveDurationSec) * 1000) / 1000;
    const effectiveTransitionToNext: ShotTransitionType | undefined = isInternalExtendSeamToNext
      ? 'cut'
      : shot.transitionToNext;

    plans.push({
      shotId: shot.id || `shot-${shot.globalIndex || i + 1}`,
      globalIndex: shot.globalIndex,
      actIndex: shot.actIndex,
      scriptDurationSec: shot.durationSec,
      narrationDurationSec: Math.round(targetAudioSec * 1000) / 1000,
      sourceVideoDurationSec: Math.round(sourceVideoSliceSec * 100) / 100,
      timelineStartSec: start,
      timelineEndSec: end,
      effectiveDurationSec: Math.round((end - start) * 1000) / 1000,
      playbackRate,
      hasRealVideo: Boolean(matchedVideo),
      videoItemId: matchedVideo?.id,
      videoOffsetInFileSec: Math.round(offsetInFileSec * 1000) / 1000,
      rhythmGear: shot.rhythmGear,
      transitionToNext: effectiveTransitionToNext,
    });

    timelineCursor = end;
  }

  return plans;
}

/**
 * 将秒数格式化为标准 SRT 时间码 HH:MM:SS,mmm
 */
export function formatSrtTimestamp(sec: number): string {
  const clamped = Math.max(0, sec);
  const totalMs = Math.round(clamped * 1000);
  const hours = Math.floor(totalMs / 3600000);
  const minutes = Math.floor((totalMs % 3600000) / 60000);
  const seconds = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;

  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)},${pad3(ms)}`;
}

/**
 * 将秒数格式化为 NLE 监视器时间码 MM:SS.ff (30fps)
 */
export function formatNleTimecode(sec: number, fps = 30): string {
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const secs = Math.floor(clamped % 60);
  const frames = Math.floor((clamped - Math.floor(clamped)) * fps);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  return `${pad2(mins)}:${pad2(secs)}:${pad2(frames)}`;
}

/**
 * 导出标准 .srt 字幕文件内容
 */
export function generateSrtContent(cues: SubtitleCue[]): string {
  return cues
    .map(
      (cue, idx) =>
        `${idx + 1}\n${formatSrtTimestamp(cue.startSec)} --> ${formatSrtTimestamp(cue.endSec)}\n${cue.text}\n`
    )
    .join('\n');
}
