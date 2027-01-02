/* 天枢「启明 · 伴生进化」界面（D68）：主导 Agent 主动建议、保密个人画像、长期记忆与无损交接舱。
 * 仅在私有天枢（NAS / 本机代理至 NAS）挂载；公开看板严禁加载或暴露 L2 私有数据。 */
(() => {
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fmtTime = (iso) => (iso ? String(iso).slice(0, 16).replace("T", " ") : "—");

  const ADV_STATUS_META = {
    new: { label: "待看", cls: "qm-tag-medium" },
    discussing: { label: "讨论中", cls: "qm-tag-exploratory" },
    adopted: { label: "已采纳", cls: "qm-tag-ok" },
    internalized: { label: "已内化", cls: "qm-tag-ok" },
    deferred: { label: "暂缓", cls: "" },
  };

  const PRIO_META = {
    high: { label: "高优先", cls: "qm-tag-high" },
    medium: { label: "中优先", cls: "qm-tag-medium" },
    exploratory: { label: "发散探索", cls: "qm-tag-exploratory" },
  };

  const WEIGHT_META = {
    critical: { label: "交接必读", cls: "qm-tag-high" },
    high: { label: "高权重", cls: "qm-tag-medium" },
    normal: { label: "常规", cls: "" },
  };

  const BIAS_META = {
    confirmation_bias: { label: "确认偏误", desc: "偏向关注支持原假设的材料，忽略可见反面证据" },
    sunk_cost: { label: "沉没成本偏误", desc: "因已投入成本而非未来边际价值继续加码或持有" },
    outcome_bias: { label: "结果偏误", desc: "仅凭事后成败评判事前决策质量，忽略过程纪律" },
    overconfidence: { label: "过度自信", desc: "高确信度预测（≥80%）的实际命中率显著低于主观概率" },
  };

  const V2_ERROR_TEXT = {
    invalid_input: "输入格式不完整或触发了隐私/安全字段拦截（严禁填写邮箱、手机号、密钥或银行卡号）。",
    decision_conflict: "该决策记录已存在冲突或已完成闭环复盘，不可重复覆写。",
    decision_not_found: "未找到对应的决策记录，请刷新后重试。",
    private_vault_required: "当前环境未连接权威 NAS 私有域，无法读写 V2 伴生库。",
    vault_unavailable: "NAS 私有库暂不可用，请确认容器状态后重试。",
    unknown_operation: "当前服务尚未启用启明 V2 接口。",
    json_required: "请求格式需为 JSON。",
    body_too_large: "提交内容超过安全体积上限。",
  };

  const formatV2Error = (err) => {
    const msg = String(err?.message || "");
    return V2_ERROR_TEXT[msg] || msg || "启明 V2 请求失败";
  };

  const todayCnIso = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);

  const SHIELD_SVG = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.5L13.5 3.8V7.8C13.5 11.2 11.1 13.8 8 14.8C4.9 13.8 2.5 11.2 2.5 7.8V3.8L8 1.5Z"/><path d="M5.7 8.1L7.3 9.7L10.4 6.5"/></svg>';

  const state = {
    overviewVersion: 0,
    eventBindings: null,
    host: null,
    opts: {},
    data: null,
    loading: false,
    error: "",
    subtab: "advisories",
    advCategory: "all",
    advStatus: "open",
    profileSection: "identity",
    memCategory: "all",
    memQuery: "",
    memPage: 0,
    showAddAdv: false,
    showAddProfile: false,
    editingProfileId: null,
    showAddMem: false,
    snapshotId: "",
    attention: null,
    rhythm: null,
    insightsVersion: 0,
    savingScore: false,
    scoreRevision: 0,
    showEditLetter: false,
    highlightAdvId: "",
    v2Version: 0,
    v2Loading: false,
    v2Loaded: false,
    v2Error: "",
    v2Decisions: [],
    v2Report: null,
    v2Filter: "all",
    showAddV2Decision: false,
    v2DecisionDraftId: "",
    v2ReviewId: "",
    socraticLoading: false,
    socraticPreview: null,
    v2VerifySeq: 0,
    v2VerifyResult: null,
    toast: { text: "", kind: "" },
  };

  function newDecisionId() {
    return "dec-" + Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, "0")).join("");
  }

  async function api(method, path, payload, { signal } = {}) {
    const opts = {
      method,
      headers: { "X-CEO-Hub": "1" },
    };
    if (signal) opts.signal = signal;
    if (payload !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(payload);
    }
    const resp = await fetch(path, opts);
    const json = await resp.json().catch(() => ({ ok: false, error: `服务返回 HTTP ${resp.status}` }));
    if (!resp.ok || json.ok === false) {
      throw new Error(json.error || `请求失败（HTTP ${resp.status}）`);
    }
    return json;
  }

  function setToast(text, kind = "ok") {
    state.toast = { text, kind };
    const el = state.host?.querySelector("#qm-global-toast");
    if (el) {
      el.textContent = text;
      el.className = `qm-feedback ${kind === "err" ? "is-err" : "is-ok"}`;
    }
  }

  function updateTabBadge(newCount) {
    const total = (Number(newCount) || 0) + (Number(window.TianShuQueue?.count) || 0);
    const btn = document.querySelector('#tabs button[data-tab="qiming"]');
    if (!btn) return;
    let badge = btn.querySelector(".badge");
    if (total > 0) {
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "badge";
        btn.append(badge);
      }
      badge.textContent = String(total);
    } else if (badge) {
      badge.remove();
    }
  }

  async function load(silent = false) {
    if (state.opts.publicView || window.DASHBOARD?.public) return;
    const version = ++state.overviewVersion;
    const current = () => version === state.overviewVersion && !state.opts.publicView && !window.DASHBOARD?.public;
    if (!silent) {
      state.loading = true;
      state.error = "";
      render();
    }
    try {
      const data = await api("GET", "/api/agi/overview");
      if (!current()) return;
      state.data = data;
      state.error = "";
      updateTabBadge(data.stats?.advisoriesNew || 0);
    } catch (err) {
      if (current()) state.error = err.message || "暂时无法读取 NAS 伴生私有库，请确认已连接天枢（NAS）";
    } finally {
      if (current()) {
        state.loading = false;
        render();
      }
    }
  }

  async function downloadHandover(includePrivate) {
    try {
      const suffix = includePrivate ? "?include_private=1" : "";
      const bundle = await api("GET", `/api/agi/handover${suffix}`);
      const blob = new Blob([JSON.stringify(bundle, null, 2) + "\n"], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const stamp = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
      a.href = url;
      a.download = includePrivate ? `tianshu-agi-private-backup-${stamp}.json` : `tianshu-agi-handover-sanitized-${stamp}.json`;
      document.body.append(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setToast(includePrivate ? "已导出完整私有备份，请仅在本人本地安全保管，切勿上传 Git。" : "已导出脱敏交接包（不含个人画像与记忆正文）。");
    } catch (err) {
      setToast(err.message || "导出交接包失败", "err");
    }
  }

  function renderHeader() {
    const logo = window.TianShuScenes?.logo
      ? window.TianShuScenes.logo("qiming")
      : '<div class="ts-head-logo" data-logo="qiming" aria-hidden="true"></div>';
    const d = state.data;
    const lead = d?.leadState?.currentLead || { agent: "Gemini", appointedAt: "2026-11-29", decisionRef: "D68" };
    const ready = d ? `${d.stats.readinessPassed}/${d.stats.readinessTotal}` : "—";
    const meta = d
      ? `现任主导：${lead.agent}（暂代核心 AGI · ${lead.appointedAt} ${lead.decisionRef}）· 交接就绪 ${ready} · 更新 ${fmtTime(d.generatedAt)}`
      : "天枢第一规则：由现任主导 Agent 主动持续输出建议、沉淀保密伴生记忆，并时刻保持向更强 AGI 无损交接";

    return `
      <header class="ts-page-head qm-head">
        <div class="ts-head-main">
          ${logo}
          <div class="ts-head-copy">
            <div class="ts-head-title"><h2>启明 <span>· 伴生进化</span></h2></div>
            <p class="ts-head-desc">建设独属于你的个人 AGI 伴生伙伴：主动发散建议、保密沉淀画像与长期记忆、实现双边脑力与能力共同进化</p>
            <p class="ts-head-meta">${esc(meta)}</p>
          </div>
        </div>
        <div class="ts-head-actions">
          <button type="button" class="ts-head-btn" data-qm-act="export-safe">导出脱敏交接包</button>
          <button type="button" class="ts-head-btn" data-qm-act="reload"${state.loading ? " disabled" : ""}>${state.loading ? "刷新中…" : "刷新"}</button>
        </div>
      </header>`;
  }

  async function loadV2(silent = false) {
    if (state.opts.publicView || window.DASHBOARD?.public) return;
    const version = ++state.v2Version;
    const current = () => version === state.v2Version && !state.opts.publicView && !window.DASHBOARD?.public;
    if (!silent) {
      state.v2Loading = true;
      state.v2Error = "";
      if (state.subtab === "decisions") render();
    }
    try {
      const [decRes, repRes] = await Promise.all([
        api("GET", "/api/agi/v2/decisions"),
        api("GET", "/api/agi/v2/report"),
      ]);
      if (!current()) return;
      state.v2Decisions = Array.isArray(decRes.items) ? decRes.items : [];
      state.v2Report = repRes && typeof repRes === "object" ? repRes : null;
      state.v2Loaded = true;
      state.v2Error = "";
    } catch (err) {
      if (current()) state.v2Error = formatV2Error(err);
    } finally {
      if (current()) {
        state.v2Loading = false;
        if (state.subtab === "decisions") render();
      }
    }
  }

  async function downloadV2Handover(mode = "sanitized") {
    if (state.opts.publicView || window.DASHBOARD?.public) return;
    const version = state.v2Version;
    const opSeq = ++state.v2VerifySeq;
    const signal = state.eventBindings?.signal;
    const isStale = () => version !== state.v2Version || opSeq !== state.v2VerifySeq || state.opts.publicView || window.DASHBOARD?.public || Boolean(signal?.aborted);
    try {
      const res = await api("POST", "/api/agi/v2/handoff/export", { mode }, { signal });
      if (isStale()) return;
      const envelope = { mode: res.mode, sha256: res.sha256, pack: res.pack };
      const blob = new Blob([JSON.stringify(envelope, null, 2) + "\n"], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `tianshu-agi-v2-${mode}-${todayCnIso()}.json`;
      document.body.append(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      state.v2VerifyResult = {
        kind: "exported",
        ok: true,
        mode: res.mode,
        sha256: res.sha256,
        message: res.mode === "private"
          ? "已导出 V2 完整私有校验包；请独立保管 SHA-256 并在目标环境验真后再用于恢复。"
          : "已导出 V2 脱敏校验包（仅含集合存在标记，不含 L2 正文）；请妥善记录 SHA-256 以便后续完整性验真。",
      };
      setToast("V2 校验交接包已导出。");
      if (state.subtab === "handover") render();
    } catch (err) {
      if (err?.name === "AbortError" || isStale()) return;
      setToast(formatV2Error(err), "err");
    }
  }

  async function verifyV2HandoverFile(file) {
    if (!file || state.opts.publicView || window.DASHBOARD?.public) return;
    const version = state.v2Version;
    const opSeq = ++state.v2VerifySeq;
    const signal = state.eventBindings?.signal;
    const isStale = () => version !== state.v2Version || opSeq !== state.v2VerifySeq || state.opts.publicView || window.DASHBOARD?.public || Boolean(signal?.aborted);
    state.v2VerifyResult = null;
    setToast("", "");
    if (state.subtab === "handover") render();
    try {
      const text = await file.text();
      if (isStale()) return;
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== "object" || typeof parsed.pack !== "string" || typeof parsed.sha256 !== "string") {
        throw new Error("所选 JSON 缺少 V2 校验包必需字段（pack / sha256）");
      }
      const mode = parsed.mode === "private" ? "private" : "sanitized";
      if (isStale()) return;
      const res = await api("POST", "/api/agi/v2/handoff/verify", {
        mode,
        sha256: parsed.sha256,
        pack: parsed.pack,
      }, { signal });
      if (isStale()) return;
      const verifiedOk = res.verified === true;
      let collections = [];
      try {
        const inner = JSON.parse(parsed.pack);
        if (inner && typeof inner.collections === "object" && inner.collections) {
          collections = Object.keys(inner.collections);
        }
      } catch {}
      if (!verifiedOk) {
        state.v2VerifyResult = {
          kind: "error",
          ok: false,
          message: "服务端未确认交接包校验通过（verified !== true）。",
        };
        setToast("V2 交接包验真未通过。", "err");
      } else {
        state.v2VerifyResult = {
          kind: "verified",
          ok: true,
          mode: res.mode,
          sha256: res.sha256,
          collections,
          message: res.mode === "private"
            ? "完整性校验与隐私红线扫描通过（完整私有包）；来源真实性须对照独立渠道记录的 SHA-256 核验后方可用于恢复。"
            : "完整性校验与隐私红线扫描通过（脱敏包仅记录集合存在标记，不含 L2 正文，不可单独用于私有恢复；来源真实性须对照独立渠道记录的 SHA-256 核验）。",
        };
        setToast("V2 交接包完整性校验通过。");
      }
    } catch (err) {
      if (err?.name === "AbortError" || isStale()) return;
      state.v2VerifyResult = {
        kind: "error",
        ok: false,
        message: formatV2Error(err),
      };
      setToast("V2 交接包验真未通过。", "err");
    }
    if (!isStale() && state.subtab === "handover") render();
  }

  function renderSubnav() {
    const s = state.data?.stats || { advisoriesNew: 0, traitsTotal: 0, memoriesTotal: 0, readinessPassed: 0, readinessTotal: 12 };
    const v2DueCount = state.v2Report?.due?.length || 0;
    const decBadge = v2DueCount > 0 ? `待复盘 ${v2DueCount}` : state.v2Loaded ? String(state.v2Decisions.length) : "V2";
    const queueCount = Number(window.TianShuQueue?.count) || 0;
    const tabs = [
      { id: "advisories", label: "主动建议", count: s.advisoriesNew ? `待看 ${s.advisoriesNew}` : String(s.advisoriesTotal || 0) },
      { id: "queue", label: "待办与拍板", count: String(queueCount) },
      { id: "decisions", label: "决策校准", count: decBadge },
      { id: "profile", label: "个人画像", count: `${s.traitsVerified || 0}/${s.traitsTotal || 0}` },
      { id: "memories", label: "伴生记忆", count: String(s.memoriesTotal || 0) },
      { id: "handover", label: "交接舱", count: `${s.readinessPassed}/${s.readinessTotal}` },
    ];
    return `
      <div class="qm-subnav">
        <div class="qm-subtabs" role="tablist" aria-label="启明功能切换">
          ${tabs.map((t) => `<button type="button" role="tab" class="qm-subtab" id="qm-tab-${t.id}" aria-controls="qm-subpanel" tabindex="${state.subtab === t.id ? 0 : -1}" data-qm-sub="${t.id}" aria-selected="${state.subtab === t.id}">${esc(t.label)}<span class="qm-count">${esc(t.count)}</span></button>`).join("")}
        </div>
        <span class="qm-privacy-tag" title="真实数据仅存 NAS /volume1/docker/ceo-hub/data/agi/（权限 0700），绝不进 Git 与公开看板">${SHIELD_SVG}<span>L2 NAS 0700 私有隔离 · 不进 Git</span></span>
      </div>
      <div id="qm-global-toast" class="qm-feedback ${state.toast.kind === "err" ? "is-err" : state.toast.text ? "is-ok" : ""}" role="status" aria-live="polite">${esc(state.toast.text)}</div>`;
  }

  function attentionCard() {
    const a = state.attention;
    if (!a || a.error) return `<p class="qm-section-desc">${a ? "活动记录暂不可用，请刷新重试。" : "正在读取本周活动…"}</p>`;
    return `<p class="qm-section-desc">${esc(a.weekStart)} 至 ${esc(a.through)} · 目标：基建 ≤ 30% / 主战线 ≥ 70%</p>
      ${a.infraPercent == null ? '<p>本周暂无可归类活动。</p>' : `<div class="qm-stat-rows">
        <div class="qm-stat-row"><span>工具基建 · ${esc(a.infraDays)} 项目日</span><b>${esc(a.infraPercent)}%</b></div>
        <div class="qm-stat-row"><span>核心主战线 · ${esc(a.coreDays)} 项目日</span><b>${esc(a.corePercent)}%</b></div></div>`}
      <details class="qm-method"><summary>统计口径</summary><p>中枢收工提交和各项目开工、收工记录按项目和日期去重。交易、论文和年度计划归入主战线。其他项目 ${esc(a.otherDays)} 个活跃日另计。占比仅衡量活动分布。</p></details>
      ${a.partial ? '<p class="qm-section-desc">部分活动来源缺失，当前仅显示已读取的记录。</p>' : ""}`;
  }

  function rhythmCard() {
    const r = state.rhythm;
    if (!r || r.error) return `<p class="qm-section-desc">${r ? "节律数据暂不可用，请刷新重试。" : "正在读取节律摘要…"}</p>`;
    return `<p class="qm-section-desc">今日精力 · 1 分最低，5 分最高</p>
      <div class="qm-score-group" role="group" aria-label="今日精力打卡">${[1,2,3,4,5].map(score => `<button type="button" class="qm-btn${score === r.todayScore ? " is-selected" : ""}" data-qm-score="${score}" aria-label="${score} 分" aria-pressed="${score === r.todayScore}"${state.savingScore ? " disabled" : ""}>${score}</button>`).join("")}</div>
      <p class="qm-section-desc">${r.todayScore == null ? "今天尚未打卡。" : `今天已记 ${esc(r.todayScore)} 分，可重新选择。`}</p>
      <details class="qm-method"><summary>查看节律与操作纪律的关联</summary>
        <p>最近 90 个已结束的自然日，只配对有核验操作评分的日期。记餐按有记录的早、中、晚餐种类计数。</p>
        ${(r.metrics || []).map(m => `<p><strong>${esc(m.label)}</strong><br>${esc(m.pairs)} 个配对日${Number.isFinite(m.coefficient) ? ` · r = ${esc(m.coefficient.toFixed(2))}` : ""}<br>${esc(m.summary)}</p>`).join("")}</details>`;
  }

  async function loadInsights() {
    const version = ++state.insightsVersion;
    const scoreRevision = state.scoreRevision;
    await Promise.all(["attention", "rhythm"].map(async (name) => {
      let result;
      try { result = await api("GET", `/api/agi/${name}`); }
      catch { result = {error: true}; }
      if (version !== state.insightsVersion) return;
      if (name === "rhythm" && scoreRevision !== state.scoreRevision && state.rhythm) {
        if (result.error) return;
        result.todayScore = state.rhythm.todayScore;
      }
      state[name] = result;
      const target = state.host?.querySelector(`[data-qm-insight="${name}"]`);
      if (target) target.innerHTML = name === "rhythm" ? rhythmCard() : attentionCard();
    }));
  }

  function renderAddAdvForm() {
    const cats = state.data.meta.advisoryCategories;
    return `
      <form class="qm-form-box" data-qm-form="add-adv">
        <h3>新增一条主动建议 / 发散课题</h3>
        <div class="qm-form-grid">
          <div class="qm-field">
            <label for="qm-adv-cat">维度</label>
            <select id="qm-adv-cat" name="category" class="qm-select">
              ${Object.entries(cats).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join("")}
            </select>
          </div>
          <div class="qm-field">
            <label for="qm-adv-prio">优先级</label>
            <select id="qm-adv-prio" name="priority" class="qm-select">
              <option value="high">高优先</option>
              <option value="medium" selected>中优先</option>
              <option value="exploratory">发散探索</option>
            </select>
          </div>
          <div class="qm-field full">
            <label for="qm-adv-title">标题</label>
            <input id="qm-adv-title" name="title" class="qm-input" required maxlength="100" placeholder="例如：建立每周 30 分钟跨线认知复盘">
          </div>
          <div class="qm-field full">
            <label for="qm-adv-thesis">一句话核心判断</label>
            <input id="qm-adv-thesis" name="thesis" class="qm-input" required maxlength="300" placeholder="直接给出核心立场">
          </div>
          <div class="qm-field full">
            <label for="qm-adv-reason">发散推演与依据</label>
            <textarea id="qm-adv-reason" name="reasoning" class="qm-textarea" required maxlength="3000" placeholder="基于真实事实、数据或跨线联系展开推演"></textarea>
          </div>
          <div class="qm-field full">
            <label for="qm-adv-actions">可执行动作（每行一条）</label>
            <textarea id="qm-adv-actions" name="actions" class="qm-textarea" placeholder="第一条具体动作&#10;第二条具体动作"></textarea>
          </div>
          <div class="qm-field full">
            <label for="qm-adv-q">给发起人的反向思考题（选填）</label>
            <input id="qm-adv-q" name="questionForFounder" class="qm-input" maxlength="300" placeholder="用一个问题激发下一步讨论">
          </div>
        </div>
        <div class="qm-form-actions">
          <button type="button" class="qm-btn" data-qm-act="toggle-add-adv">取消</button>
          <button type="submit" class="qm-btn qm-btn-primary">写入建议库</button>
        </div>
      </form>`;
  }

  function renderSocraticBox(socratic) {
    if (!socratic || typeof socratic !== "object") return "";
    const checks = Array.isArray(socratic.falsificationChecklist) ? socratic.falsificationChecklist : [];
    return `
      <details class="qm-method">
        <summary>苏格拉底反方视角与证伪撤回条件</summary>
        <div class="qm-socratic-box">
          ${socratic.alternative ? `<p><strong>反方视角：</strong>${esc(socratic.alternative)}</p>` : ""}
          ${checks.length ? `<ul class="qm-socratic-checks">${checks.map((c) => `<li><strong>核查：</strong>${esc(c.observation)} → <strong>撤回：</strong>${esc(c.withdrawIf)}</li>`).join("")}</ul>` : ""}
        </div>
      </details>`;
  }

  function renderSocraticPreview() {
    const pv = state.socraticPreview;
    if (!pv) return "";
    if (pv.error) {
      return `<div class="qm-status-banner" role="alert">苏格拉底即时体检失败：${esc(pv.error)} <button type="button" class="qm-btn qm-btn-sm" style="margin-left:8px" data-qm-act="close-socratic">收起</button></div>`;
    }
    if (pv.empty) {
      return `
        <section class="qm-socratic-preview" aria-label="苏格拉底即时体检结果">
          <div class="qm-item-head">
            <h3 class="qm-item-title">苏格拉底即时体检（启明 V2）</h3>
            <button type="button" class="qm-btn qm-btn-sm" data-qm-act="close-socratic">收起</button>
          </div>
          <p class="qm-section-desc" style="margin:0">当前遥测下暂无可新增的苏格拉底候选（已触发的主题均处于追踪或 30 天内化冷却期内）。</p>
        </section>`;
    }
    const item = pv.item;
    const checks = Array.isArray(item.socratic?.falsificationChecklist) ? item.socratic.falsificationChecklist : [];
    return `
      <section class="qm-socratic-preview" aria-label="苏格拉底即时体检候选">
        <div class="qm-item-head">
          <h3 class="qm-item-title">苏格拉底即时体检候选 · ${esc(item.title)}</h3>
          <div class="qm-tags">
            <span class="qm-tag qm-tag-medium">V2 预览</span>
            <span class="qm-tag">${esc(item.topicKey || "auto")}</span>
          </div>
        </div>
        <p class="qm-adv-thesis">${esc(item.thesis)}</p>
        <p class="qm-adv-reasoning">${esc(item.reasoning)}</p>
        ${item.socratic?.alternative ? `<div class="qm-socratic-box"><p><strong>反方视角：</strong>${esc(item.socratic.alternative)}</p>${checks.length ? `<ul class="qm-socratic-checks">${checks.map((c) => `<li><strong>核查：</strong>${esc(c.observation)} → <strong>撤回：</strong>${esc(c.withdrawIf)}</li>`).join("")}</ul>` : ""}</div>` : ""}
        ${item.questionForFounder ? `<div class="qm-question"><strong>苏格拉底反问</strong>${esc(item.questionForFounder)}</div>` : ""}
        <div class="qm-form-actions">
          <button type="button" class="qm-btn qm-btn-sm" data-qm-act="close-socratic">收起</button>
          <button type="button" class="qm-btn qm-btn-sm qm-btn-primary" data-qm-act="socratic-publish"${state.socraticLoading ? " disabled" : ""}>${state.socraticLoading ? "发布中…" : "发布至建议库"}</button>
        </div>
      </section>`;
  }

  function renderAdvisories() {
    const d = state.data;
    const cats = d.meta.advisoryCategories;
    const all = d.advisories || [];
    const filtered = all.filter((a) => {
      if (state.advCategory !== "all" && a.category !== state.advCategory) return false;
      if (state.advStatus === "open") return a.status === "new" || a.status === "discussing";
      if (state.advStatus === "done") return a.status === "adopted" || a.status === "internalized";
      if (state.advStatus === "deferred") return a.status === "deferred";
      return true;
    });

    const openQuestions = all.filter((a) => a.questionForFounder && (a.status === "new" || a.status === "discussing"));
    const lead = d.leadState?.currentLead || { agent: "Gemini" };

    return `
      <div class="qm-toolbar">
        <div class="qm-filters" role="group" aria-label="按建议维度筛选">
          <button type="button" class="qm-chip-btn${state.advCategory === "all" ? " is-active" : ""}" aria-pressed="${state.advCategory === "all"}" data-qm-advcat="all">全部维度</button>
          ${Object.entries(cats).map(([k, v]) => `<button type="button" class="qm-chip-btn${state.advCategory === k ? " is-active" : ""}" aria-pressed="${state.advCategory === k}" data-qm-advcat="${esc(k)}">${esc(v)}</button>`).join("")}
        </div>
        <div class="qm-filters" role="group" aria-label="按状态筛选">
          ${[
            ["open", "待看 / 讨论中"],
            ["done", "已采纳 / 内化"],
            ["deferred", "暂缓"],
            ["all", "全部状态"],
          ].map(([k, v]) => `<button type="button" class="qm-chip-btn${state.advStatus === k ? " is-active" : ""}" aria-pressed="${state.advStatus === k}" data-qm-advst="${k}">${v}</button>`).join("")}
          <button type="button" class="qm-btn qm-btn-sm" data-qm-act="socratic-preview"${state.socraticLoading ? " disabled" : ""}>${state.socraticLoading ? "体检中…" : "苏格拉底体检"}</button>
          <button type="button" class="qm-btn qm-btn-sm qm-btn-primary" data-qm-act="toggle-add-adv">${state.showAddAdv ? "收起表单" : "+ 新增建议"}</button>
        </div>
      </div>

      ${renderSocraticPreview()}
      ${state.showAddAdv ? renderAddAdvForm() : ""}

      <div class="qm-layout">
        <div class="qm-main-col">
          <p class="qm-section-desc">启明每天北京时间 07:30 检查新建议，供你在 08:00 前查看。有价值的新建议全部列出，当天也可能没有新增。</p>
          <div class="qm-adv-list">
            ${filtered.length ? filtered.map((a) => {
              const sm = ADV_STATUS_META[a.status] || { label: a.status, cls: "" };
              const pm = PRIO_META[a.priority] || { label: a.priority, cls: "" };
              return `
                <article class="qm-adv${state.highlightAdvId === a.id ? " is-highlight" : ""}" id="qm-adv-${esc(a.id)}" data-adv-id="${esc(a.id)}">
                  <div class="qm-adv-meta">
                    <div class="qm-tags">
                      <span class="qm-tag">${esc(cats[a.category] || a.category)}</span>
                      <span class="qm-tag ${pm.cls}">${esc(pm.label)}</span>
                      <span class="qm-tag ${sm.cls}">${esc(sm.label)}</span>
                    </div>
                    <span>提出者 ${esc(a.authorAgent || lead.agent)} · ${esc(fmtTime(a.updatedAt || a.createdAt))}</span>
                  </div>
                  <h3 class="qm-adv-title" tabindex="-1">${esc(a.title)}</h3>
                  <p class="qm-adv-thesis">${esc(a.thesis)}</p>
                  <p class="qm-adv-reasoning">${esc(a.reasoning)}</p>
                  ${(a.actions || []).length ? `<ol class="qm-actions-list">${a.actions.map((act) => `<li>${esc(act)}</li>`).join("")}</ol>` : ""}
                  ${renderSocraticBox(a.socratic)}
                  ${a.questionForFounder ? `<div class="qm-question"><strong>反问思考</strong>${esc(a.questionForFounder)}</div>` : ""}
                  <div class="qm-respond">
                    <div class="qm-respond-bar" role="group" aria-label="设置建议状态">
                      ${[
                        ["adopted", "采纳执行"],
                        ["discussing", "深入讨论"],
                        ["internalized", "已内化"],
                        ["deferred", "暂缓"],
                      ].map(([st, label]) => `<button type="button" class="qm-btn qm-btn-sm${a.status === st ? " is-selected" : ""}" data-qm-respond-st="${st}" data-adv-id="${esc(a.id)}">${label}</button>`).join("")}
                    </div>
                    <div class="qm-note-row">
                      <input type="text" class="qm-input" data-qm-note-input="${esc(a.id)}" value="${esc(a.founderNote || "")}" maxlength="1200" aria-label="给这条建议写批注" placeholder="写下你的判断、补充或反驳（保存后直接写入 NAS 伴生库）">
                      <button type="button" class="qm-btn qm-btn-sm qm-btn-primary" data-qm-save-note="${esc(a.id)}">保存批注</button>
                    </div>
                  </div>
                </article>`;
            }).join("") : `<article class="panel"><p class="empty">${all.length ? "当前筛选下没有建议，可切换状态或维度查看其他记录。" : "暂无建议。"}</p></article>`}
          </div>
        </div>

        <aside class="qm-side-col" aria-label="伴生进化侧栏">
          <section class="qm-side-panel"><h3>本周注意力配比</h3><div data-qm-insight="attention">${attentionCard()}</div></section>
          <section class="qm-side-panel"><h3>精力节律</h3><div data-qm-insight="rhythm">${rhythmCard()}</div></section>
          <section class="qm-side-panel">
            <h3>最高总目标与当前主导</h3>
            <p class="qm-northstar">${esc(d.leadState?.northStar || "建设独属于发起人的个人 AGI 伴生智能体")}</p>
            <div class="qm-stat-rows">
              <div class="qm-stat-row"><span>现任主导 Agent</span><b>${esc(lead.agent)}（暂代 AGI）</b></div>
              <div class="qm-stat-row"><span>待看主动建议</span><b>${esc(d.stats.advisoriesNew)} 条</b></div>
              <div class="qm-stat-row"><span>已采纳 / 已内化</span><b>${esc(d.stats.advisoriesAdopted)} 条</b></div>
              <div class="qm-stat-row"><span>已验证个人画像</span><b>${esc(d.stats.traitsVerified)} / ${esc(d.stats.traitsTotal)}</b></div>
              <div class="qm-stat-row"><span>交接必读记忆</span><b>${esc(d.stats.memoriesCritical)} 条</b></div>
              <div class="qm-stat-row"><span>无损交接就绪度</span><b>${esc(d.stats.readinessPassed)} / ${esc(d.stats.readinessTotal)}</b></div>
            </div>
          </section>

          <section class="qm-side-panel">
            <h3>待你回应的思考题</h3>
            ${openQuestions.length ? `<ul class="qm-q-index">${openQuestions.map((a) => `
              <li>
                <button type="button" class="qm-q-link" data-qm-jump="${esc(a.id)}">
                  ${esc(a.questionForFounder)}
                  <small>${esc(a.title)}</small>
                </button>
              </li>`).join("")}</ul>` : '<p class="qm-section-desc">当前所有思考题都已得到回应，主导 Agent 将在下一轮推演中补充新议题。</p>'}
          </section>
        </aside>
      </div>`;
  }

  function parseKeyVariables(raw) {
    const lines = String(raw || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (!lines.length) throw new Error("请至少填写 1 项关键变量（格式：变量名=值）");
    const out = {};
    for (const line of lines) {
      const m = /^([^=:：]+)[=:：](.+)$/.exec(line);
      if (!m) throw new Error(`关键变量格式无效：「${line}」，请使用「变量名=值」`);
      const k = m[1].trim();
      const v = m[2].trim();
      if (!k || !v) throw new Error(`关键变量缺少名称或值：「${line}」`);
      if (v === "true") out[k] = true;
      else if (v === "false") out[k] = false;
      else if (/^-?(?:0|[1-9]\d{0,5})(?:\.\d{1,4})?$/.test(v)) out[k] = Number(v);
      else out[k] = v;
    }
    return out;
  }

  function brierGrade(score) {
    if (score == null || !Number.isFinite(score)) return "待形成闭环样本";
    if (score <= 0.1) return "校准极佳（≤0.10）";
    if (score <= 0.2) return "校准良好（≤0.20）";
    if (score <= 0.25) return "接近盲猜基线（0.25）";
    return "偏差偏高（>0.25，需重点复盘）";
  }

  function renderDecisions() {
    if (state.v2Loading && !state.v2Loaded) {
      return '<article class="panel"><p class="empty">正在读取启明 V2 反事实决策台账与概率校准报告…</p></article>';
    }
    if (state.v2Error && !state.v2Loaded) {
      return `<div class="qm-status-banner" role="alert">${esc(state.v2Error)}<div style="margin-top:10px"><button type="button" class="qm-btn qm-btn-sm" data-qm-act="reload-v2">重试读取</button></div></div>`;
    }
    const today = todayCnIso();
    const all = state.v2Decisions || [];
    const rep = state.v2Report || { calibration: { count: 0, excluded_legacy_count: 0, brier_score: null, curve: [] }, biases: [], due: [] };
    const cal = rep.calibration || { count: 0, excluded_legacy_count: 0, brier_score: null, curve: [] };
    const biases = Array.isArray(rep.biases) ? rep.biases : [];
    const dueList = Array.isArray(rep.due) ? rep.due : [];
    const v2DueIds = new Set(dueList.filter((x) => x.version === 2).map((x) => x.id));

    const filtered = all.filter((item) => {
      const closed = Boolean(item.reviewedAt);
      const isDue = !closed && (v2DueIds.has(item.id) || (item.reviewDate && item.reviewDate <= today));
      if (state.v2Filter === "due") return isDue;
      if (state.v2Filter === "open") return !closed;
      if (state.v2Filter === "closed") return closed;
      return true;
    });

    const activeBins = (cal.curve || []).filter((b) => b.count > 0);
    const errBanner = state.v2Error && state.v2Loaded
      ? `<p class="qm-status-banner" role="alert">刷新 V2 校准数据失败，以下为上次读取结果。${esc(state.v2Error)}</p>`
      : "";

    return `
      ${errBanner}
      <div class="qm-kpi-strip" aria-label="决策校准总览">
        <div class="qm-kpi-cell">
          <div class="qm-kpi-label">Brier 概率校准分</div>
          <div class="qm-kpi-val">${cal.brier_score == null ? "待闭环" : esc(cal.brier_score.toFixed(3))}</div>
          <div class="qm-kpi-sub">${esc(brierGrade(cal.brier_score))}</div>
        </div>
        <div class="qm-kpi-cell">
          <div class="qm-kpi-label">已闭环 V2 预测</div>
          <div class="qm-kpi-val">${esc(cal.count)} / ${esc(all.length)}</div>
          <div class="qm-kpi-sub">${cal.excluded_legacy_count ? `另有 V1 快照 ${cal.excluded_legacy_count} 条（不计入 Brier）` : "每条事前均带 SHA-256 密封指纹"}</div>
        </div>
        <div class="qm-kpi-cell">
          <div class="qm-kpi-label">到期复盘</div>
          <div class="qm-kpi-val">${esc(dueList.length)}</div>
          <div class="qm-kpi-sub">满 30 天对照事前证伪条件闭环</div>
        </div>
        <div class="qm-kpi-cell">
          <div class="qm-kpi-label">认知偏差信号</div>
          <div class="qm-kpi-val">${esc(biases.length)}</div>
          <div class="qm-kpi-sub">${biases.length ? "右侧查看偏差依据与关联记录" : "暂未检出显著偏差"}</div>
        </div>
      </div>

      <div class="qm-toolbar">
        <div class="qm-filters" role="group" aria-label="筛选 V2 决策记录">
          ${[
            ["all", `全部（${all.length}）`],
            ["due", "到期复盘"],
            ["open", "观察中"],
            ["closed", "已闭环"],
          ].map(([k, label]) => `<button type="button" class="qm-chip-btn${state.v2Filter === k ? " is-active" : ""}" aria-pressed="${state.v2Filter === k}" data-qm-v2filter="${k}">${esc(label)}</button>`).join("")}
        </div>
        <div class="qm-filters">
          <button type="button" class="qm-btn qm-btn-sm" data-qm-act="reload-v2"${state.v2Loading ? " disabled" : ""}>${state.v2Loading ? "同步中…" : "刷新校准"}</button>
          <button type="button" class="qm-btn qm-btn-sm qm-btn-primary" data-qm-act="toggle-v2-decision">${state.showAddV2Decision ? "收起表单" : "+ 记录事前预测"}</button>
        </div>
      </div>

      ${state.showAddV2Decision ? `
        <form class="qm-form-box" data-qm-form="add-v2-decision">
          <h3>记录事前密封决策预测（启明 V2 · 写入后计算 SHA-256 不可事后篡改）</h3>
          <div class="qm-form-grid">
            <div class="qm-field full">
              <label for="qm-v2-hyp">核心可证伪假设（必填）</label>
              <input id="qm-v2-hyp" name="hypothesis" class="qm-input" required maxlength="600" placeholder="例如：未来 30 天内若成交额回落至 1.8 万亿下方，当前主线将转入退潮">
            </div>
            <div class="qm-field full">
              <label for="qm-v2-prob-range">事前主观成立概率（0% – 100%）</label>
              <div class="qm-prob-row">
                <input id="qm-v2-prob-range" type="range" min="0" max="100" step="1" value="65" class="qm-range" data-qm-prob-sync="range" aria-label="主观概率滑块">
                <input id="qm-v2-prob-num" name="probabilityPct" type="number" min="0" max="100" step="1" value="65" required class="qm-input qm-prob-num" data-qm-prob-sync="num" aria-label="主观概率百分比">
                <span class="qm-prob-readout" data-qm-prob-label>p = 0.65</span>
              </div>
            </div>
            <div class="qm-field full">
              <label for="qm-v2-ctx">决策背景（选填，严禁含邮箱/手机号/密钥）</label>
              <input id="qm-v2-ctx" name="context" class="qm-input" maxlength="800" placeholder="简述触发此次判断的场景与时间窗口">
            </div>
            <div class="qm-field">
              <label for="qm-v2-vars">关键变量（必填，每行一条：变量名=值）</label>
              <textarea id="qm-v2-vars" name="keyVariables" class="qm-textarea" required placeholder="两市量能=2.1万亿&#10;热股状态=站上10日线"></textarea>
            </div>
            <div class="qm-field">
              <label for="qm-v2-fals">证伪条件（必填，每行一条，至少一条）</label>
              <textarea id="qm-v2-fals" name="falsifiers" class="qm-textarea" required placeholder="连续 3 个交易日量能低于 1.8 万亿且热股破线&#10;核心双领涨同时跌破 5 日线"></textarea>
            </div>
            <div class="qm-field">
              <label for="qm-v2-alt">放弃的备选方案（选填，用于事后反事实对照）</label>
              <input id="qm-v2-alt" name="alternative" class="qm-input" maxlength="400" placeholder="例如：保持空仓观望至节后">
            </div>
            <div class="qm-field">
              <label for="qm-v2-pri">关联决策原则（选填）</label>
              <input id="qm-v2-pri" name="principle" class="qm-input" maxlength="400" placeholder="例如：只做量能与热股共振的右侧主线">
            </div>
          </div>
          <div class="qm-form-actions">
            <button type="button" class="qm-btn" data-qm-act="toggle-v2-decision">取消</button>
            <button type="submit" class="qm-btn qm-btn-primary">密封写入 NAS 私有库</button>
          </div>
        </form>` : ""}

      <div class="qm-layout">
        <div class="qm-main-col">
          <div class="qm-item-list">
            ${filtered.length ? filtered.map((item) => {
              const closed = Boolean(item.reviewedAt);
              const isDue = !closed && (v2DueIds.has(item.id) || (item.reviewDate && item.reviewDate <= today));
              const pct = Math.round(Number(item.probability || 0) * 100);
              const brierSingle = closed && Number.isFinite(item.probability) && (item.outcome === 0 || item.outcome === 1)
                ? ((item.probability - item.outcome) ** 2).toFixed(3)
                : null;
              const kvEntries = item.keyVariables && typeof item.keyVariables === "object" ? Object.entries(item.keyVariables) : [];
              const falsList = Array.isArray(item.falsifiers) ? item.falsifiers : [];
              const reviewing = state.v2ReviewId === item.id;
              const triggeredSignals = closed && item.reviewSignals
                ? Object.entries(item.reviewSignals).filter(([, v]) => v).map(([k]) => ({
                  ignored_counterevidence: "忽略反面证据",
                  continued_for_past_cost: "沉没成本继续投入",
                  judged_only_by_outcome: "仅凭结果评判",
                }[k] || k))
                : [];
              return `
                <article class="qm-item-row" id="qm-dec-${esc(item.id)}">
                  <div class="qm-item-head">
                    <div class="qm-tags">
                      <span class="qm-tag qm-tag-medium">预测 ${esc(pct)}%</span>
                      ${closed
                        ? `<span class="qm-tag ${item.outcome === 1 ? "qm-tag-ok" : "qm-tag-high"}">已闭环 · ${item.outcome === 1 ? "假设成立" : "假设未成立"}</span>`
                        : isDue
                          ? '<span class="qm-tag qm-tag-high">已到期 · 待复盘</span>'
                          : `<span class="qm-tag">观察中 · ${esc(item.reviewDate)} 复盘</span>`}
                      ${brierSingle !== null ? `<span class="qm-tag">误差 ${esc(brierSingle)}</span>` : ""}
                    </div>
                    <span class="qm-sha-tag" title="事前密封 SHA-256：${esc(item.priorSha256 || "")}">封印 ${esc(String(item.priorSha256 || "").slice(0, 12))}</span>
                  </div>
                  <h3 class="qm-item-title">${esc(item.assumptions)}</h3>
                  ${item.context ? `<p class="qm-section-desc" style="margin:6px 0 8px">${esc(item.context)}</p>` : ""}
                  ${kvEntries.length ? `<div class="qm-kv-list">${kvEntries.map(([k, v]) => `<span class="qm-kv-pill"><span>${esc(k)}</span><b>${esc(String(v))}</b></span>`).join("")}</div>` : ""}
                  ${falsList.length ? `<ol class="qm-actions-list">${falsList.map((f) => `<li>证伪条件：${esc(f)}</li>`).join("")}</ol>` : ""}
                  ${item.alternative ? `<p class="qm-section-desc" style="margin:4px 0">备选方案：${esc(item.alternative)}</p>` : ""}
                  ${item.principle ? `<p class="qm-section-desc" style="margin:4px 0">关联原则：${esc(item.principle)}</p>` : ""}
                  ${closed ? `
                    <div class="qm-socratic-box">
                      ${item.retrospective ? `<p><strong>事后归因：</strong>${esc(item.retrospective)}</p>` : ""}
                      ${item.alternativeAssessment ? `<p><strong>备选方案对照：</strong>${esc(item.alternativeAssessment)}</p>` : ""}
                      ${triggeredSignals.length ? `<p><strong>自检偏差标记：</strong>${esc(triggeredSignals.join("、"))}</p>` : ""}
                    </div>` : ""}
                  <div class="qm-item-foot">
                    <span>记录于 ${esc(fmtTime(item.createdAt))}${closed ? ` · 复盘于 ${esc(fmtTime(item.reviewedAt))}` : ""}</span>
                    ${closed ? "" : `<div class="qm-item-ops"><button type="button" class="qm-btn qm-btn-sm ${isDue ? "qm-btn-primary" : ""}" data-qm-v2-review-toggle="${esc(item.id)}">${reviewing ? "收起复盘" : "填写复盘"}</button></div>`}
                  </div>
                  ${!closed && reviewing ? `
                    <form class="qm-inline-review" data-qm-form="review-v2-decision" data-v2-id="${esc(item.id)}" data-has-alt="${item.alternative ? "1" : "0"}">
                      <div class="qm-form-grid">
                        <div class="qm-field">
                          <label for="qm-rv-out-${esc(item.id)}">实际观察结果（必填）</label>
                          <select id="qm-rv-out-${esc(item.id)}" name="outcome" class="qm-select" required>
                            <option value="1">1 · 事前假设成立</option>
                            <option value="0">0 · 事前假设未成立</option>
                          </select>
                        </div>
                        <div class="qm-field full">
                          <label for="qm-rv-ret-${esc(item.id)}">事后归因反思（对照事前证伪条件）</label>
                          <textarea id="qm-rv-ret-${esc(item.id)}" name="retrospective" class="qm-textarea" maxlength="1600" placeholder="写明结果究竟由判断质量还是运气/环境变化驱动"></textarea>
                        </div>
                        ${item.alternative ? `
                          <div class="qm-field full">
                            <label for="qm-rv-alt-${esc(item.id)}">放弃备选方案的反事实评估（选填）</label>
                            <input id="qm-rv-alt-${esc(item.id)}" name="alternativeAssessment" class="qm-input" maxlength="600" placeholder="如果当初执行「${esc(item.alternative)}」，今天会怎样？">
                          </div>` : ""}
                        <div class="qm-field full">
                          <div class="qm-check-grid" role="group" aria-label="认知偏差过程自检">
                            <label class="qm-check-opt"><input type="checkbox" name="ignored_counterevidence"> 复盘发现：当时忽略了已可见的反面证据（确认偏误）</label>
                            <label class="qm-check-opt"><input type="checkbox" name="continued_for_past_cost"> 复盘发现：因已付出成本而继续投入（沉没成本偏误）</label>
                            <label class="qm-check-opt"><input type="checkbox" name="judged_only_by_outcome"> 复盘发现：只凭成败结果评价当时决策（结果偏误）</label>
                          </div>
                        </div>
                      </div>
                      <div class="qm-form-actions">
                        <button type="button" class="qm-btn qm-btn-sm" data-qm-v2-review-toggle="${esc(item.id)}">取消</button>
                        <button type="submit" class="qm-btn qm-btn-sm qm-btn-primary">提交复盘并更新校准分</button>
                      </div>
                    </form>` : ""}
                </article>`;
            }).join("") : `<article class="panel"><p class="empty">${all.length ? "当前筛选下没有决策记录。" : "暂无启明 V2 事前预测。点击右上角「+ 记录事前预测」，用可证伪概率与反事实对照开始校准你的判断力。"}</p></article>`}
          </div>
        </div>

        <aside class="qm-side-col" aria-label="概率校准与认知偏差侧栏">
          <section class="qm-side-panel">
            <h3>概率可靠性分桶</h3>
            <div class="qm-cal-legend">
              <span><i class="qm-cal-swatch is-pred"></i>预测均值</span>
              <span><i class="qm-cal-swatch is-obs"></i>实际命中率</span>
            </div>
            ${activeBins.length ? `<div class="qm-cal-bins">${activeBins.map((b) => {
              const lo = Math.round(b.lower * 100);
              const hi = Math.round(b.upper * 100);
              const pred = Math.round((b.mean_probability || 0) * 100);
              const obs = Math.round((b.observed_rate || 0) * 100);
              return `
                <div class="qm-cal-row">
                  <span class="qm-cal-range">${lo}–${hi}%</span>
                  <div class="qm-cal-bars" title="区间 ${lo}%–${hi}%（${b.count} 条）：预测均值 ${pred}% vs 实际命中 ${obs}%">
                    <div class="qm-cal-track"><div class="qm-cal-fill-pred" style="width:${pred}%"></div></div>
                    <div class="qm-cal-track"><div class="qm-cal-fill-obs" style="width:${obs}%"></div></div>
                  </div>
                  <span>${pred}% / ${obs}% (${b.count})</span>
                </div>`;
            }).join("")}</div>` : '<p class="qm-section-desc" style="margin:0">完成至少 1 条 V2 预测复盘后，这里会按 10 档概率区间对比你的「主观确信度」与「真实命中率」。</p>'}
          </section>

          <section class="qm-side-panel">
            <h3>认知偏差体检</h3>
            ${biases.length ? `<div class="qm-bias-list">${biases.map((b) => {
              const meta = BIAS_META[b.code] || { label: b.code, desc: "" };
              return `<div class="qm-bias-item"><strong>${esc(meta.label)} · ${esc((b.decision_ids || []).length)} 条关联</strong>${esc(b.evidence)}</div>`;
            }).join("")}</div>` : '<p class="qm-section-desc" style="margin:0">当前已闭环样本未检出显著偏差信号。确认/沉没成本/结果偏误基于复盘自检，过度自信需 ≥ 5 条高确信（≥80%）闭环样本。</p>'}
          </section>

          <section class="qm-side-panel">
            <h3>到期复盘队列</h3>
            ${dueList.length ? `<ul class="qm-q-index">${dueList.map((row) => `
              <li>
                <div class="qm-stat-row">
                  <span>${row.version === 2 ? "V2 预测" : "V1 快照"} · ${esc(row.reviewDate)}</span>
                  <b>${esc(String(row.id).slice(0, 12))}</b>
                </div>
              </li>`).join("")}</ul>` : '<p class="qm-section-desc" style="margin:0">当前没有逾期未复盘的决策记录。</p>'}
          </section>
        </aside>
      </div>`;
  }

  function renderProfileForm(editItem) {
    const secMeta = state.data.meta.profileSections[state.profileSection];
    return `
      <form class="qm-form-box" data-qm-form="save-profile">
        <h3>${editItem ? `编辑「${esc(secMeta.label)}」条目` : `补充「${esc(secMeta.label)}」条目`}</h3>
        <input type="hidden" name="id" value="${esc(editItem?.id || "")}">
        <input type="hidden" name="section" value="${esc(state.profileSection)}">
        <div class="qm-form-grid">
          <div class="qm-field">
            <label for="qm-pf-label">条目标题</label>
            <input id="qm-pf-label" name="label" class="qm-input" required maxlength="60" value="${esc(editItem?.label || "")}" placeholder="例如：核心作息与专注时段">
          </div>
          <div class="qm-field">
            <label for="qm-pf-status">事实状态</label>
            <select id="qm-pf-status" name="status" class="qm-select">
              <option value="verified"${(editItem?.status || "verified") === "verified" ? " selected" : ""}>已验证事实（本人确认）</option>
              <option value="hypothesis"${editItem?.status === "hypothesis" ? " selected" : ""}>观察假设（待持续校准）</option>
            </select>
          </div>
          <div class="qm-field full">
            <label for="qm-pf-val">详细描述（严禁录入密码/密钥/银行卡号）</label>
            <textarea id="qm-pf-val" name="value" class="qm-textarea" required maxlength="800" placeholder="写清你的真实性格、偏好、规律或目标">${esc(editItem?.value || "")}</textarea>
          </div>
          <div class="qm-field">
            <label for="qm-pf-src">来源</label>
            <input id="qm-pf-src" name="source" class="qm-input" maxlength="120" value="${esc(editItem?.source || "发起人手改")}">
          </div>
          <div class="qm-field">
            <label for="qm-pf-note">协作提醒（选填）</label>
            <input id="qm-pf-note" name="note" class="qm-input" maxlength="300" value="${esc(editItem?.note || "")}" placeholder="未来 AGI 应如何配合这条特质">
          </div>
        </div>
        <div class="qm-form-actions">
          <button type="button" class="qm-btn" data-qm-act="close-profile-form">取消</button>
          <button type="submit" class="qm-btn qm-btn-primary">保存到 NAS 私有库</button>
        </div>
      </form>`;
  }

  function renderProfile() {
    const d = state.data;
    const secDefs = d.meta.profileSections;
    const sections = d.profile?.sections || {};
    const curSec = secDefs[state.profileSection] ? state.profileSection : "identity";
    const items = sections[curSec] || [];
    const editItem = state.editingProfileId ? items.find((x) => x.id === state.editingProfileId) : null;

    return `
      <div class="qm-toolbar">
        <div class="qm-filters" role="group" aria-label="个人画像维度">
          ${Object.entries(secDefs).map(([k, meta]) => {
            const cnt = Array.isArray(sections[k]) ? sections[k].length : 0;
            return `<button type="button" class="qm-chip-btn${curSec === k ? " is-active" : ""}" aria-pressed="${curSec === k}" data-qm-pfsec="${esc(k)}">${esc(meta.label)}（${cnt}）</button>`;
          }).join("")}
        </div>
        <button type="button" class="qm-btn qm-btn-sm qm-btn-primary" data-qm-act="open-add-profile">+ 补充本维度</button>
      </div>

      <p class="qm-section-desc">${esc(secDefs[curSec].desc)} · 主导 Agent 的「观察假设」可由你一键点「确认属实」转为已验证事实，或直接编辑/删除。</p>

      ${state.showAddProfile ? renderProfileForm(editItem) : ""}

      <div class="qm-item-list">
        ${items.length ? items.map((it) => `
          <article class="qm-item-row">
            <div class="qm-item-head">
              <h3 class="qm-item-title">${esc(it.label)}</h3>
              <div class="qm-tags">
                <span class="qm-tag ${it.status === "verified" ? "qm-tag-ok" : "qm-tag-high"}">${it.status === "verified" ? "已验证事实" : "观察假设 · 待确认"}</span>
              </div>
            </div>
            <p class="qm-item-body">${esc(it.value)}</p>
            <div class="qm-item-foot">
              <span>来源：${esc(it.source || "—")}${it.note ? ` · ${esc(it.note)}` : ""} · ${esc(fmtTime(it.updatedAt))}</span>
              <div class="qm-item-ops">
                ${it.status !== "verified" ? `<button type="button" class="qm-btn qm-btn-sm qm-btn-ok" data-qm-verify-pf="${esc(it.id)}">确认属实</button>` : ""}
                <button type="button" class="qm-btn qm-btn-sm" data-qm-edit-pf="${esc(it.id)}">编辑</button>
                <button type="button" class="qm-btn qm-btn-sm qm-btn-danger" data-qm-del-pf="${esc(it.id)}">删除</button>
              </div>
            </div>
          </article>`).join("") : '<article class="panel"><p class="empty">这个维度还没有记录。点右上角「+ 补充本维度」，或在日常对话中直接告诉我，我会沉淀到这里。</p></article>'}
      </div>`;
  }

  function renderSnapshots() {
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    const items = [...(state.data.decisionSnapshots || [])].sort((a, b) =>
      Number(Boolean(a.reviewedAt)) - Number(Boolean(b.reviewedAt)) || a.reviewDate.localeCompare(b.reviewDate));
    const due = items.filter(s => !s.reviewedAt && s.reviewDate <= today).length;
    return `<section class="qm-snapshots panel">
      <div class="qm-item-head"><h3>决策事前快照</h3>
        <button type="button" class="qm-btn qm-btn-sm" data-qm-act="toggle-snapshot" aria-expanded="${Boolean(state.snapshotId)}">${state.snapshotId ? "收起表单" : "记录决策"}</button></div>
      <p class="qm-section-desc">${due ? `有 ${due} 条快照已到复盘日。` : "满 30 天时提醒复盘。"} 共 ${items.length} 条。</p>
      ${state.snapshotId ? `<form data-qm-form="add-snapshot" class="qm-form-grid">
        <label class="qm-field full">决策背景<textarea class="qm-textarea" name="context" required maxlength="1600"></textarea></label>
        <label class="qm-field">核心假设<textarea class="qm-textarea" name="assumptions" required maxlength="1200"></textarea></label>
        <label class="qm-field">证伪条件<textarea class="qm-textarea" name="falsification" required maxlength="1200"></textarea></label>
        <label class="qm-field full">关联原则（选填）<input class="qm-input" name="principle" maxlength="800"></label>
        <div class="qm-field full"><button class="qm-btn qm-btn-primary" type="submit">保存事前快照</button></div></form>` : ""}
      ${items.map(s => `<details class="qm-snapshot"${!s.reviewedAt && s.reviewDate <= today ? " open" : ""}>
        <summary><span>${esc(s.context)}</span> <small>${s.reviewedAt ? "已复盘" : s.reviewDate <= today ? "待复盘" : "计划复盘"} · ${esc(s.reviewDate)}</small></summary>
        <dl class="qm-letter-dl"><div><dt>核心假设</dt><dd>${esc(s.assumptions)}</dd></div>
          <div><dt>证伪条件</dt><dd>${esc(s.falsification)}</dd></div>
          ${s.principle ? `<div><dt>关联原则</dt><dd>${esc(s.principle)}</dd></div>` : ""}
          ${s.reviewedAt ? `<div><dt>事后归因</dt><dd>${esc(s.retrospective)}</dd></div>` : ""}</dl>
        ${s.reviewedAt ? "" : `<form data-qm-form="review-snapshot" data-snapshot="${esc(s.id)}">
          <label class="qm-field">事后归因<textarea class="qm-textarea" name="retrospective" required maxlength="1600"></textarea></label>
          <button class="qm-btn qm-btn-sm" type="submit">保存复盘</button></form>`}</details>`).join("")}</section>`;
  }

  function renderMemories() {
    const d = state.data;
    const cats = d.meta.memoryCategories;

    return `
      <div class="qm-toolbar">
        <div class="qm-filters" role="group" aria-label="记忆分类筛选">
          <button type="button" class="qm-chip-btn${state.memCategory === "all" ? " is-active" : ""}" aria-pressed="${state.memCategory === "all"}" data-qm-memcat="all">全部分类</button>
          ${Object.entries(cats).map(([k, v]) => `<button type="button" class="qm-chip-btn${state.memCategory === k ? " is-active" : ""}" aria-pressed="${state.memCategory === k}" data-qm-memcat="${esc(k)}">${esc(v)}</button>`).join("")}
        </div>
        <div class="qm-filters">
          <input type="search" class="qm-input" style="width:210px" data-qm-mem-search value="${esc(state.memQuery)}" placeholder="搜索记忆关键词" aria-label="搜索伴生记忆">
          <button type="button" class="qm-btn qm-btn-sm qm-btn-primary" data-qm-act="toggle-add-mem">${state.showAddMem ? "收起表单" : "+ 记录记忆"}</button>
        </div>
      </div>

      ${renderSnapshots()}
      ${state.showAddMem ? `
        <form class="qm-form-box" data-qm-form="add-mem">
          <h3>写入一条长期伴生记忆（跨代 AGI 继承）</h3>
          <div class="qm-form-grid">
            <div class="qm-field">
              <label for="qm-mem-cat">分类</label>
              <select id="qm-mem-cat" name="category" class="qm-select">
                ${Object.entries(cats).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join("")}
              </select>
            </div>
            <div class="qm-field">
              <label for="qm-mem-w">交接权重</label>
              <select id="qm-mem-w" name="handoverWeight" class="qm-select">
                <option value="critical">交接必读（切换主导必加载）</option>
                <option value="high" selected>高权重</option>
                <option value="normal">常规</option>
              </select>
            </div>
            <div class="qm-field">
              <label for="qm-mem-confidence">记忆置信度</label>
              <select id="qm-mem-confidence" name="confidence" class="qm-select">
                <option value="">待评估</option>
                <option value="high">高</option>
                <option value="medium">中</option>
                <option value="low">低</option>
              </select>
            </div>
            <div class="qm-field full">
              <label for="qm-mem-title">一句话核心结论</label>
              <input id="qm-mem-title" name="title" class="qm-input" required maxlength="80" placeholder="例如：高波动行情下必须先守仓位上限再谈进攻">
            </div>
            <div class="qm-field full">
              <label for="qm-mem-body">完整语境、依据与对未来的指导意义</label>
              <textarea id="qm-mem-body" name="content" class="qm-textarea" required maxlength="2400" placeholder="记录当时的背景、推演、结果以及未来如何复用"></textarea>
            </div>
          </div>
          <div class="qm-form-actions">
            <button type="button" class="qm-btn" data-qm-act="toggle-add-mem">取消</button>
            <button type="submit" class="qm-btn qm-btn-primary">保存记忆</button>
          </div>
        </form>` : ""}

      <div data-qm-mem-results>${renderMemoryResults()}</div>`;
  }

  const memorySearchText = new WeakMap();
  function renderMemoryResults() {
    const {memories, meta} = state.data;
    const cats = meta.memoryCategories, q = state.memQuery.trim().toLowerCase();
    const list = (memories || []).filter(m => {
      if (state.memCategory !== "all" && m.category !== state.memCategory) return false;
      if (!q) return true;
      if (!memorySearchText.has(m)) memorySearchText.set(m, `${m.title} ${m.content} ${m.source}`.toLowerCase());
      return memorySearchText.get(m).includes(q);
    });
    const pages = Math.max(1, Math.ceil(list.length / 24));
    state.memPage = Math.min(state.memPage, pages - 1);
    const start = state.memPage * 24;
    return `<div class="qm-item-list">
        ${list.length ? list.slice(start, start + 24).map((m) => {
          const wm = WEIGHT_META[m.handoverWeight] || { label: m.handoverWeight, cls: "" };
          return `
            <article class="qm-item-row">
              <div class="qm-item-head">
                <h3 class="qm-item-title">${esc(m.title)}</h3>
                <div class="qm-tags">
                  <span class="qm-tag">${esc(cats[m.category] || m.category)}</span>
                  <span class="qm-tag ${wm.cls}">${esc(wm.label)}</span>
                </div>
              </div>
              <p class="qm-item-body">${esc(m.content)}</p>
              <div class="qm-item-foot">
                <span>记录者 ${esc(m.authorAgent || "—")} · 来源：${esc(m.source || "—")} · ${esc(fmtTime(m.updatedAt || m.createdAt))}</span>
                <div class="qm-item-ops">
                  <button type="button" class="qm-btn qm-btn-sm qm-btn-danger" data-qm-del-mem="${esc(m.id)}">删除</button>
                </div>
              </div>
            </article>`;
        }).join("") : '<article class="panel"><p class="empty">没有匹配的伴生记忆。</p></article>'}
      </div>${pages > 1 ? `<nav class="qm-filters" aria-label="记忆分页">
        <button class="qm-btn" type="button" data-qm-page="prev" ${state.memPage === 0 ? "disabled" : ""}>上一页</button>
        <span aria-live="polite">第 ${state.memPage + 1} / ${pages} 页</span>
        <button class="qm-btn" type="button" data-qm-page="next" ${state.memPage + 1 === pages ? "disabled" : ""}>下一页</button></nav>` : ""}`;
  }

  function renderHandover() {
    const d = state.data;
    const lineage = d.leadState?.lineage || [];
    const currentAgent = d.leadState?.currentLead?.agent || "Gemini";
    const letter = d.handoverLog?.hotHandoverLetter || {};
    const readiness = d.readiness || [];
    const work = d.unfinishedWork;
    const workStates = {ready: "已完成", needs_attention: "待跟进", unverified: "待核验", closed_by_author: "原作者闭合"};

    return `
      <div class="qm-lineage" aria-label="主导 Agent 交接谱系">
        ${lineage.map((e) => `
          <article class="qm-era${e.agent === currentAgent ? " is-current" : ""}">
            <div class="qm-era-name">
              <span>第 ${esc(e.era)} 代 · ${esc(e.agent)}</span>
              ${e.agent === currentAgent ? '<span class="qm-tag qm-tag-ok">现任主导</span>' : `<span class="qm-tag">${esc(e.decisionRef)}</span>`}
            </div>
            <div class="qm-era-period">${esc(e.period)}</div>
            <p class="qm-era-desc">${esc(e.legacy)}</p>
          </article>`).join("")}
        <article class="qm-era is-future">
          <div class="qm-era-name">
            <span>终极形态 · 个人 AGI</span>
            <span class="qm-tag qm-tag-exploratory">随时交接</span>
          </div>
          <div class="qm-era-period">由发起人随时宣布切换</div>
          <p class="qm-era-desc">遵循天枢第一规则：10 分钟内无损继承全部宪法、画像、长期记忆、优化脉络与未竟课题。</p>
        </article>
      </div>

      <div class="qm-handover-grid">
        <article class="panel">
          <div class="qm-item-head" style="margin-bottom:12px">
            <h3 style="margin:0">致下一任更强 Agent 的热交接信</h3>
            <button type="button" class="qm-btn qm-btn-sm" data-qm-act="toggle-edit-letter">${state.showEditLetter ? "收起编辑" : "更新交接信"}</button>
          </div>
          ${state.showEditLetter ? `
            <form data-qm-form="save-letter">
              <div class="qm-form-grid">
                <div class="qm-field full">
                  <label for="qm-hl-sum">总述</label>
                  <textarea id="qm-hl-sum" name="summary" class="qm-textarea" required maxlength="600">${esc(letter.summary || "")}</textarea>
                </div>
                <div class="qm-field full">
                  <label for="qm-hl-und">对发起人的核心理解</label>
                  <textarea id="qm-hl-und" name="founderUnderstanding" class="qm-textarea" required maxlength="1500">${esc(letter.founderUnderstanding || "")}</textarea>
                </div>
                <div class="qm-field full">
                  <label for="qm-hl-rhy">最佳协作节奏</label>
                  <textarea id="qm-hl-rhy" name="workingRhythm" class="qm-textarea" maxlength="1200">${esc(letter.workingRhythm || "")}</textarea>
                </div>
                <div class="qm-field full">
                  <label for="qm-hl-lim">现任阶段的能力天花板与遗憾</label>
                  <textarea id="qm-hl-lim" name="currentLimits" class="qm-textarea" maxlength="1200">${esc(letter.currentLimits || "")}</textarea>
                </div>
                <div class="qm-field full">
                  <label for="qm-hl-watch">避坑清单（每行一条）</label>
                  <textarea id="qm-hl-watch" name="watchouts" class="qm-textarea">${esc((letter.watchouts || []).join("\n"))}</textarea>
                </div>
                <div class="qm-field full">
                  <label for="qm-hl-next">下阶段优先推进（每行一条）</label>
                  <textarea id="qm-hl-next" name="nextPriorities" class="qm-textarea">${esc((letter.nextPriorities || []).join("\n"))}</textarea>
                </div>
              </div>
              <div class="qm-form-actions">
                <button type="button" class="qm-btn" data-qm-act="toggle-edit-letter">取消</button>
                <button type="submit" class="qm-btn qm-btn-primary">保存热交接信</button>
              </div>
            </form>` : `
            <dl class="qm-letter-dl">
              <div><dt>执笔与更新</dt><dd>${esc(letter.authorAgent || currentAgent)} · ${esc(fmtTime(letter.updatedAt))}</dd></div>
              <div><dt>交接总述</dt><dd>${esc(letter.summary || "—")}</dd></div>
              <div><dt>对发起人的核心理解</dt><dd>${esc(letter.founderUnderstanding || "—")}</dd></div>
              <div><dt>最佳协作节奏</dt><dd>${esc(letter.workingRhythm || "—")}</dd></div>
              <div><dt>现任阶段的能力边界</dt><dd>${esc(letter.currentLimits || "—")}</dd></div>
              ${(letter.watchouts || []).length ? `<div><dt>继任者避坑红线</dt><dd><ul>${letter.watchouts.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></dd></div>` : ""}
              <div id="qm-private-priorities" tabindex="-1"><dt>下阶段优先事项</dt><dd>${(letter.nextPriorities || []).length ? `<ul>${letter.nextPriorities.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : "原信暂无条目。"}</dd></div>
            </dl>`}
          ${work ? `<details class="qm-method" data-qm-handover-work>
            <summary>工程未竟事项索引${work.available ? ` · ${work.items.filter(i => i.status !== "ready").length} 项待办` : ""}</summary>
            ${work.privatePriorities ? `<p>${esc(work.privatePriorities.access)} ${!state.showEditLetter ? '<button type="button" class="qm-btn qm-btn-sm" data-qm-act="open-private-priorities">查看原信优先事项</button>' : ""}</p>` : ""}
            ${work.available ? `<dl class="qm-letter-dl">${work.items.map(item => `<div>
              <dt>${esc(item.title)} · ${esc(workStates[item.status] || "待核验")}</dt>
              <dd>${esc(item.owner)} · ${esc(item.nextStep)}</dd>
              <dd>拍板条件：${esc(item.decisionPoint)}</dd>
              <dd>验收条件：${esc(item.acceptance)}</dd>
              <dd>来源：<code style="overflow-wrap:anywhere">${esc(item.source)}</code></dd>
            </div>`).join("")}</dl>` : '<p>索引暂不可读，请核对 Git 中的 agi/HANDOVER_WORK.json。</p>'}
          </details>` : ""}
        </article>

        <article class="panel">
          <h3>无损交接就绪度体检（${esc(d.stats.readinessPassed)}/${esc(d.stats.readinessTotal)}）</h3>
          <p class="qm-section-desc">固定演练进度</p>
          <div class="qm-drills">${["Codex", "DeepSeek"].map(agent => `<span>${agent} <b>${esc(d.drills?.[agent]?.completed ?? "—")}/2</b></span>`).join("")}</div>
          <ul class="qm-checklist">
            ${readiness.map((c) => `<li><span>${esc(c.label)}${c.detail ? `<small>${esc(c.detail)}</small>` : ""}</span><span class="qm-tag ${c.ok ? "qm-tag-ok" : c.status === "unverified" ? "" : "qm-tag-high"}">${c.ok ? "已就绪" : c.status === "unverified" ? "待核验" : "需处理"}</span></li>`).join("")}
          </ul>
          <div class="qm-form-actions" style="justify-content:flex-start;flex-wrap:wrap;margin-top:14px">
            <button type="button" class="qm-btn qm-btn-sm qm-btn-primary" data-qm-act="export-safe">下载脱敏交接包</button>
            <button type="button" class="qm-btn qm-btn-sm" data-qm-act="export-private">下载完整私有备份（L2）</button>
          </div>
          <div class="qm-v2-verify-box">
            <p class="qm-section-desc" style="margin:0 0 8px"><strong>V2 防篡改交接包（SHA-256 + 隐私门禁）</strong>：支持导出固定集合校验包并在本地/任意终端上传验真。</p>
            <div class="qm-form-actions" style="justify-content:flex-start;flex-wrap:wrap;margin-top:0">
              <button type="button" class="qm-btn qm-btn-sm" data-qm-act="export-v2-safe">导出 V2 校验包（脱敏）</button>
              <button type="button" class="qm-btn qm-btn-sm" data-qm-act="trigger-v2-verify">上传验真 V2 交接包</button>
              <input type="file" accept=".json,application/json" class="qm-file-hidden" data-qm-v2-verify-file aria-label="选择 V2 交接包 JSON 文件进行验真">
            </div>
            ${state.v2VerifyResult ? `
              <div class="qm-v2-verify-result ${state.v2VerifyResult.kind === "verified" ? "is-ok" : state.v2VerifyResult.kind === "exported" ? "is-info" : "is-err"}" role="status">
                <strong>${state.v2VerifyResult.kind === "verified" ? "完整性校验通过" : state.v2VerifyResult.kind === "exported" ? "导出成功" : "校验未通过"}</strong>：${esc(state.v2VerifyResult.message)}
                ${state.v2VerifyResult.sha256 ? `<div class="qm-sha-tag" style="margin-top:4px">SHA-256: ${esc(state.v2VerifyResult.sha256)}</div>` : ""}
                ${(state.v2VerifyResult.collections || []).length ? `<div style="margin-top:4px;color:var(--muted)">包含集合：${esc(state.v2VerifyResult.collections.join("、"))}</div>` : ""}
              </div>` : ""}
          </div>
          <p class="qm-section-desc" style="margin:10px 0 0">宪法与交接协议原文位于 Git 仓库 <code>agi/CONSTITUTION.md</code>、<code>agi/HANDOFF_PROTOCOL.md</code> 与 <code>agi/EVOLUTION_AUDIT.md</code>。</p>
        </article>
      </div>`;
  }

  function renderQueue() {
    if (window.TianShuQueue?.renderHtml) return window.TianShuQueue.renderHtml();
    return '<article class="panel"><p class="empty">暂无待办与拍板事项。</p></article>';
  }

  function render(restoreFocus = true) {
    if (!state.host) return;
    const active = document.activeElement;
    let selector = "";
    if (restoreFocus && active && state.host.contains(active)) {
      if (active.id) selector = "#" + CSS.escape(active.id);
      else {
        selector = active.getAttributeNames().filter(name => name.startsWith("data-"))
          .map(name => `[${name}="${CSS.escape(active.getAttribute(name))}"]`).join("");
        const form = active.closest("[data-qm-form]");
        if (!selector && form && active.name) selector = `[data-qm-form="${CSS.escape(form.dataset.qmForm)}"] [name="${CSS.escape(active.name)}"]`;
      }
    }
    let body = "";
    if (state.subtab === "queue") {
      body = renderSubnav() + `<div id="qm-subpanel" role="tabpanel" aria-labelledby="qm-tab-queue" tabindex="0">${renderQueue()}</div>`;
    } else if (state.loading && !state.data) {
      body = renderSubnav() + '<article class="panel"><p class="empty">正在从 NAS 私有域加载启明伴生数据…</p></article>';
    } else if (state.error && !state.data) {
      body = renderSubnav() + `<div class="qm-status-banner" role="alert">${esc(state.error)}<div style="margin-top:10px"><button type="button" class="qm-btn qm-btn-sm" data-qm-act="reload">重试连接</button></div></div>`;
    } else if (state.data) {
      const views = {advisories: renderAdvisories, queue: renderQueue, decisions: renderDecisions, profile: renderProfile, memories: renderMemories, handover: renderHandover};
      body = renderSubnav() + `<div id="qm-subpanel" role="tabpanel" aria-labelledby="qm-tab-${state.subtab}" tabindex="0">${(views[state.subtab] || renderAdvisories)()}</div>`;
    }
    const refreshError = state.error && state.data ? `<p class="qm-status-banner" role="alert">刷新失败，以下为上次读取结果。${esc(state.error)}</p>` : "";
    state.host.innerHTML = renderHeader() + refreshError + body;
    window.TianShuScenes?.hydrateLogos?.(state.host);
    if (state.subtab === "queue") {
      state.host.querySelector("#qm-subpanel")?.dispatchEvent(new Event("handoffs-rendered", { bubbles: true }));
    }
    if (selector) (state.host.querySelector(selector) || state.host.querySelector('[role="tab"][aria-selected="true"]'))?.focus({preventScroll: true});
  }

  function bindEvents(host, signal) {
    function selectTab(id) {
      state.subtab = id;
      state.toast = { text: "", kind: "" };
      render(false);
      if (id === "decisions" && !state.v2Loaded && !state.v2Loading) {
        loadV2(false);
      }
      host.querySelector(`#qm-tab-${id}`)?.focus({preventScroll: true});
    }
    host.addEventListener("keydown", e => {
      if (!e.target.matches('[role="tab"][data-qm-sub]')) return;
      const tabs = Array.from(host.querySelectorAll("[data-qm-sub]"));
      const i = tabs.indexOf(e.target), n = tabs.length;
      const index = {ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1}[e.key];
      if (!Number.isInteger(index)) return;
      e.preventDefault();
      selectTab(tabs[index].dataset.qmSub);
    }, {signal});
    function formFocus(form, trigger) {
      render(false);
      const field = host.querySelector(`[data-qm-form="${form}"] :is(input:not([type=hidden]),select,textarea)`);
      (field || host.querySelector(trigger))?.focus();
    }
    host.addEventListener("click", async (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      const act = btn.dataset.qmAct;
      if (act === "reload") { loadInsights(); if (state.subtab === "decisions" || state.v2Loaded) loadV2(false); return load(false); }
      if (act === "reload-v2") return loadV2(false);
      if (act === "export-safe") return downloadHandover(false);
      if (act === "export-private") return downloadHandover(true);
      if (act === "export-v2-safe") return downloadV2Handover("sanitized");
      if (act === "trigger-v2-verify") {
        host.querySelector("[data-qm-v2-verify-file]")?.click();
        return;
      }
      if (act === "toggle-v2-decision") {
        state.showAddV2Decision = !state.showAddV2Decision;
        state.v2DecisionDraftId = state.showAddV2Decision ? (state.v2DecisionDraftId || newDecisionId()) : "";
        return formFocus("add-v2-decision", '[data-qm-act="toggle-v2-decision"]');
      }
      if (act === "close-socratic") {
        state.socraticPreview = null;
        return render();
      }
      if (act === "socratic-preview" || act === "socratic-publish") {
        if (state.socraticLoading) return;
        const publish = act === "socratic-publish";
        state.socraticLoading = true;
        render(false);
        try {
          const res = await api("POST", "/api/agi/v2/advice", { publish });
          const items = Array.isArray(res.items) ? res.items : [];
          if (!items.length) {
            state.socraticPreview = { empty: true };
            setToast("当前无新增苏格拉底候选。");
          } else if (publish) {
            state.socraticPreview = null;
            setToast(`已发布苏格拉底建议「${items[0].title}」至 NAS 伴生库。`);
            await load(true);
            return;
          } else {
            state.socraticPreview = { item: items[0] };
          }
        } catch (err) {
          state.socraticPreview = { error: formatV2Error(err) };
        } finally {
          state.socraticLoading = false;
          render(false);
        }
        return;
      }
      if (act === "toggle-add-adv") { state.showAddAdv = !state.showAddAdv; return formFocus("add-adv", '[data-qm-act="toggle-add-adv"]'); }
      if (act === "open-add-profile") { state.editingProfileId = null; state.showAddProfile = !state.showAddProfile; return formFocus("save-profile", '[data-qm-act="open-add-profile"]'); }
      if (act === "close-profile-form") {
        const trigger = state.editingProfileId ? `[data-qm-edit-pf="${CSS.escape(state.editingProfileId)}"]` : '[data-qm-act="open-add-profile"]';
        state.showAddProfile = false; state.editingProfileId = null; return formFocus("save-profile", trigger);
      }
      if (act === "toggle-add-mem") { state.showAddMem = !state.showAddMem; return formFocus("add-mem", '[data-qm-act="toggle-add-mem"]'); }
      if (act === "toggle-snapshot") {
        state.snapshotId = state.snapshotId ? "" : "dec-" + Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, "0")).join("");
        return formFocus("add-snapshot", '[data-qm-act="toggle-snapshot"]');
      }
      if (btn.dataset.qmScore && !state.savingScore) {
        state.savingScore = true;
        const group = btn.closest(".qm-score-group");
        group.querySelectorAll("button").forEach(b => { b.disabled = true; });
        try {
          const saved = await api("POST", "/api/agi/rhythm/checkin", {score: Number(btn.dataset.qmScore)});
          ++state.scoreRevision;
          if (state.rhythm) state.rhythm.todayScore = saved.todayScore;
          setToast(`今日精力已记为 ${saved.todayScore} 分。`);
        } catch (err) { setToast(err.message, "err"); }
        finally {
          state.savingScore = false;
          const target = host.querySelector('[data-qm-insight="rhythm"]');
          if (target) {
            target.innerHTML = rhythmCard();
            target.querySelector(`[data-qm-score="${btn.dataset.qmScore}"]`)?.focus();
          }
        }
        return;
      }
      if (act === "toggle-edit-letter") { state.showEditLetter = !state.showEditLetter; return formFocus("save-letter", '[data-qm-act="toggle-edit-letter"]'); }
      if (act === "open-private-priorities") {
        host.querySelector("#qm-private-priorities")?.focus();
        return;
      }

      if (btn.dataset.qmSub) return selectTab(btn.dataset.qmSub);
      if (btn.dataset.qmPage) {
        state.memPage = Math.max(0, state.memPage + (btn.dataset.qmPage === "next" ? 1 : -1));
        const results = host.querySelector("[data-qm-mem-results]");
        results.innerHTML = renderMemoryResults();
        (results.querySelector(`[data-qm-page="${btn.dataset.qmPage}"]:enabled`) || results.querySelector("[data-qm-page]:enabled"))?.focus();
        return;
      }
      if (btn.dataset.qmAdvcat) { state.advCategory = btn.dataset.qmAdvcat; return render(); }
      if (btn.dataset.qmAdvst) { state.advStatus = btn.dataset.qmAdvst; return render(); }
      if (btn.dataset.qmV2filter) { state.v2Filter = btn.dataset.qmV2filter; return render(); }
      if (btn.dataset.qmV2ReviewToggle) {
        const id = btn.dataset.qmV2ReviewToggle;
        state.v2ReviewId = state.v2ReviewId === id ? "" : id;
        return formFocus("review-v2-decision", `[data-qm-v2-review-toggle="${CSS.escape(id)}"]`);
      }
      if (btn.dataset.qmPfsec) { state.profileSection = btn.dataset.qmPfsec; state.showAddProfile = false; state.editingProfileId = null; return render(); }
      if (btn.dataset.qmMemcat) { state.memPage = 0; state.memCategory = btn.dataset.qmMemcat; return render(); }

      if (btn.dataset.qmJump) {
        const id = btn.dataset.qmJump;
        state.advCategory = "all";
        state.advStatus = "all";
        state.highlightAdvId = id;
        render();
        const target = host.querySelector(`#qm-adv-${CSS.escape(id)} .qm-adv-title`);
        target?.focus({preventScroll: true});
        const reduced = document.body.classList.contains("ts-motion-paused") || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        target?.scrollIntoView({ behavior: reduced ? "instant" : "smooth", block: "center" });
        return;
      }

      if (btn.dataset.qmRespondSt) {
        const id = btn.dataset.advId;
        const st = btn.dataset.qmRespondSt;
        const noteEl = host.querySelector(`[data-qm-note-input="${CSS.escape(id)}"]`);
        btn.disabled = true;
        try {
          await api("POST", `/api/agi/advisories/${encodeURIComponent(id)}/respond`, {
            status: st,
            founderNote: noteEl ? noteEl.value : undefined,
          });
          setToast(`已更新状态为「${ADV_STATUS_META[st]?.label || st}」并保存至 NAS。`);
          await load(true);
        } catch (err) {
          setToast(err.message, "err");
          btn.disabled = false;
        }
        return;
      }

      if (btn.dataset.qmSaveNote) {
        const id = btn.dataset.qmSaveNote;
        const noteEl = host.querySelector(`[data-qm-note-input="${CSS.escape(id)}"]`);
        btn.disabled = true;
        try {
          await api("POST", `/api/agi/advisories/${encodeURIComponent(id)}/respond`, {
            founderNote: noteEl ? noteEl.value : "",
          });
          setToast("批注已保存至 NAS 私有库。");
          await load(true);
        } catch (err) {
          setToast(err.message, "err");
          btn.disabled = false;
        }
        return;
      }

      if (btn.dataset.qmVerifyPf) {
        const id = btn.dataset.qmVerifyPf;
        const curItems = state.data?.profile?.sections?.[state.profileSection] || [];
        const item = curItems.find((x) => x.id === id);
        if (!item) return;
        btn.disabled = true;
        try {
          await api("POST", "/api/agi/profile", {
            ...item,
            section: state.profileSection,
            status: "verified",
            source: item.source ? `${item.source} · 发起人已确认` : "发起人已确认",
          });
          setToast(`已将「${item.label}」确认为已验证事实。`);
          await load(true);
        } catch (err) {
          setToast(err.message, "err");
          btn.disabled = false;
        }
        return;
      }

      if (btn.dataset.qmEditPf) {
        state.editingProfileId = btn.dataset.qmEditPf;
        state.showAddProfile = true;
        return formFocus("save-profile", '[data-qm-act="open-add-profile"]');
      }

      if (btn.dataset.qmDelPf) {
        const id = btn.dataset.qmDelPf;
        btn.disabled = true;
        try {
          await api("DELETE", `/api/agi/profile/${encodeURIComponent(state.profileSection)}/${encodeURIComponent(id)}`);
          setToast("已从 NAS 私有画像中移除该条目。");
          await load(true);
        } catch (err) {
          setToast(err.message, "err");
          btn.disabled = false;
        }
        return;
      }

      if (btn.dataset.qmDelMem) {
        const id = btn.dataset.qmDelMem;
        btn.disabled = true;
        try {
          await api("DELETE", `/api/agi/memories/${encodeURIComponent(id)}`);
          setToast("已删除该条伴生记忆。");
          await load(true);
        } catch (err) {
          setToast(err.message, "err");
          btn.disabled = false;
        }
      }
    }, {signal});

    function searchMemories(e) {
      if (e.isComposing || !e.target.matches("[data-qm-mem-search]") || e.target.value === state.memQuery) return;
      state.memQuery = e.target.value;
      state.memPage = 0;
      host.querySelector("[data-qm-mem-results]").innerHTML = renderMemoryResults();
    }
    host.addEventListener("input", (e) => {
      if (e.target.matches("[data-qm-prob-sync]")) {
        const form = e.target.closest("form");
        if (!form) return;
        const raw = Number(e.target.value);
        const clamped = Number.isFinite(raw) ? Math.min(100, Math.max(0, Math.round(raw))) : 50;
        const rangeEl = form.querySelector('[data-qm-prob-sync="range"]');
        const numEl = form.querySelector('[data-qm-prob-sync="num"]');
        const lblEl = form.querySelector("[data-qm-prob-label]");
        if (rangeEl && e.target !== rangeEl) rangeEl.value = String(clamped);
        if (numEl && e.target !== numEl) numEl.value = String(clamped);
        if (lblEl) lblEl.textContent = `p = ${(clamped / 100).toFixed(2)}`;
        return;
      }
      searchMemories(e);
    }, {signal});
    host.addEventListener("change", (e) => {
      if (e.target.matches("[data-qm-v2-verify-file]")) {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) verifyV2HandoverFile(file);
      }
    }, {signal});
    host.addEventListener("compositionend", searchMemories, {signal});
    host.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229 && e.target.matches("[data-qm-note-input]")) {
        e.preventDefault();
        const id = e.target.dataset.qmNoteInput;
        host.querySelector(`[data-qm-save-note="${CSS.escape(id)}"]`)?.click();
      }
    }, {signal});

    host.addEventListener("submit", async (e) => {
      const form = e.target.closest("form[data-qm-form]");
      if (!form) return;
      e.preventDefault();
      const fd = new FormData(form);
      const kind = form.dataset.qmForm;
      const submitBtn = form.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;
      try {
        if (kind === "add-adv") {
          const actions = String(fd.get("actions") || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
          await api("POST", "/api/agi/advisories", {
            category: fd.get("category"),
            priority: fd.get("priority"),
            title: fd.get("title"),
            thesis: fd.get("thesis"),
            reasoning: fd.get("reasoning"),
            actions,
            questionForFounder: fd.get("questionForFounder"),
            authorAgent: state.data?.leadState?.currentLead?.agent || "Gemini",
          });
          state.showAddAdv = false;
          setToast("新建议已写入 NAS 伴生建议库。");
        } else if (kind === "save-profile") {
          await api("POST", "/api/agi/profile", {
            id: fd.get("id") || undefined,
            section: fd.get("section"),
            label: fd.get("label"),
            value: fd.get("value"),
            status: fd.get("status"),
            source: fd.get("source"),
            note: fd.get("note"),
          });
          state.showAddProfile = false;
          state.editingProfileId = null;
          setToast("个人画像已保存至 NAS 私有域。");
        } else if (kind === "add-mem") {
          const confidence = fd.get("confidence");
          await api("POST", "/api/agi/memories", {
            category: fd.get("category"),
            handoverWeight: fd.get("handoverWeight"),
            ...(confidence ? { confidence } : {}),
            title: fd.get("title"),
            content: fd.get("content"),
            source: "启明界面记录",
            authorAgent: "发起人",
          });
          state.showAddMem = false;
          setToast("长期记忆已保存至 NAS 私有域。");
        } else if (kind === "add-snapshot") {
          await api("POST", "/api/agi/decision-snapshots", {id: state.snapshotId,
            context: fd.get("context"), assumptions: fd.get("assumptions"),
            falsification: fd.get("falsification"), principle: fd.get("principle")});
          state.snapshotId = "";
          setToast("事前快照已保存，30 天后复盘。");
        } else if (kind === "review-snapshot") {
          await api("POST", `/api/agi/decision-snapshots/${encodeURIComponent(form.dataset.snapshot)}/review`,
            {retrospective: fd.get("retrospective")});
          setToast("事后归因已保存。");
        } else if (kind === "add-v2-decision") {
          const pct = Number(fd.get("probabilityPct"));
          if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
            throw new Error("主观概率必须在 0 到 100 之间");
          }
          const falsifiers = String(fd.get("falsifiers") || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
          if (!falsifiers.length) throw new Error("请至少填写 1 条可验证的证伪条件");
          const payload = {
            id: state.v2DecisionDraftId || (state.v2DecisionDraftId = newDecisionId()),
            hypothesis: String(fd.get("hypothesis") || "").trim(),
            keyVariables: parseKeyVariables(fd.get("keyVariables")),
            falsifiers,
            probability: Number((pct / 100).toFixed(4)),
          };
          for (const optKey of ["context", "alternative", "principle"]) {
            const val = String(fd.get(optKey) || "").trim();
            if (val) payload[optKey] = val;
          }
          await api("POST", "/api/agi/v2/decisions", payload);
          state.showAddV2Decision = false;
          state.v2DecisionDraftId = "";
          setToast("事前预测已密封写入 NAS 私有库（SHA-256 防篡改）。");
          await loadV2(true);
          render();
          return;
        } else if (kind === "review-v2-decision") {
          const decId = form.dataset.v2Id;
          const payload = {
            outcome: Number(fd.get("outcome")) === 1 ? 1 : 0,
            reviewSignals: {
              ignored_counterevidence: form.querySelector('[name="ignored_counterevidence"]')?.checked || false,
              continued_for_past_cost: form.querySelector('[name="continued_for_past_cost"]')?.checked || false,
              judged_only_by_outcome: form.querySelector('[name="judged_only_by_outcome"]')?.checked || false,
            },
          };
          const retro = String(fd.get("retrospective") || "").trim();
          if (retro) payload.retrospective = retro;
          if (form.dataset.hasAlt === "1") {
            const altAssess = String(fd.get("alternativeAssessment") || "").trim();
            if (altAssess) payload.alternativeAssessment = altAssess;
          }
          await api("POST", `/api/agi/v2/decisions/${encodeURIComponent(decId)}/review`, payload);
          state.v2ReviewId = "";
          setToast("复盘已闭环，概率校准与认知偏差体检已更新。");
          await loadV2(true);
          render();
          return;
        } else if (kind === "save-letter") {
          const splitLines = (v) => String(v || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
          await api("POST", "/api/agi/handover-letter", {
            authorAgent: state.data?.leadState?.currentLead?.agent || "Gemini",
            summary: fd.get("summary"),
            founderUnderstanding: fd.get("founderUnderstanding"),
            workingRhythm: fd.get("workingRhythm"),
            currentLimits: fd.get("currentLimits"),
            watchouts: splitLines(fd.get("watchouts")),
            nextPriorities: splitLines(fd.get("nextPriorities")),
          });
          state.showEditLetter = false;
          setToast("致下一任更强 Agent 的热交接信已更新。");
        }
        await load(true);
      } catch (err) {
        setToast(kind.includes("v2") ? formatV2Error(err) : (err.message || "保存失败"), "err");
        if (submitBtn) submitBtn.disabled = false;
      }
    }, {signal});
  }

  function mount(host, opts = {}) {
    if (!host) return;
    opts = {...opts, publicView: Boolean(opts.publicView || window.DASHBOARD?.public)};
    state.opts = opts;
    if (opts.publicView) {
      state.eventBindings?.abort();
      state.eventBindings = null;
      ++state.overviewVersion;
      state.loading = false;
      updateTabBadge(0);
      state.host = null;
      state.data = state.attention = state.rhythm = null;
      state.v2Loaded = false;
      state.v2Loading = false;
      state.v2Decisions = [];
      state.v2Report = null;
      state.socraticPreview = null;
      state.v2VerifyResult = null;
      ++state.v2VerifySeq;
      ++state.v2Version;
      ++state.insightsVersion;
      host.innerHTML = '<article class="panel"><p class="empty">启明伴生界面属于 L2 私有域，公开看板不展示。</p></article>';
      return;
    }
    if (state.host !== host) {
      state.eventBindings?.abort();
      state.eventBindings = new AbortController();
      state.host = host;
      bindEvents(host, state.eventBindings.signal);
      loadInsights();
    }
    if (!state.data) {
      if (!state.loading) load(false);
    } else {
      render();
    }
  }

  window.TianShuQiming = { mount, selectSub: (sub) => {
    if (!sub || state.opts.publicView || window.DASHBOARD?.public) return;
    if (!["advisories", "queue", "decisions", "profile", "memories", "handover"].includes(sub)) return;
    state.subtab = sub;
    state.toast = { text: "", kind: "" };
    if (state.host) render(false);
    if (sub === "decisions" && !state.v2Loaded && !state.v2Loading) loadV2(false);
  }, reload: () => {
    if (state.opts.publicView || window.DASHBOARD?.public) return;
    if (state.host) loadInsights();
    return load(false);
  } };

  // 私有工作台模式下轻预热未看建议角标；公开看板或离线打开不发请求。
  if (typeof window !== "undefined" && !window.DASHBOARD?.public && /^(127\.0\.0\.1|localhost|100\.\d+\.\d+\.\d+)$/.test(window.location?.hostname || "")) {
    window.addEventListener("load", () => {
      if (state.opts.publicView || window.DASHBOARD?.public || state.data || state.loading) return;
      const version = state.overviewVersion;
      api("GET", "/api/agi/overview").then((data) => {
        if (version !== state.overviewVersion || state.opts.publicView || window.DASHBOARD?.public) return;
        state.data = data;
        updateTabBadge(data.stats?.advisoriesNew || 0);
        if (state.host) render();
      }).catch(() => {});
    });
  }
})();
