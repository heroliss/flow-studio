// Flow Studio Universal Visual Page Agent v4.1 (Anti-403 Live Signed-URL Refresh, Progressive Auto-Harvest & Precision Extend Engine)
// 核心支柱：防60s签名过期实时续签防403 + mat-sidenav-content全滚动扫描 + 逐幕即时落盘断点续收 + 真实<video>.duration完工验收
(function() {
  const AGENT_VER = '7.4.3';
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
  const isGeminiChatPage = /(^|\.)gemini\.google\.com$/i.test(location.hostname);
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
      const slice = txt.slice(firstBrace, lastBrace + 1).replace(/,\s*([}\]])/g, '$1');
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
            if (/\.(wav|mp3)\b/i.test(txt)) break;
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
            ).replace(/\s+/g, ' ').trim();
            if (!label || label.length > 220) continue;
            const hasAudioExt = /\.(wav|mp3)\b/i.test(label);
            const matchesHint =
              (expectedNar && label.includes(expectedNar)) ||
              (expectedBgm && label.includes(expectedBgm));
            if (!hasAudioExt && !matchesHint) continue;
            const audioMatch = label.match(/[^\s"'<>]+\.(?:wav|mp3)/i);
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

  const BAKED_CALIBRATION = {"calibratedHost":"flow.google.com","calibratedAt":"2026-12-11T00:00:00.000Z","inputAriaLabel":"您希望创作什么？","submitAriaLabel":"开始生成","submitIconSig":"lig:arrow_forward","plusAriaLabel":"在提示框中添加素材","modeAriaLabel":"设置触发器"};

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
    executionTrace.push(`[${ts}] ${stepMsg}`);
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
    const m = bg.match(/url\(["']?([^"')]+)["']?\)/i);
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
      const d = (firstPath.getAttribute('d') || '').replace(/\s+/g, ' ').trim().slice(0, 26);
      if (d) parts.push('path:' + d);
    }
    const firstRect = el.querySelector('svg rect');
    if (firstRect) {
      const w = Math.round(parseFloat(firstRect.getAttribute('width') || '0'));
      const h = Math.round(parseFloat(firstRect.getAttribute('height') || '0'));
      if (w > 0 && h > 0) parts.push(`rect:${w}x${h}`);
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
        pushTrace(`CDP真实点击 ${describeElementShort(el)} @(${c.x},${c.y})`);
        return true;
      }
    }
    if (typeof el.click === 'function') {
      el.click();
    } else {
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, view: window, detail: 1, clientX: c.x, clientY: c.y }));
    }
    pushTrace(`DOM降级点击 ${describeElementShort(el)} @(${c.x},${c.y})`);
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
    if (el.id && !/\d{5,}/.test(el.id)) {
      selector = '#' + CSS.escape(el.id);
    } else if (el.getAttribute('placeholder')) {
      selector = `${el.tagName.toLowerCase()}[placeholder="${el.getAttribute('placeholder').replace(/"/g, '\\"')}"]`;
    } else if (el.getAttribute('aria-label')) {
      selector = `${el.tagName.toLowerCase()}[aria-label="${el.getAttribute('aria-label').replace(/"/g, '\\"')}"]`;
    } else if (el.getAttribute('data-testid')) {
      selector = `[data-testid="${el.getAttribute('data-testid').replace(/"/g, '\\"')}"]`;
    } else if (!(el.getRootNode() instanceof ShadowRoot)) {
      const path = [];
      let cur = el;
      while (cur && cur.nodeType === 1 && cur !== document.documentElement && path.length < 20) {
        if (cur.id && !/\d{5,}/.test(cur.id)) {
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
            seg += `:nth-of-type(${siblings.indexOf(cur) + 1})`;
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
    return label ? `<${tag}> "${label}"` : `<${tag}>`;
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

  const isStealthFlowHost = /(^|.)flow.google.com$|labs.google/i.test(location.hostname);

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
    hoverTag.textContent = `点击绑定【${ROLE_LABELS[pickingRole] || pickingRole}】：${describeElementShort(resolved)}`;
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
        topBanner.innerHTML = `🔴 已录制第 <b>${recordedMacroSteps.length}</b> 步：${stepObj.desc} —— 选完后请在侧边栏点击「⏹ 保存录制」！`;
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

    showPageToast(`✅ 已成功绑定【${ROLE_LABELS[doneRole] || doneRole}】(${desc})！`, false);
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
      /\bx[1234]\b/.test(t) || t.includes('16:9') || t.includes('9:16') || sig.includes('rect:') ||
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
    if (/\b(active|selected|checked|is-active|is-selected|mat-button-toggle-checked|mdc-tab--active)\b/.test(cls)) return true;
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
    const ids = rawIds.trim().split(/\s+/).filter(Boolean);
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
      .replace(/\s+/g, ' ')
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
    } else if (!hasVideoSignal && /\bx[1234]\b/.test(fullText) && (sig.includes('rect:') || fullText.includes('crop_'))) {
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

    return { mode, ratio, rawText: ((modeBtn.textContent || '').replace(/\s+/g, ' ').trim() || sig).slice(0, 64) };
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
        error: `🛑 模式安全锁已拦截：当前队列正在执行【阶段① 生成参考图片】，但检测到网页右下角处于【视频模式 (${detected.rawText})】！已阻止点击发送，防止误生成视频！请先在网页切到图片模式（或用侧边栏录制“切图片”动作宏）。`
      };
    }
    if (expectedMediaType === 'video' && detected.mode === 'image') {
      return {
        safe: false,
        detected,
        error: `🛑 模式安全锁已拦截：当前队列正在执行【阶段② 生成分镜视频】，但检测到网页右下角仍处于【图片模式 (${detected.rawText})】！已阻止点击发送！请先切到视频模式（或用侧边栏录制“切视频”动作宏）。`
      };
    }
    return { safe: true, detected };
  }

  // 回放用户亲自录制的动作宏（每一步使用 CDP 硬件级真实鼠标点击）
  async function replayRecordedMacroSteps(steps, useCdp = true) {
    if (!Array.isArray(steps) || steps.length === 0) return { ok: false, reason: 'empty_macro' };
    pushTrace(`开始回放示教动作宏（共 ${steps.length} 步）`);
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
          pushTrace(`宏第${i + 1}步 [${s.desc}] 已处于选中态，智能跳过`);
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
        pushTrace(`宏第${i + 1}步按录制比例坐标点击 @(${px},${py})`);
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
        pushTrace(`模式与画幅均已就绪 (${beforeInfo.mode} · ${beforeInfo.ratio})，零点击跳过`);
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
            pushTrace(`打开设置触发器成功 (try=${tryIdx}, poll=${poll + 1})，检出 ${items.length} 个浮层可点控件`);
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
      pushTrace(`点击${traceLabel}: ${describeElementShort(target)}`);
      await smartHardwareOrDomClick(target, useCdp);
      await sleep(340);
      if (target.isConnected && !isControlAlreadySelected(target)) {
        const hostToggle = (target.closest && target.closest('mat-button-toggle, mat-option, mat-chip-option')) || null;
        if (!hostToggle || !isControlAlreadySelected(hostToggle)) {
          try {
            if (typeof target.click === 'function') {
              target.click();
              pushTrace(`DOM原生补点确认${traceLabel}: ${describeElementShort(target)}`);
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

        const mentionsImg = sigText.includes('图片') || sigText.includes('图像') || /\bimages?\b/.test(sigText) || sigText.includes('imagen') || sigText.includes('banana');
        const mentionsVid = sigText.includes('视频') || /\bvideos?\b/.test(sigText) || sigText.includes('veo') || sigText.includes('videocam');
        if (mentionsImg && mentionsVid) continue;

        const cleanVis = (
          (clickEl.getAttribute('aria-label') || '') ||
          readAriaLinkedText(clickEl) ||
          readAriaLinkedText(hostToggle) ||
          (hostToggle.textContent || '')
        ).replace(/\s+/g, ' ').trim().toLowerCase();
        const strippedText = (hostToggle.textContent || '')
          .replace(/\b(image|imagesmode|photo|photo_spark|add_photo_alternate|videocam|movie|smart_display|video_spark|check|arrow_drop_down)\b/gi, ' ')
          .replace(/\s+/g, ' ')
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
        pushTrace(`第${pass}轮打开设置触发器后未检出浮层控件`);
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
          await clickOverlayOptionReliable(mediaOpt, `媒体模式项 (${targetMode})`);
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
          await clickOverlayOptionReliable(ratioOpt, `目标画幅项 (${aspectRatio})`);
          controls = queryAllOpenOverlayControls();
        }
      }

      // 步骤 C：视频模式下尽量切为 15 秒（兼容 15秒 / 15 秒 / 15s）
      if (!wantImage && controls.length > 0) {
        const durOpt = controls.find((el) => {
          const t = (el.textContent || '').replace(/\s+/g, '').toLowerCase();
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

      pushTrace(`模式切换第${pass}轮复核: mode=${afterInfo.mode}, ratio=${afterInfo.ratio}, raw="${afterInfo.rawText}"`);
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
          return !hasVidChild && !sig.includes('videocam') && !sig.includes('play_circle') && !/\b\d{1,2}:\d{2}\b/.test(sig);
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
      return dur > 0 ? `${norm}#d=${dur}` : norm;
    }
    if (assetId) return `asset:${assetId}#d=${dur}`;
    if (poster) return `poster:${normalizeMediaUrl(poster) || poster}#d=${dur}`;
    return `dom_video_${indexFallback}_${dur}`;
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
    return bodyTxt.includes('时长超过 15 秒的视频无法编辑') || /videos?s+longers+thans+15s*s/i.test(bodyTxt);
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
      const txt = ((el.textContent || '').replace(/\s+/g, ' ').trim());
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
      const clean = (rawText || '').replace(/\s+/g, ' ').trim();
      const m = clean.match(/^\+?\s*(\d{1,2})\s*(秒|s|sec|seconds?)$/i);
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
      pushTrace(`自动匹配延续镜头直显时长选项: ${describeElementShort(bestDirect)}`);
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
        const txt = (b.textContent || '').replace(/\s+/g, ' ').trim();
        const sec = parsePureDurationSec(txt);
        const isTrigger = aria.includes('设置触发器') || aria.includes('settings trigger') || sec > 0;
        return isTrigger && sec > 0 && sec < Math.min(wantSec, 8);
      });

      if (durTriggerBtn) {
        const beforeDurTxt = (durTriggerBtn.textContent || '').replace(/\s+/g, ' ').trim();
        pushTrace(`检测到延续镜头默认时长胶囊为 "${beforeDurTxt}"，尝试点开优选更长档位 (8s/10s)...`);
        await smartHardwareOrDomClick(durTriggerBtn, useCdp);
        await sleep(360);

        const opened = getOpenFloatingOverlays(null);
        if (opened.length > 0) {
          const topOv = opened[opened.length - 1];
          const ovNodes = collectAllVisibleInteractiveNodes(topOv);
          let bestOpt = null;
          let bestOptScore = -1;
          for (const opt of ovNodes) {
            const txt = (opt.textContent || opt.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
            const sec = parsePureDurationSec(txt);
            const sc = scoreDurationCandidate(sec);
            if (sc > bestOptScore) {
              bestOptScore = sc;
              bestOpt = opt;
            }
          }
          if (bestOpt && bestOptScore > 0 && !isControlAlreadySelected(bestOpt)) {
            const targetOpt = resolveClickableActionTarget(bestOpt);
            pushTrace(`✅ 已将延续镜头单次时长从 "${beforeDurTxt}" 切换为优选档位: ${describeElementShort(targetOpt)}`);
            await smartHardwareOrDomClick(targetOpt, useCdp);
            await sleep(280);
          } else {
            pushTrace(`延续镜头时长菜单当前仅提供默认档位 ("${beforeDurTxt}")，保持默认继续`);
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

      pushTrace(`[详情页 主路径#${round}] 点击时间轴末尾「+ 添加片段」按钮: ${describeElementShort(addClipBtn)}`);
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
            const txt = ((n.textContent || '').replace(/\s+/g, ' ').trim()).slice(0, 40);
            return `"${txt}"${aria ? `[aria=${aria}]` : ''}${tip ? `[tip=${tip}]` : ''}`;
          })
          .join(' | ');
        pushTrace(`「+ 添加片段」弹出菜单项 (${popupPool.length}): [${popDesc}]`);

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
          pushTrace(`✅ 在时间轴「+」菜单精准命中「延续镜头」 (score=${bestScore}): ${describeElementShort(clickTarget)}`);
          await smartHardwareOrDomClick(clickTarget, useCdp);
          const mountedInp = await waitUntilExtendComposerMounted(7);
          await trySelectExtendDurationIfVisible(targetDurationSec, useCdp);
          const curInp = mountedInp || autoFindInput(bindings && bindings.input);
          if (curInp && !isInPlaceVideoEditInput(curInp)) {
            const curInpAria = curInp.getAttribute('aria-label') || curInp.getAttribute('placeholder') || '';
            pushTrace(`点击「延续镜头」后底部输入框已解锁就绪: "${curInpAria || '接下来呢？'}"`);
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
          pushTrace(`✅ 点击「+ 添加片段」后底部输入栏已从 "${beforeInpAria || '超15s只读态'}" 切换为续接态 ("${afterInpAria}")！`);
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
      pushTrace(`[详情页 Layer2] 命中纯净「延续镜头」按钮: ${describeElementShort(extBtn)}`);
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
      pushTrace(`[详情页 Layer3] 右键点击时间轴片段条探测「延续镜头」菜单 @(${rx},${ry})`);
      await askBackground({ type: 'CDP_REAL_RIGHT_CLICK', x: rx, y: ry });
      await sleep(420);
      extBtn = findVisibleExtendButton(bindings && bindings.extend);
      if (extBtn) {
        pushTrace(`✅ 从时间轴右键菜单命中「延续镜头」: ${describeElementShort(extBtn)}`);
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
        const txt = ((n.textContent || '').replace(/\s+/g, ' ').trim()).slice(0, 32);
        const aria = n.getAttribute('aria-label') || '';
        return `<${n.tagName.toLowerCase()}>"${txt}"${aria ? `[aria=${aria}]` : ''}@(${c.x},${c.y})`;
      });
    if (timelineChips.length > 0) {
      pushTrace(`时间轴与输入区非button胶囊取证 (${timelineChips.length}): ${timelineChips.join(', ')}`);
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
          pushTrace(`按最新出片指纹精确锁定新幕视频海报卡 @(${tc.x},${tc.y})，正在悬停唤醒...`);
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
        /\b\d{1,2}:\d{2}\b/.test(sig) ||
        /\b(15|10|8|5)\s*(s|sec|秒)\b/i.test(sig)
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
      pushTrace(`主画布未检出已挂载 <video>，正在悬停唤醒最新视频海报卡 @(${tc.x},${tc.y})...`);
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
        pushTrace(`主画布直接检出延续镜头/延长键: ${describeElementShort(extBtn)}`);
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

        pushTrace(`锁定紧致目标视频卡: <${cardEl.tagName.toLowerCase()}> @(${Math.round(cr.left)},${Math.round(cr.top)}) ${Math.round(cr.width)}x${Math.round(cr.height)}`);

        // 步骤 2A：CDP 真实鼠标悬停视频卡中心，检查卡片悬浮工具栏是否直接带延续镜头/延长按钮
        const hc = getCenterCoords(videoEl);
        if (useCdp) {
          await askBackground({ type: 'CDP_REAL_HOVER', x: hc.x, y: hc.y });
          await sleep(320);
        }
        extBtn = findVisibleExtendButton(bindings.extend);
        if (extBtn) {
          pushTrace(`悬停视频卡直接检出延续镜头按钮: ${describeElementShort(extBtn)}`);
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
          pushTrace(`点击视频卡内详情入口: ${describeElementShort(detailEntryBtn)}`);
          await smartHardwareOrDomClick(detailEntryBtn, useCdp);
          await sleep(920);
        }

        // 步骤 2C：避开正中央 play_circle 播放按钮与边角按钮，点击视频缩略图安全热区进入详情页（实测 <flow-grid-tile-container> @(357,204) 100% 直达详情页！）
        if (!isVideoDetailViewOpen(baselineHref, baselineVideoW, bindings)) {
          const safePt = pickSafeCardDetailClickPoint(videoEl, cardEl);
          pushTrace(`点击视频缩略图非播放键区进入详情 @(${safePt.x},${safePt.y})`);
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
          pushTrace(`双击视频缩略图安全热区进入详情 @(${safePt.x},${safePt.y})`);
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
            pushTrace(`点开视频卡片更多菜单 (more_vert): ${describeElementShort(moreBtns[0])}`);
            await smartHardwareOrDomClick(moreBtns[0], useCdp);
            await sleep(460);
            extBtn = findVisibleExtendButton(bindings.extend);
            if (extBtn) {
              pushTrace(`✅ 从卡片更多菜单命中延长项: ${describeElementShort(extBtn)}`);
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
                pushTrace(`从更多菜单进入视频详情/场景页: ${describeElementShort(openDetailMenuItem)}`);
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
        const txt = ((b.textContent || '').replace(/\s+/g, ' ').trim()).slice(0, 22);
        const aria = b.getAttribute('aria-label') || '';
        const tip = readAriaLinkedText(b);
        return `"${txt}"${aria ? `[aria=${aria}]` : ''}${tip ? `[tip=${tip}]` : ''}@(${c.x},${c.y})`;
      });
    pushTrace(`当前工作区可见按钮取证 (${visibleWorkspaceBtns.length}): ${visibleWorkspaceBtns.join(', ')}`);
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
      pushTrace(`返回主画布点击详情页退出按钮: ${describeElementShort(backBtn)}`);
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
    const re = /\b(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\b/g;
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
        const raw = (n.textContent || '').replace(/\s+/g, ' ').trim();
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
          /^(?:生成中|渲染中|处理中|generating|rendering|creating|extending)?\s*\d{1,2}\s*%$/i.test(raw) ||
          (raw.length <= 28 && /^(?:generating|creating|extending\s+clip|rendering|queued)(?:\s*\.\.\.|…|\s+\d{1,2}\s*%)?$/i.test(raw))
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
      const cText = String((cNode.innerText || cNode.textContent) || '').replace(/\s+/g, ' ').trim();
      if (!cText) continue;
      const hitAntibot = /异常活动|扩展程序可能会导致问题|退还本次生成的费用|unusual\s+activity|extensions\s+that\s+modify|refund.*generation/i.test(cText);
      const hitGenFail =
        hitAntibot ||
        /违反.*政策|无法生成|生成失败|创建失败|请求失败|violat.*policy|failed\s+to\s+generate|generation\s+failed|couldn't\s+generate/i.test(cText);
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
      const norm = (txt || '').replace(/\s+/g, ' ').trim();
      if (!norm) return true;
      if (
        /时长超过\s*15\s*秒|超过\s*15\s*秒的视频无法编辑|无法编辑.*剪辑|剪辑至\s*15\s*秒|剪辑至时长上限|自动剪辑/i.test(norm) ||
        /longer\s+than\s+15\s*(s|sec|seconds)|cannot\s+be\s+edited|can't\s+be\s+edited|trim.*15\s*(s|sec|seconds)|auto[-\s]?trim/i.test(norm) ||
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
    if (progressBarsAndSpinners.length > 0) generatingSignals.push(`progress_bar:${progressBarsAndSpinners.length}`);
    if (shimmerNodes.length > 0) generatingSignals.push(`shimmer:${shimmerNodes.length}`);
    if (hasProgressText) generatingSignals.push(`status_text:${matchedProgressStatus}`);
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

    pushTrace(`填入文本完成 (method=${(fillRes && fillRes.method) || 'fallback'}, cdp=${Boolean(fillRes && fillRes.cdpAvailable)}, len=${actualNow.length})`);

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
        ? `${describeElementShort(submitBtn)} @(${getCenterCoords(submitBtn).x},${getCenterCoords(submitBtn).y})`
        : '未找到最右侧发送键';
      lastSubmitEnabled = isButtonEnabled(submitBtn);
      pushTrace(`准备点击发送键 [attempt=${attempt}]: ${lastSubmitDesc}, enabled=${lastSubmitEnabled}`);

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
            pushTrace(`✅ 提交已被网页成功接收 (attempt=${attempt}, stage=${stage})`);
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
      pushTrace(`❌ 网页弹出错误提示: ${snapFinal.pageErrorText}`);
      return {
        accepted: false,
        failedMicroStep: 'submit_verify',
        errorCode: 'PAGE_ALERT_ERROR',
        cdpAvailable: lastCdpAvailable,
        cdpReason: lastCdpReason,
        error: `网页弹出错误提示：“${snapFinal.pageErrorText}”`
      };
    }

    const errCode = !lastSubmitEnabled ? 'SUBMIT_DISABLED' : 'SUBMIT_NO_RESPONSE';
    const stateHint = !lastSubmitEnabled
      ? `发送键 [${lastSubmitDesc}] 仍处于灰态未亮起 ${cdpNote}`
      : `已点击发送键 [${lastSubmitDesc}] 但网页未接收提示词 ${cdpNote}`;

    pushTrace(`❌ 提交校验未通过 (${errCode}): ${stateHint}`);
    return {
      accepted: false,
      failedMicroStep: 'submit_verify',
      errorCode: errCode,
      cdpAvailable: lastCdpAvailable,
      cdpReason: lastCdpReason,
      error: `提交校验未通过：${stateHint}`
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
        text: ((el.textContent || '').replace(/\s+/g, ' ').trim()).slice(0, 48),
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
            const txt = ((cb.textContent || '').replace(/\s+/g, ' ').trim()).slice(0, 22);
            return `${txt}${aria ? `[aria=${aria}]` : ''}${tip ? `[tip=${tip}]` : ''}`;
          });
        return {
          index: idx,
          wrapperTag: (card.tagName || '').toLowerCase(),
          durationSec: Number.isFinite(v.duration) && v.duration > 0 ? Math.round(v.duration * 10) / 10 : 0,
          text: ((card.textContent || '').replace(/\s+/g, ' ').trim()).slice(0, 48),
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
      topBanner.innerHTML = `🔴 示教录制已开启：请像平时一样在网页上亲自操作【<span style="color:#FDA4AF;">${labelMap[recordingMacroKey] || recordingMacroKey}</span>】，完成后点侧边栏「⏹ 保存录制」！`;
      sendResponse({ ok: true });
      return true;
    }

    if (msg.type === 'STOP_MACRO_RECORD') {
      const steps = recordedMacroSteps.slice();
      const key = recordingMacroKey;
      stopMacroRecordMode();
      showPageToast(`✅ 已保存示教动作宏（共 ${steps.length} 步真实点击）！`, false);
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
      topBanner.innerHTML = `🎯 Flow Studio 点选已激活：请左键点击本网页的【<span style="color:#38BDF8;">${ROLE_LABELS[msg.role] || msg.role}</span>】${extraTip}（按 Esc 取消）`;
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
              ? `✅ 当前已是【${modeLabel}】，免切换直接继续！`
              : res.usedMacro
              ? `▶️ 已按您的示教录制精准切换至【${modeLabel}】！`
              : `⚙️ 已将网页模式切换为：【${modeLabel}】`;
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
          submitReport = `${describeElementShort(submitBtn)} @(${sc.x},${sc.y}) [${enabled ? '✅已成功点亮可发送' : '⚠️仍处于disabled灰态'}]`;
          const prev = submitBtn.style.outline;
          submitBtn.style.outline = '3px solid #F59E0B';
          setTimeout(() => { submitBtn.style.outline = prev; }, 1800);
        }

        showPageToast(
          enabled
            ? `✅ 自检完美通过！发送键已亮起并橙框锁定，当前模式识别为：${modeInfo.mode}`
            : `⚠️ 文字已填入，但发送键未亮起：${submitReport}`,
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
            pushTrace(`检测到当前胶囊为 ${currentDetectedMode.mode}·${currentDetectedMode.ratio}，自动切换至目标 ${expectedMediaType}·${msg.aspectRatio || '16:9'}...`);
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
        .replace(/\s+/g, ' ')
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

          showPageToast(`✅ 已从 Google Flow 完整识别到 ${discovered.length} 条成片视频，正在高速直传工作台合成...`, false);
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
