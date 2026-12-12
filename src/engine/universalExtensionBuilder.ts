import { FLOW_STUDIO_VERSION } from '../version';
import { FlowProject } from '../types/studio';
import { cleanPromptForFlowInput } from './localAutopilotGenerator';
import { CustomPlatformCalibration } from './domSnapshotAnalyzer';

export type TargetVideoPlatformId =
  | 'google_flow'
  | 'jimeng'
  | 'kling'
  | 'hailuo'
  | 'vidu'
  | 'custom_web';

export interface VideoPlatformProfile {
  id: TargetVideoPlatformId;
  name: string;
  url: string;
  domainHint: string;
  supportsExtend: boolean;
  supportsReferenceImage: boolean;
  defaultInputHint: string;
  defaultSubmitHint: string;
  workflowTip: string;
}

export const UNIVERSAL_PLATFORM_PROFILES: VideoPlatformProfile[] = [
  {
    id: 'google_flow',
    name: 'Google Flow (Veo)',
    url: 'https://flow.google.com',
    domainHint: 'flow.google.com',
    supportsExtend: true,
    supportsReferenceImage: true,
    defaultInputHint: '底部「+ 您希望创作什么？」输入框',
    defaultSubmitHint: '最右侧「→」圆形发送箭头',
    workflowTip:
      `v${FLOW_STUDIO_VERSION} 以声定画全自动枢纽版：支持36+镜虚拟滚动实时唤醒防漏收 + 逐镜拉流前重签防403 + 零残留音轨自动入仓 + Win11本地FFmpeg硬件压片。`,
  },
  {
    id: 'jimeng',
    name: '即梦 AI (字节跳动)',
    url: 'https://jimeng.jianying.com',
    domainHint: 'jimeng.jianying.com',
    supportsExtend: true,
    supportsReferenceImage: true,
    defaultInputHint: '视频生成描述词输入框',
    defaultSubmitHint: '「立即生成」按钮',
    workflowTip: '支持主体参考图与尾帧续写，CDP 硬件级真键鼠直通激活富文本与发送键。',
  },
  {
    id: 'kling',
    name: '可灵 AI (Kling)',
    url: 'https://klingai.kuaishou.com',
    domainHint: 'klingai.kuaishou.com',
    supportsExtend: true,
    supportsReferenceImage: true,
    defaultInputHint: '创意描述输入框',
    defaultSubmitHint: '「生成视频」按钮',
    workflowTip: '支持多图主体参考与视频续写（每次延长约 4.5s~5s），物理运动质感扎实。',
  },
  {
    id: 'hailuo',
    name: '海螺 AI (MiniMax)',
    url: 'https://hailuoai.com',
    domainHint: 'hailuoai.com',
    supportsExtend: false,
    supportsReferenceImage: true,
    defaultInputHint: '画面描述输入框',
    defaultSubmitHint: '「生成」按钮',
    workflowTip: '适合按独立分镜批量排队投喂，主体参考一致性稳定，电影感光影突出。',
  },
  {
    id: 'vidu',
    name: 'Vidu AI',
    url: 'https://www.vidu.cn',
    domainHint: 'vidu.cn',
    supportsExtend: false,
    supportsReferenceImage: true,
    defaultInputHint: '视频创意输入框',
    defaultSubmitHint: '「创作」按钮',
    workflowTip: '原生强项为多主体参考（同框选 1~3 张主体图），锁定跨章节多角色互动外观。',
  },
  {
    id: 'custom_web',
    name: '任意其他 AI 视频网页',
    url: 'https://',
    domainHint: '任意网站 (示教录制即适配)',
    supportsExtend: false,
    supportsReferenceImage: true,
    defaultInputHint: '通过侧边栏「点选绑定 / 示教录制」任意输入框',
    defaultSubmitHint: '通过侧边栏「点选绑定」任意生成按钮',
    workflowTip: '支持点选学习、动作宏录制与一键 DOM X光快照采集，10 秒适配任意新网站。',
  },
];

/**
 * 标准 IEEE 802.3 CRC-32 计算（用于无第三方依赖生成 100% 合规的 PKZIP 压缩包）
 */
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * 纯前端打包标准 PKZIP (STORE 模式 + UTF-8 文件名标志 0x0800)
 */
export function buildStandardZipArchive(
  entries: { path: string; content: string }[]
): Uint8Array {
  const encoder = new TextEncoder();
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.path);
    const dataBytes = encoder.encode(entry.content);
    const crc = computeCrc32(dataBytes);
    const size = dataBytes.length;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0x6000, true);
    lv.setUint16(12, 0x5887, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0x6000, true);
    cv.setUint16(14, 0x5887, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    localChunks.push(localHeader, dataBytes);
    centralChunks.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralChunks.reduce((acc, c) => acc + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const chunk of localChunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  for (const chunk of centralChunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  out.set(eocd, pos);
  return out;
}

/**
 * 构建「Flow Studio 通用可视化 Chrome 侧边栏插件（Manifest V3 · v3.0 零瞎猜工程架构版）」
 * 三大彻底消灭黑盒瞎猜的工业级支柱：
 * 1. 【Chrome Debugger CDP 硬件级真实键鼠引擎 (isTrusted: true)】：
 *    使用浏览器内核级 Input.dispatchMouseEvent 与 Input.insertText，100% 等同物理鼠标点击与真实键盘输入，彻底解决侧边栏夺焦、富文本不点亮发送键、合成事件被网页忽略的顽疾！
 * 2. 【SVG 图标指纹锁定 + 提交前硬性模式防呆门禁 (Mode Hard Gate)】：
 *    锁定最右侧发送箭头（位于模式胶囊右侧 + SVG 路径签名核验），杜绝图片/视频模式切换导致按钮序号偏移误点；每次点击发送前硬性复核当前模式胶囊，绝不允许在视频模式下误发参考图提示词！
 * 3. 【示教动作宏录制器 + 一键网页 DOM X光快照遥测】：
 *    亲自在网页点一遍切图片/切视频即可录制真实点击序列原样回放；遇到任何网页改版，点一下「🔬 复制网页 DOM X光快照」即可导出完整控件坐标与属性 JSON，实现 1 次精准定型、0 瞎猜！
 */
export function buildUniversalChromeExtensionFiles(
  project: FlowProject,
  customCalibration?: CustomPlatformCalibration | null
): { path: string; content: string }[] {
  const firstPrompt = project.shots[0]?.flowPromptEn || '';
  const detectedAspect = firstPrompt.includes('9:16')
    ? '9:16'
    : firstPrompt.includes('3:4')
    ? '3:4'
    : firstPrompt.includes('1:1')
    ? '1:1'
    : '16:9';

  const defaultProjectPayload = {
    projectId: project.projectId,
    title: project.title,
    aspectRatio: detectedAspect,
    totalDurationSec: project.totalDurationSec,
    expectedAudioAssets: project.expectedAudioAssets || undefined,
    ingredients: project.ingredients.map((i, idx) => ({
      id: i.id,
      orderIndex: idx,
      name: i.name,
      promptEn: i.imagePromptEn,
      promptZh: i.notesZh,
    })),
    shots: project.shots.map((s) => ({
      globalIndex: s.globalIndex,
      actIndex: s.actIndex,
      shotIndexInAct: s.shotIndexInAct,
      flowAction: s.flowAction,
      durationSec: s.durationSec,
      actTitle: s.actTitle,
      promptEn: cleanPromptForFlowInput(s.flowPromptEn),
      promptZh: `${s.visualSummaryZh}（微距电影质感，画面纯净无文字）`,
      narrationZh: s.narrationZh,
      ingredientRefs: (s.ingredientRefs || []).slice(0, 3),
    })),
  };

  const bakedCalibrationJson = JSON.stringify(customCalibration || null);

  const manifestJson = JSON.stringify(
    {
      manifest_version: 3,
      name: `Flow Studio · Gemini操盘手×Google Flow×Win11全自动制片枢纽 (v${FLOW_STUDIO_VERSION})`,
      version: FLOW_STUDIO_VERSION,
      description:
        '打通 Gemini 聊天框一键接单、Win11 本地 FFmpeg 中枢同步、Google Flow 全自动挂图续镜、防403实时续签收片与状态双向回传闭环',
      permissions: ['sidePanel', 'activeTab', 'scripting', 'storage', 'tabs', 'debugger', 'downloads'],
      host_permissions: ['<all_urls>'],
      background: {
        service_worker: 'background.js',
      },
      side_panel: {
        default_path: 'sidepanel.html',
      },
      action: {
        default_title: `打开 Flow Studio v${FLOW_STUDIO_VERSION} 全链路自动制片与防403收片侧边栏`,
      },
      content_scripts: [
        {
          matches: ['<all_urls>'],
          js: ['content.js'],
          run_at: 'document_idle',
          all_frames: true,
        },
      ],
    },
    null,
    2
  );

  const backgroundJs = `chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((err) => console.error(err));

// ============================================================================
// Flow Studio v3.0 Background Engine:
// 1. Chrome Debugger CDP 1.3 硬件级真实键鼠引擎（100% isTrusted: true 物理级点击与 IME 输入）
// 2. MAIN 主世界直通注入与原生提交兜底桥（当网页开着 F12 占用调试器时无缝降级）
// ============================================================================
const attachedTabs = new Set();

function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

chrome.debugger.onDetach.addListener((source) => {
  if (source && source.tabId) {
    attachedTabs.delete(source.tabId);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  attachedTabs.delete(tabId);
});

function sendCdp(tabId, method, params = {}) {
  return new Promise((resolve, reject) => {
    chrome.debugger.sendCommand({ tabId }, method, params, (result) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message || 'CDP command failed'));
      } else {
        resolve(result || {});
      }
    });
  });
}

async function maybeActivateTabInOwnWindow(tabId) {
  try {
    const t = await chrome.tabs.get(tabId);
    if (t && !t.active) {
      await chrome.tabs.update(tabId, { active: true });
      await wait(120);
    }
  } catch (_e) {}
}

async function ensureCdpAttached(tabId) {
  await maybeActivateTabInOwnWindow(tabId);
  try {
    await sendCdp(tabId, 'Runtime.evaluate', { expression: '1', returnByValue: true });
    attachedTabs.add(tabId);
    return { ok: true, alreadyAttached: true, newlyAttached: false };
  } catch (_probeErr) {
    attachedTabs.delete(tabId);
  }
  return new Promise((resolve) => {
    chrome.debugger.attach({ tabId }, '1.3', async () => {
      if (chrome.runtime.lastError) {
        const msg = chrome.runtime.lastError.message || '';
        const isDevtools = /another debugger|already attached/i.test(msg);
        resolve({
          ok: false,
          reason: isDevtools ? 'devtools_open' : 'attach_failed',
          error: msg
        });
        return;
      }
      attachedTabs.add(tabId);
      try {
        await sendCdp(tabId, 'Page.bringToFront', {});
      } catch (_e) {}
      // v7.4.2 视口定锚铁律：首次挂载 chrome.debugger 时浏览器顶部会弹出 ~40px 调试提示横幅并压缩 WebContents 视口高度，
      // 必须先等待 240ms 让顶部横幅与底部 fixed 输入栏（设置触发器/+/发送键）重排彻底稳定，再允许 content.js 测量坐标！
      await wait(240);
      resolve({ ok: true, alreadyAttached: false, newlyAttached: true });
    });
  });
}

async function detachCdpIfAttached(tabId) {
  if (!tabId || !attachedTabs.has(tabId)) return { ok: true };
  return new Promise((resolve) => {
    chrome.debugger.detach({ tabId }, () => {
      attachedTabs.delete(tabId);
      resolve({ ok: true });
    });
  });
}

let lastCdpCursorPos = { x: 420, y: 520 };

async function cdpHardwareClick(tabId, x, y, clickCount = 1, button = 'left') {
  // v6.4 拟人微偏移与双段渐进轨迹：避免 20 镜连续点击恒定单一整数像素触发 BotGuard 机械行为特征
  const jitterX = Math.floor(Math.random() * 5) - 2; // -2..+2 px 安全区内微抖动
  const jitterY = Math.floor(Math.random() * 5) - 2;
  const rx = Math.max(4, Math.round((Number(x) || 0) + jitterX));
  const ry = Math.max(4, Math.round((Number(y) || 0) + jitterY));
  const totalClicks = clickCount === 2 ? 2 : 1;
  const btnName = button === 'right' ? 'right' : 'left';
  const btnMask = btnName === 'right' ? 2 : 1;

  const midX = Math.round(lastCdpCursorPos.x + (rx - lastCdpCursorPos.x) * (0.52 + Math.random() * 0.16));
  const midY = Math.round(lastCdpCursorPos.y + (ry - lastCdpCursorPos.y) * (0.48 + Math.random() * 0.18));
  await sendCdp(tabId, 'Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: midX,
    y: midY,
    button: 'none',
    buttons: 0
  });
  await wait(16 + Math.floor(Math.random() * 18));
  await sendCdp(tabId, 'Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: rx,
    y: ry,
    button: 'none',
    buttons: 0
  });
  lastCdpCursorPos = { x: rx, y: ry };
  await wait(24 + Math.floor(Math.random() * 26));

  for (let c = 1; c <= totalClicks; c++) {
    await sendCdp(tabId, 'Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: rx,
      y: ry,
      button: btnName,
      buttons: btnMask,
      clickCount: c
    });
    await wait(36 + Math.floor(Math.random() * 34));
    await sendCdp(tabId, 'Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: rx,
      y: ry,
      button: btnName,
      buttons: 0,
      clickCount: c
    });
    if (c < totalClicks) await wait(45 + Math.floor(Math.random() * 25));
  }
}

async function cdpSelectAllAndClear(tabId) {
  // v6.4 纯内核级 Ctrl+A + Backspace 清空，0 次 world:'MAIN' 脚本注入，彻底避开页面主世界反篡改探针
  await sendCdp(tabId, 'Input.dispatchKeyEvent', {
    type: 'rawKeyDown',
    modifiers: 2,
    key: 'a',
    code: 'KeyA',
    windowsVirtualKeyCode: 65,
    nativeVirtualKeyCode: 65
  });
  await wait(22);
  await sendCdp(tabId, 'Input.dispatchKeyEvent', {
    type: 'keyUp',
    modifiers: 2,
    key: 'a',
    code: 'KeyA',
    windowsVirtualKeyCode: 65,
    nativeVirtualKeyCode: 65
  });
  await wait(28);
  await cdpHardwareKey(tabId, 'Backspace');
}

async function cdpHardwareKey(tabId, keyName) {
  const map = {
    Enter: { key: 'Enter', code: 'Enter', vk: 13, text: '\\r' },
    Escape: { key: 'Escape', code: 'Escape', vk: 27, text: '' },
    Backspace: { key: 'Backspace', code: 'Backspace', vk: 8, text: '' }
  };
  const k = map[keyName] || map.Enter;
  await sendCdp(tabId, 'Input.dispatchKeyEvent', {
    type: k.text ? 'rawKeyDown' : 'keyDown',
    key: k.key,
    code: k.code,
    windowsVirtualKeyCode: k.vk,
    nativeVirtualKeyCode: k.vk
  });
  if (k.text) {
    await sendCdp(tabId, 'Input.dispatchKeyEvent', {
      type: 'char',
      key: k.key,
      code: k.code,
      text: k.text,
      unmodifiedText: k.text,
      windowsVirtualKeyCode: k.vk,
      nativeVirtualKeyCode: k.vk
    });
  }
  await wait(25);
  await sendCdp(tabId, 'Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: k.key,
    code: k.code,
    windowsVirtualKeyCode: k.vk,
    nativeVirtualKeyCode: k.vk
  });
}

async function selectAllInFocusedEditorMainWorld(tabId) {
  try {
    const res = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: () => {
        const findMarkedDeep = (attr, root = document) => {
          const direct = root.querySelector ? root.querySelector('[' + attr + '="1"]') : null;
          if (direct) return direct;
          const all = root.querySelectorAll ? root.querySelectorAll('*') : [];
          for (let i = 0; i < all.length; i++) {
            if (all[i].shadowRoot) {
              const hit = findMarkedDeep(attr, all[i].shadowRoot);
              if (hit) return hit;
            }
          }
          return null;
        };
        const el = findMarkedDeep('data-flowstudio-active-input') || document.activeElement;
        if (!el) return { hasExistingText: false };
        if (el.focus) el.focus();
        if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
          const len = String(el.value || '').length;
          if (len > 0 && el.select) el.select();
          return { hasExistingText: len > 0 };
        }
        const ce = el.closest('[contenteditable="true"], [contenteditable="plaintext-only"], [contenteditable=""], [role="textbox"]') || el;
        if (ce.focus) ce.focus();
        const existing = String(ce.innerText || ce.textContent || '').trim();
        const sel = window.getSelection();
        const range = document.createRange();
        if (existing.length > 0) {
          range.selectNodeContents(ce);
          sel.removeAllRanges();
          sel.addRange(range);
          return { hasExistingText: true };
        } else {
          const leaf = ce.querySelector('p, [data-slate-node="text"], [data-lexical-text="true"], span') || ce;
          range.selectNodeContents(leaf);
          range.collapse(false);
          sel.removeAllRanges();
          sel.addRange(range);
          return { hasExistingText: false };
        }
      }
    });
    return (res && res[0] && res[0].result) || { hasExistingText: false };
  } catch (_e) {
    return { hasExistingText: false };
  }
}

async function mainWorldInjectFallback(tabId, text) {
  const res = await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    args: [String(text || '')],
    func: async (val) => {
      const pause = (ms) => new Promise((r) => setTimeout(r, ms));
      const findMarkedDeep = (attr, root = document) => {
        const direct = root.querySelector ? root.querySelector('[' + attr + '="1"]') : null;
        if (direct) return direct;
        const all = root.querySelectorAll ? root.querySelectorAll('*') : [];
        for (let i = 0; i < all.length; i++) {
          if (all[i].shadowRoot) {
            const hit = findMarkedDeep(attr, all[i].shadowRoot);
            if (hit) return hit;
          }
        }
        return null;
      };
      const el = findMarkedDeep('data-flowstudio-active-input');
      if (!el) return { ok: false, reason: 'no_marked_input' };
      try { if (typeof el.click === 'function') el.click(); } catch (_e) {}
      if (el.focus) el.focus();
      await pause(25);

      const prefix = val.trim().slice(0, Math.min(14, val.trim().length));
      const readVal = (n) => (n.tagName === 'TEXTAREA' || n.tagName === 'INPUT') ? String(n.value || '') : String(n.innerText || n.textContent || '');

      if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
        try { el.select(); document.execCommand('insertText', false, val); } catch (_e) {}
        await pause(25);
        if (el.value !== val) {
          const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
          if (el._valueTracker && typeof el._valueTracker.setValue === 'function') {
            try { el._valueTracker.setValue(''); } catch (_e) {}
          }
          if (setter) setter.call(el, val);
          else el.value = val;
          el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, composed: true, inputType: 'insertText', data: val }));
          el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: val }));
          el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
        }
        return { ok: true, method: 'main_form_control' };
      }

      const ce = el.closest('[contenteditable="true"], [contenteditable="plaintext-only"], [contenteditable=""], [role="textbox"]') || el;
      if (ce.focus) ce.focus();
      try {
        const sel = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(ce);
        sel.removeAllRanges();
        sel.addRange(range);
        document.execCommand('insertText', false, val);
      } catch (_e) {}
      await pause(45);
      if (readVal(ce).includes(prefix)) return { ok: true, method: 'main_execCommand' };

      try {
        const dt = new DataTransfer();
        dt.setData('text/plain', val);
        const pev = new ClipboardEvent('paste', { bubbles: true, cancelable: true, composed: true, clipboardData: dt });
        ce.dispatchEvent(pev);
        await pause(50);
        if (pev.defaultPrevented || readVal(ce).includes(prefix)) return { ok: true, method: 'main_paste' };
      } catch (_e) {}

      const leaf = ce.querySelector('p') || ce;
      leaf.textContent = val;
      ce.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: val }));
      return { ok: true, method: 'main_leafFallback' };
    }
  });
  return (res && res[0] && res[0].result) || { ok: false };
}

// ============================================================================
// Flow Studio v4.1 Cross-Tab Auto-Harvest & Studio Workbench Streaming Bridge
// 支持短效签名URL实时续签防403、跨域无Cookie优先拉流、逐幕即时落盘断点续收与 2MB 分片直传
// ============================================================================
let lastKnownStudioTarget = null; // { tabId, frameId, url, title, seenAt }
let harvestJobRunning = false;

function uint8ToB64(bytes) {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    const sub = bytes.subarray(i, Math.min(bytes.length, i + step));
    binary += String.fromCharCode.apply(null, sub);
  }
  return btoa(binary);
}

function sanitizeSeg(txt) {
  return String(txt || 'Clip')
    .replace(/[\\\\/:*?"<>|\\s]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28) || 'Clip';
}

function normalizeFpBg(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim().split('#')[0];
  if (!trimmed || trimmed.startsWith('data:image/svg')) return '';
  if (trimmed.startsWith('blob:')) return trimmed;
  try {
    const u = new URL(trimmed, 'https://flow.google.com');
    return u.origin + u.pathname.replace(/=[a-zA-Z0-9_-]+$/, '');
  } catch (_e) {
    return trimmed.split('?')[0].replace(/=[a-zA-Z0-9_-]+$/, '');
  }
}

function planChronologicalClipsForStudio(rawClips, proj, learnedShotAssetUrls, reachedCanvasBottom) {
  const byClean = new Map();
  (Array.isArray(rawClips) ? rawClips : []).forEach((c) => {
    const k = String(c.cleanUrl || c.url || c.clipId || '').trim();
    if (!k) return;
    const prev = byClean.get(k);
    if (!prev || (c.durationSec || 0) > (prev.durationSec || 0)) {
      byClean.set(k, c);
    }
  });
  const deduped = Array.from(byClean.values());
  // v6.3 动态同行容差聚类 (<=56px 归为同行，同行按 visualLeft 升序)，彻底根治 Math.round(top/84) 边界取整把同行卡片拆成两行的顺序翻转 Bug
  const byTopAsc = deduped.slice().sort((a, b) => {
    const td = (a.visualTop || 0) - (b.visualTop || 0);
    return td !== 0 ? td : ((a.visualLeft || 0) - (b.visualLeft || 0));
  });
  const clusteredRows = [];
  let curRow = [];
  let anchorTop = 0;
  for (let rIdx = 0; rIdx < byTopAsc.length; rIdx++) {
    const item = byTopAsc[rIdx];
    const tVal = item.visualTop || 0;
    if (curRow.length === 0) {
      curRow = [item];
      anchorTop = tVal;
    } else if (Math.abs(tVal - anchorTop) <= 56) {
      curRow.push(item);
    } else {
      curRow.sort((a, b) => (a.visualLeft || 0) - (b.visualLeft || 0));
      clusteredRows.push(curRow);
      curRow = [item];
      anchorTop = tVal;
    }
  }
  if (curRow.length > 0) {
    curRow.sort((a, b) => (a.visualLeft || 0) - (b.visualLeft || 0));
    clusteredRows.push(curRow);
  }
  const newestFirst = clusteredRows.flat();
  const chronological = newestFirst.reverse();
  const shots = (proj && Array.isArray(proj.shots)) ? proj.shots : [];
  const actSet = new Set();
  shots.forEach((s) => { if (typeof s.actIndex === 'number') actSet.add(s.actIndex); });
  const uniqueActs = Array.from(actSet).sort((a, b) => a - b);
  if (uniqueActs.length === 0) uniqueActs.push(1);
  const actCount = uniqueActs.length;
  const shotCount = Math.max(1, shots.length);

  if (chronological.length === 1) {
    const only = chronological[0];
    return {
      topology: 'single_full',
      selectedClips: [{
        ...only,
        chronologicalIndex: 0,
        assignedTargetId: 'full',
        suggestedFileName: sanitizeSeg((proj && proj.title) || 'FlowStudio') + '_FullMaster.mp4'
      }]
    };
  }

  const isAllIndependentShots = shots.length > 1 && !shots.some((s) => s.flowAction === 'EXTEND_10S');
  const flowTakes = [];
  for (let i = 0; i < shots.length; i++) {
    const sh = shots[i] || {};
    const isExt = i > 0 && sh.flowAction === 'EXTEND_10S';
    if (!isExt || flowTakes.length === 0) {
      flowTakes.push({
        takeIndex: flowTakes.length,
        leadShot: sh,
        leadShotIndex: i,
        lastShot: sh,
        lastShotIndex: i,
        memberShots: [sh],
        memberShotIndices: [i],
        isExtendedTake: false,
        plannedTotalSec: Math.max(1, Number(sh.durationSec) || 8)
      });
    } else {
      const curT = flowTakes[flowTakes.length - 1];
      curT.lastShot = sh;
      curT.lastShotIndex = i;
      curT.memberShots.push(sh);
      curT.memberShotIndices.push(i);
      curT.isExtendedTake = true;
      curT.plannedTotalSec += Math.max(1, Number(sh.durationSec) || 8);
    }
  }
  const isHybridTakeMode = !isAllIndependentShots && flowTakes.length > actCount;

  if (isHybridTakeMode && chronological.length > 1) {
    const fpMap = learnedShotAssetUrls || {};
    const getShotFpBg = (sObj, sZeroIdx) => normalizeFpBg(fpMap[sObj.id] || fpMap['shot_' + sZeroIdx] || fpMap[String(sObj.globalIndex)] || '');
    const matchesFpBg = (c, normFp) => {
      if (!normFp) return false;
      return normalizeFpBg(c.tileImgNorm) === normFp || normalizeFpBg(c.cleanUrl || c.url) === normFp;
    };
    const obsoleteMidIdx = new Set();
    flowTakes.forEach((tk) => {
      if (!tk.isExtendedTake) return;
      const lastFp = getShotFpBg(tk.lastShot, tk.lastShotIndex);
      const hasFinal = lastFp ? chronological.some((c) => matchesFpBg(c, lastFp) && (c.durationSec || 0) >= 11.0) : false;
      for (let m = 0; m < tk.memberShots.length - 1; m++) {
        const midFp = getShotFpBg(tk.memberShots[m], tk.memberShotIndices[m]);
        if (!midFp || midFp === lastFp) continue;
        chronological.forEach((c, cIdx) => {
          if (matchesFpBg(c, midFp) && (hasFinal || (c.durationSec || 0) < 11.5)) obsoleteMidIdx.add(cIdx);
        });
      }
    });
    const cleanPool = chronological.filter((_, idx) => !obsoleteMidIdx.has(idx));
    const assignedByTake = new Map();
    const usedPoolIdx = new Set();
    for (let tIdx = 0; tIdx < flowTakes.length; tIdx++) {
      const tk = flowTakes[tIdx];
      let bestIdx = -1;
      let bestScore = -1e9;
      for (let m = tk.memberShots.length - 1; m >= 0; m--) {
        const normFp = getShotFpBg(tk.memberShots[m], tk.memberShotIndices[m]);
        if (!normFp) continue;
        const isFinal = m === tk.memberShots.length - 1;
        cleanPool.forEach((c, pIdx) => {
          if (usedPoolIdx.has(pIdx) || !matchesFpBg(c, normFp)) return;
          const sc = (isFinal ? 1000 : 400) + (c.durationSec || 0) * 10 + pIdx * 0.01;
          if (sc > bestScore) { bestScore = sc; bestIdx = pIdx; }
        });
        if (bestIdx >= 0 && isFinal) break;
      }
      if (bestIdx >= 0) {
        usedPoolIdx.add(bestIdx);
        assignedByTake.set(tIdx, cleanPool[bestIdx]);
      }
    }
    const remPool = cleanPool.filter((_, pIdx) => !usedPoolIdx.has(pIdx));
    const freeTakes = [];
    for (let tIdx = 0; tIdx < flowTakes.length; tIdx++) {
      if (!assignedByTake.has(tIdx)) freeTakes.push(tIdx);
    }
    if (remPool.length > 0 && freeTakes.length > 0) {
      if (remPool.length <= freeTakes.length) {
        const alignTail = (reachedCanvasBottom === false) && (remPool.length < freeTakes.length);
        const slots = alignTail ? freeTakes.slice(freeTakes.length - remPool.length) : freeTakes.slice(0, remPool.length);
        for (let k = 0; k < slots.length && k < remPool.length; k++) assignedByTake.set(slots[k], remPool[k]);
      } else {
        const K = freeTakes.length;
        const M = remPool.length;
        const dp = Array.from({ length: K }, () => new Array(M).fill(-1e9));
        const prevC = Array.from({ length: K }, () => new Array(M).fill(-1));
        const scoreP = (tk, cIdx) => {
          const dur = remPool[cIdx].durationSec || 8;
          const nextDur = cIdx + 1 < M ? (remPool[cIdx + 1].durationSec || 0) : 0;
          const ladderPen = nextDur >= dur + 3.5 ? -14 : 4;
          return tk.isExtendedTake
            ? (dur >= 11.5 ? (42 - Math.abs(dur - tk.plannedTotalSec) * 0.8 + ladderPen + cIdx * 0.01) : (-25 + ladderPen))
            : (dur <= 11.5 ? (26 - Math.abs(dur - 8) * 0.5 + ladderPen + cIdx * 0.01) : -18);
        };
        for (let m = 0; m <= M - K; m++) dp[0][m] = scoreP(flowTakes[freeTakes[0]], m);
        for (let k = 1; k < K; k++) {
          let bestV = -1e9, bestI = -1;
          for (let m = k; m <= M - (K - k); m++) {
            if (dp[k - 1][m - 1] > bestV) { bestV = dp[k - 1][m - 1]; bestI = m - 1; }
            dp[k][m] = bestV + scoreP(flowTakes[freeTakes[k]], m);
            prevC[k][m] = bestI;
          }
        }
        let bestM = K - 1;
        for (let m = K - 1; m < M; m++) if (dp[K - 1][m] > dp[K - 1][bestM]) bestM = m;
        const chosen = new Array(K);
        let curM = bestM;
        for (let k = K - 1; k >= 0; k--) { chosen[k] = curM; curM = prevC[k][curM]; }
        for (let k = 0; k < K; k++) assignedByTake.set(freeTakes[k], remPool[chosen[k]]);
      }
    }
    return {
      topology: 'per_shot',
      selectedClips: Array.from(assignedByTake.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([tIdx, clip]) => {
          const tk = flowTakes[tIdx];
          const lead = tk.leadShot || {};
          const sPad = String(lead.globalIndex || (tk.leadShotIndex + 1)).padStart(2, '0');
          const ePad = String((tk.lastShot && tk.lastShot.globalIndex) || (tk.lastShotIndex + 1)).padStart(2, '0');
          const pfx = tk.isExtendedTake ? ('Take_' + sPad + '_to_' + ePad) : ('Shot_' + sPad);
          return {
            ...clip,
            chronologicalIndex: tIdx,
            assignedTargetId: lead.id || ('shot-' + (tk.leadShotIndex + 1)),
            suggestedFileName: pfx + '_' + sanitizeSeg(lead.actTitle || 'Clip') + '.mp4'
          };
        })
    };
  }

  if ((chronological.length >= shotCount && shotCount > actCount) || (isAllIndependentShots && chronological.length > 1)) {
    const fpMap = learnedShotAssetUrls || {};
    const activeFpSet = new Set(Object.values(fpMap).map((u) => normalizeFpBg(u)).filter(Boolean));
    const hasKnownFp = (c) => {
      if (activeFpSet.size === 0) return false;
      const ci = normalizeFpBg(c.tileImgNorm);
      const cv = normalizeFpBg(c.cleanUrl || c.url);
      return Boolean((ci && activeFpSet.has(ci)) || (cv && activeFpSet.has(cv)));
    };
    const keepCount = Math.min(shotCount, chronological.length);
    const pool = chronological
      .map((clip, idx) => ({ clip, idx, hasFp: hasKnownFp(clip) }))
      .sort((a, b) => {
        if (a.hasFp !== b.hasFp) return a.hasFp ? -1 : 1;
        const d = (b.clip.durationSec || 0) - (a.clip.durationSec || 0);
        return Math.abs(d) >= 1.5 ? d : (b.idx - a.idx);
      })
      .slice(0, keepCount)
      .sort((a, b) => a.idx - b.idx)
      .map((e) => e.clip);

    const assignedByShot = new Map();
    const usedClipIdx = new Set();
    for (let sIdx = 0; sIdx < shots.length; sIdx++) {
      const s = shots[sIdx] || {};
      const rawFp = fpMap[s.id] || fpMap['shot_' + sIdx] || fpMap[String(s.globalIndex)] || '';
      const normFp = normalizeFpBg(rawFp);
      if (!normFp) continue;
      const hitIdx = pool.findIndex((c, cIdx) => {
        if (usedClipIdx.has(cIdx)) return false;
        return normalizeFpBg(c.tileImgNorm) === normFp || normalizeFpBg(c.cleanUrl || c.url) === normFp;
      });
      if (hitIdx >= 0) {
        usedClipIdx.add(hitIdx);
        assignedByShot.set(sIdx, pool[hitIdx]);
      }
    }
    const remClips = pool.filter((_, cIdx) => !usedClipIdx.has(cIdx));
    const freeSlots = [];
    for (let sIdx = 0; sIdx < shots.length; sIdx++) {
      if (!assignedByShot.has(sIdx)) freeSlots.push(sIdx);
    }
    const alignNewestTail = (reachedCanvasBottom === false) && (remClips.length < freeSlots.length);
    const targetSlots = alignNewestTail
      ? freeSlots.slice(freeSlots.length - remClips.length)
      : freeSlots.slice(0, remClips.length);
    for (let k = 0; k < targetSlots.length && k < remClips.length; k++) {
      assignedByShot.set(targetSlots[k], remClips[k]);
    }
    return {
      topology: 'per_shot',
      selectedClips: Array.from(assignedByShot.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([sIdx, clip]) => {
          const s = shots[sIdx] || shots[shots.length - 1] || {};
          const pad = String(s.globalIndex || (sIdx + 1)).padStart(2, '0');
          return {
            ...clip,
            chronologicalIndex: sIdx,
            assignedTargetId: s.id || ('shot-' + (sIdx + 1)),
            suggestedFileName: 'Shot_' + pad + '_' + sanitizeSeg(s.actTitle || 'Clip') + '.mp4'
          };
        })
    };
  }

  let kept = chronological.map((clip, idx) => ({ clip, idx }));
  if (kept.length > actCount) {
    kept = kept
      .slice()
      .sort((a, b) => {
        const d = (b.clip.durationSec || 0) - (a.clip.durationSec || 0);
        return Math.abs(d) >= 1.5 ? d : (b.idx - a.idx);
      })
      .slice(0, actCount)
      .sort((a, b) => a.idx - b.idx);
  }
  return {
    topology: 'per_act',
    selectedClips: kept.map((entry, outIdx) => {
      const actNum = uniqueActs[outIdx] !== undefined ? uniqueActs[outIdx] : (outIdx + 1);
      const actShot = shots.find((s) => s.actIndex === actNum) || {};
      const pad = String(actNum).padStart(2, '0');
      return {
        ...entry.clip,
        chronologicalIndex: outIdx,
        assignedTargetId: 'act-' + actNum,
        suggestedFileName: 'Act_' + pad + '_' + sanitizeSeg(actShot.actTitle || ('Act_' + pad)) + '.mp4'
      };
    })
  };
}

function withHardTimeout(promise, ms, fallbackVal) {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallbackVal);
      }
    }, ms);
    Promise.resolve(promise)
      .then((val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallbackVal);
        }
      });
  });
}

function sendMsgToTabFrame(tabId, frameId, payload, timeoutMs) {
  const limit = typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : 120000;
  return withHardTimeout(
    new Promise((resolve) => {
      const opts = typeof frameId === 'number' ? { frameId } : undefined;
      try {
        chrome.tabs.sendMessage(tabId, payload, opts, (res) => {
          if (chrome.runtime.lastError) resolve(null);
          else resolve(res || null);
        });
      } catch (_e) {
        resolve(null);
      }
    }),
    limit,
    null
  );
}

async function findOrPrepareFlowStudioWorkbench(preferredTarget, scanOpts) {
  const fastOnly = Boolean(scanOpts && scanOpts.fastLocalOnly);
  if (preferredTarget && preferredTarget.tabId) {
    try {
      await withHardTimeout(
        chrome.scripting.executeScript({
          target: { tabId: preferredTarget.tabId, frameIds: [preferredTarget.frameId || 0] },
          files: ['content.js']
        }),
        1200,
        null
      );
    } catch (_e) {}
    const ping = await sendMsgToTabFrame(preferredTarget.tabId, preferredTarget.frameId || 0, { type: 'FLOW_STUDIO_PING' }, 1200);
    if (ping && ping.isFlowStudioWorkbench) {
      lastKnownStudioTarget = { tabId: preferredTarget.tabId, frameId: preferredTarget.frameId || 0, seenAt: Date.now() };
      return lastKnownStudioTarget;
    }
  }

  if (lastKnownStudioTarget && lastKnownStudioTarget.tabId) {
    const ping = await sendMsgToTabFrame(lastKnownStudioTarget.tabId, lastKnownStudioTarget.frameId || 0, { type: 'FLOW_STUDIO_PING' }, 1000);
    if (ping && ping.isFlowStudioWorkbench) return lastKnownStudioTarget;
  }

  const allTabs = await chrome.tabs.query({});
  const scoreTab = (t) => {
    const u = (t.url || '') + ' ' + (t.title || '');
    if (/127\\.0\\.0\\.1:3000|localhost:3000/i.test(u)) return 30;
    if (/Flow Studio|run\\.app/i.test(u)) return 20;
    if (/aistudio\\.google/i.test(u)) return 10;
    return 0;
  };
  const candidateTabs = allTabs
    .filter((t) => (
      t.id &&
      t.url &&
      /^https?:\\/\\//i.test(t.url) &&
      !/(flow\\.google\\.com|labs\\.google|gemini\\.google\\.com)/i.test(t.url) &&
      (!fastOnly || scoreTab(t) >= 20)
    ))
    .sort((a, b) => {
      const sd = scoreTab(b) - scoreTab(a);
      if (sd !== 0) return sd;
      return (a.discarded ? 1 : 0) - (b.discarded ? 1 : 0);
    })
    .slice(0, fastOnly ? 4 : 8);

  for (const t of candidateTabs) {
    if (!fastOnly && scoreTab(t) === 0) continue;
    if (t.discarded && !fastOnly && scoreTab(t) >= 20) {
      try {
        await chrome.tabs.reload(t.id);
        await wait(2200);
      } catch (_e) {
        continue;
      }
    } else if (t.discarded) {
      continue;
    }
    const isAiStudioHost = /aistudio\\.google/i.test(t.url || '');
    try {
      const probeResults = await withHardTimeout(
        chrome.scripting.executeScript({
          target: isAiStudioHost ? { tabId: t.id, allFrames: true } : { tabId: t.id, frameIds: [0] },
          func: () => Boolean(
            document.querySelector('meta[name="flow-studio-workbench"]') ||
            document.getElementById('studio-top')
          )
        }),
        1500,
        null
      );
      const hit = (probeResults || []).find((r) => r && r.result === true);
      if (hit) {
        const fId = typeof hit.frameId === 'number' ? hit.frameId : 0;
        try {
          await withHardTimeout(
            chrome.scripting.executeScript({
              target: { tabId: t.id, frameIds: [fId] },
              files: ['content.js']
            }),
            1200,
            null
          );
        } catch (_e) {}
        await wait(120);
        lastKnownStudioTarget = { tabId: t.id, frameId: fId, url: t.url, title: t.title, seenAt: Date.now() };
        return lastKnownStudioTarget;
      }
    } catch (_e) {
      // ignore restricted tabs
    }
  }

  // v6.3 若工作台标签页被关闭或尚未打开，自动优先探测本地 Win11 中枢 (127.0.0.1:3000) 或最近保存 URL 并在后台自动唤醒！
  const saved = await new Promise((r) => chrome.storage.local.get(['lastStudioWorkbenchUrlV40'], (res) => r(res && res.lastStudioWorkbenchUrlV40)));
  const reopenCandidates = [];
  if (!fastOnly) {
    try {
      const hubProbe = await withHardTimeout(fetch('http://127.0.0.1:3000/api/hub/status', { cache: 'no-store' }), 1200, null);
      if (hubProbe && hubProbe.ok) {
        reopenCandidates.push('http://127.0.0.1:3000');
      }
    } catch (_e) {}
  }
  if (saved && /^https?:\\/\\//i.test(saved) && !/aistudio\\.google\\.com/i.test(saved) && !reopenCandidates.includes(saved)) {
    reopenCandidates.push(saved);
  }
  for (const targetUrl of reopenCandidates) {
    if (fastOnly) break;
    try {
      const created = await chrome.tabs.create({ url: targetUrl, active: false });
      if (created && created.id) {
        await wait(2400);
        try {
          await chrome.scripting.executeScript({ target: { tabId: created.id, frameIds: [0] }, files: ['content.js'] });
        } catch (_e) {}
        await wait(300);
        const ping = await sendMsgToTabFrame(created.id, 0, { type: 'FLOW_STUDIO_PING' }, 2500);
        if (ping && ping.isFlowStudioWorkbench) {
          lastKnownStudioTarget = { tabId: created.id, frameId: 0, url: targetUrl, seenAt: Date.now() };
          return lastKnownStudioTarget;
        }
      }
    } catch (_e) {}
  }
  return null;
}

async function findOpenFlowGeneratorTab(preferredFlowTabId, preferredWindowId) {
  if (preferredFlowTabId) {
    try {
      const t = await chrome.tabs.get(Number(preferredFlowTabId));
      if (t && t.id) return t;
    } catch (_e) {}
  }
  const tabs = await chrome.tabs.query({});
  const flowTabs = tabs.filter((t) => t.id && t.url && /(flow\\.google\\.com|labs\\.google\\/fx\\/tools\\/flow)/i.test(t.url));
  if (preferredWindowId) {
    const sameWin = flowTabs.find((t) => t.windowId === preferredWindowId);
    if (sameWin) return sameWin;
  }
  return flowTabs[0] || null;
}

async function fetchBgVideoBlobSmart(url) {
  const isHttp = typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'));
  if (!isHttp) {
    return { ok: false, status: 0, blob: null, error: 'non_http_url' };
  }
  // Google GCS / Signed CDN URL 优先使用 omit（不携带 .google.com Cookie，彻底避免 V4 Query 签名与 Cookie 冲突导致 403）
  const modes = ['omit', 'include'];
  let lastStatus = 0;
  let lastErr = '';
  for (let m = 0; m < modes.length; m++) {
    try {
      const resp = await fetch(url, { credentials: modes[m], cache: 'no-store' });
      lastStatus = resp.status;
      if (resp.ok) {
        const blob = await resp.blob();
        if (blob && blob.size > 0) {
          return { ok: true, status: resp.status, blob, credentialMode: modes[m] };
        }
      }
    } catch (err) {
      lastErr = (err && err.message) || 'fetch_failed';
    }
  }
  return { ok: false, status: lastStatus, blob: null, error: lastErr || ('HTTP ' + lastStatus) };
}

async function orchestrateAutoHarvestToStudio(opts = {}) {
  if (harvestJobRunning) {
    return { ok: false, error: '自动收片回传任务正在执行中，请稍候...' };
  }
  harvestJobRunning = true;
  let flowTabRef = null;
  let emitStudioFn = null;
  // v6.3 MV3 Service Worker 长耗时收片防休眠心跳（防止 20+ 镜跨页传输超 30s 被浏览器挂起）
  const swKeepAliveTimer = setInterval(() => {
    try { chrome.storage.local.get(['lastStudioWorkbenchUrlV40'], () => { void chrome.runtime.lastError; }); } catch (_e) {}
  }, 15000);
  const notifyProgress = (stage, message, extra = {}) => {
    try {
      chrome.runtime.sendMessage({ type: 'HARVEST_PROGRESS_BROADCAST', stage, message, ...extra }).catch(() => {});
    } catch (_e) {}
  };

  try {
    const flowTab = await findOpenFlowGeneratorTab(opts.flowTabId);
    if (!flowTab || !flowTab.id) {
      return { ok: false, error: '未找到已打开的 Google Flow 页面，请保持 Google Flow 视频项目标签页处于打开状态' };
    }
    flowTabRef = flowTab;
    try {
      await chrome.tabs.update(flowTab.id, { active: true });
      await wait(260);
    } catch (_e) {}

    const studioTarget = await findOrPrepareFlowStudioWorkbench(opts.studioTarget || null);
    if (!studioTarget) {
      return { ok: false, error: '未检测到打开的 Flow Studio 工作台页面，请先在浏览器保持工作台标签页打开后再试' };
    }

    // 热注入最新 v4.1 content.js 到 Google Flow 顶层窗口（零刷新兼容）
    try {
      await chrome.scripting.executeScript({
        target: { tabId: flowTab.id, frameIds: [0] },
        files: ['content.js']
      });
      await wait(160);
    } catch (_e) {}

    // 读取已学习的参考图 URL 指纹，避免把 3 张参考基准图误当作视频扫描
    let knownIngUrls = Array.isArray(opts.knownIngredientUrls) ? opts.knownIngredientUrls : [];
    if (knownIngUrls.length === 0) {
      const st = await new Promise((r) => chrome.storage.local.get(['learnedIngUrlsV31'], (res) => r((res && res.learnedIngUrlsV31) || {})));
      Object.values(st).forEach((mapObj) => {
        if (mapObj && typeof mapObj === 'object') {
          Object.values(mapObj).forEach((u) => { if (typeof u === 'string' && u) knownIngUrls.push(u); });
        }
      });
    }

    const exportMode = opts.exportMode || 'both';
    const alsoDownloadMp4 = Boolean(opts.alsoDownloadMp4);
    const useCdp = opts.useCdp !== false;
    const bindings = opts.bindings || {};

    let liveStudioTarget = studioTarget;
    const emitStudio = async (eventType, data = {}) => {
      let res = await sendMsgToTabFrame(liveStudioTarget.tabId, liveStudioTarget.frameId, {
        type: 'FLOW_STUDIO_BRIDGE_EVENT',
        eventType,
        ...data
      }, 15000);
      if (!res && (eventType === 'IMPORT_START' || eventType === 'IMPORT_CLIP_DONE' || eventType === 'IMPORT_FINISH')) {
        const recovered = await findOrPrepareFlowStudioWorkbench(null);
        if (recovered && recovered.tabId) {
          liveStudioTarget = recovered;
          res = await sendMsgToTabFrame(liveStudioTarget.tabId, liveStudioTarget.frameId, {
            type: 'FLOW_STUDIO_BRIDGE_EVENT',
            eventType,
            ...data
          }, 15000);
        }
      }
      return res;
    };
    emitStudioFn = emitStudio;

    // v7.0.2 先查询工作台当前工程目标总镜数 (如 36 镜)，传入 DISCOVER_FLOW_VIDEOS 执行双向闭环核对扫描，确保 36/36 一镜不漏！
    const pingInfo = await sendMsgToTabFrame(liveStudioTarget.tabId, liveStudioTarget.frameId, { type: 'FLOW_STUDIO_PING' });
    const studioProj = (pingInfo && pingInfo.project) || null;
    let activeProj = opts.project || studioProj || null;
    // v7.4.3 若侧边栏与工作台为同一工程（或镜数一致），补齐工作台完整 shot.id 与音轨配置，杜绝 shot-1 与 dino-v2-s01 脱节！
    if (
      activeProj &&
      studioProj &&
      Array.isArray(activeProj.shots) &&
      Array.isArray(studioProj.shots) &&
      activeProj.shots.length === studioProj.shots.length &&
      (!activeProj.projectId || !studioProj.projectId || activeProj.projectId === studioProj.projectId)
    ) {
      activeProj = {
        ...studioProj,
        ...activeProj,
        expectedAudioAssets: activeProj.expectedAudioAssets || studioProj.expectedAudioAssets,
        voicePlan: activeProj.voicePlan || studioProj.voicePlan,
        bgmPlan: activeProj.bgmPlan || studioProj.bgmPlan,
        renderPlan: activeProj.renderPlan || studioProj.renderPlan,
        shots: activeProj.shots.map((s, idx) => ({
          ...(studioProj.shots[idx] || {}),
          ...s,
          id: s.id || (studioProj.shots[idx] && studioProj.shots[idx].id) || ('shot-' + (idx + 1))
        }))
      };
    }
    if (activeProj && Array.isArray(activeProj.shots)) {
      activeProj = {
        ...activeProj,
        shots: activeProj.shots.map((s, idx) => ({
          ...s,
          id: s.id || ('shot-' + (idx + 1)),
          visualSummaryZh: s.visualSummaryZh || s.promptZh || '',
          flowPromptEn: s.flowPromptEn || s.promptEn || ''
        }))
      };
    }
    const preShots = (activeProj && Array.isArray(activeProj.shots)) ? activeProj.shots : [];
    const preAllIndep = preShots.length > 1 && !preShots.some((s) => s.flowAction === 'EXTEND_10S');
    const preTakeCount = preShots.filter((s, idx) => idx === 0 || s.flowAction !== 'EXTEND_10S').length;
    const preActSet = new Set();
    preShots.forEach((s) => { if (typeof s.actIndex === 'number') preActSet.add(s.actIndex); });
    const expectedClipCount = (preAllIndep || preTakeCount > preActSet.size)
      ? preShots.length
      : (preActSet.size > 0 ? preActSet.size : preShots.length);

    const targetBadgeMsg = expectedClipCount > 0 ? ('（目标 ' + expectedClipCount + ' 条）') : '';
    notifyProgress('discovering', '正在全画布双向滚动唤醒 Google Flow 成片视频' + targetBadgeMsg + '...');
    await emitStudio('HARVEST_PROGRESS', {
      stage: 'discovering',
      message: '正在全画布双向滚动唤醒 Google Flow 全部已生成成片视频' + targetBadgeMsg + '...'
    });

    const discRes = await sendMsgToTabFrame(flowTab.id, 0, {
      type: 'DISCOVER_FLOW_VIDEOS',
      knownIngredientUrls: knownIngUrls,
      expectedClipCount,
      bindings,
      useCdp
    }, 480000);
    await detachCdpIfAttached(flowTab.id);

    if (!discRes || !discRes.ok || !Array.isArray(discRes.clips) || discRes.clips.length === 0) {
      const errMsg = (discRes && discRes.error) || '在 Google Flow 当前画布上未检出可提取的视频卡片（请确认已处于含视频的 Flow 项目页）';
      await emitStudio('IMPORT_ERROR', { error: errMsg });
      notifyProgress('error', errMsg);
      return { ok: false, error: errMsg };
    }
    const alreadyTargets = (pingInfo && Array.isArray(pingInfo.alreadyHarvestedTargets))
      ? pingInfo.alreadyHarvestedTargets
      : [];
    const sameProjectInStudio = Boolean(
      activeProj &&
      pingInfo &&
      pingInfo.harvestedProjectId &&
      pingInfo.harvestedProjectId === activeProj.projectId
    );

    let learnedShotUrls = opts.learnedShotAssetUrls || {};
    if (!opts.ignoreStoredCheckpoints && (!learnedShotUrls || Object.keys(learnedShotUrls).length === 0)) {
      const ckSt = await new Promise((r) => chrome.storage.local.get(['runCheckpointV32'], (res) => r((res && res.runCheckpointV32) || {})));
      const pKey = (activeProj && (activeProj.projectId || activeProj.title)) || '';
      // v6.9 严禁跨工程回退旧工程断点缓存，防止清空当前指纹后串入历史记录
      const pCk = (pKey && ckSt[pKey]) || null;
      if (pCk && pCk.itemRunStates) {
        Object.entries(pCk.itemRunStates).forEach(([k, v]) => {
          if (v && v.assetUrl) learnedShotUrls[k] = v.assetUrl;
        });
      }
    }
    const plan = planChronologicalClipsForStudio(discRes.clips, activeProj || { title: 'FlowStudio', shots: [] }, learnedShotUrls, discRes.reachedCanvasBottom !== false);
    const projShots = (activeProj && Array.isArray(activeProj.shots)) ? activeProj.shots : [];
    const allIndep = projShots.length > 1 && !projShots.some((s) => s.flowAction === 'EXTEND_10S');
    if (allIndep && plan.selectedClips.length < projShots.length) {
      const missCnt = projShots.length - plan.selectedClips.length;
      const warnShort = \`⚠️ 画布当前检出 \${plan.selectedClips.length}/\${projShots.length} 条有效视频（少 \${missCnt} 条，可能存在未补跑的失败卡）；已按逐镜模式为您回传现有 \${plan.selectedClips.length} 条，建议在侧边栏补跑缺失分镜后再收片以达 100% 满镜！\`;
      notifyProgress('resuming', warnShort);
      await emitStudio('HARVEST_PROGRESS', { stage: 'resuming', message: warnShort });
    }
    const allPlannedClips = plan.selectedClips;
    const alreadySet = new Set(sameProjectInStudio ? alreadyTargets : []);
    const missingOnly = allPlannedClips.filter((c) => !alreadySet.has(c.assignedTargetId));

    // 若工作台素材仓已存有部分分幕（例如前 1~5 幕已落盘，仅差第 6 幕），自动跳过已收分幕、仅补传缺漏分幕！
    const resumingExisting = Boolean(
      !opts.forceReharvestAll &&
      sameProjectInStudio &&
      missingOnly.length > 0 &&
      missingOnly.length < allPlannedClips.length
    );
    const clipsToTransfer = resumingExisting ? missingOnly : allPlannedClips;
    if (resumingExisting) {
      const resumeTip = \`⚡ 检测到工作台素材仓已保存 \${allPlannedClips.length - missingOnly.length}/\${allPlannedClips.length} 幕成片，自动断点续传剩余 \${missingOnly.length} 幕...\`;
      notifyProgress('resuming', resumeTip);
      await emitStudio('HARVEST_PROGRESS', { stage: 'resuming', message: resumeTip });
    }

    const CHUNK_BYTES = 2 * 1024 * 1024; // 2MB 安全分片，彻底规避 Chrome 64MB IPC 限制

    await emitStudio('IMPORT_START', {
      totalClips: clipsToTransfer.length,
      expectedFullTotal: allPlannedClips.length,
      resumingExisting,
      topology: plan.topology,
      exportMode,
      project: activeProj || undefined
    });

    for (let i = 0; i < clipsToTransfer.length; i++) {
      const clip = clipsToTransfer[i];
      const fullOrderNum = typeof clip.chronologicalIndex === 'number' ? (clip.chronologicalIndex + 1) : (i + 1);
      const progMsg = resumingExisting
        ? \`正在断点补传第 \${fullOrderNum}/\${allPlannedClips.length} 幕视频 (\${clip.suggestedFileName})...\`
        : \`正在跨页直传第 \${i + 1}/\${clipsToTransfer.length} 幕视频 (\${clip.suggestedFileName})...\`;
      notifyProgress('transferring', progMsg, { current: i + 1, total: clipsToTransfer.length });
      await emitStudio('HARVEST_PROGRESS', {
        stage: 'transferring',
        current: i + 1,
        total: clipsToTransfer.length,
        message: progMsg
      });

      let currentUrl = clip.url;
      let hasPreFetchedInTab = false;
      let streamedOk = false;
      let finalMime = 'video/mp4';
      let lastHttpStatus = 0;
      let harvestedRawBlob = null;

      // v7.4.3 极速防丢帧收片架构：
      // 1) 取消 52s 盲目进详情页预刷新（Google Flow GCS 签名流实测 10~30 分钟内直拉仅需 0.5s/条，27 镜 13 分钟缩短至 ~35 秒！）；
      // 2) 仅当 attempt 1 直拉真正遇到 HTTP 401/403 或空流时，才逐级启动悬停重签 (attempt 2) 与进详情页强制重签 (attempt 3)；
      // 3) 每拉到一条原片 Blob，立即由 Service Worker 直接二进制 POST 落盘至 Win11 本地 http://127.0.0.1:3000/api/hub/harvest-cache/save，
      //    彻底免疫后台工作台标签页被 Chrome 内存节省程序冻结/丢弃导致的「合成无画面」问题！
      const b64ToUint8Local = (b64) => {
        const bin = atob(b64);
        const arr = new Uint8Array(bin.length);
        for (let k = 0; k < bin.length; k++) arr[k] = bin.charCodeAt(k);
        return arr;
      };

      for (let attempt = 1; attempt <= 3 && !streamedOk; attempt++) {
        if (attempt > 1) {
          const forceDetail = attempt === 3;
          const healMsg = forceDetail
            ? \`第 \${fullOrderNum} 幕临时签名已过期，正在自动点进详情页强制重签发全新视频流 (自愈重试 2/2)...\`
            : \`第 \${fullOrderNum} 幕临时签名即将过期，正在实时重唤醒卡片最新签名流 (自愈重试 1/2)...\`;
          notifyProgress('healing_url', healMsg);
          await emitStudio('HARVEST_PROGRESS', { stage: 'healing_url', message: healMsg });

          const refRes = await sendMsgToTabFrame(flowTab.id, 0, {
            type: 'REFRESH_FLOW_CLIP_URL',
            clip,
            staleUrl: currentUrl,
            forceOpenDetail: forceDetail,
            preFetchBlob: true,
            bindings,
            useCdp
          });
          await detachCdpIfAttached(flowTab.id);
          if (refRes && refRes.ok) {
            if (refRes.url) currentUrl = refRes.url;
            hasPreFetchedInTab = Boolean(refRes.preFetched && refRes.size > 0);
          }
        }

        // 优先高速通道：若当前为标准 https 签名流且未在页面预取，直接由 Service Worker 原生二进制拉流（零 Base64 IPC 损耗）
        if (!hasPreFetchedInTab && !alsoDownloadMp4 && typeof currentUrl === 'string' && (currentUrl.startsWith('http://') || currentUrl.startsWith('https://'))) {
          const bgFast = await fetchBgVideoBlobSmart(currentUrl);
          if (bgFast.ok && bgFast.blob && bgFast.blob.size > 64) {
            harvestedRawBlob = bgFast.blob;
            finalMime = bgFast.blob.type || 'video/mp4';
            let chunkIdx = 0;
            for (let offset = 0; offset < harvestedRawBlob.size; offset += CHUNK_BYTES) {
              const ab = await harvestedRawBlob.slice(offset, Math.min(harvestedRawBlob.size, offset + CHUNK_BYTES)).arrayBuffer();
              const b64 = uint8ToB64(new Uint8Array(ab));
              await emitStudio('IMPORT_CHUNK', {
                clipIndex: i,
                chunkIndex: chunkIdx++,
                base64Chunk: b64
              });
            }
            streamedOk = true;
            break;
          } else if (bgFast.status) {
            lastHttpStatus = bgFast.status;
          }
        }

        // 通道 A：在 Google Flow 页面上下文分片读取（支持复用预取 Blob、blob: URL 及本地同时另存 MP4）
        const prepTab = await sendMsgToTabFrame(flowTab.id, 0, {
          type: 'PREP_FLOW_VIDEO_BLOB',
          url: currentUrl,
          usePreFetchedBlob: hasPreFetchedInTab,
          alsoDownloadLocal: alsoDownloadMp4,
          fileName: clip.suggestedFileName
        });
        hasPreFetchedInTab = false;

        if (prepTab && prepTab.ok && prepTab.size > 0) {
          finalMime = prepTab.mimeType || 'video/mp4';
          const totalSize = prepTab.size;
          let chunkIdx = 0;
          let allChunksOk = true;
          const rawParts = [];
          for (let offset = 0; offset < totalSize; offset += CHUNK_BYTES) {
            const piece = await sendMsgToTabFrame(flowTab.id, 0, {
              type: 'READ_FLOW_VIDEO_CHUNK',
              offset,
              length: Math.min(CHUNK_BYTES, totalSize - offset)
            });
            if (!piece || !piece.ok || !piece.base64Chunk) {
              allChunksOk = false;
              break;
            }
            rawParts.push(b64ToUint8Local(piece.base64Chunk));
            await emitStudio('IMPORT_CHUNK', {
              clipIndex: i,
              chunkIndex: chunkIdx++,
              base64Chunk: piece.base64Chunk
            });
          }
          await sendMsgToTabFrame(flowTab.id, 0, { type: 'CLEAR_FLOW_VIDEO_BLOB' });
          if (allChunksOk) {
            harvestedRawBlob = new Blob(rawParts, { type: finalMime });
            streamedOk = true;
            break;
          }
        } else if (prepTab && prepTab.status) {
          lastHttpStatus = prepTab.status;
        }

        // 通道 B 兜底：Service Worker 智能拉流
        if (!streamedOk && typeof currentUrl === 'string' && (currentUrl.startsWith('http://') || currentUrl.startsWith('https://'))) {
          const bgFetch = await fetchBgVideoBlobSmart(currentUrl);
          if (bgFetch.ok && bgFetch.blob) {
            harvestedRawBlob = bgFetch.blob;
            finalMime = harvestedRawBlob.type || 'video/mp4';
            let chunkIdx = 0;
            for (let offset = 0; offset < harvestedRawBlob.size; offset += CHUNK_BYTES) {
              const ab = await harvestedRawBlob.slice(offset, Math.min(harvestedRawBlob.size, offset + CHUNK_BYTES)).arrayBuffer();
              const b64 = uint8ToB64(new Uint8Array(ab));
              await emitStudio('IMPORT_CHUNK', {
                clipIndex: i,
                chunkIndex: chunkIdx++,
                base64Chunk: b64
              });
            }
            streamedOk = true;
            break;
          } else if (bgFetch.status) {
            lastHttpStatus = bgFetch.status;
          }
        }
      }

      // v7.4.3 Service Worker 级直接物理落盘至 Win11 本地中枢持久仓（绕过一切后台标签页冻结/内存回收限制！）
      if (streamedOk && harvestedRawBlob && harvestedRawBlob.size > 64) {
        try {
          const hubProjId = (activeProj && (activeProj.projectId || activeProj.title)) || 'flow-harvest-project';
          const saveQs = new URLSearchParams({
            projectId: String(hubProjId),
            clipId: String(clip.clipId || ('vid_sw_' + (i + 1))),
            replaceByTarget: '1',
            targetId: String(clip.assignedTargetId || ('shot-' + (i + 1))),
            fileName: String(clip.suggestedFileName || ('Shot_' + String(i + 1).padStart(2, '0') + '.mp4')),
            topology: String(plan.topology || 'per_shot'),
            autoSpeedAlign: '1',
            durationSec: String(clip.durationSec || 15),
            width: String(clip.width || 720),
            height: String(clip.height || 1280)
          });
          if (!resumingExisting && i === 0) {
            await withHardTimeout(
              fetch('http://127.0.0.1:3000/api/hub/harvest-cache/clear', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ projectId: String(hubProjId) })
              }),
              2500,
              null
            );
          }
          await withHardTimeout(
            fetch('http://127.0.0.1:3000/api/hub/harvest-cache/save?' + saveQs.toString(), {
              method: 'POST',
              headers: { 'Content-Type': 'application/octet-stream' },
              body: harvestedRawBlob
            }),
            15000,
            null
          );
        } catch (_hubSaveErr) {
          // Non-hub environment fallback continues via postMessage chunks
        }
      }

      if (!streamedOk) {
        const statusSuffix = lastHttpStatus ? \` (HTTP \${lastHttpStatus})\` : '';
        throw new Error(\`拉取第 \${fullOrderNum} 幕视频流失败\${statusSuffix}，已保存前序已回传分幕，再次点击一键收片即可直接断点补传该幕\`);
      }

      await emitStudio('IMPORT_CLIP_DONE', {
        clipIndex: i,
        clipId: clip.clipId,
        fileName: clip.suggestedFileName,
        mimeType: finalMime,
        assignedTargetId: clip.assignedTargetId,
        durationSec: clip.durationSec || 0,
        width: clip.width || 1280,
        height: clip.height || 720
      });
    }

    // 自动切回 Flow Studio 工作台标签页前台并触发全自动对齐+合成+导出流水线！
    try {
      await chrome.tabs.update(liveStudioTarget.tabId, { active: true });
      await wait(180);
    } catch (_e) {}

    await emitStudio('IMPORT_FINISH', {
      totalImported: allPlannedClips.length,
      newlyTransferred: clipsToTransfer.length,
      resumingExisting,
      topology: plan.topology,
      exportMode
    });

    const doneMsg = resumingExisting
      ? \`🎉 已断点补齐剩余 \${clipsToTransfer.length} 幕（全片共 \${allPlannedClips.length} 幕齐备），正在工作台自动对齐与合成导出！\`
      : \`🎉 已自动回传 \${allPlannedClips.length} 条成片至 Flow Studio 工作台并启动全自动音画对齐与合成导出！\`;
    notifyProgress('completed', doneMsg, { totalImported: allPlannedClips.length });
    return { ok: true, importedCount: allPlannedClips.length, topology: plan.topology };
  } catch (err) {
    const msg = (err && err.message) || '自动收片回传异常';
    if (emitStudioFn) {
      try {
        await emitStudioFn('IMPORT_ERROR', { error: msg });
      } catch (_e) {}
    }
    notifyProgress('error', msg);
    return { ok: false, error: msg };
  } finally {
    if (flowTabRef && flowTabRef.id) {
      try {
        await detachCdpIfAttached(flowTabRef.id);
      } catch (_e) {}
    }
    clearInterval(swKeepAliveTimer);
    harvestJobRunning = false;
  }
}

// ============================================================================
// Flow Studio v6.2 浏览器实际下载路径零残留自动剪切入仓引擎 (chrome.downloads -> auto_audio/)
// 无论用户将浏览器下载目录设在 C盘、D盘、E盘 还是任意自定义文件夹，直接通过内核 DownloadItem.filename
// 获取真实物理落盘路径并通知本地中枢瞬间【剪切 (Cut/Move)】进项目 auto_audio/，原目录 0 冗余残留！
// ============================================================================
let recentGeminiAudioTriggerAt = 0;
const processedDownloadIds = new Set();

async function ingestCompletedDownloadItemToHub(item) {
  if (!item || item.state !== 'complete' || !item.filename) return false;
  if (processedDownloadIds.has(item.id)) return false;

  const fullPath = String(item.filename).trim();
  if (!fullPath || /\\.(crdownload|part|tmp)$/i.test(fullPath)) return false;
  if (/mixedmaster|\\.flowstudio\\.json|\\.srt$/i.test(fullPath)) return false;
  if (!/\\.(wav|mp3|m4a|ogg|flac|aac|mp4)$/i.test(fullPath)) return false;
  if (/\\.mp4$/i.test(fullPath) && !/(lyria|bgm|配乐|四阶|母题|music|score)/i.test(fullPath)) return false;

  const urlCombo = [item.referrer || '', item.finalUrl || '', item.url || ''].join(' ');
  const fromGeminiOrigin =
    /(gemini\\.google\\.com|googleusercontent\\.com|usercontent\\.google\\.com|alkalimakersuite)/i.test(urlCombo) ||
    (Date.now() - recentGeminiAudioTriggerAt < 180000);

  const st = await new Promise((r) =>
    chrome.storage.local.get(['savedProject'], (res) => r((res && res.savedProject) || null))
  );
  const ea = (st && st.expectedAudioAssets) || {};

  const hubCandidates = ['http://127.0.0.1:3000', 'http://localhost:3000'];
  for (const base of hubCandidates) {
    try {
      const resp = await fetch(base + '/api/hub/ingest-downloaded-audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullSourcePath: fullPath,
          fromGeminiOrigin,
          projectTitle: (st && st.title) || '',
          narrationFile: ea.narrationFile || '',
          bgmFile: ea.bgmFile || '',
          keywords: Array.isArray(ea.keywords) ? ea.keywords : []
        })
      });
      if (!resp.ok) continue;
      const data = await resp.json();
      if (data && data.ok && data.moved) {
        processedDownloadIds.add(item.id);
        if (data.sourceRemoved && chrome.downloads && typeof chrome.downloads.erase === 'function') {
          try { chrome.downloads.erase({ id: item.id }, () => { void chrome.runtime.lastError; }); } catch (_e) {}
        }
        if (lastKnownStudioTarget && lastKnownStudioTarget.tabId) {
          sendMsgToTabFrame(lastKnownStudioTarget.tabId, lastKnownStudioTarget.frameId || 0, {
            type: 'FLOW_STUDIO_BRIDGE_EVENT',
            eventType: 'AUDIO_AUTO_MOVED_TO_HUB',
            fileName: data.fileName || ''
          }, 1000).catch(() => {});
        }
        return true;
      }
      break;
    } catch (_e) {
      // Try next local hub candidate
    }
  }
  return false;
}

async function sweepRecentCompletedBrowserAudioDownloads() {
  if (!chrome.downloads || typeof chrome.downloads.search !== 'function') return 0;
  const items = await new Promise((resolve) => {
    try {
      chrome.downloads.search({ state: 'complete', limit: 24 }, (res) => {
        if (chrome.runtime.lastError || !Array.isArray(res)) resolve([]);
        else resolve(res);
      });
    } catch (_e) {
      resolve([]);
    }
  });
  let movedCount = 0;
  for (const it of items) {
    const ok = await ingestCompletedDownloadItemToHub(it);
    if (ok) movedCount++;
  }
  return movedCount;
}

if (chrome.downloads && chrome.downloads.onChanged) {
  chrome.downloads.onChanged.addListener((delta) => {
    if (!delta || !delta.state || delta.state.current !== 'complete') return;
    chrome.downloads.search({ id: delta.id }, (items) => {
      if (!chrome.runtime.lastError && items && items[0]) {
        ingestCompletedDownloadItemToHub(items[0]).catch(() => {});
      }
    });
  });
}

chrome.runtime.onInstalled.addListener(async () => {
  try {
    const tabs = await chrome.tabs.query({});
    for (const t of tabs) {
      if (t.id && t.url && /(gemini\\.google\\.com|127\\.0\\.0\\.1:3000|localhost:3000|flow\\.google\\.com)/i.test(t.url)) {
        chrome.scripting.executeScript({ target: { tabId: t.id, frameIds: [0] }, files: ['content.js'] }).catch(() => {});
      }
    }
  } catch (_e) {}
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return false;

  if (msg.type === 'SW_KEEPALIVE') {
    sendResponse({ ok: true, ts: Date.now() });
    return true;
  }

  if (msg.type === 'GEMINI_MARK_AUDIO_DOWNLOAD_WINDOW') {
    recentGeminiAudioTriggerAt = Date.now();
    sweepRecentCompletedBrowserAudioDownloads()
      .then((movedCount) => sendResponse({ ok: true, movedCount }))
      .catch(() => sendResponse({ ok: true, movedCount: 0 }));
    return true;
  }

  if (msg.type === 'REGISTER_FLOW_STUDIO_WORKBENCH') {
    if (sender && sender.tab && sender.tab.id) {
      lastKnownStudioTarget = {
        tabId: sender.tab.id,
        frameId: typeof sender.frameId === 'number' ? sender.frameId : 0,
        url: msg.url || sender.tab.url || '',
        title: msg.title || sender.tab.title || '',
        seenAt: Date.now()
      };
      if (msg.url && String(msg.url).startsWith('http') && !String(msg.url).includes('aistudio.google.com')) {
        chrome.storage.local.set({ lastStudioWorkbenchUrlV40: msg.url });
      }
    }
    sendResponse({ ok: true, version: '${FLOW_STUDIO_VERSION}' });
    return true;
  }

  if (msg.type === 'FLOW_DISCOVER_STEP_PROGRESS') {
    const sIdx = Number(msg.stopIndex) || 1;
    const sTot = Math.max(1, Number(msg.stopTotal) || 1);
    const found = Number(msg.foundSoFar) || 0;
    const scanPct = Math.min(28, Math.max(2, Math.round((sIdx / sTot) * 28)));
    const txt = \`正在分段扫描唤醒 Google Flow 画布第 \${sIdx}/\${sTot} 屏（已捕获 \${found} 条视频流）...\`;
    try {
      chrome.runtime.sendMessage({
        type: 'HARVEST_PROGRESS_BROADCAST',
        stage: 'discovering',
        percent: scanPct,
        message: txt
      }).catch(() => {});
    } catch (_e) {}
    if (lastKnownStudioTarget && lastKnownStudioTarget.tabId) {
      sendMsgToTabFrame(lastKnownStudioTarget.tabId, lastKnownStudioTarget.frameId || 0, {
        type: 'FLOW_STUDIO_BRIDGE_EVENT',
        eventType: 'HARVEST_PROGRESS',
        stage: 'discovering',
        current: scanPct,
        total: 100,
        message: txt
      }, 800).catch(() => {});
    }
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === 'STUDIO_PAGE_QUERY_STATUS') {
    (async () => {
      if (sender && sender.tab && sender.tab.id) {
        lastKnownStudioTarget = {
          tabId: sender.tab.id,
          frameId: typeof sender.frameId === 'number' ? sender.frameId : 0,
          url: sender.tab.url || '',
          title: sender.tab.title || '',
          seenAt: Date.now()
        };
      }
      const flowTab = await findOpenFlowGeneratorTab(null);
      sendResponse({
        ok: true,
        version: '${FLOW_STUDIO_VERSION}',
        hasFlowTab: Boolean(flowTab),
        flowTabId: flowTab ? flowTab.id : null,
        flowTabTitle: flowTab ? (flowTab.title || 'Google Flow') : '',
        harvestRunning: harvestJobRunning
      });
    })();
    return true;
  }

  if (msg.type === 'STUDIO_PAGE_REQUEST_HARVEST') {
    (async () => {
      const callerStudioTarget = (sender && sender.tab && sender.tab.id)
        ? { tabId: sender.tab.id, frameId: typeof sender.frameId === 'number' ? sender.frameId : 0 }
        : null;
      const res = await orchestrateAutoHarvestToStudio({
        studioTarget: callerStudioTarget,
        project: msg.project || null,
        exportMode: msg.exportMode || 'both',
        alsoDownloadMp4: Boolean(msg.alsoDownloadMp4),
        forceReharvestAll: msg.forceReharvestAll !== false,
        useCdp: true
      });
      sendResponse(res);
    })();
    return true;
  }

  if (msg.type === 'GEMINI_PUSH_BLUEPRINT_TO_HUB') {
    (async () => {
      try {
        recentGeminiAudioTriggerAt = Date.now();
        const rawText = String(msg.rawJson || '').trim();
        const firstBrace = rawText.indexOf('{');
        const lastBrace = rawText.lastIndexOf('}');
        if (firstBrace === -1 || lastBrace <= firstBrace) {
          sendResponse({ ok: false, error: '未找到合法的 JSON 花括号包裹结构' });
          return;
        }
        const cleaned = rawText.slice(firstBrace, lastBrace + 1).replace(/,\\s*([}\\]])/g, '$1');
        const parsed = JSON.parse(cleaned);
        if (!parsed || !Array.isArray(parsed.shots) || parsed.shots.length === 0) {
          sendResponse({ ok: false, error: '蓝图 JSON 缺少有效的 shots 分镜数组' });
          return;
        }

        const firstPrompt = (parsed.shots[0] && (parsed.shots[0].flowPromptEn || parsed.shots[0].promptEn)) || '';
        const rpAspect = (parsed.renderPlan && parsed.renderPlan.aspectRatioId) || '';
        let detectedAsp = '16:9';
        if (rpAspect.includes('9-16') || rpAspect.includes('9:16') || firstPrompt.includes('9:16')) {
          detectedAsp = '9:16';
        } else if (rpAspect.includes('3-4') || firstPrompt.includes('3:4')) {
          detectedAsp = '3:4';
        } else if (rpAspect.includes('1-1') || firstPrompt.includes('1:1')) {
          detectedAsp = '1:1';
        }

        const normalizedProj = {
          projectId: parsed.projectId || ('gemini-proj-' + Date.now()),
          title: parsed.title || parsed.topic || 'Gemini 策划工程',
          aspectRatio: detectedAsp,
          totalDurationSec: Number(parsed.totalDurationSec) || 60,
          expectedAudioAssets: parsed.expectedAudioAssets || undefined,
          ingredients: (parsed.ingredients || []).map((ing, idx) => ({
            id: ing.id || ('ING_0' + (idx + 1)),
            orderIndex: idx,
            name: ing.name || ('基准主体 ' + (idx + 1)),
            promptEn: ing.imagePromptEn || ing.promptEn || '',
            promptZh: ing.notesZh || ing.name || ''
          })),
          shots: parsed.shots.map((s, idx) => ({
            id: s.id || ('shot-' + (idx + 1)),
            globalIndex: idx + 1,
            actIndex: Number(s.actIndex) || 1,
            shotIndexInAct: Number(s.shotIndexInAct) || 1,
            flowAction: s.flowAction || 'NEW_15S',
            durationSec: Number(s.durationSec) || 10,
            actTitle: s.actTitle || ('第 ' + (Number(s.actIndex) || 1) + ' 幕'),
            promptEn: String(s.flowPromptEn || s.promptEn || '').replace(/@ING_\\d+\\s*,?\\s*/gi, '').trim(),
            promptZh: s.visualSummaryZh || s.promptZh || '',
            narrationZh: s.narrationZh || '',
            ingredientRefs: Array.isArray(s.ingredientRefs) ? s.ingredientRefs.slice(0, 3) : []
          }))
        };

        await new Promise((r) => {
          chrome.storage.local.get(['runCheckpointV32', 'learnedIngUrlsMap'], (st) => {
            const ckAll = (st && st.runCheckpointV32) || {};
            const ingAll = (st && st.learnedIngUrlsMap) || {};
            const existingCk = ckAll[normalizedProj.projectId];
            if (msg.resetCheckpoint || (existingCk && existingCk.totalShots && existingCk.totalShots !== normalizedProj.shots.length)) {
              delete ckAll[normalizedProj.projectId];
              delete ingAll[normalizedProj.projectId];
            }
            chrome.storage.local.set({
              savedProject: normalizedProj,
              runCheckpointV32: ckAll,
              learnedIngUrlsMap: ingAll,
              lastGeminiPushAt: Date.now()
            }, () => r(true));
          });
        });

        try {
          chrome.runtime.sendMessage({
            type: 'EXTERNAL_PROJECT_PUSHED',
            project: normalizedProj
          }).catch(() => {});
        } catch (_e) {}

        let flowTabId = null;
        const callerWinId = sender && sender.tab ? sender.tab.windowId : undefined;
        if (msg.openFlowTab) {
          let flowTab = await findOpenFlowGeneratorTab(null, callerWinId);
          if (flowTab && flowTab.id) {
            flowTabId = flowTab.id;
            try {
              await chrome.tabs.update(flowTab.id, { active: true, highlighted: true });
              if (flowTab.windowId) {
                await chrome.windows.update(flowTab.windowId, { focused: true });
              }
            } catch (_e) {}
          } else {
            try {
              const createOpts = callerWinId
                ? { url: 'https://flow.google.com', windowId: callerWinId, active: true }
                : { url: 'https://flow.google.com', active: true };
              const createdFlow = await chrome.tabs.create(createOpts);
              flowTabId = createdFlow ? createdFlow.id : null;
            } catch (_e) {}
          }
          if (flowTabId && chrome.sidePanel && typeof chrome.sidePanel.open === 'function') {
            try { await chrome.sidePanel.open({ tabId: flowTabId }); } catch (_e) {}
          }
        }

        const hubUrl = String(msg.hubUrl || 'http://127.0.0.1:3000').replace(/\\/+$/, '');
        let hubSynced = false;
        let hubError = '';
        const candidateHubUrls = [hubUrl];
        if (hubUrl.includes('127.0.0.1')) {
          candidateHubUrls.push(hubUrl.replace('127.0.0.1', 'localhost'));
        }
        for (const candidateBase of candidateHubUrls) {
          try {
            const ctrl = new AbortController();
            const fetchTimer = setTimeout(() => ctrl.abort(), 2200);
            try {
              const hubResp = await fetch(candidateBase + '/api/hub/push-blueprint', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  rawJson: cleaned,
                  source: 'gemini-web-chat',
                  autoSynthesizeVoice: false
                }),
                signal: ctrl.signal
              });
              if (hubResp.ok) {
                hubSynced = true;
                hubError = '';
                break;
              } else {
                hubError = 'HTTP ' + hubResp.status;
              }
            } finally {
              clearTimeout(fetchTimer);
            }
          } catch (e) {
            hubError = (e && e.name === 'AbortError')
              ? '本地 3000 端口响应超时（请检查是否已双击 2_启动 脚本，或关闭全局代理对 127.0.0.1 的拦截）'
              : ((e && e.message) || '本地中枢未启动');
          }
        }

        let studioTab = await withHardTimeout(
          findOrPrepareFlowStudioWorkbench(null, { fastLocalOnly: true }),
          1800,
          null
        );
        if (!studioTab && hubSynced) {
          try {
            const allOpen = await chrome.tabs.query({});
            const existingLocal = allOpen.find((t) => t.id && t.url && /127\\.0\\.0\\.1:3000|localhost:3000/i.test(t.url));
            if (existingLocal && existingLocal.id) {
              studioTab = { tabId: existingLocal.id, frameId: 0, url: existingLocal.url, seenAt: Date.now() };
            } else {
              const createdStudio = await chrome.tabs.create({ url: hubUrl, active: false });
              if (createdStudio && createdStudio.id) {
                lastKnownStudioTarget = {
                  tabId: createdStudio.id,
                  frameId: 0,
                  url: hubUrl,
                  title: 'Flow Studio',
                  seenAt: Date.now()
                };
                studioTab = lastKnownStudioTarget;
              }
            }
          } catch (_e) {}
        }
        if (hubSynced) {
          sweepRecentCompletedBrowserAudioDownloads().catch(() => {});
        }

        if (studioTab && studioTab.tabId) {
          sendMsgToTabFrame(studioTab.tabId, studioTab.frameId || 0, {
            type: 'FLOW_STUDIO_BRIDGE_EVENT',
            eventType: 'GEMINI_BLUEPRINT_PUSHED',
            rawJson: cleaned
          }, 1200).catch(() => {});
        }

        sendResponse({
          ok: true,
          title: normalizedProj.title,
          shotCount: normalizedProj.shots.length,
          aspectRatio: normalizedProj.aspectRatio,
          hubSynced,
          hubError,
          flowTabId
        });
      } catch (err) {
        sendResponse({ ok: false, error: (err && err.message) || '解析推送蓝图失败' });
      }
    })();
    return true;
  }

  if (msg.type === 'SEND_STATUS_TO_GEMINI_CHAT') {
    (async () => {
      try {
        const reportText = String(msg.reportText || '').trim();
        if (!reportText) {
          sendResponse({ ok: false, error: '回传状态内容为空' });
          return;
        }
        const tabs = await chrome.tabs.query({});
        let geminiTab = tabs.find((t) => t.id && t.url && /gemini\\.google\\.com/i.test(t.url));
        if (!geminiTab) {
          geminiTab = await chrome.tabs.create({ url: 'https://gemini.google.com/app', active: true });
          await wait(2400);
        } else {
          await chrome.tabs.update(geminiTab.id, { active: true });
          if (geminiTab.windowId) {
            try { await chrome.windows.update(geminiTab.windowId, { focused: true }); } catch (_e) {}
          }
        }
        if (!geminiTab || !geminiTab.id) {
          sendResponse({ ok: false, error: '未能打开 Gemini 聊天标签页' });
          return;
        }
        try {
          await chrome.scripting.executeScript({
            target: { tabId: geminiTab.id, frameIds: [0] },
            files: ['content.js']
          });
          await wait(150);
        } catch (_e) {}
        const fillRes = await sendMsgToTabFrame(geminiTab.id, 0, {
          type: 'FILL_GEMINI_CHAT_INPUT',
          reportText,
          autoSend: Boolean(msg.autoSend)
        });
        sendResponse(fillRes || { ok: true, fallbackCopied: true });
      } catch (err) {
        sendResponse({ ok: false, error: (err && err.message) || '回传 Gemini 失败' });
      }
    })();
    return true;
  }

  if (msg.type === 'SIDEPANEL_TRIGGER_HARVEST') {
    (async () => {
      const res = await orchestrateAutoHarvestToStudio({
        flowTabId: msg.flowTabId || null,
        project: msg.project || null,
        knownIngredientUrls: msg.knownIngredientUrls || [],
        learnedShotAssetUrls: msg.learnedShotAssetUrls || {},
        bindings: msg.bindings || {},
        exportMode: msg.exportMode || 'both',
        alsoDownloadMp4: Boolean(msg.alsoDownloadMp4),
        forceReharvestAll: Boolean(msg.forceReharvestAll),
        ignoreStoredCheckpoints: Boolean(msg.ignoreStoredCheckpoints),
        useCdp: msg.useCdp !== false
      });
      sendResponse(res);
    })();
    return true;
  }

  const targetTabId = Number(msg.tabId || (sender && sender.tab && sender.tab.id) || 0);
  if (!targetTabId) return false;

  if (msg.type === 'CDP_DETACH') {
    detachCdpIfAttached(targetTabId)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === 'CDP_PREWARM') {
    ensureCdpAttached(targetTabId)
      .then((att) =>
        sendResponse({
          ok: Boolean(att && att.ok),
          cdpAvailable: Boolean(att && att.ok),
          alreadyAttached: Boolean(att && att.alreadyAttached),
          newlyAttached: Boolean(att && att.newlyAttached),
          reason: att && att.reason,
          error: att && att.error
        })
      )
      .catch((err) => sendResponse({ ok: false, cdpAvailable: false, error: err.message }));
    return true;
  }

  if (msg.type === 'CDP_REAL_HOVER') {
    (async () => {
      const att = await ensureCdpAttached(targetTabId);
      if (!att.ok) {
        sendResponse({ ok: false, cdpAvailable: false, reason: att.reason });
        return;
      }
      try {
        await sendCdp(targetTabId, 'Input.dispatchMouseEvent', {
          type: 'mouseMoved',
          x: Math.round(Number(msg.x) || 0),
          y: Math.round(Number(msg.y) || 0),
          button: 'none',
          buttons: 0
        });
        sendResponse({ ok: true, cdpAvailable: true });
      } catch (err) {
        sendResponse({ ok: false, cdpAvailable: false, error: err.message });
      }
    })();
    return true;
  }

  if (msg.type === 'CDP_MOUSE_WHEEL') {
    (async () => {
      const att = await ensureCdpAttached(targetTabId);
      if (!att.ok) {
        sendResponse({ ok: false, cdpAvailable: false, reason: att.reason });
        return;
      }
      try {
        await sendCdp(targetTabId, 'Input.dispatchMouseEvent', {
          type: 'mouseWheel',
          x: Math.round(Number(msg.x) || 720),
          y: Math.round(Number(msg.y) || 460),
          deltaX: 0,
          deltaY: Math.round(Number(msg.deltaY) || 0)
        });
        sendResponse({ ok: true, cdpAvailable: true });
      } catch (err) {
        sendResponse({ ok: false, cdpAvailable: false, error: err.message });
      }
    })();
    return true;
  }

  if (msg.type === 'CDP_REAL_CLICK' || msg.type === 'CDP_REAL_DBLCLICK' || msg.type === 'CDP_REAL_RIGHT_CLICK') {
    (async () => {
      const att = await ensureCdpAttached(targetTabId);
      if (!att.ok) {
        sendResponse({ ok: false, cdpAvailable: false, reason: att.reason, error: att.error });
        return;
      }
      try {
        const cnt = msg.type === 'CDP_REAL_DBLCLICK' || msg.clickCount === 2 ? 2 : 1;
        const btn = msg.type === 'CDP_REAL_RIGHT_CLICK' || msg.button === 'right' ? 'right' : 'left';
        await cdpHardwareClick(targetTabId, msg.x, msg.y, cnt, btn);
        sendResponse({ ok: true, cdpAvailable: true });
      } catch (err) {
        sendResponse({ ok: false, cdpAvailable: false, error: err.message });
      }
    })();
    return true;
  }

  if (msg.type === 'CDP_REAL_KEY') {
    (async () => {
      const att = await ensureCdpAttached(targetTabId);
      if (!att.ok) {
        sendResponse({ ok: false, cdpAvailable: false, reason: att.reason, error: att.error });
        return;
      }
      try {
        await cdpHardwareKey(targetTabId, msg.key || 'Enter');
        sendResponse({ ok: true, cdpAvailable: true });
      } catch (err) {
        sendResponse({ ok: false, cdpAvailable: false, error: err.message });
      }
    })();
    return true;
  }

  if (msg.type === 'CDP_REAL_FILL') {
    (async () => {
      const text = String(msg.text || '');
      if (msg.useCdp !== false) {
        const att = await ensureCdpAttached(targetTabId);
        if (att.ok) {
          try {
            // 1. 硬件级拟人轨迹点中输入框（不向页面 MAIN 世界注入任何脚本）
            await cdpHardwareClick(targetTabId, msg.x, msg.y);
            await wait(75 + Math.floor(Math.random() * 45));
            // 2. 仅当隔离世界预检发现残留旧文字时，才发纯硬件 Ctrl+A + Backspace 清空
            if (msg.hasExistingText) {
              await cdpSelectAllAndClear(targetTabId);
              await wait(55);
            }
            // 3. v6.4 拟人分段自然节奏写入（3~4 段呼吸式输入，避免 0ms 瞬时 600 字灌入异常特征）
            if (text.length > 90) {
              const parts = 3 + (text.length > 360 ? 1 : 0);
              const chunkLen = Math.ceil(text.length / parts);
              for (let p = 0; p < parts; p++) {
                const sub = text.slice(p * chunkLen, (p + 1) * chunkLen);
                if (!sub) continue;
                await sendCdp(targetTabId, 'Input.insertText', { text: sub });
                if (p < parts - 1) {
                  await wait(48 + Math.floor(Math.random() * 52));
                }
              }
            } else {
              await sendCdp(targetTabId, 'Input.insertText', { text });
            }
            await wait(110 + Math.floor(Math.random() * 70));
            sendResponse({ ok: true, cdpAvailable: true, method: 'cdp_insertText' });
            return;
          } catch (_cdpErr) {
            // 自动降级到 MAIN 主世界注入
          }
        } else {
          const fb = await mainWorldInjectFallback(targetTabId, text);
          sendResponse({ ...fb, cdpAvailable: false, cdpReason: att.reason });
          return;
        }
      }
      const fb = await mainWorldInjectFallback(targetTabId, text);
      sendResponse({ ...fb, cdpAvailable: false });
    })();
    return true;
  }

  if (msg.type === 'MAIN_WORLD_INJECT') {
    mainWorldInjectFallback(targetTabId, msg.text)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === 'MAIN_WORLD_SUBMIT') {
    chrome.scripting.executeScript({
      target: { tabId: targetTabId },
      world: 'MAIN',
      args: [Number(msg.stage || 1)],
      func: (stage) => {
        const findMarkedDeep = (attr, root = document) => {
          const direct = root.querySelector ? root.querySelector('[' + attr + '="1"]') : null;
          if (direct) return direct;
          const all = root.querySelectorAll ? root.querySelectorAll('*') : [];
          for (let i = 0; i < all.length; i++) {
            if (all[i].shadowRoot) {
              const hit = findMarkedDeep(attr, all[i].shadowRoot);
              if (hit) return hit;
            }
          }
          return null;
        };
        const btn = findMarkedDeep('data-flowstudio-active-submit');
        const inp = findMarkedDeep('data-flowstudio-active-input');
        if (stage === 1 && btn) {
          btn.click();
          return { ok: true, stage: 1, triggered: 'native_click' };
        }
        if (stage === 2 && btn) {
          if (btn.form && typeof btn.form.requestSubmit === 'function') {
            try {
              btn.form.requestSubmit(btn.tagName === 'BUTTON' ? btn : undefined);
              return { ok: true, stage: 2, triggered: 'form_requestSubmit' };
            } catch (_e) {}
          }
          btn.click();
          return { ok: true, stage: 2, triggered: 'button_click_retry' };
        }
        const targetInp = (inp && (inp.closest('[contenteditable="true"], textarea, input') || inp)) || document.activeElement;
        if (targetInp) {
          if (targetInp.focus) targetInp.focus();
          const kbOpts = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true };
          targetInp.dispatchEvent(new KeyboardEvent('keydown', kbOpts));
          targetInp.dispatchEvent(new KeyboardEvent('keypress', kbOpts));
          targetInp.dispatchEvent(new KeyboardEvent('keyup', kbOpts));
          return { ok: true, stage: 3, triggered: 'enter_key' };
        }
        return { ok: false, stage };
      }
    })
      .then((res) => sendResponse((res && res[0] && res[0].result) || { ok: false }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  return false;
});
`;

  const contentJs = `// Flow Studio Universal Visual Page Agent v4.1 (Anti-403 Live Signed-URL Refresh, Progressive Auto-Harvest & Precision Extend Engine)
// 核心支柱：防60s签名过期实时续签防403 + mat-sidenav-content全滚动扫描 + 逐幕即时落盘断点续收 + 真实<video>.duration完工验收
(function() {
  const AGENT_VER = '${FLOW_STUDIO_VERSION}';
  const isFlowStudioWorkbenchFrame = Boolean(
    document.querySelector('meta[name="flow-studio-workbench"]') ||
    document.getElementById('studio-top')
  );

  // 安全帧隔离铁律：严禁在 Google Flow 等网站的第三方隐藏子 iframe（如 Google 账号/统计框）中挂载监听抢答消息；
  // 仅放行「顶层网页窗口」以及「Flow Studio 工作台窗口（含 AI Studio 预览 iframe）」！
  if (window !== window.top && !isFlowStudioWorkbenchFrame) {
    return;
  }

  // 若当前帧是 Flow Studio 制片工作台页面，激活「跨页收片合成直通桥」即可返回，无需挂载视频网站点选遮罩
  if (isFlowStudioWorkbenchFrame) {
    if (window.__FLOW_STUDIO_BRIDGE_VER__ === AGENT_VER) return;
    window.__FLOW_STUDIO_BRIDGE_VER__ = AGENT_VER;

    let latestStudioProjectSnapshot = null;
    let latestHarvestedTargets = [];
    let latestHarvestedProjectId = '';
    try {
      chrome.runtime.sendMessage({
        type: 'REGISTER_FLOW_STUDIO_WORKBENCH',
        url: location.href,
        title: document.title
      }).catch(() => {});
    } catch (_e) {}

    window.addEventListener('message', (ev) => {
      if (ev.source !== window || !ev.data || ev.data.source !== 'FLOW_STUDIO_PAGE') return;
      const d = ev.data;
      if (d.project) latestStudioProjectSnapshot = d.project;
      if (Array.isArray(d.alreadyHarvestedTargets)) latestHarvestedTargets = d.alreadyHarvestedTargets;
      if (typeof d.harvestedProjectId === 'string') latestHarvestedProjectId = d.harvestedProjectId;
      if (d.type === 'SYNC_STUDIO_HARVEST_STATE') return;

      if (d.type === 'PING_EXTENSION_BRIDGE') {
        try {
          chrome.runtime.sendMessage({ type: 'STUDIO_PAGE_QUERY_STATUS' }, (res) => {
            if (chrome.runtime.lastError) return;
            window.postMessage({
              source: 'FLOW_STUDIO_EXT',
              type: 'PONG_EXTENSION_BRIDGE',
              version: AGENT_VER,
              ...(res || {})
            }, '*');
          });
        } catch (_e) {}
      } else if (d.type === 'REPORT_STATUS_TO_GEMINI_FROM_STUDIO') {
        try {
          chrome.runtime.sendMessage({
            type: 'SEND_STATUS_TO_GEMINI_CHAT',
            reportText: d.reportText || '',
            autoSend: Boolean(d.autoSend)
          }, (res) => {
            window.postMessage({
              source: 'FLOW_STUDIO_EXT',
              type: 'GEMINI_REPORT_RESULT',
              ...(res || { ok: false })
            }, '*');
          });
        } catch (_e) {}
      } else if (d.type === 'TRIGGER_AUTO_HARVEST_FROM_STUDIO') {
        try {
          chrome.runtime.sendMessage({
            type: 'STUDIO_PAGE_REQUEST_HARVEST',
            project: d.project || latestStudioProjectSnapshot || null,
            exportMode: d.exportMode || 'both',
            alsoDownloadMp4: Boolean(d.alsoDownloadMp4)
          }, (res) => {
            if (chrome.runtime.lastError) {
              window.postMessage({
                source: 'FLOW_STUDIO_EXT',
                type: 'FLOW_STUDIO_BRIDGE_EVENT',
                eventType: 'IMPORT_ERROR',
                error: chrome.runtime.lastError.message || '扩展通信失败'
              }, '*');
              return;
            }
            if (res && !res.ok) {
              window.postMessage({
                source: 'FLOW_STUDIO_EXT',
                type: 'FLOW_STUDIO_BRIDGE_EVENT',
                eventType: 'IMPORT_ERROR',
                error: res.error || '自动收片失败'
              }, '*');
            }
          });
        } catch (err) {
          window.postMessage({
            source: 'FLOW_STUDIO_EXT',
            type: 'FLOW_STUDIO_BRIDGE_EVENT',
            eventType: 'IMPORT_ERROR',
            error: (err && err.message) || '扩展已更新，请刷新本页面一次后重试'
          }, '*');
        }
      }
    });

    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || !msg.type) return false;
      if (msg.type === 'FLOW_STUDIO_PING') {
        sendResponse({
          ok: true,
          isFlowStudioWorkbench: true,
          version: AGENT_VER,
          project: latestStudioProjectSnapshot,
          harvestedProjectId: latestHarvestedProjectId,
          alreadyHarvestedTargets: latestHarvestedTargets
        });
        return true;
      }
      if (msg.type === 'FLOW_STUDIO_BRIDGE_EVENT') {
        window.postMessage({
          source: 'FLOW_STUDIO_EXT',
          type: 'FLOW_STUDIO_BRIDGE_EVENT',
          ...msg
        }, '*');
        sendResponse({ ok: true });
        return true;
      }
      return false;
    });
    return;
  }

  // v5.0 Gemini 网页操盘手直连桥 (gemini.google.com 专属嗅探与双向通信层)
  const isGeminiChatPage = /(^|\\.)gemini\\.google\\.com$/i.test(location.hostname);
  if (isGeminiChatPage) {
    if (window.__FLOW_STUDIO_GEMINI_BRIDGE_VER__ === AGENT_VER) return;
    window.__FLOW_STUDIO_GEMINI_BRIDGE_VER__ = AGENT_VER;

    function tryExtractFlowBlueprint(rawCodeText) {
      const txt = String(rawCodeText || '').trim();
      if (txt.length < 120 || !txt.includes('"shots"')) return null;
      if (!txt.includes('"flowPromptEn"') && !txt.includes('"flowAction"')) return null;
      const firstBrace = txt.indexOf('{');
      const lastBrace = txt.lastIndexOf('}');
      if (firstBrace === -1 || lastBrace <= firstBrace) return null;
      const slice = txt.slice(firstBrace, lastBrace + 1).replace(/,\\s*([}\\]])/g, '$1');
      try {
        const obj = JSON.parse(slice);
        if (obj && Array.isArray(obj.shots) && obj.shots.length > 0) {
          return { rawJson: slice, parsed: obj };
        }
      } catch (_e) {
        // Streaming in progress
      }
      return null;
    }

    function scanGeminiBlueprintCodeBlocks() {
      const codeBlocks = Array.from(document.querySelectorAll('pre'));
      for (const pre of codeBlocks) {
        if (pre.dataset.flowStudioBarMounted === AGENT_VER) continue;
        const codeEl = pre.querySelector('code') || pre;
        const extracted = tryExtractFlowBlueprint(codeEl.textContent || '');
        if (!extracted) continue;

        if (pre.previousElementSibling && pre.previousElementSibling.getAttribute('data-flow-studio-gemini-bar') === '1') {
          pre.previousElementSibling.remove();
        }
        pre.dataset.flowStudioBarMounted = AGENT_VER;
        const proj = extracted.parsed;
        const shotCount = proj.shots.length;
        const ingCount = Array.isArray(proj.ingredients) ? proj.ingredients.length : 0;
        const durSec = proj.totalDurationSec || '';

        const bar = document.createElement('div');
        bar.setAttribute('data-flow-studio-gemini-bar', '1');
        bar.style.cssText = [
          'margin: 8px 0 4px 0',
          'padding: 10px 12px',
          'background: linear-gradient(90deg, #071F1A 0%, #0D1829 100%)',
          'border: 1.5px solid #10B981',
          'border-radius: 10px',
          'display: flex',
          'flex-wrap: wrap',
          'align-items: center',
          'justify-content: space-between',
          'gap: 8px',
          'font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif',
          'box-shadow: 0 4px 16px rgba(16, 185, 129, 0.18)',
          'z-index: 9'
        ].join(';');

        const infoDiv = document.createElement('div');
        infoDiv.style.cssText = 'display:flex;flex-direction:column;gap:2px;min-width:180px;';
        const titleLine = document.createElement('div');
        titleLine.style.cssText = 'font-size:12.5px;font-weight:700;color:#ECFDF5;';
        titleLine.textContent = '🎬 Flow Studio v6.8 全案蓝图就绪：《' + (proj.title || proj.topic || '新视频') + '》';
        const subLine = document.createElement('div');
        subLine.style.cssText = 'font-size:11px;color:#93C5FD;';
        subLine.textContent = '共 ' + shotCount + ' 镜 · ' + ingCount + ' 张一致性基准图' + (durSec ? ' · 目标 ' + durSec + 's' : '') + ' · 一键直推本地 FFmpeg 中枢与 Google Flow';
        infoDiv.appendChild(titleLine);
        infoDiv.appendChild(subLine);

        const btnGroup = document.createElement('div');
        btnGroup.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;';

        const makeBtn = (label, primary) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = label;
          b.style.cssText = [
            'padding: 6.5px 11px',
            'border-radius: 7px',
            'font-size: 11.5px',
            'font-weight: 700',
            'cursor: pointer',
            'border: 1px solid ' + (primary ? '#34D399' : '#3B82F6'),
            'background: ' + (primary ? 'linear-gradient(90deg, #059669, #0284C7)' : '#172554'),
            'color: #FFFFFF'
          ].join(';');
          return b;
        };

        const triggerGeminiTurnAudioDownloads = (parsedProj) => {
          let turnContainer = pre.parentElement;
          for (let d = 0; turnContainer && turnContainer !== document.body && d < 8; d++) {
            const txt = turnContainer.textContent || '';
            if (/\\.(wav|mp3)\\b/i.test(txt)) break;
            turnContainer = turnContainer.parentElement;
          }
          const scope = turnContainer || document;
          const expectedNar = (parsedProj && parsedProj.expectedAudioAssets && parsedProj.expectedAudioAssets.narrationFile) || '';
          const expectedBgm = (parsedProj && parsedProj.expectedAudioAssets && parsedProj.expectedAudioAssets.bgmFile) || '';

          const clickables = Array.from(
            scope.querySelectorAll('a[download], button, [role="button"], a[href]')
          );
          const audioTargets = [];
          const seenKeys = new Set();
          for (const el of clickables) {
            if (bar.contains(el)) continue;
            const label = (
              (el.getAttribute('download') || '') + ' ' +
              (el.getAttribute('aria-label') || '') + ' ' +
              (el.getAttribute('title') || '') + ' ' +
              (el.textContent || '')
            ).replace(/\\s+/g, ' ').trim();
            if (!label || label.length > 220) continue;
            const hasAudioExt = /\\.(wav|mp3)\\b/i.test(label);
            const matchesHint =
              (expectedNar && label.includes(expectedNar)) ||
              (expectedBgm && label.includes(expectedBgm));
            if (!hasAudioExt && !matchesHint) continue;
            const audioMatch = label.match(/[^\\s"'<>]+\\.(?:wav|mp3)/i);
            const dedupeKey = audioMatch ? audioMatch[0].toLowerCase() : label.slice(0, 60).toLowerCase();
            if (seenKeys.has(dedupeKey)) continue;
            const innerBtn = el.querySelector && el.querySelector('button, a[download]');
            const targetNode = innerBtn || el;
            seenKeys.add(dedupeKey);
            audioTargets.push(targetNode);
          }
          audioTargets.slice(0, 4).forEach((node, idx) => {
            setTimeout(() => {
              try { node.click(); } catch (_e) {}
            }, idx * 380);
          });
          return audioTargets.length;
        };

        const btnLaunch = makeBtn('🚀 一键推入本地中枢 + 抓音轨 + 打开 Google Flow', true);
        const btnAudioOnly = makeBtn('🎵 下载本条配音+配乐', false);
        const btnSyncOnly = makeBtn('📥 仅同步至工作台 & 插件', false);

        btnAudioOnly.onclick = () => {
          try { chrome.runtime.sendMessage({ type: 'GEMINI_MARK_AUDIO_DOWNLOAD_WINDOW' }); } catch (_e) {}
          const latestCheck = tryExtractFlowBlueprint((pre.querySelector('code') || pre).textContent || '') || extracted;
          const cnt = triggerGeminiTurnAudioDownloads(latestCheck.parsed);
          subLine.style.color = cnt > 0 ? '#6EE7B7' : '#FDE68A';
          subLine.textContent = cnt > 0
            ? ('🎵 已触发下载本条 ' + cnt + ' 条音轨：落地瞬间将自动从浏览器保存目录【剪切】进 auto_audio/（原目录零残留）！')
            : '💡 已开启零残留接管：直接点击本条上方的 .wav 与 .mp3 卡片下载，落地瞬间将自动剪切进 auto_audio/ 并挂载！';
        };

        const handleDispatch = (openFlowTab) => {
          const latestCheck = tryExtractFlowBlueprint((pre.querySelector('code') || pre).textContent || '') || extracted;
          const autoDlCount = triggerGeminiTurnAudioDownloads(latestCheck.parsed);
          btnLaunch.disabled = true;
          btnSyncOnly.disabled = true;
          subLine.style.color = '#FDE68A';
          subLine.textContent = '⏳ 正在同步至 Win11 本地中枢 (127.0.0.1:3000) 与插件队列...';

          let done = false;
          const uiWatchdog = setTimeout(() => {
            if (done) return;
            done = true;
            btnLaunch.disabled = false;
            btnSyncOnly.disabled = false;
            subLine.style.color = '#6EE7B7';
            subLine.textContent = '✅ 插件队列已写入（工作台标签探测超时已自动跳过，可直接打开 Google Flow 侧边栏或 127.0.0.1:3000 查看）';
          }, 5500);

          try {
            chrome.runtime.sendMessage({
              type: 'GEMINI_PUSH_BLUEPRINT_TO_HUB',
              rawJson: latestCheck.rawJson,
              openFlowTab
            }, (res) => {
              if (done) return;
              done = true;
              clearTimeout(uiWatchdog);
              btnLaunch.disabled = false;
              btnSyncOnly.disabled = false;
              if (chrome.runtime.lastError || !res || !res.ok) {
                const errMsg = (chrome.runtime.lastError && chrome.runtime.lastError.message) || (res && res.error) || '请刷新本页重试';
                subLine.style.color = '#FDA4AF';
                subLine.textContent = /Extension context invalidated/i.test(errMsg)
                  ? '⚠️ 插件刚重载过，请按 F5 刷新一次当前 Gemini 网页后再点击'
                  : ('❌ 推送异常：' + errMsg);
                return;
              }
              if (openFlowTab && !res.flowTabId) {
                try { window.open('https://flow.google.com', '_blank', 'noopener'); } catch (_e) {}
              }
              const hubBadge = res.hubSynced
                ? '✅ Win11 本地中枢 (3000端口) 与插件队列均已秒级同步！'
                : ('⚠️ 插件队列已就绪（本地 3000 端口未连通：' + (res.hubError || '请确认已双击 2_启动 脚本') + '）');
              const dlTip = autoDlCount > 0 ? (' · 已同步触发 ' + autoDlCount + ' 条音轨自动下载入仓') : '';
              subLine.style.color = '#6EE7B7';
              subLine.textContent = hubBadge + dlTip + (openFlowTab ? ' · 已为您打开/切换至 Google Flow！' : '');
            });
          } catch (_err) {
            done = true;
            clearTimeout(uiWatchdog);
            btnLaunch.disabled = false;
            btnSyncOnly.disabled = false;
            subLine.style.color = '#FDA4AF';
            subLine.textContent = '⚠️ 插件刚更新重载过，请按 F5 刷新一次当前 Gemini 网页后再点击';
          }
        };

        btnLaunch.onclick = () => handleDispatch(true);
        btnSyncOnly.onclick = () => handleDispatch(false);

        btnGroup.appendChild(btnAudioOnly);
        btnGroup.appendChild(btnSyncOnly);
        btnGroup.appendChild(btnLaunch);
        bar.appendChild(infoDiv);
        bar.appendChild(btnGroup);

        if (pre.parentNode) {
          pre.parentNode.insertBefore(bar, pre);
        }
      }
    }

    let geminiScanTimer = null;
    const obs = new MutationObserver(() => {
      if (geminiScanTimer) clearTimeout(geminiScanTimer);
      geminiScanTimer = setTimeout(scanGeminiBlueprintCodeBlocks, 750);
    });
    obs.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(scanGeminiBlueprintCodeBlocks, 900);

    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || msg.type !== 'FILL_GEMINI_CHAT_INPUT') return false;
      const text = String(msg.reportText || '').trim();
      const editor =
        document.querySelector('rich-textarea div[contenteditable="true"]') ||
        document.querySelector('div.ql-editor[contenteditable="true"]') ||
        document.querySelector('div[role="textbox"][contenteditable="true"]') ||
        document.querySelector('textarea');
      if (!editor) {
        navigator.clipboard.writeText(text).catch(() => {});
        sendResponse({ ok: false, error: '未定位到 Gemini 输入框，已复制到剪贴板' });
        return true;
      }
      editor.focus();
      if (editor.tagName === 'TEXTAREA') {
        editor.value = text;
        editor.dispatchEvent(new InputEvent('input', { bubbles: true, data: text }));
      } else {
        try {
          const sel = window.getSelection();
          const range = document.createRange();
          range.selectNodeContents(editor);
          sel.removeAllRanges();
          sel.addRange(range);
          document.execCommand('insertText', false, text);
        } catch (_e) {
          editor.textContent = text;
          editor.dispatchEvent(new InputEvent('input', { bubbles: true, data: text }));
        }
      }
      if (msg.autoSend) {
        setTimeout(() => {
          const sendBtn =
            document.querySelector('button[aria-label*="Send"], button[aria-label*="发送"], button.send-button');
          if (sendBtn && !sendBtn.disabled) sendBtn.click();
        }, 220);
      }
      sendResponse({ ok: true });
      return true;
    });
    return;
  }

  if (window.__FLOW_STUDIO_AGENT_VER__ === AGENT_VER) return;
  window.__FLOW_STUDIO_AGENT_VER__ = AGENT_VER;

  const BAKED_CALIBRATION = ${bakedCalibrationJson};

  const ROLE_LABELS = {
    input: '提示词输入框',
    submit: '最右侧发送箭头 (→)',
    plusBtn: '左侧添加参考图 [+] 按钮',
    modeBtn: '右下角模式胶囊（如 视频·720p·15秒 / 图片）',
    extend: '视频详情页内的【延长 / Extend】按钮'
  };

  let pickingRole = null;
  let recordingMacroKey = null; // 'switchToImage' | 'switchToVideo' | 'clickExtend' | null
  let recordedMacroSteps = [];
  let suppressClickUntil = 0;
  let hoverBox = null;
  let hoverTag = null;
  let topBanner = null;
  let toastBox = null;

  const executionTrace = [];
  function pushTrace(stepMsg) {
    const ts = new Date().toISOString().slice(11, 19);
    executionTrace.push(\`[\${ts}] \${stepMsg}\`);
    if (executionTrace.length > 60) executionTrace.shift();
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function queryAllDeep(selector, root) {
    const base = root || document;
    const results = [];
    try {
      results.push(...Array.from(base.querySelectorAll(selector)));
    } catch (_e) {}
    const allNodes = base.querySelectorAll ? base.querySelectorAll('*') : [];
    for (let i = 0; i < allNodes.length; i++) {
      const sr = allNodes[i].shadowRoot;
      if (sr) {
        results.push(...queryAllDeep(selector, sr));
      }
    }
    return results;
  }

  function normalizeMediaUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed.startsWith('data:image/svg')) return '';
    if (trimmed.startsWith('blob:')) return trimmed;
    try {
      const u = new URL(trimmed, location.href);
      const cleanPath = u.pathname.replace(/=[a-zA-Z0-9_-]+$/, '');
      return u.origin + cleanPath;
    } catch (_e) {
      return trimmed.split('?')[0].replace(/=[a-zA-Z0-9_-]+$/, '');
    }
  }

  function extractNodeImageUrl(el) {
    if (!el) return '';
    if (el.tagName === 'IMG') {
      return el.currentSrc || el.getAttribute('src') || '';
    }
    const bg = window.getComputedStyle(el).backgroundImage || '';
    const m = bg.match(/url\\(["']?([^"')]+)["']?\\)/i);
    return m ? m[1] : '';
  }

  function isVisibleBox(el, minW = 14, minH = 14) {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    if (r.width < minW || r.height < minH) return false;
    if (r.bottom < 0 || r.top > window.innerHeight + 40) return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity || '1') > 0.04;
  }

  // 提取按钮的图标特征签名（Material Icon 连字如 arrow_forward / add + SVG path d 前缀 + rect 比例）
  // 彻底解决切换“图片/视频模式”时按钮同级序号 nth-of-type 变化导致误点旁边按钮的问题！
  function extractIconSig(el) {
    if (!el || !el.querySelectorAll) return '';
    const parts = [];
    const iconEls = Array.from(el.querySelectorAll('i, span, mat-icon, google-symbols, [class*="icon"], [class*="symbol"]'));
    for (const ic of iconEls) {
      const t = (ic.textContent || '').trim();
      if (/^[a-z0-9_]{2,24}$/.test(t)) {
        parts.push('lig:' + t);
        break;
      }
    }
    const rawTxt = (el.textContent || '').trim();
    if (parts.length === 0 && /^[a-z0-9_]{2,22}$/.test(rawTxt)) {
      parts.push('lig:' + rawTxt);
    }
    const firstPath = el.querySelector('svg path[d]');
    if (firstPath) {
      const d = (firstPath.getAttribute('d') || '').replace(/\\s+/g, ' ').trim().slice(0, 26);
      if (d) parts.push('path:' + d);
    }
    const firstRect = el.querySelector('svg rect');
    if (firstRect) {
      const w = Math.round(parseFloat(firstRect.getAttribute('width') || '0'));
      const h = Math.round(parseFloat(firstRect.getAttribute('height') || '0'));
      if (w > 0 && h > 0) parts.push(\`rect:\${w}x\${h}\`);
    }
    return parts.join('|');
  }

  function isEditableElement(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName;
    if (tag === 'TEXTAREA') return true;
    if (tag === 'INPUT') {
      const t = (el.getAttribute('type') || 'text').toLowerCase();
      return !['button', 'submit', 'checkbox', 'radio', 'file', 'hidden', 'range', 'color'].includes(t);
    }
    if (el.isContentEditable) return true;
    const ce = (el.getAttribute('contenteditable') || '').toLowerCase();
    if (ce === 'true' || ce === 'plaintext-only') return true;
    if ((el.getAttribute('role') || '').toLowerCase() === 'textbox') return true;
    return false;
  }

  function readEditableText(el) {
    if (!el) return '';
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      return String(el.value || '');
    }
    return String(el.innerText || el.textContent || '');
  }

  function isButtonLike(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName;
    if (tag === 'BUTTON') return true;
    const role = (el.getAttribute('role') || '').toLowerCase();
    if (['button', 'menuitem', 'menuitemradio', 'option', 'radio', 'tab'].includes(role)) return true;
    if (tag === 'INPUT' && ['submit', 'button'].includes((el.getAttribute('type') || '').toLowerCase())) return true;
    return false;
  }

  function getCenterCoords(el) {
    const r = el.getBoundingClientRect();
    return {
      x: Math.round(r.left + r.width / 2),
      y: Math.round(r.top + r.height / 2),
      w: Math.round(r.width),
      h: Math.round(r.height)
    };
  }

  function askBackground(payload) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(payload, (resp) => {
          if (chrome.runtime.lastError) resolve(null);
          else resolve(resp || null);
        });
      } catch (_e) {
        resolve(null);
      }
    });
  }

  // v7.4.2 视口定锚预热：在读取任何底部按钮/输入框 getBoundingClientRect() 前先完成 CDP 挂载与 ~40px 调试横幅重排，
  // 彻底根治「未挂载前测旧坐标 -> 挂载瞬间视口高度缩减 40px -> 首击落到底部空白区失手需点重试」的竞态 Bug！
  async function ensureCdpViewportReady(useCdp = true) {
    if (!useCdp) return { ok: false, cdpAvailable: false };
    const warm = await askBackground({ type: 'CDP_PREWARM' });
    if (warm && warm.ok && warm.newlyAttached) {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await sleep(80);
    }
    return warm || { ok: false, cdpAvailable: false };
  }

  // 优先调用 background 的 CDP 硬件级真实鼠标点击（isTrusted: true），不可用时优雅降级到原生 click()
  async function smartHardwareOrDomClick(el, useCdp = true) {
    if (!el) return false;
    if (useCdp) {
      await ensureCdpViewportReady(true);
    }
    el.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    const c = getCenterCoords(el);
    if (useCdp) {
      const cdpRes = await askBackground({ type: 'CDP_REAL_CLICK', x: c.x, y: c.y });
      if (cdpRes && cdpRes.ok) {
        pushTrace(\`CDP真实点击 \${describeElementShort(el)} @(\${c.x},\${c.y})\`);
        return true;
      }
    }
    if (typeof el.click === 'function') {
      el.click();
    } else {
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, view: window, detail: 1, clientX: c.x, clientY: c.y }));
    }
    pushTrace(\`DOM降级点击 \${describeElementShort(el)} @(\${c.x},\${c.y})\`);
    return true;
  }

  function dispatchEscapeEverywhere(extraNode) {
    const evDown = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true, composed: true });
    const evUp = new KeyboardEvent('keyup', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true, composed: true });
    const targets = [extraNode, document.activeElement, document.body, document.documentElement, document, window].filter(Boolean);
    for (const t of targets) {
      try { t.dispatchEvent(evDown); t.dispatchEvent(evUp); } catch (_e) {}
    }
  }

  function resolveTargetAtPoint(rawEl, clientX, clientY, role) {
    if (role === 'input') {
      if (isEditableElement(rawEl)) return rawEl;
      let cur = rawEl;
      for (let depth = 0; cur && depth < 5; depth++) {
        if (isEditableElement(cur)) return cur;
        cur = cur.parentElement || (cur.getRootNode && cur.getRootNode().host) || null;
      }
      let box = rawEl;
      for (let depth = 0; box && box !== document.body && depth < 4; depth++) {
        const rect = box.getBoundingClientRect ? box.getBoundingClientRect() : null;
        if (rect && rect.height > 18 && rect.height < 280) {
          const inner = queryAllDeep('textarea, [contenteditable="true"], [contenteditable="plaintext-only"], [role="textbox"], input[type="text"]', box);
          const visible = inner.filter((n) => isVisibleBox(n, 40, 12));
          if (visible[0]) return visible[0];
        }
        box = box.parentElement;
      }
      const candidates = queryAllDeep('textarea, [contenteditable="true"], [contenteditable="plaintext-only"], [role="textbox"], input[type="text"]');
      for (const c of candidates) {
        const r = c.getBoundingClientRect();
        if (r.width > 40 && r.height > 12 && clientX >= r.left - 24 && clientX <= r.right + 24 && clientY >= r.top - 24 && clientY <= r.bottom + 24) {
          return c;
        }
      }
      return rawEl;
    } else {
      if (isButtonLike(rawEl)) return rawEl;
      if (rawEl && rawEl.closest) {
        const ancestorBtn = rawEl.closest('button, [role="button"], [role="menuitem"], [role="menuitemradio"], [role="tab"], [role="radio"], [role="option"]');
        if (ancestorBtn) return ancestorBtn;
      }
      const allBtns = queryAllDeep('button, [role="button"], [role="menuitem"], [role="tab"], [role="radio"], [role="option"]');
      let best = null;
      let bestArea = Infinity;
      for (const b of allBtns) {
        const r = b.getBoundingClientRect();
        if (r.width >= 14 && r.height >= 14 && clientX >= r.left - 8 && clientX <= r.right + 8 && clientY >= r.top - 8 && clientY <= r.bottom + 8) {
          const area = r.width * r.height;
          if (area < bestArea) {
            best = b;
            bestArea = area;
          }
        }
      }
      return best || rawEl;
    }
  }

  function buildElementBinding(el) {
    if (!el || el === document.body) return null;
    const rect = el.getBoundingClientRect();
    let selector = '';
    if (el.id && !/\\d{5,}/.test(el.id)) {
      selector = '#' + CSS.escape(el.id);
    } else if (el.getAttribute('placeholder')) {
      selector = \`\${el.tagName.toLowerCase()}[placeholder="\${el.getAttribute('placeholder').replace(/"/g, '\\\\"')}"]\`;
    } else if (el.getAttribute('aria-label')) {
      selector = \`\${el.tagName.toLowerCase()}[aria-label="\${el.getAttribute('aria-label').replace(/"/g, '\\\\"')}"]\`;
    } else if (el.getAttribute('data-testid')) {
      selector = \`[data-testid="\${el.getAttribute('data-testid').replace(/"/g, '\\\\"')}"]\`;
    } else if (!(el.getRootNode() instanceof ShadowRoot)) {
      const path = [];
      let cur = el;
      while (cur && cur.nodeType === 1 && cur !== document.documentElement && path.length < 20) {
        if (cur.id && !/\\d{5,}/.test(cur.id)) {
          path.unshift('#' + CSS.escape(cur.id));
          break;
        }
        let seg = cur.tagName.toLowerCase();
        if (cur === document.body) {
          path.unshift('body');
          break;
        }
        if (cur.parentElement) {
          const siblings = Array.from(cur.parentElement.children).filter((c) => c.tagName === cur.tagName);
          if (siblings.length > 1) {
            seg += \`:nth-of-type(\${siblings.indexOf(cur) + 1})\`;
          }
        }
        path.unshift(seg);
        cur = cur.parentElement;
      }
      selector = path.join(' > ');
    }

    return {
      ver: 3,
      selector,
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute('role') || '',
      placeholder: el.getAttribute('placeholder') || '',
      ariaLabel: el.getAttribute('aria-label') || '',
      iconSig: extractIconSig(el),
      textHint: (el.textContent || '').trim().slice(0, 28),
      rx: Number(((rect.left + rect.width / 2) / Math.max(1, window.innerWidth)).toFixed(4)),
      ry: Number(((rect.top + rect.height / 2) / Math.max(1, window.innerHeight)).toFixed(4)),
    };
  }

  function describeElementShort(el) {
    if (!el || !el.tagName) return '未知元素';
    const tag = el.tagName.toLowerCase();
    const sig = extractIconSig(el);
    const label = el.getAttribute('placeholder') || el.getAttribute('aria-label') || (el.textContent || '').trim().slice(0, 18) || sig;
    return label ? \`<\${tag}> "\${label}"\` : \`<\${tag}>\`;
  }

  function ensurePickerOverlays() {
    if (!hoverBox) {
      hoverBox = document.createElement('div');
      hoverBox.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483646;border:2.5px solid #38BDF8;background:rgba(56,189,248,0.18);box-shadow:0 0 0 2px rgba(15,23,42,0.65),0 0 18px rgba(56,189,248,0.55);border-radius:8px;transition:all 45ms ease;display:none;';
      document.documentElement.appendChild(hoverBox);
    }
    if (!hoverTag) {
      hoverTag = document.createElement('div');
      hoverTag.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;background:#0284C7;color:#FFFFFF;font:600 12px/1.4 -apple-system,BlinkMacSystemFont,"Microsoft YaHei",sans-serif;padding:3px 8px;border-radius:4px;box-shadow:0 4px 12px rgba(0,0,0,0.45);white-space:nowrap;display:none;';
      document.documentElement.appendChild(hoverTag);
    }
    if (!topBanner) {
      topBanner = document.createElement('div');
      topBanner.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#0F172A;color:#F8FAFC;border:2px solid #38BDF8;padding:10px 18px;border-radius:10px;font:600 13px/1.5 -apple-system,BlinkMacSystemFont,"Microsoft YaHei",sans-serif;box-shadow:0 12px 32px rgba(0,0,0,0.65);display:none;pointer-events:none;text-align:center;';
      document.documentElement.appendChild(topBanner);
    }
  }

  const isStealthFlowHost = /(^|\.)flow\.google\.com$|labs\.google/i.test(location.hostname);

  function showPageToast(text, isError) {
    // v6.4 无痕防风控铁律：在 Google Flow 页面上严禁向 document 注入任何悬浮 div 节点，防止触发「修改页面的浏览器扩展程序可能会导致问题」！所有状态统一由浏览器独立侧边栏呈现。
    if (isStealthFlowHost && !pickingRole && !recordingMacroKey) {
      pushTrace((isError ? '[提示-ERR] ' : '[提示] ') + String(text || ''));
      return;
    }
    if (!toastBox) {
      toastBox = document.createElement('div');
      toastBox.style.cssText = 'position:fixed;top:18px;left:50%;transform:translateX(-50%);z-index:2147483647;padding:10px 20px;border-radius:8px;font:700 13px/1.4 -apple-system,BlinkMacSystemFont,"Microsoft YaHei",sans-serif;box-shadow:0 10px 28px rgba(0,0,0,0.55);pointer-events:none;transition:opacity 0.25s ease;max-width:86vw;';
      document.documentElement.appendChild(toastBox);
    }
    toastBox.style.background = isError ? '#991B1B' : '#065F46';
    toastBox.style.color = '#FFFFFF';
    toastBox.style.border = isError ? '1.5px solid #F87171' : '1.5px solid #34D399';
    toastBox.textContent = text;
    toastBox.style.display = 'block';
    toastBox.style.opacity = '1';
    clearTimeout(toastBox.__timer);
    toastBox.__timer = setTimeout(() => {
      if (toastBox) toastBox.style.display = 'none';
    }, 3600);
  }

  function stopPickMode() {
    pickingRole = null;
    if (hoverBox) hoverBox.style.display = 'none';
    if (hoverTag) hoverTag.style.display = 'none';
    if (topBanner && !recordingMacroKey) topBanner.style.display = 'none';
  }

  function stopMacroRecordMode() {
    recordingMacroKey = null;
    if (topBanner && !pickingRole) topBanner.style.display = 'none';
  }

  window.addEventListener('keydown', (e) => {
    if (pickingRole && e.key === 'Escape') {
      stopPickMode();
      showPageToast('已取消点选绑定', true);
      try { chrome.runtime.sendMessage({ type: 'PICK_CANCELLED' }); } catch (_err) {}
    }
  }, true);

  window.addEventListener('pointermove', (e) => {
    if (!pickingRole) return;
    ensurePickerOverlays();
    const raw = (e.composedPath && e.composedPath()[0]) || e.target;
    const resolved = resolveTargetAtPoint(raw, e.clientX, e.clientY, pickingRole);
    if (!resolved || !resolved.getBoundingClientRect) return;
    const r = resolved.getBoundingClientRect();
    hoverBox.style.display = 'block';
    hoverBox.style.left = Math.max(0, r.left - 2) + 'px';
    hoverBox.style.top = Math.max(0, r.top - 2) + 'px';
    hoverBox.style.width = Math.max(16, r.width + 4) + 'px';
    hoverBox.style.height = Math.max(16, r.height + 4) + 'px';

    hoverTag.style.display = 'block';
    hoverTag.textContent = \`点击绑定【\${ROLE_LABELS[pickingRole] || pickingRole}】：\${describeElementShort(resolved)}\`;
    hoverTag.style.left = Math.min(window.innerWidth - 280, Math.max(8, r.left)) + 'px';
    hoverTag.style.top = (r.top > 34 ? r.top - 30 : r.bottom + 6) + 'px';
  }, true);

  window.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;

    // 模式 A：示教动作宏录制模式（不拦截用户真实点击！让网页菜单正常弹开切换，同时完整记录每一步特征指纹与相对坐标）
    if (recordingMacroKey) {
      const raw = (e.composedPath && e.composedPath()[0]) || e.target;
      const targetBtn = resolveTargetAtPoint(raw, e.clientX, e.clientY, 'macroStep');
      const binding = buildElementBinding(targetBtn);
      if (binding) {
        const stepObj = {
          stepIndex: recordedMacroSteps.length + 1,
          ...binding,
          clickX: Math.round(e.clientX),
          clickY: Math.round(e.clientY),
          desc: describeElementShort(targetBtn)
        };
        recordedMacroSteps.push(stepObj);
        ensurePickerOverlays();
        topBanner.style.display = 'block';
        topBanner.style.borderColor = '#F43F5E';
        topBanner.innerHTML = \`🔴 已录制第 <b>\${recordedMacroSteps.length}</b> 步：\${stepObj.desc} —— 选完后请在侧边栏点击「⏹ 保存录制」！\`;
        try {
          chrome.runtime.sendMessage({
            type: 'MACRO_STEP_RECORDED',
            macroKey: recordingMacroKey,
            count: recordedMacroSteps.length,
            lastDesc: stepObj.desc
          });
        } catch (_err) {}
      }
      return;
    }

    // 模式 B：单控件点选绑定模式（拦截点击防止误触发发送）
    if (!pickingRole) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    suppressClickUntil = Date.now() + 450;

    const raw = (e.composedPath && e.composedPath()[0]) || e.target;
    const resolved = resolveTargetAtPoint(raw, e.clientX, e.clientY, pickingRole);
    const binding = buildElementBinding(resolved);
    const hostKey = location.hostname || 'local';
    const doneRole = pickingRole;
    const desc = describeElementShort(resolved);

    stopPickMode();

    if (!binding) {
      showPageToast('未能识别该位置元素，请重试', true);
      return;
    }

    try {
      chrome.storage.local.get(['siteBindingsV2'], (res) => {
        const map = res.siteBindingsV2 || {};
        map[hostKey] = { ...(map[hostKey] || {}), [doneRole]: binding };
        chrome.storage.local.set({ siteBindingsV2: map });
      });
      chrome.runtime.sendMessage({
        type: 'PICK_COMPLETED',
        role: doneRole,
        binding,
        desc,
        host: hostKey
      });
    } catch (_err) {}

    showPageToast(\`✅ 已成功绑定【\${ROLE_LABELS[doneRole] || doneRole}】(\${desc})！\`, false);
  }, true);

  window.addEventListener('click', (e) => {
    if (pickingRole || Date.now() < suppressClickUntil) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    }
  }, true);

  function isWithinSavedProximity(el, binding, maxDistPx = 250) {
    if (!el || !binding || typeof binding !== 'object') return true;
    if (typeof binding.rx !== 'number' || typeof binding.ry !== 'number') return true;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const tx = binding.rx * window.innerWidth;
    const ty = binding.ry * window.innerHeight;
    return Math.abs(cy - ty) <= maxDistPx && Math.abs(cx - tx) <= maxDistPx * 1.45;
  }

  function matchesSavedIconSignature(el, binding, role) {
    if (!binding || typeof binding !== 'object' || !binding.iconSig) return true;
    // 模式胶囊文字随图片/视频切换会变化，不强制要求 iconSig 恒定；但发送键(→)与[+]键图标恒定，必须校验防错位！
    if (role !== 'submit' && role !== 'plusBtn') return true;
    const curSig = extractIconSig(el);
    if (!curSig) return false;
    return curSig === binding.iconSig || curSig.split('|')[0] === binding.iconSig.split('|')[0];
  }

  function findElementFromBinding(binding, role) {
    if (!binding) return null;
    const sel = typeof binding === 'string' ? binding : binding.selector;
    if (sel) {
      try {
        const matches = queryAllDeep(sel).filter(
          (n) => isVisibleBox(n, 10, 10) && isWithinSavedProximity(n, binding, 230) && matchesSavedIconSignature(n, binding, role)
        );
        if (matches.length === 1) return matches[0];
        if (matches.length > 1 && typeof binding === 'object' && typeof binding.rx === 'number') {
          const tx = binding.rx * window.innerWidth;
          const ty = binding.ry * window.innerHeight;
          matches.sort((a, b) => {
            const ra = a.getBoundingClientRect();
            const rb = b.getBoundingClientRect();
            return Math.hypot(ra.left + ra.width / 2 - tx, ra.top + ra.height / 2 - ty) -
              Math.hypot(rb.left + rb.width / 2 - tx, rb.top + rb.height / 2 - ty);
          });
          return matches[0];
        }
      } catch (_e) {}
    }
    if (typeof binding === 'object') {
      const pool = role === 'input'
        ? queryAllDeep('textarea, [contenteditable="true"], [contenteditable="plaintext-only"], [role="textbox"], input[type="text"]')
        : queryAllDeep('button, [role="button"], [role="menuitem"], [role="tab"], [role="radio"], [role="option"]');
      if (binding.placeholder) {
        const byPh = pool.find((el) => el.getAttribute('placeholder') === binding.placeholder && isVisibleBox(el, 10, 10));
        if (byPh) return byPh;
      }
      if (binding.iconSig && (role === 'submit' || role === 'plusBtn')) {
        const bySig = pool.filter((el) => isVisibleBox(el, 12, 12) && isWithinSavedProximity(el, binding, 280) && matchesSavedIconSignature(el, binding, role));
        if (bySig.length === 1) return bySig[0];
      }
      if (binding.ariaLabel) {
        const byAria = pool.find((el) => el.getAttribute('aria-label') === binding.ariaLabel && isVisibleBox(el, 10, 10) && isWithinSavedProximity(el, binding, 280));
        if (byAria) return byAria;
      }
      if (role !== 'submit' && typeof binding.rx === 'number' && typeof binding.ry === 'number') {
        const targetX = binding.rx * window.innerWidth;
        const targetY = binding.ry * window.innerHeight;
        let closest = null;
        let minDist = 165;
        for (const el of pool) {
          if (!isVisibleBox(el, 12, 12)) continue;
          const r = el.getBoundingClientRect();
          const dist = Math.hypot(r.left + r.width / 2 - targetX, r.top + r.height / 2 - targetY);
          if (dist < minDist) {
            minDist = dist;
            closest = el;
          }
        }
        if (closest) return closest;
      }
    }
    return null;
  }

  function isInsideSidenav(el) {
    if (!el || !el.closest) return false;
    if (el.closest('mat-sidenav, flow-project-nav-list, flow-sidenav-collapse-item, aside')) return true;
    const navAnc = el.closest('nav');
    if (navAnc && navAnc.getBoundingClientRect) {
      const nr = navAnc.getBoundingClientRect();
      // 仅将纵向侧边导航栏视作 sidenav，绝不误伤顶部横向面包屑/返回顶栏！
      if (nr.height > 140 && nr.width < 420) return true;
    }
    const sig = extractIconSig(el);
    return sig.includes('left_panel_close') || sig.includes('left_panel_open');
  }

  function isFlowAgentToggleBtn(el) {
    if (!el) return false;
    const t = ((el.textContent || '') + ' ' + (el.getAttribute('aria-label') || '') + ' ' + extractIconSig(el)).toLowerCase();
    return t.includes('flow 智能体') || t.includes('智能体') || t.includes('flow agent') || t.includes('spark_off') || t.includes('lig:spark');
  }

  function autoFindInput(binding) {
    // 0A. 若当前打开了视频详情页或延长浮层 (.cdk-overlay-pane / [role="dialog"])，且浮层内部含专属输入框，优先锁定顶层浮层输入框！
    // 这样既能精准写入延长指令，也能防止 getOpenFloatingOverlays 误将详情页当作遮挡弹窗关掉！
    const modalPanes = queryAllDeep('.cdk-overlay-pane, [role="dialog"], [aria-modal="true"]').filter(
      (p) => isVisibleBox(p, 180, 60) && !isInsideSidenav(p)
    );
    for (let i = modalPanes.length - 1; i >= 0; i--) {
      const innerInputs = queryAllDeep(
        '[role="textbox"], textarea, [contenteditable="true"], [contenteditable="plaintext-only"]',
        modalPanes[i]
      ).filter((el) => {
        if (!isVisibleBox(el, 40, 14) || isInsideSidenav(el)) return false;
        const hint = ((el.getAttribute('placeholder') || '') + ' ' + (el.getAttribute('aria-label') || '')).toLowerCase();
        return !hint.includes('搜索') && !hint.includes('search') && !hint.includes('重命名') && !hint.includes('rename');
      });
      if (innerInputs.length > 0) return innerInputs[innerInputs.length - 1];
    }

    // 0B. 最高优先级：Google Flow 实测 DOM X光快照锁定选择器（兼容主画布、延续镜头续接框与详情输入框）
    const exactFlowInputs = queryAllDeep(
      'div[role="textbox"][aria-label*="延续"], div[role="textbox"][aria-label*="接下来"], div[role="textbox"][aria-label*="延长"], [role="textbox"][aria-label*="Continue" i], [role="textbox"][aria-label*="What happens next" i], [role="textbox"][aria-label*="Extend" i], div[role="textbox"][aria-label="您希望创作什么？"], [role="textbox"][aria-label*="您希望创作什么"], [role="textbox"][aria-label*="What do you want to create" i], div[role="textbox"][aria-label*="新片段"], div[role="textbox"][aria-label*="下一片段"], div[role="textbox"][aria-label*="镜头"], div[role="textbox"][aria-label*="描述如何编辑此视频"], textarea[placeholder*="您希望创作什么"]'
    ).filter((el) => isVisibleBox(el, 40, 14) && !isInsideSidenav(el));
    if (exactFlowInputs[0]) return exactFlowInputs[0];

    const bound = findElementFromBinding(binding, 'input');
    if (bound && !isInsideSidenav(bound)) {
      const ph = ((bound.getAttribute('placeholder') || '') + ' ' + (bound.getAttribute('aria-label') || '')).toLowerCase();
      if (!ph.includes('搜索') && !ph.includes('search')) return bound;
    }

    if (BAKED_CALIBRATION) {
      if (BAKED_CALIBRATION.inputAriaLabel) {
        const byAria = queryAllDeep('[role="textbox"], textarea, [contenteditable="true"]').find(
          (el) => el.getAttribute('aria-label') === BAKED_CALIBRATION.inputAriaLabel && isVisibleBox(el, 40, 14)
        );
        if (byAria) return byAria;
      }
      if (BAKED_CALIBRATION.inputPlaceholder) {
        const byCal = queryAllDeep('textarea, [contenteditable="true"], [role="textbox"], input[type="text"]').find(
          (el) => el.getAttribute('placeholder') === BAKED_CALIBRATION.inputPlaceholder && isVisibleBox(el, 40, 14)
        );
        if (byCal) return byCal;
      }
    }

    const all = queryAllDeep('textarea, [contenteditable="true"], [contenteditable="plaintext-only"], [role="textbox"], input[type="text"]');
    const filtered = all.filter((el) => {
      if (!isVisibleBox(el, 40, 14) || isInsideSidenav(el)) return false;
      const hint = ((el.getAttribute('placeholder') || '') + ' ' + (el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('type') || '')).toLowerCase();
      if (hint.includes('搜索') || hint.includes('search')) return false;
      const r = el.getBoundingClientRect();
      if (el.tagName === 'INPUT' && r.top < 85) return false;
      return true;
    });

    for (const el of filtered) {
      const hint = (el.getAttribute('placeholder') || el.getAttribute('aria-label') || '').toLowerCase();
      if (hint.includes('延续') || hint.includes('接下来') || hint.includes('延长') || hint.includes('创作') || hint.includes('描述') || hint.includes('提示') || hint.includes('想法') || hint.includes('continue') || hint.includes('next') || hint.includes('create') || hint.includes('prompt') || hint.includes('describe')) {
        return el;
      }
    }
    const wide = filtered.filter((el) => isVisibleBox(el, 130, 16));
    return wide[wide.length - 1] || filtered[filtered.length - 1] || null;
  }

  function isModeCapsuleLike(el) {
    if (!el || !el.getBoundingClientRect || isInsideSidenav(el) || isFlowAgentToggleBtn(el)) return false;
    const aria = (el.getAttribute('aria-label') || '').toLowerCase();
    if (aria === '设置触发器' || aria.includes('设置触发器') || aria.includes('settings trigger')) return true;
    const t = ((el.textContent || '') + ' ' + aria + ' ' + (el.getAttribute('title') || '')).toLowerCase();
    const sig = extractIconSig(el);
    if (
      t.includes('720p') || t.includes('1080p') || t.includes('15秒') || t.includes('15 秒') || t.includes('8秒') || t.includes('8 秒') ||
      t.includes('crop_square') || t.includes('crop_landscape') || t.includes('crop_portrait') || t.includes('crop_16_9') || t.includes('crop_9_16') ||
      /\\bx[1234]\\b/.test(t) || t.includes('16:9') || t.includes('9:16') || sig.includes('rect:') ||
      ((t.includes('视频') || t.includes('图片') || t.includes('图像') || t.includes('video') || t.includes('image') || t.includes('imagen') || t.includes('banana') || t.includes('veo')) &&
        (t.includes('·') || t.includes('设置') || t.includes('setting') || t.includes('mode') || el.getBoundingClientRect().width >= 66))
    ) {
      return true;
    }
    return false;
  }

  function autoFindPlusButton(inputEl, binding) {
    // 0. 最高优先级：Google Flow 实测选择器 button[aria-label="在提示框中添加素材"]
    const exactPlus = queryAllDeep(
      'button[aria-label="在提示框中添加素材"], button[aria-label*="在提示框中添加"], button[aria-label*="添加素材"], button[aria-label*="Add media to prompt" i], button[aria-label*="Add ingredient" i]'
    ).filter((b) => isVisibleBox(b, 16, 16) && !isInsideSidenav(b));
    if (exactPlus[0]) return exactPlus[0];

    const bound = findElementFromBinding(binding, 'plusBtn');
    if (bound && !isInsideSidenav(bound) && !isModeCapsuleLike(bound) && !isFlowAgentToggleBtn(bound)) {
      if (!inputEl || Math.abs(bound.getBoundingClientRect().top - inputEl.getBoundingClientRect().top) < 175) {
        return bound;
      }
    }

    const btns = queryAllDeep('button, [role="button"]').filter((b) => isVisibleBox(b, 16, 16) && !isInsideSidenav(b));
    if (BAKED_CALIBRATION && BAKED_CALIBRATION.plusAriaLabel) {
      const byAria = btns.find((b) => b.getAttribute('aria-label') === BAKED_CALIBRATION.plusAriaLabel);
      if (byAria) return byAria;
    }
    if (BAKED_CALIBRATION && BAKED_CALIBRATION.plusIconSig) {
      const byCal = btns.find((b) => extractIconSig(b) === BAKED_CALIBRATION.plusIconSig);
      if (byCal) return byCal;
    }

    if (inputEl) {
      const ir = inputEl.getBoundingClientRect();
      const leftNear = btns.filter((b) => {
        const br = b.getBoundingClientRect();
        const txt = ((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '') + ' ' + extractIconSig(b)).toLowerCase();
        const isNearLeft = Math.abs((br.top + br.height / 2) - (ir.top + ir.height / 2)) < 110 && (br.left + br.width / 2) <= (ir.left + 95);
        return isNearLeft && (txt.includes('+') || txt.includes('add') || txt.includes('添加') || txt.includes('参考') || txt.includes('ingredient') || txt.trim() === '');
      });
      if (leftNear[0]) return leftNear[0];
    }
    return btns.find((b) => {
      const t = ((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '')).toLowerCase();
      return t.trim() === '+' || t.includes('ingredient') || t.includes('参考图') || t.includes('添加素材');
    }) || null;
  }

  function autoFindModeCapsuleButton(inputEl, binding) {
    // 0. 最高优先级：Google Flow 实测选择器 button[aria-label="设置触发器"]（排除顶栏全局齿轮按钮）
    const exactMode = queryAllDeep(
      'button[aria-label="设置触发器"], button[aria-label*="设置触发器"], button[aria-label*="生成设置"], button[aria-label*="创作设置"], button[aria-label="Settings trigger" i], button[aria-label*="Generation settings" i], button[aria-label*="Output settings" i], button[aria-label*="Model settings" i]'
    ).filter((b) => isVisibleBox(b, 32, 16) && !isInsideSidenav(b) && !isGlobalHeaderOrAccountControl(b));
    if (exactMode[0]) return exactMode[0];

    const bound = findElementFromBinding(binding, 'modeBtn');
    if (bound && isVisibleBox(bound, 36, 16) && !isInsideSidenav(bound) && !isFlowAgentToggleBtn(bound) && !isGlobalHeaderOrAccountControl(bound)) return bound;

    const btns = queryAllDeep('button, [role="button"]').filter((b) => isVisibleBox(b, 42, 18) && !isInsideSidenav(b) && !isGlobalHeaderOrAccountControl(b));
    if (inputEl) {
      const ir = inputEl.getBoundingClientRect();
      const nearCapsules = btns.filter((b) => {
        const br = b.getBoundingClientRect();
        return Math.abs((br.top + br.height / 2) - (ir.top + ir.height / 2)) < 130 && isModeCapsuleLike(b);
      });
      if (nearCapsules[0]) return nearCapsules[0];
    }
    for (const b of btns) {
      if (isModeCapsuleLike(b)) return b;
    }
    return null;
  }

  function hasExplicitSendSemantics(btn) {
    if (!btn || isFlowAgentToggleBtn(btn) || isInsideSidenav(btn)) return false;
    const t = ((btn.textContent || '') + ' ' + (btn.getAttribute('aria-label') || '') + ' ' + (btn.getAttribute('title') || '') + ' ' + extractIconSig(btn)).toLowerCase();
    return (
      t.includes('开始生成') ||
      t.includes('arrow_forward') ||
      t.includes('arrow_upward') ||
      t.includes('send') ||
      t.includes('发送') ||
      t.includes('立即生成') ||
      t.includes('生成视频') ||
      t.includes('提交') ||
      t.includes('创建') ||
      btn.getAttribute('type') === 'submit'
    );
  }

  // v3.1 黄金空间与语义双重防错位准则：
  // 明确排除左侧 mat-sidenav 收起键与中间的 button[aria-label="Flow 智能体"] (spark_off)，精准锁定最右侧 button[aria-label="开始生成"] (arrow_forward)！
  function isValidPromptBarSubmitCandidate(btn, inputEl, modeBtn, plusBtn) {
    if (!btn || !isVisibleBox(btn, 16, 16)) return false;
    if (isInsideSidenav(btn) || isFlowAgentToggleBtn(btn)) return false;
    if (btn === modeBtn || btn === plusBtn || isModeCapsuleLike(btn)) return false;
    const bAria = (btn.getAttribute('aria-label') || '').toLowerCase();
    if (bAria.includes('选择模型') || bAria.includes('model family') || bAria.includes('移离片段边缘') || bAria === '添加片段') return false;
    const br = btn.getBoundingClientRect();
    if (inputEl) {
      const ir = inputEl.getBoundingClientRect();
      if (ir.top > 180 && br.top < 95) return false;
      if (br.bottom < ir.top - 75 || br.top > ir.bottom + 85) return false;
      if ((br.left + br.width / 2) < ir.left + Math.min(80, ir.width * 0.25)) return false;
    }
    if (modeBtn && !hasExplicitSendSemantics(btn)) {
      const mr = modeBtn.getBoundingClientRect();
      const sameRowAsCapsule = Math.abs((br.top + br.height / 2) - (mr.top + mr.height / 2)) < 75;
      if (sameRowAsCapsule && (br.left + br.width / 2) < mr.right - 10) {
        return false;
      }
    }
    return true;
  }

  function autoFindSubmit(inputEl, binding) {
    const modeBtn = autoFindModeCapsuleButton(inputEl, null);
    const plusBtn = autoFindPlusButton(inputEl, null);

    // 0A. 若当前 inputEl 位于视频详情或延长对话框 (.cdk-overlay-pane / [role="dialog"]) 内，优先在该对话框内寻找与输入框同栏的提交键！
    const hostDialog = inputEl && inputEl.closest ? inputEl.closest('.cdk-overlay-pane, [role="dialog"], [aria-modal="true"]') : null;
    if (hostDialog && isVisibleBox(hostDialog, 180, 60)) {
      const dialogBtns = queryAllDeep('button, [role="button"]', hostDialog)
        .filter((b) => isValidPromptBarSubmitCandidate(b, inputEl, modeBtn, plusBtn))
        .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
      const dialogSend = dialogBtns.find((b) => hasExplicitSendSemantics(b));
      if (dialogSend) return dialogSend;
      if (dialogBtns.length > 0) return dialogBtns[dialogBtns.length - 1];
    }

    // 0B. 最高优先级：Google Flow 实测选择器 button[aria-label="开始生成"]
    const exactSubmit = queryAllDeep(
      'button[aria-label="开始生成"], button[aria-label*="开始生成"], button[aria-label="Start generating" i], button[aria-label="Generate" i]'
    ).filter((b) => isValidPromptBarSubmitCandidate(b, inputEl, modeBtn, plusBtn));
    if (exactSubmit[0]) return exactSubmit[0];

    // 1. 校验 X光校准器烤入的精确 ariaLabel 或 SVG 签名
    if (BAKED_CALIBRATION && BAKED_CALIBRATION.submitAriaLabel) {
      const byAria = queryAllDeep('button, [role="button"]').find(
        (b) => b.getAttribute('aria-label') === BAKED_CALIBRATION.submitAriaLabel && isValidPromptBarSubmitCandidate(b, inputEl, modeBtn, plusBtn)
      );
      if (byAria) return byAria;
    }
    if (BAKED_CALIBRATION && BAKED_CALIBRATION.submitIconSig) {
      const byCal = queryAllDeep('button, [role="button"]').find(
        (b) => extractIconSig(b) === BAKED_CALIBRATION.submitIconSig && isValidPromptBarSubmitCandidate(b, inputEl, modeBtn, plusBtn)
      );
      if (byCal) return byCal;
    }

    // 2. 校验用户点选绑定的按钮
    const bound = findElementFromBinding(binding, 'submit');
    if (bound && isValidPromptBarSubmitCandidate(bound, inputEl, modeBtn, plusBtn)) {
      if (binding && binding.ver >= 3) return bound;
      if (hasExplicitSendSemantics(bound)) return bound;
    }

    // 3. 在底部输入栏右侧区域智能锁定最右侧的发送箭头 (→)
    const btns = queryAllDeep('button, [role="button"]').filter((b) =>
      isValidPromptBarSubmitCandidate(b, inputEl, modeBtn, plusBtn)
    );

    if (inputEl) {
      const ir = inputEl.getBoundingClientRect();
      const rightBarBtns = btns
        .filter((b) => {
          const br = b.getBoundingClientRect();
          return br.bottom >= ir.top - 55 && br.top <= ir.bottom + 75 && (br.left + br.width / 2) > (ir.left + ir.width * 0.45);
        })
        .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);

      const explicitSend = rightBarBtns.find((b) => hasExplicitSendSemantics(b));
      if (explicitSend) return explicitSend;
      if (rightBarBtns.length > 0) return rightBarBtns[rightBarBtns.length - 1];
    }

    return btns.find((b) => hasExplicitSendSemantics(b)) || null;
  }

  function getOpenFloatingOverlays(inputEl) {
    const candidates = queryAllDeep(
      '.cdk-overlay-pane, [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [aria-modal="true"], [data-radix-popper-content-wrapper], .mat-mdc-menu-panel, .mat-mdc-select-panel'
    );
    const seen = new Set();
    return candidates.filter((el) => {
      if (seen.has(el)) return false;
      seen.add(el);
      if (!isVisibleBox(el, 56, 34)) return false;
      if (isInsideSidenav(el)) return false;
      if (el.getAttribute('aria-hidden') === 'true' || el.getAttribute('data-state') === 'closed') return false;
      // 若某个子元素已在一个可见的 .cdk-overlay-pane 内部，统一以顶层 .cdk-overlay-pane 为准，避免重复计入
      const parentPane = el.parentElement && el.parentElement.closest ? el.parentElement.closest('.cdk-overlay-pane') : null;
      if (parentPane && isVisibleBox(parentPane, 56, 34)) return false;

      const tag = (el.tagName || '').toLowerCase();
      if (tag === 'aside' || tag === 'nav' || tag === 'header' || tag === 'footer' || el.getAttribute('role') === 'navigation') return false;
      // v3.7 排除顶部/右上角非阻塞消息吐司（如 mat-snack-bar-container），防止将通知条上的「关闭」按钮误判为遮挡菜单！
      if (
        tag === 'mat-snack-bar-container' ||
        tag === 'simple-snack-bar' ||
        el.getAttribute('role') === 'status' ||
        (el.closest && el.closest('mat-snack-bar-container, [role="status"], [data-flowstudio-ui]')) ||
        (el.querySelector && el.querySelector('mat-snack-bar-container, simple-snack-bar'))
      ) {
        return false;
      }
      if (inputEl && (el.contains(inputEl) || inputEl.contains(el))) return false;
      // v3.4 关键保护：若该浮层内部承载了视频详情大播放器 (<video>)，绝不能将其当作待关闭的设置/素材小弹窗按 Esc 关掉！
      const innerVideos = queryAllDeep('video', el).filter((v) => isVisibleBox(v, 110, 65));
      if (innerVideos.length > 0) return false;
      const r = el.getBoundingClientRect();
      if (r.width >= window.innerWidth * 0.96 && r.height >= window.innerHeight * 0.96) return false;
      // 关键修复：Google Flow 基于 Angular Material CDK，.cdk-overlay-pane 位于 fixed 的 .cdk-overlay-container 内，自身 position 常为 static/relative！
      const isCdkOverlay =
        (el.classList && (el.classList.contains('cdk-overlay-pane') || el.classList.contains('mat-mdc-menu-panel') || el.classList.contains('mat-mdc-select-panel'))) ||
        Boolean(el.closest && el.closest('.cdk-overlay-container'));
      if (isCdkOverlay) {
        // 排除极小的悬浮 Tooltip 提示条
        const hasInteractive = Boolean(
          el.querySelector &&
            el.querySelector('button, [role="menuitem"], [role="option"], [role="tab"], [role="radio"], mat-option, mat-button-toggle, img, input')
        );
        return hasInteractive || (r.width >= 90 && r.height >= 48);
      }

      const st = window.getComputedStyle(el);
      return (
        st.position === 'fixed' ||
        st.position === 'absolute' ||
        el.getAttribute('role') === 'dialog' ||
        el.getAttribute('role') === 'menu' ||
        el.getAttribute('role') === 'listbox' ||
        el.hasAttribute('data-radix-popper-content-wrapper')
      );
    });
  }

  function isPickerOverlayOpen(inputEl) {
    return getOpenFloatingOverlays(inputEl).length > 0;
  }

  async function forceClosePickerOverlay(inputEl, triggerBtn, useCdp = true, closeOpts = {}) {
    const avoidInsertButtons = Boolean(closeOpts && closeOpts.avoidInsertButtons);
    for (let round = 0; round < 3; round++) {
      const overlays = getOpenFloatingOverlays(inputEl);
      if (overlays.length === 0) return true;
      const topOverlay = overlays[overlays.length - 1];

      if (round === 0) {
        const actionBtn = queryAllDeep('button, [role="button"]', topOverlay).find((b) => {
          if (!isVisibleBox(b, 16, 16)) return false;
          const t = ((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '')).toLowerCase();
          if (avoidInsertButtons) {
            return (
              t.includes('完成') || t.includes('确定') || t.includes('应用') || t.includes('关闭') ||
              t.includes('done') || t.includes('apply') || t.includes('confirm') || t.includes('close')
            );
          }
          return (
            t.includes('完成') || t.includes('确定') || t.includes('添加') || t.includes('插入') ||
            t.includes('应用') || t.includes('关闭') || t.includes('done') || t.includes('apply') ||
            t.includes('insert') || t.includes('confirm') || t.includes('close')
          );
        });
        if (actionBtn) {
          await smartHardwareOrDomClick(actionBtn, useCdp);
          await sleep(260);
          if (!isPickerOverlayOpen(inputEl)) return true;
        }
      }

      // Angular CDK 遮罩层 (.cdk-overlay-backdrop) 原生支持点击关闭浮层（且不会像按 Esc 一样误退视频详情页！）
      const cdkBackdrop = document.querySelector('.cdk-overlay-container .cdk-overlay-backdrop.cdk-overlay-backdrop-showing');
      if (cdkBackdrop) {
        await smartHardwareOrDomClick(cdkBackdrop, useCdp);
        await sleep(240);
        if (!isPickerOverlayOpen(inputEl)) return true;
      }

      // v3.6 铁律保护：实测在 Google Flow 视频详情时间轴编辑器内按 Escape 会直接把整个详情页退回主画布！
      // 因此处于视频详情页时严禁发送 Escape，仅使用安全空白区点击与遮罩层收起小菜单！
      const inDetailEditorNow = isVideoDetailEditorView(null);
      if (!inDetailEditorNow) {
        if (useCdp) {
          await askBackground({ type: 'CDP_REAL_KEY', key: 'Escape' });
        }
        dispatchEscapeEverywhere(topOverlay);
        await sleep(240);
        if (!isPickerOverlayOpen(inputEl)) return true;
      }

      if (triggerBtn && isVisibleBox(triggerBtn, 14, 14)) {
        await smartHardwareOrDomClick(triggerBtn, useCdp);
        await sleep(260);
        if (!isPickerOverlayOpen(inputEl)) return true;
      }

      const safeBlankCandidates = [
        [Math.round(window.innerWidth * 0.5), 16],
        [Math.round(window.innerWidth * 0.35), window.innerHeight - 10],
        [72, window.innerHeight - 12]
      ];
      for (const [cx, cy] of safeBlankCandidates) {
        const hitEl = document.elementFromPoint(cx, cy);
        if (!hitEl) continue;
        if (topOverlay.contains(hitEl)) continue;
        const unsafeAnc = hitEl.closest && hitEl.closest(
          'flow-grid-tile-container, flow-asset-card, flow-media-card, flow-clip-card, article, figure, img, video, button, a, [role="button"], mat-sidenav, .cdk-overlay-pane'
        );
        if (unsafeAnc) continue;
        if (useCdp) {
          await askBackground({ type: 'CDP_REAL_CLICK', x: cx, y: cy });
        } else {
          hitEl.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy }));
        }
        await sleep(240);
        break;
      }
      if (!isPickerOverlayOpen(inputEl)) return true;
    }
    return !isPickerOverlayOpen(inputEl);
  }

  function isControlAlreadySelected(el) {
    if (!el) return false;
    if (
      el.getAttribute('aria-selected') === 'true' ||
      el.getAttribute('aria-checked') === 'true' ||
      el.getAttribute('aria-pressed') === 'true'
    ) {
      return true;
    }
    const parentToggle = el.closest && el.closest('mat-button-toggle, mat-option, mat-chip-option');
    if (parentToggle) {
      const pCls = (typeof parentToggle.className === 'string' ? parentToggle.className : '').toLowerCase();
      if (
        parentToggle.getAttribute('aria-selected') === 'true' ||
        parentToggle.getAttribute('aria-checked') === 'true' ||
        pCls.includes('mat-button-toggle-checked') ||
        pCls.includes('mdc-list-item--selected') ||
        pCls.includes('mat-mdc-chip-selected')
      ) {
        return true;
      }
    }
    const ds = (el.getAttribute('data-state') || '').toLowerCase();
    if (ds === 'active' || ds === 'on' || ds === 'checked' || ds === 'selected') return true;
    const cls = (typeof el.className === 'string' ? el.className : '').toLowerCase();
    if (/\\b(active|selected|checked|is-active|is-selected|mat-button-toggle-checked|mdc-tab--active)\\b/.test(cls)) return true;
    return false;
  }

  // 读取 Angular Material CdkDescriber / MatTooltip 挂载在 #cdk-describedby-message-* 隐藏节点里的真实中文提示文本！
  function readAriaLinkedText(el) {
    if (!el || !el.getAttribute) return '';
    const rawIds =
      (el.getAttribute('aria-describedby') || '') +
      ' ' +
      (el.getAttribute('aria-labelledby') || '') +
      ' ' +
      (el.getAttribute('cdk-describedby-host') ? '' : '');
    const ids = rawIds.trim().split(/\\s+/).filter(Boolean);
    const parts = [];
    for (const id of ids) {
      const ref = document.getElementById(id);
      if (ref && ref.textContent) {
        const t = ref.textContent.trim();
        if (t) parts.push(t);
      }
    }
    const directTip = el.getAttribute('mattooltip') || el.getAttribute('data-tooltip') || el.getAttribute('data-title') || '';
    if (directTip) parts.push(directTip.trim());
    return parts.join(' ');
  }

  function collectAllElementSignals(el) {
    if (!el) return '';
    const ownLinked = readAriaLinkedText(el);
    const subNodes = Array.from(el.querySelectorAll ? el.querySelectorAll('*') : []);
    const subLabels = subNodes
      .map((n) => {
        if (!n.getAttribute) return '';
        return (
          (n.getAttribute('aria-label') || '') +
          ' ' +
          (n.getAttribute('title') || '') +
          ' ' +
          (n.getAttribute('data-icon') || '') +
          ' ' +
          readAriaLinkedText(n)
        ).trim();
      })
      .filter(Boolean)
      .join(' ');
    const iconLigs = Array.from(el.querySelectorAll ? el.querySelectorAll('i, span, mat-icon, google-symbols, [class*="icon"], [class*="symbol"]') : [])
      .map((ic) => (ic.textContent || '').trim())
      .filter((t) => /^[a-z0-9_]{2,28}$/i.test(t))
      .join(' ');
    const sig = extractIconSig(el);
    return (
      (el.textContent || '') +
      ' ' +
      (el.getAttribute('aria-label') || '') +
      ' ' +
      (el.getAttribute('title') || '') +
      ' ' +
      ownLinked +
      ' ' +
      subLabels +
      ' ' +
      iconLigs +
      ' ' +
      sig
    )
      .replace(/\\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function detectCapsuleMediaAndRatio(modeBtn) {
    if (!modeBtn) return { mode: 'unknown', ratio: 'unknown', rawText: '' };
    const fullText = collectAllElementSignals(modeBtn);
    const sig = extractIconSig(modeBtn);

    let mode = 'unknown';
    const hasVideoSignal =
      fullText.includes('视频') || fullText.includes('video') || fullText.includes('veo') ||
      fullText.includes('720p') || fullText.includes('1080p') || fullText.includes('秒') ||
      fullText.includes('15s') || fullText.includes('8s') || fullText.includes('videocam') || fullText.includes('movie');
    const hasImageSignal =
      fullText.includes('图片') || fullText.includes('图像') || fullText.includes('image') ||
      fullText.includes('imagen') || fullText.includes('banana') || fullText.includes('photo') ||
      fullText.includes('lig:image') || fullText.includes('lig:photo');

    if (hasVideoSignal && !fullText.startsWith('图片') && !fullText.startsWith('图像') && !fullText.startsWith('image')) {
      mode = 'video';
    } else if (hasImageSignal && !hasVideoSignal) {
      mode = 'image';
    } else if (!hasVideoSignal && /\\bx[1234]\\b/.test(fullText) && (sig.includes('rect:') || fullText.includes('crop_'))) {
      mode = 'image';
    }

    let ratio = 'unknown';
    if (fullText.includes('21:9') || fullText.includes('电影宽屏')) {
      ratio = '21:9';
    } else if (
      fullText.includes('16:9') || fullText.includes('横屏') || fullText.includes('横向') ||
      fullText.includes('landscape') || fullText.includes('crop_16_9') || fullText.includes('crop_landscape') || fullText.includes('crop_wide')
    ) {
      ratio = '16:9';
    } else if (
      fullText.includes('9:16') || fullText.includes('竖屏') || fullText.includes('纵向') ||
      fullText.includes('portrait') || fullText.includes('crop_9_16') || fullText.includes('crop_portrait')
    ) {
      ratio = '9:16';
    } else if (fullText.includes('4:3')) {
      ratio = '4:3';
    } else if (fullText.includes('3:4')) {
      ratio = '3:4';
    } else if (
      fullText.includes('crop_square') || fullText.includes('1:1') || fullText.includes('方形') ||
      fullText.includes('正方形') || fullText.includes('square')
    ) {
      ratio = '1:1';
    } else {
      const rects = Array.from(modeBtn.querySelectorAll('svg rect'));
      for (const rc of rects) {
        const rw = parseFloat(rc.getAttribute('width') || '0');
        const rh = parseFloat(rc.getAttribute('height') || '0');
        if (rw > 0 && rh > 0) {
          if (rw > rh * 1.15) { ratio = '16:9'; break; }
          if (rh > rw * 1.15) { ratio = '9:16'; break; }
          if (Math.abs(rw - rh) <= 2) { ratio = '1:1'; break; }
        }
      }
    }

    return { mode, ratio, rawText: ((modeBtn.textContent || '').replace(/\\s+/g, ' ').trim() || sig).slice(0, 64) };
  }

  // 提交前硬性模式防呆门禁：严禁在【视频模式】下发送【参考图提示词】，也严禁在【图片模式】下发送【分镜视频提示词】！
  function verifyModeSafetyGate(expectedMediaType, bindings) {
    if (!expectedMediaType) return { safe: true, detected: { mode: 'unknown', ratio: 'unknown', rawText: '' } };
    const inputEl = autoFindInput(bindings.input);
    const modeBtn = autoFindModeCapsuleButton(inputEl, bindings.modeBtn);
    const detected = detectCapsuleMediaAndRatio(modeBtn);

    if (expectedMediaType === 'image' && detected.mode === 'video') {
      return {
        safe: false,
        detected,
        error: \`🛑 模式安全锁已拦截：当前队列正在执行【阶段① 生成参考图片】，但检测到网页右下角处于【视频模式 (\${detected.rawText})】！已阻止点击发送，防止误生成视频！请先在网页切到图片模式（或用侧边栏录制“切图片”动作宏）。\`
      };
    }
    if (expectedMediaType === 'video' && detected.mode === 'image') {
      return {
        safe: false,
        detected,
        error: \`🛑 模式安全锁已拦截：当前队列正在执行【阶段② 生成分镜视频】，但检测到网页右下角仍处于【图片模式 (\${detected.rawText})】！已阻止点击发送！请先切到视频模式（或用侧边栏录制“切视频”动作宏）。\`
      };
    }
    return { safe: true, detected };
  }

  // 回放用户亲自录制的动作宏（每一步使用 CDP 硬件级真实鼠标点击）
  async function replayRecordedMacroSteps(steps, useCdp = true) {
    if (!Array.isArray(steps) || steps.length === 0) return { ok: false, reason: 'empty_macro' };
    pushTrace(\`开始回放示教动作宏（共 \${steps.length} 步）\`);
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      let target = null;

      const pool = queryAllDeep(
        'button, mat-button-toggle, mat-option, mat-chip-option, mat-select, [role="button"], [role="tab"], [role="radio"], [role="menuitem"], [role="menuitemradio"], [role="option"], [role="combobox"]'
      ).filter((el) => isVisibleBox(el, 12, 12) && !isInsideSidenav(el));

      if (s.textHint) {
        target = pool.find((el) => (el.textContent || '').trim() === s.textHint && isWithinSavedProximity(el, s, 320));
      }
      if (!target && s.ariaLabel) {
        target = pool.find((el) => el.getAttribute('aria-label') === s.ariaLabel && isWithinSavedProximity(el, s, 320));
      }
      if (!target && s.iconSig) {
        target = pool.find((el) => extractIconSig(el) === s.iconSig && isWithinSavedProximity(el, s, 260));
      }
      if (!target && s.selector) {
        const bySel = queryAllDeep(s.selector).filter((el) => isVisibleBox(el, 12, 12) && isWithinSavedProximity(el, s, 240));
        if (bySel[0]) target = bySel[0];
      }

      if (target) {
        if (i > 0 && isControlAlreadySelected(target) && s.role && ['tab', 'radio', 'menuitemradio', 'option'].includes(s.role)) {
          pushTrace(\`宏第\${i + 1}步 [\${s.desc}] 已处于选中态，智能跳过\`);
        } else {
          await smartHardwareOrDomClick(target, useCdp);
        }
      } else if (typeof s.rx === 'number' && typeof s.ry === 'number') {
        const px = Math.round(s.rx * window.innerWidth);
        const py = Math.round(s.ry * window.innerHeight);
        if (useCdp) {
          await askBackground({ type: 'CDP_REAL_CLICK', x: px, y: py });
        } else {
          const elAtPt = document.elementFromPoint(px, py);
          if (elAtPt && elAtPt.click) elAtPt.click();
        }
        pushTrace(\`宏第\${i + 1}步按录制比例坐标点击 @(\${px},\${py})\`);
      }
      await sleep(380);
    }

    const inputEl = autoFindInput(null);
    if (isPickerOverlayOpen(inputEl)) {
      await forceClosePickerOverlay(inputEl, autoFindModeCapsuleButton(inputEl, null), useCdp);
    }
    return { ok: true, stepsRun: steps.length };
  }

  // v3.5 专为 Google Flow Angular Material (button[aria-label="设置触发器"] + .cdk-overlay-pane) 升级的双层自适应模式/画幅切换器
  async function autoSwitchFlowMediaMode(bindings, targetMode, aspectRatio, recordedMacro, useCdp = true) {
    // 若用户从视频详情时间轴编辑器直接启动主画布生图/切模式，先自动退回主画布以露出「设置触发器」！
    if (isVideoDetailEditorView(bindings) || isImageDetailEditorView()) {
      pushTrace('切换主画布模式前检测到处于图片/视频详情编辑子页，正在自动返回主画布...');
      await exitVideoDetailIfTrapped(bindings, useCdp);
      await sleep(420);
    }

    const inputEl = autoFindInput(bindings.input);
    const modeBtn = autoFindModeCapsuleButton(inputEl, bindings.modeBtn);

    if (modeBtn) {
      const beforeInfo = detectCapsuleMediaAndRatio(modeBtn);
      if (beforeInfo.mode === targetMode && (!aspectRatio || beforeInfo.ratio === aspectRatio)) {
        pushTrace(\`模式与画幅均已就绪 (\${beforeInfo.mode} · \${beforeInfo.ratio})，零点击跳过\`);
        return { ok: true, skipped: true, verified: true, detected: beforeInfo };
      }
    }

    // 优先级 1：若用户录制了专属「切图片 / 切视频」示教动作宏，100% 按用户真实轨迹回放
    if (Array.isArray(recordedMacro) && recordedMacro.length > 0) {
      await replayRecordedMacroSteps(recordedMacro, useCdp);
      const afterBtn = autoFindModeCapsuleButton(autoFindInput(bindings.input), bindings.modeBtn);
      const afterInfo = detectCapsuleMediaAndRatio(afterBtn);
      return { ok: true, skipped: false, usedMacro: true, detected: afterInfo };
    }

    if (!modeBtn) {
      return { ok: true, skipped: true, reason: '未检测到模式胶囊' };
    }

    const wantImage = targetMode === 'image';
    const oppositeMode = wantImage ? 'video' : 'image';

    // v7.4.1/v7.4.2 精确控件解包器：解包 mat-button-toggle 内层真实 <button>，确保硬件点击与原生 .click() 直达 Angular 监听节点
    const unwrapClickableToggleTarget = (el) => {
      if (!el) return null;
      const tag = (el.tagName || '').toLowerCase();
      if (tag === 'mat-button-toggle' && el.querySelector) {
        const innerBtn = el.querySelector('button');
        if (innerBtn && isVisibleBox(innerBtn, 14, 12)) return innerBtn;
      }
      return el;
    };

    // 收集当前所有打开的 Angular CDK .cdk-overlay-pane 或自定义弹出面板内的全部可交互项
    const queryAllOpenOverlayControls = () => {
      const curInp = autoFindInput(bindings.input) || inputEl;
      const curModeBtn = autoFindModeCapsuleButton(curInp, bindings.modeBtn) || modeBtn;
      const overlays = getOpenFloatingOverlays(curInp);
      let roots = overlays.slice();
      if (roots.length === 0 && curModeBtn) {
        const mr = curModeBtn.getBoundingClientRect();
        roots = queryAllDeep('.cdk-overlay-container, div, section, ul').filter((el) => {
          if (!isVisibleBox(el, 90, 50) || (curInp && el.contains(curInp)) || el.contains(curModeBtn)) return false;
          const st = window.getComputedStyle(el);
          if (st.position !== 'fixed' && st.position !== 'absolute' && !(el.classList && el.classList.contains('cdk-overlay-container'))) return false;
          const r = el.getBoundingClientRect();
          return r.width < 680 && r.height < 720 && Math.hypot((r.left + r.width / 2) - (mr.left + mr.width / 2), r.bottom - mr.top) < 460;
        });
      }
      const list = [];
      const seen = new Set();
      for (const rt of roots) {
        const nodes = queryAllDeep(
          'button, mat-button-toggle button, mat-button-toggle, mat-option, mat-chip-option, mat-select, [role="tab"], [role="radio"], [role="menuitem"], [role="menuitemradio"], [role="option"], [role="combobox"], [role="button"]',
          rt
        );
        for (const n of nodes) {
          if (!seen.has(n) && isVisibleBox(n, 16, 14) && n !== curModeBtn && !isInsideSidenav(n)) {
            seen.add(n);
            list.push(n);
          }
        }
      }
      return list;
    };

    // v7.4.2 三段式稳态弹层开启器：先完成 CDP 视口定锚再点击；若侧边栏刚夺焦导致首击仅激活窗口未弹菜单，立即无缝衔接原生 .click() 与二次重测点击！
    const openModePopoverReliable = async () => {
      if (useCdp) {
        await ensureCdpViewportReady(true);
      }
      let items = queryAllOpenOverlayControls();
      if (items.length > 0) return items;

      for (let tryIdx = 1; tryIdx <= 3; tryIdx++) {
        const curInp = autoFindInput(bindings.input) || inputEl;
        const curBtn = autoFindModeCapsuleButton(curInp, bindings.modeBtn) || modeBtn;
        if (!curBtn) break;

        if (tryIdx === 2) {
          pushTrace('设置浮层首击未展开，触发 DOM 原生 click() 直通唤醒 Angular 菜单...');
          try {
            if (typeof curBtn.click === 'function') curBtn.click();
          } catch (_e) {}
        } else {
          await smartHardwareOrDomClick(curBtn, useCdp);
        }

        for (let poll = 0; poll < 3; poll++) {
          await sleep(175);
          items = queryAllOpenOverlayControls();
          if (items.length > 0) {
            pushTrace(\`打开设置触发器成功 (try=\${tryIdx}, poll=\${poll + 1})，检出 \${items.length} 个浮层可点控件\`);
            return items;
          }
        }
      }
      return queryAllOpenOverlayControls();
    };

    // v7.4.2 双保险选项激活器：CDP 真实点击后若按钮仍停留在未选中态（如浮层入场微动画或焦点切换），立即对同一按钮补发原生 .click()！
    const clickOverlayOptionReliable = async (rawOpt, traceLabel) => {
      const target = unwrapClickableToggleTarget(rawOpt);
      if (!target) return false;
      pushTrace(\`点击\${traceLabel}: \${describeElementShort(target)}\`);
      await smartHardwareOrDomClick(target, useCdp);
      await sleep(340);
      if (target.isConnected && !isControlAlreadySelected(target)) {
        const hostToggle = (target.closest && target.closest('mat-button-toggle, mat-option, mat-chip-option')) || null;
        if (!hostToggle || !isControlAlreadySelected(hostToggle)) {
          try {
            if (typeof target.click === 'function') {
              target.click();
              pushTrace(\`DOM原生补点确认\${traceLabel}: \${describeElementShort(target)}\`);
              await sleep(260);
            }
          } catch (_e) {}
        }
      }
      return true;
    };

    const pickBestMediaModeOption = (candidates, targetIsImage, excludeEl) => {
      const exactLabels = targetIsImage
        ? ['图片', '图像', '创建图片', '生成图片', '生图', 'image', 'images', 'create image', 'create images', 'generate image']
        : ['视频', '创建视频', '生成视频', '生视频', 'video', 'videos', 'create video', 'create videos', 'generate video'];
      const iconTokens = targetIsImage
        ? ['lig:image', 'lig:imagesmode', 'lig:photo', 'lig:add_photo_alternate', 'lig:photo_spark', 'lig:photo_library', ' image ', ' imagesmode ', ' photo_spark ']
        : ['lig:videocam', 'lig:movie', 'lig:smart_display', 'lig:video_spark', 'lig:cinematic_blur', ' videocam ', ' movie ', ' smart_display '];
      const modelKeywords = targetIsImage
        ? ['imagen', 'nano banana', 'banana']
        : ['veo'];
      const crossModalPoison = targetIsImage
        ? ['转视频', '生视频', '生成视频', '创建视频', 'to video', 'frames to', 'ingredients to', '首尾帧', '延续', '延长', '添加素材', '添加图片', '上传', 'upload', 'veo', '720p', '1080p', '15秒', '15 秒']
        : ['文生图', '图生图', 'text to image', 'image to image', '创建图片', '生成图片', 'imagen', 'nano banana'];

      let bestTarget = null;
      let bestScore = 0;

      for (const rawEl of candidates) {
        if (!rawEl || rawEl === excludeEl) continue;
        if (rawEl.querySelectorAll) {
          const subTabs = rawEl.querySelectorAll('mat-button-toggle, [role="tab"], [role="radio"], mat-option, [role="menuitemradio"]');
          if (subTabs.length >= 2) continue;
        }
        const hostToggle = (rawEl.closest && rawEl.closest('mat-button-toggle')) || rawEl;
        const clickEl = unwrapClickableToggleTarget(rawEl);
        if (!clickEl || clickEl === excludeEl) continue;

        const sigText = (' ' + collectAllElementSignals(hostToggle) + ' ' + collectAllElementSignals(clickEl) + ' ').toLowerCase();
        if (crossModalPoison.some((p) => sigText.includes(p))) continue;

        const mentionsImg = sigText.includes('图片') || sigText.includes('图像') || /\\bimages?\\b/.test(sigText) || sigText.includes('imagen') || sigText.includes('banana');
        const mentionsVid = sigText.includes('视频') || /\\bvideos?\\b/.test(sigText) || sigText.includes('veo') || sigText.includes('videocam');
        if (mentionsImg && mentionsVid) continue;

        const cleanVis = (
          (clickEl.getAttribute('aria-label') || '') ||
          readAriaLinkedText(clickEl) ||
          readAriaLinkedText(hostToggle) ||
          (hostToggle.textContent || '')
        ).replace(/\\s+/g, ' ').trim().toLowerCase();
        const strippedText = (hostToggle.textContent || '')
          .replace(/\\b(image|imagesmode|photo|photo_spark|add_photo_alternate|videocam|movie|smart_display|video_spark|check|arrow_drop_down)\\b/gi, ' ')
          .replace(/\\s+/g, ' ')
          .trim()
          .toLowerCase();

        const roleAttr = (clickEl.getAttribute('role') || hostToggle.getAttribute('role') || '').toLowerCase();
        const isTabOrToggle =
          roleAttr === 'tab' || roleAttr === 'radio' || roleAttr === 'menuitemradio' || roleAttr === 'option' ||
          (hostToggle.tagName || '').toLowerCase() === 'mat-button-toggle' ||
          (hostToggle.tagName || '').toLowerCase() === 'mat-option' ||
          (hostToggle.tagName || '').toLowerCase() === 'mat-chip-option';

        let score = -1;
        if (exactLabels.includes(strippedText) || exactLabels.includes(cleanVis)) {
          score = isTabOrToggle ? 210 : 185;
        } else if (strippedText.length <= 16 && exactLabels.some((kw) => strippedText === kw || cleanVis === kw)) {
          score = 180;
        } else if (isTabOrToggle && strippedText.length <= 4 && iconTokens.some((tk) => sigText.includes(tk))) {
          score = 155;
        } else if (strippedText.length <= 24 && exactLabels.some((kw) => sigText.includes(kw))) {
          score = isTabOrToggle ? 140 : 120;
        } else if (iconTokens.some((tk) => sigText.includes(tk)) && (clickEl.getBoundingClientRect().width <= 160)) {
          score = 118;
        } else if (modelKeywords.some((mk) => sigText.includes(mk))) {
          score = 105;
        }

        if (score > bestScore) {
          bestScore = score;
          bestTarget = clickEl;
        }
      }
      return bestTarget;
    };

    const pickBestAspectRatioOption = (candidates, wantRatio, excludeEl) => {
      let bestEl = null;
      let bestScore = 0;
      for (const rawEl of candidates) {
        if (!rawEl || rawEl === excludeEl) continue;
        if (rawEl.querySelectorAll) {
          const subTabs = rawEl.querySelectorAll('mat-button-toggle, [role="tab"], [role="radio"], mat-option, [role="menuitemradio"]');
          if (subTabs.length >= 2) continue;
        }
        const hostToggle = (rawEl.closest && rawEl.closest('mat-button-toggle')) || rawEl;
        const clickEl = unwrapClickableToggleTarget(rawEl);
        if (!clickEl || clickEl === excludeEl) continue;

        const sigText = (' ' + collectAllElementSignals(hostToggle) + ' ' + collectAllElementSignals(clickEl) + ' ').toLowerCase();
        const visText = ((hostToggle.textContent || '') + ' ' + (clickEl.getAttribute('aria-label') || '') + ' ' + (hostToggle.getAttribute('aria-label') || '')).toLowerCase();
        // 触发器标题如 "宽高比：1:1" 属于折叠入口而非目标选项
        if ((visText.includes('宽高比：') || visText.includes('长宽比：') || visText.includes('aspect ratio:')) && !visText.includes(wantRatio)) {
          continue;
        }
        let score = -1;
        if (wantRatio === '9:16') {
          if (
            sigText.includes('16:9') || sigText.includes('21:9') || sigText.includes('4:3') ||
            sigText.includes('3:4') || sigText.includes('1:1') || sigText.includes('2:3') ||
            sigText.includes('3:2') || sigText.includes('crop_square') || sigText.includes('crop_landscape') || sigText.includes('crop_16_9')
          ) {
            score = -1;
          } else if (sigText.includes('9:16') || sigText.includes('crop_9_16')) {
            score = visText.includes('9:16') ? 120 : 100;
          } else if (sigText.includes('竖屏') || sigText.includes('纵向') || sigText.includes('竖向') || sigText.includes('crop_portrait') || sigText.includes('portrait')) {
            score = 60;
          }
        } else {
          // 默认精确匹配 16:9，严禁因 "宽屏" 误点排在前面的 "21:9 电影宽屏"！
          if (
            sigText.includes('21:9') || sigText.includes('电影宽屏') || sigText.includes('ultrawide') ||
            sigText.includes('4:3') || sigText.includes('3:4') || sigText.includes('1:1') ||
            sigText.includes('9:16') || sigText.includes('2:3') || sigText.includes('3:2') ||
            sigText.includes('crop_square') || sigText.includes('crop_portrait') || sigText.includes('crop_9_16')
          ) {
            score = -1;
          } else if (sigText.includes('16:9') || sigText.includes('crop_16_9')) {
            score = visText.includes('16:9') ? 120 : 100;
          } else if (sigText.includes('横屏') || sigText.includes('横向') || sigText.includes('crop_landscape') || sigText.includes('landscape')) {
            score = 60;
          }
        }
        if (score > bestScore) {
          bestScore = score;
          bestEl = clickEl;
        }
      }
      return bestEl;
    };

    let afterInfo = detectCapsuleMediaAndRatio(modeBtn);

    for (let pass = 1; pass <= 2; pass++) {
      const passBtn = autoFindModeCapsuleButton(autoFindInput(bindings.input) || inputEl, bindings.modeBtn) || modeBtn;
      const beforeInfo = detectCapsuleMediaAndRatio(passBtn);

      let controls = await openModePopoverReliable();
      if (controls.length === 0) {
        pushTrace(\`第\${pass}轮打开设置触发器后未检出浮层控件\`);
        if (useCdp) await askBackground({ type: 'CDP_REAL_KEY', key: 'Escape' });
        dispatchEscapeEverywhere(passBtn);
        await sleep(200);
        afterInfo = detectCapsuleMediaAndRatio(autoFindModeCapsuleButton(autoFindInput(bindings.input) || inputEl, bindings.modeBtn));
        if (pass === 1 && (afterInfo.mode === oppositeMode || (aspectRatio && afterInfo.ratio !== 'unknown' && afterInfo.ratio !== aspectRatio))) {
          continue;
        }
        break;
      }

      // 步骤 A：切换媒体模式（图片 Nano Banana / Imagen <-> 视频 Veo）
      if (beforeInfo.mode !== targetMode) {
        const currentOppositeKeys = wantImage
          ? ['veo', '视频', 'video', 'videocam', '文本转视频', '文生视频', 'text to video']
          : ['nano banana', 'banana', 'imagen', '图片', '图像', 'image', '创建图片', 'create image'];

        let mediaOpt = pickBestMediaModeOption(controls, wantImage, null);

        // 若一级面板使用的是模型/模式折叠下拉框（如当前显示 "Veo 3" / "🍌 Nano Banana" / "创建视频" 的 mat-select/combobox），先点开二级下拉框再选！
        if (!mediaOpt) {
          const modelDropdownTrigger = controls.find((el) => {
            const sigText = collectAllElementSignals(el);
            return currentOppositeKeys.some((kw) => sigText.includes(kw));
          });
          if (modelDropdownTrigger) {
            const trigClick = unwrapClickableToggleTarget(modelDropdownTrigger);
            await clickOverlayOptionReliable(trigClick, '二级模型/模式下拉框');
            controls = queryAllOpenOverlayControls();
            mediaOpt = pickBestMediaModeOption(controls, wantImage, trigClick);
          }
        }

        if (mediaOpt) {
          await clickOverlayOptionReliable(mediaOpt, \`媒体模式项 (\${targetMode})\`);
          controls = queryAllOpenOverlayControls();

          const checkAfterFirst = detectCapsuleMediaAndRatio(autoFindModeCapsuleButton(autoFindInput(bindings.input) || inputEl, bindings.modeBtn));
          if (checkAfterFirst.mode !== targetMode && controls.length > 0) {
            const secondTryOpt = pickBestMediaModeOption(controls, wantImage, mediaOpt);
            if (secondTryOpt && !isControlAlreadySelected(secondTryOpt)) {
              await clickOverlayOptionReliable(secondTryOpt, '媒体模式二级确认项');
              controls = queryAllOpenOverlayControls();
            }
          }
        } else {
          const curInp = autoFindInput(bindings.input) || inputEl;
          if (curInp) {
            // 兜底：若设置胶囊面板内无图/视切换项，检查底部输入栏旁是否有独立的「图片/视频」切换按钮
            const ir = curInp.getBoundingClientRect();
            const barBtns = queryAllDeep('button, mat-button-toggle, [role="tab"], [role="button"]').filter((b) => {
              if (!isVisibleBox(b, 20, 16) || b === passBtn || isInsideSidenav(b) || isGlobalHeaderOrAccountControl(b)) return false;
              const br = b.getBoundingClientRect();
              return Math.abs((br.top + br.height / 2) - (ir.top + ir.height / 2)) < 135;
            });
            const barModeOpt = pickBestMediaModeOption(barBtns, wantImage, passBtn);
            if (barModeOpt) {
              await clickOverlayOptionReliable(barModeOpt, '底部输入栏独立模式切换项');
              controls = queryAllOpenOverlayControls();
            }
          }
        }
      }

      // 步骤 B：切换画幅比例（严格锁定 9:16 或 16:9，明确排除 "21:9 电影宽屏" / 4:3 / 1:1 等干扰项！）
      const midModeBtn = autoFindModeCapsuleButton(autoFindInput(bindings.input) || inputEl, bindings.modeBtn);
      const midInfo = detectCapsuleMediaAndRatio(midModeBtn || passBtn);
      if (aspectRatio && (beforeInfo.mode !== targetMode || midInfo.ratio !== aspectRatio)) {
        if (controls.length === 0) {
          controls = await openModePopoverReliable();
        }

        let ratioOpt = pickBestAspectRatioOption(controls, aspectRatio, null);

        if (!ratioOpt) {
          const otherRatioKeys = ['宽高比', '长宽比', 'aspect', 'crop_square', '1:1', '21:9', '4:3', '3:4', '方形', '正方形', 'square', '比例', '画幅', 'crop_portrait', 'crop_landscape', '9:16', '16:9'];
          const ratioDropdownTrigger = controls.find((el) => {
            const sigText = collectAllElementSignals(el);
            return otherRatioKeys.some((k) => sigText.includes(k));
          });
          if (ratioDropdownTrigger) {
            const ratioTrigEl = unwrapClickableToggleTarget(ratioDropdownTrigger);
            await clickOverlayOptionReliable(ratioTrigEl, '二级画幅下拉框');
            controls = queryAllOpenOverlayControls();
            ratioOpt = pickBestAspectRatioOption(controls, aspectRatio, ratioTrigEl);
          }
        }

        if (ratioOpt && !isControlAlreadySelected(ratioOpt)) {
          await clickOverlayOptionReliable(ratioOpt, \`目标画幅项 (\${aspectRatio})\`);
          controls = queryAllOpenOverlayControls();
        }
      }

      // 步骤 C：视频模式下尽量切为 15 秒（兼容 15秒 / 15 秒 / 15s）
      if (!wantImage && controls.length > 0) {
        const durOpt = controls.find((el) => {
          const t = (el.textContent || '').replace(/\\s+/g, '').toLowerCase();
          return t === '15秒' || t === '15s' || t === '15sec';
        });
        if (durOpt && !isControlAlreadySelected(durOpt)) {
          await clickOverlayOptionReliable(durOpt, '15秒时长项');
        }
      }

      // 彻底关闭所有展开的设置浮层（avoidInsertButtons: true 防止误点无关添加按钮）
      const closeInp = autoFindInput(bindings.input) || inputEl;
      const closeBtn = autoFindModeCapsuleButton(closeInp, bindings.modeBtn) || passBtn;
      if (isPickerOverlayOpen(closeInp)) {
        await forceClosePickerOverlay(closeInp, closeBtn, useCdp, { avoidInsertButtons: true });
      }

      // v7.4.2 胶囊异步渲染落定轮询：等待 Angular Material 关闭浮层后刷新胶囊文字与图标（最快 150ms 即刻返回）
      for (let settle = 0; settle < 4; settle++) {
        await sleep(150);
        const latestBtn = autoFindModeCapsuleButton(autoFindInput(bindings.input) || inputEl, bindings.modeBtn);
        afterInfo = detectCapsuleMediaAndRatio(latestBtn);
        const modeReady = afterInfo.mode !== oppositeMode && (afterInfo.mode === targetMode || afterInfo.mode === 'unknown');
        const ratioReady = !aspectRatio || afterInfo.ratio === aspectRatio || afterInfo.ratio === 'unknown';
        if (modeReady && ratioReady) break;
      }

      pushTrace(\`模式切换第\${pass}轮复核: mode=\${afterInfo.mode}, ratio=\${afterInfo.ratio}, raw="\${afterInfo.rawText}"\`);
      const stillMismatch =
        afterInfo.mode === oppositeMode ||
        (Boolean(aspectRatio) && afterInfo.ratio !== 'unknown' && afterInfo.ratio !== aspectRatio);
      if (!stillMismatch) break;
      if (pass === 1) {
        pushTrace('首次切模后胶囊尚未同步到位，自动执行第2轮无感校准切模...');
        await sleep(220);
      }
    }

    const finalOk =
      afterInfo.mode !== oppositeMode &&
      (!aspectRatio || afterInfo.ratio === 'unknown' || afterInfo.ratio === aspectRatio);
    return { ok: finalOk, skipped: false, detected: afterInfo };
  }

  async function clearAttachedIngredientChips(inputEl, useCdp = true, isExtendContext = false) {
    // v3.4 铁律：处于视频延长 (Extend) 上下文时，提示框内挂载的往往是待延长的上一段视频片段胶囊，严禁点 × 误删延长锚点！
    if (!inputEl || isExtendContext) return;
    let bar = inputEl.parentElement;
    for (let d = 0; bar && bar !== document.body && d < 4; d++) {
      const r = bar.getBoundingClientRect();
      if (r.width > 240 && r.height >= 36 && r.height < 280) break;
      bar = bar.parentElement;
    }
    if (!bar || bar === document.body) return;

    const removeBtns = queryAllDeep('button, [role="button"]', bar).filter((b) => {
      if (!isVisibleBox(b, 10, 10)) return false;
      const r = b.getBoundingClientRect();
      if (r.width > 36 || r.height > 36) return false;
      const t = collectAllElementSignals(b);
      if (t.includes('延长') || t.includes('视频') || t.includes('extend') || t.includes('video') || t.includes('clip')) return false;
      return (
        t.includes('移除') || t.includes('删除') || t.includes('清除') || t.includes('取消') ||
        t.includes('remove') || t.includes('delete') || t.includes('clear') || t.includes('close') ||
        t.trim() === '×' || t.trim() === '✕' || t.trim() === 'x'
      );
    });

    for (const btn of removeBtns) {
      await smartHardwareOrDomClick(btn, useCdp);
      await sleep(160);
    }
  }

  async function autoOpenAndPickIngredientsByFingerprint(inputEl, bindings, targetItems, totalIngCount, autoSelectTiles, useCdp = true, isExtendContext = false) {
    const plusBtn = autoFindPlusButton(inputEl, bindings.plusBtn);
    if (!plusBtn) {
      return { opened: false, pickedCount: 0, overlayClosed: true };
    }

    if (autoSelectTiles && !isExtendContext) {
      await clearAttachedIngredientChips(inputEl, useCdp, false);
    }

    await smartHardwareOrDomClick(plusBtn, useCdp);
    await sleep(580);

    if (!autoSelectTiles || !Array.isArray(targetItems) || targetItems.length === 0) {
      return { opened: true, pickedCount: 0, overlayClosed: false };
    }

    const overlays = getOpenFloatingOverlays(inputEl);
    // v6.8 防误点主画布护栏：若 [+] 素材浮层未弹出，绝不退回 document 主画布误点顶部已生成卡片！
    if (overlays.length === 0) {
      return { opened: false, pickedCount: 0, overlayClosed: true };
    }
    const searchRoot = overlays[overlays.length - 1];

    const rawMediaNodes = queryAllDeep('img, [style*="background-image"]', searchRoot).filter((node) => {
      if (!isVisibleBox(node, 40, 40)) return false;
      const r = node.getBoundingClientRect();
      if (r.top < 64 && r.left > window.innerWidth - 150 && r.width < 52) return false;
      const url = extractNodeImageUrl(node);
      return Boolean(normalizeMediaUrl(url));
    });

    const candidateTiles = [];
    const seenTileEls = new Set();
    for (const node of rawMediaNodes) {
      const clickable = node.closest('button, [role="option"], [role="menuitem"], [role="checkbox"], [role="button"], [tabindex="0"], li, figure') || node;
      if (seenTileEls.has(clickable)) continue;
      seenTileEls.add(clickable);
      const rawUrl = extractNodeImageUrl(node);
      candidateTiles.push({
        el: clickable,
        rawUrl,
        normUrl: normalizeMediaUrl(rawUrl)
      });
    }

    let pickedCount = 0;
    const pickedEls = new Set();

    for (const req of targetItems.slice(0, 3)) {
      let matchedTile = null;
      const targetNorm = normalizeMediaUrl(req.learnedUrl || '');
      if (targetNorm) {
        matchedTile = candidateTiles.find((t) => !pickedEls.has(t.el) && (t.normUrl === targetNorm || t.rawUrl === req.learnedUrl));
      }
      if (!matchedTile && candidateTiles.length > 0 && typeof req.orderIndex === 'number') {
        // v3.8 跨幕防混入视频：按顺序兜底选参考图时，优先仅在纯静态图片卡片中定位，严禁把已生成的视频片段当作参考图勾选！
        const imageOnlyTiles = candidateTiles.filter((t) => {
          const sig = collectAllElementSignals(t.el);
          const hasVidChild = Boolean(t.el.querySelector && t.el.querySelector('video'));
          return !hasVidChild && !sig.includes('videocam') && !sig.includes('play_circle') && !/\\b\\d{1,2}:\\d{2}\\b/.test(sig);
        });
        const pool = imageOnlyTiles.length >= Math.min(totalIngCount || 1, candidateTiles.length) ? imageOnlyTiles : candidateTiles;
        const stride = totalIngCount > 0 && pool.length >= totalIngCount * 2
          ? Math.max(1, Math.floor(pool.length / totalIngCount))
          : 1;
        const reverseGroupIdx = pool.length - 1 - req.orderIndex * stride;
        const forwardGroupIdx = req.orderIndex * stride;
        const idxToUse = reverseGroupIdx >= 0 && reverseGroupIdx < pool.length ? reverseGroupIdx : forwardGroupIdx;
        if (pool[idxToUse] && !pickedEls.has(pool[idxToUse].el)) {
          matchedTile = pool[idxToUse];
        }
      }

      if (matchedTile) {
        pickedEls.add(matchedTile.el);
        matchedTile.el.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        await smartHardwareOrDomClick(matchedTile.el, useCdp);
        pickedCount++;
        await sleep(320);
      }
    }

    const closedOk = await forceClosePickerOverlay(inputEl, plusBtn, useCdp);
    await sleep(260);
    return { opened: true, pickedCount, overlayClosed: closedOk };
  }

  function extractVideoFingerprint(v, indexFallback = 0) {
    if (!v) return '';
    const rawSrc =
      v.currentSrc ||
      v.getAttribute('src') ||
      (v.querySelector('source[src]') && v.querySelector('source[src]').getAttribute('src')) ||
      '';
    const poster = v.getAttribute('poster') || '';
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? Math.round(v.duration) : 0;
    const cardWithId = v.closest && v.closest('[data-asset-id], [data-media-id], [data-clip-id], [data-id]');
    const assetId = cardWithId
      ? (cardWithId.getAttribute('data-asset-id') || cardWithId.getAttribute('data-media-id') || cardWithId.getAttribute('data-clip-id') || cardWithId.getAttribute('data-id') || '')
      : '';
    if (rawSrc) {
      const norm = normalizeMediaUrl(rawSrc) || rawSrc;
      return dur > 0 ? \`\${norm}#d=\${dur}\` : norm;
    }
    if (assetId) return \`asset:\${assetId}#d=\${dur}\`;
    if (poster) return \`poster:\${normalizeMediaUrl(poster) || poster}#d=\${dur}\`;
    return \`dom_video_\${indexFallback}_\${dur}\`;
  }

  // v3.5 全局顶栏/Google账号防误触护栏：严禁触碰右上角「账号详情 @(1906,38)」或帮助通知，同时保留左上角「返回/arrow_back」供跨幕退回主画布！
  function isGlobalHeaderOrAccountControl(el) {
    if (!el || !el.getBoundingClientRect) return true;
    const sig = collectAllElementSignals(el);
    if (
      sig.includes('账号') ||
      sig.includes('帐号') ||
      sig.includes('google account') ||
      sig.includes('个人资料') ||
      sig.includes('profile') ||
      sig.includes('avatar') ||
      sig.includes('通知') ||
      sig.includes('帮助') ||
      sig.includes('反馈') ||
      sig.includes('send feedback')
    ) {
      return true;
    }
    const r = el.getBoundingClientRect();
    if (r.top < 62 && r.bottom <= 78 && !(el.closest && el.closest('.cdk-overlay-pane, [role="dialog"], [role="menu"]'))) {
      const isTopLeftBack =
        r.left < Math.min(460, window.innerWidth * 0.35) &&
        (sig.includes('arrow_back') || sig.includes('arrow_left') || sig.includes('chevron_left') || sig.includes('返回') || sig.includes('退出') || sig.includes('关闭') || sig.includes('back'));
      if (!isTopLeftBack) return true;
    }
    return false;
  }

  // v3.4/v3.5 紧致单视频卡片定界器：从 <video> 逐级向上攀爬，严格在跨出单个卡片尺寸上限或包含多段视频前停下！
  function resolveTightMediaCard(videoEl) {
    if (!videoEl || !videoEl.getBoundingClientRect) return videoEl;
    const vr = videoEl.getBoundingClientRect();
    const maxCardW = Math.max(vr.width * 1.55 + 64, 720);
    const maxCardH = Math.max(vr.height * 1.85 + 110, 560);
    let best = videoEl;
    let cur = videoEl.parentElement || (videoEl.getRootNode && videoEl.getRootNode().host) || null;
    for (let depth = 0; cur && cur !== document.body && cur !== document.documentElement && depth < 9; depth++) {
      if (!cur.getBoundingClientRect) break;
      const r = cur.getBoundingClientRect();
      if (r.width > maxCardW || r.height > maxCardH) break;
      if (r.top < 42 && vr.top >= 56) break;
      const vidsInside = queryAllDeep('video', cur);
      if (vidsInside.length > 1) break;
      if (r.width >= vr.width * 0.92 && r.height >= vr.height * 0.92) {
        best = cur;
      }
      cur = cur.parentElement || (cur.getRootNode && cur.getRootNode().host) || null;
    }
    return best;
  }

  // 识别 Google Flow 视频详情页默认底部输入框是否为 Omni 1.2 Flash「原位修改当前片段」态（"描述如何编辑此视频…" / macaron_cookie_edit）
  // 铁律：处于此原位编辑态时绝不可直接填入下一镜延长提示词，必须先通过时间轴「添加片段 (+)」或「延长」切入续接态！
  function isInPlaceVideoEditInput(inputEl) {
    const inp = inputEl || autoFindInput(null);
    if (!inp) return false;
    const sig = (
      (inp.getAttribute('aria-label') || '') +
      ' ' +
      (inp.getAttribute('placeholder') || '') +
      ' ' +
      readAriaLinkedText(inp)
    ).toLowerCase();
    return (
      sig.includes('编辑此视频') ||
      sig.includes('描述如何编辑') ||
      sig.includes('修改此视频') ||
      sig.includes('edit this video') ||
      sig.includes('how to edit this') ||
      sig.includes('modify this video')
    );
  }

  // 定位 Google Flow 视频详情时间轴（Scenebuilder）最末端片段尾部的「添加片段 (+)」按钮（实测 aria-label="添加片段" @(1570,1253)）
  function findTimelineAddClipButton() {
    const exact = queryAllDeep(
      'button[aria-label="添加片段"], button[aria-label*="添加片段"], button[aria-label="Add clip" i], button[aria-label*="Add clip" i], button[aria-label*="添加镜头"], [role="button"][aria-label*="添加片段"], [role="button"][aria-label*="Add clip" i]'
    ).filter((b) => {
      if (!isVisibleBox(b, 14, 14) || isInsideSidenav(b) || isGlobalHeaderOrAccountControl(b)) return false;
      if (b.disabled || b.getAttribute('aria-disabled') === 'true') return false;
      return true;
    });
    if (exact.length > 0) {
      // 多段延续后若存在多个候选，始终锁定时间轴最右侧末尾的「+」按钮
      exact.sort((a, b) => b.getBoundingClientRect().left - a.getBoundingClientRect().left);
      return exact[0];
    }

    // 兜底：在底部时间轴轨道带（播放器传输栏下方、底部输入栏上方，且排除右侧边栏 [aria="素材"] 与「重新延续镜头」）寻找片段尾加号键
    const inp = autoFindInput(null);
    const inpTop = inp ? inp.getBoundingClientRect().top : window.innerHeight - 80;
    const candidates = queryAllDeep('button, [role="button"]').filter((b) => {
      if (!isVisibleBox(b, 16, 16) || isInsideSidenav(b) || isGlobalHeaderOrAccountControl(b)) return false;
      if (b.disabled || b.getAttribute('aria-disabled') === 'true') return false;
      const r = b.getBoundingClientRect();
      if (r.width > 90 || r.height > 64) return false;
      if (r.top < window.innerHeight * 0.68 || r.bottom > inpTop - 8) return false;
      if (r.left > window.innerWidth - 260 && (b.getAttribute('aria-label') || '') === '素材') return false;
      const s = collectAllElementSignals(b);
      if (
        s.includes('在提示框中添加素材') || s.includes('移离片段边缘') || s.includes('拆分片段') ||
        s.includes('正在扩展') || s.includes('无法拆分') || s.includes('重新延续') ||
        s.includes('content_cut') || s.includes('放大') || s.includes('缩小')
      ) {
        return false;
      }
      return s.includes('添加片段') || s.includes('add clip') || s.includes('新增片段') || s.includes('lig:add') || (b.textContent || '').trim() === 'add' || (b.textContent || '').trim() === '+';
    });
    candidates.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    return candidates[candidates.length - 1] || null;
  }

  // 多段延续（如总长 > 19s~25s）后，若时间轴轨道产生了横向滚动条，自动将时间轴向右滚到最末端以露出末尾「+」按钮
  function scrollTimelineTrackToTailEnd() {
    const scrollables = queryAllDeep('div, section, flow-timeline, [class*="timeline"]').filter((el) => {
      if (!el || !el.getBoundingClientRect) return false;
      const r = el.getBoundingClientRect();
      if (r.top < window.innerHeight * 0.62 || r.height < 36 || r.width < 240) return false;
      return el.scrollWidth > el.clientWidth + 24;
    });
    let scrolled = false;
    for (const sc of scrollables) {
      sc.scrollLeft = sc.scrollWidth;
      scrolled = true;
    }
    return scrolled;
  }

  // v3.7 检测视频详情时间轴当前是否仍处于上一段延续镜头的云端扩展过程中（例如剪刀按钮显示 aria-label="正在扩展片段，无法拆分"）
  function isVideoDetailActivelyExtending() {
    const nodes = queryAllDeep('button, [role="button"], [role="status"], [aria-live], mat-progress-bar, mat-progress-spinner, span, div').filter(
      (n) => isVisibleBox(n, 12, 2) && !isInsideSidenav(n)
    );
    for (const n of nodes) {
      const aria = (n.getAttribute && (n.getAttribute('aria-label') || n.getAttribute('title') || '')) || '';
      const tip = readAriaLinkedText(n);
      const combined = (aria + ' ' + tip).toLowerCase();
      if (
        combined.includes('正在扩展片段') ||
        combined.includes('正在延续') ||
        combined.includes('正在延长') ||
        combined.includes('extending clip') ||
        combined.includes('cannot split while extending')
      ) {
        return true;
      }
      if (n.children && n.children.length === 0) {
        const txt = (n.textContent || '').trim().toLowerCase();
        if (
          txt &&
          txt.length <= 40 &&
          (txt.includes('正在扩展') || txt.includes('正在延续') || txt.includes('正在延长') || txt.includes('extending clip'))
        ) {
          return true;
        }
      }
    }
    return false;
  }

  // 检测超 15 秒视频在详情页底部是否显示「时长超过 15 秒的视频无法编辑」只读横幅（需再次点时间轴「+ → 延续镜头」解锁「接下来呢？」输入框！）
  function hasOver15sCannotEditBanner() {
    const bodyTxt = (document.body && document.body.innerText) || '';
    return bodyTxt.includes('时长超过 15 秒的视频无法编辑') || /videos?\s+longer\s+than\s+15\s*s/i.test(bodyTxt);
  }

  function isImageDetailEditorView() {
    const hasMainCreateBox = queryAllDeep(
      'div[role="textbox"][aria-label="您希望创作什么？"], [role="textbox"][aria-label*="您希望创作什么"], [role="textbox"][aria-label*="What do you want to create" i]'
    ).some((el) => isVisibleBox(el, 40, 14) && !isInsideSidenav(el));
    if (hasMainCreateBox) return false;
    if ((location.pathname || '').toLowerCase().includes('/edit/') && !isVideoDetailEditorView(null)) {
      return true;
    }
    const detailBtns = queryAllDeep('button, [role="button"]').filter(
      (b) => isVisibleBox(b, 18, 16) && !isInsideSidenav(b)
    );
    const hasAnimateBtn = detailBtns.some((b) => {
      const s = collectAllElementSignals(b);
      return s.includes('添加动画效果') || s.includes('animate');
    });
    const hasDoneOrBack = detailBtns.some((b) => {
      const s = collectAllElementSignals(b);
      const t = (b.textContent || '').trim().toLowerCase();
      return s.includes('arrow_back') || s.includes('返回') || t === '完成' || t === 'done';
    });
    return Boolean(hasAnimateBtn && hasDoneOrBack);
  }

  // 判断当前页面是否已进入 Google Flow「视频详情 / Scenebuilder 时间轴编辑器」（例如 Omni 1.2 Flash + 时间轴视图）
  function isVideoDetailEditorView(bindings) {
    const inp = autoFindInput(bindings && bindings.input);
    if (isInPlaceVideoEditInput(inp)) return true;
    if (findTimelineAddClipButton()) return true;
    if (isAlreadyInExtendComposerState(inp)) return true;
    const detailMarkers = queryAllDeep(
      'button[aria-label="选择模型系列"], button[aria-label*="跳到上一个片段"], button[aria-label*="跳到下一个片段"], button[aria-label*="移离片段边缘"], button[aria-label="保存快照"], button[aria-label*="Previous clip" i], button[aria-label*="Next clip" i]'
    ).filter((b) => isVisibleBox(b, 14, 14) && !isInsideSidenav(b));
    if (detailMarkers.length > 0) return true;
    const bigVid = queryAllDeep('video').find((v) => {
      if (!isVisibleBox(v, 160, 90) || isInsideSidenav(v)) return false;
      const vr = v.getBoundingClientRect();
      return vr.width >= Math.min(820, window.innerWidth * 0.44);
    });
    return Boolean(bigVid);
  }

  // 收集全页面或指定容器内的全部可点控件（涵盖标准 <button>/menuitem 以及 cursor:pointer 的紧凑 <div>/<span>/<mat-chip> 胶囊！）
  function collectAllVisibleInteractiveNodes(root) {
    const base = root || document;
    const list = [];
    const seen = new Set();
    const primary = queryAllDeep(
      'button, mat-button-toggle, mat-chip-option, mat-chip-row, mat-chip, mat-option, a, [role="menuitem"], [role="menuitemradio"], [role="option"], [role="button"], [role="tab"]',
      base
    );
    for (const el of primary) {
      if (!seen.has(el) && isVisibleBox(el, 14, 12) && !isInsideSidenav(el) && !isGlobalHeaderOrAccountControl(el)) {
        seen.add(el);
        list.push(el);
      }
    }
    const compactCustom = queryAllDeep('div, span, li', base);
    for (const el of compactCustom) {
      if (seen.has(el)) continue;
      if (!el.getBoundingClientRect) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 22 || r.width > 270 || r.height < 16 || r.height > 72) continue;
      if (r.bottom < 0 || r.top > window.innerHeight + 20) continue;
      if (isInsideSidenav(el) || isGlobalHeaderOrAccountControl(el)) continue;
      if (el.querySelector && el.querySelector('button, [role="button"], [role="menuitem"], video, textarea')) continue;
      const hasTabIdx = el.hasAttribute('tabindex') && Number(el.getAttribute('tabindex')) >= 0;
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity || '1') <= 0.04) continue;
      if (!hasTabIdx && st.cursor !== 'pointer') continue;
      const txt = ((el.textContent || '').replace(/\\s+/g, ' ').trim());
      const aria = el.getAttribute('aria-label') || '';
      if (!txt && !aria && !readAriaLinkedText(el)) continue;
      if (txt.length > 42) continue;
      seen.add(el);
      list.push(el);
    }
    return list;
  }

  // 将命中的内部文字/图标 <span> 向上归一到真实可点击的 <button> / [role="menuitem"] / [role="option"] 宿主节点
  function resolveClickableActionTarget(node) {
    if (!node) return null;
    const actionSel = 'button, a, mat-option, mat-button-toggle, mat-chip-option, [role="menuitem"], [role="menuitemradio"], [role="option"], [role="button"], [role="tab"]';
    if (node.matches && node.matches(actionSel)) return node;
    const anc = node.closest ? node.closest(actionSel) : null;
    if (anc && isVisibleBox(anc, 14, 12)) return anc;
    return node;
  }

  // v3.7 伪延续按钮黑名单：严禁误点片段内的「↻ 重新延续镜头」（会重刷覆盖上一段！）、输入栏的「延续镜头 × (退出延续镜头模式)」、
  // 正在渲染时的禁用剪刀键「正在扩展片段，无法拆分」以及右上方的历史提示词展开卡片！
  function isForbiddenPseudoExtendControl(el, inDetailEditor = false) {
    if (!el) return true;
    const hostBtn = resolveClickableActionTarget(el) || el;
    if (
      hostBtn.disabled ||
      hostBtn.getAttribute('aria-disabled') === 'true' ||
      hostBtn.hasAttribute('data-disabled') ||
      el.disabled ||
      el.getAttribute('aria-disabled') === 'true'
    ) {
      return true;
    }
    const t = (collectAllElementSignals(el) + ' ' + collectAllElementSignals(hostBtn)).toLowerCase();
    if (
      t.includes('重新延续') ||
      t.includes('重新延长') ||
      t.includes('重新生成') ||
      t.includes('reroll') ||
      t.includes('re-extend') ||
      t.includes('regenerate') ||
      t.includes('lig:redo') ||
      t.includes('lig:refresh') ||
      t.includes('退出延续') ||
      t.includes('退出延长') ||
      t.includes('取消延续') ||
      t.includes('延续镜头close') ||
      t.includes('exit extend') ||
      t.includes('清除提示') ||
      t.includes('lig:close') ||
      t.includes('正在扩展') ||
      t.includes('无法拆分') ||
      t.includes('拆分片段') ||
      t.includes('移离片段边缘') ||
      t.includes('content_cut') ||
      t.includes('自动剪辑') ||
      t.includes('扩展程序') ||
      t.includes('添加到提示') ||
      t.includes('add to prompt') ||
      ((t.includes('添加片段') || t.includes('add clip')) && !t.includes('延续'))
    ) {
      return true;
    }
    if (inDetailEditor && hostBtn.getBoundingClientRect) {
      const r = hostBtn.getBoundingClientRect();
      const insideFloatingOverlay = Boolean(
        hostBtn.closest && hostBtn.closest('.cdk-overlay-pane, [role="menu"], [role="dialog"], [role="listbox"]')
      );
      // 排除视频详情页右上方历史生成记录列表中的「>> 延续镜头 ...」静态/回看卡片（时间轴与弹出菜单均位于 y >= 64% 视口下半区）
      if (!insideFloatingOverlay && r.top < window.innerHeight * 0.64) {
        return true;
      }
    }
    return false;
  }

  function findVisibleExtendButton(binding) {
    const inDetail = isVideoDetailEditorView(null);
    const bound = findElementFromBinding(binding, 'extend');
    if (
      bound &&
      isVisibleBox(bound, 14, 14) &&
      !isInsideSidenav(bound) &&
      !isGlobalHeaderOrAccountControl(bound) &&
      !isForbiddenPseudoExtendControl(bound, inDetail)
    ) {
      return bound;
    }

    const candidates = collectAllVisibleInteractiveNodes(document).filter((b) => {
      if (isModeCapsuleLike(b) || isFlowAgentToggleBtn(b)) return false;
      if (isForbiddenPseudoExtendControl(b, inDetail)) return false;
      const t = collectAllElementSignals(b);
      return (
        t.includes('延续镜头') ||
        t.includes('延续片段') ||
        t.includes('延续视频') ||
        t.includes('keyboard_double_arrow_right') ||
        t.includes('continue shot') ||
        t.includes('延长') ||
        t.includes('延展') ||
        t.includes('续写') ||
        t.includes('续接') ||
        t.includes('接续') ||
        t.includes('继续生成') ||
        t.includes('生成后续') ||
        t.includes('向后延') ||
        t.includes('扩展视频') ||
        t.includes('extend') ||
        t.includes('continue video') ||
        t.includes('continue clip') ||
        t.includes('続き')
      );
    });
    if (candidates.length === 0) return null;
    const primaryHit = candidates.find((c) => isButtonLike(c)) || candidates[candidates.length - 1];
    return resolveClickableActionTarget(primaryHit);
  }

  // 检测网页底部/弹窗输入栏是否已经处于「延续镜头 / 延长」待填词态（严格排除 "描述如何编辑此视频…" 原位修改态！）
  function isAlreadyInExtendComposerState(inputEl) {
    const inp = inputEl || autoFindInput(null);
    if (!inp) return false;
    if (isInPlaceVideoEditInput(inp)) return false;
    const inpSig = (
      (inp.getAttribute('aria-label') || '') +
      ' ' +
      (inp.getAttribute('placeholder') || '') +
      ' ' +
      readAriaLinkedText(inp)
    ).toLowerCase();
    if (
      inpSig.includes('延续') ||
      inpSig.includes('延长') ||
      inpSig.includes('接下来') ||
      inpSig.includes('后续') ||
      inpSig.includes('续写') ||
      inpSig.includes('下一片段') ||
      inpSig.includes('新片段') ||
      inpSig.includes('extend') ||
      inpSig.includes('what happens next') ||
      inpSig.includes('next clip') ||
      inpSig.includes('continue')
    ) {
      return true;
    }
    let bar = inp.parentElement;
    for (let d = 0; bar && bar !== document.body && d < 5; d++) {
      const r = bar.getBoundingClientRect();
      if (r.width > 240 && r.height >= 34 && r.height < 280) {
        const barSig = collectAllElementSignals(bar);
        if (
          barSig.includes('延续镜头') ||
          barSig.includes('延续片段') ||
          barSig.includes('正在延续') ||
          barSig.includes('keyboard_double_arrow_right') ||
          barSig.includes('延长视频') ||
          barSig.includes('延长片段') ||
          barSig.includes('正在延长') ||
          barSig.includes('continue shot') ||
          barSig.includes('extend video') ||
          barSig.includes('extending') ||
          barSig.includes('what happens next')
        ) {
          return true;
        }
      }
      bar = bar.parentElement;
    }
    return false;
  }

  // v3.9 延续镜头时长智能优选器：
  // Google Flow 进入「接下来呢？」延续镜头态时，底部 button[aria-label="设置触发器"] 默认为「4 秒」（单次延长 4s：15s->19s）。
  // 当剧本目标延长 >= 6s（如 +10s）时：
  // 1) 若界面直接存在可见的 10s/8s 胶囊则直接点选；
  // 2) 若检测到「设置触发器」当前显示为「4 秒」，自动点开该触发器查找「8 秒 / 10 秒 / 6 秒」更长档位并选中，
  //    随后若设置浮层仍开着则安全收起（全程严禁发送 Escape，确保绝不退回主画布且保持「接下来呢？」输入态）！
  async function trySelectExtendDurationIfVisible(targetDurationSec, useCdp = true) {
    const wantSec = Number(targetDurationSec) || 10;
    if (wantSec < 6) return;

    const parsePureDurationSec = (rawText) => {
      const clean = (rawText || '').replace(/\\s+/g, ' ').trim();
      const m = clean.match(/^\\+?\\s*(\\d{1,2})\\s*(秒|s|sec|seconds?)$/i);
      return m ? parseInt(m[1], 10) : 0;
    };

    const scoreDurationCandidate = (sec) => {
      if (!sec || sec <= 4 || sec > Math.max(wantSec, 10)) return -1;
      if (sec === wantSec) return 300;
      if (sec <= wantSec) return 200 + sec; // e.g. 8 秒 -> 208 > 6 秒 -> 206
      return 100 - Math.abs(sec - wantSec);
    };

    const existingOverlays = getOpenFloatingOverlays(null);
    const directPool = existingOverlays.length > 0
      ? collectAllVisibleInteractiveNodes(existingOverlays[existingOverlays.length - 1])
      : queryAllDeep('button, mat-button-toggle, mat-chip-option, [role="tab"], [role="radio"], [role="option"]').filter(
          (n) => isVisibleBox(n, 18, 14) && !isInsideSidenav(n) && n.getBoundingClientRect().top > window.innerHeight * 0.68
        );

    let bestDirect = null;
    let bestDirectScore = -1;
    for (const el of directPool) {
      if (isForbiddenPseudoExtendControl(el, true)) continue;
      const sec = parsePureDurationSec(el.textContent || '');
      const sc = scoreDurationCandidate(sec);
      if (sc > bestDirectScore) {
        bestDirectScore = sc;
        bestDirect = el;
      }
    }
    if (bestDirect && bestDirectScore > 0 && !isControlAlreadySelected(bestDirect)) {
      pushTrace(\`自动匹配延续镜头直显时长选项: \${describeElementShort(bestDirect)}\`);
      await smartHardwareOrDomClick(resolveClickableActionTarget(bestDirect), useCdp);
      await sleep(240);
      return;
    }

    // 检查「接下来呢？」输入栏底部是否存在默认显示「4 秒」的 button[aria-label="设置触发器"]
    if (existingOverlays.length === 0 && isAlreadyInExtendComposerState(null)) {
      const durTriggerBtn = queryAllDeep('button, [role="button"]').find((b) => {
        if (!isVisibleBox(b, 24, 16) || isInsideSidenav(b)) return false;
        const r = b.getBoundingClientRect();
        if (r.top <= window.innerHeight * 0.68) return false;
        if (isForbiddenPseudoExtendControl(b, true)) return false;
        const aria = (b.getAttribute('aria-label') || '').toLowerCase();
        const txt = (b.textContent || '').replace(/\\s+/g, ' ').trim();
        const sec = parsePureDurationSec(txt);
        const isTrigger = aria.includes('设置触发器') || aria.includes('settings trigger') || sec > 0;
        return isTrigger && sec > 0 && sec < Math.min(wantSec, 8);
      });

      if (durTriggerBtn) {
        const beforeDurTxt = (durTriggerBtn.textContent || '').replace(/\\s+/g, ' ').trim();
        pushTrace(\`检测到延续镜头默认时长胶囊为 "\${beforeDurTxt}"，尝试点开优选更长档位 (8s/10s)...\`);
        await smartHardwareOrDomClick(durTriggerBtn, useCdp);
        await sleep(360);

        const opened = getOpenFloatingOverlays(null);
        if (opened.length > 0) {
          const topOv = opened[opened.length - 1];
          const ovNodes = collectAllVisibleInteractiveNodes(topOv);
          let bestOpt = null;
          let bestOptScore = -1;
          for (const opt of ovNodes) {
            const txt = (opt.textContent || opt.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
            const sec = parsePureDurationSec(txt);
            const sc = scoreDurationCandidate(sec);
            if (sc > bestOptScore) {
              bestOptScore = sc;
              bestOpt = opt;
            }
          }
          if (bestOpt && bestOptScore > 0 && !isControlAlreadySelected(bestOpt)) {
            const targetOpt = resolveClickableActionTarget(bestOpt);
            pushTrace(\`✅ 已将延续镜头单次时长从 "\${beforeDurTxt}" 切换为优选档位: \${describeElementShort(targetOpt)}\`);
            await smartHardwareOrDomClick(targetOpt, useCdp);
            await sleep(280);
          } else {
            pushTrace(\`延续镜头时长菜单当前仅提供默认档位 ("\${beforeDurTxt}")，保持默认继续\`);
          }

          // 若设置菜单在点选后仍保持展开，安全收起（优先点遮罩或再次轻点触发器，绝不发送 Escape！）
          if (getOpenFloatingOverlays(null).length > 0) {
            const backdrop = document.querySelector('.cdk-overlay-container .cdk-overlay-backdrop.cdk-overlay-backdrop-showing');
            if (backdrop) {
              await smartHardwareOrDomClick(backdrop, useCdp);
              await sleep(220);
            } else if (durTriggerBtn.isConnected && isVisibleBox(durTriggerBtn, 18, 14)) {
              await smartHardwareOrDomClick(durTriggerBtn, useCdp);
              await sleep(220);
            }
            if (getOpenFloatingOverlays(null).length > 0) {
              await dismissDetailPopupWithoutEscape(useCdp);
            }
          }
        }
      }
    }
  }

  // 在视频详情页内部安全收起非目标浮层（绝不发送 Escape，防止触发 Google Flow 详情页退出回主画布！）
  async function dismissDetailPopupWithoutEscape(useCdp = true) {
    const cdkBackdrop = document.querySelector('.cdk-overlay-container .cdk-overlay-backdrop.cdk-overlay-backdrop-showing');
    if (cdkBackdrop) {
      await smartHardwareOrDomClick(cdkBackdrop, useCdp);
      await sleep(220);
      return;
    }
    const safeX = Math.round(window.innerWidth * 0.5);
    const safeY = 86;
    if (useCdp) {
      await askBackground({ type: 'CDP_REAL_CLICK', x: safeX, y: safeY });
    } else {
      const target = document.elementFromPoint(safeX, safeY) || document.body;
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: safeX, clientY: safeY }));
    }
    await sleep(220);
  }

  // v3.7 连续多段延续镜头引擎：
  // 1) 若上一段延续仍在云端收尾（「正在扩展片段，无法拆分」），先耐心等待其落地；
  // 2) 即使视频已超 15 秒底部变成「时长超过 15 秒的视频无法编辑」，始终优先点击时间轴最末端「+ (添加片段)」→「延续镜头」，
  //    严禁误点旁边的「↻ 重新延续镜头」或「延续镜头 × (退出延续镜头模式)」，并等待「接下来呢？」输入框挂载就绪！
  async function activateExtendInVideoDetailView(bindings, targetDurationSec = 10, useCdp = true) {
    // 0A. 若检测到时间轴仍处于上一段扩展渲染中（「正在扩展片段，无法拆分」），自动等待其彻底收尾
    if (isVideoDetailActivelyExtending()) {
      pushTrace('⏳ 检测到上一段「正在扩展片段」仍在云端收尾，等待其渲染落定后再点击时间轴「+ → 延续镜头」...');
      for (let w = 0; w < 45; w++) {
        await sleep(2000);
        if (!isVideoDetailActivelyExtending()) {
          pushTrace('✅ 上一段扩展已收尾落定，准备开启下一段延续镜头');
          await sleep(450);
          break;
        }
      }
    }

    // 0B. 已处于「接下来呢？」延续镜头待填词态（且输入框真实可编辑）
    const existingInp = autoFindInput(bindings && bindings.input);
    if (existingInp && isAlreadyInExtendComposerState(existingInp) && !isVideoDetailActivelyExtending()) {
      pushTrace('✅ 视频详情输入栏已处于「延续镜头 (接下来呢？)」待填词态');
      await trySelectExtendDurationIfVisible(targetDurationSec, useCdp);
      return true;
    }

    const waitUntilExtendComposerMounted = async (maxTicks = 7) => {
      for (let t = 0; t < maxTicks; t++) {
        const curInp = autoFindInput(bindings && bindings.input);
        if (curInp && isAlreadyInExtendComposerState(curInp)) {
          return curInp;
        }
        await sleep(250);
      }
      return null;
    };

    // 第 1 层（Google Flow 原生主路径 · 支持无限多段连续续接）：
    // 始终优先点击时间轴末尾「+」号 button[aria-label="添加片段"] → 在弹出菜单点击「延续镜头 (keyboard_double_arrow_right)」！
    for (let round = 1; round <= 2; round++) {
      let addClipBtn = findTimelineAddClipButton();
      if (!addClipBtn) {
        scrollTimelineTrackToTailEnd();
        if (useCdp) {
          await askBackground({ type: 'CDP_REAL_HOVER', x: Math.round(window.innerWidth * 0.56), y: Math.round(window.innerHeight * 0.84) });
        }
        await sleep(260);
        addClipBtn = findTimelineAddClipButton();
      }

      if (!addClipBtn) break;

      const beforeNodesSet = new Set(collectAllVisibleInteractiveNodes(document));
      const beforeInp = autoFindInput(bindings && bindings.input);
      const beforeInpAria = beforeInp ? (beforeInp.getAttribute('aria-label') || beforeInp.getAttribute('placeholder') || '') : '';
      const wasInPlaceEditOrOver15s = isInPlaceVideoEditInput(beforeInp) || hasOver15sCannotEditBanner();

      pushTrace(\`[详情页 主路径#\${round}] 点击时间轴末尾「+ 添加片段」按钮: \${describeElementShort(addClipBtn)}\`);
      await smartHardwareOrDomClick(addClipBtn, useCdp);
      await sleep(560);

      // 收集点击「+ 添加片段」后新增的弹出菜单项（实测含两项："add 添加片段" 与 "keyboard_double_arrow_right 延续镜头"）
      const openOverlays = getOpenFloatingOverlays(null);
      const afterNodes = collectAllVisibleInteractiveNodes(document);
      const popupPool = [];
      const seenPop = new Set();
      for (const ov of openOverlays) {
        for (const n of collectAllVisibleInteractiveNodes(ov)) {
          if (!seenPop.has(n) && n !== addClipBtn) {
            seenPop.add(n);
            popupPool.push(n);
          }
        }
      }
      for (const n of afterNodes) {
        if (!beforeNodesSet.has(n) && !seenPop.has(n) && n !== addClipBtn) {
          seenPop.add(n);
          popupPool.push(n);
        }
      }

      if (popupPool.length > 0) {
        const popDesc = popupPool
          .slice(0, 12)
          .map((n) => {
            const tip = readAriaLinkedText(n);
            const aria = n.getAttribute('aria-label') || '';
            const txt = ((n.textContent || '').replace(/\\s+/g, ' ').trim()).slice(0, 40);
            return \`"\${txt}"\${aria ? \`[aria=\${aria}]\` : ''}\${tip ? \`[tip=\${tip}]\` : ''}\`;
          })
          .join(' | ');
        pushTrace(\`「+ 添加片段」弹出菜单项 (\${popupPool.length}): [\${popDesc}]\`);

        let bestCand = null;
        let bestScore = -1;
        for (const cand of popupPool) {
          if (isForbiddenPseudoExtendControl(cand, true)) continue;
          const s = collectAllElementSignals(cand);
          if (
            s.includes('上传') || s.includes('upload') || s.includes('本地') || s.includes('电脑') ||
            s.includes('从设备') || s.includes('素材库') || s.includes('媒体库') || s.includes('library') ||
            s.includes('删除') || s.includes('移除') || s.includes('delete') || s.includes('remove') ||
            s.includes('取消') || s.includes('cancel') || s.includes('保存快照') || s.includes('静音') ||
            s.includes('全屏') || s.includes('循环') || s.includes('放大') || s.includes('缩小') ||
            s.includes('在提示框中添加素材') || s.includes('选择模型系列') || s.includes('开始生成')
          ) {
            continue;
          }
          const btnBonus = isButtonLike(cand) ? 30 : 0;
          let sc = -1;
          if (
            s.includes('延续镜头') || s.includes('延续片段') || s.includes('延续视频') ||
            s.includes('keyboard_double_arrow_right') || s.includes('continue shot')
          ) {
            sc = 220 + btnBonus;
          } else if (
            s.includes('延续') || s.includes('延长') || s.includes('延展') || s.includes('续写') ||
            s.includes('续接') || s.includes('接续') || s.includes('继续生成') || s.includes('extend') || s.includes('continue')
          ) {
            sc = 180 + btnBonus;
          } else if (
            s.includes('跳转至') || s.includes('跳至') || s.includes('过渡') || s.includes('衔接') ||
            s.includes('jump to') || s.includes('transition')
          ) {
            sc = 115 + btnBonus;
          } else if (
            s.includes('生成片段') || s.includes('创建片段') || s.includes('新建片段') || s.includes('生成视频') ||
            s.includes('新片段') || s.includes('使用提示') || s.includes('输入提示') || s.includes('文本生成') ||
            s.includes('generate clip') || s.includes('create clip') || s.includes('new clip') || s.includes('from prompt')
          ) {
            sc = 85 + btnBonus;
          }
          if (sc > bestScore) {
            bestScore = sc;
            bestCand = cand;
          }
        }

        if (bestCand && bestScore >= 80) {
          const clickTarget = resolveClickableActionTarget(bestCand);
          pushTrace(\`✅ 在时间轴「+」菜单精准命中「延续镜头」 (score=\${bestScore}): \${describeElementShort(clickTarget)}\`);
          await smartHardwareOrDomClick(clickTarget, useCdp);
          const mountedInp = await waitUntilExtendComposerMounted(7);
          await trySelectExtendDurationIfVisible(targetDurationSec, useCdp);
          const curInp = mountedInp || autoFindInput(bindings && bindings.input);
          if (curInp && !isInPlaceVideoEditInput(curInp)) {
            const curInpAria = curInp.getAttribute('aria-label') || curInp.getAttribute('placeholder') || '';
            pushTrace(\`点击「延续镜头」后底部输入框已解锁就绪: "\${curInpAria || '接下来呢？'}"\`);
            return true;
          }
          pushTrace('⚠️ 点击「延续镜头」后输入框尚未挂载完毕，准备复核重试...');
        }
      }

      // 检查点击「+ 添加片段」是否已直接将底部切换为「接下来呢？」续接输入态
      const afterInp = await waitUntilExtendComposerMounted(3);
      if (afterInp && !isPickerOverlayOpen(afterInp)) {
        const afterInpAria = afterInp.getAttribute('aria-label') || afterInp.getAttribute('placeholder') || '';
        if (isAlreadyInExtendComposerState(afterInp) || (wasInPlaceEditOrOver15s && !isInPlaceVideoEditInput(afterInp))) {
          pushTrace(\`✅ 点击「+ 添加片段」后底部输入栏已从 "\${beforeInpAria || '超15s只读态'}" 切换为续接态 ("\${afterInpAria}")！\`);
          await trySelectExtendDurationIfVisible(targetDurationSec, useCdp);
          return true;
        }
      }

      if (isPickerOverlayOpen(null)) {
        pushTrace('安全收起未命中的浮层（禁用 Esc 防退出视频详情页）...');
        await dismissDetailPopupWithoutEscape(useCdp);
      }
    }

    // 第 2 层：若「+」菜单事先已展开或时间轴存在非禁用的原生「延续镜头」按钮（已严格排除「重新延续镜头 / 退出延续 / 正在扩展」），直接点击！
    let extBtn = findVisibleExtendButton(bindings && bindings.extend);
    if (extBtn) {
      pushTrace(\`[详情页 Layer2] 命中纯净「延续镜头」按钮: \${describeElementShort(extBtn)}\`);
      await smartHardwareOrDomClick(extBtn, useCdp);
      const mountedInp = await waitUntilExtendComposerMounted(7);
      await trySelectExtendDurationIfVisible(targetDurationSec, useCdp);
      if (mountedInp || autoFindInput(bindings && bindings.input)) {
        return true;
      }
    }

    // 第 3 层：右键时间轴片段条探测上下文菜单内的「延续镜头 / Extend」
    const tailAddBtn = findTimelineAddClipButton();
    if (tailAddBtn && useCdp) {
      const ar = tailAddBtn.getBoundingClientRect();
      const rx = Math.max(110, Math.round(ar.left - 80));
      const ry = Math.round(ar.top + ar.height / 2);
      pushTrace(\`[详情页 Layer3] 右键点击时间轴片段条探测「延续镜头」菜单 @(\${rx},\${ry})\`);
      await askBackground({ type: 'CDP_REAL_RIGHT_CLICK', x: rx, y: ry });
      await sleep(420);
      extBtn = findVisibleExtendButton(bindings && bindings.extend);
      if (extBtn) {
        pushTrace(\`✅ 从时间轴右键菜单命中「延续镜头」: \${describeElementShort(extBtn)}\`);
        await smartHardwareOrDomClick(extBtn, useCdp);
        await waitUntilExtendComposerMounted(7);
        await trySelectExtendDurationIfVisible(targetDurationSec, useCdp);
        return true;
      }
      if (getOpenFloatingOverlays(null).length > 0) {
        await dismissDetailPopupWithoutEscape(useCdp);
      }
    }

    // 第 4 层：零盲区全量取证
    const timelineChips = collectAllVisibleInteractiveNodes(document)
      .filter((n) => n.tagName !== 'BUTTON' && n.getBoundingClientRect().top >= window.innerHeight * 0.68)
      .slice(0, 14)
      .map((n) => {
        const c = getCenterCoords(n);
        const txt = ((n.textContent || '').replace(/\\s+/g, ' ').trim()).slice(0, 32);
        const aria = n.getAttribute('aria-label') || '';
        return \`<\${n.tagName.toLowerCase()}>"\${txt}"\${aria ? \`[aria=\${aria}]\` : ''}@(\${c.x},\${c.y})\`;
      });
    if (timelineChips.length > 0) {
      pushTrace(\`时间轴与输入区非button胶囊取证 (\${timelineChips.length}): \${timelineChips.join(', ')}\`);
    }
    return false;
  }

  function isVideoDetailViewOpen(baselineHref, baselineVideoW, bindings) {
    if (isVideoDetailEditorView(bindings)) return true;
    if (findVisibleExtendButton(bindings && bindings.extend)) return true;
    if (isAlreadyInExtendComposerState(null)) return true;
    if (baselineHref && location.href !== baselineHref) return true;
    const vids = queryAllDeep('video').filter((v) => isVisibleBox(v, 100, 60) && !isInsideSidenav(v));
    for (const v of vids) {
      const vr = v.getBoundingClientRect();
      if ((baselineVideoW > 0 && vr.width >= baselineVideoW * 1.24) || vr.width >= window.innerWidth * 0.42) {
        return true;
      }
      if (v.closest && v.closest('.cdk-overlay-pane, [role="dialog"], [aria-modal="true"]')) {
        return true;
      }
    }
    const backOrClose = queryAllDeep('button, a, [role="button"]').find((b) => {
      if (!isVisibleBox(b, 16, 16) || isInsideSidenav(b) || isGlobalHeaderOrAccountControl(b)) return false;
      const r = b.getBoundingClientRect();
      if (r.top > 210) return false;
      const sig = collectAllElementSignals(b);
      return sig.includes('arrow_back') || sig.includes('返回画布') || sig.includes('返回项目') || sig.includes('关闭详情') || sig.includes('back to');
    });
    return Boolean(backOrClose);
  }

  function findLatestGeneratedVideoTarget(preferredVideoUrl) {
    const videos = queryAllDeep('video').filter((v) => isVisibleBox(v, 64, 40) && !isInsideSidenav(v));
    if (videos.length === 0) return null;

    let targetVideo = null;
    if (preferredVideoUrl) {
      const cleanPref = preferredVideoUrl.split('#d=')[0];
      targetVideo = videos.find((v, idx) => {
        const fp = extractVideoFingerprint(v, idx);
        const raw = v.currentSrc || v.getAttribute('src') || '';
        return fp === preferredVideoUrl || fp.split('#d=')[0] === cleanPref || (raw && raw === cleanPref);
      }) || null;
    }

    if (!targetVideo) {
      const mainVideos = videos.filter((v) => {
        const r = v.getBoundingClientRect();
        return r.left > 60 && r.width >= 100;
      });
      targetVideo = mainVideos[0] || videos[0];
    }

    const cardEl = resolveTightMediaCard(targetVideo);
    return { cardEl, videoEl: targetVideo };
  }

  // v3.6 主画布懒加载海报视频卡唤醒定位器：
  // Google Flow 主画布的 <flow-grid-tile-container> 在鼠标未悬停时常以静态海报 <img> 渲染已生成的视频（videoCount=0, imageCount=4）！
  // 本函数自动排除已学习的参考图 URL、锁定最新视频海报卡片并通过 CDP 悬停唤醒 <video>（或直接返回海报卡片安全点击进详情）！
  async function resolveLatestVideoTargetWithWake(preferredVideoUrl, knownIngredientUrls, useCdp = true) {
    const rawCards = queryAllDeep(
      'flow-grid-tile-container, flow-asset-card, flow-media-card, flow-clip-card, [data-testid*="asset"], [data-testid*="media"], article, figure'
    ).filter((c) => {
      if (!isVisibleBox(c, 110, 75) || isInsideSidenav(c)) return false;
      const r = c.getBoundingClientRect();
      return r.top > 48 && r.bottom < window.innerHeight - 55 && r.left > 60 && r.width < 960 && r.height < 720;
    });
    const topCards = rawCards.filter((c) => !rawCards.some((other) => other !== c && other.contains(c)));

    const knownIngNorms = new Set(
      (Array.isArray(knownIngredientUrls) ? knownIngredientUrls : [])
        .map((u) => normalizeMediaUrl(u))
        .filter(Boolean)
    );
    const prefNorm = preferredVideoUrl ? normalizeMediaUrl(preferredVideoUrl.split('#d=')[0]) : '';

    // v3.8 跨幕精确海报锁定：若新幕首镜刚以懒加载海报 <img> 落地（preferredVideoUrl 为该新海报 URL），
    // 优先精准命中该海报卡片，严禁因旧幕卡片残留已挂载 <video> 而误进上一幕旧视频！
    if (prefNorm && topCards.length > 0) {
      const exactPosterTile = topCards.find((tile) => {
        const tileImg = queryAllDeep('img', tile).find((im) => isVisibleBox(im, 80, 60)) || null;
        const tileImgNorm = tileImg ? normalizeMediaUrl(extractNodeImageUrl(tileImg)) : '';
        return tileImgNorm && tileImgNorm === prefNorm;
      });
      if (exactPosterTile) {
        exactPosterTile.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        if (useCdp) {
          const tc = getCenterCoords(exactPosterTile);
          pushTrace(\`按最新出片指纹精确锁定新幕视频海报卡 @(\${tc.x},\${tc.y})，正在悬停唤醒...\`);
          await askBackground({ type: 'CDP_REAL_HOVER', x: tc.x, y: tc.y });
          await sleep(380);
        }
        const exactMedia = queryAllDeep('video, img', exactPosterTile).find((m) => isVisibleBox(m, 80, 50)) || exactPosterTile;
        return { cardEl: exactPosterTile, videoEl: exactMedia };
      }
    }

    const direct = findLatestGeneratedVideoTarget(preferredVideoUrl);
    if (direct && (!prefNorm || topCards.length <= 1)) return direct;
    if (topCards.length === 0) return direct;

    let bestTile = null;
    let bestTileScore = -9999;
    topCards.forEach((tile, idx) => {
      const tileImg = queryAllDeep('img', tile).find((im) => isVisibleBox(im, 80, 60)) || null;
      const tileImgNorm = tileImg ? normalizeMediaUrl(extractNodeImageUrl(tileImg)) : '';
      if (knownIngNorms.size > 0 && tileImgNorm && knownIngNorms.has(tileImgNorm)) {
        return;
      }
      const sig = collectAllElementSignals(tile);
      let sc = Math.max(0, 40 - idx * 4);
      if (prefNorm && tileImgNorm && tileImgNorm === prefNorm) {
        sc += 320;
      }
      if (
        sig.includes('play_circle') ||
        sig.includes('play_arrow') ||
        sig.includes('videocam') ||
        sig.includes('movie') ||
        sig.includes('生成的视频') ||
        sig.includes('generated video') ||
        /\\b\\d{1,2}:\\d{2}\\b/.test(sig) ||
        /\\b(15|10|8|5)\\s*(s|sec|秒)\\b/i.test(sig)
      ) {
        sc += 200;
      }
      if (knownIngNorms.size > 0 && tileImgNorm && !knownIngNorms.has(tileImgNorm)) {
        sc += 120;
      }
      if (sc > bestTileScore) {
        bestTileScore = sc;
        bestTile = tile;
      }
    });

    const candidateTile = bestTile || topCards[0];
    if (!candidateTile) return null;

    candidateTile.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    if (useCdp) {
      const tc = getCenterCoords(candidateTile);
      pushTrace(\`主画布未检出已挂载 <video>，正在悬停唤醒最新视频海报卡 @(\${tc.x},\${tc.y})...\`);
      await askBackground({ type: 'CDP_REAL_HOVER', x: tc.x, y: tc.y });
      await sleep(380);
      const localVid = queryAllDeep('video', candidateTile).find((v) => isVisibleBox(v, 64, 40));
      if (localVid) {
        return { cardEl: candidateTile, videoEl: localVid };
      }
      if (preferredVideoUrl) {
        const woke = findLatestGeneratedVideoTarget(preferredVideoUrl);
        if (woke && candidateTile.contains(woke.videoEl)) return woke;
      }
    }

    const posterMedia = queryAllDeep('video, img', candidateTile).find((m) => isVisibleBox(m, 80, 50)) || candidateTile;
    return { cardEl: candidateTile, videoEl: posterMedia };
  }

  // 在视频缩略图内部挑选一个避开正中央 play_circle 播放键与右上角工具栏按钮的安全点击坐标，用于直接点进视频详情页！
  function pickSafeCardDetailClickPoint(videoEl, cardEl) {
    const vr = (videoEl || cardEl).getBoundingClientRect();
    const ratios = [
      [0.24, 0.50],
      [0.24, 0.28],
      [0.26, 0.74],
      [0.74, 0.62],
      [0.50, 0.24]
    ];
    for (const [rx, ry] of ratios) {
      const px = Math.round(vr.left + vr.width * rx);
      const py = Math.round(vr.top + vr.height * ry);
      const hit = document.elementFromPoint(px, py);
      if (!hit) continue;
      const hitBtn = hit.closest ? hit.closest('button, [role="button"]') : null;
      if (hitBtn) {
        const bSig = collectAllElementSignals(hitBtn);
        if (
          bSig.includes('play') || bSig.includes('pause') || bSig.includes('favorite') ||
          bSig.includes('redo') || bSig.includes('more_') || bSig.includes('delete') || bSig.includes('download')
        ) {
          continue;
        }
      }
      return { x: px, y: py };
    }
    return {
      x: Math.round(vr.left + Math.max(24, vr.width * 0.24)),
      y: Math.round(vr.top + Math.max(24, vr.height * 0.50))
    };
  }

  async function enterVideoDetailAndClickExtend(bindings, lastVideoUrl, extendMacro, useCdp = true, targetDurationSec = 10, knownIngredientUrls = []) {
    if (Array.isArray(extendMacro) && extendMacro.length > 0) {
      await replayRecordedMacroSteps(extendMacro, useCdp);
      return true;
    }

    // 0. 若当前输入栏已经处于「延续镜头 / 延长」待输入状态（且非原位修改态、非正在扩展渲染中），直接放行填词！
    const preExtendInp = autoFindInput(bindings && bindings.input);
    if (preExtendInp && isAlreadyInExtendComposerState(preExtendInp) && !isVideoDetailActivelyExtending()) {
      pushTrace('✅ 检测到当前输入框已处于「延续镜头 (Extend)」待填词状态，直接进入写入');
      await trySelectExtendDurationIfVisible(targetDurationSec, useCdp);
      return true;
    }

    // 1A. 若当前已经处于 Google Flow 视频详情时间轴编辑器内（例如刚点进来暂停在 #2，或正在连续执行第 #3 镜第二次 +10s 延续镜头），
    // 直接点击时间轴末尾「+ 添加片段」→「延续镜头」！
    if (isVideoDetailEditorView(bindings)) {
      pushTrace('当前已处于视频详情时间轴编辑器内，直接执行时间轴「+ 添加片段 → 延续镜头」...');
      const okInDetail = await activateExtendInVideoDetailView(bindings, targetDurationSec, useCdp);
      if (okInDetail) return true;
    } else {
      // 1B. 当前在主画布：先检查主画布是否直接可见延续镜头/延长按钮
      let extBtn = findVisibleExtendButton(bindings.extend);
      if (extBtn) {
        pushTrace(\`主画布直接检出延续镜头/延长键: \${describeElementShort(extBtn)}\`);
        await smartHardwareOrDomClick(extBtn, useCdp);
        await sleep(580);
        await trySelectExtendDurationIfVisible(targetDurationSec, useCdp);
        return true;
      }

      const baselineHref = location.href;
      const targetInfo = await resolveLatestVideoTargetWithWake(lastVideoUrl, knownIngredientUrls, useCdp);
      if (targetInfo) {
        const { cardEl, videoEl } = targetInfo;
        cardEl.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        const vr = videoEl.getBoundingClientRect();
        const cr = cardEl.getBoundingClientRect();
        const baselineVideoW = vr.width;

        pushTrace(\`锁定紧致目标视频卡: <\${cardEl.tagName.toLowerCase()}> @(\${Math.round(cr.left)},\${Math.round(cr.top)}) \${Math.round(cr.width)}x\${Math.round(cr.height)}\`);

        // 步骤 2A：CDP 真实鼠标悬停视频卡中心，检查卡片悬浮工具栏是否直接带延续镜头/延长按钮
        const hc = getCenterCoords(videoEl);
        if (useCdp) {
          await askBackground({ type: 'CDP_REAL_HOVER', x: hc.x, y: hc.y });
          await sleep(320);
        }
        extBtn = findVisibleExtendButton(bindings.extend);
        if (extBtn) {
          pushTrace(\`悬停视频卡直接检出延续镜头按钮: \${describeElementShort(extBtn)}\`);
          await smartHardwareOrDomClick(extBtn, useCdp);
          await sleep(600);
          await trySelectExtendDurationIfVisible(targetDurationSec, useCdp);
          return true;
        }

        // 步骤 2B：严格在紧致卡片矩形内部检查是否有明确的「打开/查看/展开/编辑 (open_in_full)」按钮
        const cardButtons = queryAllDeep('button, a, [role="button"]', cardEl).filter(
          (b) => isVisibleBox(b, 14, 14) && !isInsideSidenav(b) && !isGlobalHeaderOrAccountControl(b)
        );
        const detailEntryBtn = cardButtons.find((b) => {
          const sig = collectAllElementSignals(b);
          if (
            sig.includes('play_circle') || sig.includes('play_arrow') || sig.includes('pause') ||
            sig.includes('favorite') || sig.includes('redo') || sig.includes('more_vert') ||
            sig.includes('more_horiz') || sig.includes('delete') || sig.includes('download')
          ) {
            return false;
          }
          return (
            sig.includes('打开') || sig.includes('查看') || sig.includes('编辑') ||
            sig.includes('展开') || sig.includes('open_in_full') || sig.includes('open_in_new') ||
            sig.includes('fullscreen') || sig.includes('visibility')
          );
        });

        if (detailEntryBtn) {
          pushTrace(\`点击视频卡内详情入口: \${describeElementShort(detailEntryBtn)}\`);
          await smartHardwareOrDomClick(detailEntryBtn, useCdp);
          await sleep(920);
        }

        // 步骤 2C：避开正中央 play_circle 播放按钮与边角按钮，点击视频缩略图安全热区进入详情页（实测 <flow-grid-tile-container> @(357,204) 100% 直达详情页！）
        if (!isVideoDetailViewOpen(baselineHref, baselineVideoW, bindings)) {
          const safePt = pickSafeCardDetailClickPoint(videoEl, cardEl);
          pushTrace(\`点击视频缩略图非播放键区进入详情 @(\${safePt.x},\${safePt.y})\`);
          if (useCdp) {
            await askBackground({ type: 'CDP_REAL_CLICK', x: safePt.x, y: safePt.y });
          } else {
            const hitNode = document.elementFromPoint(safePt.x, safePt.y) || cardEl;
            await smartHardwareOrDomClick(hitNode, false);
          }
          await sleep(960);
        }

        // 步骤 2D：若单击非播放区尚未打开详情，尝试在安全热区执行硬件双击
        if (!isVideoDetailViewOpen(baselineHref, baselineVideoW, bindings) && useCdp) {
          const safePt = pickSafeCardDetailClickPoint(videoEl, cardEl);
          pushTrace(\`双击视频缩略图安全热区进入详情 @(\${safePt.x},\${safePt.y})\`);
          await askBackground({ type: 'CDP_REAL_DBLCLICK', x: safePt.x, y: safePt.y });
          await sleep(960);
        }

        // 步骤 2E：若仍停留在主画布未进详情，点开卡片右上角「更多 (more_vert / ⋮)」菜单查找「延长」或「打开/编辑/场景」
        if (!isVideoDetailViewOpen(baselineHref, baselineVideoW, bindings)) {
          const latestTarget = findLatestGeneratedVideoTarget(lastVideoUrl);
          if (latestTarget && useCdp) {
            const lhc = getCenterCoords(latestTarget.videoEl);
            await askBackground({ type: 'CDP_REAL_HOVER', x: lhc.x, y: lhc.y });
            await sleep(340);
          }
          const scopedRoot = (latestTarget && latestTarget.cardEl) || cardEl;
          const moreBtns = queryAllDeep('button, [role="button"]', scopedRoot).filter((b) => {
            if (!isVisibleBox(b, 14, 14) || isInsideSidenav(b) || isGlobalHeaderOrAccountControl(b)) return false;
            const l = collectAllElementSignals(b);
            return l.includes('更多') || l.includes('more_vert') || l.includes('more_horiz') || l.includes('more options') || l.trim() === '⋮';
          });
          if (moreBtns[0]) {
            pushTrace(\`点开视频卡片更多菜单 (more_vert): \${describeElementShort(moreBtns[0])}\`);
            await smartHardwareOrDomClick(moreBtns[0], useCdp);
            await sleep(460);
            extBtn = findVisibleExtendButton(bindings.extend);
            if (extBtn) {
              pushTrace(\`✅ 从卡片更多菜单命中延长项: \${describeElementShort(extBtn)}\`);
              await smartHardwareOrDomClick(extBtn, useCdp);
              await sleep(620);
              await trySelectExtendDurationIfVisible(targetDurationSec, useCdp);
              return true;
            }
            const overlays = getOpenFloatingOverlays(null);
            const topMenu = overlays[overlays.length - 1];
            if (topMenu) {
              const menuItems = queryAllDeep('button, mat-option, a, [role="menuitem"], [role="option"], [role="button"]', topMenu)
                .filter((m) => isVisibleBox(m, 16, 14));
              const openDetailMenuItem = menuItems.find((m) => {
                const s = collectAllElementSignals(m);
                if (s.includes('删除') || s.includes('delete') || s.includes('下载') || s.includes('download')) return false;
                return s.includes('打开') || s.includes('查看') || s.includes('详情') || s.includes('编辑') || s.includes('场景') || s.includes('scene') || s.includes('open') || s.includes('edit');
              });
              if (openDetailMenuItem) {
                pushTrace(\`从更多菜单进入视频详情/场景页: \${describeElementShort(openDetailMenuItem)}\`);
                await smartHardwareOrDomClick(openDetailMenuItem, useCdp);
                await sleep(960);
              } else {
                if (useCdp) await askBackground({ type: 'CDP_REAL_KEY', key: 'Escape' });
                dispatchEscapeEverywhere(topMenu);
                await sleep(180);
              }
            }
          }
        }

        // 步骤 3：成功进入视频详情时间轴编辑器后，立即执行详情时间轴五层续接延长引擎！
        if (isVideoDetailEditorView(bindings) || isVideoDetailViewOpen(baselineHref, baselineVideoW, bindings)) {
          pushTrace('已成功进入视频详情页，正在激活时间轴「添加片段 / 延长」引擎...');
          const okAfterEnter = await activateExtendInVideoDetailView(bindings, targetDurationSec, useCdp);
          if (okAfterEnter) return true;
        }
      }
    }

    if (isAlreadyInExtendComposerState(null)) {
      pushTrace('✅ 进入详情后输入栏已处于延长就绪态');
      return true;
    }

    // 零盲区取证：把此刻画布/详情区内所有可见功能按钮（含 MatTooltip 文本与坐标）写入黑匣子日志，确保任何新命名 1 秒可见！
    const visibleWorkspaceBtns = queryAllDeep('button, a, [role="button"], [role="menuitem"]')
      .filter((b) => isVisibleBox(b, 14, 14) && !isInsideSidenav(b) && !isGlobalHeaderOrAccountControl(b))
      .slice(0, 20)
      .map((b) => {
        const c = getCenterCoords(b);
        const txt = ((b.textContent || '').replace(/\\s+/g, ' ').trim()).slice(0, 22);
        const aria = b.getAttribute('aria-label') || '';
        const tip = readAriaLinkedText(b);
        return \`"\${txt}"\${aria ? \`[aria=\${aria}]\` : ''}\${tip ? \`[tip=\${tip}]\` : ''}@(\${c.x},\${c.y})\`;
      });
    pushTrace(\`当前工作区可见按钮取证 (\${visibleWorkspaceBtns.length}): \${visibleWorkspaceBtns.join(', ')}\`);
    return false;
  }

  // v3.8 跨幕首镜（如第 2 幕第 #4 镜 NEW_15S）安全退出上一幕视频详情时间轴编辑器回到主画布：
  // 点击左上角返回键 (arrow_back @(20,18)) 后轮询等待 SPA 路由完全切回主画布，严禁在过渡中途再调 history.back() 误退到项目列表外！
  async function exitVideoDetailIfTrapped(bindings, useCdp = true) {
    const isStillInDetail = () =>
      isVideoDetailEditorView(bindings) || isImageDetailEditorView() || isVideoDetailViewOpen('', 0, bindings);
    if (!isStillInDetail()) return false;

    const findTopLeftBackOrDoneBtn = () => {
      const leftBack = queryAllDeep('button, a, [role="button"]').find((b) => {
        if (!isVisibleBox(b, 14, 14) || isInsideSidenav(b) || isGlobalHeaderOrAccountControl(b)) return false;
        const r = b.getBoundingClientRect();
        if (r.top > 195 || r.left > Math.min(540, window.innerWidth * 0.42)) return false;
        const l = collectAllElementSignals(b);
        return (
          l.includes('arrow_back') || l.includes('arrow_left') || l.includes('chevron_left') ||
          l.includes('返回') || l.includes('关闭') || l.includes('退出') ||
          l.includes('lig:close') || l.includes('back') || l.includes('close')
        );
      });
      if (leftBack) return leftBack;
      return queryAllDeep('button, [role="button"]').find((b) => {
        if (!isVisibleBox(b, 24, 16) || isInsideSidenav(b)) return false;
        const r = b.getBoundingClientRect();
        const t = (b.textContent || '').trim().toLowerCase();
        return r.top < 140 && (t === '完成' || t === 'done');
      });
    };

    const backBtn = findTopLeftBackOrDoneBtn();
    if (backBtn) {
      pushTrace(\`返回主画布点击详情页退出按钮: \${describeElementShort(backBtn)}\`);
      await smartHardwareOrDomClick(backBtn, useCdp);
      for (let w = 0; w < 10; w++) {
        await sleep(320);
        if (!isStillInDetail()) {
          await sleep(240);
          return true;
        }
      }
    }

    if (isStillInDetail()) {
      if (useCdp) await askBackground({ type: 'CDP_REAL_KEY', key: 'Escape' });
      dispatchEscapeEverywhere(document.activeElement);
      for (let w = 0; w < 5; w++) {
        await sleep(260);
        if (!isStillInDetail()) return true;
      }
    }

    if (isStillInDetail()) {
      pushTrace('仍处于 /edit/ 详情子路由，调用 history.back() 安全退回项目主画布...');
      try { window.history.back(); } catch (_e) {}
      for (let w = 0; w < 8; w++) {
        await sleep(320);
        if (!isStillInDetail()) break;
      }
    }
    return true;
  }

  // v3.7 解析时间轴/播放器控制栏内的最大时间码：
  // 关键兼容：Google Flow Scenebuilder 播放器时间码格式为 MM:SS:FF（分:秒:帧，例如 "00:15:00" = 15秒，"00:19:00" = 19秒）！
  function readTimelineMaxTimecodeSec(knownVideoDurationSec = 0) {
    let maxSec = 0;
    const nodes = queryAllDeep('span, div, time').filter((el) => {
      if (!el.getBoundingClientRect) return false;
      const r = el.getBoundingClientRect();
      if (r.top < window.innerHeight * 0.62 || r.width < 18 || r.width > 240 || r.height < 10 || r.height > 48) return false;
      if (el.children && el.children.length > 2) return false;
      return true;
    });
    const re = /\\b(?:(\\d{1,2}):)?(\\d{1,2}):(\\d{2})\\b/g;
    for (const n of nodes) {
      const txt = (n.textContent || '').trim();
      if (!txt || txt.length > 36 || !txt.includes(':')) continue;
      let m;
      re.lastIndex = 0;
      while ((m = re.exec(txt)) !== null) {
        let total = 0;
        if (m[1] !== undefined) {
          const p1 = parseInt(m[1], 10);
          const p2 = parseInt(m[2], 10);
          const p3 = parseInt(m[3], 10);
          if (p2 >= 60 || p3 >= 60) continue;
          const asMmSsFf = Math.round((p1 * 60 + p2 + Math.min(29, p3) / 30) * 10) / 10;
          const asHhMmSs = p1 * 3600 + p2 * 60 + p3;
          if (
            (knownVideoDurationSec > 0 && Math.abs(asMmSsFf - knownVideoDurationSec) <= 45) ||
            (p1 === 0 && asHhMmSs >= 180)
          ) {
            total = asMmSsFf;
          } else {
            total = asHhMmSs;
          }
        } else {
          const mm = parseInt(m[2], 10);
          const ss = parseInt(m[3], 10);
          if (mm >= 60 || ss >= 60) continue;
          total = mm * 60 + ss;
        }
        if (total > maxSec && total <= 1800) maxSec = total;
      }
    }
    return maxSec;
  }

  function captureMediaSnapshot() {
    const inVideoDetailEditor = isVideoDetailEditorView(null);
    const videos = queryAllDeep('video').filter((v) => isVisibleBox(v, 64, 40) && !isInsideSidenav(v));
    const videoUrls = [];
    const rawVideoUrls = [];
    let maxVideoDurationSec = 0;
    videos.forEach((v, i) => {
      const fp = extractVideoFingerprint(v, i);
      const rawSrc =
        v.currentSrc ||
        v.getAttribute('src') ||
        (v.querySelector('source[src]') && v.querySelector('source[src]').getAttribute('src')) ||
        '';
      const dur = Number.isFinite(v.duration) && v.duration > 0 ? Math.round(v.duration * 10) / 10 : 0;
      if (dur > maxVideoDurationSec) maxVideoDurationSec = dur;
      if (fp) videoUrls.push(fp);
      rawVideoUrls.push(rawSrc || fp);
    });

    const imgs = queryAllDeep('img').filter((img) => {
      if (!isVisibleBox(img, 95, 70) || isInsideSidenav(img)) return false;
      const r = img.getBoundingClientRect();
      if (r.top < 50 || r.bottom > window.innerHeight - 68) return false;
      return img.complete && (img.naturalWidth >= 110 || r.width >= 120);
    });

    const imageUrls = [];
    const rawImageUrls = [];
    imgs.forEach((img) => {
      const raw = extractNodeImageUrl(img);
      const norm = normalizeMediaUrl(raw);
      if (norm && !imageUrls.includes(norm)) {
        imageUrls.push(norm);
        rawImageUrls.push(raw);
      }
    });

    // v6.4 全 DOM 已挂载媒体图集合（不受视口底部 r.bottom 裁剪影响！彻底根治新占位卡把第 3 行旧卡片往下推 20px 进/出视口时被误判为「新视频出片」的 12 秒假完成 Bug！）
    const allDomImageUrls = [];
    const allDomRawImageUrls = [];
    queryAllDeep('img').forEach((img) => {
      if (isInsideSidenav(img)) return;
      const r = img.getBoundingClientRect ? img.getBoundingClientRect() : { width: 0, height: 0, left: 0 };
      if (r.left <= 60 || (img.naturalWidth < 95 && r.width < 95)) return;
      const raw = extractNodeImageUrl(img);
      const norm = normalizeMediaUrl(raw);
      if (norm && !allDomImageUrls.includes(norm)) {
        allDomImageUrls.push(norm);
        allDomRawImageUrls.push(raw);
      }
    });

    // 采集视频详情时间轴轨道带（y >= 72% 视口高度）内的胶片缩略图指纹与总时长读数，专供 Scenebuilder 延长出片判定！
    const timelineThumbUrls = [];
    if (inVideoDetailEditor) {
      const tlThumbs = queryAllDeep('img, [style*="background-image"]').filter((node) => {
        if (!isVisibleBox(node, 28, 18) || isInsideSidenav(node)) return false;
        const r = node.getBoundingClientRect();
        return r.top >= window.innerHeight * 0.70 && r.bottom <= window.innerHeight - 52 && r.left < window.innerWidth - 260;
      });
      tlThumbs.forEach((n) => {
        const norm = normalizeMediaUrl(extractNodeImageUrl(n));
        if (norm && !timelineThumbUrls.includes(norm)) timelineThumbUrls.push(norm);
      });
    }
    const timelineTotalSec = inVideoDetailEditor ? readTimelineMaxTimecodeSec(maxVideoDurationSec) : 0;
    const tlAddBtn = inVideoDetailEditor ? findTimelineAddClipButton() : null;
    const timelineAddClipX = tlAddBtn ? Math.round(tlAddBtn.getBoundingClientRect().left) : 0;
    const isExtendingClip = inVideoDetailEditor ? isVideoDetailActivelyExtending() : false;
    const isInExtendComposer = inVideoDetailEditor ? isAlreadyInExtendComposerState(null) : false;

    // 关键修复：Angular Material 的 mat-progress-bar / mdc-linear-progress 高度通常只有 3~6px，minH 放宽至 2px，
    // 同时严格排除播放器播放进度条/音量滑块及已完成 (aria-valuenow="100") 的静态进度条！
    const progressBarsAndSpinners = queryAllDeep(
      'mat-progress-spinner, mat-spinner, mat-progress-bar, .mdc-circular-progress, .mdc-linear-progress, [role="progressbar"], [aria-busy="true"]'
    ).filter((n) => {
      if (!isVisibleBox(n, 12, 2) || isInsideSidenav(n)) return false;
      const aria = ((n.getAttribute && (n.getAttribute('aria-label') || n.getAttribute('title'))) || '').toLowerCase();
      if (/播放|音量|时间轴|拖动|进度条指针|seek|scrub|volume|playback|buffer/i.test(aria)) return false;
      const valNow = n.getAttribute && n.getAttribute('aria-valuenow');
      const valMax = n.getAttribute && (n.getAttribute('aria-valuemax') || '100');
      if (valNow !== null && valNow !== '' && Number(valNow) >= Number(valMax)) return false;
      return true;
    });

    const shimmerNodes = queryAllDeep(
      '.animate-pulse, .animate-spin, [class*="shimmer"], [class*="skeleton"], [class*="generating"]'
    ).filter((n) => isVisibleBox(n, 18, 12) && !isInsideSidenav(n));

    const bodyText = (document.body ? document.body.innerText : '') || '';
    const hasEmptyCanvasHint = /开始创建或拖放媒体|start creating or drop media/i.test(bodyText);

    // v3.9 关键根因修复：严禁在整页 document.body.innerText 上泛匹配 "extending / creating / generating"！
    // 因为在 Google Flow 视频详情页右侧历史提示词卡片栏（含 button[aria-label="展开提示"]，x >= 70% 视口宽度）中，
    // 树突状细胞/巨噬细胞等英文分镜提示词本身就包含 "extending dendrites / extending pseudopods / creating / generating"，
    // 导致 v3.8 把已生成完毕的 19s 视频永久误判为 isGenerating=true 直到 300s 超时！
    // 现仅在短小的独立 UI 状态标签（<= 42 字符叶子节点，且严格排除输入框与右侧历史提示词卡片区）上检测明确的渲染状态短语：
    const detectGenuineProgressStatusText = () => {
      const statusLeaves = queryAllDeep('[role="status"], [aria-live], span, div, p');
      for (const n of statusLeaves) {
        if (!n.children || n.children.length > 0) continue;
        const raw = (n.textContent || '').replace(/\\s+/g, ' ').trim();
        if (raw.length < 2 || raw.length > 42) continue;
        if (!isVisibleBox(n, 10, 8) || isInsideSidenav(n)) continue;
        if (n.closest && n.closest('[role="textbox"], [contenteditable="true"], textarea, input')) continue;
        if (inVideoDetailEditor && n.getBoundingClientRect) {
          const nr = n.getBoundingClientRect();
          // 排除视频详情页右侧历史提示词记录列（如 x >= 70% 视口且位于时间轴上方）
          if (nr.left >= window.innerWidth * 0.70 && nr.top < window.innerHeight * 0.72) continue;
        }
        if (
          /正在生成|生成中|正在创建|正在扩展片段|正在延续镜头|正在延长|排队中|渲染中/.test(raw) ||
          /^(?:生成中|渲染中|处理中|generating|rendering|creating|extending)?\\s*\\d{1,2}\\s*%$/i.test(raw) ||
          (raw.length <= 28 && /^(?:generating|creating|extending\\s+clip|rendering|queued)(?:\\s*\\.\\.\\.|…|\\s+\\d{1,2}\\s*%)?$/i.test(raw))
        ) {
          return raw.slice(0, 32);
        }
      }
      return '';
    };
    const matchedProgressStatus = detectGenuineProgressStatusText();
    const hasProgressText = Boolean(matchedProgressStatus);

    const rawCanvasCards = queryAllDeep(
      'flow-asset-card, flow-media-card, flow-clip-card, flow-grid-tile-container, [data-testid*="asset"], [data-testid*="card"], [data-testid*="media"], article, figure'
    ).filter((c) => {
      if (!isVisibleBox(c, 110, 75) || isInsideSidenav(c)) return false;
      const r = c.getBoundingClientRect();
      return r.top > 48 && r.bottom < window.innerHeight - 55 && r.left > 60;
    });
    // 去重嵌套卡片，仅统计顶层画布媒体卡片数，并专门扫描卡片内联生成失败块（如「失败 / 我们发现了一些异常活动…退还本次生成的费用」）！
    const topCanvasCards = rawCanvasCards.filter((c) => !rawCanvasCards.some((other) => other !== c && other.contains(c)));
    let failedGenCardCount = 0;
    let latestFailedGenCardText = '';
    let isAntibotCardError = false;
    for (let fcIdx = 0; fcIdx < topCanvasCards.length; fcIdx++) {
      const cNode = topCanvasCards[fcIdx];
      const hasReadyVid = queryAllDeep('video', cNode).some((v) => Boolean(v.currentSrc || v.getAttribute('src')));
      if (hasReadyVid) continue;
      const cText = String((cNode.innerText || cNode.textContent) || '').replace(/\\s+/g, ' ').trim();
      if (!cText) continue;
      const hitAntibot = /异常活动|扩展程序可能会导致问题|退还本次生成的费用|unusual\\s+activity|extensions\\s+that\\s+modify|refund.*generation/i.test(cText);
      const hitGenFail =
        hitAntibot ||
        /违反.*政策|无法生成|生成失败|创建失败|请求失败|violat.*policy|failed\\s+to\\s+generate|generation\\s+failed|couldn't\\s+generate/i.test(cText);
      if (hitGenFail) {
        failedGenCardCount++;
        if (!latestFailedGenCardText) {
          latestFailedGenCardText = cText.slice(0, 110);
        }
        if (hitAntibot) isAntibotCardError = true;
      }
    }
    const hasPendingPlaceholderCard =
      !inVideoDetailEditor && topCanvasCards.length > (videos.length + imageUrls.length + failedGenCardCount);

    // v3.8 常驻普通功能提示过滤器：
    // Google Flow 在视频总长超过 15 秒（如延续完成变 19s/27s）退出延续模式时，会在底部输入框位置挂载带有 role="alert" 的常驻只读提示：
    // “block 时长超过 15 秒的视频无法编辑。将时长剪辑至 15 秒或更短，即可开始编辑。 自动剪辑”
    // 这完全不是报错，而是正常的 >15s 原位改片限制说明（点时间轴「+ → 延续镜头」即可继续延长），严禁误判为 PAGE_ALERT_ERROR！
    const isBenignFlowResidentNotice = (txt, alertNode) => {
      const norm = (txt || '').replace(/\\s+/g, ' ').trim();
      if (!norm) return true;
      if (
        /时长超过\\s*15\\s*秒|超过\\s*15\\s*秒的视频无法编辑|无法编辑.*剪辑|剪辑至\\s*15\\s*秒|剪辑至时长上限|自动剪辑/i.test(norm) ||
        /longer\\s+than\\s+15\\s*(s|sec|seconds)|cannot\\s+be\\s+edited|can't\\s+be\\s+edited|trim.*15\\s*(s|sec|seconds)|auto[-\\s]?trim/i.test(norm) ||
        /正在扩展片段|无法拆分|移离片段边缘|无法撤消|无法恢复/i.test(norm)
      ) {
        return true;
      }
      if (alertNode && alertNode.querySelector) {
        const autoTrimBtn = alertNode.querySelector('button[aria-label*="剪辑至时长上限"], button[aria-label*="Auto-trim" i]');
        if (autoTrimBtn) return true;
      }
      return false;
    };

    let pageErrorText = '';
    const alerts = queryAllDeep('mat-snack-bar-container, [role="alert"], [aria-live="assertive"], .toast, .snackbar').filter((n) => isVisibleBox(n, 60, 20));
    for (const a of alerts) {
      const t = (a.innerText || '').trim();
      if (isBenignFlowResidentNotice(t, a)) continue;
      if (
        /生成失败|创建失败|扩展失败|延续失败|请求失败|无法生成|无法创建|无法扩展|无法延续|无法处理|无法连接|出错|发生错误|配额|额度|点数不足|积分不足|次数已用完|过于频繁|违反|违规|审核|受限|服务繁忙|网络错误|something went wrong|generation failed|failed to generate|failed to create|failed to extend|quota|not enough credits|insufficient credits|rate limit|too many requests|policy|violat|try again later|server error/i.test(t)
      ) {
        pageErrorText = t.slice(0, 80);
        break;
      }
    }

    const generatingSignals = [];
    if (isExtendingClip) generatingSignals.push('extending_clip_lock');
    if (progressBarsAndSpinners.length > 0) generatingSignals.push(\`progress_bar:\${progressBarsAndSpinners.length}\`);
    if (shimmerNodes.length > 0) generatingSignals.push(\`shimmer:\${shimmerNodes.length}\`);
    if (hasProgressText) generatingSignals.push(\`status_text:\${matchedProgressStatus}\`);
    if (hasPendingPlaceholderCard) generatingSignals.push('pending_placeholder_card');

    return {
      inVideoDetailEditor,
      isExtendingClip,
      isInExtendComposer,
      hasTimelineAddClipBtn: Boolean(tlAddBtn),
      videoCount: videos.length,
      videoUrls,
      rawVideoUrls,
      maxVideoDurationSec,
      timelineTotalSec,
      timelineThumbUrls,
      timelineAddClipX,
      imageCount: imageUrls.length,
      imageUrls,
      rawImageUrls,
      allDomImageUrls,
      allDomRawImageUrls,
      failedGenCardCount,
      latestFailedGenCardText,
      isAntibotCardError,
      rawCanvasCardCount: topCanvasCards.length,
      canvasCardCount: Math.max(topCanvasCards.length, videos.length + imageUrls.length),
      hasPendingPlaceholderCard,
      hasEmptyCanvasHint,
      isGenerating: generatingSignals.length > 0,
      generatingSignals,
      pageErrorText
    };
  }

  function isButtonEnabled(btn) {
    if (!btn) return false;
    if (btn.disabled) return false;
    if (btn.getAttribute('aria-disabled') === 'true' || btn.hasAttribute('data-disabled')) return false;
    return true;
  }

  // 使用 CDP 硬件级真实鼠标点焦 + 原生 Input.insertText 写入提示词（彻底解决侧边栏夺焦与富文本不点亮发送键）
  async function hardwareFillPromptText(rawTarget, text, useCdp = true) {
    if (useCdp) {
      await ensureCdpViewportReady(true);
    }
    let el = rawTarget;
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    const rect = el.getBoundingClientRect();
    const cx = Math.round(rect.left + Math.min(48, rect.width / 2));
    const cy = Math.round(rect.top + rect.height / 2);

    if (!isEditableElement(el)) {
      const inner = resolveTargetAtPoint(el, cx, cy, 'input');
      if (isEditableElement(inner)) el = inner;
    }
    if (el.isContentEditable) {
      el = el.closest('[contenteditable="true"], [contenteditable="plaintext-only"]') || el;
    }

    // v3.7 若输入框内残留上一次重试未发出的旧提示词，且旁边存在 Google Flow 原生「清除提示」按钮，先一键清空再写入，确保表单 dirty 状态 100% 干净！
    if (readEditableText(el).trim().length > 0) {
      const clearPromptBtn = queryAllDeep('button[aria-label="清除提示"], button[aria-label="Clear prompt" i]').find(
        (b) => isVisibleBox(b, 14, 14) && !isInsideSidenav(b)
      );
      if (clearPromptBtn) {
        await smartHardwareOrDomClick(clearPromptBtn, useCdp);
        await sleep(140);
      }
    }

    // v6.4 无痕写入：CDP 模式下绝对不修改 Google Flow 输入框的任何 DOM 属性 (data-*) 或内联 style.outline！
    const hadResidualText = readEditableText(el).trim().length > 0;
    if (!useCdp || !isStealthFlowHost) {
      queryAllDeep('[data-flowstudio-active-input]').forEach((n) => n.removeAttribute('data-flowstudio-active-input'));
      el.setAttribute('data-flowstudio-active-input', '1');
    }

    const fillCoord = getCenterCoords(el);
    const fillRes = await askBackground({
      type: 'CDP_REAL_FILL',
      x: fillCoord.x,
      y: fillCoord.y,
      text,
      hasExistingText: hadResidualText,
      useCdp
    });
    await sleep(110);

    const prefix = text.trim().slice(0, Math.min(12, text.trim().length));
    let actualNow = readEditableText(el);
    if (!actualNow.includes(prefix)) {
      pushTrace('CDP 写入后检测到文本未完全同步，触发临时标记补写并即刻清除痕迹');
      el.setAttribute('data-flowstudio-active-input', '1');
      try {
        await askBackground({ type: 'MAIN_WORLD_INJECT', text });
        await sleep(80);
      } finally {
        el.removeAttribute('data-flowstudio-active-input');
      }
      actualNow = readEditableText(el);
    } else if (!isStealthFlowHost) {
      el.removeAttribute('data-flowstudio-active-input');
    }

    pushTrace(\`填入文本完成 (method=\${(fillRes && fillRes.method) || 'fallback'}, cdp=\${Boolean(fillRes && fillRes.cdpAvailable)}, len=\${actualNow.length})\`);

    if (!isStealthFlowHost) {
      const prevOutline = el.style.outline;
      el.style.outline = '2px solid #34D399';
      setTimeout(() => { el.style.outline = prevOutline; }, 900);
    }
    return { el, cdpAvailable: Boolean(fillRes && fillRes.cdpAvailable), cdpReason: fillRes && fillRes.cdpReason };
  }

  // v3.2 零瞎猜提交引擎：前置/重试双层模式硬锁 + CDP 硬件级真实点击最右侧箭头 + 多信号提交验收 + 结构化微步错误码
  async function submitAndVerifyAccepted(rawInputEl, bindings, promptText, beforeSnap, expectedMediaType, useCdp = true) {
    const plusBtn = autoFindPlusButton(rawInputEl, bindings.plusBtn);
    const expectedPrefix = promptText.trim().slice(0, Math.min(16, promptText.trim().length));
    let lastSubmitDesc = '未找到最右侧发送键';
    let lastSubmitEnabled = false;
    let lastCdpAvailable = false;
    let lastCdpReason = '';
    let cdpNote = '';

    for (let attempt = 1; attempt <= 2; attempt++) {
      // 0. 每次尝试（包括第 2 次重试！）前都强制复核当前图片/视频模式，严禁用户在网页切换模式后发生跨模式错发！
      const gateBeforeFill = verifyModeSafetyGate(expectedMediaType, bindings);
      if (!gateBeforeFill.safe) {
        pushTrace(gateBeforeFill.error);
        return {
          accepted: false,
          modeBlocked: true,
          failedMicroStep: 'mode_gate',
          errorCode: 'MODE_MISMATCH',
          detectedMode: gateBeforeFill.detected,
          error: gateBeforeFill.error
        };
      }

      // 1. 确保没有任何浮层弹窗遮挡
      if (isPickerOverlayOpen(rawInputEl)) {
        await forceClosePickerOverlay(rawInputEl, plusBtn, useCdp);
        await sleep(220);
      }

      // 2. 通过 CDP 硬件级真实点击输入框并原生写入提示词
      const targetInput = autoFindInput(bindings.input) || rawInputEl;
      const fillInfo = await hardwareFillPromptText(targetInput, promptText, useCdp);
      const realInput = fillInfo.el;
      lastCdpAvailable = Boolean(fillInfo.cdpAvailable);
      lastCdpReason = fillInfo.cdpReason || '';
      if (fillInfo.cdpReason === 'devtools_open') {
        cdpNote = '（提示：网页当前开着 F12 控制台占用了调试器，关闭 F12 即可激活 100% 硬件级真实鼠标！）';
      }

      // 3. 等待最多 1.4 秒让最右侧发送箭头 (→) 解除 disabled 灰态亮起
      let submitBtn = null;
      for (let w = 0; w < 7; w++) {
        submitBtn = autoFindSubmit(realInput, bindings.submit);
        if (isButtonEnabled(submitBtn)) break;
        await sleep(200);
      }

      // 4. 在真正按下发送键前最后 1 毫秒再次复核模式门禁锁！
      const gateRightBeforeClick = verifyModeSafetyGate(expectedMediaType, bindings);
      if (!gateRightBeforeClick.safe) {
        pushTrace(gateRightBeforeClick.error);
        return {
          accepted: false,
          modeBlocked: true,
          failedMicroStep: 'mode_gate',
          errorCode: 'MODE_MISMATCH',
          detectedMode: gateRightBeforeClick.detected,
          error: gateRightBeforeClick.error
        };
      }

      lastSubmitDesc = submitBtn
        ? \`\${describeElementShort(submitBtn)} @(\${getCenterCoords(submitBtn).x},\${getCenterCoords(submitBtn).y})\`
        : '未找到最右侧发送键';
      lastSubmitEnabled = isButtonEnabled(submitBtn);
      pushTrace(\`准备点击发送键 [attempt=\${attempt}]: \${lastSubmitDesc}, enabled=\${lastSubmitEnabled}\`);

      // v6.4 提交前拟人微停顿 (220~380ms)，且在 Google Flow 上严禁给发送按钮打 data-* 属性或橙色 style.outline 边框！
      await sleep(220 + Math.floor(Math.random() * 160));
      if (!isStealthFlowHost && submitBtn) {
        queryAllDeep('[data-flowstudio-active-submit]').forEach((n) => n.removeAttribute('data-flowstudio-active-submit'));
        submitBtn.setAttribute('data-flowstudio-active-submit', '1');
        const prevBtnOutline = submitBtn.style.outline;
        submitBtn.style.outline = '3px solid #F59E0B';
        setTimeout(() => { submitBtn.style.outline = prevBtnOutline; }, 1100);
      }

      const checkAcceptedNow = () => {
        const latestInput = autoFindInput(bindings.input) || realInput;
        const remainingText = readEditableText(latestInput).trim();
        const snapNow = captureMediaSnapshot();
        const latestSubmit = autoFindSubmit(latestInput, bindings.submit);

        const inputWasConsumed =
          remainingText.length === 0 ||
          (!remainingText.includes(expectedPrefix) && remainingText.length < promptText.length * 0.4);
        const emptyHintCleared = beforeSnap.hasEmptyCanvasHint && !snapNow.hasEmptyCanvasHint;
        const mediaOrCardStarted =
          snapNow.videoUrls.length > beforeSnap.videoUrls.length ||
          snapNow.imageUrls.length > beforeSnap.imageUrls.length ||
          snapNow.canvasCardCount > beforeSnap.canvasCardCount ||
          (snapNow.isGenerating && !beforeSnap.isGenerating);
        const submitBecameBusy = lastSubmitEnabled && latestSubmit && !isButtonEnabled(latestSubmit);

        if (inputWasConsumed || emptyHintCleared || mediaOrCardStarted || submitBecameBusy) {
          return { ok: true, snapNow };
        }
        return null;
      };

      // Stage 1: CDP 硬件级真实鼠标左键点击最右侧发送键（等同人手物理点击！）
      // Stage 2: MAIN 世界原生 btn.click() + form.requestSubmit()
      // Stage 3: CDP 硬件级真实键盘回车键 Enter
      for (let stage = 1; stage <= 3; stage++) {
        if (stage === 1) {
          if (!submitBtn || !lastSubmitEnabled) continue;
          const freshCoords = getCenterCoords(submitBtn);
          let clickedByCdp = false;
          if (useCdp) {
            const cdpClick = await askBackground({ type: 'CDP_REAL_CLICK', x: freshCoords.x, y: freshCoords.y });
            clickedByCdp = Boolean(cdpClick && cdpClick.ok);
          }
          if (!clickedByCdp) {
            if (submitBtn) submitBtn.setAttribute('data-flowstudio-active-submit', '1');
            try { await askBackground({ type: 'MAIN_WORLD_SUBMIT', stage: 1 }); } finally { if (submitBtn) submitBtn.removeAttribute('data-flowstudio-active-submit'); }
          }
        } else if (stage === 2) {
          if (!submitBtn) continue;
          submitBtn.setAttribute('data-flowstudio-active-submit', '1');
          try { await askBackground({ type: 'MAIN_WORLD_SUBMIT', stage: 2 }); } finally { submitBtn.removeAttribute('data-flowstudio-active-submit'); }
        } else if (stage === 3) {
          const ic = getCenterCoords(realInput);
          if (useCdp) {
            await askBackground({ type: 'CDP_REAL_CLICK', x: ic.x, y: ic.y });
            await sleep(40);
            await askBackground({ type: 'CDP_REAL_KEY', key: 'Enter' });
          } else {
            await askBackground({ type: 'MAIN_WORLD_SUBMIT', stage: 3 });
          }
        }

        const polls = stage === 1 ? 4 : 3;
        for (let p = 0; p < polls; p++) {
          await sleep(340);
          const hit = checkAcceptedNow();
          if (hit) {
            pushTrace(\`✅ 提交已被网页成功接收 (attempt=\${attempt}, stage=\${stage})\`);
            return {
              accepted: true,
              attempts: attempt,
              stage,
              cdpAvailable: lastCdpAvailable,
              cdpReason: lastCdpReason,
              snapNow: hit.snapNow
            };
          }
        }
      }

      if (attempt === 1) {
        await forceClosePickerOverlay(realInput, plusBtn, useCdp);
        await sleep(260);
      }
    }

    const snapFinal = captureMediaSnapshot();
    if (snapFinal.pageErrorText) {
      pushTrace(\`❌ 网页弹出错误提示: \${snapFinal.pageErrorText}\`);
      return {
        accepted: false,
        failedMicroStep: 'submit_verify',
        errorCode: 'PAGE_ALERT_ERROR',
        cdpAvailable: lastCdpAvailable,
        cdpReason: lastCdpReason,
        error: \`网页弹出错误提示：“\${snapFinal.pageErrorText}”\`
      };
    }

    const errCode = !lastSubmitEnabled ? 'SUBMIT_DISABLED' : 'SUBMIT_NO_RESPONSE';
    const stateHint = !lastSubmitEnabled
      ? \`发送键 [\${lastSubmitDesc}] 仍处于灰态未亮起 \${cdpNote}\`
      : \`已点击发送键 [\${lastSubmitDesc}] 但网页未接收提示词 \${cdpNote}\`;

    pushTrace(\`❌ 提交校验未通过 (\${errCode}): \${stateHint}\`);
    return {
      accepted: false,
      failedMicroStep: 'submit_verify',
      errorCode: errCode,
      cdpAvailable: lastCdpAvailable,
      cdpReason: lastCdpReason,
      error: \`提交校验未通过：\${stateHint}\`
    };
  }

  // 生成零隐私泄露的「网页现场 DOM X光诊断快照 JSON」，用于彻底终结黑盒瞎猜！
  function buildDomXraySnapshot(bindings) {
    const inputEl = autoFindInput(bindings.input);
    const modeBtn = autoFindModeCapsuleButton(inputEl, bindings.modeBtn);
    const detectedMode = detectCapsuleMediaAndRatio(modeBtn);

    const serializeNode = (el, idx) => {
      if (!el || !el.getBoundingClientRect) return null;
      const r = el.getBoundingClientRect();
      const b = buildElementBinding(el);
      return {
        index: idx,
        tag: (el.tagName || '').toLowerCase(),
        role: el.getAttribute('role') || undefined,
        text: ((el.textContent || '').replace(/\\s+/g, ' ').trim()).slice(0, 48),
        ariaLabel: el.getAttribute('aria-label') || undefined,
        placeholder: el.getAttribute('placeholder') || undefined,
        title: el.getAttribute('title') || undefined,
        disabled: Boolean(el.disabled || el.getAttribute('aria-disabled') === 'true' || el.hasAttribute('data-disabled')),
        ariaExpanded: el.getAttribute('aria-expanded') || undefined,
        dataState: el.getAttribute('data-state') || undefined,
        iconSig: extractIconSig(el) || undefined,
        selector: (b && b.selector) || undefined,
        rect: {
          x: Math.round(r.left),
          y: Math.round(r.top),
          w: Math.round(r.width),
          h: Math.round(r.height)
        }
      };
    };

    const allBtns = queryAllDeep('button, [role="button"]').filter((b) => isVisibleBox(b, 14, 14) && !isInsideSidenav(b));
    const promptBarButtons = allBtns
      .filter((b) => {
        const r = b.getBoundingClientRect();
        if (inputEl) {
          const ir = inputEl.getBoundingClientRect();
          return r.bottom >= ir.top - 95 && r.top <= ir.bottom + 95;
        }
        return r.top >= window.innerHeight * 0.65;
      })
      .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
      .slice(0, 18)
      .map((b, i) => serializeNode(b, i))
      .filter(Boolean);

    const overlays = getOpenFloatingOverlays(inputEl);
    const openPopovers = overlays.map((ov, i) => {
      const r = ov.getBoundingClientRect();
      const opts = queryAllDeep(
        'button, mat-button-toggle, mat-option, mat-chip-option, mat-select, [role="tab"], [role="radio"], [role="menuitem"], [role="menuitemradio"], [role="option"], [role="combobox"], [role="button"]',
        ov
      )
        .filter((o) => isVisibleBox(o, 16, 12))
        .slice(0, 28)
        .map((o, oi) => serializeNode(o, oi))
        .filter(Boolean);
      return {
        index: i,
        tag: (ov.tagName || '').toLowerCase(),
        role: ov.getAttribute('role') || undefined,
        className: (typeof ov.className === 'string' ? ov.className.slice(0, 60) : undefined) || undefined,
        rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
        options: opts
      };
    });

    const snap = captureMediaSnapshot();
    const extBtns = queryAllDeep('button, mat-button-toggle, mat-chip-option, a, [role="menuitem"], [role="button"]')
      .filter((b) => {
        if (!isVisibleBox(b, 14, 14) || isInsideSidenav(b)) return false;
        const t = collectAllElementSignals(b);
        return t.includes('延续镜头') || t.includes('延续') || t.includes('延长') || t.includes('续写') || t.includes('扩展') || t.includes('extend');
      })
      .slice(0, 6)
      .map((b, i) => serializeNode(b, i))
      .filter(Boolean);

    const mediaCardsSample = queryAllDeep('video')
      .filter((v) => isVisibleBox(v, 64, 40) && !isInsideSidenav(v))
      .slice(0, 4)
      .map((v, idx) => {
        const card = resolveTightMediaCard(v);
        const r = card.getBoundingClientRect();
        const vr = v.getBoundingClientRect();
        const cardBtns = queryAllDeep('button, a, [role="button"]', card)
          .slice(0, 10)
          .map((cb) => {
            const tip = readAriaLinkedText(cb);
            const aria = cb.getAttribute('aria-label') || '';
            const txt = ((cb.textContent || '').replace(/\\s+/g, ' ').trim()).slice(0, 22);
            return \`\${txt}\${aria ? \`[aria=\${aria}]\` : ''}\${tip ? \`[tip=\${tip}]\` : ''}\`;
          });
        return {
          index: idx,
          wrapperTag: (card.tagName || '').toLowerCase(),
          durationSec: Number.isFinite(v.duration) && v.duration > 0 ? Math.round(v.duration * 10) / 10 : 0,
          text: ((card.textContent || '').replace(/\\s+/g, ' ').trim()).slice(0, 48),
          rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
          videoRect: { x: Math.round(vr.left), y: Math.round(vr.top), w: Math.round(vr.width), h: Math.round(vr.height) },
          cardButtons: cardBtns
        };
      });

    const workspaceButtonsSample = queryAllDeep('button, a, [role="button"], [role="menuitem"]')
      .filter((b) => {
        if (!isVisibleBox(b, 14, 14) || isInsideSidenav(b) || isGlobalHeaderOrAccountControl(b)) return false;
        const r = b.getBoundingClientRect();
        return r.bottom < window.innerHeight - 85;
      })
      .slice(0, 20)
      .map((b, idx) => {
        const base = serializeNode(b, idx);
        const tip = readAriaLinkedText(b);
        if (base && tip) base.tooltip = tip.slice(0, 40);
        return base;
      })
      .filter(Boolean);

    const timelineAndComposerChipsSample = collectAllVisibleInteractiveNodes(document)
      .filter((n) => n.tagName !== 'BUTTON' && n.getBoundingClientRect().top >= window.innerHeight * 0.68)
      .slice(0, 14)
      .map((n, idx) => {
        const base = serializeNode(n, idx);
        const tip = readAriaLinkedText(n);
        if (base && tip) base.tooltip = tip.slice(0, 40);
        return base;
      })
      .filter(Boolean);

    return {
      schema: 'flow_dom_xray_v3',
      capturedAt: new Date().toISOString(),
      host: location.hostname,
      viewport: { w: window.innerWidth, h: window.innerHeight },
      agentVersion: AGENT_VER,
      detectedMode,
      promptInput: inputEl ? serializeNode(inputEl, 0) : null,
      promptBarButtons,
      openPopovers,
      canvasState: {
        inVideoDetailEditor: snap.inVideoDetailEditor,
        isExtendingClip: snap.isExtendingClip,
        isInExtendComposer: snap.isInExtendComposer,
        hasTimelineAddClipBtn: snap.hasTimelineAddClipBtn,
        videoCount: snap.videoCount,
        maxVideoDurationSec: snap.maxVideoDurationSec,
        timelineTotalSec: snap.timelineTotalSec,
        timelineThumbCount: (snap.timelineThumbUrls || []).length,
        imageCount: snap.imageCount,
        canvasCardCount: snap.canvasCardCount,
        hasPendingPlaceholderCard: snap.hasPendingPlaceholderCard,
        hasEmptyCanvasHint: snap.hasEmptyCanvasHint,
        isGenerating: snap.isGenerating,
        generatingSignals: snap.generatingSignals,
        visibleExtendButtons: extBtns,
        mediaCardsSample,
        workspaceButtonsSample,
        timelineAndComposerChipsSample
      },
      lastTrace: executionTrace.slice(-42)
    };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (window.__FLOW_STUDIO_AGENT_VER__ !== AGENT_VER) return false;

    if (msg.type === 'PING') {
      sendResponse({ pong: true, ver: AGENT_VER, host: location.hostname });
      return true;
    }

    if (msg.type === 'DUMP_DOM_XRAY') {
      const report = buildDomXraySnapshot(msg.bindings || {});
      showPageToast('🔬 已采集当前网页 DOM X光快照并复制到剪贴板！', false);
      sendResponse({ ok: true, report });
      return true;
    }

    if (msg.type === 'START_MACRO_RECORD') {
      stopPickMode();
      recordingMacroKey = msg.macroKey;
      recordedMacroSteps = [];
      ensurePickerOverlays();
      topBanner.style.display = 'block';
      topBanner.style.borderColor = '#F43F5E';
      const labelMap = {
        switchToImage: '切换为【图片 · 16:9】模式',
        switchToVideo: '切换为【视频 · 16:9 · 15秒】模式',
        clickExtend: '点开最新视频并点击【延长/Extend】'
      };
      topBanner.innerHTML = \`🔴 示教录制已开启：请像平时一样在网页上亲自操作【<span style="color:#FDA4AF;">\${labelMap[recordingMacroKey] || recordingMacroKey}</span>】，完成后点侧边栏「⏹ 保存录制」！\`;
      sendResponse({ ok: true });
      return true;
    }

    if (msg.type === 'STOP_MACRO_RECORD') {
      const steps = recordedMacroSteps.slice();
      const key = recordingMacroKey;
      stopMacroRecordMode();
      showPageToast(\`✅ 已保存示教动作宏（共 \${steps.length} 步真实点击）！\`, false);
      sendResponse({ ok: true, macroKey: key, steps });
      return true;
    }

    if (msg.type === 'REPLAY_MACRO') {
      (async () => {
        const res = await replayRecordedMacroSteps(msg.steps || [], msg.useCdp !== false);
        showPageToast(res.ok ? '▶️ 已按您录制的真实鼠标轨迹回放完毕！' : '⚠️ 尚未录制该动作宏', !res.ok);
        sendResponse(res);
      })();
      return true;
    }

    if (msg.type === 'START_PICK') {
      stopMacroRecordMode();
      pickingRole = msg.role;
      ensurePickerOverlays();
      topBanner.style.display = 'block';
      topBanner.style.borderColor = '#38BDF8';
      const extraTip = msg.role === 'extend'
        ? '（请先点开任意一段已生成的视频，看到底部的“延长/Extend”按钮后再点击它！）'
        : '';
      topBanner.innerHTML = \`🎯 Flow Studio 点选已激活：请左键点击本网页的【<span style="color:#38BDF8;">\${ROLE_LABELS[msg.role] || msg.role}</span>】\${extraTip}（按 Esc 取消）\`;
      sendResponse({ ok: true, host: location.hostname });
      return true;
    }

    if (msg.type === 'CANCEL_PICK') {
      stopPickMode();
      sendResponse({ ok: true });
      return true;
    }

    if (msg.type === 'EXIT_DETAIL_IF_TRAPPED') {
      (async () => {
        try {
          const exited = await exitVideoDetailIfTrapped(msg.bindings || {}, msg.useCdp !== false);
          sendResponse({ ok: true, exited });
        } catch (err) {
          sendResponse({ ok: false, error: (err && err.message) || 'exit_detail_error' });
        }
      })();
      return true;
    }

    if (msg.type === 'SWITCH_FLOW_MODE') {
      (async () => {
        try {
          const res = await autoSwitchFlowMediaMode(
            msg.bindings || {},
            msg.targetMode,
            msg.aspectRatio,
            msg.recordedMacro || null,
            msg.useCdp !== false
          );
          if (res.ok) {
            const modeLabel = msg.targetMode === 'image' ? '图片基准图模式' : '视频生成模式';
            const toastMsg = res.skipped
              ? \`✅ 当前已是【\${modeLabel}】，免切换直接继续！\`
              : res.usedMacro
              ? \`▶️ 已按您的示教录制精准切换至【\${modeLabel}】！\`
              : \`⚙️ 已将网页模式切换为：【\${modeLabel}】\`;
            showPageToast(toastMsg, false);
          }
          sendResponse(res);
        } catch (err) {
          sendResponse({ ok: false, error: (err && err.message) || '切换模式异常' });
        }
      })();
      return true;
    }

    if (msg.type === 'OPEN_PLUS_DRAWER') {
      (async () => {
        const bindings = msg.bindings || {};
        const inputEl = autoFindInput(bindings.input);
        await clearAttachedIngredientChips(inputEl, msg.useCdp !== false);
        const res = await autoOpenAndPickIngredientsByFingerprint(inputEl, bindings, [], 0, false, msg.useCdp !== false);
        if (res.opened) {
          showPageToast('📂 已打开参考图 [+] 面板，勾选后直接点侧边栏「继续」（插件会自动关窗）！', false);
        }
        sendResponse(res);
      })();
      return true;
    }

    if (msg.type === 'FORCE_CLOSE_OVERLAYS') {
      (async () => {
        const bindings = msg.bindings || {};
        const inputEl = autoFindInput(bindings.input);
        const plusBtn = autoFindPlusButton(inputEl, bindings.plusBtn);
        const closed = await forceClosePickerOverlay(inputEl, plusBtn, msg.useCdp !== false);
        sendResponse({ ok: true, closed });
      })();
      return true;
    }

    if (msg.type === 'QUERY_MEDIA_STATE') {
      const snap = captureMediaSnapshot();
      const inputEl = autoFindInput((msg.bindings || {}).input);
      const modeBtn = autoFindModeCapsuleButton(inputEl, (msg.bindings || {}).modeBtn);
      sendResponse({
        ...snap,
        detectedMode: detectCapsuleMediaAndRatio(modeBtn),
        overlayOpen: isPickerOverlayOpen(inputEl),
        remainingInputLen: readEditableText(inputEl).trim().length,
        host: location.hostname
      });
      return true;
    }

    // 零消耗全真预演：用 CDP 硬件真实打字写入输入框，并真实验证最右侧发送键 (→) 是否点亮且坐标锁定正确（不点击发送！）
    if (msg.type === 'TEST_FILL') {
      (async () => {
        const bindings = msg.bindings || {};
        const useCdp = msg.useCdp !== false;
        const inputEl = autoFindInput(bindings.input);
        if (!inputEl) {
          showPageToast('未找到输入框，请先点「🎯 输入框」在网页上点一下输入框', true);
          sendResponse({ ok: false, error: '未找到输入框，请先点选绑定输入框位置' });
          return;
        }
        await forceClosePickerOverlay(inputEl, autoFindPlusButton(inputEl, bindings.plusBtn), useCdp);
        const fillInfo = await hardwareFillPromptText(
          inputEl,
          msg.sampleText || 'Flow Studio v3.0 CDP 硬件级真键鼠自检成功（请看右侧发送键已橙色框定亮起）',
          useCdp
        );
        await sleep(260);
        const submitBtn = autoFindSubmit(fillInfo.el, bindings.submit);
        const enabled = isButtonEnabled(submitBtn);
        const modeBtn = autoFindModeCapsuleButton(fillInfo.el, bindings.modeBtn);
        const modeInfo = detectCapsuleMediaAndRatio(modeBtn);

        let submitReport = '未定位到右侧发送键';
        if (submitBtn) {
          const sc = getCenterCoords(submitBtn);
          submitReport = \`\${describeElementShort(submitBtn)} @(\${sc.x},\${sc.y}) [\${enabled ? '✅已成功点亮可发送' : '⚠️仍处于disabled灰态'}]\`;
          const prev = submitBtn.style.outline;
          submitBtn.style.outline = '3px solid #F59E0B';
          setTimeout(() => { submitBtn.style.outline = prev; }, 1800);
        }

        showPageToast(
          enabled
            ? \`✅ 自检完美通过！发送键已亮起并橙框锁定，当前模式识别为：\${modeInfo.mode}\`
            : \`⚠️ 文字已填入，但发送键未亮起：\${submitReport}\`,
          !enabled
        );
        sendResponse({
          ok: true,
          submitEnabled: enabled,
          cdpAvailable: fillInfo.cdpAvailable,
          cdpReason: fillInfo.cdpReason,
          inputDesc: describeElementShort(fillInfo.el),
          submitDesc: submitReport,
          detectedMode: modeInfo
        });
      })();
      return true;
    }

    if (msg.type === 'RUN_STEP') {
      (async () => {
        try {
        const bindings = msg.bindings || {};
        const extendMode = msg.extendMode || 'detail_extend';
        const useCdp = msg.useCdp !== false;
        const expectedMediaType = msg.expectedMediaType || null; // 'image' | 'video' | null
        const skipExtendClick = Boolean(msg.skipExtendClick);

        let initialInput = autoFindInput(bindings.input);
        if (!skipExtendClick && !msg.isExtend && isPickerOverlayOpen(initialInput)) {
          await forceClosePickerOverlay(initialInput, autoFindPlusButton(initialInput, bindings.plusBtn), useCdp);
          await sleep(240);
        }

        // 纯退出详情页辅助调用（当 promptText 为空且 exitDetailOnNewAct=true 时）
        if (!msg.promptText && msg.exitDetailOnNewAct) {
          await exitVideoDetailIfTrapped(bindings, useCdp);
          sendResponse({ ok: true, exitedDetailOnly: true });
          return;
        }

        // 微步 2A：延长镜头必须成功进入视频详情并点击时间轴末尾「+ (添加片段) → 延续镜头」（严防误在主画布新建独立视频或误在 "描述如何编辑此视频…" 原位改片！）
        if (msg.isExtend && extendMode === 'detail_extend' && !skipExtendClick) {
          const enteredExtend = await enterVideoDetailAndClickExtend(
            bindings,
            msg.lastGeneratedVideoUrl || '',
            msg.extendMacro || null,
            useCdp,
            msg.targetDurationSec || 10,
            msg.knownIngredientUrls || []
          );
          if (!enteredExtend) {
            const extErr = '未能自动激活视频详情时间轴「+ (添加片段) → 延续镜头」状态，已安全刹车（防止误在“描述如何编辑此视频…”中改写上一段视频）！您可以在网页点进视频详情页 → 点时间轴末尾「+」→ 点「延续镜头」，再点侧边栏绿色「✍️ 我已在网页点开延长→立即直接填词并发送」。';
            pushTrace('❌ ' + extErr);
            showPageToast('⚠️ ' + extErr, true);
            sendResponse({
              ok: false,
              failedMicroStep: 'extend_enter',
              errorCode: 'EXTEND_BTN_NOT_FOUND',
              error: extErr,
              recentTrace: executionTrace.slice(-22)
            });
            return;
          }
        } else if (msg.isExtend && skipExtendClick) {
          // 防呆护栏：若用户点了「✍️ 已点延长→直发」，但网页仍停留在默认「描述如何编辑此视频…」原位改片态或「时长超过 15 秒的视频无法编辑」只读态，先自动点一次「+ → 延续镜头」切入续接态！
          if (isInPlaceVideoEditInput(autoFindInput(bindings.input)) || hasOver15sCannotEditBanner() || !autoFindInput(bindings.input)) {
            pushTrace('✍️ 用户点击直发延长，检测到底部尚未解锁「接下来呢？」延续输入框，自动触发时间轴「+ → 延续镜头」...');
            await activateExtendInVideoDetailView(bindings, msg.targetDurationSec || 10, useCdp);
          } else {
            pushTrace('✍️ 用户确认已在网页点开「延续镜头」，跳过找延长键，直接填词并发送！');
          }
        } else if (!msg.isExtend && (msg.exitDetailOnNewAct || isVideoDetailEditorView(bindings) || isImageDetailEditorView())) {
          const exited = await exitVideoDetailIfTrapped(bindings, useCdp);
          if (exited && expectedMediaType) {
            await autoSwitchFlowMediaMode(bindings, expectedMediaType, msg.aspectRatio || '16:9', msg.recordedModeMacro || null, useCdp);
          }
        }

        let inputEl = autoFindInput(bindings.input);
        if (!inputEl) {
          const inpErr = '未识别到底部提示词输入框（可能处于非创作子页面或弹窗遮挡），请确认页面状态或点「🎯 点选输入框」绑定';
          pushTrace('❌ ' + inpErr);
          showPageToast(inpErr, true);
          sendResponse({
            ok: false,
            failedMicroStep: 'fill_prompt',
            errorCode: 'INPUT_NOT_FOUND',
            error: inpErr,
            recentTrace: executionTrace.slice(-15)
          });
          return;
        }

        // 微步 1（v7.4.1 全入口自适应切模 + 硬门禁双保险）：无论通过分步按钮、单步执行、断点续跑还是风控刷新后重跑进入，只要检测到图片/视频模式或已知画幅不符，先全自动切换！
        let currentModeBtn = autoFindModeCapsuleButton(inputEl, bindings.modeBtn);
        let currentDetectedMode = detectCapsuleMediaAndRatio(currentModeBtn);
        if (!msg.isExtend && expectedMediaType) {
          const needAutoModeSwitch =
            (currentDetectedMode.mode !== 'unknown' && currentDetectedMode.mode !== expectedMediaType) ||
            (currentDetectedMode.ratio !== 'unknown' && Boolean(msg.aspectRatio) && currentDetectedMode.ratio !== msg.aspectRatio);
          if (needAutoModeSwitch) {
            pushTrace(\`检测到当前胶囊为 \${currentDetectedMode.mode}·\${currentDetectedMode.ratio}，自动切换至目标 \${expectedMediaType}·\${msg.aspectRatio || '16:9'}...\`);
            await autoSwitchFlowMediaMode(
              bindings,
              expectedMediaType,
              msg.aspectRatio || '16:9',
              msg.recordedModeMacro || null,
              useCdp
            );
            await sleep(260);
            inputEl = autoFindInput(bindings.input) || inputEl;
            currentModeBtn = autoFindModeCapsuleButton(inputEl, bindings.modeBtn);
            currentDetectedMode = detectCapsuleMediaAndRatio(currentModeBtn);
          }
          const preGate = verifyModeSafetyGate(expectedMediaType, bindings);
          if (!preGate.safe) {
            pushTrace('❌ ' + preGate.error);
            showPageToast(preGate.error, true);
            sendResponse({
              ok: false,
              modeBlocked: true,
              failedMicroStep: 'mode_gate',
              errorCode: 'MODE_MISMATCH',
              detectedMode: preGate.detected || currentDetectedMode,
              error: preGate.error,
              recentTrace: executionTrace.slice(-15)
            });
            return;
          }
        }

        // 微步 2B：按生图 URL 指纹自动勾选参考图并严格核验抽屉是否彻底关闭（延长上下文绝不清空已有延长视频锚点胶囊）
        let pickedInfo = { opened: false, pickedCount: 0, overlayClosed: true };
        if (msg.autoPickIngredients && Array.isArray(msg.targetIngredients) && msg.targetIngredients.length > 0) {
          pickedInfo = await autoOpenAndPickIngredientsByFingerprint(
            inputEl,
            bindings,
            msg.targetIngredients,
            msg.totalIngredientsCount || 3,
            true,
            useCdp,
            Boolean(msg.isExtend)
          );
          inputEl = autoFindInput(bindings.input) || inputEl;
          if (!pickedInfo.overlayClosed || isPickerOverlayOpen(inputEl)) {
            await forceClosePickerOverlay(inputEl, autoFindPlusButton(inputEl, bindings.plusBtn), useCdp);
            await sleep(260);
          }
          if (isPickerOverlayOpen(inputEl)) {
            const ovErr = '参考图选取弹窗未能自动关闭，已安全拦截防止空点发送！请在网页关掉素材弹窗后点「原地重试」。';
            pushTrace('❌ ' + ovErr);
            showPageToast('⚠️ ' + ovErr, true);
            sendResponse({
              ok: false,
              failedMicroStep: 'mount_ingredients',
              errorCode: 'INGREDIENT_OVERLAY_STUCK',
              error: ovErr,
              detectedMode: currentDetectedMode,
              recentTrace: executionTrace.slice(-15)
            });
            return;
          }
        }

        // 微步 3 & 4：CDP 硬件真实写入 + 最右侧发送键点击与多信号接收验收
        const beforeSnap = captureMediaSnapshot();
        const verifyRes = await submitAndVerifyAccepted(
          inputEl,
          bindings,
          msg.promptText,
          beforeSnap,
          msg.isExtend ? null : expectedMediaType,
          useCdp
        );

        if (!verifyRes.accepted) {
          showPageToast('⚠️ ' + verifyRes.error, true);
          sendResponse({
            ok: false,
            modeBlocked: Boolean(verifyRes.modeBlocked),
            failedMicroStep: verifyRes.failedMicroStep || 'submit_verify',
            errorCode: verifyRes.errorCode || 'SUBMIT_NO_RESPONSE',
            cdpAvailable: verifyRes.cdpAvailable,
            cdpReason: verifyRes.cdpReason,
            detectedMode: verifyRes.detectedMode || currentDetectedMode,
            error: verifyRes.error,
            beforeSnap,
            recentTrace: executionTrace.slice(-15)
          });
          return;
        }

        sendResponse({
          ok: true,
          attempts: verifyRes.attempts,
          stage: verifyRes.stage,
          cdpAvailable: verifyRes.cdpAvailable,
          cdpReason: verifyRes.cdpReason,
          detectedMode: currentDetectedMode,
          pickedCount: pickedInfo.pickedCount,
          pickedOpened: Boolean(pickedInfo.opened),
          beforeSnap,
          recentTrace: executionTrace.slice(-10)
        });
        } catch (stepErr) {
          const errMsg = (stepErr && stepErr.message) || '执行分镜脚本异常';
          pushTrace('❌ RUN_STEP 异常: ' + errMsg);
          sendResponse({
            ok: false,
            failedMicroStep: 'fill_prompt',
            errorCode: 'STEP_SCRIPT_ERROR',
            error: errMsg,
            recentTrace: executionTrace.slice(-15)
          });
        }
      })();
      return true;
    }

    // ========================================================================
    // v4.1 防 403 全自动收片引擎：mat-sidenav-content 真实滚动容器寻址 + 实时续签刷新 + 无Cookie优先智能拉流
    // ========================================================================
    // v7.0.2 穿透 Shadow DOM + 卡片祖先链回溯 + 2px 实测可滚性探针：
    // 彻底根治旧版 document.querySelectorAll 漏检 Shadow Root 内滚动层、以及把 overflow:hidden 的非滚动外层排在 scs[0] 导致 scrollTop 恒读为 0 的 Bug！
    const canElementActuallyScroll = (el) => {
      if (!el || el.scrollHeight <= el.clientHeight + 16) return false;
      if (el.scrollTop > 0) return true;
      const st = window.getComputedStyle(el);
      const oy = (st && st.overflowY) || '';
      if (oy === 'hidden' || oy === 'clip') return false;
      const prev = el.scrollTop;
      try {
        el.scrollTop = prev + 2;
        const moved = el.scrollTop !== prev;
        el.scrollTop = prev;
        if (moved) return true;
      } catch (_e) {}
      return /(auto|scroll|overlay)/i.test(oy);
    };

    const findFlowScrollContainers = () => {
      const merged = [];
      const seen = new Set();
      const ancestorPriority = new Set();

      // 1) 最权威路径：直接从当前可见的 flow-grid-tile-container 视频卡片沿 DOM + ShadowHost 向上攀爬定位真实滚动父容器
      const sampleCards = queryAllDeep('flow-grid-tile-container, flow-asset-card, flow-media-card, flow-clip-card');
      for (let cIdx = 0; cIdx < Math.min(4, sampleCards.length); cIdx++) {
        let cur = sampleCards[cIdx];
        let depth = 0;
        while (cur && depth < 28) {
          depth++;
          const nextParent = cur.parentElement || (cur.getRootNode && cur.getRootNode().host) || null;
          cur = nextParent;
          if (!cur || cur === document.body || cur === document.documentElement) break;
          if (!seen.has(cur) && !isInsideSidenav(cur) && canElementActuallyScroll(cur)) {
            seen.add(cur);
            ancestorPriority.add(cur);
            merged.push(cur);
          }
        }
      }

      // 2) 全局穿透全部 Shadow DOM 自定义标签 (如 <flow-*>, <cdk-*>, <mat-*>, div 等) 扫描所有真实可滚容器
      const deepAll = queryAllDeep('*');
      for (let i = 0; i < deepAll.length; i++) {
        const el = deepAll[i];
        if (!el || seen.has(el)) continue;
        if ((el.scrollHeight || 0) <= (el.clientHeight || 0) + 16) continue;
        if (isInsideSidenav(el) || !el.getBoundingClientRect) continue;
        const r = el.getBoundingClientRect();
        if (r.width > window.innerWidth * 0.28 && r.height > window.innerHeight * 0.28 && canElementActuallyScroll(el)) {
          seen.add(el);
          merged.push(el);
        }
      }

      const docScroller = document.scrollingElement || document.documentElement;
      if (docScroller && !seen.has(docScroller) && docScroller.scrollHeight > docScroller.clientHeight + 20) {
        seen.add(docScroller);
        merged.push(docScroller);
      }

      merged.sort((a, b) => {
        const aAnc = ancestorPriority.has(a) ? 1 : 0;
        const bAnc = ancestorPriority.has(b) ? 1 : 0;
        if (aAnc !== bAnc) return bAnc - aAnc;
        return (b.scrollHeight - b.clientHeight) - (a.scrollHeight - a.clientHeight);
      });
      return merged;
    };

    const getFlowScrollTop = (scs) => {
      let maxTop = window.scrollY || 0;
      if (scs && scs.length > 0) {
        for (let i = 0; i < scs.length; i++) {
          const t = Number(scs[i] && scs[i].scrollTop) || 0;
          if (t > maxTop) maxTop = t;
        }
      }
      return maxTop;
    };

    const getFlowMaxScroll = (scs) => {
      let maxRange = Math.max(0, (document.documentElement.scrollHeight || 0) - window.innerHeight);
      if (scs && scs.length > 0) {
        for (let i = 0; i < scs.length; i++) {
          const el = scs[i];
          if (!el) continue;
          const rng = Math.max(0, (el.scrollHeight || 0) - (el.clientHeight || 0));
          if (rng > maxRange) maxRange = rng;
        }
      }
      return maxRange;
    };

    const setFlowScrollTop = (scs, topPx) => {
      if (scs && scs.length > 0) {
        scs.forEach((sc) => {
          try {
            sc.scrollTop = topPx;
            sc.dispatchEvent(new Event('scroll', { bubbles: true }));
          } catch (_e) {}
        });
      }
      try {
        window.scrollTo(0, topPx);
      } catch (_e) {}
    };

    // v7.0.2 无视 <video> 遮挡提取卡片底层海报缩略图 URL（确保 100% 命中生成阶段记录的 posterUrl 指纹！）
    const extractAnyCardPosterNorm = (card) => {
      if (!card) return '';
      const allImgs = queryAllDeep('img, [style*="background-image"]', card);
      for (let k = 0; k < allImgs.length; k++) {
        const node = allImgs[k];
        const rawU = extractNodeImageUrl(node);
        if (!rawU || rawU.startsWith('data:image/svg')) continue;
        if (node.tagName === 'IMG') {
          const nw = Number(node.naturalWidth) || 0;
          const nh = Number(node.naturalHeight) || 0;
          if (nw > 0 && nw <= 36 && nh > 0 && nh <= 36) continue;
        }
        const norm = normalizeMediaUrl(rawU);
        if (norm) return norm;
      }
      const existV = queryAllDeep('video', card)[0] || null;
      const posterAttr = (existV && existV.getAttribute && existV.getAttribute('poster')) || '';
      return posterAttr ? normalizeMediaUrl(posterAttr) : '';
    };

    // 提取卡片内 play_circle 按钮携带的唯一视频描述 aria-label（即使未悬停无 <video>/<img> 也可精准标识卡片）
    const extractCardPlayAriaSig = (card) => {
      if (!card) return '';
      const btns = queryAllDeep('button[aria-label], [role="button"][aria-label]', card);
      for (let i = 0; i < btns.length; i++) {
        const al = String(btns[i].getAttribute('aria-label') || '').trim();
        if (!al) continue;
        if (/^(收藏|重复使用提示|更多选项|更多|下载|删除|favorite|redo|more|download|delete)$/i.test(al)) continue;
        if (al.length >= 4) return al;
      }
      return '';
    };

    const getGridWheelAnchorPoint = () => {
      const cards = collectTopCanvasMediaCards();
      if (cards.length > 0) {
        const midCard = cards[Math.min(cards.length - 1, Math.floor(cards.length * 0.35))];
        const r = midCard.getBoundingClientRect();
        return {
          x: Math.round(Math.max(120, Math.min(window.innerWidth - 120, r.left + r.width * 0.5))),
          y: Math.round(Math.max(110, Math.min(window.innerHeight - 220, r.top + Math.min(r.height * 0.4, 95))))
        };
      }
      return { x: Math.round(window.innerWidth * 0.48), y: Math.round(window.innerHeight * 0.42) };
    };

    // v7.0.2 直接通过存活卡片 DOM Element 引用比对滚动前后 getBoundingClientRect().top 的真实像素位移！
    // 完全不依赖未悬停卡片是否存在 <img> 或 <video>，100% 免疫 Google Flow 卸载非悬停 <video> 导致的位移归零与提前误判到底！
    const snapshotLiveCardElementTops = () => {
      const m = new Map();
      const cards = collectTopCanvasMediaCards();
      for (let i = 0; i < cards.length; i++) {
        const c = cards[i];
        if (!c || !c.isConnected) continue;
        m.set(c, c.getBoundingClientRect().top);
      }
      return m;
    };

    const measureLiveCardElementShiftDy = (beforeElementMap) => {
      const deltas = [];
      const cardsNow = collectTopCanvasMediaCards();
      for (let i = 0; i < cardsNow.length; i++) {
        const c = cardsNow[i];
        if (beforeElementMap.has(c)) {
          deltas.push(beforeElementMap.get(c) - c.getBoundingClientRect().top);
        }
      }
      if (deltas.length === 0) return null;
      deltas.sort((a, b) => a - b);
      return deltas[Math.floor(deltas.length / 2)];
    };

    // 避开底部悬浮输入框 (y ≈ innerHeight - 105..innerHeight) 的安全悬停坐标计算器
    const computeSafeUnoccludedCardHoverPoint = (card) => {
      const r = card.getBoundingClientRect();
      const bottomPromptCeiling = window.innerHeight - 128;
      const idealX = Math.round(Math.max(70, Math.min(window.innerWidth - 60, r.left + r.width * 0.5)));
      const idealY = Math.round(Math.max(68, Math.min(bottomPromptCeiling, r.top + Math.min(r.height * 0.36, 86))));
      return { x: idealX, y: idealY, rect: r };
    };

    const collectTopCanvasMediaCards = () => {
      const rawCards = queryAllDeep(
        'flow-grid-tile-container, flow-asset-card, flow-media-card, flow-clip-card, [data-testid*="asset"], [data-testid*="media"], article, figure'
      ).filter((c) => {
        if (!isInsideSidenav(c) && c.getBoundingClientRect) {
          const r = c.getBoundingClientRect();
          return r.width >= 110 && r.width < 980 && r.height >= 72 && r.height < 760 && r.left > 52;
        }
        return false;
      });
      return rawCards.filter((c) => !rawCards.some((other) => other !== c && other.contains(c)));
    };

    const extractCardStableKey = (card, tileImgNorm) => {
      if (tileImgNorm) return 'img:' + tileImgNorm;
      const sig = String(collectAllElementSignals(card) || '')
        .replace(/\\s+/g, ' ')
        .trim()
        .slice(0, 140);
      return sig ? 'sig:' + sig : '';
    };

    const readFlowVideoSrcAndMeta = async (vid) => {
      if (!vid) return null;
      let rawSrc =
        vid.currentSrc ||
        vid.getAttribute('src') ||
        (vid.querySelector && vid.querySelector('source[src]') && vid.querySelector('source[src]').getAttribute('src')) ||
        '';
      if (!rawSrc) return null;
      if ((!Number.isFinite(vid.duration) || vid.duration <= 0) && vid.readyState < 1) {
        try { vid.preload = 'metadata'; } catch (_e) {}
        for (let w = 0; w < 4; w++) {
          await sleep(130);
          if (Number.isFinite(vid.duration) && vid.duration > 0) break;
        }
      }
      const r = vid.getBoundingClientRect();
      return {
        url: rawSrc,
        cleanUrl: normalizeMediaUrl(rawSrc) || rawSrc,
        capturedAtMs: Date.now(),
        durationSec: Number.isFinite(vid.duration) && vid.duration > 0 ? Math.round(vid.duration * 100) / 100 : 15,
        width: vid.videoWidth || 1280,
        height: vid.videoHeight || 720,
        visualTop: Math.round(r.top),
        visualLeft: Math.round(r.left)
      };
    };

    const fetchFlowVideoBlobSmart = async (url) => {
      if (!url || typeof url !== 'string') {
        return { ok: false, status: 0, error: 'empty_url' };
      }
      let isSameOriginOrBlob = url.startsWith('blob:');
      if (!isSameOriginOrBlob) {
        try {
          isSameOriginOrBlob = new URL(url, location.href).origin === location.origin;
        } catch (_e) {}
      }
      // 跨域 Google GCS / Signed CDN URL 必须优先 omit（不发 Cookie，兼容 Access-Control-Allow-Origin: * 并规避签名与 Cookie 冲突 403）
      const credOrder = isSameOriginOrBlob ? ['include', 'omit'] : ['omit', 'include'];
      let lastStatus = 0;
      let lastError = '';
      for (let i = 0; i < credOrder.length; i++) {
        try {
          const resp = await fetch(url, { credentials: credOrder[i], cache: 'no-store' });
          lastStatus = resp.status;
          if (resp.ok) {
            const blob = await resp.blob();
            if (blob && blob.size > 0) {
              return { ok: true, status: resp.status, blob, credentialMode: credOrder[i] };
            }
          }
        } catch (err) {
          lastError = (err && err.message) || 'fetch_error';
        }
      }
      return { ok: false, status: lastStatus, error: lastError || ('HTTP ' + lastStatus) };
    };

    if (msg.type === 'DISCOVER_FLOW_VIDEOS') {
      (async () => {
        try {
          const bindings = msg.bindings || {};
          const useCdp = msg.useCdp !== false;
          const knownIngNorms = new Set(
            (Array.isArray(msg.knownIngredientUrls) ? msg.knownIngredientUrls : [])
              .map((u) => normalizeMediaUrl(u))
              .filter(Boolean)
          );

          // 若当前仍停留在最后一幕的视频详情编辑器内，先记录保底信息，再退回主画布从主画布获取最新鲜签名的全套卡片
          let detailBackupClip = null;
          if (isVideoDetailEditorView(bindings) || isImageDetailEditorView()) {
            const detailVid = queryAllDeep('video').find((v) => isVisibleBox(v, 140, 80) && !isInsideSidenav(v));
            if (detailVid) {
              const info = await readFlowVideoSrcAndMeta(detailVid);
              if (info) {
                detailBackupClip = { ...info, clipId: 'detail_latest', visualTop: 60, visualLeft: 180 };
              }
            }
            showPageToast('🎬 全片生成完毕！正在退回主画布自动扫描并收集全部成片视频...', false);
            await exitVideoDetailIfTrapped(bindings, useCdp);
            await sleep(820);
          }

          // v7.0.2 全画布 DOM 引用实测位移 + 防底部输入栏遮挡 + 零中途进详情破坏 DOM + 上下双向闭环核对引擎：
          // 1) 直接跟踪存活 flow-grid-tile-container DOM Element 引用滚动前后的 getBoundingClientRect().top 差值累加 virtualGlobalOffset，
          //    100% 免疫 Google Flow 自动卸载非悬停卡片 <video> 导致的位移归零与提前误判到底！
          // 2) 使用 WeakSet 跟踪已成功唤醒过 <video> 的卡片节点 + seenClean 去重，绝不因坐标近似误跳过任何一张新卡片！
          // 3) 悬停点严格限制在 y <= innerHeight - 128（避开 y≈1398 底部悬浮提示词输入栏对最底行第1~4镜的遮挡）！
          // 4) 扫描主循环严禁点进详情页（避免主画布重挂载冲掉同排其余3张卡并重置滚动条）；若第1遍到底后捕获数 < expectedClipCount (如36)，自动向上双向复扫补齐！
          const expectedClipCount = Math.max(0, Number(msg.expectedClipCount) || 0);
          let scrollContainers = findFlowScrollContainers();
          const stepPx = 300; // ~1.12 行稳步重叠推进，保证相邻两屏至少有 12+ 个相同 DOM Element 存活用于精确测距

          const scrollCanvasByDelta = async (deltaPx) => {
            scrollContainers = findFlowScrollContainers();
            const beforeEls = snapshotLiveCardElementTops();
            const beforeDom = getFlowScrollTop(scrollContainers);

            if (deltaPx < 0 && Math.abs(deltaPx) >= 2000) {
              setFlowScrollTop(scrollContainers, 0);
            } else if (scrollContainers.length > 0) {
              setFlowScrollTop(scrollContainers, Math.max(0, beforeDom + deltaPx));
            }
            await sleep(220);

            let dy = measureLiveCardElementShiftDy(beforeEls);
            if (dy === null || Math.abs(dy) < 8) {
              const wp = getGridWheelAnchorPoint();
              try {
                const elAtCenter = document.elementFromPoint(wp.x, wp.y) || document.body;
                elAtCenter.dispatchEvent(new WheelEvent('wheel', { deltaY: deltaPx, bubbles: true, cancelable: true }));
              } catch (_e) {}
              if (useCdp) {
                await askBackground({ type: 'CDP_MOUSE_WHEEL', x: wp.x, y: wp.y, deltaY: deltaPx });
              }
              await sleep(340);
              dy = measureLiveCardElementShiftDy(beforeEls);
            }

            const afterDom = getFlowScrollTop(scrollContainers);
            if ((dy === null || Math.abs(dy) < 3) && Math.abs(afterDom - beforeDom) >= 6) {
              dy = afterDom - beforeDom;
            }
            return typeof dy === 'number' ? dy : 0;
          };

          // 步骤 0：连发多轮向上归顶脉冲，直到卡片 DOM 坐标完全不再下移，100% 确保从第 0 行（最新第 36 镜）起跑！
          for (let up = 0; up < 10; up++) {
            const upDy = await scrollCanvasByDelta(-1800);
            if (Math.abs(upDy) < 3) break;
          }
          setFlowScrollTop(scrollContainers, 0);
          await sleep(240);

          const discovered = [];
          const seenClean = new Set();
          const wokenCardElements = new WeakSet();
          let virtualGlobalOffset = 0;
          let reachedCanvasBottom = false;

          const wakeAndCollectVisibleViewportCards = async (allowBottomTightEdge) => {
            // 先自动点击当前视口内「视频加载失败」的 ↻ 重试按钮
            let retriedInViewport = 0;
            const initialCards = collectTopCanvasMediaCards();
            for (let rIdx = 0; rIdx < initialCards.length; rIdx++) {
              const cNode = initialCards[rIdx];
              const cTxt = String((cNode && (cNode.innerText || cNode.textContent)) || '');
              if (/视频加载失败|加载失败|Failed to load/i.test(cTxt)) {
                const retryBtns = queryAllDeep('button, [role="button"]', cNode).filter((b) => isVisibleBox(b, 14, 14));
                const retryBtn = retryBtns[retryBtns.length - 1] || null;
                if (retryBtn) {
                  try { retryBtn.click(); retriedInViewport++; } catch (_e) {}
                  await sleep(160);
                }
              }
            }
            if (retriedInViewport > 0) {
              showPageToast('🔄 检测到 ' + retriedInViewport + ' 张卡片显示“视频加载失败”，已自动点击 ↻ 恢复...', false);
              await sleep(2200);
            }

            const rawVisible = collectTopCanvasMediaCards();
            const entries = [];
            const maxTopLimit = allowBottomTightEdge ? (window.innerHeight - 95) : (window.innerHeight - 165);
            for (let cIdx = 0; cIdx < rawVisible.length; cIdx++) {
              const card = rawVisible[cIdx];
              if (!card || !card.isConnected) continue;
              if (wokenCardElements.has(card)) continue;
              const r = card.getBoundingClientRect();
              if (r.width < 50 || r.height < 50) continue;
              if (r.bottom < 88 || r.top > maxTopLimit) continue;
              entries.push({
                card,
                origTop: Math.round(r.top + virtualGlobalOffset),
                origLeft: Math.round(r.left)
              });
            }

            entries.sort((a, b) => {
              if (Math.abs(a.origTop - b.origTop) > 56) return a.origTop - b.origTop;
              return a.origLeft - b.origLeft;
            });

            let newlyAdded = 0;
            for (let i = 0; i < entries.length; i++) {
              const { card } = entries[i];
              if (!card || !card.isConnected) continue;

              const liveRect = card.getBoundingClientRect();
              const exactGlobalTop = Math.round(liveRect.top + virtualGlobalOffset);
              const exactGlobalLeft = Math.round(liveRect.left);

              const tileImgNorm = extractAnyCardPosterNorm(card);
              if (knownIngNorms.size > 0 && tileImgNorm && knownIngNorms.has(tileImgNorm)) {
                wokenCardElements.add(card);
                continue;
              }

              const cardNowTxt = String((card.innerText || card.textContent) || '');
              if (/异常活动|退还本次生成的费用|unusual activity|违反.*政策|生成失败/i.test(cardNowTxt)) {
                wokenCardElements.add(card);
                continue;
              }

              const cardAriaSig = extractCardPlayAriaSig(card);
              let vid = queryAllDeep('video', card).find((v) => Boolean(v.currentSrc || v.getAttribute('src')));
              if (!vid) {
                const hp = computeSafeUnoccludedCardHoverPoint(card);
                try {
                  card.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false, clientX: 14, clientY: 14 }));
                } catch (_e) {}
                if (useCdp) {
                  await askBackground({ type: 'CDP_REAL_HOVER', x: 14, y: 14 });
                  await sleep(35);
                }
                try {
                  card.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false, clientX: hp.x, clientY: hp.y }));
                  card.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false, clientX: hp.x, clientY: hp.y }));
                  card.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: hp.x, clientY: hp.y }));
                } catch (_e) {}
                if (useCdp) {
                  await askBackground({ type: 'CDP_REAL_HOVER', x: hp.x, y: hp.y });
                }

                for (let poll = 0; poll < 13; poll++) {
                  await sleep(170);
                  vid = queryAllDeep('video', card).find((v) => Boolean(v.currentSrc || v.getAttribute('src') || (v.querySelector && v.querySelector('source[src]'))));
                  if (vid) break;
                  // 第 6 次轮询 (~1s) 仍未挂载 <video> 时执行二次微移抖动唤醒
                  if (poll === 5) {
                    const jx = Math.min(window.innerWidth - 50, hp.x + 12);
                    const jy = Math.max(68, hp.y - 10);
                    try {
                      card.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: jx, clientY: jy }));
                      card.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: jx, clientY: jy }));
                    } catch (_e) {}
                    if (useCdp) {
                      await askBackground({ type: 'CDP_REAL_HOVER', x: jx, y: jy });
                    }
                  }
                }
              }

              if (vid) {
                const meta = await readFlowVideoSrcAndMeta(vid);
                if (meta && meta.cleanUrl) {
                  wokenCardElements.add(card);
                  const postPosterNorm = tileImgNorm || extractAnyCardPosterNorm(card);
                  if (!seenClean.has(meta.cleanUrl)) {
                    seenClean.add(meta.cleanUrl);
                    newlyAdded++;
                    discovered.push({
                      ...meta,
                      clipId: 'flow_clip_' + (discovered.length + 1),
                      visualTop: exactGlobalTop,
                      visualLeft: exactGlobalLeft,
                      scrollTopAtCapture: Math.round(virtualGlobalOffset),
                      tileImgNorm: postPosterNorm,
                      cardAriaSig,
                      cardKeySig: extractCardStableKey(card, postPosterNorm)
                    });
                    const targetBadge = expectedClipCount > 0 ? (' / ' + expectedClipCount) : '';
                    showPageToast('🔍 正在滚动收集全片视频：已捕获 ' + discovered.length + targetBadge + ' 条...', false);
                  }
                }
              }
            }
            return newlyAdded;
          };

          // 第 1 遍：从顶到底稳步重叠向下扫掠
          let zeroDownMoveStreak = 0;
          for (let s = 0; s < 56; s++) {
            const isNearBottom = zeroDownMoveStreak > 0;
            await wakeAndCollectVisibleViewportCards(isNearBottom);

            try {
              chrome.runtime.sendMessage({
                type: 'FLOW_DISCOVER_STEP_PROGRESS',
                stopIndex: s + 1,
                stopTotal: Math.max(s + 2, expectedClipCount > 0 ? Math.ceil(expectedClipCount / 4) : 10),
                foundSoFar: discovered.length
              });
            } catch (_e) {}

            if (expectedClipCount > 0 && discovered.length >= expectedClipCount && zeroDownMoveStreak >= 1) {
              reachedCanvasBottom = true;
              break;
            }

            const movedDy = await scrollCanvasByDelta(stepPx);
            if (movedDy >= 4) {
              virtualGlobalOffset += movedDy;
              zeroDownMoveStreak = 0;
            } else {
              zeroDownMoveStreak++;
              // 放宽底部边缘限制，把最底行靠近悬浮输入框上方的第1~4镜彻底唤醒收齐
              await wakeAndCollectVisibleViewportCards(true);
              if (zeroDownMoveStreak >= 2) {
                reachedCanvasBottom = true;
                break;
              }
            }
          }

          // 第 2 遍（双向闭环补漏保护）：若工程目标如 36 镜而第 1 遍仅捕获 <36 条，自动从底部一步步滚回顶部复扫慢加载漏网卡片！
          if (expectedClipCount > 0 && discovered.length < expectedClipCount) {
            let zeroUpMoveStreak = 0;
            for (let u = 0; u < 56 && discovered.length < expectedClipCount; u++) {
              await wakeAndCollectVisibleViewportCards(true);
              if (discovered.length >= expectedClipCount) break;
              const upDy = await scrollCanvasByDelta(-stepPx);
              if (upDy <= -4) {
                virtualGlobalOffset += upDy; // upDy 为负值，精确还原全局绝对高度！
                zeroUpMoveStreak = 0;
              } else {
                zeroUpMoveStreak++;
                await wakeAndCollectVisibleViewportCards(true);
                if (zeroUpMoveStreak >= 2) break;
              }
            }
          }

          // 扫描完毕复位回画布顶端
          for (let rst = 0; rst < 10; rst++) {
            const rDy = await scrollCanvasByDelta(-1800);
            if (Math.abs(rDy) < 3) break;
          }
          setFlowScrollTop(scrollContainers, 0);

          if (discovered.length === 0) {
            const directVids = queryAllDeep('video').filter((v) => !isInsideSidenav(v));
            for (let j = 0; j < directVids.length; j++) {
              const meta = await readFlowVideoSrcAndMeta(directVids[j]);
              if (meta && !seenClean.has(meta.cleanUrl)) {
                seenClean.add(meta.cleanUrl);
                discovered.push({ ...meta, clipId: 'flow_direct_' + (j + 1) });
              }
            }
          }

          if (detailBackupClip && !seenClean.has(detailBackupClip.cleanUrl)) {
            discovered.unshift(detailBackupClip);
          }

          showPageToast(\`✅ 已从 Google Flow 完整识别到 \${discovered.length} 条成片视频，正在高速直传工作台合成...\`, false);
          sendResponse({ ok: true, clips: discovered, reachedCanvasBottom });
        } catch (err) {
          sendResponse({ ok: false, error: (err && err.message) || '扫描画布视频异常' });
        }
      })();
      return true;
    }

    // v6.9 实时续签重唤醒指定分幕卡片的最新视频流（带 cleanUrl 对象路径硬门禁核验，100% 根治重签抓错相邻卡导致镜头重复！）
    if (msg.type === 'REFRESH_FLOW_CLIP_URL') {
      (async () => {
        try {
          const targetClip = msg.clip || {};
          const bindings = msg.bindings || {};
          const useCdp = msg.useCdp !== false;
          const forceOpenDetail = Boolean(msg.forceOpenDetail);
          const staleUrl = String(msg.staleUrl || '');
          const expectedCleanUrl = String(targetClip.cleanUrl || normalizeMediaUrl(staleUrl) || '');

          const matchesExpectedCleanUrl = (candidateUrl) => {
            if (!expectedCleanUrl) return Boolean(candidateUrl);
            const candClean = normalizeMediaUrl(candidateUrl) || candidateUrl;
            return candClean === expectedCleanUrl;
          };

          if (isVideoDetailEditorView(bindings) || isImageDetailEditorView()) {
            await exitVideoDetailIfTrapped(bindings, useCdp);
            await sleep(720);
          }

          const scrollContainers = findFlowScrollContainers();
          if (typeof targetClip.scrollTopAtCapture === 'number') {
            setFlowScrollTop(scrollContainers, targetClip.scrollTopAtCapture);
            await sleep(190);
          }

          let refreshVirtualOffset = getFlowScrollTop(scrollContainers);

          const rankCandidateCardsInViewport = () => {
            const cards = collectTopCanvasMediaCards();
            const scored = [];
            for (let i = 0; i < cards.length; i++) {
              const c = cards[i];
              const tImg = queryAllDeep('img', c)[0] || null;
              const existVid = queryAllDeep('video', c)[0] || null;
              const existVidSrc = existVid ? (existVid.currentSrc || existVid.getAttribute('src') || '') : '';
              const existClean = existVidSrc ? (normalizeMediaUrl(existVidSrc) || existVidSrc) : '';
              const tNorm = extractAnyCardPosterNorm(c);
              const cAria = extractCardPlayAriaSig(c);

              if (expectedCleanUrl && existClean && existClean === expectedCleanUrl) {
                scored.push({ card: c, tileImg: tImg, score: -10000, dist: 0 });
                continue;
              }
              if (targetClip.tileImgNorm && tNorm && tNorm === targetClip.tileImgNorm) {
                scored.push({ card: c, tileImg: tImg, score: -5000, dist: 0 });
                continue;
              }
              const sameCol = typeof targetClip.visualLeft === 'number'
                ? Math.abs(c.getBoundingClientRect().left - targetClip.visualLeft) <= 65
                : true;
              if (targetClip.cardAriaSig && cAria && cAria === targetClip.cardAriaSig && sameCol) {
                scored.push({ card: c, tileImg: tImg, score: -3500, dist: 0 });
                continue;
              }
              if (typeof targetClip.visualTop === 'number' && typeof targetClip.visualLeft === 'number') {
                const r = c.getBoundingClientRect();
                const absTop = r.top + refreshVirtualOffset;
                const dist = Math.hypot(absTop - targetClip.visualTop, r.left - targetClip.visualLeft);
                if (dist <= 95) {
                  scored.push({ card: c, tileImg: tImg, score: dist, dist });
                } else if (dist <= 320) {
                  scored.push({ card: c, tileImg: tImg, score: 500 + dist, dist });
                }
              }
            }
            scored.sort((a, b) => a.score - b.score);
            return scored;
          };

          let candidates = rankCandidateCardsInViewport();
          if (candidates.length === 0 || candidates[0].score > 95) {
            const step = 300;
            for (let up = 0; up < 10; up++) {
              const beforeEls = snapshotLiveCardElementTops();
              setFlowScrollTop(scrollContainers, 0);
              if (useCdp) {
                const wpTop = getGridWheelAnchorPoint();
                await askBackground({ type: 'CDP_MOUSE_WHEEL', x: wpTop.x, y: wpTop.y, deltaY: -1800 });
              }
              await sleep(220);
              const dUp = measureLiveCardElementShiftDy(beforeEls);
              if (dUp === null || Math.abs(dUp) < 3) break;
            }
            refreshVirtualOffset = 0;
            for (let s = 0; s < 48; s++) {
              const stopCands = rankCandidateCardsInViewport();
              if (stopCands.length > 0 && stopCands[0].score <= 95) {
                candidates = stopCands;
                break;
              }
              const beforeEls = snapshotLiveCardElementTops();
              const beforeDom = getFlowScrollTop(scrollContainers);
              setFlowScrollTop(scrollContainers, beforeDom + step);
              await sleep(180);
              let dy = measureLiveCardElementShiftDy(beforeEls);
              if (dy === null || dy < 8) {
                const wp = getGridWheelAnchorPoint();
                if (useCdp) {
                  await askBackground({ type: 'CDP_MOUSE_WHEEL', x: wp.x, y: wp.y, deltaY: step });
                  await sleep(280);
                }
                dy = measureLiveCardElementShiftDy(beforeEls);
              }
              if (dy !== null && dy >= 4) {
                refreshVirtualOffset += dy;
              } else {
                break;
              }
            }
          }

          if (candidates.length === 0) {
            sendResponse({ ok: false, error: 'card_not_found_for_refresh' });
            return;
          }

          let freshUrl = '';
          let preFetchedBlob = null;
          let verifiedCardEntry = null;

          if (!forceOpenDetail) {
            const maxInspect = Math.min(4, candidates.length);
            for (let cIdx = 0; cIdx < maxInspect && !freshUrl; cIdx++) {
              const cand = candidates[cIdx];
              const card = cand.card;
              if (!card || !card.isConnected) continue;
              card.scrollIntoView({ block: 'center', behavior: 'instant' });
              await sleep(140);

              try {
                card.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false, clientX: 12, clientY: 12 }));
              } catch (_e) {}
              if (useCdp) {
                await askBackground({ type: 'CDP_REAL_HOVER', x: 16, y: 16 });
              }
              await sleep(110);

              const cc = computeSafeUnoccludedCardHoverPoint(card);
              try {
                card.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false, clientX: cc.x, clientY: cc.y }));
                card.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false, clientX: cc.x, clientY: cc.y }));
                card.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: cc.x, clientY: cc.y }));
              } catch (_e) {}
              if (useCdp) {
                await askBackground({ type: 'CDP_REAL_HOVER', x: cc.x, y: cc.y });
              }

              let candidateUrl = '';
              for (let poll = 0; poll < 6; poll++) {
                await sleep(190);
                const v = queryAllDeep('video', card).find((el) => Boolean(el.currentSrc || el.getAttribute('src')));
                if (v) {
                  const info = await readFlowVideoSrcAndMeta(v);
                  if (info && info.url) {
                    if (!matchesExpectedCleanUrl(info.url)) {
                      candidateUrl = '__WRONG_CLIP__';
                      break;
                    }
                    candidateUrl = info.url;
                    verifiedCardEntry = cand;
                    if (candidateUrl !== staleUrl) break;
                  }
                }
              }

              if (candidateUrl && candidateUrl !== '__WRONG_CLIP__') {
                if (msg.preFetchBlob !== false) {
                  const fetched = await fetchFlowVideoBlobSmart(candidateUrl);
                  if (fetched.ok && fetched.blob) {
                    freshUrl = candidateUrl;
                    preFetchedBlob = fetched.blob;
                  }
                } else {
                  freshUrl = candidateUrl;
                }
              }
            }
          }

          if (!freshUrl) {
            const targetEntry = verifiedCardEntry || candidates[0];
            const card = targetEntry.card;
            const tileImg = targetEntry.tileImg;
            if (card && card.isConnected) {
              card.scrollIntoView({ block: 'center', behavior: 'instant' });
              await sleep(140);
              const pt = pickSafeCardDetailClickPoint(tileImg || card, card);
              if (useCdp) {
                await askBackground({ type: 'CDP_REAL_CLICK', x: pt.x, y: pt.y });
              } else {
                dispatchSyntheticClickAt(pt.x, pt.y, tileImg || card);
              }
              for (let w = 0; w < 8; w++) {
                await sleep(240);
                if (isVideoDetailEditorView(bindings)) break;
              }
              await sleep(260);
              const dVid = queryAllDeep('video').find((v) => isVisibleBox(v, 140, 80) && !isInsideSidenav(v));
              if (dVid) {
                try { dVid.load(); } catch (_e) {}
                await sleep(220);
                const dInfo = await readFlowVideoSrcAndMeta(dVid);
                if (dInfo && dInfo.url && matchesExpectedCleanUrl(dInfo.url)) {
                  freshUrl = dInfo.url;
                  if (msg.preFetchBlob !== false) {
                    const fetched = await fetchFlowVideoBlobSmart(freshUrl);
                    if (fetched.ok && fetched.blob) {
                      preFetchedBlob = fetched.blob;
                    }
                  }
                }
              }
              await exitVideoDetailIfTrapped(bindings, useCdp);
              await sleep(650);
            }
          }

          if (preFetchedBlob) {
            window.__FLOW_ACTIVE_HARVEST_BLOB__ = preFetchedBlob;
          }

          if (!freshUrl && !preFetchedBlob) {
            sendResponse({ ok: false, error: 'refresh_url_empty' });
            return;
          }

          sendResponse({
            ok: true,
            url: freshUrl || staleUrl,
            capturedAtMs: Date.now(),
            preFetched: Boolean(preFetchedBlob),
            size: preFetchedBlob ? preFetchedBlob.size : 0,
            mimeType: preFetchedBlob ? (preFetchedBlob.type || 'video/mp4') : 'video/mp4'
          });
        } catch (err) {
          sendResponse({ ok: false, error: (err && err.message) || '刷新视频签名链接异常' });
        }
      })();
      return true;
    }

    if (msg.type === 'PREP_FLOW_VIDEO_BLOB') {
      (async () => {
        try {
          let blob = null;
          if (msg.usePreFetchedBlob && window.__FLOW_ACTIVE_HARVEST_BLOB__ && window.__FLOW_ACTIVE_HARVEST_BLOB__.size > 0) {
            blob = window.__FLOW_ACTIVE_HARVEST_BLOB__;
          } else {
            const fetched = await fetchFlowVideoBlobSmart(msg.url);
            if (!fetched.ok || !fetched.blob) {
              sendResponse({ ok: false, status: fetched.status || 0, error: fetched.error || 'fetch_failed' });
              return;
            }
            blob = fetched.blob;
            window.__FLOW_ACTIVE_HARVEST_BLOB__ = blob;
          }

          if (msg.alsoDownloadLocal && msg.fileName) {
            try {
              const dlUrl = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = dlUrl;
              a.download = msg.fileName;
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              setTimeout(() => URL.revokeObjectURL(dlUrl), 6000);
            } catch (_e) {}
          }
          sendResponse({ ok: true, size: blob.size, mimeType: blob.type || 'video/mp4' });
        } catch (err) {
          sendResponse({ ok: false, error: (err && err.message) || '同源拉流失败' });
        }
      })();
      return true;
    }

    if (msg.type === 'READ_FLOW_VIDEO_CHUNK') {
      (async () => {
        try {
          const blob = window.__FLOW_ACTIVE_HARVEST_BLOB__;
          if (!blob) {
            sendResponse({ ok: false, error: 'no_active_blob' });
            return;
          }
          const start = Number(msg.offset || 0);
          const end = Math.min(blob.size, start + Number(msg.length || (2 * 1024 * 1024)));
          const ab = await blob.slice(start, end).arrayBuffer();
          const bytes = new Uint8Array(ab);
          let binary = '';
          const step = 0x8000;
          for (let i = 0; i < bytes.length; i += step) {
            const sub = bytes.subarray(i, Math.min(bytes.length, i + step));
            binary += String.fromCharCode.apply(null, sub);
          }
          sendResponse({ ok: true, base64Chunk: btoa(binary) });
        } catch (err) {
          sendResponse({ ok: false, error: (err && err.message) || '分片读取失败' });
        }
      })();
      return true;
    }

    if (msg.type === 'CLEAR_FLOW_VIDEO_BLOB') {
      window.__FLOW_ACTIVE_HARVEST_BLOB__ = null;
      sendResponse({ ok: true });
      return true;
    }
  });
})();
`;

  const sidepanelHtml = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>Flow Studio 全链路自动制片侧边栏 v${FLOW_STUDIO_VERSION}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: #0B0E14;
      color: #E2E8F0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
      font-size: 12px;
      padding: 9px;
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .card {
      background: #121722;
      border: 1px solid #1F293D;
      border-radius: 8px;
      padding: 8px 9px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .card-highlight { border-color: #2563EB; background: #101829; }
    .pause-banner {
      display: none;
      background: #3B2307;
      border: 1.5px solid #F59E0B;
      color: #FEF3C7;
      border-radius: 7px;
      padding: 8px 9px;
      flex-direction: column;
      gap: 6px;
      font-size: 11.4px;
      line-height: 1.45;
    }
    .error-recovery-banner {
      display: none;
      background: #2D0F16;
      border: 1.5px solid #F43F5E;
      color: #FFE4E6;
      border-radius: 8px;
      padding: 9px;
      flex-direction: column;
      gap: 6px;
      font-size: 11.3px;
      line-height: 1.42;
    }
    .err-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 4px;
      font-weight: 700;
      color: #FDA4AF;
    }
    .err-code {
      font-family: monospace;
      font-size: 10px;
      background: #4C0519;
      border: 1px solid #FB7185;
      color: #FECDD3;
      padding: 1px 5px;
      border-radius: 4px;
    }
    .err-tip {
      background: #1B0A10;
      border: 1px solid #881337;
      border-radius: 5px;
      padding: 5px 7px;
      color: #FDE68A;
      font-size: 10.8px;
    }
    .checkpoint-bar {
      display: none;
      background: #0C2538;
      border: 1px solid #0284C7;
      border-radius: 6px;
      padding: 6px 7px;
      align-items: center;
      justify-content: space-between;
      gap: 5px;
    }
    h1 { font-size: 12.6px; color: #FFFFFF; font-weight: 700; display: flex; align-items: center; justify-content: space-between; gap: 4px; }
    h2 { font-size: 11.3px; color: #93C5FD; font-weight: 600; }
    .ver { font-size: 10px; color: #34D399; background: #062C22; border: 1px solid #10B981; padding: 1px 6px; border-radius: 4px; font-family: monospace; white-space: nowrap; }
    .muted { color: #94A3B8; font-size: 10.5px; line-height: 1.38; }
    .row { display: flex; gap: 5px; align-items: center; }
    .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }
    button {
      background: #1B2335;
      color: #E2E8F0;
      border: 1px solid #2C3A57;
      border-radius: 6px;
      padding: 5.5px 7px;
      font-size: 11px;
      cursor: pointer;
      font-weight: 600;
      transition: all 0.15s ease;
    }
    button:hover { background: #26324B; }
    button.picking { background: #B45309; border-color: #FBBF24; color: #FFF; }
    button.recording { background: #BE123C; border-color: #FB7185; color: #FFF; }
    button.bound { border-color: #10B981; color: #A7F3D0; background: #082F25; }
    button.xray-btn {
      background: #1E1B4B;
      border: 1px solid #6366F1;
      color: #C7D2FE;
      width: 100%;
      padding: 6px 8px;
      font-size: 11px;
    }
    button.xray-btn:hover { background: #312E81; color: #FFF; }
    button.primary { background: #2563EB; border-color: #3B82F6; color: #FFF; }
    button.primary:hover { background: #1D4ED8; }
    button.emerald-btn { background: #059669; border-color: #34D399; color: #FFF; }
    button.emerald-btn:hover { background: #047857; }
    button.rocket {
      background: linear-gradient(90deg, #059669, #0284C7);
      border: 1px solid #34D399;
      color: #FFFFFF;
      width: 100%;
      padding: 8px 9px;
      font-size: 11.6px;
      font-weight: 700;
    }
    button.rocket:hover { filter: brightness(1.08); }
    button.amber { background: #D97706; border-color: #F59E0B; color: #FFF; width: 100%; padding: 7px; font-size: 11.2px; }
    button.test-btn { background: #172554; border-color: #3B82F6; color: #93C5FD; width: 100%; }
    button.test-btn:hover { background: #1E3A8A; color: #FFF; }
    button.stage-img { background: #0F766E; border-color: #14B8A6; color: #FFF; }
    button.stage-vid { background: #1D4ED8; border-color: #60A5FA; color: #FFF; }
    button.danger { background: #DC2626; border-color: #EF4444; color: #FFF; width: 100%; padding: 8px; font-size: 11.6px; }
    select, textarea, input[type="number"] {
      background: #090C12;
      color: #F1F5F9;
      border: 1px solid #243049;
      border-radius: 6px;
      padding: 4.5px 6px;
      font-size: 11px;
      width: 100%;
    }
    /* v3.2 实时页面脉搏遥测条 */
    .telemetry-strip {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 4px;
      background: #0A0E17;
      border: 1px solid #1E2B45;
      border-radius: 6px;
      padding: 5px 6px;
      font-size: 10.2px;
      font-family: monospace;
    }
    .tele-cell {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 3px;
      padding: 2px 4px;
      background: #111827;
      border-radius: 4px;
      overflow: hidden;
      white-space: nowrap;
    }
    .tele-label { color: #64748B; }
    .tele-val { color: #E2E8F0; font-weight: 600; overflow: hidden; text-overflow: ellipsis; }
    .tele-ok { color: #34D399; }
    .tele-warn { color: #FBBF24; }
    .tele-err { color: #FB7185; }

    /* v3.2 5阶段微步流水线指示灯 */
    .micro-step-bar {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 3px;
    }
    .mstep {
      text-align: center;
      font-size: 9.8px;
      padding: 3.5px 2px;
      border-radius: 4px;
      background: #0D121D;
      border: 1px solid #1E293B;
      color: #64748B;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      font-weight: 600;
    }
    .mstep.active {
      background: #1E3A8A;
      border-color: #60A5FA;
      color: #FFFFFF;
      box-shadow: 0 0 6px rgba(59,130,246,0.45);
    }
    .mstep.done {
      background: #063729;
      border-color: #10B981;
      color: #A7F3D0;
    }
    .mstep.error {
      background: #5B0E20;
      border-color: #FB7185;
      color: #FFE4E6;
    }

    .progress-bar { height: 6px; background: #1A2234; border-radius: 4px; overflow: hidden; }
    .progress-fill { height: 100%; background: #38BDF8; width: 0%; transition: width 0.25s ease; }
    .shot-list { max-height: 150px; overflow-y: auto; display: flex; flex-direction: column; gap: 4px; }
    .shot-item {
      padding: 5px 7px;
      border-radius: 5px;
      background: #0D111A;
      border: 1px solid #1C2436;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .shot-item.active { border-color: #3B82F6; background: #151F33; }
    .shot-item.st-done { border-left: 3px solid #10B981; }
    .shot-item.st-failed { border-left: 3px solid #F43F5E; background: #1C1017; }
    .shot-item.st-skipped { opacity: 0.68; }
    .shot-top { display: flex; justify-content: space-between; align-items: center; gap: 4px; }
    .ing-tags { display: flex; justify-content: space-between; align-items: center; font-size: 10px; color: #38BDF8; font-family: monospace; }
    .tag-new { color: #60A5FA; font-family: monospace; font-size: 10px; white-space: nowrap; }
    .tag-ext { color: #FBBF24; font-family: monospace; font-size: 10px; white-space: nowrap; }
    .st-pill { font-size: 9.8px; font-family: monospace; padding: 0 4px; border-radius: 3px; white-space: nowrap; }
    .st-pill.done { color: #34D399; background: #062C22; }
    .st-pill.run { color: #93C5FD; background: #172554; }
    .st-pill.fail { color: #FDA4AF; background: #4C0519; }
    .st-pill.skip { color: #94A3B8; background: #1E293B; }

    /* 黑匣子实时滚动日志抽屉 */
    .flight-drawer {
      background: #070A10;
      border: 1px solid #1E293B;
      border-radius: 6px;
      padding: 5px 6px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .flight-log-list {
      display: none;
      max-height: 125px;
      overflow-y: auto;
      font-family: monospace;
      font-size: 10px;
      line-height: 1.42;
      flex-direction: column;
      gap: 2px;
      padding-top: 3px;
      border-top: 1px solid #162032;
    }
    .flog-OK { color: #34D399; }
    .flog-INFO { color: #93C5FD; }
    .flog-WARN { color: #FBBF24; }
    .flog-ERR { color: #FB7185; font-weight: 600; }
  </style>
</head>
<body>
  <div>
    <h1>
      <span>Flow Studio · 全链路自动制片台</span>
      <span class="ver" id="sp-ver-badge">v${FLOW_STUDIO_VERSION} Gemini×Win11无痕防漏枢纽</span>
    </h1>
  </div>

  <!-- 0. 跨窗口网页锁定 + 黑匣子一键诊断包 -->
  <div class="card card-highlight">
    <div class="row" style="justify-content:space-between;">
      <h2>连接网页 & 黑匣子故障遥测</h2>
      <div class="row">
        <button id="btn-popout-flow-win" style="padding:2px 6px;font-size:10px;color:#6EE7B7;border-color:#059669;" title="把 Google Flow 弹出到独立挂机窗口：只要不最小化该独立窗口，您在主浏览器随便切换其他标签页也绝不会打断自动跑片！">🪟 独立挂机窗</button>
        <button id="btn-probe-now" style="padding:2px 6px;font-size:10px;color:#93C5FD;" title="立即刷新网页当前模式与画布计数">⚡ 探针</button>
        <button id="btn-refresh-tabs" style="padding:2px 7px;font-size:10px;">↻ 刷新</button>
      </div>
    </div>
    <select id="sel-target-tab"></select>
    <div class="row" style="justify-content:space-between;">
      <label class="row muted" style="cursor:pointer;color:#A7F3D0;">
        <input type="checkbox" id="chk-use-cdp" checked />
        <span>⚡ CDP 硬件级真实键鼠（需关闭网页F12）</span>
      </label>
    </div>
    <div class="grid2">
      <button id="btn-dump-xray" class="xray-btn" title="一键打包网页真实 DOM X光快照 + 全程黑匣子时间轴日志 + 最近一次错误现场断点！">
        📦 复制黑匣子诊断包
      </button>
      <button id="btn-report-gemini" class="emerald-btn" style="padding:6px 7px;font-size:11px;" title="一键把当前制片进度、已完成分幕或异常摘要直接回填进 Gemini 聊天输入框，让操盘手协同调整！">
        💬 回传状态给 Gemini
      </button>
    </div>
    <p class="muted" id="tab-hint">粘贴到工作台「诊断校准舱」或发给开发者，秒级精确定位任何卡点！</p>
  </div>

  <!-- 1. 可视化点选校准 + 示教宏录制器 -->
  <div class="card">
    <div class="row" style="justify-content:space-between;">
      <h2>第一步：控件校准 & 示教录制（内置 Flow 原生直连）</h2>
      <div class="row">
        <button id="btn-clear-ing-fp" style="padding:2px 6px;font-size:10px;color:#38BDF8;" title="清空已记录的参考图指纹，重新从第1张参考图生起">清图指纹</button>
        <button id="btn-reset-bind" style="padding:2px 6px;font-size:10px;color:#94A3B8;">重置</button>
      </div>
    </div>
    <p class="muted" id="bind-status">v6.8 已启用「零DOM无痕防风控 + 内联失败卡自愈 + 乱序补跑指纹归位」「以声定画20镜独立竖屏/横屏 / 防虚拟滚动漏收 / 独立挂机专窗」，免点选即用：</p>
    <div class="grid2">
      <button id="btn-pick-input">🎯 点选输入框</button>
      <button id="btn-pick-submit">🎯 点选发送键(→)</button>
      <button id="btn-pick-plus">🎯 点选参考图[+]</button>
      <button id="btn-pick-mode">🎯 模式胶囊(可选)</button>
    </div>
    <button id="btn-test-fill" class="test-btn">🧪 真实打字 & 检测发送键(→)是否亮起（零消耗必测）</button>

    <div style="border-top:1px solid #1E293B;padding-top:5px;display:flex;flex-direction:column;gap:4px;">
      <div class="row" style="justify-content:space-between;">
        <span class="muted" style="color:#FDA4AF;font-weight:600;">🔴 示教录制（您亲自点一遍，插件 100% 原样回放）：</span>
        <button id="btn-clear-macros" style="padding:1px 5px;font-size:10px;color:#94A3B8;">清宏</button>
      </div>
      <div class="row">
        <button id="btn-rec-img" style="flex:1;">🔴 录「切图片」</button>
        <button id="btn-rec-vid" style="flex:1;">🔴 录「切视频」</button>
        <button id="btn-rec-ext" style="flex:1;">🔴 录「点延长」</button>
      </div>
      <button id="btn-stop-rec" class="recording" style="display:none;width:100%;">⏹ 完成并保存刚才录制的网页点击动作</button>
    </div>
  </div>

  <!-- 2. 全自动策略配置 -->
  <div class="card">
    <h2>第二步：剧本队列与防呆策略</h2>
    <div id="proj-title" style="font-weight:700;color:#FFF;"></div>
    <div class="row">
      <select id="sel-ing-mode" style="flex:1.35;">
        <option value="auto_pick_fingerprint" selected>参考图：按生图指纹自动勾选 1~3 张 + 强关窗</option>
        <option value="smart_pause_on_change">参考图：换章弹开[+]暂停让我选（继续自动关窗）</option>
        <option value="skip_ing_mount">参考图：纯提示词生成（不挂载参考图）</option>
      </select>
      <select id="sel-aspect" style="flex:0.65;">
        <option value="16:9">16:9 横屏</option>
        <option value="9:16">9:16 竖屏</option>
      </select>
    </div>
    <div class="row">
      <select id="sel-extend-mode" style="flex:1.35;">
        <option value="detail_extend" selected>延长镜：进最新视频详情→点延长（找不到即安全拦截）</option>
        <option value="force_independent">延长镜：全部按独立新视频生成（免进详情页）</option>
        <option value="pause_before_extend">延长镜：延长前暂停让我手动点进视频</option>
      </select>
      <select id="sel-lang" style="flex:0.65;">
        <option value="en">英文指令</option>
        <option value="zh">中文指令</option>
      </select>
    </div>
    <div class="row">
      <span class="muted" style="white-space:nowrap;">超时(秒)：</span>
      <input type="number" id="inp-wait-sec" value="210" min="20" max="600" style="width:60px;" title="Veo 15秒视频云端渲染常需 110~175 秒，默认 210 秒上限（一出片立即推进，绝不死等；即便迟到也会后台自动自愈续接！）" />
      <select id="sel-queue-type" style="flex:1;">
        <option value="ingredients">视图：① 参考基准图</option>
        <option value="shots" selected>视图：② 分镜视频队列</option>
      </select>
      <button id="btn-toggle-import" style="white-space:nowrap;">导入JSON</button>
    </div>
    <div id="import-box" style="display:none;flex-direction:column;gap:5px;margin-top:3px;">
      <textarea id="ta-json" rows="4" placeholder="在此粘贴从 Flow Studio 导出的工程 JSON..."></textarea>
      <button id="btn-save-json" class="primary">载入并保存该剧本</button>
    </div>
  </div>

  <!-- 3A. 人工交互暂停横幅 -->
  <div id="pause-banner" class="pause-banner">
    <div id="pause-msg"></div>
    <button id="btn-resume-step" class="amber">✔ 已处理完毕，自动关窗并继续执行！</button>
  </div>

  <!-- 3B. v3.2 四向交互式错误自愈恢复控制台（任何卡点均原地接住，绝不丢失后续队列！） -->
  <div id="error-recovery-banner" class="error-recovery-banner">
    <div class="err-head">
      <span id="err-banner-title">🛑 执行被安全拦截</span>
      <span id="err-banner-code" class="err-code">ERR_CODE</span>
    </div>
    <div id="err-banner-desc"></div>
    <div id="err-banner-tip" class="err-tip"></div>
    <button id="btn-err-already-in-extend" class="emerald-btn" style="display:none;width:100%;font-weight:700;padding:6px 8px;" title="当您已在网页详情时间轴点开「+ 添加片段 / 延长」后点此：插件不再重复找延长键、不按 Esc 关弹窗，立即填入本镜提示词并点击生成！">
      ✍️ 我已在网页点开「延长 / +添加片段」→ 立即直接填词并发送本镜！
    </button>
    <div class="grid2">
      <button id="btn-err-retry" class="primary" title="您在网页调整好后点此，原地重新执行当前条">↻ 修复后原地重试本条</button>
      <button id="btn-err-manual-done" class="emerald-btn" title="如果您已在网页手动点了生成并看到出片，点此直接记为完成并自动跑下一条">✔ 我已手动生成→跑下一条</button>
      <button id="btn-err-skip" title="跳过当前这一条，继续自动跑后面的分镜">⏭ 跳过本条继续后续</button>
      <button id="btn-err-copy-blackbox" style="background:#312E81;border-color:#818CF8;color:#E0E7FF;" title="一键复制此刻的 DOM X光 + 报错现场 + 黑匣子日志">📦 复制此刻黑匣子故障包</button>
    </div>
  </div>

  <!-- 4. 执行与全透明实时遥测舱 -->
  <div class="card">
    <div class="row" style="justify-content:space-between;">
      <h2>第三步：全透明实时监控与断点续跑</h2>
      <span id="txt-counter" class="muted">1 / 18</span>
    </div>

    <!-- 实时网页脉搏遥测条 -->
    <div class="telemetry-strip" id="telemetry-strip">
      <div class="tele-cell"><span class="tele-label">通道</span><span class="tele-val tele-ok" id="tele-cdp">⚡CDP待命</span></div>
      <div class="tele-cell"><span class="tele-label">模式</span><span class="tele-val" id="tele-mode">待探针检测</span></div>
      <div class="tele-cell"><span class="tele-label">画布</span><span class="tele-val" id="tele-canvas">图:- 视:-</span></div>
      <div class="tele-cell"><span class="tele-label">计时</span><span class="tele-val" id="tele-eta">00:00 · 待启动</span></div>
    </div>

    <!-- 5 阶段微步流水线状态灯 -->
    <div class="micro-step-bar" id="micro-step-bar">
      <div class="mstep" id="ms-mode_gate">1.核模式</div>
      <div class="mstep" id="ms-prep_context">2.挂图/延长</div>
      <div class="mstep" id="ms-fill_prompt">3.真键鼠写</div>
      <div class="mstep" id="ms-submit_verify">4.提交验收</div>
      <div class="mstep" id="ms-poll_render">5.等出片</div>
    </div>

    <div class="progress-bar"><div class="progress-fill" id="bar-fill"></div></div>
    <div id="live-log" class="muted" style="color:#34D399;min-height:18px;">推荐先点上方「🧪 真实打字自检」，任何中途中断均可一键从断点续跑！</div>

    <!-- 断点续跑提示条（当存在部分已完成进度或超时已出片条目时自动浮现） -->
    <div class="checkpoint-bar" id="checkpoint-bar" style="flex-wrap:wrap;">
      <span class="muted" id="checkpoint-txt" style="color:#BAE6FD;font-weight:600;">检测到上次断点进度</span>
      <div class="row" style="flex-wrap:wrap;">
        <button id="btn-requeue-fast-suspects" class="amber" style="display:none;width:auto;padding:3.5px 8px;font-size:10.4px;" title="自动将耗时 <20秒（疑似被风控退费灰卡跳过）的分镜重设为待跑并立即无痕补跑，已成功的其余分镜 100% 保留不重跑！">🔧 一键重排疑似漏镜并无痕补跑</button>
        <button id="btn-ckpt-direct-extend" class="emerald-btn" style="display:none;padding:3.5px 7px;font-size:10.3px;" title="当您已在网页点进视频并点开「延长」输入态时点此：直接填词发送当前延长镜并自动续跑后续全队列！">✍️ 已点延长→直发本镜</button>
        <button id="btn-mark-done-resume" class="emerald-btn" style="display:none;padding:3.5px 7px;font-size:10.3px;" title="网页该镜实际已生成完毕时点此：自动提取网页新视频指纹、将该镜记为完成并直接跑下一镜！">✔ 该镜已出片→续跑下一镜</button>
        <button id="btn-resume-checkpoint" class="primary" style="padding:3.5px 8px;font-size:10.5px;">▶️ 从断点续跑</button>
        <button id="btn-clear-checkpoint" style="padding:3.5px 6px;font-size:10px;color:#94A3B8;">清进度</button>
      </div>
    </div>

    <!-- 分步自动切模双按钮 -->
    <div class="grid2" id="stage-buttons-box">
      <button id="btn-run-ing-only" class="stage-img" title="自动切换网页至目标画幅【图片】模式，批量生成全部参考基准图并锁定 URL 指纹">
        ① 仅跑参考图 (自动切图)
      </button>
      <button id="btn-run-vid-only" class="stage-vid" title="自动切换网页至目标画幅【视频·15s】模式，自动挂图跑完全片分镜">
        ② 仅跑全片视频 (自动切视)
      </button>
    </div>

    <button id="btn-full-pipeline" class="rocket">🚀 一键全链路（自动切图片画幅 → 生参考基准图 → 切视频跑完全片）</button>

    <div class="row">
      <button id="btn-prev">◀ 上一条</button>
      <button id="btn-run-single" class="primary" style="flex:1;">单步执行当前条</button>
      <button id="btn-next">下一条 ▶</button>
    </div>

    <div class="shot-list" id="shot-list"></div>

    <!-- v4.0 第四步：全自动收片 → 跨页直传工作台 → 自动对齐与合成导出闭环舱 -->
    <div style="border-top:1px solid #1E2B45;padding-top:6px;display:flex;flex-direction:column;gap:5px;">
      <div class="row" style="justify-content:space-between;">
        <label class="row muted" style="cursor:pointer;color:#A7F3D0;font-weight:600;">
          <input type="checkbox" id="chk-auto-harvest-on-finish" checked />
          <span>全片跑完自动收片回传工作台并合成导出</span>
        </label>
        <label class="row muted" style="cursor:pointer;" title="勾选后在回传工作台的同时，也把每幕原始 .mp4 保存一份到电脑下载文件夹">
          <input type="checkbox" id="chk-also-download-local" />
          <span>存本地备份</span>
        </label>
      </div>
      <div class="row">
        <select id="sel-auto-export-mode" style="flex:1;">
          <option value="both" selected>导出策略：秒出 WAV+SRT+JSON 三件套 + 自动合成录制高清成片视频</option>
          <option value="pro_bundle">导出策略：极速秒出 WAV混音母带 + SRT字幕 + 工程三件套（免等待录制）</option>
          <option value="video_only">导出策略：仅自动合成并录制下载高清成品视频</option>
        </select>
      </div>
      <button id="btn-auto-harvest-studio" class="emerald-btn" style="width:100%;padding:8px 9px;font-size:11.5px;font-weight:700;" title="已跑完分镜？点此一键自动从 Google Flow 提取全部成片视频 → 跨页传回 Flow Studio 素材仓 → 自动按幕对齐音画与字幕 → 自动合成并导出成品！">
        🎬 一键自动收片 → 回传工作台并自动合成导出成片
      </button>
    </div>

    <!-- 黑匣子实时执行时间轴日志抽屉 -->
    <div class="flight-drawer">
      <div class="row" style="justify-content:space-between;">
        <span class="muted" id="flight-log-summary" style="color:#CBD5E1;font-weight:600;">📜 实时黑匣子日志 (0 条)</span>
        <div class="row">
          <button id="btn-copy-logs" style="padding:1.5px 6px;font-size:9.8px;">复制日志</button>
          <button id="btn-toggle-logs" style="padding:1.5px 6px;font-size:9.8px;">展开 ▼</button>
        </div>
      </div>
      <div class="flight-log-list" id="flight-log-list"></div>
    </div>
  </div>

  <script src="sidepanel.js"></script>
</body>
</html>
`;

  const sidepanelJs = `const SIDEPANEL_VER = '${FLOW_STUDIO_VERSION}';
const EXPECTED_AGENT_VER = '${FLOW_STUDIO_VERSION}';
const elTopVerBadge = document.getElementById('sp-ver-badge');
if (elTopVerBadge) elTopVerBadge.textContent = 'v' + SIDEPANEL_VER + ' Gemini×Win11无痕防漏枢纽';
const DEFAULT_PROJECT = ${JSON.stringify(defaultProjectPayload, null, 2)};

const KNOWN_VIDEO_DOMAINS = [
  'flow.google',
  'labs.google',
  'jimeng.jianying.com',
  'klingai.kuaishou.com',
  'hailuoai.com',
  'minimaxi.com',
  'vidu.cn',
  'vidu.com',
  'runwayml.com',
  'pika.art',
  'sora.com'
];

const MICRO_STEP_ORDER = ['mode_gate', 'prep_context', 'fill_prompt', 'submit_verify', 'poll_render'];

const ERROR_RECOVERY_RECIPES = {
  MODE_MISMATCH: '网页当前所处的【图片/视频模式】与本阶段不一致！请在网页点右下角「设置触发器」切回目标模式与画幅比例（9:16 竖屏 / 16:9 横屏），再点「↻ 修复后原地重试」。',
  RATIO_MISMATCH: '网页当前画幅不是目标比例（例如仍处于 1:1 方形 crop_square）！请在「设置触发器」改为当前设定的 9:16 竖屏或 16:9 横屏后点「↻ 修复后原地重试」。',
  EXTEND_BTN_NOT_FOUND: '未能自动点中视频详情时间轴末尾「+ → 延续镜头」（已安全刹车，防止误在“描述如何编辑此视频…”中改写上一段视频）！您可以在网页视频详情时间轴末尾点「+」→ 点「延续镜头」，然后直接点下方绿色「✍️ 我已在网页点开延长→立即直接填词并发送」（或点上方「🔴 录点延长」教插件一次）。',
  INGREDIENT_OVERLAY_STUCK: '参考图 [+] 选取弹窗未能自动关闭！请在网页空白处点一下关掉弹窗，再点「↻ 修复后原地重试」。',
  INPUT_NOT_FOUND: '当前页面未检出底部提示词输入框（可能停留在非创作页或未展开输入栏），请回到 Flow 项目画布后点「↻ 原地重试」或点选绑定输入框。',
  SUBMIT_DISABLED: '提示词写入后最右侧「开始生成 (→)」仍为灰色不可点（请确认网页未开 F12 占用 CDP，或检查账号点数/输入字数），也可手动点生成后点「✔ 我已手动生成→跑下一条」。',
  SUBMIT_NO_RESPONSE: '已点击发送键但提示词仍滞留在输入框内（请检查网页是否有弹窗遮挡或网络卡顿），可点「↻ 修复后原地重试」或手动点发送后点「✔ 我已手动生成→跑下一条」。',
  PAGE_ALERT_ERROR: '网页自身弹出了真实报错提示（如生成过于频繁、内容触发审核或点数不足），请稍等几秒或在网页处理后点「↻ 修复后原地重试」。',
  UNEXPECTED_VIDEO_IN_IMG_MODE: '正在跑参考图阶段却检测到画布新增了视频！请立即将网页切回目标画幅【图片】模式，然后点「↻ 修复后原地重试」。',
  RENDER_TIMEOUT: '超过设定等待秒数仍未检出新媒体落地（v3.9 已启动后台迟到出片侦测：只要网页视频随后渲染完成，插件将【全自动自愈关闭本提示并继续跑下一镜】！也可手动点「✔ 我已手动生成→跑下一条」或「↻ 原地重试」）。',
  TAB_DISCONNECTED: '与网页脚本通信中断，已尝试自动重连；请确认目标网页未关闭，然后点「↻ 修复后原地重试」。',
  FLOW_ANTIBOT_THROTTLE: 'Google Flow 卡片内联提示「异常活动（费用已自动退还）」！v6.4 已为您自动执行过冷却刷新自愈；建议稍等 30 秒并在网页按 F5 刷新一次后点「↻ 修复后原地重试」（已开启零 DOM 痕迹无痕模式防复发）。',
  CARD_GENERATION_FAILED: 'Google Flow 视频卡片内联返回生成失败（如内容审核拦截或服务繁忙，点数会自动退还），可微调本镜提示词或直接点「↻ 修复后原地重试」。'
};

let project = DEFAULT_PROJECT;
let queueMode = 'shots';
let langMode = 'en';
let cursor = 0;
let autoRunning = false;
let activePickRole = null;
let activeRecordingMacro = null;
let selectedTabId = null;
let lastMountedIngKey = '';
let lastGeneratedVideoUrl = '';
let learnedIngredientUrls = {};
let resumeResolver = null;
let recoveryResolver = null;

// v3.2 实时监控、断点账本与黑匣子状态
let itemRunStates = {}; // { [itemUid]: { status: 'done'|'running'|'retrying'|'failed'|'skipped', durationSec, retries, errorCode, errorMsg } }
let activeMicroStep = null;
let failedMicroStepKey = null;
let completedMicroSteps = new Set();
let flightLogs = []; // { ts, level, step, text }
let lastFailureRecord = null;
let runStartedAtMs = 0;
let completedDurationsSec = [];
let logsExpanded = false;

const elTabSelect = document.getElementById('sel-target-tab');
const elTabHint = document.getElementById('tab-hint');
const chkUseCdp = document.getElementById('chk-use-cdp');
const elTitle = document.getElementById('proj-title');
const elList = document.getElementById('shot-list');
const elCounter = document.getElementById('txt-counter');
const elBar = document.getElementById('bar-fill');
const elLog = document.getElementById('live-log');
const elBindStatus = document.getElementById('bind-status');
const elPauseBanner = document.getElementById('pause-banner');
const elPauseMsg = document.getElementById('pause-msg');
const btnResumeStep = document.getElementById('btn-resume-step');

const elErrBanner = document.getElementById('error-recovery-banner');
const elErrTitle = document.getElementById('err-banner-title');
const elErrCode = document.getElementById('err-banner-code');
const elErrDesc = document.getElementById('err-banner-desc');
const elErrTip = document.getElementById('err-banner-tip');
const btnErrAlreadyInExtend = document.getElementById('btn-err-already-in-extend');

const elCheckpointBar = document.getElementById('checkpoint-bar');
const elCheckpointTxt = document.getElementById('checkpoint-txt');
const btnCkptDirectExtend = document.getElementById('btn-ckpt-direct-extend');
const btnMarkDoneResume = document.getElementById('btn-mark-done-resume');
const btnResumeCheckpoint = document.getElementById('btn-resume-checkpoint');
const btnClearCheckpoint = document.getElementById('btn-clear-checkpoint');

const elTeleCdp = document.getElementById('tele-cdp');
const elTeleMode = document.getElementById('tele-mode');
const elTeleCanvas = document.getElementById('tele-canvas');
const elTeleEta = document.getElementById('tele-eta');

const elFlightSummary = document.getElementById('flight-log-summary');
const elFlightList = document.getElementById('flight-log-list');
const btnToggleLogs = document.getElementById('btn-toggle-logs');

const btnFullPipeline = document.getElementById('btn-full-pipeline');
const boxStageBtns = document.getElementById('stage-buttons-box');
const btnRunIngOnly = document.getElementById('btn-run-ing-only');
const btnRunVidOnly = document.getElementById('btn-run-vid-only');

const btnPickInput = document.getElementById('btn-pick-input');
const btnPickSubmit = document.getElementById('btn-pick-submit');
const btnPickPlus = document.getElementById('btn-pick-plus');
const btnPickMode = document.getElementById('btn-pick-mode');

const btnRecImg = document.getElementById('btn-rec-img');
const btnRecVid = document.getElementById('btn-rec-vid');
const btnRecExt = document.getElementById('btn-rec-ext');
const btnStopRec = document.getElementById('btn-stop-rec');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function isCdpEnabled() {
  return Boolean(chkUseCdp && chkUseCdp.checked);
}

function formatClockSec(totalSec) {
  const s = Math.max(0, Math.round(totalSec || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return String(m).padStart(2, '0') + ':' + String(rem).padStart(2, '0');
}

function getProjectStorageKey() {
  return project.projectId || project.title || 'default_proj';
}

function getItemUid(mode, item, fallbackIdx = 0) {
  if (!item) return mode + '_' + fallbackIdx;
  return mode === 'ingredients'
    ? 'ing_' + (item.id || fallbackIdx)
    : 'shot_' + (item.globalIndex || fallbackIdx);
}

function getItemHumanLabel(mode, item, idx = 0) {
  if (!item) return '#' + (idx + 1);
  return mode === 'ingredients'
    ? '基准图 @' + item.id + ' (' + (item.name || '').slice(0, 10) + ')'
    : '第 #' + item.globalIndex + ' 镜 [' + (item.flowAction === 'EXTEND_10S' ? '延长+' + item.durationSec + 's' : '首镜' + item.durationSec + 's') + ']';
}

// ============================================================================
// v3.2 黑匣子飞行记录仪 + 5 阶段微步状态灯 + 实时遥测条
// ============================================================================
function appendFlightLog(level, step, text, alsoUpdateLiveBanner = true) {
  const ts = new Date().toTimeString().slice(0, 8);
  const entry = { ts, level, step: step || 'SYS', text: String(text || '') };
  flightLogs.push(entry);
  if (flightLogs.length > 90) flightLogs.shift();

  if (alsoUpdateLiveBanner && elLog) {
    elLog.textContent = text;
    elLog.style.color =
      level === 'ERR' ? '#FB7185' :
      level === 'WARN' ? '#FBBF24' :
      level === 'OK' ? '#34D399' : '#93C5FD';
  }
  renderFlightLogsUI();
}

function renderFlightLogsUI() {
  if (!elFlightSummary || !elFlightList) return;
  const errCount = flightLogs.filter((l) => l.level === 'ERR').length;
  elFlightSummary.textContent = \`📜 实时黑匣子日志 (\${flightLogs.length} 条\${errCount ? ' · ' + errCount + ' 异常' : ''})\`;
  elFlightSummary.style.color = errCount > 0 ? '#FDA4AF' : '#CBD5E1';

  if (!logsExpanded) return;
  elFlightList.innerHTML = '';
  flightLogs.slice(-45).forEach((l) => {
    const div = document.createElement('div');
    div.className = 'flog-' + l.level;
    div.textContent = \`[\${l.ts}][\${l.step}] \${l.text}\`;
    elFlightList.appendChild(div);
  });
  elFlightList.scrollTop = elFlightList.scrollHeight;
}

btnToggleLogs.onclick = () => {
  logsExpanded = !logsExpanded;
  elFlightList.style.display = logsExpanded ? 'flex' : 'none';
  btnToggleLogs.textContent = logsExpanded ? '收起 ▲' : '展开 ▼';
  if (logsExpanded) renderFlightLogsUI();
};

document.getElementById('btn-copy-logs').onclick = async () => {
  const lines = flightLogs.map((l) => \`[\${l.ts}][\${l.level}][\${l.step}] \${l.text}\`).join('\\n');
  try {
    await navigator.clipboard.writeText(lines || '暂无运行日志');
    appendFlightLog('OK', 'LOG', '已复制全部黑匣子时间轴日志到剪贴板！');
  } catch (_e) {}
};

function normalizeMicroStepKey(rawKey) {
  if (rawKey === 'extend_enter' || rawKey === 'mount_ingredients') return 'prep_context';
  if (MICRO_STEP_ORDER.includes(rawKey)) return rawKey;
  return 'submit_verify';
}

function setMicroStepVisual(stepKey, status) {
  // status: 'reset' | 'active' | 'done' | 'error'
  if (status === 'reset') {
    activeMicroStep = null;
    failedMicroStepKey = null;
    completedMicroSteps = new Set();
  } else {
    const norm = normalizeMicroStepKey(stepKey);
    const idx = MICRO_STEP_ORDER.indexOf(norm);
    if (status === 'active') {
      activeMicroStep = norm;
      failedMicroStepKey = null;
      for (let i = 0; i < idx; i++) completedMicroSteps.add(MICRO_STEP_ORDER[i]);
    } else if (status === 'done') {
      for (let i = 0; i <= idx; i++) completedMicroSteps.add(MICRO_STEP_ORDER[i]);
      if (activeMicroStep === norm) activeMicroStep = null;
    } else if (status === 'error') {
      for (let i = 0; i < idx; i++) completedMicroSteps.add(MICRO_STEP_ORDER[i]);
      activeMicroStep = null;
      failedMicroStepKey = norm;
    }
  }

  MICRO_STEP_ORDER.forEach((k) => {
    const node = document.getElementById('ms-' + k);
    if (!node) return;
    let cls = 'mstep';
    if (failedMicroStepKey === k) cls += ' error';
    else if (activeMicroStep === k) cls += ' active';
    else if (completedMicroSteps.has(k)) cls += ' done';
    node.className = cls;
  });
}

function updateTelemetryHUD(patch = {}) {
  if (patch.cdpAvailable !== undefined) {
    if (patch.cdpAvailable) {
      elTeleCdp.textContent = '⚡CDP真键鼠';
      elTeleCdp.className = 'tele-val tele-ok';
    } else if (patch.cdpReason === 'devtools_open') {
      elTeleCdp.textContent = '⚠️F12占调试';
      elTeleCdp.className = 'tele-val tele-warn';
    } else {
      elTeleCdp.textContent = isCdpEnabled() ? 'MAIN降级' : 'MAIN模式';
      elTeleCdp.className = 'tele-val';
    }
  }

  if (patch.detectedMode || patch.inVideoDetailEditor !== undefined) {
    const dm = patch.detectedMode || { mode: 'unknown', ratio: 'unknown' };
    if (patch.inVideoDetailEditor && dm.mode === 'unknown') {
      const tlStr = patch.timelineTotalSec ? \`·\${Math.round(patch.timelineTotalSec)}s\` : '';
      elTeleMode.textContent = \`详情时间轴\${tlStr}\`;
      elTeleMode.className = 'tele-val tele-ok';
    } else if (patch.detectedMode) {
      const mStr = dm.mode === 'image' ? '图片' : dm.mode === 'video' ? '视频' : '未知';
      const rStr = dm.ratio && dm.ratio !== 'unknown' ? dm.ratio : '';
      elTeleMode.textContent = rStr ? \`\${mStr}·\${rStr}\` : mStr;
      const targetAsp = (document.getElementById('sel-aspect') && document.getElementById('sel-aspect').value) || '16:9';
      if (dm.mode === 'unknown' || (rStr && rStr !== targetAsp)) {
        elTeleMode.className = 'tele-val tele-warn';
      } else {
        elTeleMode.className = 'tele-val tele-ok';
      }
    }
  }

  if (patch.imageCount !== undefined || patch.videoCount !== undefined) {
    const ic = patch.imageCount !== undefined ? patch.imageCount : '-';
    const vc = patch.videoCount !== undefined ? patch.videoCount : '-';
    const gen = patch.isGenerating ? ' 🔥渲染' : ' 空闲';
    elTeleCanvas.textContent = \`图:\${ic} 视:\${vc}\${gen}\`;
    elTeleCanvas.className = patch.isGenerating ? 'tele-val tele-warn' : 'tele-val';
  }

  if (autoRunning && runStartedAtMs > 0) {
    const elapsedSec = (Date.now() - runStartedAtMs) / 1000;
    const list = getActiveQueue();
    const remainItems = Math.max(0, list.length - cursor);
    const avgSec = completedDurationsSec.length > 0
      ? completedDurationsSec.reduce((a, b) => a + b, 0) / completedDurationsSec.length
      : (queueMode === 'ingredients' ? 24 : 52);
    const etaSec = remainItems * avgSec;
    elTeleEta.textContent = \`\${formatClockSec(elapsedSec)} · 剩~\${formatClockSec(etaSec)}\`;
  } else if (patch.etaIdleText) {
    elTeleEta.textContent = patch.etaIdleText;
  }
}

// ============================================================================
// v3.2 持久化断点账本 (chrome.storage.local -> runCheckpointV32)
// ============================================================================
function persistCheckpointLedger() {
  const key = getProjectStorageKey();
  chrome.storage.local.get(['runCheckpointV32'], (res) => {
    const all = res.runCheckpointV32 || {};
    all[key] = {
      updatedAt: Date.now(),
      queueMode,
      cursor,
      lastMountedIngKey,
      lastGeneratedVideoUrl,
      itemRunStates,
      lastFailureRecord
    };
    chrome.storage.local.set({ runCheckpointV32: all });
  });
}

function getCheckpointStatsForQueue(targetMode) {
  const list = targetMode === 'ingredients' ? (project.ingredients || []) : (project.shots || []);
  let doneCount = 0;
  let failedCount = 0;
  let skippedCount = 0;
  let firstPendingIdx = -1;

  list.forEach((item, idx) => {
    const uid = getItemUid(targetMode, item, idx);
    const st = itemRunStates[uid] && itemRunStates[uid].status;
    if (st === 'done' || (targetMode === 'ingredients' && learnedIngredientUrls[item.id])) {
      doneCount++;
    } else {
      if (st === 'failed') failedCount++;
      if (st === 'skipped') skippedCount++;
      if (firstPendingIdx < 0 && st !== 'skipped') firstPendingIdx = idx;
    }
  });

  return { totalCount: list.length, doneCount, failedCount, skippedCount, firstPendingIdx };
}

function findSuspectFastSkippedShotIndices() {
  const shots = (project && Array.isArray(project.shots)) ? project.shots : [];
  const suspects = [];
  shots.forEach((s, idx) => {
    if (s.flowAction === 'EXTEND_10S') return;
    const uid = getItemUid('shots', s, idx);
    const st = itemRunStates[uid];
    if (st && st.status === 'done' && typeof st.durationSec === 'number' && st.durationSec >= 1 && st.durationSec <= 19 && !st.assetUrl) {
      suspects.push(idx);
    }
  });
  return suspects;
}

function refreshCheckpointBannerUI() {
  if (!elCheckpointBar) return;
  const btnRequeueSuspects = document.getElementById('btn-requeue-fast-suspects');
  if (autoRunning) {
    elCheckpointBar.style.display = 'none';
    return;
  }
  const stats = getCheckpointStatsForQueue(queueMode);
  const suspectIndices = queueMode === 'shots' ? findSuspectFastSkippedShotIndices() : [];
  const hasPartialProgress = stats.doneCount > 0 && stats.firstPendingIdx >= 0 && stats.doneCount < stats.totalCount;
  const hasFailedItem = stats.failedCount > 0 && stats.firstPendingIdx >= 0;

  if (btnRequeueSuspects) {
    if (suspectIndices.length > 0) {
      const nums = suspectIndices.map((i) => '#' + (i + 1)).join(', ');
      btnRequeueSuspects.style.display = 'inline-block';
      btnRequeueSuspects.textContent = \`🔧 一键重排疑似漏镜 (\${nums}) 并无痕补跑\`;
    } else {
      btnRequeueSuspects.style.display = 'none';
    }
  }

  if (hasPartialProgress || hasFailedItem || suspectIndices.length > 0) {
    elCheckpointBar.style.display = 'flex';
    if (!hasPartialProgress && !hasFailedItem && suspectIndices.length > 0) {
      const nums = suspectIndices.map((i) => '#' + (i + 1)).join('、');
      elCheckpointTxt.textContent = \`⚠️ 侦测到 \${suspectIndices.length} 个短耗时 (<20s) 疑似风控跳过分镜：\${nums}（点击各镜右侧状态标也可自由切换待跑）\`;
      btnResumeCheckpoint.style.display = 'none';
      if (btnCkptDirectExtend) btnCkptDirectExtend.style.display = 'none';
      if (btnMarkDoneResume) btnMarkDoneResume.style.display = 'none';
      return;
    }
    btnResumeCheckpoint.style.display = 'inline-block';
    const modeName = queueMode === 'ingredients' ? '参考图' : '分镜';
    const pendingNum = stats.firstPendingIdx + 1;
    const list = getActiveQueue();
    const pendingItem = list[stats.firstPendingIdx];
    const isExtendPending = queueMode === 'shots' && pendingItem && pendingItem.flowAction === 'EXTEND_10S';
    const lastCode = lastFailureRecord && lastFailureRecord.errorCode;

    elCheckpointTxt.textContent = \`断点记忆：\${modeName}已成 \${stats.doneCount}/\${stats.totalCount}\${stats.failedCount ? ' (#' + pendingNum + ' 曾暂停)' : ''} · 待跑 #\${pendingNum}\`;
    btnResumeCheckpoint.textContent = stats.failedCount ? \`▶️ 自动进详情重跑 #\${pendingNum}\` : \`▶️ 从 #\${pendingNum} 续跑\`;

    if (btnCkptDirectExtend) {
      if (isExtendPending && (hasFailedItem || stats.doneCount > 0)) {
        btnCkptDirectExtend.style.display = 'inline-block';
        btnCkptDirectExtend.textContent = \`✍️ 已点延长→直发#\${pendingNum}\`;
      } else {
        btnCkptDirectExtend.style.display = 'none';
      }
    }

    if (btnMarkDoneResume) {
      if (hasFailedItem && pendingNum < stats.totalCount && lastCode !== 'EXTEND_BTN_NOT_FOUND') {
        btnMarkDoneResume.style.display = 'inline-block';
        btnMarkDoneResume.textContent = \`✔ #\${pendingNum}已出片→续跑#\${pendingNum + 1}\`;
      } else {
        btnMarkDoneResume.style.display = 'none';
      }
    }
  } else {
    elCheckpointBar.style.display = 'none';
  }
}

btnClearCheckpoint.onclick = () => {
  itemRunStates = {};
  lastFailureRecord = null;
  completedDurationsSec = [];
  cursor = 0;
  setMicroStepVisual(null, 'reset');
  persistCheckpointLedger();
  renderUI();
  appendFlightLog('INFO', 'CKPT', '已清空本工程分镜执行进度记录（参考图 URL 指纹仍保留，如需重生参考图请点“清图指纹”）。');
};

function detachCdpCleanly(tabId) {
  if (!tabId) return;
  try {
    chrome.runtime.sendMessage({ type: 'CDP_DETACH', tabId }, () => { void chrome.runtime.lastError; });
  } catch (_e) {}
}

function isControllableWebUrl(url) {
  if (!url) return false;
  if (/^(chrome|edge|about|chrome-extension|devtools|view-source):/i.test(url)) return false;
  if (url.includes('chromewebstore.google.com') || url.includes('chrome.google.com/webstore')) return false;
  if (/(127\\.0\\.0\\.1:3000|localhost:3000|gemini\\.google\\.com|aistudio\\.google\\.com)/i.test(url)) return false;
  return /^https?:\\/\\//i.test(url);
}

function isKnownAiVideoUrl(url) {
  const lower = (url || '').toLowerCase();
  return KNOWN_VIDEO_DOMAINS.some((d) => lower.includes(d));
}

async function refreshControllableTabs(preferKeepSelection = true) {
  const allTabs = await chrome.tabs.query({});
  const currentWinTabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const currentActiveId = currentWinTabs[0] ? currentWinTabs[0].id : null;

  const webTabs = allTabs.filter((t) => t.id && isControllableWebUrl(t.url));
  elTabSelect.innerHTML = '';

  if (webTabs.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = '⚠️ 未检测到普通网页，请先打开 Google Flow 或即梦网页';
    elTabSelect.appendChild(opt);
    selectedTabId = null;
    elTabHint.textContent = '请先在浏览器打开视频创作网页标签页。';
    elTabHint.style.color = '#F87171';
    return null;
  }

  webTabs.sort((a, b) => {
    const aAi = isKnownAiVideoUrl(a.url) ? 1 : 0;
    const bAi = isKnownAiVideoUrl(b.url) ? 1 : 0;
    if (aAi !== bAi) return bAi - aAi;
    const aAct = a.id === currentActiveId ? 1 : 0;
    const bAct = b.id === currentActiveId ? 1 : 0;
    return bAct - aAct;
  });

  webTabs.forEach((t) => {
    let host = '';
    try { host = new URL(t.url).hostname; } catch (_e) { host = t.url; }
    const opt = document.createElement('option');
    opt.value = String(t.id);
    const badge = isKnownAiVideoUrl(t.url) ? '🎬 ' : '🌐 ';
    const titleShort = (t.title || host).slice(0, 26);
    opt.textContent = \`\${badge}[\${host}] \${titleShort}\`;
    elTabSelect.appendChild(opt);
  });

  if (preferKeepSelection && selectedTabId && webTabs.some((t) => t.id === selectedTabId)) {
    elTabSelect.value = String(selectedTabId);
  } else {
    selectedTabId = webTabs[0].id;
    elTabSelect.value = String(selectedTabId);
  }

  await updateBindingBadgesForSelectedTab();
  probePageTelemetryQuietly();
  return getSelectedTab();
}

async function getSelectedTab() {
  if (!selectedTabId) await refreshControllableTabs(false);
  if (!selectedTabId) return null;
  try {
    const tab = await chrome.tabs.get(selectedTabId);
    if (!tab || !isControllableWebUrl(tab.url)) return await refreshControllableTabs(false);
    return tab;
  } catch (_e) {
    return await refreshControllableTabs(false);
  }
}

async function ensureContentAgentReady(tabId) {
  const pingOnce = () =>
    new Promise((resolve) => {
      try {
        chrome.tabs.sendMessage(tabId, { type: 'PING' }, (resp) => {
          if (chrome.runtime.lastError || !resp) resolve({ ok: false, oldVer: null });
          else if (resp.ver !== EXPECTED_AGENT_VER) resolve({ ok: false, oldVer: resp.ver || 'legacy' });
          else resolve({ ok: true, oldVer: null });
        });
      } catch (_e) {
        resolve({ ok: false, oldVer: null });
      }
    });

  const pingState = await pingOnce();
  if (pingState.ok) return true;

  // v3.9 无损热升级：优先直接热注入新版 content.js（自动接管 __FLOW_STUDIO_AGENT_VER__ 并令旧监听静默退场），
  // 从而 100% 保留用户当前正在停留的 Google Flow 视频详情时间轴页面（无需 reload 刷新网页）！
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js'],
    });
    await sleep(140);
    const afterHotInject = await pingOnce();
    if (afterHotInject.ok) {
      if (pingState.oldVer && pingState.oldVer !== EXPECTED_AGENT_VER) {
        appendFlightLog('OK', 'INIT', \`已无损热升级页面注入引擎 (\${pingState.oldVer} -> \${EXPECTED_AGENT_VER} · 保留当前视频详情现场)\`, false);
      }
      return true;
    }
  } catch (_hotErr) {}

  if (pingState.oldVer && pingState.oldVer !== EXPECTED_AGENT_VER) {
    appendFlightLog('INFO', 'INIT', \`正在自动刷新网页升级注入引擎 (\${pingState.oldVer} -> \${EXPECTED_AGENT_VER})...\`);
    await new Promise((resolve) => {
      const onUpdated = (updatedTabId, info) => {
        if (updatedTabId === tabId && info.status === 'complete') {
          chrome.tabs.onUpdated.removeListener(onUpdated);
          resolve(true);
        }
      };
      chrome.tabs.onUpdated.addListener(onUpdated);
      chrome.tabs.reload(tabId);
      setTimeout(() => {
        chrome.tabs.onUpdated.removeListener(onUpdated);
        resolve(true);
      }, 5500);
    });
    await sleep(600);
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js'],
    });
    await sleep(120);
    return true;
  } catch (err) {
    elBindStatus.textContent = '无法注入该页面：' + err.message;
    elBindStatus.style.color = '#F87171';
    appendFlightLog('ERR', 'INIT', '注入 content.js 失败: ' + err.message);
    return false;
  }
}

function sendTabMsg(tabId, payload) {
  return new Promise((resolve) => {
    try {
      chrome.tabs.sendMessage(tabId, payload, { frameId: 0 }, (resp) => {
        if (chrome.runtime.lastError) resolve(null);
        else resolve(resp || null);
      });
    } catch (_e) {
      resolve(null);
    }
  });
}

// v3.2 自愈通信层：当 SPA 页面发生软刷新或连接闪断时，自动重新注入 content.js 并无感重试 1 次！
async function sendTabMsgReliable(tabId, payload) {
  const first = await sendTabMsg(tabId, payload);
  if (first !== null) return first;
  appendFlightLog('WARN', 'IPC', '检测到页面通道闪断，正在自动重连注入脚本...', false);
  const ready = await ensureContentAgentReady(tabId);
  if (!ready) return null;
  await sleep(220);
  return await sendTabMsg(tabId, payload);
}

async function probePageTelemetryQuietly() {
  if (!selectedTabId) return;
  try {
    const tab = await chrome.tabs.get(selectedTabId);
    if (!tab || !isControllableWebUrl(tab.url)) return;
    const host = new URL(tab.url).hostname;
    const bindings = await getBindingsForHost(host);
    const state = await sendTabMsg(tab.id, { type: 'QUERY_MEDIA_STATE', bindings });
    if (state) {
      updateTelemetryHUD({
        detectedMode: state.detectedMode,
        inVideoDetailEditor: Boolean(state.inVideoDetailEditor),
        timelineTotalSec: state.timelineTotalSec,
        imageCount: state.imageCount,
        videoCount: state.videoCount,
        isGenerating: state.isGenerating
      });
    }
  } catch (_e) {}
}

document.getElementById('btn-probe-now').onclick = async () => {
  const tab = await getSelectedTab();
  if (!tab || !tab.id) return;
  const ready = await ensureContentAgentReady(tab.id);
  if (!ready) return;
  await probePageTelemetryQuietly();
  appendFlightLog('INFO', 'PROBE', '已同步目标网页最新模式与画布资产状态。');
};

async function getBindingsForHost(host) {
  return new Promise((resolve) => {
    chrome.storage.local.get(['siteBindingsV2'], (res) => {
      const all = res.siteBindingsV2 || {};
      resolve(all[host] || {});
    });
  });
}

async function getMacrosForHost(host) {
  return new Promise((resolve) => {
    chrome.storage.local.get(['siteMacrosV3'], (res) => {
      const all = res.siteMacrosV3 || {};
      resolve(all[host] || {});
    });
  });
}

async function saveMacroForHost(host, macroKey, steps) {
  return new Promise((resolve) => {
    chrome.storage.local.get(['siteMacrosV3'], (res) => {
      const all = res.siteMacrosV3 || {};
      all[host] = { ...(all[host] || {}), [macroKey]: steps };
      chrome.storage.local.set({ siteMacrosV3: all }, () => resolve(true));
    });
  });
}

async function updateBindingBadgesForSelectedTab() {
  if (!selectedTabId) return;
  try {
    const tab = await chrome.tabs.get(selectedTabId);
    const host = new URL(tab.url).hostname;
    const b = await getBindingsForHost(host);
    const m = await getMacrosForHost(host);

    btnPickInput.textContent = b.input ? '✓ 输入框已绑' : '🎯 点选输入框';
    btnPickInput.className = activePickRole === 'input' ? 'picking' : (b.input ? 'bound' : '');

    btnPickSubmit.textContent = b.submit ? '✓ 发送键已绑' : '🎯 点选发送键(→)';
    btnPickSubmit.className = activePickRole === 'submit' ? 'picking' : (b.submit ? 'bound' : '');

    btnPickPlus.textContent = b.plusBtn ? '✓ 参考[+]已绑' : '🎯 点选参考图[+]';
    btnPickPlus.className = activePickRole === 'plusBtn' ? 'picking' : (b.plusBtn ? 'bound' : '');

    btnPickMode.textContent = b.modeBtn ? '✓ 模式胶囊已绑' : '🎯 模式胶囊(可选)';
    btnPickMode.className = activePickRole === 'modeBtn' ? 'picking' : (b.modeBtn ? 'bound' : '');

    const imgSteps = (m.switchToImage || []).length;
    const vidSteps = (m.switchToVideo || []).length;
    const extSteps = (m.clickExtend || []).length;

    btnRecImg.textContent = activeRecordingMacro === 'switchToImage' ? '🔴 录制中...' : (imgSteps ? \`✓ 切图片(\${imgSteps}步)\` : '🔴 录「切图片」');
    btnRecImg.className = activeRecordingMacro === 'switchToImage' ? 'recording' : (imgSteps ? 'bound' : '');

    btnRecVid.textContent = activeRecordingMacro === 'switchToVideo' ? '🔴 录制中...' : (vidSteps ? \`✓ 切视频(\${vidSteps}步)\` : '🔴 录「切视频」');
    btnRecVid.className = activeRecordingMacro === 'switchToVideo' ? 'recording' : (vidSteps ? 'bound' : '');

    btnRecExt.textContent = activeRecordingMacro === 'clickExtend' ? '🔴 录制中...' : (extSteps ? \`✓ 点延长(\${extSteps}步)\` : '🔴 录「点延长」');
    btnRecExt.className = activeRecordingMacro === 'clickExtend' ? 'recording' : (extSteps ? 'bound' : '');

    btnStopRec.style.display = activeRecordingMacro ? 'block' : 'none';

    if (/jimeng|kling|hailuo|vidu/i.test(host) && langMode !== 'zh') {
      langMode = 'zh';
      document.getElementById('sel-lang').value = 'zh';
    } else if (/flow\\.google|labs\\.google/i.test(host) && langMode !== 'en') {
      langMode = 'en';
      document.getElementById('sel-lang').value = 'en';
    }
  } catch (_e) {}
}

elTabSelect.onchange = async (e) => {
  selectedTabId = Number(e.target.value) || null;
  activePickRole = null;
  await updateBindingBadgesForSelectedTab();
  probePageTelemetryQuietly();
};

document.getElementById('btn-refresh-tabs').onclick = () => refreshControllableTabs(false);

// ============================================================================
// v3.2 一键生成并复制「黑匣子故障诊断包」(DOM X光 + 侧边栏全程日志 + 错误现场断点)
// ============================================================================
async function exportBlackBoxDiagnosticBundle() {
  const tab = await getSelectedTab();
  if (!tab || !tab.id || !tab.url) {
    appendFlightLog('WARN', 'XRAY', '请先打开 Google Flow 或目标视频网页标签页');
    return false;
  }
  const ready = await ensureContentAgentReady(tab.id);
  if (!ready) return false;
  const host = new URL(tab.url).hostname;
  const bindings = await getBindingsForHost(host);
  const resp = await sendTabMsgReliable(tab.id, { type: 'DUMP_DOM_XRAY', bindings });
  if (!resp || !resp.ok || !resp.report) {
    appendFlightLog('ERR', 'XRAY', '采集网页 DOM X光快照失败，请刷新目标网页后再试');
    return false;
  }

  const stats = getCheckpointStatsForQueue(queueMode);
  const enrichedReport = {
    ...resp.report,
    flightRecorder: {
      sidepanelVersion: SIDEPANEL_VER,
      exportedAt: new Date().toISOString(),
      queueMode,
      cursor,
      activeMicroStep: failedMicroStepKey || activeMicroStep || 'idle',
      cdpEnabled: isCdpEnabled(),
      checkpointSummary: {
        totalCount: stats.totalCount,
        doneCount: stats.doneCount,
        failedCount: stats.failedCount,
        skippedCount: stats.skippedCount
      },
      lastFailure: lastFailureRecord || null,
      sidepanelLogs: flightLogs.slice(-45)
    }
  };

  updateTelemetryHUD({
    detectedMode: resp.report.detectedMode,
    inVideoDetailEditor: Boolean(resp.report.canvasState && resp.report.canvasState.inVideoDetailEditor),
    timelineTotalSec: resp.report.canvasState && resp.report.canvasState.timelineTotalSec,
    imageCount: resp.report.canvasState && resp.report.canvasState.imageCount,
    videoCount: resp.report.canvasState && resp.report.canvasState.videoCount,
    isGenerating: resp.report.canvasState && resp.report.canvasState.isGenerating
  });

  const jsonStr = JSON.stringify(enrichedReport, null, 2);
  try {
    await navigator.clipboard.writeText(jsonStr);
    appendFlightLog(
      'OK',
      'XRAY',
      \`📦 已复制 [\${host}] 黑匣子故障诊断包（含 \${resp.report.promptBarButtons.length} 个控件 + \${flightLogs.length} 条日志 + 错误现场断点）！粘贴到工作台即可秒级定位根因！\`
    );
    return true;
  } catch (_e) {
    appendFlightLog('WARN', 'XRAY', '剪贴板写入受限，请再点一次复制按钮');
    return false;
  }
}

document.getElementById('btn-dump-xray').onclick = () => exportBlackBoxDiagnosticBundle();

// 示教宏录制启停控制
async function startOrReplayMacro(macroKey) {
  const tab = await getSelectedTab();
  if (!tab || !tab.id || !tab.url) return;
  const ready = await ensureContentAgentReady(tab.id);
  if (!ready) return;

  if (activeRecordingMacro === macroKey) {
    await finishMacroRecording();
    return;
  }

  activePickRole = null;
  activeRecordingMacro = macroKey;
  await updateBindingBadgesForSelectedTab();

  await sendTabMsgReliable(tab.id, { type: 'START_MACRO_RECORD', macroKey });
  const nameMap = { switchToImage: '切图片·16:9', switchToVideo: '切视频·16:9·15s', clickExtend: '进视频点延长' };
  elBindStatus.textContent = \`🔴 正在录制【\${nameMap[macroKey]}】：请在网页亲自点击完成操作，然后点下方红钮保存！\`;
  elBindStatus.style.color = '#FDA4AF';
  appendFlightLog('INFO', 'MACRO', \`开始示教录制：\${nameMap[macroKey]}\`, false);
}

async function finishMacroRecording() {
  const tab = await getSelectedTab();
  if (!tab || !tab.id || !tab.url || !activeRecordingMacro) return;
  const host = new URL(tab.url).hostname;
  const resp = await sendTabMsgReliable(tab.id, { type: 'STOP_MACRO_RECORD' });
  const savedKey = activeRecordingMacro;
  activeRecordingMacro = null;

  if (resp && Array.isArray(resp.steps) && resp.steps.length > 0) {
    await saveMacroForHost(host, savedKey, resp.steps);
    elBindStatus.textContent = \`✅ 已永久学会您录制的 \${resp.steps.length} 步真实点击动作！下次将 100% 按此轨迹回放！\`;
    elBindStatus.style.color = '#34D399';
    appendFlightLog('OK', 'MACRO', \`已保存宏 \${savedKey} (\${resp.steps.length} 步点击)\`, false);
  } else {
    elBindStatus.textContent = '未检测到网页点击，已退出录制。';
    elBindStatus.style.color = '#94A3B8';
  }
  await updateBindingBadgesForSelectedTab();
}

btnRecImg.onclick = () => startOrReplayMacro('switchToImage');
btnRecVid.onclick = () => startOrReplayMacro('switchToVideo');
btnRecExt.onclick = () => startOrReplayMacro('clickExtend');
btnStopRec.onclick = () => finishMacroRecording();

document.getElementById('btn-clear-macros').onclick = async () => {
  const tab = await getSelectedTab();
  if (!tab || !tab.url) return;
  const host = new URL(tab.url).hostname;
  chrome.storage.local.get(['siteMacrosV3'], (res) => {
    const all = res.siteMacrosV3 || {};
    delete all[host];
    chrome.storage.local.set({ siteMacrosV3: all }, () => {
      elBindStatus.textContent = \`已清空 [\${host}] 的示教录制动作宏。\`;
      elBindStatus.style.color = '#94A3B8';
      updateBindingBadgesForSelectedTab();
    });
  });
};

chrome.tabs.onActivated.addListener(async (info) => {
  if (autoRunning) return;
  try {
    const t = await chrome.tabs.get(info.tabId);
    if (!t || !isControllableWebUrl(t.url)) return;
    if (selectedTabId) {
      try {
        const curTab = await chrome.tabs.get(selectedTabId);
        if (curTab && isKnownAiVideoUrl(curTab.url) && !isKnownAiVideoUrl(t.url)) {
          return;
        }
      } catch (_gone) {}
    }
    selectedTabId = t.id;
    await refreshControllableTabs(true);
  } catch (_e) {}
});

chrome.tabs.onUpdated.addListener((_tabId, changeInfo) => {
  if (changeInfo.status === 'complete') refreshControllableTabs(true);
});

function refreshQueueDropdownLabels() {
  const selQueue = document.getElementById('sel-queue-type');
  const ingLen = (project.ingredients || []).length;
  const shotLen = project.shots.length;
  selQueue.options[0].textContent = ingLen > 0
    ? \`视图：① 参考基准图 (\${ingLen}张)\`
    : '视图：① 参考基准图 (0张 · 本片零参考图)';
  selQueue.options[1].textContent = \`视图：② 分镜视频 (\${shotLen}镜)\`;
  if (btnRunIngOnly) {
    btnRunIngOnly.textContent = ingLen > 0
      ? \`① 仅跑参考图 (\${ingLen}张 · 自动切图)\`
      : '① 零参考图模式 (免生图)';
    btnRunIngOnly.disabled = ingLen === 0;
    btnRunIngOnly.style.opacity = ingLen === 0 ? '0.45' : '1';
  }
  btnRunVidOnly.textContent = \`② 仅跑全片视频 (\${shotLen}镜 · 自动切视)\`;
  if (ingLen === 0 && queueMode === 'ingredients') {
    queueMode = 'shots';
    selQueue.value = 'shots';
  }
}

chrome.storage.local.get(['savedProject', 'learnedIngUrlsMap', 'runCheckpointV32'], async (res) => {
  if (res.savedProject && res.savedProject.shots) {
    // v6.8 无缝自动升级：若本地缓存仍为旧版 v6.0~v6.8 内置工程，自动平滑升级为最新 v6.8 硬核科普双轨解耦对比版工程
    if (
      (res.savedProject.projectId === 'proj-human-immune-v60-audiofirst-20s' ||
        res.savedProject.projectId === 'proj-human-immune-v65-scientific-noing-20s' ||
        res.savedProject.projectId === 'proj-human-immune-v68-purescience-compare-20s') &&
      DEFAULT_PROJECT &&
      DEFAULT_PROJECT.projectId !== res.savedProject.projectId
    ) {
      project = DEFAULT_PROJECT;
      chrome.storage.local.set({ savedProject: DEFAULT_PROJECT });
    } else {
      project = res.savedProject;
    }
  }
  if (project.aspectRatio) {
    const selAsp = document.getElementById('sel-aspect');
    selAsp.value = project.aspectRatio === '9:16' ? '9:16' : '16:9';
  }
  const projKey = getProjectStorageKey();
  if (res.learnedIngUrlsMap && res.learnedIngUrlsMap[projKey]) {
    learnedIngredientUrls = res.learnedIngUrlsMap[projKey] || {};
  }
  let healedOver15sBannerLabel = '';
  let healedExtendTimeoutLabel = '';
  if (res.runCheckpointV32 && res.runCheckpointV32[projKey]) {
    const ck = res.runCheckpointV32[projKey];
    itemRunStates = ck.itemRunStates || {};
    lastFailureRecord = ck.lastFailureRecord || null;
    if (ck.lastGeneratedVideoUrl) lastGeneratedVideoUrl = ck.lastGeneratedVideoUrl;
    if (ck.lastMountedIngKey) lastMountedIngKey = ck.lastMountedIngKey;
    if (ck.queueMode === 'ingredients' || ck.queueMode === 'shots') {
      queueMode = ck.queueMode;
      document.getElementById('sel-queue-type').value = queueMode;
    }
    if (typeof ck.cursor === 'number') cursor = ck.cursor;

    // v3.8 智能断点自愈：若上次在 poll_render 轮询出片落定瞬间被 Flow 常驻非错误提示「时长超过 15 秒的视频无法编辑」误标为 PAGE_ALERT_ERROR，
    // 说明该延长镜头其实已经渲染完成落地（才触发退出延续模式并显现该 >15s 横幅）！自动将其订正为 done 并推进到下一镜，防止重跑浪费点数！
    if (
      lastFailureRecord &&
      lastFailureRecord.errorCode === 'PAGE_ALERT_ERROR' &&
      lastFailureRecord.microStep === 'poll_render' &&
      /时长超过\\s*15\\s*秒|无法编辑.*剪辑|longer\\s+than\\s+15/i.test(lastFailureRecord.errorMessage || '') &&
      lastFailureRecord.itemUid
    ) {
      healedOver15sBannerLabel = lastFailureRecord.itemLabel || lastFailureRecord.itemUid;
      itemRunStates[lastFailureRecord.itemUid] = { status: 'done' };
      lastFailureRecord = null;
      const statsNow = getCheckpointStatsForQueue(queueMode);
      if (statsNow.firstPendingIdx >= 0) cursor = statsNow.firstPendingIdx;
      persistCheckpointLedger();
    }

    // v3.9 智能断点自愈：若上次在 v3.8 延长镜头（如第 #8 镜 [延长+10s]）因右侧历史提示词含英文 "extending" 误锁 isGenerating=true 触发了 300s 加时 RENDER_TIMEOUT，
    // 自动将该已出片落地的延长镜头订正为 done 并推进到下一镜（如第 #9 镜），防止重复扣点数！
    if (
      lastFailureRecord &&
      lastFailureRecord.errorCode === 'RENDER_TIMEOUT' &&
      lastFailureRecord.microStep === 'poll_render' &&
      lastFailureRecord.queueMode === 'shots' &&
      /等待\\s*300s/.test(lastFailureRecord.errorMessage || '') &&
      lastFailureRecord.itemUid
    ) {
      const failedShotIdx = typeof lastFailureRecord.cursor === 'number' ? lastFailureRecord.cursor : cursor;
      const failedShot = (project.shots || [])[failedShotIdx];
      if (failedShot && failedShot.flowAction === 'EXTEND_10S') {
        healedExtendTimeoutLabel = lastFailureRecord.itemLabel || lastFailureRecord.itemUid;
        itemRunStates[lastFailureRecord.itemUid] = { status: 'done' };
        lastFailureRecord = null;
        const statsNow = getCheckpointStatsForQueue(queueMode);
        if (statsNow.firstPendingIdx >= 0) cursor = statsNow.firstPendingIdx;
        persistCheckpointLedger();
      }
    }
  }
  refreshQueueDropdownLabels();
  renderUI();
  appendFlightLog('INFO', 'BOOT', \`Flow Studio 侧边栏 v\${SIDEPANEL_VER} 已就绪（断点记忆与自愈引擎已激活）\`, false);
  if (healedOver15sBannerLabel) {
    appendFlightLog('OK', 'HEAL', \`🎉 v3.9 智能订正：上次【\${healedOver15sBannerLabel}】在视频渲染完成瞬间显现了「时长超过15秒无法编辑」常驻提示，已自动标记为【✅已完成】并推进到下一镜（绝不重复扣点数）！\`);
  }
  if (healedExtendTimeoutLabel) {
    appendFlightLog('OK', 'HEAL', \`🎉 v3.9 智能订正：上次【\${healedExtendTimeoutLabel}】实际已完成延续出片（此前因右侧历史英文提示词含 "extending" 被误锁 300s 超时），已自动标记为【✅已完成】并推进至第 #\${cursor + 1} 镜（绝不重复扣点数）！\`);
  }
  await refreshControllableTabs(false);
});

function persistLearnedIngUrls() {
  const projKey = getProjectStorageKey();
  chrome.storage.local.get(['learnedIngUrlsMap'], (res) => {
    const all = res.learnedIngUrlsMap || {};
    all[projKey] = learnedIngredientUrls;
    chrome.storage.local.set({ learnedIngUrlsMap: all });
  });
}

function applyIncomingProjectLive(newProj, sourceTag) {
  if (!newProj || !Array.isArray(newProj.shots)) return;
  if (autoRunning) {
    appendFlightLog('WARN', 'HUB', '当前正在自动跑片中，新推送剧本已存入后台，停止当前任务后即可切换');
    return;
  }
  const isSameProj = project && project.projectId === newProj.projectId && (project.shots || []).length === (newProj.shots || []).length;
  project = newProj;
  if (!isSameProj) {
    learnedIngredientUrls = {};
    itemRunStates = {};
    lastFailureRecord = null;
    cursor = 0;
  }
  lastMountedIngKey = '';
  lastGeneratedVideoUrl = '';
  if (project.aspectRatio) {
    const selAsp = document.getElementById('sel-aspect');
    if (selAsp) selAsp.value = project.aspectRatio === '9:16' ? '9:16' : '16:9';
  }
  if (!isSameProj) {
    const hasIngs = Array.isArray(project.ingredients) && project.ingredients.length > 0;
    queueMode = hasIngs ? 'ingredients' : 'shots';
    const selQ = document.getElementById('sel-queue-type');
    if (selQ) selQ.value = queueMode;
  }
  refreshQueueDropdownLabels();
  renderUI();
  appendFlightLog('OK', 'GEMINI', '🎉 已实时接单装载来自 ' + sourceTag + ' 的新工程：《' + project.title + '》（共 ' + project.shots.length + ' 镜 · ' + (project.aspectRatio || '16:9') + '）！直接点下方「🚀 一键全链路」即可全自动开跑！');
}

const btnPopoutFlowWin = document.getElementById('btn-popout-flow-win');
if (btnPopoutFlowWin) {
  btnPopoutFlowWin.onclick = async () => {
    const tab = await getSelectedTab();
    if (!tab || !tab.id) {
      appendFlightLog('WARN', 'WIN', '请先在下拉框选中一个 Google Flow 标签页');
      return;
    }
    try {
      selectedTabId = tab.id;
      const createdWin = await chrome.windows.create({
        tabId: tab.id,
        type: 'normal',
        width: 1320,
        height: 940,
        focused: true
      });
      if (createdWin && createdWin.id && chrome.sidePanel && typeof chrome.sidePanel.open === 'function') {
        try {
          await chrome.sidePanel.open({ windowId: createdWin.id });
        } catch (_spErr) {}
      }
      await refreshControllableTabs(true);
      appendFlightLog('OK', 'WIN', '🪟 已将 Google Flow 移入独立挂机专窗并同步挂载侧边栏！只要该独立窗不点最小化（可被其他窗口挡在后面），您在主浏览器随便切换任何网页都 100% 零干扰！');
    } catch (e) {
      appendFlightLog('ERR', 'WIN', '弹出独立窗口失败：' + ((e && e.message) || '未知异常'));
    }
  };
}

const btnReportGemini = document.getElementById('btn-report-gemini');
if (btnReportGemini) {
  btnReportGemini.onclick = () => {
    const ingStats = getCheckpointStatsForQueue('ingredients');
    const shotStats = getCheckpointStatsForQueue('shots');
    const failInfo = lastFailureRecord
      ? ('- 最近卡点：[' + lastFailureRecord.errorCode + '] ' + lastFailureRecord.itemLabel + ' — ' + lastFailureRecord.errorMessage)
      : '- 运行状态：无报错异常';
    const summary = [
      '【Flow Studio v6.8 制片进度回传】',
      '- 当前工程：《' + project.title + '》（' + (project.aspectRatio || '16:9') + '）',
      '- 参考基准图进度：已完成 ' + ingStats.doneCount + '/' + ingStats.totalCount + ' 张',
      '- 分镜视频进度：已完成 ' + shotStats.doneCount + '/' + shotStats.totalCount + ' 镜' + (shotStats.failedCount ? ('（暂停 ' + shotStats.failedCount + ' 镜）') : ''),
      failInfo,
      '请根据以上进度帮我确认下一步或调整对应分镜提示词。'
    ].join('\\n');

    chrome.runtime.sendMessage({
      type: 'SEND_STATUS_TO_GEMINI_CHAT',
      reportText: summary,
      autoSend: false
    }, (res) => {
      if (res && res.ok) {
        appendFlightLog('OK', 'GEMINI', '💬 已将当前制片进度回填至 Gemini 聊天输入框并切至该标签页！');
      } else {
        navigator.clipboard.writeText(summary).catch(() => {});
        appendFlightLog('WARN', 'GEMINI', '已将进度简报复制到剪贴板，可直接粘贴给 Gemini 操盘手');
      }
    });
  };
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'EXTERNAL_PROJECT_PUSHED' && msg.project) {
    applyIncomingProjectLive(msg.project, 'Gemini 网页操盘手');
    return;
  }
  if (msg.type === 'PICK_COMPLETED') {
    activePickRole = null;
    const mapName = { input: '输入框', submit: '发送键(→)', plusBtn: '参考图[+]键', modeBtn: '模式胶囊' };
    elBindStatus.textContent = \`✅ 已绑定 [\${msg.host}] 的\${mapName[msg.role] || msg.role}（含图标指纹防偏移）！\`;
    elBindStatus.style.color = '#34D399';
    appendFlightLog('OK', 'PICK', \`已手动点选绑定 \${mapName[msg.role] || msg.role}\`, false);
    updateBindingBadgesForSelectedTab();
  }
  if (msg.type === 'PICK_CANCELLED') {
    activePickRole = null;
    elBindStatus.textContent = '已取消点选。';
    elBindStatus.style.color = '#94A3B8';
    updateBindingBadgesForSelectedTab();
  }
  if (msg.type === 'MACRO_STEP_RECORDED') {
    elBindStatus.textContent = \`🔴 已捕获第 \${msg.count} 步点击：\${msg.lastDesc}（操作完点下方红钮保存）\`;
    elBindStatus.style.color = '#FDA4AF';
  }
});

function getActiveQueue() {
  return queueMode === 'ingredients' ? (project.ingredients || []) : project.shots;
}

function formatIngNames(refs) {
  if (!Array.isArray(refs) || refs.length === 0) return '无参考图';
  return refs.map((id) => {
    const found = (project.ingredients || []).find((i) => i.id === id);
    const hasFingerprint = learnedIngredientUrls[id] ? '✓' : '';
    return found ? \`@\${id}\${hasFingerprint}(\${found.name.split(' ')[0].slice(0, 7)})\` : \`@\${id}\`;
  }).join(' + ');
}

function buildItemStatusBadgeHtml(mode, item, idx) {
  const uid = getItemUid(mode, item, idx);
  const st = itemRunStates[uid];
  if (st) {
    if (st.status === 'done') {
      const isSuspectFast =
        mode === 'shots' &&
        item &&
        item.flowAction !== 'EXTEND_10S' &&
        typeof st.durationSec === 'number' &&
        st.durationSec >= 1 &&
        st.durationSec <= 19 &&
        !st.assetUrl;
      const dur = st.durationSec ? \` \${st.durationSec}s\` : '';
      if (isSuspectFast) {
        return \`<span class="st-pill fail" data-toggle-uid="\${uid}" title="耗时仅 \${st.durationSec}s（疑似风控退费灰卡假完成），点击即可重设为【待补跑】！">⚠️\${st.durationSec}s疑似漏镜(点此重排)</span>\`;
      }
      return \`<span class="st-pill done" data-toggle-uid="\${uid}" title="点击可将此条切换回【待补跑】状态">✅完成\${dur}</span>\`;
    }
    if (st.status === 'running') {
      return \`<span class="st-pill run">⏳执行中\${st.retries ? ' (重试#' + st.retries + ')' : ''}</span>\`;
    }
    if (st.status === 'failed') {
      const shortCode = (st.errorCode || '异常').replace('EXTEND_BTN_NOT_FOUND', '缺延长键').replace('MODE_MISMATCH', '模式不符').replace('SUBMIT_DISABLED', '发送灰态').replace('RENDER_TIMEOUT', '等待超时');
      return \`<span class="st-pill fail" title="\${(st.errorMsg || '').replace(/"/g, '&quot;')}">❌\${shortCode}</span>\`;
    }
    if (st.status === 'skipped') {
      return \`<span class="st-pill skip">⏭已跳过</span>\`;
    }
  }
  if (mode === 'ingredients' && learnedIngredientUrls[item.id]) {
    return '<span class="st-pill done">✓已记指纹</span>';
  }
  return '';
}

function renderUI() {
  const list = getActiveQueue();
  // 严禁在 renderUI 内修改 cursor，防止队尾最后一条完成后 cursor++ 被钳制回末条！
  const displayIdx = list.length ? Math.max(0, Math.min(cursor, list.length - 1)) : 0;
  const learnedCount = Object.keys(learnedIngredientUrls).length;
  const stats = getCheckpointStatsForQueue(queueMode);

  elTitle.textContent = \`\${project.title}（\${project.shots.length}镜 · 已记\${learnedCount}/\${(project.ingredients || []).length}张参考图指纹）\`;
  elCounter.textContent = \`#\${list.length ? displayIdx + 1 : 0}/\${list.length} (已成 \${stats.doneCount})\`;
  const pct = list.length ? Math.round((Math.max(stats.doneCount, autoRunning ? displayIdx : stats.doneCount) / list.length) * 100) : 0;
  elBar.style.width = \`\${Math.min(100, Math.max(pct, list.length ? Math.round(((displayIdx + 1) / list.length) * 100) : 0))}%\`;

  elList.innerHTML = '';
  list.forEach((item, idx) => {
    const uid = getItemUid(queueMode, item, idx);
    const st = itemRunStates[uid] && itemRunStates[uid].status;
    const row = document.createElement('div');
    let cls = 'shot-item' + (idx === displayIdx ? ' active' : '');
    if (st === 'done' || (queueMode === 'ingredients' && learnedIngredientUrls[item.id])) cls += ' st-done';
    else if (st === 'failed') cls += ' st-failed';
    else if (st === 'skipped') cls += ' st-skipped';
    row.className = cls;

    const statusBadge = buildItemStatusBadgeHtml(queueMode, item, idx);
    if (queueMode === 'ingredients') {
      const fallbackTag = statusBadge || '<span class="tag-new">待生图</span>';
      row.innerHTML = \`<div class="shot-top"><span>@\${item.id} \${item.name}</span>\${fallbackTag}</div>\`;
    } else {
      const isExt = item.flowAction === 'EXTEND_10S';
      const ingText = formatIngNames(item.ingredientRefs);
      const actionTag = \`<span class="\${isExt ? 'tag-ext' : 'tag-new'}">\${isExt ? '+' + item.durationSec + 's延长' : item.durationSec + 's新建'}</span>\`;
      row.innerHTML = \`
        <div class="shot-top">
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:175px;">#\${item.globalIndex} [第\${item.actIndex}幕] \${item.actTitle}</span>
          \${actionTag}
        </div>
        <div class="ing-tags"><span>图: \${ingText}</span>\${statusBadge}</div>
      \`;
    }
    row.onclick = (ev) => {
      if (autoRunning) return;
      const pill = ev && ev.target && ev.target.closest && ev.target.closest('[data-toggle-uid]');
      if (pill) {
        ev.stopPropagation();
        if (itemRunStates[uid] && itemRunStates[uid].status === 'done') {
          delete itemRunStates[uid];
          appendFlightLog('INFO', 'CKPT', \`🔄 已将 #\${idx + 1} 重设为【待补跑】（点「▶️ 从断点续跑」将仅补生未完成分镜，自动保留其余已完成项）\`, false);
        } else {
          itemRunStates[uid] = { status: 'done', durationSec: 0, retries: 0 };
        }
        const stNow = getCheckpointStatsForQueue(queueMode);
        cursor = stNow.firstPendingIdx >= 0 ? stNow.firstPendingIdx : idx;
        persistCheckpointLedger();
        renderUI();
        return;
      }
      cursor = idx;
      renderUI();
    };
    elList.appendChild(row);
  });

  if (!autoRunning && btnFullPipeline) btnFullPipeline.textContent = formatIdleFullPipelineLabel();
  refreshCheckpointBannerUI();
}

async function startPick(role) {
  const tab = await getSelectedTab();
  if (!tab || !tab.id) return;

  if (activePickRole === role) {
    activePickRole = null;
    await sendTabMsgReliable(tab.id, { type: 'CANCEL_PICK' });
    await updateBindingBadgesForSelectedTab();
    return;
  }

  const ready = await ensureContentAgentReady(tab.id);
  if (!ready) return;

  activeRecordingMacro = null;
  activePickRole = role;
  await updateBindingBadgesForSelectedTab();

  const mapName = {
    input: '提示词输入框',
    submit: '最右侧发送键(→)',
    plusBtn: '输入框左侧参考图 [+] 键',
    modeBtn: '右下角模式胶囊'
  };
  elBindStatus.textContent = \`🎯 请在网页左键点一下【\${mapName[role]}】...\`;
  elBindStatus.style.color = '#FBBF24';

  await sendTabMsgReliable(tab.id, { type: 'START_PICK', role });
}

btnPickInput.onclick = () => startPick('input');
btnPickSubmit.onclick = () => startPick('submit');
btnPickPlus.onclick = () => startPick('plusBtn');
btnPickMode.onclick = () => startPick('modeBtn');

document.getElementById('btn-clear-ing-fp').onclick = () => {
  learnedIngredientUrls = {};
  lastMountedIngKey = '';
  Object.keys(itemRunStates).forEach((k) => {
    if (k.startsWith('ing_')) delete itemRunStates[k];
  });
  persistLearnedIngUrls();
  persistCheckpointLedger();
  renderUI();
  elBindStatus.textContent = '✅ 已清空参考图指纹与生图进度，下次运行将从第 1 张参考图重新生成。';
  elBindStatus.style.color = '#38BDF8';
  appendFlightLog('INFO', 'ING', '已清空参考图 URL 指纹记忆');
};

document.getElementById('btn-reset-bind').onclick = async () => {
  const tab = await getSelectedTab();
  learnedIngredientUrls = {};
  lastMountedIngKey = '';
  itemRunStates = {};
  lastFailureRecord = null;
  persistLearnedIngUrls();
  persistCheckpointLedger();
  renderUI();
  if (!tab || !tab.url) return;
  const host = new URL(tab.url).hostname;
  chrome.storage.local.get(['siteBindingsV2'], (res) => {
    const map = res.siteBindingsV2 || {};
    delete map[host];
    chrome.storage.local.set({ siteBindingsV2: map }, () => {
      elBindStatus.textContent = \`已重置 [\${host}] 绑定、进度与旧参考图指纹（已启用 v3.9 原生直连选择器）。\`;
      elBindStatus.style.color = '#34D399';
      updateBindingBadgesForSelectedTab();
    });
  });
};

// 零消耗必测自检：测试 CDP 真实打字并验证最右侧发送键是否亮起
document.getElementById('btn-test-fill').onclick = async () => {
  const tab = await getSelectedTab();
  if (!tab || !tab.id || !tab.url) return;
  const ready = await ensureContentAgentReady(tab.id);
  if (!ready) return;

  const host = new URL(tab.url).hostname;
  const bindings = await getBindingsForHost(host);
  appendFlightLog('INFO', 'TEST', '正在执行零消耗 CDP 硬件真键鼠输入与发送键点亮自检...');
  setMicroStepVisual('fill_prompt', 'active');

  const resp = await sendTabMsgReliable(tab.id, {
    type: 'TEST_FILL',
    bindings,
    useCdp: isCdpEnabled(),
    sampleText: 'Flow Studio v3.9 硬件真实输入自检（零消耗 · 右侧发送箭头已橙框点亮）'
  });
  detachCdpCleanly(tab.id);

  if (!resp || !resp.ok) {
    setMicroStepVisual('fill_prompt', 'error');
    appendFlightLog('ERR', 'TEST', (resp && resp.error) || '自检未找到输入框，请先点选绑定输入框');
    return;
  }

  updateTelemetryHUD({
    cdpAvailable: resp.cdpAvailable,
    cdpReason: resp.cdpReason,
    detectedMode: resp.detectedMode
  });

  const cdpBadge = resp.cdpAvailable
    ? '⚡CDP硬件真键鼠已生效'
    : (resp.cdpReason === 'devtools_open' ? '⚠️网页开着F12占用了CDP（关掉F12更稳）' : 'MAIN主世界模式');
  if (resp.submitEnabled) {
    setMicroStepVisual('fill_prompt', 'done');
    appendFlightLog('OK', 'TEST', \`✅ 自检完美通过！[\${cdpBadge}] 当前识别模式: \${resp.detectedMode.mode} | \${resp.submitDesc}\`);
  } else {
    setMicroStepVisual('submit_verify', 'error');
    appendFlightLog('WARN', 'TEST', \`⚠️ 文字已填入但发送键未亮起 [\${cdpBadge}]：\${resp.submitDesc}（可点上方📦复制黑匣子诊断包）\`);
  }
};

document.getElementById('sel-queue-type').onchange = (e) => {
  queueMode = e.target.value;
  cursor = 0;
  renderUI();
};

document.getElementById('sel-lang').onchange = (e) => { langMode = e.target.value; renderUI(); };

document.getElementById('btn-toggle-import').onclick = () => {
  const box = document.getElementById('import-box');
  box.style.display = box.style.display === 'none' ? 'flex' : 'none';
};

document.getElementById('btn-save-json').onclick = () => {
  try {
    const raw = document.getElementById('ta-json').value.trim().replace(/^\`\`\`(?:json)?/i, '').replace(/\`\`\`$/i, '');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.shots)) throw new Error('缺少 shots 数组');
    const rpAspect = String((parsed.renderPlan && parsed.renderPlan.aspectRatioId) || parsed.aspectRatio || '');
    const firstShotPrompt = String((parsed.shots[0] && (parsed.shots[0].flowPromptEn || parsed.shots[0].promptEn)) || '');
    const firstIngPrompt = String((parsed.ingredients && parsed.ingredients[0] && (parsed.ingredients[0].imagePromptEn || parsed.ingredients[0].promptEn)) || '');
    const isPortrait916 =
      rpAspect.includes('9-16') || rpAspect.includes('9:16') ||
      firstShotPrompt.includes('9:16') || firstIngPrompt.includes('9:16');
    project = {
      projectId: parsed.projectId || parsed.title || 'custom-proj',
      title: parsed.title || '导入工程',
      topic: parsed.topic || parsed.title || '',
      synopsis: parsed.synopsis || '',
      aspectRatio: isPortrait916 ? '9:16' : '16:9',
      totalDurationSec: parsed.totalDurationSec || 60,
      expectedAudioAssets: parsed.expectedAudioAssets || undefined,
      voicePlan: parsed.voicePlan || undefined,
      bgmPlan: parsed.bgmPlan || undefined,
      renderPlan: parsed.renderPlan || undefined,
      ingredients: (parsed.ingredients || []).map((i, idx) => ({
        id: i.id,
        orderIndex: idx,
        name: i.name,
        role: i.role || '参考基准',
        imagePromptEn: i.imagePromptEn || i.promptEn || '',
        notesZh: i.notesZh || i.promptZh || i.name || '',
        promptEn: i.imagePromptEn || i.promptEn || '',
        promptZh: i.notesZh || i.name || ''
      })),
      shots: parsed.shots.map((s, idx) => ({
        id: s.id || ('shot-' + (idx + 1)),
        globalIndex: idx + 1,
        actIndex: s.actIndex || 1,
        shotIndexInAct: s.shotIndexInAct || 1,
        flowAction: s.flowAction || 'NEW_15S',
        durationSec: s.durationSec || 10,
        actTitle: s.actTitle || '',
        visualSummaryZh: s.visualSummaryZh || s.promptZh || '',
        flowPromptEn: (s.flowPromptEn || s.promptEn || '').replace(/@ING_\\d+\\s*,?\\s*/gi, ''),
        promptEn: (s.flowPromptEn || s.promptEn || '').replace(/@ING_\\d+\\s*,?\\s*/gi, ''),
        promptZh: s.visualSummaryZh || s.promptZh || '',
        narrationZh: s.narrationZh || '',
        cameraMovement: s.cameraMovement || '平稳推进',
        shotScale: s.shotScale,
        rhythmGear: s.rhythmGear,
        transitionToNext: s.transitionToNext,
        ingredientRefs: (s.ingredientRefs || []).slice(0, 3)
      }))
    };
    // v7.4.3 侧边栏导入 JSON 时同步推送至本地 Win11 Flow Studio 工作台 (127.0.0.1:3000)，免去两边重复粘贴且确保分镜 ID 与音轨配置 100% 一致！
    fetch('http://127.0.0.1:3000/api/hub/push-blueprint', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawJson: raw, source: 'sidepanel-import', autoSynthesizeVoice: false })
    }).catch(() => {});
    learnedIngredientUrls = {};
    itemRunStates = {};
    lastFailureRecord = null;
    chrome.storage.local.set({ savedProject: project });
    cursor = 0;
    lastMountedIngKey = '';
    lastGeneratedVideoUrl = '';
    persistLearnedIngUrls();
    persistCheckpointLedger();
    const selAsp = document.getElementById('sel-aspect');
    if (selAsp) selAsp.value = project.aspectRatio === '9:16' ? '9:16' : '16:9';
    queueMode = (project.ingredients && project.ingredients.length > 0) ? 'ingredients' : 'shots';
    const selQueue = document.getElementById('sel-queue-type');
    if (selQueue) selQueue.value = queueMode;
    document.getElementById('import-box').style.display = 'none';
    refreshQueueDropdownLabels();
    appendFlightLog('OK', 'PROJ', \`✅ 已载入新剧本工程：《\${project.title}》（已自动同步画幅 \${project.aspectRatio} · \${project.ingredients.length} 张参考图 + \${project.shots.length} 镜视频）\`);
    renderUI();
  } catch (err) {
    appendFlightLog('ERR', 'PROJ', 'JSON 格式有误：' + err.message);
  }
};

function waitForUserResumeConfirmation(messageHtml) {
  elPauseMsg.innerHTML = messageHtml;
  elPauseBanner.style.display = 'flex';
  return new Promise((resolve) => {
    resumeResolver = resolve;
  });
}

btnResumeStep.onclick = async () => {
  elPauseBanner.style.display = 'none';
  const tab = await getSelectedTab();
  if (tab && tab.id) {
    const host = new URL(tab.url).hostname;
    const bindings = await getBindingsForHost(host);
    await sendTabMsgReliable(tab.id, { type: 'FORCE_CLOSE_OVERLAYS', bindings, useCdp: isCdpEnabled() });
  }
  if (resumeResolver) {
    const r = resumeResolver;
    resumeResolver = null;
    r(true);
  }
};

// ============================================================================
// v3.3 四向交互式错误自愈恢复控制台 + 迟到出片后台无感自愈侦测器
// (当 Veo 15秒长视频偶发慢于超时阈值晚几秒落地时，后台自动侦测到新视频并0人工干预自动续接下一镜！)
// ============================================================================
let lateArrivalHealTimer = null;

function stopLateArrivalHealWatcher() {
  if (lateArrivalHealTimer) {
    clearInterval(lateArrivalHealTimer);
    lateArrivalHealTimer = null;
  }
}

function detectHasNewMediaLanded(state, itemMode, item, beforeSnap) {
  if (!state) return { landed: false, assetUrl: '' };
  const beforeVideos = new Set((beforeSnap && beforeSnap.videoUrls) || []);
  const beforeImages = new Set((beforeSnap && beforeSnap.imageUrls) || []);
  if (itemMode === 'ingredients') {
    const newIdx = (state.imageUrls || []).findIndex((u) => !beforeImages.has(u));
    const beforeImgCount = typeof (beforeSnap && beforeSnap.imageCount) === 'number' ? beforeSnap.imageCount : beforeImages.size;
    if (newIdx >= 0 || (state.imageCount || 0) > beforeImgCount) {
      const chosen =
        newIdx >= 0
          ? ((state.rawImageUrls && state.rawImageUrls[newIdx]) || state.imageUrls[newIdx])
          : ((state.rawImageUrls && state.rawImageUrls[0]) || '');
      return { landed: true, assetUrl: chosen || '' };
    }
    return { landed: false, assetUrl: '' };
  } else {
    const beforeVidCount = typeof (beforeSnap && beforeSnap.videoCount) === 'number' ? beforeSnap.videoCount : beforeVideos.size;
    const beforeMaxDur = (beforeSnap && beforeSnap.maxVideoDurationSec) || 0;
    const beforeTimelineThumbs = new Set((beforeSnap && beforeSnap.timelineThumbUrls) || []);
    const isExtendShot = Boolean(item && item.flowAction === 'EXTEND_10S');

    // v3.9 铁律与双重真相门禁：
    // 1) 只要时间轴剪刀按钮仍显示「正在扩展片段，无法拆分」(state.isExtendingClip)，说明云端仍在合成上一段，绝不提前放行！
    if (isExtendShot && state.inVideoDetailEditor && state.isExtendingClip) {
      return { landed: false, assetUrl: '' };
    }

    // 2) 判断视频详情时间轴是否已彻底结束延续模式并回到空闲编辑态（退出了「接下来呢？」续接框、无扩展锁、末尾「+ 添加片段」已就位）：
    const detailExtendSettledIdle = Boolean(
      isExtendShot &&
      state.inVideoDetailEditor &&
      !state.isExtendingClip &&
      !state.isInExtendComposer &&
      state.hasTimelineAddClipBtn !== false
    );

    const newVidIdx = (state.videoUrls || []).findIndex((u) => !beforeVideos.has(u));
    const newVidUrl = newVidIdx >= 0 ? state.videoUrls[newVidIdx] : '';
    const countIncreased = (state.videoCount || 0) > beforeVidCount;
    // 兼容 Google Flow Omni Extend 默认 +4 秒 (15s->19s->23s) 以及 +8s/+10s 延长：真实 HTML5 <video>.duration 增长 >= 2.0s 即确认云端合成视频已加载进播放器！
    const durationExtended = Boolean(
      isExtendShot &&
      (state.maxVideoDurationSec || 0) >= beforeMaxDur + 2.0
    );
    const beforeTimelineSec = (beforeSnap && beforeSnap.timelineTotalSec) || 0;
    const timelineExtended = Boolean(
      isExtendShot &&
      !state.isGenerating &&
      beforeTimelineSec > 0 &&
      (state.timelineTotalSec || 0) >= beforeTimelineSec + 2.0
    );
    const newTimelineThumb = Boolean(
      isExtendShot &&
      state.inVideoDetailEditor &&
      !state.isGenerating &&
      beforeTimelineThumbs.size > 0 &&
      Array.isArray(state.timelineThumbUrls) &&
      state.timelineThumbUrls.some((u) => !beforeTimelineThumbs.has(u))
    );

    if (isExtendShot && state.inVideoDetailEditor) {
      // 当详情播放器已知上一镜真实 <video>.duration (>0) 时：
      // 一旦真实 <video>.duration 已增长 >= 2.0s（如 15s -> 19s 或 19s -> 27s）且页面已解除扩展锁回到空闲时间轴（detailExtendSettledIdle 或 !state.isGenerating），
      // 立即 100% 确认延续出片完成，绝不被任何无关动画或卡片文案阻断！
      if (beforeMaxDur > 0) {
        if ((durationExtended || newVidUrl) && (!state.isGenerating || detailExtendSettledIdle)) {
          return { landed: true, assetUrl: newVidUrl || ((state.videoUrls && state.videoUrls[0]) || '') };
        }
        return { landed: false, assetUrl: '' };
      }
      if (!state.isGenerating && (newVidUrl || durationExtended || timelineExtended || newTimelineThumb) && state.hasTimelineAddClipBtn !== false) {
        return { landed: true, assetUrl: newVidUrl || ((state.videoUrls && state.videoUrls[0]) || '') };
      }
      return { landed: false, assetUrl: '' };
    }

    // 主画布新建 15s 首镜 (NEW_15S) 防旧卡懒加载误触：若主画布某张上一幕已延长 (>16.5s，如 19s/23s/27s) 的旧视频卡恰好在鼠标掠过时懒加载出 <video>，绝不能当成刚新建的 15s 首镜！
    const isLegacyOver16sMountOnNew15s = Boolean(
      !isExtendShot &&
      !state.inVideoDetailEditor &&
      newVidUrl &&
      /#d=(\\d+(?:\\.\\d+)?)/.test(newVidUrl) &&
      parseFloat(newVidUrl.match(/#d=(\\d+(?:\\.\\d+)?)/)[1]) > 16.5
    );

    if ((newVidUrl && !isLegacyOver16sMountOnNew15s) || (countIncreased && !isLegacyOver16sMountOnNew15s) || durationExtended || timelineExtended || newTimelineThumb) {
      return { landed: true, assetUrl: newVidUrl || ((state.videoUrls && state.videoUrls[0]) || '') };
    }
    // v6.4 主画布 NEW_15S 懒加载静态海报视频卡完成识别（必须与全 DOM 基线 allDomImageUrls 比对且无新增内联失败卡，杜绝网格下移 20px 把旧卡片误判为新视频！）
    const beforeFailedGenCards = (beforeSnap && beforeSnap.failedGenCardCount) || 0;
    if ((state.failedGenCardCount || 0) > beforeFailedGenCards) {
      return { landed: false, assetUrl: '' };
    }
    const isMainCanvasNewVideoShot = !state.inVideoDetailEditor && !isExtendShot;
    const notInImageGenMode = !state.detectedMode || state.detectedMode.mode !== 'image';
    if (isMainCanvasNewVideoShot && notInImageGenMode && !state.isGenerating && !state.hasPendingPlaceholderCard) {
      const beforeAllDomSet = new Set(
        (beforeSnap && Array.isArray(beforeSnap.allDomImageUrls) && beforeSnap.allDomImageUrls.length > 0)
          ? beforeSnap.allDomImageUrls
          : ((beforeSnap && beforeSnap.imageUrls) || [])
      );
      const currPool = (Array.isArray(state.allDomImageUrls) && state.allDomImageUrls.length > 0)
        ? state.allDomImageUrls
        : (state.imageUrls || []);
      const currRawPool = (Array.isArray(state.allDomRawImageUrls) && state.allDomRawImageUrls.length > 0)
        ? state.allDomRawImageUrls
        : (state.rawImageUrls || []);
      const newPosterIdx = currPool.findIndex((u) => !beforeAllDomSet.has(u));
      if (newPosterIdx >= 0) {
        const posterUrl = currRawPool[newPosterIdx] || currPool[newPosterIdx] || '';
        return { landed: true, assetUrl: posterUrl, posterOnly: true };
      }
    }
    return { landed: false, assetUrl: '' };
  }
}

function promptErrorRecoveryAction(failureInfo) {
  // failureInfo: { itemUid, itemLabel, microStep, errorCode, errorMessage, tabId, bindings, itemMode, item, beforeSnap }
  stopLateArrivalHealWatcher();
  const code = failureInfo.errorCode || 'UNKNOWN_STEP_ERROR';
  const recipe = ERROR_RECOVERY_RECIPES[code] || '请在网页检查当前弹窗或模式状态后点「↻ 修复后原地重试」，或点「📦 复制此刻黑匣子故障包」诊断。';

  lastFailureRecord = {
    occurredAt: new Date().toISOString(),
    queueMode,
    cursor,
    itemUid: failureInfo.itemUid,
    itemLabel: failureInfo.itemLabel,
    microStep: failureInfo.microStep || 'submit_verify',
    errorCode: code,
    errorMessage: failureInfo.errorMessage || '执行未通过强校验',
    fixSuggestion: recipe
  };
  persistCheckpointLedger();

  setMicroStepVisual(failureInfo.microStep || 'submit_verify', 'error');
  appendFlightLog('ERR', code, \`[\${failureInfo.itemLabel}] \${failureInfo.errorMessage}\`);

  // 出错时自动展开黑匣子日志方便用户一眼看到前因后果
  if (!logsExpanded) {
    logsExpanded = true;
    elFlightList.style.display = 'flex';
    btnToggleLogs.textContent = '收起 ▲';
    renderFlightLogsUI();
  }

  elErrTitle.textContent = \`🛑 \${failureInfo.itemLabel} 被安全拦截\`;
  elErrCode.textContent = code;
  elErrDesc.textContent = failureInfo.errorMessage || '未通过安全校验';
  elErrTip.textContent = '💡 恢复指南：' + recipe;
  if (btnErrAlreadyInExtend) {
    btnErrAlreadyInExtend.style.display = code === 'EXTEND_BTN_NOT_FOUND' ? 'block' : 'none';
  }
  elErrBanner.style.display = 'flex';

  // v3.3 核心自愈：若因 RENDER_TIMEOUT 暂停，后台每 3 秒静默巡检画布；一旦迟到的云端视频/图片渲染落地，立即全自动自愈续接下一镜！
  if (code === 'RENDER_TIMEOUT' && failureInfo.tabId && failureInfo.beforeSnap) {
    let lateStableTicks = 0;
    lateArrivalHealTimer = setInterval(async () => {
      if (!autoRunning || !recoveryResolver) {
        stopLateArrivalHealWatcher();
        return;
      }
      const state = await sendTabMsg(failureInfo.tabId, {
        type: 'QUERY_MEDIA_STATE',
        bindings: failureInfo.bindings || {}
      });
      if (!state) return;
      updateTelemetryHUD({
        detectedMode: state.detectedMode,
        inVideoDetailEditor: Boolean(state.inVideoDetailEditor),
        timelineTotalSec: state.timelineTotalSec,
        imageCount: state.imageCount,
        videoCount: state.videoCount,
        isGenerating: state.isGenerating
      });
      const check = detectHasNewMediaLanded(state, failureInfo.itemMode, failureInfo.item, failureInfo.beforeSnap);
      if (check.landed) {
        lateStableTicks++;
        if (!state.isGenerating || lateStableTicks >= 2) {
          stopLateArrivalHealWatcher();
          if (failureInfo.itemMode === 'shots' && check.assetUrl) {
            lastGeneratedVideoUrl = check.assetUrl;
          } else if (failureInfo.itemMode === 'ingredients' && check.assetUrl && failureInfo.item && failureInfo.item.id) {
            learnedIngredientUrls[failureInfo.item.id] = check.assetUrl;
            persistLearnedIngUrls();
          }
          appendFlightLog(
            'OK',
            'AUTO_HEAL',
            \`🎉 检测到 [\${failureInfo.itemLabel}] 云端迟到媒体已成功落地！已自动解除超时拦截并无缝推进下一镜！\`
          );
          resolveRecoveryBanner('auto_late_done');
        }
      } else {
        lateStableTicks = 0;
      }
    }, 3000);
  }

  return new Promise((resolve) => {
    recoveryResolver = resolve;
  });
}

function resolveRecoveryBanner(action) {
  stopLateArrivalHealWatcher();
  elErrBanner.style.display = 'none';
  if (recoveryResolver) {
    const r = recoveryResolver;
    recoveryResolver = null;
    r(action); // 'retry' | 'retry_skip_extend_click' | 'manual_done' | 'auto_late_done' | 'skip' | 'abort'
  }
}

if (btnErrAlreadyInExtend) {
  btnErrAlreadyInExtend.onclick = () => {
    appendFlightLog('OK', 'RECOVER', '用户确认已在网页点开「延长」：跳过找延长键，直接填词并发送本镜！');
    resolveRecoveryBanner('retry_skip_extend_click');
  };
}

document.getElementById('btn-err-retry').onclick = async () => {
  const tab = await getSelectedTab();
  const isExtendFailure = lastFailureRecord && lastFailureRecord.errorCode === 'EXTEND_BTN_NOT_FOUND';
  if (tab && tab.id && tab.url && !isExtendFailure) {
    const host = new URL(tab.url).hostname;
    const bindings = await getBindingsForHost(host);
    await sendTabMsgReliable(tab.id, { type: 'FORCE_CLOSE_OVERLAYS', bindings, useCdp: isCdpEnabled() });
  }
  appendFlightLog('INFO', 'RECOVER', '用户选择：↻ 修复后原地重试当前条');
  resolveRecoveryBanner('retry');
};

document.getElementById('btn-err-manual-done').onclick = () => {
  appendFlightLog('OK', 'RECOVER', '用户选择：✔ 已在网页手动生成，记为完成并推进下一条');
  resolveRecoveryBanner('manual_done');
};

document.getElementById('btn-err-skip').onclick = () => {
  appendFlightLog('WARN', 'RECOVER', '用户选择：⏭ 跳过本条并继续后续队列');
  resolveRecoveryBanner('skip');
};

document.getElementById('btn-err-copy-blackbox').onclick = () => {
  exportBlackBoxDiagnosticBundle();
};

// 当用户点击「✔ 我已手动生成→跑下一条」或触发「迟到出片自动自愈」时，主动同步网页最新媒体资产指纹，保障后续延长与挂图不断链
async function syncLatestMediaAfterManualDone(tabId, bindings, itemMode, item, beforeSnap) {
  const state = await sendTabMsgReliable(tabId, { type: 'QUERY_MEDIA_STATE', bindings });
  if (!state) return;
  updateTelemetryHUD({
    detectedMode: state.detectedMode,
    inVideoDetailEditor: Boolean(state.inVideoDetailEditor),
    timelineTotalSec: state.timelineTotalSec,
    imageCount: state.imageCount,
    videoCount: state.videoCount,
    isGenerating: state.isGenerating
  });
  const check = detectHasNewMediaLanded(state, itemMode, item, beforeSnap);
  if (itemMode === 'ingredients') {
    const chosenUrl =
      check.assetUrl ||
      ((state.rawImageUrls && state.rawImageUrls[0]) || (state.imageUrls && state.imageUrls[0]) || '');
    if (chosenUrl && item && item.id) {
      learnedIngredientUrls[item.id] = chosenUrl;
      persistLearnedIngUrls();
      appendFlightLog('OK', 'ING', \`已为 @\${item.id} 同步最新图片 URL 指纹\`, false);
    }
  } else {
    const newVid = check.assetUrl || (state.videoUrls && state.videoUrls[0]) || '';
    if (newVid) {
      lastGeneratedVideoUrl = newVid;
    }
  }
}

// ============================================================================
// v3.2 单条分镜/参考图执行与云端轮询（带微步状态机 + 自动自愈重试）
// ============================================================================
async function executeSingleItem(tab, bindings, macros, itemMode, item, idx, stepOptions = {}) {
  const extendMode = document.getElementById('sel-extend-mode').value;
  const ingMode = document.getElementById('sel-ing-mode').value;
  const useCdp = isCdpEnabled();
  const skipExtendClick = Boolean(stepOptions.skipExtendClick);
  const label = getItemHumanLabel(itemMode, item, idx);

  const isShotMode = itemMode === 'shots';
  const expectedMediaType = isShotMode ? 'video' : 'image';
  const rawIsExtend = isShotMode && item.flowAction === 'EXTEND_10S';
  const effectiveIsExtend = rawIsExtend && extendMode !== 'force_independent';
  const exitDetailOnNewAct = isShotMode && !rawIsExtend && idx > 0 && extendMode !== 'force_independent';

  try {
    const freshTab = await chrome.tabs.get(tab.id);
    if (freshTab && !freshTab.active) {
      await chrome.tabs.update(tab.id, { active: true });
      await new Promise((r) => setTimeout(r, 280));
    }
  } catch (_e) {}

  setMicroStepVisual('mode_gate', 'active');
  appendFlightLog('INFO', 'STEP1', \`开始处理 \${label}（核验模式与上下文）...\`);

  if (rawIsExtend && extendMode === 'pause_before_extend' && !skipExtendClick) {
    setMicroStepVisual('prep_context', 'active');
    const goOn = await waitForUserResumeConfirmation(
      \`⏸ <b>第 #\${item.globalIndex} 镜需延长 (+\${item.durationSec}s)</b>：<br/>请在网页点开刚生成的视频并点击<b>「延长/Extend」</b>后点下方继续：\`
    );
    if (!goOn) return { ok: false, cancelled: true };
  }

  const refs = isShotMode ? (item.ingredientRefs || []).slice(0, 3) : [];
  const ingKey = refs.join(',');
  // v3.4 延长上下文保护：EXTEND_10S 默认继承上一镜尾帧画面主体，除非本延长镜新增了上一镜没有的新主体 ID，否则绝不额外重开 [+] 素材抽屉干扰延长胶囊！
  let prevShotIngSet = new Set();
  if (rawIsExtend && idx > 0 && project.shots && project.shots[idx - 1]) {
    ((project.shots[idx - 1].ingredientRefs) || []).forEach((r) => prevShotIngSet.add(r));
  }
  const hasBrandNewIngInExtend = rawIsExtend && refs.some((r) => !prevShotIngSet.has(r));
  const ingNeedMount = isShotMode && refs.length > 0 && (rawIsExtend ? hasBrandNewIngInExtend : true);

  if (ingNeedMount && ingMode === 'smart_pause_on_change') {
    setMicroStepVisual('prep_context', 'active');
    if (exitDetailOnNewAct) {
      await sendTabMsgReliable(tab.id, { type: 'RUN_STEP', promptText: '', isExtend: false, exitDetailOnNewAct: true, expectedMediaType, aspectRatio: (document.getElementById('sel-aspect') && document.getElementById('sel-aspect').value) || '16:9', bindings, useCdp });
    }
    await sendTabMsgReliable(tab.id, { type: 'OPEN_PLUS_DRAWER', bindings, useCdp });
    const humanNames = formatIngNames(refs);
    const goOn = await waitForUserResumeConfirmation(
      \`🎨 <b>第 \${item.actIndex} 幕（#\${item.globalIndex}）请勾选 \${refs.length} 张参考图</b>：<br/><span style="color:#38BDF8;font-weight:700;">\${humanNames}</span><br/>选好直接点继续（插件自动关窗并核验提交！）\`
    );
    if (!goOn) return { ok: false, cancelled: true };
    lastMountedIngKey = ingKey;
  }

  const targetIngredients = refs.map((id) => {
    const foundIdx = (project.ingredients || []).findIndex((ing) => ing.id === id);
    return {
      id,
      orderIndex: foundIdx >= 0 ? foundIdx : 0,
      learnedUrl: learnedIngredientUrls[id] || ''
    };
  });

  const autoPickIngredients = ingNeedMount && ingMode === 'auto_pick_fingerprint' && targetIngredients.length > 0;
  const promptText = langMode === 'zh' ? (item.promptZh || item.promptEn) : (item.promptEn || item.promptZh);
  const aspectRatio = (document.getElementById('sel-aspect') && document.getElementById('sel-aspect').value) || '16:9';
  const targetDurationSec = Number(item && item.durationSec) || 10;

  setMicroStepVisual(effectiveIsExtend || autoPickIngredients ? 'prep_context' : 'fill_prompt', 'active');

  const knownIngredientUrls = Object.values(learnedIngredientUrls || {}).filter(Boolean);
  const recordedModeMacro = expectedMediaType === 'image'
    ? ((macros && macros.switchToImage) || null)
    : ((macros && macros.switchToVideo) || null);

  let resp = await sendTabMsgReliable(tab.id, {
    type: 'RUN_STEP',
    promptText,
    expectedMediaType,
    aspectRatio,
    targetDurationSec,
    isExtend: effectiveIsExtend,
    skipExtendClick: skipExtendClick || (rawIsExtend && extendMode === 'pause_before_extend'),
    extendMode,
    extendMacro: macros.clickExtend || null,
    recordedModeMacro,
    exitDetailOnNewAct,
    autoPickIngredients,
    targetIngredients,
    knownIngredientUrls,
    totalIngredientsCount: (project.ingredients || []).length,
    lastGeneratedVideoUrl,
    bindings,
    useCdp
  });

  // 自动自愈第一层：若参考图抽屉偶发卡住未关，自动强力清场并无感重试 1 次
  if (resp && !resp.ok && resp.errorCode === 'INGREDIENT_OVERLAY_STUCK') {
    appendFlightLog('WARN', 'HEAL', '检测到素材弹窗未关紧，正在自动发送强力关窗并自愈重试...');
    await sendTabMsgReliable(tab.id, { type: 'FORCE_CLOSE_OVERLAYS', bindings, useCdp });
    await sleep(350);
    resp = await sendTabMsgReliable(tab.id, {
      type: 'RUN_STEP',
      promptText,
      expectedMediaType,
      aspectRatio,
      targetDurationSec,
      isExtend: effectiveIsExtend,
      extendMode,
      extendMacro: macros.clickExtend || null,
      recordedModeMacro,
      exitDetailOnNewAct: false,
      autoPickIngredients: false,
      targetIngredients: [],
      knownIngredientUrls,
      totalIngredientsCount: (project.ingredients || []).length,
      lastGeneratedVideoUrl,
      bindings,
      useCdp
    });
  }

  if (!resp) {
    return {
      ok: false,
      failedMicroStep: 'fill_prompt',
      errorCode: 'TAB_DISCONNECTED',
      error: '与目标网页通信中断，请确认网页未关闭或刷新后点原地重试'
    };
  }

  updateTelemetryHUD({
    cdpAvailable: resp.cdpAvailable,
    cdpReason: resp.cdpReason,
    detectedMode: resp.detectedMode
  });

  if (!resp.ok) {
    return {
      ok: false,
      modeBlocked: Boolean(resp.modeBlocked),
      failedMicroStep: resp.failedMicroStep || 'submit_verify',
      errorCode: resp.errorCode || 'SUBMIT_NO_RESPONSE',
      error: resp.error || '提交未通过强校验',
      beforeSnap: resp.beforeSnap || null
    };
  }

  if (autoPickIngredients) {
    lastMountedIngKey = ingKey;
    appendFlightLog(
      resp.pickedCount > 0 ? 'OK' : 'WARN',
      'ING',
      resp.pickedCount > 0
        ? \`已按指纹自动挂载 \${resp.pickedCount}/\${targetIngredients.length} 张参考图并关窗\`
        : '已打开素材抽屉但未匹配到对应参考图卡片（已自动关窗继续）',
      false
    );
  }

  setMicroStepVisual('submit_verify', 'done');
  appendFlightLog('OK', 'SUBMIT', \`✅ \${label} 提交已被网页接收 (stage=\${resp.stage || 1}, attempt=\${resp.attempts || 1})\`);

  // v6.4 瞬时附着·提交即卸：一旦提示词发出，立即断开 chrome.debugger，让 40~75s 云端渲染与下一镜令牌刷新全程处于 100% 纯净无调试器状态！
  detachCdpCleanly(tab.id);

  return {
    ok: true,
    beforeSnap: resp.beforeSnap || { videoUrls: [], imageUrls: [], allDomImageUrls: [], failedGenCardCount: 0 },
    pickedCount: resp.pickedCount || 0
  };
}

async function waitForGenuineGeneration(tabId, bindings, itemMode, item, beforeSnap, idx) {
  const rawInputWait = Number(document.getElementById('inp-wait-sec').value) || 210;
  let baseWait = rawInputWait;
  if (itemMode === 'ingredients') {
    baseWait = 75;
  } else if (rawInputWait >= 90 && rawInputWait < 180) {
    // Veo 2 / Veo 3 生成 15 秒高清视频常需 110s~175s；自动将旧会话偏短的 100s/110s 保护提升至安全阈值，一出片仍立即返回绝不多等！
    const minSafeVeoWait = item && item.durationSec >= 12 ? 210 : 180;
    baseWait = Math.max(rawInputWait, minSafeVeoWait);
  }
  let maxWait = Math.max(20, baseWait);
  let overtimeGranted = false;
  let waited = 0;
  let stableNewImageTicks = 0;
  let stableNewVideoTicks = 0;
  let sawGeneratingTicks = 0;
  let postGenIdleTicks = 0;
  const label = getItemHumanLabel(itemMode, item, idx);

  setMicroStepVisual('poll_render', 'active');

  const beforeVideos = new Set((beforeSnap && beforeSnap.videoUrls) || []);
  const beforeImages = new Set((beforeSnap && beforeSnap.imageUrls) || []);
  const beforeVideoCount = typeof (beforeSnap && beforeSnap.videoCount) === 'number' ? beforeSnap.videoCount : beforeVideos.size;
  const beforeCanvasCards = typeof (beforeSnap && beforeSnap.canvasCardCount) === 'number' ? beforeSnap.canvasCardCount : 0;

  while (autoRunning && waited < maxWait) {
    await sleep(3000);
    waited += 3;
    if (waited % 15 === 0) {
      try { chrome.runtime.sendMessage({ type: 'SW_KEEPALIVE' }).catch(() => {}); } catch (_e) {}
    }

    const state = await sendTabMsgReliable(tabId, { type: 'QUERY_MEDIA_STATE', bindings });
    if (!state) continue;

    updateTelemetryHUD({
      detectedMode: state.detectedMode,
      inVideoDetailEditor: Boolean(state.inVideoDetailEditor),
      timelineTotalSec: state.timelineTotalSec,
      imageCount: state.imageCount,
      videoCount: state.videoCount,
      isGenerating: state.isGenerating
    });

    // v3.8 出片完成判定优先于页面横幅检查：一旦新图片或延长后视频（如 19s -> 27s）已真实落地，立即验收通过，绝不被任何同步挂载的 UI 提示打断！
    if (itemMode === 'ingredients') {
      const unexpectedVideo = (state.videoUrls || []).find((u) => !beforeVideos.has(u));
      if (unexpectedVideo || (state.videoCount || 0) > beforeVideoCount) {
        return {
          completed: false,
          failedMicroStep: 'mode_gate',
          errorCode: 'UNEXPECTED_VIDEO_IN_IMG_MODE',
          error: '生图阶段检测到网页产出的是视频而非图片！已立即拦截防止错乱。'
        };
      }

      const newImgIdx = (state.imageUrls || []).findIndex((u) => !beforeImages.has(u));
      if (newImgIdx >= 0) {
        stableNewImageTicks++;
      } else {
        stableNewImageTicks = 0;
      }

      if (newImgIdx >= 0 && waited >= 8 && (!state.isGenerating || stableNewImageTicks >= 3)) {
        const rawLearned = (state.rawImageUrls && state.rawImageUrls[newImgIdx]) || state.imageUrls[newImgIdx];
        learnedIngredientUrls[item.id] = rawLearned;
        persistLearnedIngUrls();
        setMicroStepVisual('poll_render', 'done');
        appendFlightLog('OK', 'DONE', \`🎉 \${label} 出片完成并锁定 URL 指纹 (耗时 \${waited}s)\`);
        await sleep(1600);
        return { completed: true, newAssetUrl: rawLearned, elapsedSec: waited };
      }
    } else {
      // v6.4 第一优先级硬拦截：检查主画布是否新增了卡片内联生成失败块（如「失败 / 我们发现了一些异常活动…退还本次生成的费用」），绝不允许在 12s 误判为完成跳过！
      const beforeFailedGenCards = (beforeSnap && beforeSnap.failedGenCardCount) || 0;
      if ((state.failedGenCardCount || 0) > beforeFailedGenCards) {
        const errCode = state.isAntibotCardError ? 'FLOW_ANTIBOT_THROTTLE' : 'CARD_GENERATION_FAILED';
        return {
          completed: false,
          failedMicroStep: 'poll_render',
          errorCode: errCode,
          isAntibot: Boolean(state.isAntibotCardError),
          error: \`视频卡片内联报错：“\${state.latestFailedGenCardText || '生成失败（费用自动退还）'}”\`
        };
      }

      const check = detectHasNewMediaLanded(state, 'shots', item, beforeSnap);
      if (check.landed) {
        stableNewVideoTicks++;
      } else {
        stableNewVideoTicks = 0;
      }

      if (state.inVideoDetailEditor) {
        if (state.isGenerating) {
          sawGeneratingTicks++;
          postGenIdleTicks = 0;
        } else if (sawGeneratingTicks >= 2 && waited >= 18 && (state.remainingInputLen || 0) === 0) {
          postGenIdleTicks++;
        }
      }

      // 一旦检出新 <video>、真实 <video>.duration 增长（且时间轴已退出延续框回到空闲编辑态）、或详情时间轴完成一次完整云端渲染周期，立即判定完成！
      const beforeMaxDur = (beforeSnap && beforeSnap.maxVideoDurationSec) || 0;
      const detailExtendIdleReady = Boolean(
        item &&
        item.flowAction === 'EXTEND_10S' &&
        state.inVideoDetailEditor &&
        !state.isExtendingClip &&
        !state.isInExtendComposer &&
        state.hasTimelineAddClipBtn !== false &&
        beforeMaxDur > 0 &&
        (state.maxVideoDurationSec || 0) >= beforeMaxDur + 2.0
      );
      const timelineCycleFinished = Boolean(
        state.inVideoDetailEditor &&
        !state.isGenerating &&
        !state.isExtendingClip &&
        postGenIdleTicks >= 3 &&
        (beforeMaxDur === 0 || (state.maxVideoDurationSec || 0) >= beforeMaxDur + 2.0)
      );
      // v6.4 真实 Veo 物理渲染下限门禁：仅凭静态海报落地 (posterOnly) 的 15s 新建视频至少需 >= 21s，彻底封死 12s~18s 假完成！
      const minElapsedForVideo = check.posterOnly ? 21 : 12;
      if ((check.landed && waited >= minElapsedForVideo && (!state.isGenerating || detailExtendIdleReady || stableNewVideoTicks >= 2)) || timelineCycleFinished) {
        if (check.assetUrl) lastGeneratedVideoUrl = check.assetUrl;
        setMicroStepVisual('poll_render', 'done');
        const durTag = state.maxVideoDurationSec ? \` · 当前总长 \${state.maxVideoDurationSec}s\` : '';
        appendFlightLog('OK', 'DONE', \`🎬 \${label} 视频渲染完成并已识别落地 (耗时 \${waited}s\${durTag})\`);
        // v6.4 拟人随机呼吸间隔 (4.5s ~ 7.8s)，彻底消除固定 2.2s 机械高频连发特征
        await sleep(4500 + Math.floor(Math.random() * 3300));
        return { completed: true, newAssetUrl: check.assetUrl || '', elapsedSec: waited, durationSec: state.maxVideoDurationSec || undefined };
      }
    }

    if (state.pageErrorText) {
      return {
        completed: false,
        failedMicroStep: 'poll_render',
        errorCode: 'PAGE_ALERT_ERROR',
        error: \`网页返回错误提示：“\${state.pageErrorText}”\`
      };
    }

    const hasNewPlaceholderOnCanvas = (state.canvasCardCount || 0) > beforeCanvasCards || Boolean(state.hasPendingPlaceholderCard);
    if (waited >= maxWait && (state.isGenerating || hasNewPlaceholderOnCanvas) && !overtimeGranted) {
      overtimeGranted = true;
      maxWait += 90;
      appendFlightLog('INFO', 'WAIT', \`检测到网页仍在云端活跃渲染中，已自动延长等待上限 +90s (总 \${maxWait}s)\`, false);
    }

    const genTag = (state.isGenerating || hasNewPlaceholderOnCanvas) ? '云端渲染中' : '等待出片';
    elLog.textContent = \`⏳ [\${genTag}] \${label}... (\${waited}s / \${maxWait}s)\`;
    elLog.style.color = '#93C5FD';
  }

  if (!autoRunning) return { completed: false, cancelled: true };

  // 超时宣告前最后执行一次宽限复核，杜绝卡在最后一秒刚出片却误判超时
  const finalGraceState = await sendTabMsgReliable(tabId, { type: 'QUERY_MEDIA_STATE', bindings });
  if (finalGraceState) {
    const finalCheck = detectHasNewMediaLanded(finalGraceState, itemMode, item, beforeSnap);
    if (finalCheck.landed) {
      if (itemMode === 'ingredients' && finalCheck.assetUrl && item && item.id) {
        learnedIngredientUrls[item.id] = finalCheck.assetUrl;
        persistLearnedIngUrls();
      } else if (itemMode === 'shots' && finalCheck.assetUrl) {
        lastGeneratedVideoUrl = finalCheck.assetUrl;
      }
      setMicroStepVisual('poll_render', 'done');
      appendFlightLog('OK', 'DONE', \`🎬 \${label} 在超时临界点已完成落地 (耗时 \${waited}s)\`);
      await sleep(1600);
      return { completed: true, newAssetUrl: finalCheck.assetUrl || '', elapsedSec: waited };
    }
  }

  return {
    completed: false,
    failedMicroStep: 'poll_render',
    errorCode: 'RENDER_TIMEOUT',
    error: \`等待 \${maxWait}s 后暂未检出新媒体落地，已安全暂停防错位（后台仍在持续监测：一旦视频随后落地将全自动自愈续接下一镜！）。\`
  };
}

function formatIdleFullPipelineLabel() {
  const aspEl = document.getElementById('sel-aspect');
  const asp = (aspEl && aspEl.value) || (project && project.aspectRatio) || '16:9';
  const ingCnt = Array.isArray(project && project.ingredients) ? project.ingredients.length : 0;
  const shotCnt = Array.isArray(project && project.shots) ? project.shots.length : 0;
  const shotBadge = shotCnt > 0 ? \`\${shotCnt}镜\` : '全片';
  if (ingCnt === 0) {
    return \`🚀 一键直跑全片（零参考图纯文生 · 自动切视频\${asp}直出\${shotBadge}）\`;
  }
  return \`🚀 一键全链路（自动切图片\${asp} → 生\${ingCnt}张参考图 → 切视频跑\${shotBadge}）\`;
}

function setRunningButtonsUI(running, modeLabel) {
  if (running) {
    btnFullPipeline.className = 'danger';
    btnFullPipeline.textContent = \`■ 停止自动运行（\${modeLabel}进行中...）\`;
    boxStageBtns.style.display = 'none';
    elCheckpointBar.style.display = 'none';
  } else {
    btnFullPipeline.className = 'rocket';
    btnFullPipeline.textContent = formatIdleFullPipelineLabel();
    boxStageBtns.style.display = 'grid';
    elErrBanner.style.display = 'none';
    refreshCheckpointBannerUI();
  }
}

// ============================================================================
// v3.2 工业级有界队列主循环（支持断点跳过已完成项 + 4向错误自愈恢复不断流）
// ============================================================================
async function runQueueLoop(targetQueueMode, options = {}) {
  const skipAlreadyDone = Boolean(options.skipAlreadyDone);
  const tab = (options && options.lockedTab) || (await getSelectedTab());
  if (!tab || !tab.id || !tab.url) {
    appendFlightLog('WARN', 'RUN', '请先打开目标 AI 视频网页标签页');
    return false;
  }
  const ready = await ensureContentAgentReady(tab.id);
  if (!ready) return false;

  const host = new URL(tab.url).hostname;
  let bindings = await getBindingsForHost(host);
  let macros = await getMacrosForHost(host);

  queueMode = targetQueueMode;
  document.getElementById('sel-queue-type').value = targetQueueMode;

  const list = getActiveQueue();
  if (list.length === 0) return true;

  if (!runStartedAtMs) runStartedAtMs = Date.now();
  const startIdx = Math.max(0, Math.min(cursor, list.length - 1));
  const executedInThisRun = new Set();

  for (let idx = startIdx; autoRunning && idx < list.length; idx++) {
    const item = list[idx];
    const itemUid = getItemUid(targetQueueMode, item, idx);
    const itemLabel = getItemHumanLabel(targetQueueMode, item, idx);

    if (executedInThisRun.has(itemUid)) continue;

    // 断点续跑模式下自动跳过已完成项
    const prevSt = itemRunStates[itemUid] && itemRunStates[itemUid].status;
    if (skipAlreadyDone && (prevSt === 'done' || (targetQueueMode === 'ingredients' && learnedIngredientUrls[item.id]))) {
      executedInThisRun.add(itemUid);
      continue;
    }

    cursor = idx;
    let retries = 0;
    let itemFinishedOrSkipped = false;
    let forceSkipExtendClickOnce = Boolean(options.initialSkipExtendClick && idx === startIdx);

    while (autoRunning && !itemFinishedOrSkipped) {
      const itemStartMs = Date.now();
      itemRunStates[itemUid] = { status: 'running', retries };
      persistCheckpointLedger();
      renderUI();
      updateTelemetryHUD({});

      // 每次重试前重新读取最新绑定与宏（允许用户在错误恢复暂停期间补录宏或重新点选绑定！）
      bindings = await getBindingsForHost(host);
      macros = await getMacrosForHost(host);

      const useSkipExtendNow = forceSkipExtendClickOnce;
      forceSkipExtendClickOnce = false;

      const stepRes = await executeSingleItem(tab, bindings, macros, queueMode, item, idx, {
        skipExtendClick: useSkipExtendNow
      });
      if (!autoRunning || stepRes.cancelled) return false;

      if (!stepRes.ok) {
        itemRunStates[itemUid] = {
          status: 'failed',
          retries,
          errorCode: stepRes.errorCode || 'SUBMIT_ERROR',
          errorMsg: stepRes.error || '提交未通过校验'
        };
        renderUI();

        const decision = await promptErrorRecoveryAction({
          itemUid,
          itemLabel,
          microStep: stepRes.failedMicroStep || 'submit_verify',
          errorCode: stepRes.errorCode || 'SUBMIT_NO_RESPONSE',
          errorMessage: stepRes.error || '提交未通过强校验'
        });

        if (!autoRunning || decision === 'abort') return false;
        if (decision === 'retry_skip_extend_click') {
          forceSkipExtendClickOnce = true;
          retries++;
          continue;
        }
        if (decision === 'retry') {
          retries++;
          continue;
        }
        if (decision === 'manual_done') {
          await syncLatestMediaAfterManualDone(tab.id, bindings, queueMode, item, stepRes.beforeSnap);
          const durSec = Math.max(1, Math.round((Date.now() - itemStartMs) / 1000));
          itemRunStates[itemUid] = { status: 'done', durationSec: durSec, retries, assetUrl: lastGeneratedVideoUrl || '' };
          lastFailureRecord = null;
          setMicroStepVisual('poll_render', 'done');
          itemFinishedOrSkipped = true;
          break;
        }
        if (decision === 'skip') {
          itemRunStates[itemUid] = { status: 'skipped', retries };
          setMicroStepVisual(null, 'reset');
          itemFinishedOrSkipped = true;
          break;
        }
      }

      const waitRes = await waitForGenuineGeneration(tab.id, bindings, queueMode, item, stepRes.beforeSnap, idx);
      if (!autoRunning || waitRes.cancelled) return false;

      if (!waitRes.completed) {
        // v6.4 全自动风控冷却与刷新自愈：当检测到「异常活动·退还费用」内联灰卡时，自动断开调试器冷却 18~23s、自动刷新 Flow 页面重置纯净会话令牌并原地重跑本镜（最多自愈 2 次，零漏镜、零扣费！）
        if (waitRes.errorCode === 'FLOW_ANTIBOT_THROTTLE' && retries < 2) {
          retries++;
          const coolSec = 18 + Math.floor(Math.random() * 6);
          itemRunStates[itemUid] = {
            status: 'running',
            retries,
            errorCode: 'FLOW_ANTIBOT_THROTTLE',
            errorMsg: \`触发临时风控退费，正在冷却 \${coolSec}s 并自动刷新重跑...\`
          };
          renderUI();
          detachCdpCleanly(tab.id);
          appendFlightLog(
            'WARN',
            'HEAL',
            \`🛡️ [\${itemLabel}] 检测到 Google Flow「异常活动」退费灰卡（点数已退还）！正在自动冷却 \${coolSec}s 并自动刷新网页重置令牌后重跑本镜 (自愈 \${retries}/2 · 绝不漏镜)...\`
          );
          for (let cs = coolSec; cs > 0 && autoRunning; cs--) {
            elLog.textContent = \`🛡️ 风控自愈冷却中 (\${cs}s 后自动刷新网页并重跑 \${itemLabel})...\`;
            elLog.style.color = '#FBBF24';
            await sleep(1000);
          }
          if (!autoRunning) return false;
          try {
            await chrome.tabs.reload(tab.id);
          } catch (_e) {}
          await sleep(5500);
          await ensureContentAgentReady(tab.id);
          lastMountedIngKey = '';
          continue;
        }

        itemRunStates[itemUid] = {
          status: 'failed',
          retries,
          errorCode: waitRes.errorCode || 'RENDER_TIMEOUT',
          errorMsg: waitRes.error || '等待出片异常'
        };
        renderUI();

        const decision = await promptErrorRecoveryAction({
          itemUid,
          itemLabel,
          microStep: waitRes.failedMicroStep || 'poll_render',
          errorCode: waitRes.errorCode || 'RENDER_TIMEOUT',
          errorMessage: waitRes.error || '等待出片超时',
          tabId: tab.id,
          bindings,
          itemMode: queueMode,
          item,
          beforeSnap: stepRes.beforeSnap
        });

        if (!autoRunning || decision === 'abort') return false;
        if (decision === 'retry') {
          retries++;
          continue;
        }
        if (decision === 'manual_done' || decision === 'auto_late_done') {
          await syncLatestMediaAfterManualDone(tab.id, bindings, queueMode, item, stepRes.beforeSnap);
          const durSec = Math.max(1, Math.round((Date.now() - itemStartMs) / 1000));
          completedDurationsSec.push(durSec);
          itemRunStates[itemUid] = { status: 'done', durationSec: durSec, retries, assetUrl: lastGeneratedVideoUrl || '' };
          lastFailureRecord = null;
          setMicroStepVisual('poll_render', 'done');
          await sleep(1500);
          itemFinishedOrSkipped = true;
          break;
        }
        if (decision === 'skip') {
          itemRunStates[itemUid] = { status: 'skipped', retries };
          setMicroStepVisual(null, 'reset');
          itemFinishedOrSkipped = true;
          break;
        }
      } else {
        const durSec = waitRes.elapsedSec || Math.max(1, Math.round((Date.now() - itemStartMs) / 1000));
        completedDurationsSec.push(durSec);
        itemRunStates[itemUid] = {
          status: 'done',
          durationSec: durSec,
          retries,
          assetUrl: waitRes.newAssetUrl || ''
        };
        lastFailureRecord = null;
        itemFinishedOrSkipped = true;
      }
    }

    if (!autoRunning) return false;
    executedInThisRun.add(itemUid);
    persistCheckpointLedger();
    renderUI();
    updateTelemetryHUD({});
  }

  return autoRunning && executedInThisRun.size >= (list.length - startIdx);
}

function stopAllActiveRuns(reasonMsg) {
  autoRunning = false;
  runStartedAtMs = 0;
  stopLateArrivalHealWatcher();
  elPauseBanner.style.display = 'none';
  elErrBanner.style.display = 'none';
  if (resumeResolver) { resumeResolver(false); resumeResolver = null; }
  if (recoveryResolver) { recoveryResolver('abort'); recoveryResolver = null; }
  if (selectedTabId) detachCdpCleanly(selectedTabId);
  setRunningButtonsUI(false, '');
  updateTelemetryHUD({ etaIdleText: '已停止' });
  if (reasonMsg) appendFlightLog('WARN', 'STOP', reasonMsg);
}

// 当用户已在网页手动点开视频并点了「延长」时，从断点栏一键直接填词发送当前延长镜并自动续跑后续全队列！
if (btnCkptDirectExtend) {
  btnCkptDirectExtend.onclick = async () => {
    if (autoRunning) return;
    const tab = await getSelectedTab();
    if (!tab || !tab.id) return;
    const stats = getCheckpointStatsForQueue(queueMode);
    if (stats.firstPendingIdx < 0) return;

    selectedTabId = tab.id;
    cursor = stats.firstPendingIdx;
    autoRunning = true;
    runStartedAtMs = Date.now();
    setRunningButtonsUI(true, \`直发延长 #\${cursor + 1}\`);
    appendFlightLog('OK', 'CKPT', \`✍️ 已按您打开的延长状态直接填入 #\${cursor + 1} 延长提示词并续跑后续分镜（锁定标签 #\${tab.id}）...\`);

    const done = await runQueueLoop(queueMode, { skipAlreadyDone: true, initialSkipExtendClick: true, lockedTab: tab });
    autoRunning = false;
    runStartedAtMs = 0;
    detachCdpCleanly(tab.id);
    setRunningButtonsUI(false, '');
    if (done) {
      appendFlightLog('OK', 'FINISH', '🎉 断点续跑已全部完成！');
      if (queueMode === 'shots') await maybeAutoHarvestAfterFinish(tab);
    }
  };
}

// 一键将曾因超时暂停但网页实际已出片的当前条记为完成、提取最新视频指纹，并直接从下一镜续跑！
if (btnMarkDoneResume) {
  btnMarkDoneResume.onclick = async () => {
    if (autoRunning) return;
    const tab = await getSelectedTab();
    if (!tab || !tab.id || !tab.url) return;
    const ready = await ensureContentAgentReady(tab.id);
    if (!ready) return;

    const stats = getCheckpointStatsForQueue(queueMode);
    if (stats.firstPendingIdx < 0) return;

    selectedTabId = tab.id;
    const list = getActiveQueue();
    const curItem = list[stats.firstPendingIdx];
    const curUid = getItemUid(queueMode, curItem, stats.firstPendingIdx);
    const host = new URL(tab.url).hostname;
    const bindings = await getBindingsForHost(host);

    await syncLatestMediaAfterManualDone(tab.id, bindings, queueMode, curItem, null);
    if (queueMode === 'shots' && curItem && Array.isArray(curItem.ingredientRefs)) {
      lastMountedIngKey = curItem.ingredientRefs.slice(0, 3).join(',');
    }
    itemRunStates[curUid] = { status: 'done', durationSec: 0, retries: 0 };
    lastFailureRecord = null;
    cursor = Math.min(list.length - 1, stats.firstPendingIdx + 1);
    persistCheckpointLedger();
    renderUI();

    autoRunning = true;
    runStartedAtMs = Date.now();
    setRunningButtonsUI(true, \`续跑 #\${cursor + 1}\`);
    appendFlightLog('OK', 'CKPT', \`✔ 已确认 #\${stats.firstPendingIdx + 1} 出片并同步媒体指纹，直接从 #\${cursor + 1} 无缝续跑...\`);

    const done = await runQueueLoop(queueMode, { skipAlreadyDone: true, lockedTab: tab });
    autoRunning = false;
    runStartedAtMs = 0;
    detachCdpCleanly(tab.id);
    setRunningButtonsUI(false, '');
    if (done) {
      appendFlightLog('OK', 'FINISH', '🎉 断点续跑已全部完成！');
      if (queueMode === 'shots') await maybeAutoHarvestAfterFinish(tab);
    }
  };
}

const btnRequeueFastSuspects = document.getElementById('btn-requeue-fast-suspects');
if (btnRequeueFastSuspects) {
  btnRequeueFastSuspects.onclick = async () => {
    if (autoRunning) return;
    const suspects = findSuspectFastSkippedShotIndices();
    if (suspects.length === 0) return;
    const shots = project.shots || [];
    suspects.forEach((sIdx) => {
      const uid = getItemUid('shots', shots[sIdx], sIdx);
      delete itemRunStates[uid];
    });
    queueMode = 'shots';
    document.getElementById('sel-queue-type').value = 'shots';
    cursor = suspects[0];
    lastMountedIngKey = '';
    persistCheckpointLedger();
    renderUI();
    const nums = suspects.map((i) => '#' + (i + 1)).join('、');
    appendFlightLog('OK', 'CKPT', \`🔧 已自动将 \${suspects.length} 个疑似漏镜 (\${nums}) 重设为待跑（其余已完成分镜全部保留），正在无痕补跑...\`);
    btnResumeCheckpoint.onclick();
  };
}

// v7.4.2 统一前置模式与画幅零警告自愈切换器（全链路、分步①生图、分步②生视频、断点续跑 100% 共用）
async function ensureStageFlowModeReady(tab, targetMode, stageLabel) {
  if (!tab || !tab.id || !tab.url) return true;
  try {
    const freshTab = await chrome.tabs.get(tab.id);
    if (freshTab && !freshTab.active) {
      await chrome.tabs.update(tab.id, { active: true });
      await sleep(200);
    }
  } catch (_e) {}

  const ready = await ensureContentAgentReady(tab.id);
  if (!ready) return false;
  const host = new URL(tab.url).hostname;
  const useCdp = isCdpEnabled();
  const oppositeMode = targetMode === 'image' ? 'video' : 'image';
  let autoHealAttempt = 0;

  while (autoRunning) {
    const bindings = await getBindingsForHost(host);
    const macros = await getMacrosForHost(host);
    const aspectRatio = (document.getElementById('sel-aspect') && document.getElementById('sel-aspect').value) || project.aspectRatio || '16:9';
    const macroSteps = targetMode === 'image' ? (macros.switchToImage || null) : (macros.switchToVideo || null);

    setMicroStepVisual('mode_gate', 'active');
    if (autoHealAttempt === 0) {
      appendFlightLog('INFO', 'MODE', \`\${targetMode === 'image' ? '🎨' : '🎬'} [\${stageLabel}] 正在自动确认/切换【\${targetMode === 'image' ? '图片' : '视频'} · \${aspectRatio}】模式...\`);
    }
    const sw = await sendTabMsgReliable(tab.id, {
      type: 'SWITCH_FLOW_MODE',
      targetMode,
      aspectRatio,
      bindings,
      recordedMacro: macroSteps,
      useCdp
    });
    await sleep(260);
    const det = (sw && sw.detected) || { mode: 'unknown', ratio: 'unknown', rawText: '' };
    updateTelemetryHUD({ detectedMode: det });

    const modeWrong = det.mode === oppositeMode;
    const ratioWrong = det.ratio !== 'unknown' && det.ratio !== aspectRatio;
    if (!modeWrong && !ratioWrong) {
      setMicroStepVisual('mode_gate', 'done');
      return true;
    }

    // 第一道静默自愈防线：若因调试横幅刚挂载或侧边栏焦点切换导致首轮未生效，自动清场并无感重试 1 次，绝不贸然弹红色警告打断用户！
    if (autoHealAttempt < 1) {
      autoHealAttempt++;
      appendFlightLog('WARN', 'HEAL', \`检测到 [\${stageLabel}] 首轮切模尚未就位 (\${det.rawText || det.mode})，正在自动校准焦点并无感重试切换...\`, false);
      await sendTabMsgReliable(tab.id, { type: 'FORCE_CLOSE_OVERLAYS', bindings, useCdp });
      await sleep(320);
      continue;
    }

    const reasonText = modeWrong
      ? \`网页当前仍处于【\${det.mode === 'video' ? '视频' : '图片'}模式 (\${det.rawText})】，请切至\${targetMode === 'image' ? '图片' : '视频'}模式（或用上方🔴示教录制一次）\`
      : \`当前画幅仍为【\${det.ratio} (\${det.rawText})】而非目标 \${aspectRatio}\`;
    const decision = await promptErrorRecoveryAction({
      itemUid: \`\${targetMode}_mode_switch\`,
      itemLabel: stageLabel,
      microStep: 'mode_gate',
      errorCode: modeWrong ? 'MODE_MISMATCH' : 'RATIO_MISMATCH',
      errorMessage: reasonText
    });
    if (!autoRunning || decision === 'abort') return false;
    if (decision === 'manual_done' || decision === 'skip') {
      setMicroStepVisual('mode_gate', 'done');
      return true;
    }
    // 用户点击「↻ 修复后原地重试本条」时立即回到循环顶部重新执行自动切模并强校验！
    autoHealAttempt = 0;
  }
  return false;
}

// 断点续跑按钮：自动按当前队列切换图/视模式，直接跳到第一个未完成或失败的条目继续跑，绝不重复消耗点数！
btnResumeCheckpoint.onclick = async () => {
  if (autoRunning) return;
  const tab = await getSelectedTab();
  if (!tab || !tab.id || !tab.url) return;
  const stats = getCheckpointStatsForQueue(queueMode);
  if (stats.firstPendingIdx < 0) return;

  selectedTabId = tab.id;
  cursor = stats.firstPendingIdx;
  autoRunning = true;
  runStartedAtMs = Date.now();
  setRunningButtonsUI(true, \`断点续跑 #\${cursor + 1}\`);
  appendFlightLog('INFO', 'CKPT', \`▶️ 从断点 #\${cursor + 1} 恢复自动运行（锁定标签 #\${tab.id} · 自动跳过前序已完成项）...\`);

  const pendingItem = getActiveQueue()[cursor];
  const isPendingExtend = queueMode === 'shots' && pendingItem && pendingItem.flowAction === 'EXTEND_10S';
  if (!isPendingExtend) {
    const okMode = await ensureStageFlowModeReady(tab, queueMode === 'ingredients' ? 'image' : 'video', \`断点续跑 #\${cursor + 1}\`);
    if (!autoRunning || !okMode) {
      stopAllActiveRuns('');
      return;
    }
  }

  const done = await runQueueLoop(queueMode, { skipAlreadyDone: true, lockedTab: tab });
  autoRunning = false;
  runStartedAtMs = 0;
  detachCdpCleanly(tab.id);
  setRunningButtonsUI(false, '');
  if (done) {
    appendFlightLog('OK', 'FINISH', '🎉 断点续跑已全部完成！');
    if (queueMode === 'shots') await maybeAutoHarvestAfterFinish(tab);
  }
};

// 分步稳妥按钮 ①：自动切入图片模式 + 批量跑全部参考图片（每张严格只生 1 次即停止）
btnRunIngOnly.onclick = async () => {
  if (autoRunning) return;
  const tab = await getSelectedTab();
  if (!tab || !tab.id || !tab.url) return;
  selectedTabId = tab.id;
  autoRunning = true;
  runStartedAtMs = Date.now();
  const host = new URL(tab.url).hostname;
  const bindings = await getBindingsForHost(host);
  await sendTabMsgReliable(tab.id, { type: 'EXIT_DETAIL_IF_TRAPPED', bindings, useCdp: isCdpEnabled() });
  const ingStats = getCheckpointStatsForQueue('ingredients');
  cursor = ingStats.firstPendingIdx >= 0 ? ingStats.firstPendingIdx : 0;
  setRunningButtonsUI(true, '阶段① 参考基准图');
  const okMode = await ensureStageFlowModeReady(tab, 'image', '阶段① 切换图片模式');
  if (!autoRunning || !okMode) {
    stopAllActiveRuns('');
    return;
  }
  const done = await runQueueLoop('ingredients', {
    skipAlreadyDone: ingStats.doneCount > 0 && ingStats.doneCount < ingStats.totalCount,
    lockedTab: tab
  });
  autoRunning = false;
  runStartedAtMs = 0;
  detachCdpCleanly(tab.id);
  setRunningButtonsUI(false, '');
  if (done) {
    appendFlightLog('OK', 'FINISH', '🎉 全部参考基准图已生成完毕并锁定 URL 指纹！现在直接点「② 仅跑全片视频」即可自动切回视频模式开跑！');
  }
};

// 分步稳妥按钮 ②：自动切入视频模式 + 批量跑全片分镜视频（自动按指纹挂图+进详情延长）
btnRunVidOnly.onclick = async () => {
  if (autoRunning) return;
  const tab = await getSelectedTab();
  if (!tab || !tab.id || !tab.url) return;
  selectedTabId = tab.id;
  autoRunning = true;
  runStartedAtMs = Date.now();
  const shotStats = getCheckpointStatsForQueue('shots');
  if (queueMode !== 'shots' || cursor >= project.shots.length) {
    cursor = shotStats.firstPendingIdx >= 0 ? shotStats.firstPendingIdx : 0;
  }
  const firstShot = project.shots[cursor];
  setRunningButtonsUI(true, '阶段② 分镜视频');
  if (!firstShot || firstShot.flowAction !== 'EXTEND_10S') {
    const host = new URL(tab.url).hostname;
    const bindings = await getBindingsForHost(host);
    await sendTabMsgReliable(tab.id, { type: 'EXIT_DETAIL_IF_TRAPPED', bindings, useCdp: isCdpEnabled() });
    const okMode = await ensureStageFlowModeReady(tab, 'video', '阶段② 切换视频模式');
    if (!autoRunning || !okMode) {
      stopAllActiveRuns('');
      return;
    }
  }
  lastMountedIngKey = '';
  const done = await runQueueLoop('shots', {
    skipAlreadyDone: shotStats.doneCount > 0 && shotStats.doneCount < shotStats.totalCount,
    lockedTab: tab
  });
  autoRunning = false;
  runStartedAtMs = 0;
  detachCdpCleanly(tab.id);
  setRunningButtonsUI(false, '');
  if (done) {
    appendFlightLog('OK', 'FINISH', '🎉 全片分镜视频已 100% 生成完毕！');
    await maybeAutoHarvestAfterFinish(tab);
  }
};

// 全链路按钮：原生支持 Angular Material 设置触发器切换 + 示教宏优先 + 模式/画幅双重门禁 + 全程断点自愈
btnFullPipeline.onclick = async () => {
  const tab = await getSelectedTab();
  if (autoRunning) {
    stopAllActiveRuns('⏹ 已手动停止自动运行（当前已完成进度已保存在断点账本中，随时可续跑）');
    return;
  }

  if (!tab || !tab.id || !tab.url) {
    appendFlightLog('WARN', 'RUN', '请先打开 Google Flow 或目标视频网页');
    return;
  }
  const ready = await ensureContentAgentReady(tab.id);
  if (!ready) return;

  const host = new URL(tab.url).hostname;
  const bindings = await getBindingsForHost(host);
  const macros = await getMacrosForHost(host);
  const aspectRatio = document.getElementById('sel-aspect').value || '16:9';
  const useCdp = isCdpEnabled();

  selectedTabId = tab.id;
  autoRunning = true;
  runStartedAtMs = Date.now();
  setRunningButtonsUI(true, '全链路总导演');
  appendFlightLog('INFO', 'PIPE', \`🚀 启动一键全链路制片（锁定标签 #\${tab.id} · 目标画幅: \${aspectRatio}）\`);

  await sendTabMsgReliable(tab.id, { type: 'EXIT_DETAIL_IF_TRAPPED', bindings, useCdp });

  const initSnap = await sendTabMsgReliable(tab.id, { type: 'QUERY_MEDIA_STATE', bindings });
  if (initSnap) {
    updateTelemetryHUD({
      detectedMode: initSnap.detectedMode,
      inVideoDetailEditor: Boolean(initSnap.inVideoDetailEditor),
      timelineTotalSec: initSnap.timelineTotalSec,
      imageCount: initSnap.imageCount,
      videoCount: initSnap.videoCount,
      isGenerating: initSnap.isGenerating
    });
    if ((initSnap.hasEmptyCanvasHint || (initSnap.imageCount === 0 && initSnap.videoCount === 0)) && Object.keys(learnedIngredientUrls).length > 0) {
      learnedIngredientUrls = {};
      Object.keys(itemRunStates).forEach((k) => { if (k.startsWith('ing_')) delete itemRunStates[k]; });
      persistLearnedIngUrls();
      persistCheckpointLedger();
      renderUI();
      appendFlightLog('INFO', 'PIPE', '检测到全新空白 Flow 项目画布，已自动重置旧参考图指纹从头生成。', false);
    }
  }

  const ings = project.ingredients || [];
  const missingIngIdx = ings.findIndex((i) => !learnedIngredientUrls[i.id]);
  if (ings.length > 0 && missingIngIdx >= 0) {
    const okImgMode = await ensureStageFlowModeReady(tab, 'image', '阶段① 切换图片模式');
    if (!autoRunning || !okImgMode) {
      stopAllActiveRuns('');
      return;
    }

    cursor = missingIngIdx;
    const phase1Done = await runQueueLoop('ingredients', { skipAlreadyDone: true, lockedTab: tab });
    if (!autoRunning || !phase1Done) {
      stopAllActiveRuns('');
      return;
    }
  }

  if (ings.length === 0) {
    appendFlightLog('INFO', 'MODE', \`🎬 本片采用「零参考图纯文生分镜」，免生图直接切换至【视频 · \${aspectRatio} · 15秒】模式...\`, false);
  } else {
    appendFlightLog('OK', 'MODE', \`🎬 参考图全部就绪！正在自动切回【视频 · \${aspectRatio} · 15秒】模式...\`, false);
  }
  const okVidMode = await ensureStageFlowModeReady(tab, 'video', '阶段② 切换视频模式');
  if (!autoRunning || !okVidMode) {
    stopAllActiveRuns('');
    return;
  }

  // v6.9 防重发首镜与双任务错位保护：若刚点过停止又立即点启动，Google Flow 云端可能仍有上一轮在途渲染占位卡 (isGenerating=true)
  const preLoopSnap = await sendTabMsgReliable(tab.id, { type: 'QUERY_MEDIA_STATE', bindings });
  if (preLoopSnap && preLoopSnap.isGenerating && autoRunning) {
    const baseVidCnt = Number(preLoopSnap.videoCount) || 0;
    const preStats = getCheckpointStatsForQueue('shots');
    const pendingIdx = preStats.firstPendingIdx >= 0 ? preStats.firstPendingIdx : 0;
    appendFlightLog(
      'WARN',
      'SYNC',
      '⏳ 检测到 Google Flow 云端仍有在途渲染卡片，正在自动等待其落地对齐（避免重复提交第 #' + (pendingIdx + 1) + ' 镜导致双任务错位）...'
    );
    const waitStart = Date.now();
    while (autoRunning && Date.now() - waitStart < 115000) {
      await sleep(2200);
      const pollSnap = await sendTabMsgReliable(tab.id, { type: 'QUERY_MEDIA_STATE', bindings });
      if (!pollSnap) break;
      updateTelemetryHUD({
        detectedMode: pollSnap.detectedMode,
        imageCount: pollSnap.imageCount,
        videoCount: pollSnap.videoCount,
        isGenerating: pollSnap.isGenerating
      });
      if ((Number(pollSnap.videoCount) || 0) > baseVidCnt) {
        const adoptShot = (project.shots || [])[pendingIdx];
        if (adoptShot) {
          const adoptUid = getItemUid('shots', adoptShot, pendingIdx);
          itemRunStates[adoptUid] = { status: 'done', durationSec: 0, retries: 0 };
          persistCheckpointLedger();
          renderUI();
          appendFlightLog('OK', 'SYNC', '✅ 在途渲染卡片已成功出片，自动认领为第 #' + (pendingIdx + 1) + ' 镜并无缝推进至下一镜！');
        }
        if (!pollSnap.isGenerating) break;
      }
      if (!pollSnap.isGenerating) break;
    }
  }

  const shotStats = getCheckpointStatsForQueue('shots');
  cursor = (shotStats.doneCount > 0 && shotStats.firstPendingIdx >= 0) ? shotStats.firstPendingIdx : 0;
  lastMountedIngKey = '';
  const phase2Done = await runQueueLoop('shots', { skipAlreadyDone: shotStats.doneCount > 0 && shotStats.doneCount < shotStats.totalCount, lockedTab: tab });

  autoRunning = false;
  runStartedAtMs = 0;
  detachCdpCleanly(tab.id);
  setRunningButtonsUI(false, '');
  if (phase2Done) {
    cursor = Math.max(0, project.shots.length - 1);
    renderUI();
    updateTelemetryHUD({ etaIdleText: '全部完成 🎉' });
    appendFlightLog(
      'OK',
      'FINISH',
      ings.length === 0
        ? \`🎉 零参考图纯文生全片（\${project.shots.length} 镜）已 100% 全部生成完成！\`
        : '🎉 全链路（参考图生成 + 分章挂图 + 进详情延长）已 100% 全部完成！'
    );
    await maybeAutoHarvestAfterFinish(tab);
  }
};

// ============================================================================
// v4.1 防 403 全自动收片回传工作台并触发自动对齐合成导出引擎
// ============================================================================
const btnAutoHarvestStudio = document.getElementById('btn-auto-harvest-studio');
const chkAutoHarvestOnFinish = document.getElementById('chk-auto-harvest-on-finish');
const chkAlsoDownloadLocal = document.getElementById('chk-also-download-local');
const selAutoExportMode = document.getElementById('sel-auto-export-mode');
let lastHarvestBroadcastErrMsg = '';

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'HARVEST_PROGRESS_BROADCAST' && msg.message) {
    const lv = msg.stage === 'error' ? 'ERR' : msg.stage === 'completed' ? 'OK' : 'INFO';
    if (msg.stage === 'error') {
      lastHarvestBroadcastErrMsg = msg.message;
    } else if (msg.stage === 'completed') {
      lastFailureRecord = null;
      persistCheckpointLedger();
    }
    let pct = typeof msg.percent === 'number' ? msg.percent : null;
    if (pct === null && msg.current && msg.total) {
      pct = Math.min(99, Math.max(30, Math.round(28 + (Number(msg.current) / Math.max(1, Number(msg.total))) * 71)));
    }
    if (msg.stage === 'completed') pct = 100;
    if (pct !== null && elBar && !autoRunning) {
      elBar.style.width = pct + '%';
    }
    if (btnAutoHarvestStudio && btnAutoHarvestStudio.disabled && pct !== null) {
      btnAutoHarvestStudio.textContent = msg.current && msg.total
        ? \`⏳ 自动收片直传中 \${pct}% (第 \${msg.current}/\${msg.total} 条)...\`
        : \`⏳ 正在扫描唤醒画布视频 \${pct}%...\`;
    }
    appendFlightLog(lv, 'HARVEST', pct !== null ? \`[\${pct}%] \${msg.message}\` : msg.message);
  }
});

async function triggerHarvestToStudioNow(tabOverride, manualFullReharvest = false) {
  const tab = tabOverride || (await getSelectedTab());
  if (!tab || !tab.id || !tab.url) {
    appendFlightLog('WARN', 'HARVEST', '请先在上方下拉框锁定已打开的 Google Flow 视频项目网页');
    return;
  }
  const host = new URL(tab.url).hostname;
  const bindings = await getBindingsForHost(host);
  const exportMode = (selAutoExportMode && selAutoExportMode.value) || 'both';
  const alsoDownloadMp4 = Boolean(chkAlsoDownloadLocal && chkAlsoDownloadLocal.checked);

  if (btnAutoHarvestStudio) {
    btnAutoHarvestStudio.disabled = true;
    btnAutoHarvestStudio.textContent = '⏳ 正在实时续签唤醒成片并跨页直传工作台合成...';
  }
  lastHarvestBroadcastErrMsg = '';
  appendFlightLog('INFO', 'HARVEST', '🎬 启动全自动收片：正在扫描 Google Flow 画布全部成片并实时续签直传 Flow Studio 工作台...');

  try {
    const res = await new Promise((resolve) => {
      const learnedShotAssetUrls = {};
      (project.shots || []).forEach((s, idx) => {
        const uid = getItemUid('shots', s, idx);
        const st = itemRunStates[uid];
        if (st && st.assetUrl) {
          learnedShotAssetUrls[uid] = st.assetUrl;
          if (s.id) learnedShotAssetUrls[s.id] = st.assetUrl;
          learnedShotAssetUrls[String(s.globalIndex || (idx + 1))] = st.assetUrl;
        }
      });
      const isRetryAfterHarvestErr = Boolean(lastFailureRecord && lastFailureRecord.itemUid === 'auto_harvest');
      const hasExplicitLearned = Object.keys(learnedShotAssetUrls).length > 0;
      chrome.runtime.sendMessage({
        type: 'SIDEPANEL_TRIGGER_HARVEST',
        flowTabId: tab.id,
        project,
        knownIngredientUrls: Object.values(learnedIngredientUrls || {}).filter(Boolean),
        learnedShotAssetUrls,
        bindings,
        exportMode,
        alsoDownloadMp4,
        forceReharvestAll: Boolean(manualFullReharvest && !isRetryAfterHarvestErr),
        ignoreStoredCheckpoints: !hasExplicitLearned,
        useCdp: isCdpEnabled()
      }, (r) => resolve(r || { ok: false, error: (chrome.runtime.lastError && chrome.runtime.lastError.message) || '无响应' }));
    });
    if (!res || !res.ok) {
      const errMsg = (res && res.error) || '自动收片回传未成功';
      if (errMsg !== lastHarvestBroadcastErrMsg) {
        appendFlightLog('ERR', 'HARVEST', errMsg);
      }
      const errCode = /403|401/.test(errMsg) ? 'HARVEST_SIGNED_URL_EXPIRED_403' : 'HARVEST_STREAM_ERROR';
      lastFailureRecord = {
        occurredAt: new Date().toISOString(),
        queueMode,
        cursor,
        itemUid: 'auto_harvest',
        itemLabel: '全自动收片回传',
        microStep: 'auto_harvest',
        errorCode: errCode,
        errorMessage: errMsg,
        fixSuggestion: '请保持 Google Flow 与 Flow Studio 工作台页面均处于打开状态，再次点击「🎬 一键自动收片」即可跳过已落盘分幕、直接续传剩余分幕！'
      };
      persistCheckpointLedger();
    }
  } finally {
    if (btnAutoHarvestStudio) {
      btnAutoHarvestStudio.disabled = false;
      btnAutoHarvestStudio.textContent = '🎬 一键自动收片 → 回传工作台并自动合成导出成片';
    }
  }
}

async function maybeAutoHarvestAfterFinish(tab) {
  if (!chkAutoHarvestOnFinish || !chkAutoHarvestOnFinish.checked) return;
  await sleep(600);
  await triggerHarvestToStudioNow(tab);
}

if (btnAutoHarvestStudio) {
  btnAutoHarvestStudio.onclick = () => {
    if (autoRunning) return;
    triggerHarvestToStudioNow(null, true);
  };
}

document.getElementById('btn-prev').onclick = () => {
  if (autoRunning) return;
  cursor = Math.max(0, cursor - 1);
  renderUI();
};
document.getElementById('btn-next').onclick = () => {
  if (autoRunning) return;
  cursor = Math.min(Math.max(0, getActiveQueue().length - 1), cursor + 1);
  renderUI();
};
document.getElementById('btn-run-single').onclick = async () => {
  if (autoRunning) return;
  const tab = await getSelectedTab();
  if (!tab || !tab.id || !tab.url) return;
  selectedTabId = tab.id;
  const ready = await ensureContentAgentReady(tab.id);
  if (!ready) return;
  const host = new URL(tab.url).hostname;
  const bindings = await getBindingsForHost(host);
  const macros = await getMacrosForHost(host);
  const list = getActiveQueue();
  const item = list[cursor];
  if (!item) return;

  const uid = getItemUid(queueMode, item, cursor);
  const res = await executeSingleItem(tab, bindings, macros, queueMode, item, cursor);
  detachCdpCleanly(tab.id);
  if (res.ok) {
    itemRunStates[uid] = { status: 'done', durationSec: 0, retries: 0 };
    persistCheckpointLedger();
    appendFlightLog('OK', 'SINGLE', \`✅ 第 #\${cursor + 1} 条已通过硬件级提交校验！（单步已推进游标）\`);
    if (cursor < list.length - 1) {
      cursor++;
    }
    renderUI();
  } else {
    itemRunStates[uid] = { status: 'failed', errorCode: res.errorCode, errorMsg: res.error };
    setMicroStepVisual(res.failedMicroStep || 'submit_verify', 'error');
    appendFlightLog('ERR', res.errorCode || 'SINGLE', res.error || '单步提交未通过校验');
    renderUI();
  }
};
`;

  const readmeTxt = `====================================================================
 Flow Studio · Gemini 操盘手 × Google Flow × Win11 全自动制片侧边栏插件 v${FLOW_STUDIO_VERSION}
====================================================================

核心能力与 v6.3 全链路加固亮点：

1. 【以声定画 (Audio-First) 1.00x 原声零变调 + 音轨零残留自动剪切入仓】：
   - 在 Gemini 聊天页点击蓝图代码块上方的「🚀 一键推入本地中枢 + 抓音轨 + 打开 Google Flow」，插件自动捕获浏览器真实保存路径并将配音 (.wav) 与多风格配乐 (.mp3) 原子剪切进项目 auto_audio/ 目录（原下载目录 0 冗余残留），按实测秒数与声波静音谷 1:1 锁死到每个分镜。

2. 【独立挂机专窗 + 20+ 镜虚拟滚动防漏收 + 防 403 实时续签回传】：
   - 点击侧边栏右上角「🪟 独立挂机窗」即可把 Google Flow 移入独立专窗并锁定标签页 ID，主浏览器自由切换任何网页零打断。
   - v6.3 针对 20+ 镜竖屏长画布升级「分段驻留即时唤醒 + <=56px 同行容差聚类排序 + MV3 防休眠保活」，彻底消除底部早期分镜因虚拟滚动被漏收或同行顺序翻转，逐镜拉流前实时重唤醒最新签名链接直传 Win11 本地 FFmpeg (h264_nvenc) 秒级压片！
`;

  return [
    { path: 'manifest.json', content: manifestJson },
    { path: 'background.js', content: backgroundJs },
    { path: 'content.js', content: contentJs },
    { path: 'sidepanel.html', content: sidepanelHtml },
    { path: 'sidepanel.js', content: sidepanelJs },
    { path: '30秒启用说明_必看.txt', content: readmeTxt },
  ];
}

/**
 * 打包生成可直接下载的 Chrome 侧边栏扩展 .zip 二进制数据（可选注入来自网页现场 DOM X光快照的 1:1 定制校准参数）
 */
export function buildUniversalChromeExtensionZip(
  project: FlowProject,
  customCalibration?: CustomPlatformCalibration | null
): Uint8Array {
  const files = buildUniversalChromeExtensionFiles(project, customCalibration);
  return buildStandardZipArchive(files);
}

/**
 * 生成开源可视化无代码浏览器自动化平台 Automa 标准可导入流程图 JSON
 */
export function buildAutomaVisualWorkflowJson(
  project: FlowProject,
  platform: VideoPlatformProfile
): string {
  const useChinesePrompt = ['jimeng', 'kling', 'hailuo', 'vidu'].includes(platform.id);
  const shotTableData = project.shots.map((s) => ({
    index: s.globalIndex,
    actTitle: s.actTitle,
    action: s.flowAction,
    durationSec: s.durationSec,
    ingredientRefs: (s.ingredientRefs || []).slice(0, 3).join(', '),
    prompt: useChinesePrompt
      ? `${s.visualSummaryZh}，高画质电影级镜头，纯净无文字水印`
      : cleanPromptForFlowInput(s.flowPromptEn),
  }));

  const automaWorkflow = {
    extVersion: '1.29.0',
    name: `Flow Studio 自动制片 · ${platform.name} · ${project.title}`,
    icon: 'riFilmLine',
    description: `由 Flow Studio 自动编译的可视化浏览器工作流（目标平台：${platform.name}，共 ${project.shots.length} 镜）`,
    table: [
      { id: 'col_idx', name: 'index', type: 'number' },
      { id: 'col_act', name: 'actTitle', type: 'string' },
      { id: 'col_action', name: 'action', type: 'string' },
      { id: 'col_ing', name: 'ingredientRefs', type: 'string' },
      { id: 'col_prompt', name: 'prompt', type: 'string' },
    ],
    dataColumns: shotTableData,
    drawflow: {
      nodes: [
        {
          id: 'node_trigger',
          label: 'trigger',
          type: 'BlockBasic',
          position: { x: 80, y: 180 },
          data: { type: 'manual', description: '点击运行开始自动制片' },
        },
        {
          id: 'node_active_tab',
          label: 'new-tab',
          type: 'BlockBasic',
          position: { x: 300, y: 180 },
          data: {
            active: true,
            updatePrevTab: true,
            url: platform.url.startsWith('https://') && platform.url.length > 10 ? platform.url : 'https://flow.google.com',
            description: `连接已登录的 ${platform.name} 标签页`,
          },
        },
        {
          id: 'node_loop_shots',
          label: 'loop-data',
          type: 'BlockBasic',
          position: { x: 540, y: 180 },
          data: {
            loopId: 'shots_loop',
            loopThrough: 'custom-data',
            customData: JSON.stringify(shotTableData),
            maxLoop: project.shots.length,
            description: `循环投喂全部 ${project.shots.length} 条分镜`,
          },
        },
        {
          id: 'node_fill_prompt',
          label: 'forms',
          type: 'BlockBasic',
          position: { x: 800, y: 180 },
          data: {
            type: 'text-field',
            selector: 'textarea, [contenteditable="true"]',
            value: '{{loopData@shots_loop.prompt}}',
            clearValue: true,
            delay: 250,
            description: '可视化填入当前镜头提示词',
          },
        },
        {
          id: 'node_click_submit',
          label: 'event-click',
          type: 'BlockBasic',
          position: { x: 1050, y: 180 },
          data: {
            selector: 'button[type="submit"], button[aria-label*="Send"], button[aria-label*="生成"]',
            description: '点击生成按钮提交云端渲染',
          },
        },
        {
          id: 'node_wait_render',
          label: 'delay',
          type: 'BlockBasic',
          position: { x: 1300, y: 180 },
          data: {
            time: 85000,
            description: '等待云端视频生成完成（可在画布自由调整秒数或改为元素出现等待）',
          },
        },
      ],
    },
  };

  return JSON.stringify(automaWorkflow, null, 2);
}
