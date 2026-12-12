/* 轻体 · 减脂期每日营养素（11-12 发起人定：红框的「下一餐建议」改成每日营养素摄入情况）
   人群：男 · 31 岁 · 173 cm · 北方人，在上海生活 · 计划减脂（能量目标取计划配置的 dailyKcalTarget，当前 1800 大卡）
   口径：中国居民膳食营养素参考摄入量（DRIs 2023）成年男性 18–49 岁 RNI/AI；
        减脂期只调整能量与三大宏量——蛋白按当前体重 1.6 g/kg（不低于 RNI 65 g）、脂肪占能量 25%、碳水为余量；
        微量营养素沿用 RNI/AI，不编「减脂专用配方」。
   数据：能量、蛋白质、脂肪、碳水、膳食纤维、钠、钾、钙、铁、维生素 C 由识别服务逐餐粗估（est: true）；
        其余只给每日参考目标，不逐餐估算——微量营养素从一餐照片推算误差大，不装成精确值。 */
(() => {
  const fin = (v) => typeof v === "number" && Number.isFinite(v);
  const round1 = (v) => Math.round(v * 10) / 10;

  // 主项：能量 + 三大宏量，页面上画进度条。
  const MAIN = [
    { key: "energy", label: "能量", unit: "大卡", ref: "计划减脂目标", kind: "energy" },
    { key: "proteinG", label: "蛋白质", unit: "g", ref: "1.6 g/kg 体重（减脂保肌）", kind: "macro", est: true },
    { key: "fatG", label: "脂肪", unit: "g", ref: "占能量 25%", kind: "macro", est: true },
    { key: "carbG", label: "碳水", unit: "g", ref: "扣蛋白与脂肪后的余量", kind: "macro", est: true },
  ];

  // 次项：矿物质与维生素。est 为 true 的项有逐餐粗估，其余只列每日目标。
  const MINOR = [
    { key: "fiberG", label: "膳食纤维", unit: "g", ref: "AI 25–30", est: true, group: "mineral" },
    { key: "sodiumMg", label: "钠", unit: "mg", ref: "≤ 2000（食盐 < 5 g）", est: true, group: "mineral", limit: true },
    { key: "potassiumMg", label: "钾", unit: "mg", ref: "AI 2000", est: true, group: "mineral" },
    { key: "calciumMg", label: "钙", unit: "mg", ref: "RNI 800", est: true, group: "mineral" },
    { key: "ironMg", label: "铁", unit: "mg", ref: "RNI 12", est: true, group: "mineral" },
    { key: "zincMg", label: "锌", unit: "mg", ref: "RNI 12.5", est: false, group: "mineral" },
    { key: "seleniumUg", label: "硒", unit: "µg", ref: "RNI 60（海产品、坚果）", est: false, group: "mineral" },
    { key: "iodineUg", label: "碘", unit: "µg", ref: "RNI 120（加碘盐、海带紫菜）", est: false, group: "mineral" },
    { key: "magnesiumMg", label: "镁", unit: "mg", ref: "RNI 330", est: false, group: "mineral" },
    { key: "vitaminAUg", label: "维生素 A", unit: "µgRAE", ref: "RNI 800", est: false, group: "vitamin" },
    { key: "vitaminDUg", label: "维生素 D", unit: "µg", ref: "RNI 10（室内为主、日照少）", est: false, group: "vitamin" },
    { key: "vitaminB1Mg", label: "维生素 B1", unit: "mg", ref: "RNI 1.4", est: false, group: "vitamin" },
    { key: "vitaminB2Mg", label: "维生素 B2", unit: "mg", ref: "RNI 1.4", est: false, group: "vitamin" },
    { key: "niacinMg", label: "烟酸", unit: "mgNE", ref: "RNI 15", est: false, group: "vitamin" },
    { key: "vitaminCMg", label: "维生素 C", unit: "mg", ref: "RNI 100", est: true, group: "vitamin" },
    { key: "folateUg", label: "叶酸", unit: "µgDFE", ref: "RNI 400", est: false, group: "vitamin" },
    { key: "vitaminB12Ug", label: "维生素 B12", unit: "µg", ref: "RNI 2.4", est: false, group: "vitamin" },
  ];

  // 识别服务会逐餐给出的字段（与 annual-plans/server/ai.js、hub/workbench.py 的 JSON 同名字段一致）。
  const ESTIMATED = ["proteinG", "fatG", "carbG", "fiberG", "sodiumMg", "potassiumMg", "calciumMg", "ironMg", "vitaminCMg"];

  // 减脂期每日目标。体重取当天记录的最新一次，缺数据按 70 kg 兜底（只影响蛋白与碳水）。
  function targets(opts) {
    const o = opts || {};
    const weightKg = fin(o.weightKg) && o.weightKg > 0 ? o.weightKg : 70;
    const energy = fin(o.energyKcal) && o.energyKcal > 0 ? Math.round(o.energyKcal) : 1800;
    const proteinG = Math.max(65, Math.round(weightKg * 1.6));
    const fatG = Math.max(30, Math.round(energy * 0.25 / 9));
    const carbG = Math.max(80, Math.round((energy - proteinG * 4 - fatG * 9) / 4));
    return {
      energy, proteinG, fatG, carbG,
      fiberG: 30, sodiumMg: 2000, potassiumMg: 2000, calciumMg: 800, ironMg: 12, zincMg: 12.5,
      seleniumUg: 60, iodineUg: 120, magnesiumMg: 330,
      vitaminAUg: 800, vitaminDUg: 10, vitaminB1Mg: 1.4, vitaminB2Mg: 1.4, niacinMg: 15,
      vitaminCMg: 100, folateUg: 400, vitaminB12Ug: 2.4,
    };
  }

  // 当日餐食累加：已确认热量用 kcal，只有估算范围的按下限计（与项目「未知不当 0」口径一致）。
  // 没有记录的项返回 null，不当作 0。
  function sum(meals) {
    const list = Array.isArray(meals) ? meals : [];
    const values = { energy: 0 }, covered = { energy: 0 };
    ESTIMATED.forEach((k) => { values[k] = 0; covered[k] = 0; });
    list.forEach((m) => {
      if (!m || typeof m !== "object") return;
      const kcal = fin(m.kcal) ? m.kcal : fin(m.kcalLow) ? m.kcalLow : null;
      if (fin(kcal)) { values.energy += kcal; covered.energy += 1; }
      ESTIMATED.forEach((k) => { if (fin(m[k])) { values[k] += m[k]; covered[k] += 1; } });
    });
    const out = {};
    Object.keys(values).forEach((k) => { out[k] = covered[k] ? round1(values[k]) : null; });
    return { values: out, covered, meals: list.length };
  }

  // 达标比例，只用于进度条宽度；目标未知返回 null。
  function ratio(value, target) {
    return fin(value) && fin(target) && target > 0 ? Math.max(0, Math.min(1.5, value / target)) : null;
  }

  window.CEO_NUTRIENTS = { MAIN, MINOR, ESTIMATED, targets, sum, ratio };
})();
