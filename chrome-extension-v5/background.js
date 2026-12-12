chrome.sidePanel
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
    Enter: { key: 'Enter', code: 'Enter', vk: 13, text: '\r' },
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
    .replace(/[\\/:*?"<>|\s]+/g, '_')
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
    if (/127\.0\.0\.1:3000|localhost:3000/i.test(u)) return 30;
    if (/Flow Studio|run\.app/i.test(u)) return 20;
    if (/aistudio\.google/i.test(u)) return 10;
    return 0;
  };
  const candidateTabs = allTabs
    .filter((t) => (
      t.id &&
      t.url &&
      /^https?:\/\//i.test(t.url) &&
      !/(flow\.google\.com|labs\.google|gemini\.google\.com)/i.test(t.url) &&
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
    const isAiStudioHost = /aistudio\.google/i.test(t.url || '');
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
  if (saved && /^https?:\/\//i.test(saved) && !/aistudio\.google\.com/i.test(saved) && !reopenCandidates.includes(saved)) {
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
  const flowTabs = tabs.filter((t) => t.id && t.url && /(flow\.google\.com|labs\.google\/fx\/tools\/flow)/i.test(t.url));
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
      const warnShort = `⚠️ 画布当前检出 ${plan.selectedClips.length}/${projShots.length} 条有效视频（少 ${missCnt} 条，可能存在未补跑的失败卡）；已按逐镜模式为您回传现有 ${plan.selectedClips.length} 条，建议在侧边栏补跑缺失分镜后再收片以达 100% 满镜！`;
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
      const resumeTip = `⚡ 检测到工作台素材仓已保存 ${allPlannedClips.length - missingOnly.length}/${allPlannedClips.length} 幕成片，自动断点续传剩余 ${missingOnly.length} 幕...`;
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
        ? `正在断点补传第 ${fullOrderNum}/${allPlannedClips.length} 幕视频 (${clip.suggestedFileName})...`
        : `正在跨页直传第 ${i + 1}/${clipsToTransfer.length} 幕视频 (${clip.suggestedFileName})...`;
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
            ? `第 ${fullOrderNum} 幕临时签名已过期，正在自动点进详情页强制重签发全新视频流 (自愈重试 2/2)...`
            : `第 ${fullOrderNum} 幕临时签名即将过期，正在实时重唤醒卡片最新签名流 (自愈重试 1/2)...`;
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
        const statusSuffix = lastHttpStatus ? ` (HTTP ${lastHttpStatus})` : '';
        throw new Error(`拉取第 ${fullOrderNum} 幕视频流失败${statusSuffix}，已保存前序已回传分幕，再次点击一键收片即可直接断点补传该幕`);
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
      ? `🎉 已断点补齐剩余 ${clipsToTransfer.length} 幕（全片共 ${allPlannedClips.length} 幕齐备），正在工作台自动对齐与合成导出！`
      : `🎉 已自动回传 ${allPlannedClips.length} 条成片至 Flow Studio 工作台并启动全自动音画对齐与合成导出！`;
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
  if (!fullPath || /\.(crdownload|part|tmp)$/i.test(fullPath)) return false;
  if (/mixedmaster|\.flowstudio\.json|\.srt$/i.test(fullPath)) return false;
  if (!/\.(wav|mp3|m4a|ogg|flac|aac|mp4)$/i.test(fullPath)) return false;
  if (/\.mp4$/i.test(fullPath) && !/(lyria|bgm|配乐|四阶|母题|music|score)/i.test(fullPath)) return false;

  const urlCombo = [item.referrer || '', item.finalUrl || '', item.url || ''].join(' ');
  const fromGeminiOrigin =
    /(gemini\.google\.com|googleusercontent\.com|usercontent\.google\.com|alkalimakersuite)/i.test(urlCombo) ||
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
      if (t.id && t.url && /(gemini\.google\.com|127\.0\.0\.1:3000|localhost:3000|flow\.google\.com)/i.test(t.url)) {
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
    sendResponse({ ok: true, version: '7.4.3' });
    return true;
  }

  if (msg.type === 'FLOW_DISCOVER_STEP_PROGRESS') {
    const sIdx = Number(msg.stopIndex) || 1;
    const sTot = Math.max(1, Number(msg.stopTotal) || 1);
    const found = Number(msg.foundSoFar) || 0;
    const scanPct = Math.min(28, Math.max(2, Math.round((sIdx / sTot) * 28)));
    const txt = `正在分段扫描唤醒 Google Flow 画布第 ${sIdx}/${sTot} 屏（已捕获 ${found} 条视频流）...`;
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
        version: '7.4.3',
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
        const cleaned = rawText.slice(firstBrace, lastBrace + 1).replace(/,\s*([}\]])/g, '$1');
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
            promptEn: String(s.flowPromptEn || s.promptEn || '').replace(/@ING_\d+\s*,?\s*/gi, '').trim(),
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

        const hubUrl = String(msg.hubUrl || 'http://127.0.0.1:3000').replace(/\/+$/, '');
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
            const existingLocal = allOpen.find((t) => t.id && t.url && /127\.0\.0\.1:3000|localhost:3000/i.test(t.url));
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
        let geminiTab = tabs.find((t) => t.id && t.url && /gemini\.google\.com/i.test(t.url));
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
