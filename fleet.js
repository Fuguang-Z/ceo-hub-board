/* 天枢主脑全域三端实时指挥台（D45 + D72 v3.2 · 24h 常驻云主脑 & 亚秒级长轮询版）
 * 单一入口、三端同源（电脑 / 国行 iPhone PWA / Apple Watch）：
 * 1. 有界版本长轮询（since + waitMs<=8000）+ 页面可见性自适应省电重连，派单与流式步骤 <200ms 实时响应；
 * 2. 24h 常驻云枢主脑在线接管：电脑开机热协同，电脑关机由 NAS 主脑秒答只读态势并预分诊托管待机写单；
 * 3. 快捷指令胶囊、节点一键定向、剪贴板粘图/拖拽附件、草稿防丢、结构化步骤时间轴、审批顺延、孤儿锁自愈与 Bark 加密推送自检。
 */
(() => {
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const isPrivateHost = () => !window.DASHBOARD?.public && /^(127\.0\.0\.1|localhost|100\.\d+\.\d+\.\d+|.*\.ts\.net)$/.test(location.hostname);
  const isLocalHost = () => /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
  const MAX_FILES = 8, MAX_SIZE = 15 * 1024 * 1024;
  const ACCEPT = "image/*,.pdf,.xlsx,.xls,.csv,.docx,.txt,.md,.zip";
  const LEGACY_DRAFT_KEY = "tianshu-fleet-draft-v32";
  const AGENT_NAMES = { deepseek: "DeepSeek", claude: "Claude", codex: "Codex", gemini: "Gemini", all: "全部 AI" };
  const CMD_STATUS = { pending: "待回复", answered: "已回复", failed: "调用失败", done: "已完成" };
  const CMD_FAIL_RE = /^（(?:DeepSeek (?:返回 \d+|返回空结果|暂时连不上)|NAS 上还没有配置 DeepSeek 密钥)/;
  function effectiveCmdStatus(c) {
    if (!c) return "pending";
    if (c.status === "done" || c.status === "failed") return c.status;
    const replies = Array.isArray(c.replies) ? c.replies : [];
    const last = replies[replies.length - 1];
    if (last && (last.failed === true || CMD_FAIL_RE.test(String(last.text || "")))) return "failed";
    return c.status || "pending";
  }

  const PC_STEPS = ["1 认领租约", "2 同步闸门", "3 主脑执行", "4 收工核验", "5 交付归档"];
  const CLOUD_STEPS = ["1 主脑接单", "2 全域检索推理", "3 即时回执"];

  const QUICK_RECIPES = [
    { label: "全域态势速报", prompt: "全域态势速报：汇报当前三节点连接状态、在办队列、待拍板与信箱待办工单", target: "NAS", mode: "readonly" },
    { label: "未归档接续卡盘点", prompt: "盘点当前 handoff 目录下未归档的接续卡清单并给出优先闭环建议", target: "auto", mode: "readonly" },
    { label: "跑中枢核心单测", prompt: "运行一次天枢全域指挥台与工作台核心单元测试（unittest）并汇报结果", target: "auto", mode: "write" },
    { label: "近 24h 项目变更", prompt: "检查双机各登记业务项目近 24 小时的文件改动与未收工记录", target: "auto", mode: "readonly" },
    { label: "本机配置只读核查", prompt: "只读查阅本机天枢配置、分流规则模板与最新勘合卡片状态", target: "auto", mode: "readonly" },
    { label: "今日空仓登记", prompt: "今日空仓", target: "auto", mode: "auto" },
  ];

  const TRADING_REPLIES = [
    [/^已写入原表（写前已备份），(?:同批仓位(?:建议及)?判定已就绪[；。])?扶摇当日数据已刷新。/m, "已写入原表，扶摇已刷新"],
    [/^已写入原表（写前已备份），(?:同批仓位(?:建议及)?判定已就绪[；。])?扶摇当日数据4 分钟内还没刷新/m, "已写入原表，扶摇暂未刷新，详见回执"],
    [/^(?:今日截图未入表，|今日截图处理失败，原表未改：|今日空仓未入表，|今日空仓处理失败，原表未改：|今日试填通过，但写原表被安全检查拦下，)/, "流水线未能入表，详见回执"],
    [/^(?:截图校验已通过；正在等待当日市场收盘数据，|已登记今日空仓锚点.*正在等待当日市场收盘数据，)/, "等待当日市场收盘数据，齐备后自动处理", true],
    [/^试填校验已全过；原表.*等静止后自动写入，/, "等待原表静止，之后自动写入", true],
  ];

  const ICON = {
    nas: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><circle cx="7.5" cy="7" r="1" fill="currentColor"/><circle cx="7.5" cy="17" r="1" fill="currentColor"/></svg>`,
    pc: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 20h8M12 16v4"/></svg>`,
    laptop: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/></svg>`,
    pulse: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h4l2.5-6 4 12 2.5-6H21"/></svg>`,
    stop: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>`,
    watch: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="6" width="10" height="12" rx="3"/><path d="M9 6V3h6v3M9 18v3h6v-3"/></svg>`,
    bolt: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/></svg>`,
    copy: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
    reply: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 17l-5-5 5-5"/><path d="M4 12h11a5 5 0 0 1 5 5v3"/></svg>`,
    image: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 15l-5-5L5 20"/></svg>`,
    doc: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/></svg>`,
    target: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/></svg>`,
  };

  let hostEl = null;
  let filesBase = "";
  const state = {
    overview: null,
    stateVersion: 0,
    streamOnline: false,
    streamGen: 0,
    refreshInFlight: null,
    cmdItems: [],
    lastCmdFetchMs: 0,
    hops: null,
    showGuide: false,
    watchSummary: null,
    barkTesting: false,
    filter: "all",
    searchQuery: "",
    focusedTaskId: "",
    scrolledTaskId: "",
    busy: false,
    feedback: "",
    loadError: "",
    pollTimer: null,
    tickTimer: null,
    abortCtrl: null,
    mounted: false,
    boundEl: null,
    shellBuilt: false,
    lastFeedDigest: "",
    visibleCount: 15,
    picked: [],
    deleting: new Set(),
    retrying: new Set(),
    deleteErrors: new Map(),
    openedResults: new Set(),
    openedEvents: new Set(),
    openedReplies: new Set(),
  };

  const isImg = (n) => /\.(png|jpe?g|webp|gif)$/i.test(n);
  const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  const cmdLogo = () => window.TianShuScenes?.logo
    ? window.TianShuScenes.logo("cmd")
    : '<div class="ts-head-logo" data-logo="cmd" aria-hidden="true"></div>';

  function detectClientSource() {
    const ua = navigator.userAgent || "";
    if (/Watch/i.test(ua)) return "watch";
    if (/iPhone/i.test(ua)) return "iphone";
    if (/iPad/i.test(ua)) return "ipad";
    return "web";
  }

  const activeGetControllers = new Set();

  function _isLongPollPath(path) {
    try {
      const origin = (window.location && window.location.origin && window.location.origin !== "null")
        ? window.location.origin : "http://localhost";
      const u = new URL(String(path || ""), origin);
      const w = u.searchParams.get("waitMs") ?? u.searchParams.get("wait");
      return w !== null && Number(w) > 0;
    } catch {
      return /[?&](?:waitMs|wait)=/.test(String(path || ""));
    }
  }

  async function api(method, path, body, extraHeaders = {}, signal = undefined) {
    const headers = Object.assign({ "X-CEO-Hub": "1" }, extraHeaders);
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const upperMethod = String(method || "GET").toUpperCase();
    const isRead = upperMethod === "GET";
    const isLongPoll = isRead && _isLongPollPath(path);
    const timeoutMs = isLongPoll ? 60000 : (isRead ? 15000 : 80000);
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    let timer = null;
    let timedOut = false;
    let pagehideAborted = false;
    const onExternalAbort = () => { if (ctrl && !ctrl.signal.aborted) ctrl.abort(); };
    if (signal) {
      if (signal.aborted) onExternalAbort();
      else signal.addEventListener("abort", onExternalAbort, { once: true });
    }
    const pagehideEntry = ctrl ? { abortForPagehide: () => { pagehideAborted = true; if (!ctrl.signal.aborted) ctrl.abort(); } } : null;
    if (ctrl) {
      if (isRead && pagehideEntry) activeGetControllers.add(pagehideEntry);
      timer = setTimeout(() => { timedOut = true; if (!ctrl.signal.aborted) ctrl.abort(); }, timeoutMs);
    }
    try {
      const r = await fetch(path, {
        method: upperMethod,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: ctrl ? ctrl.signal : signal,
      });
      let j = null;
      if (typeof r.text === "function") {
        const raw = await r.text();
        try {
          j = raw ? JSON.parse(raw) : null;
        } catch {
          j = null;
        }
      } else if (typeof r.json === "function") {
        j = await r.json().catch(() => null);
      }
      if (!r.ok) {
        throw new Error((j && !Array.isArray(j) && (j.error || j.message)) || `请求失败（HTTP ${r.status}）`);
      }
      if (!j || typeof j !== "object" || (!isRead && Array.isArray(j))) {
        throw new Error(`服务端返回非预期 JSON 响应（HTTP ${r.status}）`);
      }
      if (!Array.isArray(j) && j.ok === false) {
        throw new Error(j.error || j.message || `请求失败（HTTP ${r.status}）`);
      }
      return j;
    } catch (err) {
      if (pagehideAborted) {
        const ae = new Error("页面离场已取消读取请求");
        ae.name = "AbortError";
        throw ae;
      }
      if (timedOut && ctrl && ctrl.signal.aborted && !(signal && signal.aborted)) {
        throw new Error(isRead ? "请求超时，请稍后重试" : "写请求超时（服务端可能仍在处理，请刷新核对结果，勿盲目重发）");
      }
      throw err;
    } finally {
      if (timer !== null) clearTimeout(timer);
      if (pagehideEntry) activeGetControllers.delete(pagehideEntry);
      if (signal) signal.removeEventListener("abort", onExternalAbort);
    }
  }
  window.addEventListener("pagehide", () => {
    for (const entry of activeGetControllers) { try { entry.abortForPagehide(); } catch {} }
    activeGetControllers.clear();
  });

  if (isLocalHost()) {
    const pingReq = window.__tsPingPromise || (window.__tsPingPromise = api("GET", "/api/ping").catch((err) => {
      window.__tsPingPromise = null;
      throw err;
    }));
    pingReq.then((j) => { filesBase = j.nas || ""; }).catch(() => {});
  }

  const fileUrl = (c, i) => `${filesBase}/api/cmd/${encodeURIComponent(c.id)}/files/${i}`;
  const replyKey = (c, r, i) => `${c.id}#${r.at}#${r.by}#${i}`;
  const previewText = (text) => {
    const lines = String(text || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    const line = lines.find((s) => !/^[|#>]/.test(s) && !/^[-*+]\s/.test(s)) || lines[0] || "";
    return line.replace(/\*\*/g, "").replace(/^#+\s*/, "").slice(0, 84);
  };

  function parseDeepLinkTask(queryOrHash) {
    const raw = String(queryOrHash || location.hash || "");
    const m = raw.match(/(?:^|[?&])task=(T-[A-Za-z0-9-]+)/);
    if (m && m[1]) {
      state.focusedTaskId = m[1];
      state.openedResults.add(m[1]);
      state.openedEvents.add(m[1]);
    }
  }

  function tradingStatus(c) {
    const t = new Date(String(c.at || "").replace(" ", "T") + ":00+08:00").getTime();
    const recent = Number.isFinite(t) && (Date.now() - t < 15 * 60 * 1000);
    for (let i = (c.replies || []).length - 1; i >= 0; i--) {
      const reply = c.replies[i];
      if (reply.by !== "DeepSeek") continue;
      const match = TRADING_REPLIES.find(([pattern]) => pattern.test(reply.text));
      if (match) {
        const [, message, waiting = false] = match;
        return { message, poll: waiting && recent };
      }
    }
    return { message: recent ? "等待流水线回执…" : "暂未收到流水线结果，可点刷新查看", poll: recent };
  }

  function pillClass(status) {
    if (["ready", "completed", "ok", "done", "answered"].includes(status)) return "ok";
    if (["running", "syncing_gate", "verifying", "finishing", "leased", "claimed", "queued", "pending"].includes(status)) return "run";
    if (["awaiting_approval", "wait_for_pc", "human_active", "warn", "suspended_orphaned", "cancelling"].includes(status)) return "warn";
    if (["failed", "err"].includes(status)) return "err";
    return "muted";
  }

  function deviceIcon(machine) {
    if (machine === "NAS") return ICON.nas;
    if (machine.includes("LAPTOP")) return ICON.laptop;
    return ICON.pc;
  }

  function fmtDuration(sec) {
    const s = Math.max(0, Math.floor(Number(sec || 0)));
    if (s < 60) return `${s}秒`;
    const m = Math.floor(s / 60);
    return m < 60 ? `${m}分${s % 60}秒` : `${Math.floor(m / 60)}时${m % 60}分`;
  }

  function projectOptions() {
    const list = [{ id: "ceo-hub", name: "天枢中枢 (ceo-hub)" }];
    for (const a of (window.DASHBOARD?.agents || [])) {
      if (a.id && !list.some((x) => x.id === a.id)) {
        list.push({ id: a.id, name: `${a.name.split("·")[0].trim()} (${a.id})` });
      }
    }
    return list;
  }

  function projectLabel(id) {
    if (!id) return "全域默认分支";
    const hit = projectOptions().find((p) => p.id === id);
    return hit ? hit.name : id;
  }

  // ── 主脑自动意图路由引擎（支持 24h 云主脑快答与电脑离线智能托管）──
  function inferMasterRoute(promptText, pickedFiles, overrides = {}) {
    const text = String(promptText || "").trim();
    const ovRoute = overrides.route || "auto";
    const ovMode = overrides.mode || "auto";
    const ovProject = overrides.project || "auto";
    const devices = state.overview?.devices || [];
    const findDev = (m) => devices.find((d) => d.machine === m);
    const isOnline = (m) => Boolean(findDev(m)?.online);
    const canAccept = (m) => Boolean(findDev(m)?.canAccept);
    const brainLabel = state.overview?.cloudBrain?.label || "NAS 24h 云枢主脑";

    if (ovRoute.startsWith("inbox:")) {
      const to = ovRoute.slice(6);
      return {
        workflow: "inbox",
        to,
        label: `指定跨端留言 -> 投递至 ${AGENT_NAMES[to] || to}`,
      };
    }

    if (ovRoute === "auto") {
      if (pickedFiles.length > 0) {
        const mention = text.match(/@(codex|claude|gemini|deepseek)/i);
        const to = mention ? mention[1].toLowerCase() : "deepseek";
        const isTrade = /(交易|持仓|成交|收入明细|空仓|截图|入表)/.test(text);
        return {
          workflow: "inbox",
          to,
          label: isTrade
            ? `交易截图/附件流水线 -> 自动交 ${AGENT_NAMES[to]} 识图并触发入表`
            : `多模态附件流（${pickedFiles.length} 个文件）-> 自动交 ${AGENT_NAMES[to]} 处理`,
        };
      }
      const explicitAt = text.match(/^(?:@|发给\s*|留言给\s*)(deepseek|codex|claude)\b/i);
      if (explicitAt) {
        const to = explicitAt[1].toLowerCase();
        return {
          workflow: "inbox",
          to,
          label: `定向留言流 -> 投递至 ${AGENT_NAMES[to]}`,
        };
      }
      if (/(^今日空仓$|交易截图入表|收入明细今日)/.test(text)) {
        return {
          workflow: "inbox",
          to: "deepseek",
          label: "交易入表流水线 -> 自动交 DeepSeek 登记锚点并唤醒流水线",
        };
      }
    }

    let project = ovProject !== "auto" ? ovProject : "";
    if (!project) {
      if (/(技术标|标书|场布|施工平面|临建|塔吊|cad|dwg|八局|bid)/i.test(text)) project = "engineering";
      else if (/(论文|毕业|开题|知网|文献|中期|答辩|thesis|cnki)/i.test(text)) project = "thesis";
      else if (/(扶摇|观澜|a股|股票|大盘|行情|选股|k线|周期复盘|持仓分析)/i.test(text)) project = "invest";
      else if (/(协同|项目部|制度|模板|collab)/i.test(text)) project = "collab";
      else if (/(轻体|体检|饮食|运动|年度计划|体重)/i.test(text)) project = "annual";
      else if (/(天枢|中枢|单测|单侧|单元测试|测试|nas|守护|分流|tailscale|clash|勘合|接续|启明|fleet|workbench)/i.test(text)) project = "ceo-hub";
    }

    let mode = ovMode !== "auto" ? ovMode : "readonly";
    if (ovMode === "auto") {
      const explicitReadonly = /(只读|不要改|不改文件|别改|仅查看|仅检查|只查|跑一次单测|跑一次单侧|跑单测|单测验证|单侧验证|态势速报|盘点)/.test(text);
      const writeIntent = /(修改|改动|改一下|重构|修复|修一下|新增|创建|新建|生成|编写|写一份|写个|更新|升级|删除|清理|提交|推送|部署|上线|同步|写入|保存)/.test(text);
      mode = (writeIntent && !explicitReadonly) ? "write" : "readonly";
    }
    if (ovRoute === "NAS" && mode === "write") {
      mode = "readonly";
    }

    const isFastCloudQuery = mode === "readonly" && /(全域态势|三节点状态|哪台电脑在线|谁在线|设备状态|连接情况|五跳自检|链路自检|云枢状态|待拍板汇总|天枢态势速报)/.test(text);
    let target = ovRoute !== "auto" ? ovRoute : "auto";
    let targetHint = "";

    if (target === "auto") {
      if (isFastCloudQuery) {
        target = "NAS";
        targetHint = `24h 云枢主脑秒回（${brainLabel}）`;
      } else if (project === "thesis" && isOnline("LAPTOP-TA4NV3JN")) {
        target = "LAPTOP-TA4NV3JN";
        targetHint = "自动路由至笔记本（论文环境在线）";
      } else if (project === "engineering" && isOnline("DESKTOP-PL13824")) {
        target = "DESKTOP-PL13824";
        targetHint = "自动路由至台式机（工程/CAD 环境在线）";
      } else if (canAccept("DESKTOP-PL13824")) {
        targetHint = "自动唤醒台式机（<200ms 秒领）";
      } else if (canAccept("LAPTOP-TA4NV3JN")) {
        targetHint = "自动唤醒笔记本（<200ms 秒领）";
      } else if (isOnline("DESKTOP-PL13824") || isOnline("LAPTOP-TA4NV3JN")) {
        targetHint = mode === "readonly"
          ? `电脑当前在忙 -> 由 ${brainLabel} 秒级兜底`
          : "在线电脑忙碌/人在场 -> 入队后弹出手机拍板或排队接力";
      } else {
        targetHint = mode === "readonly"
          ? `双电脑离线 -> 由 ${brainLabel} 24h 直接秒办`
          : "双电脑离线 -> 云枢 24h 预分诊并托管待机（电脑开机 1s 自动认领）";
      }
    } else {
      targetHint = target === "DESKTOP-PL13824"
        ? (isOnline("DESKTOP-PL13824") ? "锁定台式机（在线即领）" : "锁定台式机（离线待机托管）")
        : target === "LAPTOP-TA4NV3JN"
          ? (isOnline("LAPTOP-TA4NV3JN") ? "锁定笔记本（在线即领）" : "锁定笔记本（离线待机托管）")
          : `指定 NAS 24h 云枢主脑（${brainLabel}）`;
    }

    const modeText = mode === "write" ? "全流程写任务（同步闸门 + 排他锁）" : "只读分析与验证（零副作用）";
    return {
      workflow: "fleet",
      target,
      mode,
      project,
      label: `主脑路由：${modeText} | 分支「${projectLabel(project)}」 | ${targetHint}`,
    };
  }

  function currentOverrides() {
    if (!hostEl) return { route: "auto", mode: "auto", project: "auto" };
    return {
      route: hostEl.querySelector("#fl-target")?.value || "auto",
      mode: hostEl.querySelector("#fl-mode")?.value || "auto",
      project: hostEl.querySelector("#fl-project")?.value || "auto",
    };
  }

  function updateRoutePreview() {
    if (!hostEl) return;
    const el = hostEl.querySelector("#fl-route-preview");
    if (!el) return;
    const prompt = hostEl.querySelector("#fl-prompt")?.value || "";
    const overrides = currentOverrides();
    if (!prompt.trim() && !state.picked.length && overrides.route === "auto" && overrides.mode === "auto" && overrides.project === "auto") {
      const brain = state.overview?.cloudBrain?.label || "24h 云枢常驻主脑";
      el.textContent = `主脑待命（${brain}）：直接输入目标、点选上方快捷胶囊或粘贴截图，24h 全天候即时反馈`;
      return;
    }
    el.textContent = inferMasterRoute(prompt, state.picked, overrides).label;
  }

  function renderPickedFiles() {
    if (!hostEl) return;
    const box = hostEl.querySelector("#fl-picked-list");
    if (!box) return;
    if (!state.picked.length) {
      box.innerHTML = "";
      return;
    }
    box.innerHTML = `<ul class="cmd-picked">${state.picked.map((f, i) => `<li><span class="fl-file-ic">${isImg(f.name) ? ICON.image : ICON.doc}</span>${esc(f.name)} <small>${kb(f.size)}</small>
      <button type="button" class="cmd-x" data-act="unpick" data-i="${i}" aria-label="移除附件">×</button></li>`).join("")}</ul>`;
  }

  function renderProgressRail(task) {
    const isCloud = task.assignedMachine === "NAS" || (task.target === "NAS" && !task.assignedMachine);
    const labels = isCloud ? CLOUD_STEPS : PC_STEPS;
    const total = Math.max(1, Number(task.stepTotal || labels.length));
    const idx = Number(task.stepIndex || 0);
    const failed = ["failed", "cancelled", "expired_archived"].includes(task.status);
    const paused = ["awaiting_approval", "wait_for_pc", "suspended_orphaned"].includes(task.status);
    const segs = [];
    const lbls = [];
    for (let i = 1; i <= total; i++) {
      let cls = "fl-seg";
      let lCls = "fl-step-lbl";
      if (failed && i === Math.max(1, idx)) cls += " err";
      else if (task.status === "completed" || i < idx) { cls += " done"; lCls += " is-done"; }
      else if (i === idx) { cls += paused ? " warn" : " active"; lCls += " is-curr"; }
      else if (idx === 0 && i === 1 && paused) { cls += " warn"; lCls += " is-curr"; }
      segs.push(`<span class="${cls}"></span>`);
      lbls.push(`<span class="${lCls}">${esc(labels[i - 1] || `步骤 ${i}`)}</span>`);
    }
    return `<div class="fl-steps-wrap" style="--fl-steps:${total}" aria-label="执行进度 ${idx}/${total}">
      <div class="fl-rail">${segs.join("")}</div>
      <div class="fl-step-labels">${lbls.join("")}</div>
    </div>`;
  }

  function parseTs(str) {
    if (!str) return 0;
    const s = String(str).trim();
    const norm = s.includes("T") ? s : s.replace(" ", "T") + (s.length <= 16 ? ":00+08:00" : "");
    const t = Date.parse(norm);
    return Number.isFinite(t) ? t : 0;
  }

  function buildLocalPcItems() {
    const ch = window.DASHBOARD?.changes || {};
    const out = [];
    const seen = new Set();
    for (const o of (ch.open || [])) {
      const id = `local-open-${o.machine || ""}-${o.project || ""}-${o.t || ""}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({
        kind: "local",
        id,
        ts: parseTs(o.t),
        data: {
          status: "running",
          statusLabel: "电脑在办",
          machine: o.machine || "电脑",
          agent: o.agent || "",
          project: o.project || "",
          at: String(o.t || "").slice(0, 16).replace("T", " "),
          text: o.note || o.text || "正在本机执行开工任务",
        },
      });
    }
    for (const t of (ch.tasks || []).slice(0, 20)) {
      if (t.event !== "end") continue;
      const id = `local-end-${t.machine || ""}-${t.t || ""}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({
        kind: "local",
        id,
        ts: parseTs(t.t),
        data: {
          status: "completed",
          statusLabel: "已收工",
          machine: t.machine || "电脑",
          agent: t.agent || "",
          project: t.project || "",
          at: String(t.t || "").slice(0, 16).replace("T", " "),
          text: t.text || "已完成收工",
        },
      });
    }
    return out;
  }

  function fmtShortTime(isoOrStr) {
    const s = String(isoOrStr || "").trim().replace("T", " ");
    const m = s.match(/(\d{2}-\d{2})\s+(\d{2}:\d{2})/);
    return m ? `${m[1]} ${m[2]}` : s.slice(5, 16);
  }

  function buildDeviceRecentTasks(d, allFleetTasks, localFallback) {
    const rows = [];
    const seen = new Set();
    const pushRow = (item) => {
      const title = String(item.title || "").trim();
      if (!title) return;
      const key = `${item.id || ""}::${title.slice(0, 32)}`;
      if (seen.has(key)) return;
      seen.add(key);
      rows.push(item);
    };

    if (d.activeTaskId) {
      const active = allFleetTasks.find((x) => x.id === d.activeTaskId);
      if (active) {
        pushRow({
          id: active.id,
          ts: Number.MAX_SAFE_INTEGER,
          at: fmtShortTime(active.updatedAt || active.createdAt),
          status: "running",
          badge: `${active.stepIndex}/${active.stepTotal}`,
          title: active.prompt,
        });
      }
    }

    if (d.role === "cloud_hub") {
      for (const t of allFleetTasks) {
        pushRow({
          id: t.id,
          ts: parseTs(t.updatedAt || t.createdAt),
          at: fmtShortTime(t.updatedAt || t.createdAt),
          status: t.status,
          badge: t.statusLabel,
          title: t.prompt,
        });
      }
      for (const c of (state.cmdItems || [])) {
        pushRow({
          id: c.id,
          ts: parseTs(c.at),
          at: fmtShortTime(c.at),
          status: c.status,
          badge: CMD_STATUS[c.status] || c.status,
          title: c.text || "（图片/附件指令）",
        });
      }
    } else {
      for (const t of allFleetTasks) {
        if (t.assignedMachine !== d.machine) continue;
        pushRow({
          id: t.id,
          ts: parseTs(t.updatedAt || t.createdAt),
          at: fmtShortTime(t.updatedAt || t.createdAt),
          status: t.status,
          badge: t.statusLabel,
          title: t.prompt,
        });
      }
      for (const r of (d.recentTasks || [])) {
        pushRow({
          id: r.id,
          ts: parseTs(r.at),
          at: fmtShortTime(r.at),
          status: r.status || "completed",
          badge: r.statusLabel || "已交付",
          title: r.title,
        });
      }
      for (const lc of localFallback) {
        if (lc.data.machine !== d.label) continue;
        pushRow({
          id: lc.id,
          ts: lc.ts,
          at: fmtShortTime(lc.data.at),
          status: lc.data.status,
          badge: lc.data.statusLabel,
          title: lc.data.text,
        });
      }
    }

    rows.sort((a, b) => b.ts - a.ts);
    return rows.slice(0, 4);
  }

  function collectAllFeedItems() {
    const fleetItems = (state.overview?.tasks || []).map((t) => ({
      kind: "fleet",
      id: t.id,
      ts: parseTs(t.updatedAt || t.createdAt),
      data: t,
    }));
    const cmdItems = (state.cmdItems || []).map((c) => ({
      kind: "cmd",
      id: c.id,
      ts: parseTs(c.at),
      data: c,
    }));
    return [...fleetItems, ...cmdItems].sort((a, b) => b.ts - a.ts);
  }

  function matchesFilter(item, filterName) {
    if (filterName === "active") {
      return item.kind === "fleet"
        ? ["queued", "leased", "claimed", "syncing_gate", "running", "verifying", "finishing", "cancelling"].includes(item.data.status)
        : effectiveCmdStatus(item.data) === "pending";
    }
    if (filterName === "waiting") {
      return item.kind === "fleet" && item.data.status === "wait_for_pc";
    }
    if (filterName === "approval") {
      return item.kind === "fleet" && ["awaiting_approval", "suspended_orphaned"].includes(item.data.status);
    }
    if (filterName === "done") {
      return item.kind === "fleet"
        ? ["completed", "failed", "cancelled", "expired_archived"].includes(item.data.status)
        : ["done", "answered", "failed"].includes(effectiveCmdStatus(item.data));
    }
    if (filterName === "inbox") {
      return item.kind === "cmd";
    }
    return true;
  }

  function matchesSearch(item, q) {
    if (!q) return true;
    const kw = q.toLowerCase();
    if (item.kind === "fleet") {
      const t = item.data;
      const hay = `${t.id} ${t.prompt} ${t.project || ""} ${t.assignedMachine || ""} ${t.target || ""} ${t.resultSummary || ""} ${t.stepSummary || ""}`.toLowerCase();
      return hay.includes(kw);
    }
    const c = item.data;
    const hay = `${c.id} ${c.text || ""} ${c.to || ""} ${(c.replies || []).map((r) => r.text).join(" ")}`.toLowerCase();
    return hay.includes(kw);
  }

  function ensureShell() {
    if (!hostEl) return false;
    if (!isPrivateHost()) {
      hostEl.innerHTML = `<header class="ts-page-head cmd-head"><div class="ts-head-main">${cmdLogo()}<div class="ts-head-copy">
        <div class="ts-head-title"><h2>指令 <span>天枢 24h 主脑</span></h2></div>
        <p class="ts-head-desc">仅在私有天枢（桌面「天枢」或手机/手表经 Tailscale 接入 NAS 天枢）中可用，公开看板不开放控制接口。</p>
      </div></div></header>`;
      state.shellBuilt = false;
      return false;
    }
    if (state.shellBuilt && hostEl.querySelector("#fl-compose-panel")) return true;

    // P1 闭合：主动清除任何旧版遗留 localStorage 草稿，草稿仅保存在当前单页会话内存 state.draftText 中，零磁盘敏感残留
    try { localStorage.removeItem(LEGACY_DRAFT_KEY); } catch (_) {}
    const savedDraft = state.draftText || "";

    hostEl.innerHTML = `<div class="fl-wrap">
      <header class="ts-page-head cmd-head">
        <div class="ts-head-main">${cmdLogo()}<div class="ts-head-copy">
          <div class="ts-head-title"><h2>指令 <span>天枢 24h 全域指挥台</span></h2></div>
          <p class="ts-head-desc">手表、手机、电脑统一接入 24h 常驻云枢主脑：在线电脑亚秒唤醒全流程开工，电脑关机由云枢主脑秒回态势与托管排单</p>
        </div></div>
        <div class="ts-head-actions" id="fl-head-actions"></div>
      </header>
      <div id="fl-banners"></div>
      <div id="fl-approvals"></div>
      <div id="fl-nodes"></div>
      <div id="fl-guide"></div>
      <div id="fl-hops"></div>
      <article class="panel fl-dropzone" id="fl-compose-panel">
        <div class="fl-compose-head">
          <h3>向 24h 天枢主脑下达指令 <small>支持 Ctrl+Enter 发送、粘贴截图（Ctrl+V）或拖拽文件</small></h3>
          <button type="button" class="fl-btn sm" id="fl-clear-draft-btn" data-act="clear-draft" hidden>清空草稿</button>
        </div>
        <div class="fl-recipes" role="group" aria-label="高频一键快捷指令">
          ${QUICK_RECIPES.map((r, idx) => `<button type="button" class="fl-recipe" data-act="recipe" data-idx="${idx}">${ICON.bolt}<span>${esc(r.label)}</span></button>`).join("")}
        </div>
        <div class="fl-field">
          <textarea id="fl-prompt" class="fl-textarea" rows="3" placeholder="直接说目标即可，例如：全域态势速报 / 跑一次单测验证 / 检查论文或技术标最新进展 / 粘贴今日交易截图……"></textarea>
        </div>
        <div class="cmd-files fl-files-row">
          <label class="an-btn ghost cmd-pick">${ICON.image}<span>添加图片 / 文件</span><input type="file" id="fl-file" multiple accept="${ACCEPT}" hidden></label>
          <small>最多 ${MAX_FILES} 个，单个 ≤15 MB（支持剪贴板直接粘贴图片、PDF、Excel、Word、TXT、ZIP）</small>
        </div>
        <div id="fl-picked-list"></div>
        <p class="fl-route-pill" id="fl-route-preview" role="status"></p>
        <details class="fl-adv" id="fl-adv-box">
          <summary>执行路由微调（默认全由 24h 主脑自动判别）</summary>
          <div class="fl-compose-grid">
            <div class="fl-field">
              <label for="fl-target">执行节点 / 通道</label>
              <select id="fl-target" class="fl-select">
                <option value="auto">主脑自动择优（推荐）</option>
                <option value="NAS">NAS 24h 云枢主脑秒回（免开电脑）</option>
                <option value="DESKTOP-PL13824">锁定台式机（离线自动托管待机）</option>
                <option value="LAPTOP-TA4NV3JN">锁定笔记本（离线自动托管待机）</option>
                <option value="inbox:deepseek">跨端留言给 DeepSeek</option>
                <option value="inbox:gemini">跨端留言给 Gemini</option>
                <option value="inbox:codex">跨端留言给 Codex</option>
                <option value="inbox:claude">跨端留言给 Claude</option>
              </select>
            </div>
            <div class="fl-field">
              <label for="fl-mode">权限级别</label>
              <select id="fl-mode" class="fl-select">
                <option value="auto">主脑自动判别</option>
                <option value="readonly">只读分析与验证（免锁速跑）</option>
                <option value="write">全流程写任务（同步闸门与排他锁）</option>
              </select>
            </div>
            <div class="fl-field">
              <label for="fl-project">关联项目分支</label>
              <select id="fl-project" class="fl-select">
                <option value="auto">主脑自动判别</option>
                ${projectOptions().map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}
              </select>
            </div>
          </div>
        </details>
        <div class="fl-actions">
          <div class="ts-head-meta fl-status-line" id="fl-status-line" role="status"></div>
          <button type="button" class="fl-btn primary" id="fl-submit-btn" data-act="submit">发送给主脑</button>
        </div>
      </article>
      <article class="panel" id="fl-tasks-panel"></article>
    </div>`;

    const promptEl = hostEl.querySelector("#fl-prompt");
    if (promptEl && savedDraft) {
      promptEl.value = savedDraft;
      const clearBtn = hostEl.querySelector("#fl-clear-draft-btn");
      if (clearBtn) clearBtn.hidden = false;
    }

    state.shellBuilt = true;
    updateRoutePreview();
    return true;
  }

  function renderCmdCard(c) {
    const removing = state.deleting.has(c.id);
    const retrying = state.retrying.has(c.id);
    const st = effectiveCmdStatus(c);
    const canRetry = st === "failed" && ["deepseek", "all"].includes(c.to);
    const fs = c.files || [];
    const attHtml = fs.length ? `<div class="cmd-att">${fs.map((f, i) => isImg(f.name)
      ? `<a href="${esc(fileUrl(c, i))}" target="_blank" rel="noopener" title="${esc(f.name)}"><img src="${esc(fileUrl(c, i))}" alt="${esc(f.name)}" loading="lazy"></a>`
      : `<a class="cmd-doc" href="${esc(fileUrl(c, i))}" target="_blank" rel="noopener"><span class="fl-file-ic">${ICON.doc}</span>${esc(f.name.replace(/^\d{2}_/, ""))} <small>${kb(f.size)}</small></a>`).join("")}</div>` : "";
    const savedHtml = c.tradingSaved ? `<small class="cmd-saved">已存入 ${esc(c.tradingSaved)} ｜ ${esc(tradingStatus(c).message)}</small>` : "";
    const repliesHtml = (c.replies || []).map((r, i) => {
      const k = replyKey(c, r, i);
      const isOpen = state.openedReplies.has(k);
      const isErrReply = r.failed === true || CMD_FAIL_RE.test(String(r.text || ""));
      return `<details class="cmd-reply${isErrReply ? " is-error" : ""}" data-reply-key="${esc(k)}"${isOpen ? " open" : ""}>
        <summary><b>${esc(r.by)}</b> <span>${esc(r.at)}</span><span class="cmd-peek">${esc(previewText(r.text))}</span><span class="cmd-more">${isOpen ? "收起" : "展开"}</span></summary>
        <div class="cmd-rt">${esc(r.text)}</div></details>`;
    }).join("");
    const delErr = state.deleteErrors.get(c.id);
    return `<div class="fl-task" id="fl-item-${esc(c.id)}">
      <div class="fl-task-top">
        <p class="fl-task-title">${esc(c.text || "（图片/附件指令）")}</p>
        <span class="fl-pill ${pillClass(st)}">${esc(CMD_STATUS[st] || st)}</span>
      </div>
      <div class="fl-task-meta">
        <span>单号 ${esc(c.id)}</span>
        <span>投递 ${esc(AGENT_NAMES[c.to] || c.to)}</span>
        <span>${esc(c.at)}</span>
        <span>附件与留言通道</span>
      </div>
      ${attHtml}
      ${savedHtml}
      ${repliesHtml}
      <div class="fl-btn-row">
        ${canRetry ? `<button type="button" class="fl-btn sm primary" data-act="cmd-retry" data-id="${esc(c.id)}"${removing || retrying ? " disabled" : ""}>${retrying ? "重发中…" : "重新发送"}</button>` : ""}
        ${st !== "done" ? `<button type="button" class="fl-btn sm" data-act="cmd-done" data-id="${esc(c.id)}"${removing || retrying ? " disabled" : ""}>标记完成</button>` : ""}
        <button type="button" class="fl-btn sm danger" data-act="cmd-delete" data-id="${esc(c.id)}"${removing || retrying ? " disabled" : ""}>${removing ? "删除中…" : "删除"}</button>
      </div>
      ${delErr ? `<small class="cmd-delete-error" role="alert">${esc(delErr)}</small>` : ""}
    </div>`;
  }

  function renderFleetCard(t) {
    const isTerminal = ["completed", "failed", "cancelled", "expired_archived"].includes(t.status);
    const isOrphan = t.status === "suspended_orphaned";
    const canCancel = !isTerminal && !isOrphan;
    const isActive = ["leased", "claimed", "syncing_gate", "running", "verifying", "finishing", "cancelling"].includes(t.status);
    const removing = state.deleting.has(t.id);
    const delErr = state.deleteErrors.get(t.id);
    const isOpen = state.openedResults.has(t.id);
    const isEvOpen = state.openedEvents.has(t.id);
    const isFocused = state.focusedTaskId === t.id;
    const summaryText = t.resultSummary && t.resultSummary !== t.stepSummary ? t.resultSummary : "";
    const events = Array.isArray(t.events) ? t.events : [];
    const copyPayload = t.resultMarkdown || t.resultSummary || t.stepSummary || "";

    const eventsHtml = events.length
      ? `<details class="fl-details" data-ev-task-id="${esc(t.id)}"${isEvOpen ? " open" : ""}>
          <summary>主脑与节点事件时间轴（${events.length} 步）</summary>
          <ul class="fl-events">${events.map((ev) => `<li class="fl-ev-row">
            <span class="fl-ev-time">${esc(ev.at || "--:--:--")}</span>
            <span class="fl-ev-actor">${esc(ev.actor || "节点")}</span>
            <span class="fl-ev-txt">${esc(ev.text || "")}</span>
          </li>`).join("")}</ul>
        </details>`
      : "";

    return `<div class="fl-task${isActive ? " is-active" : ""}${isFocused ? " is-focused" : ""}" id="fl-item-${esc(t.id)}">
      <div class="fl-task-top">
        <p class="fl-task-title">${esc(t.prompt)}</p>
        <span class="fl-pill ${pillClass(t.status)}">${esc(t.statusLabel)}</span>
      </div>
      ${renderProgressRail(t)}
      <div class="fl-task-meta">
        <span>单号 ${esc(t.id)}</span>
        <span>执行节点 ${esc(t.assignedMachine || t.target)}</span>
        <span>分支 ${esc(t.project || "全域默认")}</span>
        <span>${t.mode === "write" ? "写任务（排他锁）" : "只读"}</span>
        <span data-task-elapsed="${esc(t.id)}" data-active="${isActive ? "1" : "0"}" data-base="${Number(t.elapsedSec || 0)}">耗时 ${fmtDuration(t.elapsedSec)}</span>
        <span>来源 ${esc(t.source)}</span>
      </div>
      ${t.triageNote ? `<div class="fl-triage-bar"><b>24h 主脑分诊</b>：${esc(t.triageNote)}</div>` : ""}
      <div class="fl-task-meta"><span>当前阶段：${esc(t.stepSummary || t.statusLabel)}</span></div>
      ${isActive && t.resultMarkdown ? `<pre class="fl-diff fl-live">${esc(t.resultMarkdown)}</pre>` : ""}
      ${!isActive && summaryText ? `<div class="fl-result-preview">${esc(summaryText)}</div>` : ""}
      ${!isActive && t.resultMarkdown ? `<details class="fl-details" data-task-id="${esc(t.id)}"${isOpen ? " open" : ""}><summary>查看完整执行回执与输出全文</summary><pre class="fl-diff">${esc(t.resultMarkdown)}</pre></details>` : ""}
      ${eventsHtml}
      <div class="fl-btn-row">
        ${copyPayload ? `<button type="button" class="fl-btn sm" data-act="copy-result" data-id="${esc(t.id)}">${ICON.copy}<span>复制结果</span></button>` : ""}
        <button type="button" class="fl-btn sm" data-act="followup" data-id="${esc(t.id)}">${ICON.reply}<span>继续追问</span></button>
        ${isOrphan ? `<button type="button" class="fl-btn sm primary" data-act="recover-orphan" data-id="${esc(t.id)}">核对停写并释放孤儿锁</button>` : ""}
        ${canCancel ? `<button type="button" class="fl-btn sm danger" data-act="cancel" data-id="${esc(t.id)}">终止并释放锁</button>` : ""}
        ${isTerminal ? `<button type="button" class="fl-btn sm danger" data-act="fleet-delete" data-id="${esc(t.id)}"${removing ? " disabled" : ""}>${removing ? "删除中…" : "删除"}</button>` : ""}
      </div>
      ${delErr ? `<small class="cmd-delete-error" role="alert">${esc(delErr)}</small>` : ""}
    </div>`;
  }

  function renderGuidePanel() {
    if (!state.showGuide) return "";
    const ws = state.watchSummary;
    const barkOk = Boolean(state.overview?.bark?.configured && state.overview?.bark?.encrypted);
    const endpointBase = location.origin;
    return `<article class="panel">
      <div class="fl-task-head">
        <h3 style="margin:0">手表 / 手机 / 电脑 三端接入与实时反馈自检</h3>
        <div class="fl-btn-row">
          <button type="button" class="fl-btn sm" data-act="refresh-watch">刷新手表播报预览</button>
          <button type="button" class="fl-btn sm primary" data-act="bark-test"${(!barkOk || state.barkTesting) ? " disabled" : ""}>${state.barkTesting ? "推送发送中…" : "发送 Bark 加密测试推送"}</button>
        </div>
      </div>
      <div class="fl-devices-guide">
        <div class="fl-guide-box">
          <p class="fl-guide-title">Apple Watch 抬腕态势与语音派单</p>
          <div class="fl-watch-preview">${esc(ws?.spoken || "点击右上「刷新手表播报预览」读取实时表盘语音摘要…")}</div>
          <div>表盘态势接口：<code>${esc(endpointBase)}/api/fleet/watch-summary</code>（取字段 <code>spoken</code> 朗读或弹窗）</div>
          <div>语音派单接口：<code>${esc(endpointBase)}/api/assist/ingest</code>（POST JSON <code>{"prompt":"...","source":"watch"}</code>，0.5 秒内返回主脑分诊播报）</div>
        </div>
        <div class="fl-guide-box">
          <p class="fl-guide-title">国行 iPhone PWA 与端到端加密通知</p>
          <div>当前 Bark 加密通道：<b>${barkOk ? "已启用 AES-256-GCM（点击通知直达对应任务卡片）" : "待在 NAS secrets.env 配置 BARK_DEVICE_KEY 与 32 位 BARK_AES_KEY"}</b></div>
          <div>iPhone Safari 打开本页地址后点底部分享按钮，选择「添加到主屏幕」，即可作为全屏原生级指挥台使用；切后台自动休眠省电，亮屏瞬时追平状态流。</div>
        </div>
      </div>
    </article>`;
  }

  function renderDynamic() {
    if (!ensureShell()) return;
    const ov = state.overview;
    const asOf = ov?.asOf ? `截至 ${ov.asOf}` : "连接中";
    const isOfflinePreview = ov?.modeLabel === "local_offline_preview";
    const killOn = Boolean(ov?.killSwitch);
    const devices = ov?.devices || [];
    const approvals = ov?.pendingApprovals || [];
    const unrec = ov?.unreconciledBreakGlass || [];
    const onlineCount = devices.filter((d) => d.online).length;
    const selectedTarget = currentOverrides().route;

    const liveText = state.streamOnline
      ? `实时流已连 v${state.stateVersion || 1} ｜ ${asOf}`
      : `重连同步中 ｜ ${asOf}`;

    hostEl.querySelector("#fl-head-actions").innerHTML = `
      <span class="fl-live-chip${state.streamOnline ? "" : " is-reconnecting"}" id="fl-live-chip"><span class="fl-live-indicator"></span><span id="fl-live-text">${esc(liveText)}</span></span>
      <button type="button" class="ts-head-btn" data-act="toggle-guide">${ICON.watch}<span>${state.showGuide ? "收起多端接入" : "多端接入"}</span></button>
      <button type="button" class="ts-head-btn" data-act="hop-doctor">${ICON.pulse}<span>${state.hops ? "收起五跳" : "五跳自检"}</span></button>
      <button type="button" class="ts-head-btn" data-act="reload">刷新</button>
      <button type="button" class="fl-btn ${killOn ? "primary" : "danger"}" data-act="kill-switch">${ICON.stop}<span>${killOn ? "恢复接单" : "一键急停"}</span></button>`;

    let banners = "";
    if (isOfflinePreview) {
      banners += `<div class="fl-banner"><strong>本机离线只读预览态</strong><span>当前未连通 NAS（${esc(ov?.modeLabel)}），已自动启用防脑裂保护；恢复 Tailscale 连接后自动切回 NAS 24h 总控塔。</span></div>`;
    }
    if (killOn) {
      banners += `<div class="fl-banner err"><strong>已启用全局一键急停</strong><span>所有新任务派发与节点认领已冻结，点击右上角「恢复接单」即可解除。</span></div>`;
    }
    if (unrec.length) {
      banners += `<div class="fl-banner err"><div><strong>待对账离线破窗记录（${unrec.length} 项）</strong><div>${unrec.map((r) => `${esc(r.project_id || r.project)} ｜ ${esc(r.machine)} ｜ ${esc(r.note || r.reason || "")}`).join("；")}</div></div><button type="button" class="fl-btn" data-act="reconcile" data-project="${esc(unrec[0].project_id || unrec[0].project)}">已人工核对，放行项目锁</button></div>`;
    }
    hostEl.querySelector("#fl-banners").innerHTML = banners;

    hostEl.querySelector("#fl-approvals").innerHTML = approvals.length
      ? `<article class="panel fl-approvals-panel"><h3>待你拍板确认（${approvals.length} 项）</h3><div class="fl-list">${approvals.map((t) => {
          const ap = t.approval || {};
          const nonce = ap.nonce || t.approvalNonce || "";
          const sha = ap.diffSha256 || t.diffSha256 || "";
          const leftSec = Number(ap.expiresInSec || 0);
          return `<div class="fl-approval">
            <div class="fl-task-top">
              <p class="fl-task-title">${esc(ap.action || "关键操作确认")}：${esc(t.prompt)}</p>
              <span class="fl-pill warn" data-approval-ttl="${esc(t.id)}" data-left="${leftSec}">有效剩余 ${fmtDuration(leftSec)}</span>
            </div>
            <div class="fl-task-meta">
              <span>节点 ${esc(t.assignedMachine || t.target)}</span>
              ${t.project ? `<span>分支 ${esc(t.project)}</span>` : ""}
              <span>单号 ${esc(t.id)}</span>
            </div>
            ${ap.reason ? `<div class="fl-task-meta"><span>原因：${esc(ap.reason)}</span></div>` : ""}
            ${ap.diffSummary ? `<pre class="fl-diff">${esc(ap.diffSummary)}</pre>` : ""}
            <div class="fl-btn-row">
              <button type="button" class="fl-btn primary" data-act="approve" data-decision="approve" data-id="${esc(t.id)}" data-nonce="${esc(nonce)}" data-sha="${esc(sha)}">确认放行</button>
              <button type="button" class="fl-btn" data-act="approve" data-decision="extend" data-id="${esc(t.id)}" data-nonce="${esc(nonce)}" data-sha="${esc(sha)}">顺延 30 分钟</button>
              <button type="button" class="fl-btn danger" data-act="approve" data-decision="reject" data-id="${esc(t.id)}" data-nonce="${esc(nonce)}" data-sha="${esc(sha)}">拒绝并释放锁</button>
            </div>
          </div>`;
        }).join("")}</div></article>`
      : "";

    const allFleetTasks = ov?.tasks || [];
    const localPcTasks = buildLocalPcItems();
    hostEl.querySelector("#fl-nodes").innerHTML = `<section class="fl-nodes" aria-label="三节点 24h 实时态势">
      ${devices.map((d) => {
        const c = d.canary || {};
        const m = d.metrics || {};
        const isPinned = selectedTarget === d.machine;
        const age = d.role === "cloud_hub"
          ? "24h 常驻在线"
          : (d.heartbeatAgeSec == null ? "尚未上报" : (d.heartbeatAgeSec <= 3 ? "刚刚心跳" : `${d.heartbeatAgeSec} 秒前`));
        const recentList = buildDeviceRecentTasks(d, allFleetTasks, localPcTasks);
        const taskListHtml = recentList.length
          ? `<div class="fl-node-recent">
              <div class="fl-node-recent-hd"><span>近期动态（${recentList.length}）</span>${d.activeTaskId ? `<span>在办 ${esc(d.activeTaskId)}</span>` : ""}</div>
              <ul class="fl-node-recent-list">${recentList.map((rt) => `<li class="fl-nr-item" title="${esc((rt.at ? rt.at + " " : "") + rt.badge + " " + rt.title)}">
                <span class="fl-nr-state ${pillClass(rt.status)}">${esc(rt.badge)}</span>
                <span class="fl-nr-time">${esc(rt.at || "--")}</span>
                <span class="fl-nr-title">${esc(rt.title)}</span>
              </li>`).join("")}</ul>
            </div>`
          : `<div class="fl-node-recent"><div class="fl-node-recent-hd"><span>近期动态</span></div><div class="fl-nr-empty">暂无近期记录</div></div>`;

        const tagsHtml = d.role === "windows_pc"
          ? `<span class="fl-tag ${c.agyReady ? "ok" : ""}">agy ${esc(c.agyVersion || (c.agyReady ? "就绪" : "未检"))}</span>
             <span class="fl-tag ${c.ugreenOk ? "ok" : ""}">绿联 ${c.ugreenOk ? "同步正常" : "待查"}</span>
             <span class="fl-tag ${c.sessionInteractive ? "ok" : ""}">${c.sessionInteractive ? "桌面会话" : "无会话"}</span>
             ${m.memAvailPct != null ? `<span class="fl-tag ${m.memAvailPct > 15 ? "ok" : ""}">余存 ${m.memAvailPct}%</span>` : ""}
             ${m.diskFreeGb != null ? `<span class="fl-tag ${m.diskFreeGb > 15 ? "ok" : ""}">余盘 ${m.diskFreeGb}G</span>` : ""}
             ${m.startupRegistered ? `<span class="fl-tag ok">开机自启</span>` : ""}`
          : `<span class="fl-tag ok">${esc(m.brainLabel || ov?.cloudBrain?.label || "24h 主脑就绪")}</span>
             <span class="fl-tag ${ov && ov.diskUsagePct < 80 ? "ok" : ""}">磁盘 ${ov ? ov.diskUsagePct + "%" : "—"}</span>
             <span class="fl-tag ${ov?.bark?.encrypted ? "ok" : ""}">Bark ${ov?.bark?.encrypted ? "GCM 加密" : "待配"}</span>`;

        return `<article class="fl-node${isPinned ? " is-selected-target" : ""}" data-status="${esc(d.status)}">
          <div class="fl-node-hd">
            <div class="fl-node-name">
              <span class="fl-node-icon">${deviceIcon(d.machine)}</span>
              <div class="fl-node-copy">
                <div class="fl-node-title">${esc(d.label)}</div>
                <div class="fl-node-sub">${esc(d.machine)} ｜ ${esc(age)}</div>
              </div>
            </div>
            <span class="fl-pill ${pillClass(d.status)}">${esc(d.statusLabel)}</span>
          </div>
          ${taskListHtml}
          <div class="fl-node-foot">
            <div class="fl-canary">${tagsHtml}</div>
            <button type="button" class="fl-btn sm${isPinned ? " primary" : ""}" data-act="pin-target" data-machine="${esc(d.machine)}">${ICON.target}<span>${isPinned ? "已锁定（点此解除）" : "定向派单"}</span></button>
          </div>
        </article>`;
      }).join("")}
    </section>`;

    hostEl.querySelector("#fl-guide").innerHTML = renderGuidePanel();

    hostEl.querySelector("#fl-hops").innerHTML = state.hops
      ? `<article class="panel"><h3>五跳全链路自检 <small>截至 ${esc(state.hops.asOf)}</small></h3>
          <div class="fl-hops">${(state.hops.hops || []).map((h) => `<div class="fl-hop">
            <div class="fl-hop-hd"><span>第 ${h.hop} 跳 ｜ ${esc(h.name)}</span><span class="fl-pill ${pillClass(h.status)}">${esc(h.status)}</span></div>
            <div>${esc(h.detail)}</div>
          </div>`).join("")}</div></article>`
      : "";

    const statusLine = hostEl.querySelector("#fl-status-line");
    if (statusLine) {
      if (state.feedback || state.loadError) {
        statusLine.textContent = state.feedback || state.loadError;
      } else if (ov) {
        const fmtUsd = (n, digits = 3) => `$${Number(n || 0).toFixed(digits)}`;
        const fmtMoney = (n, currency) => {
          if (typeof n !== "number" || !Number.isFinite(n)) return "待查";
          const sym = String(currency || "").toUpperCase() === "USD" ? "$" : "¥";
          return `${sym}${n.toFixed(2)}`;
        };
        const prov = ov.budget?.providers;
        const baseMeta = `在线节点 ${onlineCount}/${devices.length} ｜ ${ov.cloudBrain?.label || "24h 主脑在线"}`;
        if (prov && (prov.gemini || prov.deepseek)) {
          const g = prov.gemini || {};
          const d = prov.deepseek || {};
          const gToday = fmtUsd(g.todayUsd, 3);
          const gRem = typeof g.remainingUsd === "number" ? `$${g.remainingUsd.toFixed(2)}` : "待查";
          const gGrant = Number(g.grantUsd || 40).toFixed(0);
          const gMonth = fmtUsd(g.monthUsd, 4);
          const gScope = g.includesRunner ? "云主脑 + 65分沙盒" : "云主脑";
          const gTip = `Gemini 今日消费（${gScope}）${fmtUsd(g.todayUsd, 4)}；本月累计 ${gMonth}，按 $${gGrant} 月赠金估算剩余（Google 无官方余额 API）`;

          const dToday = fmtUsd(d.todayUsd, 3);
          let dRemLabel = "待查";
          if (!d.configured) {
            dRemLabel = "未配置";
          } else if (d.balanceOk && typeof d.remaining === "number") {
            dRemLabel = fmtMoney(d.remaining, d.currency);
          }
          const dTip = d.balanceOk
            ? `DeepSeek 今日消费 ${fmtUsd(d.todayUsd, 4)}；官方余额接口实时返回 ${dRemLabel}（${esc(d.currency || "CNY")}${d.asOf ? `，截至 ${esc(d.asOf)}` : ""}${d.stale ? "，缓存降级" : ""}）`
            : `DeepSeek 今日消费 ${fmtUsd(d.todayUsd, 4)}；官方余额接口暂未返回（${esc(d.remainingSource || "unknown")}）`;

          statusLine.innerHTML =
            `<span class="fl-status-base">${esc(baseMeta)}</span>` +
            `<span class="fl-spend-group" aria-label="Gemini 与 DeepSeek 今日消费及剩余金额">` +
              `<span class="fl-spend-item" title="${esc(gTip)}"><strong>Gemini</strong> 今日 ${esc(gToday)} / 估余 ${esc(gRem)}</span>` +
              `<span class="fl-spend-item" title="${esc(dTip)}"><strong>DeepSeek</strong> 今日 ${esc(dToday)} / 余 ${esc(dRemLabel)}</span>` +
            `</span>`;
        } else {
          statusLine.textContent = `${baseMeta} ｜ 今日云预算 $${Number(ov.budget?.spentUsd || 0).toFixed(3)}/$${Number(ov.budget?.limitUsd || 0).toFixed(2)}`;
        }
      } else {
        statusLine.textContent = "";
      }
    }
    const submitBtn = hostEl.querySelector("#fl-submit-btn");
    if (submitBtn) {
      submitBtn.disabled = state.busy || killOn;
      submitBtn.textContent = state.busy ? "主脑派发中…" : "发送给主脑";
    }
    updateRoutePreview();

    const allItems = collectAllFeedItems();
    const counts = {
      all: allItems.length,
      active: allItems.filter((x) => matchesFilter(x, "active")).length,
      waiting: allItems.filter((x) => matchesFilter(x, "waiting")).length,
      approval: allItems.filter((x) => matchesFilter(x, "approval")).length,
      done: allItems.filter((x) => matchesFilter(x, "done")).length,
      inbox: allItems.filter((x) => matchesFilter(x, "inbox")).length,
    };
    const filtered = allItems.filter((x) => matchesFilter(x, state.filter) && matchesSearch(x, state.searchQuery));
    const visibleFeed = filtered.slice(0, state.visibleCount);
    const remainCount = Math.max(0, filtered.length - visibleFeed.length);

    const feedDigest = JSON.stringify({
      f: state.filter,
      q: state.searchQuery,
      focus: state.focusedTaskId,
      n: state.visibleCount,
      counts,
      items: visibleFeed.map((x) => x.kind === "fleet"
        ? ["fl", x.id, x.data.status, x.data.stepIndex, x.data.stepTotal, x.data.stepSummary, x.data.triageNote, (x.data.events || []).length, x.data.resultSummary, x.data.resultMarkdown, x.data.approval?.nonce || "", state.deleting.has(x.id), state.deleteErrors.get(x.id) || ""]
        : ["cm", x.id, effectiveCmdStatus(x.data), (x.data.replies || []).length, x.data.tradingSaved || "", state.deleting.has(x.id), state.retrying.has(x.id), state.deleteErrors.get(x.id) || ""]),
    });

    if (feedDigest !== state.lastFeedDigest) {
      const searchActive = document.activeElement?.id === "fl-search-input";
      const caretPos = searchActive ? document.activeElement.selectionStart : null;
      state.lastFeedDigest = feedDigest;

      hostEl.querySelector("#fl-tasks-panel").innerHTML = `
      <div class="fl-task-head">
        <h3 style="margin:0">云枢指令与实时执行流 <small>${filtered.length} 项</small></h3>
        <div class="fl-task-controls">
          <input type="search" id="fl-search-input" class="fl-search" placeholder="搜索单号、分支、指令…" value="${esc(state.searchQuery)}" aria-label="搜索任务记录">
          <div class="fl-filters" role="group" aria-label="按状态筛选指令">
            <button type="button" data-filter="all" aria-pressed="${state.filter === "all"}">全部 <span class="fl-count">${counts.all}</span></button>
            <button type="button" data-filter="active" aria-pressed="${state.filter === "active"}">执行中 <span class="fl-count">${counts.active}</span></button>
            ${counts.waiting > 0 || state.filter === "waiting" ? `<button type="button" data-filter="waiting" aria-pressed="${state.filter === "waiting"}">待机托管 <span class="fl-count">${counts.waiting}</span></button>` : ""}
            <button type="button" data-filter="approval" aria-pressed="${state.filter === "approval"}">待拍板 <span class="fl-count">${counts.approval}</span></button>
            <button type="button" data-filter="done" aria-pressed="${state.filter === "done"}">已结束 <span class="fl-count">${counts.done}</span></button>
            <button type="button" data-filter="inbox" aria-pressed="${state.filter === "inbox"}">附件与留言 <span class="fl-count">${counts.inbox}</span></button>
          </div>
        </div>
      </div>
      <div class="fl-list">
        ${visibleFeed.length
          ? visibleFeed.map((x) => x.kind === "fleet" ? renderFleetCard(x.data) : renderCmdCard(x.data)).join("")
          : `<p class="empty">${state.searchQuery ? "没有匹配当前搜索词的记录。" : "当前筛选下暂无记录。在上方直接输入目标或点选快捷指令胶囊即可 24h 发令。"}</p>`}
      </div>
      ${remainCount > 0 ? `<div class="fl-actions" style="justify-content:center;margin-top:12px"><button type="button" class="fl-btn sm" data-act="more-feed">加载更早记录（还有 ${remainCount} 条）</button></div>` : ""}`;

      if (searchActive) {
        const newInput = hostEl.querySelector("#fl-search-input");
        if (newInput) {
          newInput.focus();
          if (caretPos != null) newInput.setSelectionRange(caretPos, caretPos);
        }
      }

      if (state.focusedTaskId && state.scrolledTaskId !== state.focusedTaskId) {
        const targetCard = hostEl.querySelector(`#fl-item-${CSS.escape(state.focusedTaskId)}`);
        if (targetCard) {
          state.scrolledTaskId = state.focusedTaskId;
          targetCard.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }
    }
  }

  // ── 每秒本地轻量刷新运行耗时与审批倒计时（零网络开销）──
  function startLocalTicker() {
    clearInterval(state.tickTimer);
    state.tickTimer = setInterval(() => {
      if (!hostEl || hostEl.hidden || document.hidden) return;
      hostEl.querySelectorAll("[data-task-elapsed][data-active='1']").forEach((el) => {
        const next = Number(el.dataset.base || 0) + 1;
        el.dataset.base = String(next);
        el.textContent = `耗时 ${fmtDuration(next)}`;
      });
      hostEl.querySelectorAll("[data-approval-ttl]").forEach((el) => {
        const next = Math.max(0, Number(el.dataset.left || 0) - 1);
        el.dataset.left = String(next);
        el.textContent = next > 0 ? `有效剩余 ${fmtDuration(next)}` : "已到期（刷新查看）";
      });
    }, 1000);
  }

  // ── 有界版本长轮询主循环（<200ms 瞬时响应 + iOS 锁屏/切后台零耗电自愈）──
  async function refreshOnce({ forceCmd = false } = {}) {
    if (!isPrivateHost()) { ensureShell(); return; }
    if (state.refreshInFlight) return state.refreshInFlight;
    const run = (async () => {
      const tasks = [api("GET", "/api/fleet/overview?limit=35")];
      const needCmd = forceCmd || (Date.now() - state.lastCmdFetchMs > 15000);
      if (needCmd) tasks.push(api("GET", "/api/cmd"));
      const settled = await Promise.allSettled(tasks);
      const errs = [];
      if (settled[0].status === "fulfilled") {
        state.overview = settled[0].value;
        state.stateVersion = Number(settled[0].value.stateVersion || state.stateVersion || 1);
        state.streamOnline = true;
      } else {
        state.streamOnline = false;
        errs.push(settled[0].reason?.message || "节点总览读取失败");
      }
      if (needCmd && settled[1]) {
        if (settled[1].status === "fulfilled") {
          state.cmdItems = settled[1].value.items || [];
          state.lastCmdFetchMs = Date.now();
        } else {
          errs.push(settled[1].reason?.message || "历史留言读取失败");
        }
      }
      state.loadError = errs.join(" ｜ ");
      renderDynamic();
    })();
    state.refreshInFlight = run;
    try {
      await run;
    } finally {
      if (state.refreshInFlight === run) state.refreshInFlight = null;
    }
  }

  async function runLiveStreamLoop(gen = state.streamGen) {
    clearTimeout(state.pollTimer);
    if (gen !== state.streamGen || !state.mounted || !hostEl || hostEl.hidden || document.hidden || !isPrivateHost()) return;

    if (!state.overview || !state.stateVersion) {
      await refreshOnce({ forceCmd: true });
    }

    if (gen !== state.streamGen || !state.mounted || !hostEl || hostEl.hidden || document.hidden) return;

    const ctrl = new AbortController();
    state.abortCtrl = ctrl;
    let delayMs = 200;

    try {
      const waitMs = 8000;
      const url = `/api/fleet/overview?limit=35&since=${encodeURIComponent(state.stateVersion)}&waitMs=${waitMs}`;
      const res = await api("GET", url, undefined, {}, ctrl.signal);
      if (gen !== state.streamGen) return;
      state.streamOnline = true;
      state.loadError = "";
      if (res.unchanged) {
        if (state.overview && res.asOf) {
          state.overview.asOf = res.asOf;
          const liveTxt = hostEl.querySelector("#fl-live-text");
          const liveChip = hostEl.querySelector("#fl-live-chip");
          if (liveChip) liveChip.classList.remove("is-reconnecting");
          if (liveTxt) liveTxt.textContent = `实时流已连 v${state.stateVersion} ｜ 截至 ${res.asOf}`;
        }
      } else {
        state.overview = res;
        state.stateVersion = Number(res.stateVersion || state.stateVersion + 1);
        renderDynamic();
      }
      if (Date.now() - state.lastCmdFetchMs > 15000) {
        api("GET", "/api/cmd").then((j) => {
          if (gen !== state.streamGen) return;
          state.cmdItems = j.items || [];
          state.lastCmdFetchMs = Date.now();
          renderDynamic();
        }).catch(() => {});
      }
    } catch (err) {
      if (ctrl.signal.aborted || gen !== state.streamGen) return;
      state.streamOnline = false;
      state.loadError = err.message || "实时连接暂断，正在自动重连…";
      renderDynamic();
      delayMs = 3000;
    } finally {
      if (state.abortCtrl === ctrl) state.abortCtrl = null;
    }

    if (gen === state.streamGen && state.mounted && hostEl && !hostEl.hidden && !document.hidden) {
      state.pollTimer = setTimeout(() => runLiveStreamLoop(gen), delayMs);
    }
  }

  function restartLiveStream({ forceFull = false } = {}) {
    state.streamGen += 1;
    const gen = state.streamGen;
    if (state.abortCtrl) {
      state.abortCtrl.abort();
      state.abortCtrl = null;
    }
    clearTimeout(state.pollTimer);
    if (forceFull) state.stateVersion = 0;
    runLiveStreamLoop(gen);
  }

  const toB64 = (file) => new Promise((ok, bad) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1] || "");
    r.onerror = () => bad(new Error(`读取失败：${file.name}`));
    r.readAsDataURL(file);
  });

  function addFilesToPicked(fileList) {
    const add = [...(fileList || [])];
    if (!add.length) return;
    for (const f of add) {
      if (f.size > MAX_SIZE) { state.feedback = `${f.name} 超过 15 MB，未加入`; continue; }
      if (state.picked.length >= MAX_FILES) { state.feedback = `最多添加 ${MAX_FILES} 个附件`; break; }
      const ext = (f.type && f.type.split("/")[1] || "png").replace("jpeg", "jpg");
      const name = /\.[a-z0-9]+$/i.test(f.name || "") ? f.name : `剪贴板图片_${Date.now().toString().slice(-5)}.${ext}`;
      state.picked.push({ file: f, name, size: f.size });
    }
    renderPickedFiles();
    updateRoutePreview();
    renderDynamic();
  }

  function handleChange(ev) {
    if (ev.target?.id === "fl-file") {
      addFilesToPicked(ev.target.files);
      ev.target.value = "";
      return;
    }
    if (ev.target?.matches?.("#fl-target, #fl-mode, #fl-project")) {
      updateRoutePreview();
      renderDynamic();
    }
  }

  function saveDraft(val) {
    state.draftText = String(val || "");
    const clearBtn = hostEl?.querySelector("#fl-clear-draft-btn");
    if (clearBtn) clearBtn.hidden = !state.draftText;
  }

  async function submitMasterCommand() {
    const promptEl = hostEl.querySelector("#fl-prompt");
    const prompt = (promptEl?.value || "").trim();
    if (!prompt && !state.picked.length) {
      state.feedback = "请先输入指令目标、点选快捷胶囊或添加图片/文件";
      renderDynamic();
      return;
    }
    const overrides = currentOverrides();
    const plan = inferMasterRoute(prompt, state.picked, overrides);
    state.busy = true;
    state.feedback = plan.workflow === "inbox"
      ? (state.picked.length ? `正在上传附件并投递至 ${AGENT_NAMES[plan.to] || plan.to}…` : `正在投递至 ${AGENT_NAMES[plan.to] || plan.to}…`)
      : `主脑正在分诊派发（${plan.mode === "write" ? "写任务" : "只读"} ｜ ${projectLabel(plan.project)}）…`;
    renderDynamic();

    try {
      if (plan.workflow === "inbox") {
        const files = await Promise.all(state.picked.map(async (p) => ({ name: p.name, b64: await toB64(p.file) })));
        const r = await api("POST", "/api/cmd", { to: plan.to, text: prompt, from: "天枢主脑", files });
        if (promptEl) promptEl.value = "";
        saveDraft("");
        state.picked = [];
        renderPickedFiles();
        state.feedback = plan.to === "deepseek"
          ? "已接入云枢 DeepSeek 识图/回复流水线，正在等待回执…"
          : `已投递至 ${AGENT_NAMES[plan.to] || plan.to} 收件箱`;
        if (r.item?.tradingSaved) state.feedback += `（截图已归档至 ${r.item.tradingSaved}）`;
        state.busy = false;
        await refreshOnce({ forceCmd: true });
      } else {
        const idem = `ui-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const r = await api("POST", "/api/fleet/tasks", {
          prompt,
          target: plan.target,
          mode: plan.mode,
          project: plan.project,
          source: detectClientSource(),
        }, { "Idempotency-Key": idem });
        if (promptEl) promptEl.value = "";
        saveDraft("");
        if (r.task?.id) {
          state.focusedTaskId = r.task.id;
          state.scrolledTaskId = r.task.id;
        }
        state.feedback = r.task?.stepSummary
          ? `已受理 ${r.task.id}：${r.task.stepSummary}`
          : `已派发 ${r.task?.id || ""}`;
        state.busy = false;
        restartLiveStream({ forceFull: true });
      }
    } catch (err) {
      state.busy = false;
      state.feedback = err.message;
      renderDynamic();
    }
  }

  async function copyTextToClipboard(txt) {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(txt);
      return;
    }
    const ta = document.createElement("textarea");
    ta.value = txt;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }

  async function handleClick(ev) {
    const btn = ev.target.closest("button");
    if (!btn) return;
    if (btn.dataset.filter) {
      state.filter = btn.dataset.filter;
      state.visibleCount = 15;
      state.lastFeedDigest = "";
      renderDynamic();
      return;
    }
    const act = btn.dataset.act;
    if (!act) return;
    try {
      if (act === "recipe") {
        const rec = QUICK_RECIPES[Number(btn.dataset.idx)];
        if (!rec) return;
        const promptEl = hostEl.querySelector("#fl-prompt");
        const targetEl = hostEl.querySelector("#fl-target");
        const modeEl = hostEl.querySelector("#fl-mode");
        if (promptEl) {
          promptEl.value = rec.prompt;
          saveDraft(rec.prompt);
          promptEl.focus();
        }
        if (targetEl && rec.target) targetEl.value = rec.target;
        if (modeEl && rec.mode) modeEl.value = rec.mode;
        updateRoutePreview();
        renderDynamic();
        return;
      }
      if (act === "clear-draft") {
        const promptEl = hostEl.querySelector("#fl-prompt");
        if (promptEl) promptEl.value = "";
        saveDraft("");
        updateRoutePreview();
        return;
      }
      if (act === "pin-target") {
        const m = btn.dataset.machine || "auto";
        const targetEl = hostEl.querySelector("#fl-target");
        const advEl = hostEl.querySelector("#fl-adv-box");
        if (targetEl) {
          const next = targetEl.value === m ? "auto" : m;
          targetEl.value = next;
          if (next !== "auto" && advEl) advEl.open = true;
          state.feedback = next === "auto" ? "已恢复由 24h 主脑自动择优节点" : `已锁定目标执行节点：${m}`;
        }
        updateRoutePreview();
        renderDynamic();
        hostEl.querySelector("#fl-prompt")?.focus();
        return;
      }
      if (act === "copy-result") {
        const t = (state.overview?.tasks || []).find((x) => x.id === btn.dataset.id);
        const txt = t?.resultMarkdown || t?.resultSummary || t?.stepSummary || "";
        if (txt) {
          await copyTextToClipboard(txt);
          state.feedback = `已复制任务 ${t.id} 的执行回执到剪贴板`;
          renderDynamic();
        }
        return;
      }
      if (act === "followup") {
        const t = (state.overview?.tasks || []).find((x) => x.id === btn.dataset.id);
        if (!t) return;
        const promptEl = hostEl.querySelector("#fl-prompt");
        const projectEl = hostEl.querySelector("#fl-project");
        const gist = previewText(t.resultSummary || t.prompt).slice(0, 48);
        const nextText = `基于任务 ${t.id}（${gist}）继续：`;
        if (promptEl) {
          promptEl.value = nextText;
          saveDraft(nextText);
          promptEl.scrollIntoView({ behavior: "smooth", block: "center" });
          promptEl.focus();
          promptEl.setSelectionRange(nextText.length, nextText.length);
        }
        if (projectEl && t.project) projectEl.value = t.project;
        updateRoutePreview();
        return;
      }
      if (act === "recover-orphan") {
        const tid = btn.dataset.id;
        if (!window.confirm(`确认原执行电脑已停止写入任务 ${tid}，现在封存该孤儿任务并安全释放项目排他锁？`)) return;
        await api("POST", `/api/fleet/tasks/${encodeURIComponent(tid)}/recover`, {
          action: "release_lock",
          note: "指挥台人工确认原机已停写并释放孤儿锁",
        });
        state.feedback = `已安全封存孤儿任务 ${tid} 并释放项目锁`;
        restartLiveStream({ forceFull: true });
        return;
      }
      if (act === "toggle-guide") {
        state.showGuide = !state.showGuide;
        if (state.showGuide && !state.watchSummary) {
          api("GET", "/api/fleet/watch-summary").then((j) => {
            state.watchSummary = j;
            renderDynamic();
          }).catch(() => {});
        }
        renderDynamic();
        return;
      }
      if (act === "refresh-watch") {
        state.watchSummary = await api("GET", "/api/fleet/watch-summary");
        renderDynamic();
        return;
      }
      if (act === "bark-test") {
        state.barkTesting = true;
        renderDynamic();
        try {
          await api("POST", "/api/fleet/bark-test", {});
          state.feedback = "已向 iPhone / Apple Watch 发送 AES-256-GCM 加密测试推送，请查看设备通知";
        } finally {
          state.barkTesting = false;
          renderDynamic();
        }
        return;
      }
      if (act === "more-feed") {
        state.visibleCount += 20;
        state.lastFeedDigest = "";
        renderDynamic();
        return;
      }
      if (act === "unpick") {
        state.picked.splice(Number(btn.dataset.i), 1);
        renderPickedFiles();
        updateRoutePreview();
        return;
      }
      if (act === "reload") {
        state.feedback = "";
        await refreshOnce({ forceCmd: true });
      } else if (act === "hop-doctor") {
        state.hops = state.hops ? null : await api("GET", "/api/fleet/hop-doctor");
        renderDynamic();
      } else if (act === "kill-switch") {
        const next = !Boolean(state.overview?.killSwitch);
        await api("POST", "/api/fleet/kill-switch", { enabled: next, note: "天枢主脑页面手动切换" });
        state.feedback = next ? "已开启全局一键急停" : "已恢复全域接单";
        restartLiveStream({ forceFull: true });
      } else if (act === "submit") {
        await submitMasterCommand();
      } else if (act === "approve") {
        const dec = btn.dataset.decision;
        await api("POST", `/api/fleet/tasks/${encodeURIComponent(btn.dataset.id)}/approve`, {
          decision: dec,
          approvalNonce: btn.dataset.nonce,
          diffSha256: btn.dataset.sha,
        });
        state.feedback = dec === "extend" ? "已顺延审批有效期 30 分钟" : (dec === "approve" ? "已批准放行，节点继续执行" : "已驳回并释放项目锁");
        restartLiveStream({ forceFull: true });
      } else if (act === "cancel") {
        await api("POST", `/api/fleet/tasks/${encodeURIComponent(btn.dataset.id)}/cancel`, {});
        state.feedback = `已下发任务 ${btn.dataset.id} 安全停工指令`;
        restartLiveStream({ forceFull: true });
      } else if (act === "fleet-delete") {
        const t = (state.overview?.tasks || []).find((entry) => entry.id === btn.dataset.id);
        if (!t || state.deleting.has(t.id)) return;
        const msgList = [
          `删除任务记录 ${t.id}（${t.statusLabel}）？`,
          previewText(t.prompt),
          "删除后该条执行记录将移除（当日 API 预算账本不受影响）。",
        ];
        if (!window.confirm(msgList.filter(Boolean).join("\n"))) return;
        state.deleting.add(t.id);
        state.deleteErrors.delete(t.id);
        state.lastFeedDigest = "";
        renderDynamic();
        try {
          await api("POST", `/api/fleet/tasks/${encodeURIComponent(t.id)}/delete`, {});
          if (state.overview?.tasks) {
            state.overview.tasks = state.overview.tasks.filter((entry) => entry.id !== t.id);
          }
          state.feedback = `已删除任务 ${t.id}。`;
        } catch (err) {
          state.deleteErrors.set(t.id, `删除失败：${err.message}`);
        } finally {
          state.deleting.delete(t.id);
          state.lastFeedDigest = "";
          renderDynamic();
        }
        restartLiveStream({ forceFull: true });
      } else if (act === "reconcile") {
        await api("POST", "/api/fleet/reconcile", { project: btn.dataset.project, note: "天枢主脑人工确认已对账" });
        state.feedback = `项目 ${btn.dataset.project} 已完成对账放行`;
        restartLiveStream({ forceFull: true });
      } else if (act === "cmd-retry") {
        const cid = btn.dataset.id;
        if (!cid || state.retrying.has(cid)) return;
        state.retrying.add(cid);
        state.deleteErrors.delete(cid);
        state.lastFeedDigest = "";
        renderDynamic();
        try {
          await api("POST", `/api/cmd/${encodeURIComponent(cid)}/retry`, {});
          state.feedback = `指令 ${cid} 已重新发送给 DeepSeek，等待回复…`;
        } catch (err) {
          state.deleteErrors.set(cid, `重发失败：${err.message}`);
        } finally {
          state.retrying.delete(cid);
          state.lastFeedDigest = "";
          renderDynamic();
        }
        await refreshOnce({ forceCmd: true });
      } else if (act === "cmd-done") {
        await api("POST", `/api/cmd/${encodeURIComponent(btn.dataset.id)}/reply`, { by: "发起人", text: "（标记完成）", done: true });
        await refreshOnce({ forceCmd: true });
      } else if (act === "cmd-delete") {
        const c = state.cmdItems.find((entry) => entry.id === btn.dataset.id);
        if (!c || state.deleting.has(c.id)) return;
        const msgList = [
          `删除 ${c.at} 发给 ${AGENT_NAMES[c.to] || c.to} 的这条记录？`,
          previewText(c.text),
          `编号 ${c.id} ｜ ${(c.replies || []).length} 条回复 ｜ ${(c.files || []).length} 个附件`,
          "删除后无法恢复这条记录及其回复和附件。",
          c.tradingSaved && "已另存的交易资料将保留。",
        ];
        if (!window.confirm(msgList.filter(Boolean).join("\n"))) return;
        state.deleting.add(c.id);
        state.deleteErrors.delete(c.id);
        state.lastFeedDigest = "";
        renderDynamic();
        try {
          await api("POST", `/api/cmd/${encodeURIComponent(c.id)}/delete`, {});
          state.cmdItems = state.cmdItems.filter((entry) => entry.id !== c.id);
          state.feedback = "已删除这条记录。";
        } catch (err) {
          state.deleteErrors.set(c.id, `删除失败：${err.message}`);
        } finally {
          state.deleting.delete(c.id);
          state.lastFeedDigest = "";
          renderDynamic();
        }
        await refreshOnce({ forceCmd: true });
      }
    } catch (err) {
      state.busy = false;
      state.feedback = err.message;
      renderDynamic();
    }
  }

  function mount(el, queryHint = "") {
    if (!el) return;
    const alreadyMounted = state.mounted && hostEl === el;
    if (hostEl !== el) {
      state.shellBuilt = false;
      state.lastFeedDigest = "";
    }
    hostEl = el;
    state.mounted = true;
    parseDeepLinkTask(queryHint);
    if (alreadyMounted && !queryHint) return;

    if (state.boundEl !== el) {
      el.addEventListener("click", handleClick);
      el.addEventListener("change", handleChange);
      el.addEventListener("input", (ev) => {
        if (ev.target?.id === "fl-prompt") {
          saveDraft(ev.target.value);
          updateRoutePreview();
        } else if (ev.target?.id === "fl-search-input") {
          state.searchQuery = ev.target.value || "";
          state.visibleCount = 15;
          state.lastFeedDigest = "";
          renderDynamic();
        }
      });
      el.addEventListener("keydown", (ev) => {
        if (ev.isComposing || ev.keyCode === 229) return;
        if (ev.target?.id === "fl-prompt" && (ev.ctrlKey || ev.metaKey) && ev.key === "Enter") {
          ev.preventDefault();
          submitMasterCommand();
        }
      });
      el.addEventListener("paste", (ev) => {
        if (ev.target?.id !== "fl-prompt") return;
        const items = [...(ev.clipboardData?.items || [])];
        const imgFiles = items.filter((it) => it.kind === "file" && it.type.startsWith("image/")).map((it) => it.getAsFile()).filter(Boolean);
        if (imgFiles.length) addFilesToPicked(imgFiles);
      });
      el.addEventListener("dragover", (ev) => {
        const panel = ev.target.closest?.("#fl-compose-panel");
        if (!panel) return;
        ev.preventDefault();
        panel.classList.add("is-dragover");
      });
      el.addEventListener("dragleave", (ev) => {
        const panel = ev.target.closest?.("#fl-compose-panel");
        if (panel && !panel.contains(ev.relatedTarget)) panel.classList.remove("is-dragover");
      });
      el.addEventListener("drop", (ev) => {
        const panel = ev.target.closest?.("#fl-compose-panel");
        if (!panel) return;
        ev.preventDefault();
        panel.classList.remove("is-dragover");
        if (ev.dataTransfer?.files?.length) addFilesToPicked(ev.dataTransfer.files);
      });
      el.addEventListener("toggle", (ev) => {
        const det = ev.target;
        if (det?.matches?.("details.fl-details[data-task-id]")) {
          if (det.open) state.openedResults.add(det.dataset.taskId);
          else state.openedResults.delete(det.dataset.taskId);
        } else if (det?.matches?.("details.fl-details[data-ev-task-id]")) {
          if (det.open) state.openedEvents.add(det.dataset.evTaskId);
          else state.openedEvents.delete(det.dataset.evTaskId);
        } else if (det?.matches?.("details.cmd-reply")) {
          const k = det.dataset.replyKey || "";
          if (det.open) state.openedReplies.add(k);
          else state.openedReplies.delete(k);
          const more = det.querySelector(".cmd-more");
          if (more) more.textContent = det.open ? "收起" : "展开";
        }
      }, true);
      state.boundEl = el;
    }

    startLocalTicker();
    restartLiveStream({ forceFull: !state.overview });
  }

  function unmount() {
    state.mounted = false;
    state.streamGen += 1;
    clearTimeout(state.pollTimer);
    clearInterval(state.tickTimer);
    if (state.abortCtrl) {
      state.abortCtrl.abort();
      state.abortCtrl = null;
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (!state.mounted || !hostEl || hostEl.hidden) return;
    if (document.hidden) {
      clearTimeout(state.pollTimer);
      if (state.abortCtrl) {
        state.abortCtrl.abort();
        state.abortCtrl = null;
      }
    } else {
      restartLiveStream({ forceFull: false });
    }
  });

  window.TianShuFleet = { mount, unmount };
  window.TianShuCmd = {
    activate(queryHint) {
      const root = document.getElementById("view-cmd");
      if (root && !root.hidden) mount(root, queryHint || "");
    },
    unmount,
  };

  const initRoot = document.getElementById("view-cmd");
  if (initRoot) {
    new MutationObserver(() => {
      if (initRoot.hidden) unmount();
      else mount(initRoot);
    }).observe(initRoot, { attributes: true, attributeFilter: ["hidden"] });
    if (!initRoot.hidden && !window.__tsCmdManaged) mount(initRoot);
  }
})();
