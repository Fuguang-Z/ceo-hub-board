/* 扶摇 · 自由（财务自由条件计算）：中国省市交互地图 + 实盘联动进度 + 宜居城市耗时 Top 5 排行。
   纯离线无外部依赖；实时资金数据仅来自天枢私有接口 /api/freedom，不写入本机敏感明细、不进公开看板。
   股票盈亏沿用红盈绿亏；地图与排行采用天枢青蓝/暖金色阶，明暗主题自动适配。 */
(() => {
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fin = (v) => typeof v === "number" && Number.isFinite(v);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const sum = (a) => a.reduce((acc, v) => acc + (fin(v) ? v : 0), 0);

  const MODE_START = "2026-11-23";
  const TRADING_DAYS_PER_YEAR = 242;
  const CREDIBILITY_DAYS = 60;
  const PREF_KEY = "fuyao-fire-pref-v2";

  const DEFAULT_PARAMS = {
    baseSpend: 300000,       // 默认上海杨浦区基准年花销 30 万元
    swr: 0.035,              // 保守安全提取率 3.5%（约 28.6 倍年花销，适配长周期自由职业）
    bufferYears: 3,          // 自由职业 + 炒股现金安全垫 3 年（覆盖完整回撤周期）
    rigidShare: 0.25,        // 25% 全国统一刚性花销，75% 随当地消费水平折减
    includeHouse: true,      // 房产开关：默认开启，配置当地一套中高端自住房
    baseHouseTotal: 10000000,// 上海杨浦一套中高端自住房基准：1000 万元
    rateMode: "live",        // live: 扶摇实盘融合 | mode: 纯新模式实盘 | plan: 回本计划原表 | custom: 自定义年化
    priorRate: 0.25,         // 职业炒股保守先验年化基准 25%（样本不足 60 交易日时与新模式实盘平滑融合）
    customRate: 0.25,        // 自定义情景年化
    annualInject: 0,         // 每年额外注入炒股本金（自由职业默认 0）
  };

  // ── 格式化工具 ──
  const fmtWan = (v, d = 1) => {
    if (!fin(v)) return "暂无";
    const a = Math.abs(v), s = v < 0 ? "-" : "";
    if (a >= 1e8) return s + (a / 1e8).toFixed(2) + " 亿";
    if (a >= 1e4) return s + (a / 1e4).toFixed(d) + " 万";
    return s + Math.round(a).toLocaleString("zh-CN") + " 元";
  };
  const fmtSignedWan = (v, d = 1) => fin(v) ? (v > 0 ? "+" : "") + fmtWan(v, d) : "暂无";
  const fmtYuan = (v) => fin(v) ? "¥" + Math.round(v).toLocaleString("zh-CN") : "暂无";
  const fmtPct = (v, d = 1) => fin(v) ? (v * 100).toFixed(d) + "%" : "—";
  const fmtSignedPct = (v, d = 1) => fin(v) ? (v > 0 ? "+" : "") + (v * 100).toFixed(d) + "%" : "—";
  const fmtYears = (v) => {
    if (v === 0) return "已达成";
    if (!fin(v)) return "暂无法推算";
    if (v >= 99.5) return ">99 年";
    return v.toFixed(1) + " 年";
  };
  const shortCityName = (name) => {
    if (!name) return "";
    if (name.includes("·")) return name;
    return name
      .replace(/白族自治州|藏族羌族自治州|藏族自治州|彝族自治州|土家族苗族自治州|哈尼族彝族自治州|壮族苗族自治州|傣族自治州|傈僳族自治州|景颇族自治州|苗族侗族自治州|布依族苗族自治州|蒙古族自治州|回族自治州|朝鲜族自治州|哈萨克自治州|柯尔克孜自治州|蒙古自治州/g, "")
      .replace(/特别行政区|自治区|林区|地区|盟|市$/g, "");
  };

  function addYearsText(asOfIso, years) {
    if (years === 0) return "已达标";
    if (!fin(years) || years >= 99.5) return "超出百年测算区间";
    const base = asOfIso && /^\d{4}-\d{2}-\d{2}/.test(asOfIso) ? new Date(asOfIso.slice(0, 10) + "T00:00:00Z") : new Date();
    const months = Math.round(years * 12);
    const totalM = base.getUTCFullYear() * 12 + base.getUTCMonth() + months;
    const y = Math.floor(totalM / 12);
    const m = (totalM % 12) + 1;
    return `约 ${y} 年 ${m} 月`;
  }

  // ── 索引构建 ──
  function buildIndex(data) {
    const provByCode = new Map();
    const cityByCode = new Map();
    const cityProvMap = new Map();
    for (const p of data.provinces || []) {
      provByCode.set(p.c, p);
      for (const c of p.cs || []) {
        cityByCode.set(c.c, c);
        cityProvMap.set(c.c, p);
      }
    }
    return { provByCode, cityByCode, cityProvMap };
  }

  // ── 1. 从扶摇 /api/freedom 实时提取资金与收益率快照 ──
  function extractLiveSnapshot(S, returnsLib) {
    const book = S?.book || null;
    const asOf = book?.asOf || null;
    const inScope = (d) => d && d.d && (!asOf || d.d <= asOf);
    const rawCapDays = (book?.capital?.days || []).filter(inScope);
    const confirmedDays = rawCapDays
      .filter((d) => d.confirmed !== false && fin(d.pnl) && (d.confirmed === true || d.pnl !== 0 || fin(d.actualEquity ?? d.cash)))
      .sort((a, b) => a.d.localeCompare(b.d));
    const latestDay = confirmedDays.length ? confirmedDays[confirmedDays.length - 1] : null;
    const account = book?.history?.account || null;
    const yearly = book?.history?.yearly || [];
    const lastYear = yearly.length ? yearly[yearly.length - 1] : null;

    // 实盘在途总资产 A0
    const liveEquity = fin(latestDay?.actualEquity)
      ? latestDay.actualEquity
      : fin(latestDay?.cash)
        ? latestDay.cash
        : fin(account?.assets)
          ? account.assets
          : null;

    // 目前余额 = 扶摇开户以来累计历年盈亏/亏损额度，并补齐 account.asOf 之后新增资金日的实时盈亏
    let cumPnl = null;
    let balanceSource = "暂无扶摇累计数据";
    if (fin(account?.pnl)) {
      const accDate = String(account.asOf || "").slice(0, 10);
      const extraDays = accDate ? confirmedDays.filter((d) => d.d > accDate) : [];
      cumPnl = account.pnl + sum(extraDays.map((d) => d.pnl));
      balanceSource = extraDays.length
        ? `扶摇开户累计盈亏 + ${extraDays.length} 个新增交易日实时同步`
        : "扶摇开户以来累计盈亏（每日资金实时同步）";
    } else if (fin(lastYear?.cum)) {
      cumPnl = lastYear.cum;
      balanceSource = `扶摇历年累计盈亏（截至 ${lastYear.year}）`;
    } else if (fin(latestDay?.cum)) {
      cumPnl = latestDay.cum;
      balanceSource = "扶摇回本计划累计盈亏";
    }

    // 计算「新模式」（2026-11-23 起）实时复利表现（沿用 CEO_FUYAO_RETURNS 扣出入金口径）
    const modeDays = confirmedDays.filter((d) => d.d >= MODE_START);
    let modeCumReturn = null;
    let modeAnnualized = null;
    let modePnl = 0;
    if (modeDays.length) {
      modePnl = sum(modeDays.map((d) => d.pnl));
      if (returnsLib && typeof returnsLib.range === "function") {
        const acc = returnsLib.range();
        for (const d of modeDays) acc.add(d);
        modeCumReturn = acc.rate();
      } else {
        // 独立回退：逐日收益率连乘
        let prod = 1;
        let ok = true;
        for (const d of modeDays) {
          if (!fin(d.ret)) { ok = false; break; }
          prod *= (1 + d.ret);
        }
        modeCumReturn = ok ? prod - 1 : null;
      }
      if (fin(modeCumReturn) && modeCumReturn > -0.999) {
        const rawAnn = Math.pow(1 + modeCumReturn, TRADING_DAYS_PER_YEAR / modeDays.length) - 1;
        if (Number.isFinite(rawAnn)) modeAnnualized = clamp(rawAnn, -0.95, 5.0);
      }
    }

    // 近 20 个交易日实盘表现（供对比说明）
    const recent20 = confirmedDays.slice(-20);
    let recent20Return = null;
    if (recent20.length && returnsLib && typeof returnsLib.range === "function") {
      const acc = returnsLib.range();
      for (const d of recent20) acc.add(d);
      recent20Return = acc.rate();
    }

    // 回本计划原表月/周计划收益率
    const monthsInScope = (book?.capital?.months || []).filter(inScope);
    const weeksInScope = (book?.capital?.weeks || []).filter(inScope);
    const planMonth = monthsInScope.length ? monthsInScope[monthsInScope.length - 1]?.plan : null;
    const planWeek = weeksInScope.length ? weeksInScope[weeksInScope.length - 1]?.plan : null;
    let planAnnualized = null;
    if (fin(planMonth) && planMonth > 0) {
      planAnnualized = Math.pow(1 + planMonth, 12) - 1;
    } else if (fin(planWeek) && planWeek > 0) {
      planAnnualized = Math.pow(1 + planWeek, 50) - 1;
    }

    return {
      ready: !!book && (fin(cumPnl) || fin(liveEquity)),
      asOf: latestDay?.d || String(account?.asOf || "").slice(0, 10) || asOf || null,
      generatedAt: book?.generatedAt || null,
      cumPnl,
      balanceSource,
      liveEquity,
      latestPnl: fin(latestDay?.pnl) ? latestDay.pnl : null,
      latestRet: fin(latestDay?.ret) ? latestDay.ret : null,
      netDeposits: fin(account?.netDeposits) ? account.netDeposits : null,
      accountAnnualized: fin(account?.annualized) ? account.annualized : null,
      openedAt: account?.openedAt || null,
      modeDaysCount: modeDays.length,
      modePnl,
      modeCumReturn,
      modeAnnualized,
      recent20Return,
      planMonth: fin(planMonth) ? planMonth : null,
      planWeek: fin(planWeek) ? planWeek : null,
      planAnnualized,
      confirmedDaysCount: confirmedDays.length,
    };
  }

  // ── 2. 实时收益率解析（随新模式天数与每日收益动态更新）──
  function resolveEffectiveRate(snap, params) {
    const p = Object.assign({}, DEFAULT_PARAMS, params || {});
    if (p.rateMode === "custom") {
      const r = clamp(Number(p.customRate) || 0, -0.5, 3.0);
      return {
        rate: r,
        label: `自定义年化 ${fmtPct(r, 1)}`,
        detail: "手动情景压力测算",
        liveDriven: false,
      };
    }
    if (p.rateMode === "plan") {
      if (fin(snap?.planAnnualized) && snap.planAnnualized > 0) {
        const r = clamp(snap.planAnnualized, 0.01, 3.0);
        const srcTxt = fin(snap.planMonth) ? `原表月计划 ${fmtPct(snap.planMonth, 0)} 复利` : `原表周计划 ${fmtPct(snap.planWeek, 2)} 复利`;
        return {
          rate: r,
          label: `回本计划 ${fmtPct(r, 1)}/年`,
          detail: `${srcTxt}（上限封顶 300%）`,
          liveDriven: true,
        };
      }
      return {
        rate: p.priorRate,
        label: `回本计划待导出 · 暂按 ${fmtPct(p.priorRate, 0)}`,
        detail: "未读取到回本计划月度目标，回退至基准年化",
        liveDriven: false,
      };
    }
    if (p.rateMode === "mode") {
      if (snap && snap.modeDaysCount > 0 && fin(snap.modeAnnualized)) {
        const r = clamp(snap.modeAnnualized, -0.95, 3.0);
        return {
          rate: r,
          label: `新模式纯实盘 ${fmtSignedPct(r, 1)}/年`,
          detail: `${MODE_START} 起 ${snap.modeDaysCount} 个交易日累计 ${fmtSignedPct(snap.modeCumReturn, 2)} 折算（上限 300%）`,
          liveDriven: true,
        };
      }
      return {
        rate: null,
        label: "新模式实盘样本不足",
        detail: `尚未读取到 ${MODE_START} 起的新模式已确认收益`,
        liveDriven: true,
      };
    }
    // 默认 live：精算信誉度平滑融合（先验基准与新模式实盘随样本天数递增自动调权，防 5 天短样本爆表且逐日动态更新）
    const prior = clamp(Number(p.priorRate) || 0.30, 0.05, 1.5);
    if (snap && snap.modeDaysCount > 0 && fin(snap.modeAnnualized)) {
      const w = clamp(snap.modeDaysCount / CREDIBILITY_DAYS, 0, 1);
      const boundedLive = clamp(snap.modeAnnualized, -0.30, 1.50);
      const r = (1 - w) * prior + w * boundedLive;
      return {
        rate: r,
        label: `扶摇实时融合 ${fmtPct(r, 1)}/年`,
        detail: `新模式 ${snap.modeDaysCount} 日实盘（权重 ${Math.round(w * 100)}%，累计 ${fmtSignedPct(snap.modeCumReturn, 2)}）融合 ${fmtPct(prior, 0)} 先验基准`,
        liveDriven: true,
        weight: w,
      };
    }
    return {
      rate: prior,
      label: `职业炒股基准 ${fmtPct(prior, 1)}/年`,
      detail: "待新模式实盘数据载入后自动融合调权",
      liveDriven: false,
      weight: 0,
    };
  }

  // ── 3. 复利达成时间求解（含可选每年额外注资）──
  function solveYearsToGain(equity, gainNeeded, annualRate, annualInject = 0) {
    if (!fin(gainNeeded)) return null;
    if (gainNeeded <= 0) return 0;
    const A0 = fin(equity) && equity > 0 ? equity : 0;
    const r = fin(annualRate) ? annualRate : null;
    const C = fin(annualInject) && annualInject > 0 ? annualInject : 0;
    if (r === null) return null;
    if (C === 0) {
      if (A0 <= 0 || r <= 0) return null;
      const years = Math.log((A0 + gainNeeded) / A0) / Math.log(1 + r);
      return Number.isFinite(years) && years >= 0 ? years : null;
    }
    // 有额外年度注资时：t 年后账户累计盈利 = A(t) - A0 - C*t（注资本金本身也拉升复利底盘，且计入余额增厚）
    // 严格按「余额 = 历年累计炒股盈利 + 新增自由储备」口径：新增财富增量 ΔW(t) = A(t) - A0
    if (r <= 0) {
      return r === 0 && C > 0 ? gainNeeded / C : null;
    }
    const wealthGain = (t) => {
      const g = Math.pow(1 + r, t);
      const At = A0 * g + C * ((g - 1) / r);
      return At - A0;
    };
    if (wealthGain(120) < gainNeeded) return 120;
    let lo = 0, hi = 120;
    for (let i = 0; i < 52; i++) {
      const mid = (lo + hi) * 0.5;
      if (wealthGain(mid) >= gainNeeded) hi = mid;
      else lo = mid;
    }
    return hi;
  }

  // ── 4. 单个省/市的财务自由全量指标测算 ──
  function calcPlaceMetrics(place, data, snap, params) {
    const p = Object.assign({}, DEFAULT_PARAMS, params || {});
    const baseExp = data?.baseExp || 54765;
    const baseHouseSqm = data?.baseHouseSqm || 52000;
    const exp = fin(place?.exp) ? place.exp : baseExp;
    const hp = fin(place?.hp) ? place.hp : baseHouseSqm;
    const rawRatio = exp / baseExp;
    const rigid = clamp(Number(p.rigidShare) || 0, 0, 0.6);
    const costRatio = rigid + (1 - rigid) * rawRatio;
    const localSpend = p.baseSpend * costRatio;
    const swr = clamp(Number(p.swr) || 0.035, 0.02, 0.12);
    const bufferYears = clamp(Number(p.bufferYears) || 0, 0, 5);
    const coreCapital = localSpend / swr;
    const bufferCapital = localSpend * bufferYears;
    const financialCapital = coreCapital + bufferCapital;
    const houseRatio = hp / baseHouseSqm;
    const baseHouseTotal = clamp(Number(p.baseHouseTotal) || 10000000, 1000000, 100000000);
    const houseRefCapital = baseHouseTotal * houseRatio;
    const includeHouse = p.includeHouse !== false;
    const houseCapital = includeHouse ? houseRefCapital : 0;
    const targetCapital = financialCapital + houseCapital;
    const multiplier = (1 / swr) + bufferYears;

    const balance = fin(snap?.cumPnl) ? snap.cumPnl : null;
    const equity = fin(snap?.liveEquity) ? snap.liveEquity : null;
    const rateInfo = resolveEffectiveRate(snap, p);

    const breakevenGap = fin(balance) ? Math.max(0, -balance) : null;
    const totalGap = fin(balance) ? Math.max(0, targetCapital - balance) : null;
    const achieved = fin(balance) && balance >= targetCapital;
    const netProgress = fin(balance) && targetCapital > 0 ? balance / targetCapital : null;

    const yearsToFreedom = fin(totalGap)
      ? solveYearsToGain(equity, totalGap, rateInfo.rate, p.annualInject)
      : null;
    const yearsToBreakeven = fin(breakevenGap)
      ? solveYearsToGain(equity, breakevenGap, rateInfo.rate, p.annualInject)
      : null;

    return {
      code: place.code,
      name: place.name,
      displayName: place.displayName || shortCityName(place.name),
      provinceCode: place.provinceCode,
      provinceName: place.provinceName,
      exp,
      hp,
      source: place.source || "省级统计局基数参考",
      estimated: !!place.estimated,
      unlivable: place.unlivable || "",
      note: place.note || "",
      rawRatio,
      costRatio,
      localSpend,
      coreCapital,
      bufferCapital,
      financialCapital,
      includeHouse,
      houseRatio,
      houseRefCapital,
      houseCapital,
      targetCapital,
      multiplier,
      balance,
      equity,
      breakevenGap,
      totalGap,
      achieved,
      netProgress,
      rateInfo,
      yearsToFreedom,
      yearsToBreakeven,
      etaText: addYearsText(snap?.asOf, yearsToFreedom),
      breakevenEtaText: addYearsText(snap?.asOf, yearsToBreakeven),
    };
  }

  // ── 5. 宜居城市达标时间 Top 5（最长 & 最短）──
  function computeRankings(data, snap, params, includeHmt = false) {
    const pool = [];
    for (const pr of data?.provinces || []) {
      for (const c of pr.cs || []) {
        if (c.r !== 1) continue;
        if (c.u || pr.u) continue; // 双重护栏：剔除任何标记为不宜居的城市或省份
        pool.push({
          code: c.c,
          name: c.n,
          displayName: c.dn || shortCityName(c.n),
          provinceCode: pr.c,
          provinceName: pr.sn,
          exp: c.e,
          hp: c.h ?? pr.h,
          source: c.s || pr.s,
          estimated: !!c.est,
          unlivable: "",
          note: c.nt || "",
        });
      }
    }
    if (includeHmt) {
      for (const hc of data?.hmtRank || []) {
        const pr = (data.provinces || []).find((x) => x.c === hc.p);
        pool.push({
          code: hc.code,
          name: hc.name,
          displayName: shortCityName(hc.name).replace(/^中国/, ""),
          provinceCode: hc.p,
          provinceName: pr?.sn || hc.name,
          exp: hc.exp,
          hp: hc.hp ?? pr?.h,
          source: hc.src,
          estimated: false,
          unlivable: "",
          note: hc.note || "",
          isHmt: true,
        });
      }
    }
    const computed = pool.map((city) => calcPlaceMetrics(city, data, snap, params));
    // 按达标时间排序；若当前收益率模式导致无法算年数（如纯实盘为负），按目标资金排序仍可清晰展示高低门槛
    const cmpAsc = (a, b) => {
      const ya = fin(a.yearsToFreedom) ? a.yearsToFreedom : Infinity;
      const yb = fin(b.yearsToFreedom) ? b.yearsToFreedom : Infinity;
      if (Math.abs(ya - yb) > 1e-9) return ya - yb;
      if (Math.abs(a.targetCapital - b.targetCapital) > 1) return a.targetCapital - b.targetCapital;
      return a.code.localeCompare(b.code);
    };
    const asc = computed.slice().sort(cmpAsc);
    const shortest5 = asc.slice(0, 5);
    const longest5 = asc.slice(-5).reverse();
    const validYears = [...shortest5, ...longest5].map((x) => x.yearsToFreedom).filter(fin);
    const maxYears = validYears.length ? Math.max(...validYears, 1) : null;
    const maxTarget = Math.max(...[...shortest5, ...longest5].map((x) => x.targetCapital), 1);

    // 统计被剔除的不宜居省/市数量以便透明披露
    let excludedCount = 0;
    for (const pr of data?.provinces || []) {
      for (const c of pr.cs || []) {
        if (c.u || pr.u) excludedCount++;
      }
    }
    return {
      poolCount: computed.length,
      excludedCount,
      shortest5,
      longest5,
      maxYears,
      maxTarget,
    };
  }

  // ── 地图连续色阶（严禁紫色：低消费浅海青 -> 中段天枢蓝 -> 高消费深蓝金）──
  function mapFillColor(exp, minExp, maxExp) {
    const t = clamp((exp - minExp) / Math.max(1, maxExp - minExp), 0, 1);
    // 5 档离散清晰色阶（在深色与浅色主题下均具备良好对比，符合天枢冷青/暖金体系，绝无紫调）
    if (t < 0.20) return "var(--fy-map-1)";
    if (t < 0.42) return "var(--fy-map-2)";
    if (t < 0.65) return "var(--fy-map-3)";
    if (t < 0.85) return "var(--fy-map-4)";
    return "var(--fy-map-5)";
  }

  // ── 会话持久化 UI 偏好（不含任何个人财务数据）──
  function loadPref() {
    try {
      const raw = JSON.parse(localStorage.getItem(PREF_KEY) || "{}");
      const params = { ...DEFAULT_PARAMS, ...raw.params };
      const years = params.bufferYears;
      params.bufferYears = fin(years) ? clamp(years, 0, 5) : DEFAULT_PARAMS.bufferYears;
      return {
        params,
        includeHmt: !!raw.includeHmt,
      };
    } catch (_) {
      return { params: Object.assign({}, DEFAULT_PARAMS), includeHmt: false };
    }
  }
  function savePref(st) {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify({ params: st.params, includeHmt: st.includeHmt }));
    } catch (_) {}
  }

  // ── 组件运行时状态（跨 60 秒轮询保持地图下钻与锁定状态）──
  const saved = loadPref();
  const state = {
    drillProvince: null,     // null = 全国省图；adcode = 下钻到该省的市/区图
    lockedProvince: "310000",
    lockedCity: "310110",    // 默认上海 · 杨浦区
    hoverTarget: null,       // 鼠标悬停中的省或市（移出地图恢复 locked）
    includeHmt: saved.includeHmt,
    showSettings: false,
    params: saved.params,
  };

  function resolvePlace(data, idx, provinceCode, cityCode) {
    if (cityCode && idx.cityByCode.has(cityCode)) {
      const c = idx.cityByCode.get(cityCode);
      const pr = idx.cityProvMap.get(cityCode);
      const isDefault = c.c === data.baseCityCode;
      return {
        kind: "city",
        code: c.c,
        name: pr.t === "direct" ? `${pr.sn} · ${c.n}` : `${pr.sn} · ${c.n}`,
        displayName: isDefault ? "上海 · 杨浦区" : (c.dn || (pr.t === "direct" ? `${pr.sn} · ${c.n}` : shortCityName(c.n))),
        provinceCode: pr.c,
        provinceName: pr.sn,
        exp: c.e,
        hp: c.h ?? pr.h,
        source: c.s || (pr.t === "direct" ? pr.s : `${pr.s}（省级基数）`),
        estimated: !!c.est || (!c.s && pr.t !== "direct"),
        unlivable: c.u || pr.u || "",
        note: c.nt || "",
      };
    }
    const pr = idx.provByCode.get(provinceCode) || idx.provByCode.get(data.baseProvinceCode);
    if (!pr) return null;
    if (pr.c === data.baseProvinceCode && !cityCode && idx.cityByCode.has(data.baseCityCode)) {
      return resolvePlace(data, idx, data.baseProvinceCode, data.baseCityCode);
    }
    return {
      kind: "province",
      code: pr.c,
      name: pr.n,
      displayName: pr.sn,
      provinceCode: pr.c,
      provinceName: pr.sn,
      exp: pr.e,
      hp: pr.h,
      source: pr.s,
      estimated: false,
      unlivable: pr.u || "",
      note: pr.cs?.length ? `点击地图可下钻查看下辖 ${pr.cs.length} 个市/区` : "",
    };
  }

  // ── 贪心防重叠标注：优先保留锁定项、默认锚点与有实证公报的城市，避免中心城区密集叠字 ──
  function placeNonOverlappingLabels(candidates, minPadX = 6, minPadY = 3) {
    const boxes = [];
    const placed = [];
    const sorted = candidates.slice().sort((a, b) => (b.prio - a.prio));
    for (const item of sorted) {
      const w = Math.max(24, [...item.text].length * 10.5);
      const h = 13;
      const x1 = item.x - w / 2 - minPadX;
      const x2 = item.x + w / 2 + minPadX;
      const y1 = item.y - h / 2 - minPadY;
      const y2 = item.y + h / 2 + minPadY;
      const hit = boxes.some((b) => !(x2 < b[0] || x1 > b[2] || y2 < b[1] || y1 > b[3]));
      if (!hit || item.force) {
        boxes.push([x1, y1, x2, y2]);
        placed.push(item);
      }
    }
    return placed;
  }

  // ── 视图构建函数 ──
  function buildMapSvg(data, idx, snap, lowTarget, highTarget) {
    const [vx, vy, vw, vh] = data.viewBox || [0, 0, 760, 610];
    const drillP = state.drillProvince ? idx.provByCode.get(state.drillProvince) : null;
    const targetOf = (exp, hp) => calcPlaceMetrics({ code: "", name: "", provinceCode: "", provinceName: "", exp, hp }, data, snap, state.params).targetCapital;

    if (drillP) {
      // ── 省级市/区下钻地图 ──
      const cities = drillP.cs || [];
      const paths = cities.map((c) => {
        const isLocked = state.lockedCity === c.c;
        const isDefault = c.c === data.baseCityCode;
        const fill = mapFillColor(targetOf(c.e, c.h ?? drillP.h), lowTarget, highTarget);
        return `<path class="fy-map-shape${isLocked ? " is-locked" : ""}${isDefault ? " is-anchor" : ""}${c.u || drillP.u ? " is-unlivable" : ""}" data-map-kind="city" data-map-code="${esc(c.c)}" data-map-prov="${esc(drillP.c)}" d="${esc(c.d)}" style="--shape-fill:${fill}" tabindex="0" role="button" aria-label="${esc(drillP.sn + " " + c.n)}"/>`;
      }).join("");

      const candidates = cities.map((c) => {
        const isLocked = state.lockedCity === c.c;
        const isDefault = c.c === data.baseCityCode;
        const text = isDefault ? "杨浦区★" : shortCityName(c.n);
        const prio = (isLocked ? 100 : 0) + (isDefault ? 80 : 0) + (c.r ? 40 : 0) + (c.s ? 20 : 0);
        return { x: c.lx, y: c.ly, text, cls: isLocked ? " is-locked" : isDefault ? " is-anchor" : "", prio, force: isLocked || isDefault };
      });
      const labels = placeNonOverlappingLabels(candidates, 4, 2)
        .map((it) => `<text class="fy-map-label${it.cls}" x="${esc(it.x)}" y="${esc(it.y)}" text-anchor="middle">${esc(it.text)}</text>`)
        .join("");

      return `<svg class="fy-fire-svg is-drill" viewBox="${esc(vx)} ${esc(vy)} ${esc(vw)} ${esc(vh)}" role="img" aria-label="${esc(drillP.n)}市级财务自由地图">
        <g class="fy-map-layer">${paths}</g>
        <g class="fy-map-labels" pointer-events="none">${labels}</g>
      </svg>`;
    }

    // ── 全国省级地图 + 重点代表城市锚点 + 南海诸岛九段线框 ──
    const provPaths = (data.provinces || []).map((pr) => {
      const isLocked = state.lockedProvince === pr.c;
      const isAnchor = pr.c === data.baseProvinceCode;
      const fill = mapFillColor(targetOf(pr.e, pr.h), lowTarget, highTarget);
      return `<path class="fy-map-shape${isLocked ? " is-locked" : ""}${isAnchor ? " is-anchor" : ""}${pr.u ? " is-unlivable" : ""}" data-map-kind="province" data-map-code="${esc(pr.c)}" data-map-prov="${esc(pr.c)}" d="${esc(pr.d)}" style="--shape-fill:${fill}" tabindex="0" role="button" aria-label="${esc(pr.n)}"/>`;
    }).join("");

    const provLabelCandidates = (data.provinces || []).map((pr) => {
      const isLocked = state.lockedProvince === pr.c;
      const isAnchor = pr.c === data.baseProvinceCode;
      return {
        x: pr.lx,
        y: pr.ly,
        text: pr.sn,
        cls: isLocked ? " is-locked" : "",
        prio: (isLocked ? 100 : 0) + (isAnchor ? 80 : 0) + (pr.t === "direct" ? 30 : 10),
        force: isLocked || isAnchor || pr.c === "110000",
      };
    });
    const provLabels = placeNonOverlappingLabels(provLabelCandidates, 2, 1)
      .map((it) => `<text class="fy-map-label${it.cls}" x="${esc(it.x)}" y="${esc(it.y)}" text-anchor="middle">${esc(it.text)}</text>`)
      .join("");

    // 全国地图上的核心城市直达点（直接悬停即可查看该市，免下钻也能一眼定位热门城市与上海杨浦）
    const pins = [];
    for (const pr of data.provinces || []) {
      for (const c of pr.cs || []) {
        if (!fin(c.nx) || !fin(c.ny)) continue;
        const isAnchor = c.c === data.baseCityCode;
        const isLocked = state.lockedCity === c.c;
        pins.push(`<circle class="fy-map-pin${isAnchor ? " is-anchor" : ""}${isLocked ? " is-locked" : ""}" data-map-kind="city" data-map-code="${esc(c.c)}" data-map-prov="${esc(pr.c)}" cx="${c.nx}" cy="${c.ny}" r="${isAnchor ? 4.8 : 3.2}" tabindex="0" role="button" aria-label="${esc((c.dn || c.n) + "（市级）")}"/>`);
      }
    }

    const ins = data.inset || {};
    const insetDefs = ins.w
      ? `<defs><clipPath id="fy-scs-clip"><rect x="${esc(ins.x + 1)}" y="${esc(ins.y + 1)}" width="${ins.w - 2}" height="${ins.h - 2}" rx="3"/></clipPath></defs>`
      : "";
    const insetBox = ins.w ? `<g class="fy-map-inset" aria-label="南海诸岛">
      <rect class="fy-inset-bg" x="${esc(ins.x)}" y="${esc(ins.y)}" width="${esc(ins.w)}" height="${esc(ins.h)}" rx="4"/>
      <g clip-path="url(#fy-scs-clip)">
        ${(ins.land || []).map((d) => `<path class="fy-inset-land" d="${esc(d)}"/>`).join("")}
        ${(ins.dots || []).map((pt) => `<circle class="fy-inset-dot" cx="${esc(pt[0])}" cy="${esc(pt[1])}" r="0.8"/>`).join("")}
        ${(ins.jd || []).map((d) => `<path class="fy-inset-jd" d="${esc(d)}"/>`).join("")}
      </g>
      <rect class="fy-inset-frame" x="${esc(ins.x)}" y="${esc(ins.y)}" width="${esc(ins.w)}" height="${esc(ins.h)}" rx="4" fill="none"/>
      <text x="${esc(ins.x + ins.w / 2)}" y="${esc(ins.y + ins.h - 6)}" text-anchor="middle">南海诸岛</text>
    </g>` : "";

    return `<svg class="fy-fire-svg" viewBox="${esc(vx)} ${esc(vy)} ${esc(vw)} ${esc(vh)}" role="img" aria-label="中国各省市财务自由资金需求地图">
      ${insetDefs}
      <g class="fy-map-layer">${provPaths}</g>
      <g class="fy-map-labels" pointer-events="none">${provLabels}</g>
      <g class="fy-map-pins">${pins.join("")}</g>
      ${insetBox}
    </svg>`;
  }

  function buildProgressHTML(metrics, snap, isPreview, data) {
    if (!metrics) return `<div class="fy-empty">地区数据未就绪</div>`;
    const isDefaultAnchor = metrics.code === data.baseCityCode;
    const spendDiffPct = (metrics.costRatio - 1) * 100;
    const spendBadge = Math.abs(spendDiffPct) < 0.15
      ? "基准 1.00×"
      : `${spendDiffPct < 0 ? "较上海折减 " + Math.abs(spendDiffPct).toFixed(1) + "%" : "较上海上浮 " + spendDiffPct.toFixed(1) + "%"}（${metrics.costRatio.toFixed(2)}×）`;

    const balTone = fin(metrics.balance) && metrics.balance !== 0 ? (metrics.balance > 0 ? "fy-up" : "fy-down") : "";
    const latestDayNote = snap?.asOf
      ? `实盘本金 ${fmtWan(metrics.equity, 2)} · 更新至 ${snap.asOf.slice(5)}${fin(snap.latestPnl) ? `（当日 ${fmtSignedWan(snap.latestPnl, 2)}）` : ""}`
      : "等待扶摇实时资金载入";

    // 双段式进度条计算：左侧亏损回本段（若余额<0），右侧自由积累段（0 → 目标）
    const hasDebt = fin(metrics.balance) && metrics.balance < 0;
    const debtAbs = hasDebt ? Math.abs(metrics.balance) : 0;
    let zeroPosPct = 0;
    let fillLeftPct = 0;
    let fillWidthPct = 0;
    let progressLabel = "—";
    if (fin(metrics.balance) && metrics.targetCapital > 0) {
      if (hasDebt) {
        // 零点刻度按实际比例放置（限制在 10%~28% 区间，既真实反映填坑占比，又保证视觉清晰）
        zeroPosPct = clamp((debtAbs / (debtAbs + metrics.targetCapital)) * 100, 10, 28);
        fillLeftPct = 0;
        fillWidthPct = zeroPosPct;
        progressLabel = `${fmtPct(metrics.netProgress, 1)}（待回本）`;
      } else {
        zeroPosPct = 0;
        fillLeftPct = 0;
        fillWidthPct = clamp((metrics.balance / metrics.targetCapital) * 100, 0, 100);
        progressLabel = fmtPct(Math.min(1, metrics.balance / metrics.targetCapital), 1);
      }
    }

    const phaseDesc = metrics.achieved
      ? "当前余额已覆盖该地财务自由目标资金。"
      : hasDebt
        ? `当前处于回本攻坚期：需先盈利 ${fmtWan(metrics.breakevenGap, 1)} 填平历年累计亏损${fin(metrics.yearsToBreakeven) ? `（预计 ${fmtYears(metrics.yearsToBreakeven)}，${metrics.breakevenEtaText}）` : ""}，再累计 ${fmtWan(metrics.targetCapital, 1)} 达成自由（总缺口 ${fmtWan(metrics.totalGap, 1)}）。`
        : fin(metrics.totalGap)
          ? `距该地财务自由还差 ${fmtWan(metrics.totalGap, 1)}。`
          : "待读取扶摇累计盈亏与实时总资产。";

    const timeNote = metrics.achieved
      ? "已满足当地财务自由条件"
      : fin(metrics.yearsToFreedom)
        ? `${metrics.etaText} · ${metrics.rateInfo.label}`
        : `${metrics.rateInfo.label} · 当前收益率无法正向达标`;

    return `
      <div class="fy-fire-prog-head">
        <div>
          <div class="fy-fire-place-row">
            <h3 class="fy-fire-place">${esc(metrics.displayName)}</h3>
            ${isDefaultAnchor ? `<span class="fy-fire-tag is-anchor">默认基准</span>` : ""}
            ${isPreview ? `<span class="fy-fire-tag is-preview">地图悬停预览</span>` : ""}
            ${metrics.unlivable ? `<span class="fy-fire-tag is-warn" title="此地区已从下方宜居排行中剔除">${esc(metrics.unlivable)}</span>` : ""}
          </div>
          <p class="fy-fire-sub">即将自由职业 · 炒股 · 当地年花销 <b>${fmtWan(metrics.localSpend, 1)}/年</b>（${esc(spendBadge)}）</p>
        </div>
        ${!isDefaultAnchor && !isPreview ? `<button type="button" class="fy-fire-reset" data-fire-reset>回到上海·杨浦</button>` : ""}
      </div>

      <div class="fy-fire-metrics">
        <div class="fy-fire-metric is-primary">
          <span>财务自由目标资金</span>
          <b>${fmtWan(metrics.targetCapital, 1)}</b>
          <small>${metrics.includeHouse
            ? `金融 ${fmtWan(metrics.financialCapital, 1)}（${fmtPct(state.params.swr, 1)}提取+${state.params.bufferYears}年垫）+ 房产 ${fmtWan(metrics.houseCapital, 0)}`
            : `底仓 ${fmtWan(metrics.coreCapital, 1)}（${fmtPct(state.params.swr, 1)}提取）+ ${state.params.bufferYears}年垫 ${fmtWan(metrics.bufferCapital, 1)} · 不含房`}</small>
        </div>
        <div class="fy-fire-metric">
          <span>目前余额（扶摇累计）</span>
          <b class="${balTone}">${fmtSignedWan(metrics.balance, 2)}</b>
          <small>${esc(latestDayNote)}</small>
        </div>
        <div class="fy-fire-metric">
          <span>预计达到自由时间</span>
          <b class="fy-fire-eta">${esc(fmtYears(metrics.yearsToFreedom))}</b>
          <small>${esc(timeNote)}</small>
        </div>
      </div>

      <div class="fy-fire-bar-wrap">
        <div class="fy-fire-bar-meta">
          <span>自由进度 <b>${esc(progressLabel)}</b></span>
          <span>${fin(metrics.totalGap) ? `总缺口 ${fmtWan(metrics.totalGap, 1)}` : "等待数据"}</span>
        </div>
        <div class="fy-fire-track" role="progressbar" aria-label="${esc(metrics.displayName)}财务自由进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${fin(metrics.netProgress) ? Math.max(0, Math.round(metrics.netProgress * 100)) : 0}">
          ${hasDebt
            ? `<span class="fy-fire-fill is-debt" style="left:${fillLeftPct}%;width:${fillWidthPct.toFixed(1)}%"></span><i class="fy-fire-zero" style="left:${zeroPosPct.toFixed(1)}%" title="0 元回本线"></i>`
            : `<span class="fy-fire-fill is-pos" style="width:${fillWidthPct.toFixed(1)}%"></span>`}
        </div>
        <div class="fy-fire-bar-ticks">
          <span>${hasDebt ? `当前 ${fmtSignedWan(metrics.balance, 1)}` : "0 元"}</span>
          ${hasDebt ? `<span class="fy-fire-zero-lbl" style="left:${clamp(zeroPosPct, 18, 78).toFixed(1)}%">↑ 0 元回本线</span>` : ""}
          <span>目标 ${fmtWan(metrics.targetCapital, 1)}</span>
        </div>
        <p class="fy-fire-phase">${esc(phaseDesc)}</p>
      </div>

      <details class="fy-fire-basis">
        <summary>计算依据与实时同步口径 · ${esc(metrics.source)}${metrics.estimated ? "（折算）" : ""}</summary>
        <ul>
          <li><b>消费水平折减</b>：当地人均消费支出 ${fmtYuan(metrics.exp)}/年 ÷ 上海 ${fmtYuan(data.baseExp)}/年 = ${(metrics.rawRatio * 100).toFixed(1)}%；保留 ${Math.round(state.params.rigidShare * 100)}% 全国刚性花销（社保/医保/数码网购等）+ ${Math.round((1 - state.params.rigidShare) * 100)}% 本地生活折减，折减系数 ${metrics.costRatio.toFixed(3)}×，当地年花销 ${fmtWan(metrics.localSpend, 2)}。</li>
          <li><b>自由职业 + 炒股金融底仓</b>：按保守 ${fmtPct(state.params.swr, 1)} 永续安全提取率（${(1 / state.params.swr).toFixed(1)} 倍，底仓 ${fmtWan(metrics.coreCapital, 1)}）+ ${state.params.bufferYears} 年生活费现金安全垫（${fmtWan(metrics.bufferCapital, 1)}，覆盖股市回撤期），金融部分共 ${fmtWan(metrics.financialCapital, 1)}（${metrics.multiplier.toFixed(1)} 倍年花销）。</li>
          <li><b>当地中高端自住房配置（${metrics.includeHouse ? "已计入" : "未计入"}）</b>：按 2025 当地二手住宅参考均价 ${fmtYuan(metrics.hp)}/㎡ ÷ 上海基准 ${fmtYuan(data.baseHouseSqm || 52000)}/㎡（${(metrics.houseRatio * 100).toFixed(1)}%）折算，上海 ${fmtWan(state.params.baseHouseTotal, 0)} 基准对应当地中高端改善自住房约 <b>${fmtWan(metrics.houseRefCapital, 0)}</b>（一次性沉淀固定资产，不参与 4%/3.5% 生息提取）。</li>
          <li><b>实时时间推算</b>：${esc(snap?.balanceSource || "等待数据")}；以最新实盘总资产 ${fmtWan(metrics.equity, 2)} 按「${esc(metrics.rateInfo.detail)}」复利滚存推算（达成自由前炒股本金不抽离）。${snap?.accountAnnualized != null ? `历史开户年化 ${fmtSignedPct(snap.accountAnnualized, 1)} 供风险对照。` : ""}</li>
        </ul>
      </details>
    `;
  }

  function buildRankListHTML(items, maxYears, maxTarget, toneCls) {
    const useYears = fin(maxYears) && maxYears > 0 && items.every((x) => fin(x.yearsToFreedom));
    return `<ol class="fy-rank-list">${items.map((item, i) => {
      const val = useYears ? item.yearsToFreedom : item.targetCapital;
      const denom = useYears ? maxYears : maxTarget;
      const pctW = val === 0 ? 0 : clamp((val / denom) * 100, 4, 100);
      const isSelected = state.lockedCity === item.code || (item.isHmt && state.lockedProvince === item.provinceCode);
      const label = item.displayName.includes("·") || item.displayName === item.provinceName
        ? esc(item.displayName)
        : `${esc(item.displayName)}<small>${esc(item.provinceName)}</small>`;
      return `<li><button type="button" class="fy-rank-row${isSelected ? " is-selected" : ""}" data-rank-city="${esc(item.code)}" data-rank-prov="${esc(item.provinceCode)}" title="${esc(`${item.displayName} · ${item.source} · 年花销 ${fmtWan(item.localSpend, 1)} · 目标 ${fmtWan(item.targetCapital, 1)} · 预计 ${fmtYears(item.yearsToFreedom)}`)}">
        <span class="fy-rank-no">${i + 1}</span>
        <span class="fy-rank-city">${label}</span>
        <span class="fy-rank-bar-track"><span class="fy-rank-bar ${toneCls}" style="width:${pctW.toFixed(1)}%"></span></span>
        <span class="fy-rank-val"><b>${esc(fmtYears(item.yearsToFreedom))}</b><small>${fmtWan(item.targetCapital, 0)}</small></span>
      </button></li>`;
    }).join("")}</ol>`;
  }

  function buildRankHTML(data, snap) {
    const rk = computeRankings(data, snap, state.params, state.includeHmt);
    const scaleNote = fin(rk.maxYears)
      ? `双榜共用 0–${rk.maxYears.toFixed(1)} 年零起点标尺 · 点击城市联动地图`
      : "当前收益率模式下按目标资金排位（0 起点）";
    return `
      <div class="fy-ph">
        <h3>宜居城市自由耗时排行 <small>Top 5 最短 vs 最长</small></h3>
        <div class="fy-chips" role="group" aria-label="排行统计范围">
          <button type="button" data-fire-hmt="0" aria-pressed="${!state.includeHmt}">内地宜居（${rk.poolCount - (state.includeHmt ? (data.hmtRank?.length || 0) : 0)}城）</button>
          <button type="button" data-fire-hmt="1" aria-pressed="${state.includeHmt}">含港澳台</button>
        </div>
      </div>
      <p class="fy-fire-rank-note">已剔除高海拔（≥2500m）、严寒（1月均温≤-10℃）、极旱风沙及交通医疗薄弱地区（共排除 ${rk.excludedCount} 个不宜居市/区）· ${esc(scaleNote)}</p>
      <div class="fy-rank-cols">
        <div class="fy-rank-group">
          <h4>最快达成 Top 5 <small>低消费宜居</small></h4>
          ${buildRankListHTML(rk.shortest5, rk.maxYears, rk.maxTarget, "is-fast")}
        </div>
        <div class="fy-rank-group">
          <h4>耗时最长 Top 5 <small>高消费核心</small></h4>
          ${buildRankListHTML(rk.longest5, rk.maxYears, rk.maxTarget, "is-slow")}
        </div>
      </div>
    `;
  }

  function buildSettingsHTML() {
    const p = state.params;
    return `<div class="fy-fire-settings" ${state.showSettings ? "" : "hidden"}>
      <label>上海基准年花销（万元）
        <input type="number" min="6" max="300" step="1" value="${(p.baseSpend / 10000).toFixed(0)}" data-fire-param="baseSpendWan">
      </label>
      <label>上海中高端房产基准（万元）
        <input type="number" min="100" max="5000" step="50" value="${(p.baseHouseTotal / 10000).toFixed(0)}" data-fire-param="baseHouseWan" ${p.includeHouse ? "" : "disabled"}>
      </label>
      <label>安全提取率（SWR · 保守默认 3.5%）
        <select data-fire-param="swr">
          <option value="0.03" ${Math.abs(p.swr - 0.03) < 1e-4 ? "selected" : ""}>3.0% 极保守（33.3倍）</option>
          <option value="0.035" ${Math.abs(p.swr - 0.035) < 1e-4 ? "selected" : ""}>3.5% 稳健保守（28.6倍·推荐）</option>
          <option value="0.04" ${Math.abs(p.swr - 0.04) < 1e-4 ? "selected" : ""}>4.0% 经典（25倍）</option>
          <option value="0.045" ${Math.abs(p.swr - 0.045) < 1e-4 ? "selected" : ""}>4.5% 均衡（22.2倍）</option>
          <option value="0.05" ${Math.abs(p.swr - 0.05) < 1e-4 ? "selected" : ""}>5.0% 进取（20倍）</option>
        </select>
      </label>
      <label>自由职业现金安全垫
        <select data-fire-param="bufferYears">
          <option value="0" ${p.bufferYears === 0 ? "selected" : ""}>0 年（纯生息底仓）</option>
          <option value="1" ${p.bufferYears === 1 ? "selected" : ""}>1 年生活费缓冲</option>
          <option value="2" ${p.bufferYears === 2 ? "selected" : ""}>2 年生活费缓冲</option>
          <option value="3" ${p.bufferYears === 3 ? "selected" : ""}>3 年生活费缓冲（推荐）</option>
          <option value="4" ${p.bufferYears === 4 ? "selected" : ""}>4 年生活费缓冲（极稳）</option>
        </select>
      </label>
      <label>跨省消费折减口径
        <select data-fire-param="rigidShare">
          <option value="0.25" ${Math.abs(p.rigidShare - 0.25) < 1e-4 ? "selected" : ""}>含 25% 全国刚性支出（推荐）</option>
          <option value="0" ${p.rigidShare === 0 ? "selected" : ""}>纯统计局人均消费比例</option>
        </select>
      </label>
      <label>达标时间推算收益率
        <select data-fire-param="rateMode">
          <option value="live" ${p.rateMode === "live" ? "selected" : ""}>扶摇实时融合（新模式+先验）</option>
          <option value="mode" ${p.rateMode === "mode" ? "selected" : ""}>纯新模式实盘年化</option>
          <option value="plan" ${p.rateMode === "plan" ? "selected" : ""}>回本计划原表月目标</option>
          <option value="custom" ${p.rateMode === "custom" ? "selected" : ""}>自定义年化情景</option>
        </select>
      </label>
      <label>${p.rateMode === "custom" ? "自定义年化收益率（%）" : "融合先验基准年化（%）"}
        <input type="number" min="5" max="200" step="5" value="${Math.round((p.rateMode === "custom" ? p.customRate : p.priorRate) * 100)}" data-fire-param="${p.rateMode === "custom" ? "customRatePct" : "priorRatePct"}">
      </label>
      <label>每年额外投入本金（万元）
        <input type="number" min="0" max="200" step="1" value="${(p.annualInject / 10000).toFixed(0)}" data-fire-param="annualInjectWan">
      </label>
      <div class="fy-fire-settings-act">
        <button type="button" class="fy-fire-btn" data-fire-defaults>恢复保守默认</button>
      </div>
    </div>`;
  }

  function buildQuickSelectors(data, idx) {
    const provs = data.provinces || [];
    const activeProv = idx.provByCode.get(state.drillProvince || state.lockedProvince) || provs[0];
    const cities = activeProv?.cs || [];
    return `<div class="fy-fire-selectors">
      <select data-fire-select-prov aria-label="选择省份或直辖市">
        ${provs.map((pr) => `<option value="${esc(pr.c)}" ${pr.c === (state.drillProvince || state.lockedProvince) ? "selected" : ""}>${esc(pr.sn)}</option>`).join("")}
      </select>
      <select data-fire-select-city aria-label="选择地级市或区">
        <option value="">${esc(activeProv?.sn || "")}全省均值</option>
        ${cities.map((c) => `<option value="${esc(c.c)}" ${c.c === state.lockedCity ? "selected" : ""}>${esc(c.n)}${c.c === data.baseCityCode ? "（默认）" : ""}</option>`).join("")}
      </select>
    </div>`;
  }

  // ── 左栏下方：全国热门宜居城速览 / 当前下钻省市级速查（平衡左右栏高度，触屏也能一键挑市）──
  const FEATURED_CODES = ["310110", "110105", "440300", "330100", "440100", "510100", "350200", "370200", "371000", "532900", "450500", "440800"];
  function buildQuickGridHTML(data, idx, snap, drillP) {
    let title, sub, items;
    if (drillP) {
      title = `${drillP.sn}各市/区财务自由速查`;
      const allCities = (drillP.cs || []).map((c) => {
        const place = resolvePlace(data, idx, drillP.c, c.c);
        return calcPlaceMetrics(place, data, snap, state.params);
      }).sort((a, b) => a.targetCapital - b.targetCapital || a.code.localeCompare(b.code));
      const shown = allCities.slice(0, 12);
      sub = allCities.length > 12 ? `共 ${allCities.length} 个市/区，展示前 12 项 · 点击定位` : `共 ${allCities.length} 个市/区 · 悬停预览 · 点击锁定`;
      items = shown;
    } else {
      title = "代表城市财务自由速查";
      sub = "悬停实时预览 · 点击直接锁定并下钻该省";
      items = FEATURED_CODES
        .filter((c) => idx.cityByCode.has(c))
        .map((c) => {
          const pr = idx.cityProvMap.get(c);
          const place = resolvePlace(data, idx, pr.c, c);
          return calcPlaceMetrics(place, data, snap, state.params);
        });
    }
    return `<article class="panel fy-fire-quick-panel">
      <div class="fy-ph"><h3>${esc(title)} <small>${esc(sub)}</small></h3></div>
      <div class="fy-quick-grid">${items.map((m) => {
        const isLocked = state.lockedCity === m.code;
        return `<button type="button" class="fy-quick-item${isLocked ? " is-selected" : ""}" data-quick-city="${esc(m.code)}" data-quick-prov="${esc(m.provinceCode)}">
          <span class="fy-quick-name">${esc(m.displayName)}</span>
          <span class="fy-quick-meta"><b>${fmtWan(m.targetCapital, 0)}</b> · ${esc(fmtYears(m.yearsToFreedom))}</span>
          <small>${m.includeHouse ? `房 ${fmtWan(m.houseCapital, 0)} · 花销 ${fmtWan(m.localSpend, 1)}` : `${fmtWan(m.localSpend, 1)}/年 · ${m.costRatio.toFixed(2)}×`}</small>
        </button>`;
      }).join("")}</div>
    </article>`;
  }

  // ── 完整面板 HTML 渲染与交互挂载 ──
  function renderView(S) {
    const data = window.CEO_FUYAO_FIRE_DATA;
    if (!data?.provinces?.length) {
      return `<div class="fy-empty">中国地图与消费基准数据未加载</div>`;
    }
    const idx = buildIndex(data);
    const snap = extractLiveSnapshot(S, window.CEO_FUYAO_RETURNS);
    const activePlace = resolvePlace(data, idx, state.lockedProvince, state.lockedCity);
    const metrics = calcPlaceMetrics(activePlace, data, snap, state.params);
    const drillP = state.drillProvince ? idx.provByCode.get(state.drillProvince) : null;

    // 按当前开关（含房/不含房）动态计算内地色阶上下限
    const lowTarget = calcPlaceMetrics({ code: "low", name: "", provinceCode: "", provinceName: "", exp: 22335, hp: 5200 }, data, snap, state.params).targetCapital;
    const highTarget = calcPlaceMetrics({ code: "high", name: "", provinceCode: "", provinceName: "", exp: 53548, hp: 59000 }, data, snap, state.params).targetCapital;

    return `<div class="fy-fire" data-fy-fire>
      <div class="fy-fire-bar">
        ${buildQuickSelectors(data, idx)}
        <div class="fy-fire-bar-right">
          <label class="fy-fire-switch" title="开启后计入当地一套中高端改善自住房（按 2025 二手房均价从上海基准折算）">
            <input type="checkbox" data-fire-house-toggle ${state.params.includeHouse ? "checked" : ""}>
            <span class="fy-switch-track" aria-hidden="true"></span>
            <span class="fy-switch-text">含中高端房产<small>（沪${Math.round(state.params.baseHouseTotal / 10000)}万基准）</small></span>
          </label>
          <span class="fy-fire-live-pill">${snap.asOf ? `扶摇实时同步 · ${esc(snap.asOf)}` : "待同步扶摇资金"}</span>
          <button type="button" class="fy-fire-btn" data-fire-toggle-settings aria-expanded="${state.showSettings}">${state.showSettings ? "收起参数" : "调整条件"}</button>
        </div>
      </div>
      ${buildSettingsHTML()}
      <div class="fy-fire-layout">
        <div class="fy-fire-left">
          <article class="panel fy-fire-map-panel">
            <div class="fy-ph">
              <h3>${drillP ? `${esc(drillP.n)} · 市/区财富自由地图` : "中国各省市财富自由地图"} <small>${drillP ? "悬停或点选市/区实时测算" : "悬停或点选省/市测算 · 点省份下钻市级"}</small></h3>
              <div class="fy-fire-map-actions">
                ${drillP ? `<button type="button" class="fy-fire-btn" data-fire-back>← 返回全国地图</button>` : `<button type="button" class="fy-fire-btn" data-fire-drill="${esc(state.lockedProvince)}">进入${esc(idx.provByCode.get(state.lockedProvince)?.sn || "上海")}市/区图</button>`}
              </div>
            </div>
            <div class="fy-fire-map-picked" data-fire-map-picked>
              <span>当前锁定 <b>${esc(metrics.displayName)}</b></span>
              <span>目标 <b>${fmtWan(metrics.targetCapital, 1)}</b> · 预计 <b>${esc(fmtYears(metrics.yearsToFreedom))}</b></span>
            </div>
            <div class="fy-fire-map-stage" data-fire-map-stage>
              ${buildMapSvg(data, idx, snap, lowTarget, highTarget)}
              <div class="fy-fire-map-tip" data-fire-map-tip hidden></div>
            </div>
            <div class="fy-fire-map-foot">
              <div class="fy-fire-scale" aria-label="财务自由目标资金色阶">
                <span>${fmtWan(lowTarget, 0)}</span>
                <i style="background:var(--fy-map-1)"></i>
                <i style="background:var(--fy-map-2)"></i>
                <i style="background:var(--fy-map-3)"></i>
                <i style="background:var(--fy-map-4)"></i>
                <i style="background:var(--fy-map-5)"></i>
                <span>${fmtWan(highTarget, 0)}+</span>
              </div>
              <span class="fy-fire-map-hint">${drillP ? "悬停任意市/区查看折减测算 · 淡色区域为非宜居排行地区" : "青点为实证代表城市 · 橙点为默认上海杨浦"}</span>
            </div>
          </article>
          ${buildQuickGridHTML(data, idx, snap, drillP)}
        </div>
        <div class="fy-fire-side">
          <article class="panel fy-fire-prog-panel" data-fire-prog>
            ${buildProgressHTML(metrics, snap, false, data)}
          </article>
          <article class="panel fy-fire-rank-panel" data-fire-rank>
            ${buildRankHTML(data, snap)}
          </article>
        </div>
      </div>
    </div>`;
  }

  const mountedMaps = new WeakSet();
  function mount(host, S) {
    const container = host?.querySelector?.("[data-fy-fire]");
    const data = window.CEO_FUYAO_FIRE_DATA;
    if (!container || !data || mountedMaps.has(container)) return;
    mountedMaps.add(container);
    const idx = buildIndex(data);
    const snap = extractLiveSnapshot(S, window.CEO_FUYAO_RETURNS);
    let disposed = false;

    const progEl = container.querySelector("[data-fire-prog]");
    const rankEl = container.querySelector("[data-fire-rank]");
    const stageEl = container.querySelector("[data-fire-map-stage]");
    const tipEl = container.querySelector("[data-fire-map-tip]");

    function updatePreview(place, isPreview, metrics) {
      if (disposed || !progEl || !progEl.isConnected || !place) return;
      progEl.innerHTML = buildProgressHTML(metrics || calcPlaceMetrics(place, data, snap, state.params), snap, isPreview, data);
    }

    function rerenderSelf() {
      if (disposed || !container.isConnected) return;
      const parent = container.parentElement;
      if (!parent) return;
      cancelHoverFrame();
      state.hoverTarget = null;
      disposed = true;
      parent.innerHTML = renderView(S);
      mount(parent, S);
    }

    // ── 地图悬停：零整树重绘，仅局部刷新浮层与右侧进度预览 ──
    let hoverFrame = null, hoverRequest = null, lastTarget = null, tipWidth = 0, tipHeight = 0;
    function cancelHoverFrame() {
      if (hoverFrame !== null) cancelAnimationFrame(hoverFrame);
      hoverFrame = hoverRequest = lastTarget = null;
    }
    function handleHover(target, clientX, clientY) {
      hoverRequest = { target, clientX, clientY };
      if (hoverFrame === null) hoverFrame = requestAnimationFrame(paintHover);
    }
    function paintHover() {
      hoverFrame = null;
      if (disposed || !container.isConnected || !tipEl?.isConnected) return;
      const { target, clientX, clientY } = hoverRequest;
      const rect = stageEl.getBoundingClientRect();
      if (target !== lastTarget) {
        const { mapKind: kind, mapCode: code, mapProv: province } = target.dataset;
        const place = kind === "city" ? resolvePlace(data, idx, province, code) : resolvePlace(data, idx, code, null);
        if (!place) { clearHover(); return; }
        lastTarget = target;
        const metrics = calcPlaceMetrics(place, data, snap, state.params);
        const drillHint = kind === "province" && !state.drillProvince ? " · 点击下钻各市" : "";
        const houseNote = metrics.includeHouse ? `（含房 ${fmtWan(metrics.houseCapital, 0)}）` : "";
        tipEl.innerHTML = `<b>${esc(metrics.displayName)}</b><span>目标资金 <b>${fmtWan(metrics.targetCapital, 1)}</b>${esc(houseNote)} · 预计 <b>${esc(fmtYears(metrics.yearsToFreedom))}</b></span><span>当地年花销 ${fmtWan(metrics.localSpend, 1)}（${metrics.costRatio.toFixed(2)}×）${metrics.unlivable ? " · " + esc(metrics.unlivable) : esc(drillHint)}</span>`;
        tipEl.hidden = false;
        state.hoverTarget = { kind: place.kind, code: place.code };
        updatePreview(place, true, metrics);
        tipWidth = tipEl.offsetWidth;
        tipHeight = tipEl.offsetHeight;
      }
      const x = clientX != null ? clientX - rect.left : rect.width / 2;
      const y = clientY != null ? clientY - rect.top : 24;
      const left = clamp(x + 14, 8, Math.max(8, rect.width - tipWidth - 8));
      const top = clamp(y - tipHeight - 12, 8, Math.max(8, rect.height - tipHeight - 8));
      tipEl.style.transform = `translate(${left}px, ${top}px)`;
    }

    function clearHover() {
      cancelHoverFrame();
      if (disposed || !container.isConnected) return;
      if (tipEl && tipEl.isConnected) tipEl.hidden = true;
      if (state.hoverTarget) {
        state.hoverTarget = null;
        const locked = resolvePlace(data, idx, state.lockedProvince, state.lockedCity);
        updatePreview(locked, false);
      }
    }

    if (stageEl) {
      stageEl.addEventListener("mousemove", (e) => {
        const el = e.target.closest?.("[data-map-kind]");
        if (!el) { clearHover(); return; }
        handleHover(el, e.clientX, e.clientY);
      });
      stageEl.addEventListener("mouseleave", clearHover);
      stageEl.addEventListener("focusin", (e) => {
        const el = e.target.closest?.("[data-map-kind]");
        if (el) handleHover(el, null, null);
      });
      stageEl.addEventListener("focusout", (e) => {
        if (disposed || !stageEl.isConnected) return;
        if (!e.relatedTarget || !stageEl.contains(e.relatedTarget)) clearHover();
      });
      stageEl.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        const el = e.target.closest?.("[data-map-kind]");
        if (!el) return;
        e.preventDefault();
        el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
    }

    // 速查卡悬停同样支持实时预览，移出恢复锁定城市
    const quickPanel = container.querySelector(".fy-fire-quick-panel");
    if (quickPanel) {
      quickPanel.addEventListener("mouseover", (e) => {
        if (disposed || !container.isConnected) return;
        const btn = e.target.closest?.("[data-quick-city]");
        if (!btn) return;
        const place = resolvePlace(data, idx, btn.dataset.quickProv, btn.dataset.quickCity);
        if (place && (state.hoverTarget?.code !== place.code)) {
          state.hoverTarget = { kind: place.kind, code: place.code };
          updatePreview(place, true);
        }
      });
      quickPanel.addEventListener("mouseleave", clearHover);
    }

    container.addEventListener("click", (e) => {
      if (disposed || !container.isConnected) return;
      const mapEl = e.target.closest?.("[data-map-kind]");
      if (mapEl) {
        const kind = mapEl.dataset.mapKind;
        const code = mapEl.dataset.mapCode;
        const prov = mapEl.dataset.mapProv;
        state.hoverTarget = null;
        if (kind === "province") {
          state.lockedProvince = code;
          state.lockedCity = code === data.baseProvinceCode ? data.baseCityCode : null;
          state.drillProvince = code;
        } else {
          state.lockedProvince = prov;
          state.lockedCity = code;
        }
        rerenderSelf();
        return;
      }
      const btn = e.target.closest?.("button");
      if (!btn) return;
      if (btn.dataset.fireBack !== undefined) {
        state.drillProvince = null;
        state.hoverTarget = null;
        rerenderSelf();
      } else if (btn.dataset.fireDrill) {
        state.drillProvince = btn.dataset.fireDrill;
        state.hoverTarget = null;
        rerenderSelf();
      } else if (btn.dataset.fireReset !== undefined) {
        state.drillProvince = null;
        state.lockedProvince = data.baseProvinceCode;
        state.lockedCity = data.baseCityCode;
        state.hoverTarget = null;
        rerenderSelf();
      } else if (btn.dataset.fireToggleSettings !== undefined) {
        state.showSettings = !state.showSettings;
        rerenderSelf();
      } else if (btn.dataset.fireDefaults !== undefined) {
        state.params = Object.assign({}, DEFAULT_PARAMS);
        state.includeHmt = false;
        savePref(state);
        rerenderSelf();
      } else if (btn.dataset.fireHmt !== undefined) {
        state.includeHmt = btn.dataset.fireHmt === "1";
        savePref(state);
        if (rankEl && rankEl.isConnected) {
          rankEl.innerHTML = buildRankHTML(data, snap);
          rankEl.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
        }
      } else if (btn.dataset.rankCity || btn.dataset.quickCity) {
        const cityCode = btn.dataset.rankCity || btn.dataset.quickCity;
        const provCode = btn.dataset.rankProv || btn.dataset.quickProv;
        state.lockedProvince = provCode;
        state.lockedCity = idx.cityByCode.has(cityCode) ? cityCode : null;
        state.drillProvince = provCode;
        state.hoverTarget = null;
        rerenderSelf();
      }
    });

    container.addEventListener("change", (e) => {
      if (disposed || !container.isConnected) return;
      const el = e.target;
      if (el.matches("[data-fire-house-toggle]")) {
        state.params.includeHouse = !!el.checked;
        savePref(state);
        rerenderSelf();
        return;
      }
      if (el.matches("[data-fire-select-prov]")) {
        const pcode = el.value;
        state.lockedProvince = pcode;
        state.lockedCity = pcode === data.baseProvinceCode ? data.baseCityCode : null;
        state.drillProvince = pcode;
        state.hoverTarget = null;
        rerenderSelf();
        return;
      }
      if (el.matches("[data-fire-select-city]")) {
        const ccode = el.value || null;
        state.lockedCity = ccode;
        state.hoverTarget = null;
        rerenderSelf();
        return;
      }
      if (el.matches("[data-fire-param]")) {
        const key = el.dataset.fireParam;
        const v = Number(el.value);
        if (key === "baseSpendWan" && fin(v) && v >= 1) state.params.baseSpend = clamp(v, 6, 300) * 10000;
        else if (key === "baseHouseWan" && fin(v) && v >= 100) state.params.baseHouseTotal = clamp(v, 100, 5000) * 10000;
        else if (key === "swr" && fin(v)) state.params.swr = clamp(v, 0.02, 0.12);
        else if (key === "bufferYears" && fin(v)) state.params.bufferYears = clamp(v, 0, 5);
        else if (key === "rigidShare" && fin(v)) state.params.rigidShare = clamp(v, 0, 0.6);
        else if (key === "rateMode") state.params.rateMode = el.value;
        else if (key === "priorRatePct" && fin(v)) state.params.priorRate = clamp(v / 100, 0.05, 1.5);
        else if (key === "customRatePct" && fin(v)) state.params.customRate = clamp(v / 100, 0.05, 2.0);
        else if (key === "annualInjectWan" && fin(v)) state.params.annualInject = clamp(v, 0, 200) * 10000;
        savePref(state);
        // 延迟至微任务执行，避免浏览器在 blur 触发 change 时与同帧 click 碰撞导致 DOM 移除报错
        queueMicrotask(rerenderSelf);
      }
    });
  }

  window.CEO_FUYAO_FIRE = {
    DEFAULT_PARAMS,
    renderView,
    mount,
    engine: {
      extractLiveSnapshot,
      resolveEffectiveRate,
      solveYearsToGain,
      calcPlaceMetrics,
      computeRankings,
      shortCityName,
    },
  };
})();
