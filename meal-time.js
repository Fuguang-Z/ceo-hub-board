/* 轻体：把一句「昨天晚餐，500g 鸡肉…」还原成记录用的日期与餐次（纯函数，可在 Node 里测）。
   规则：文字里明确写了 日期（今天/昨天/前天/大前天/年月日）+ 餐次（早/午/晚）就照文字；
   只写餐次没写日期，且这一餐今天还没到（例如凌晨 1 点说「晚餐」），算昨天；
   什么都没写才按当前北京时间推断。不记录未来日期。11-06 起只保留早/午/晚，加餐/夜宵等归晚餐。
   11-07 起：明确说「早餐没吃」这类整餐没吃的，返回 skip=true，由页面直接记 0 千卡，不再让识别服务猜热量。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.MealTime = api;
})(typeof window !== "undefined" ? window : null, () => {
  const MEALS = { breakfast: "早餐", lunch: "午餐", dinner: "晚餐" };
  const pad = (n) => String(n).padStart(2, "0");
  const DAY = 864e5;
  // 北京时间（不依赖设备时区）：把时刻 +8 小时后取 UTC 年月日/时分。
  function bjParts(now) {
    const d = new Date((now == null ? Date.now() : now) + 8 * 3600e3);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours() + d.getUTCMinutes() / 60 };
  }
  function fmt({ y, m, d }) { return `${y}-${pad(m)}-${pad(d)}`; }
  const bjToday = (now) => fmt(bjParts(now));
  function addDays(date, delta) {
    const t = Date.parse(date + "T00:00:00Z") + delta * DAY;
    const d = new Date(t);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  function validDate(date) {
    const t = Date.parse(date + "T00:00:00Z");
    return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === date;
  }
  function autoType(now) {
    const h = bjParts(now).h;
    // 只保留早/午/晚：23 点后也算晚餐，不再单独记加餐。
    return h < 10.5 ? "breakfast" : h < 15 ? "lunch" : "dinner";
  }
  // 一餐的“开始时间”：用来判断今天这一餐是否还没到。
  const START = { breakfast: 5, lunch: 10.5, dinner: 15 };
  const DATE_WORDS = [
    { delta: -3, re: /大前日|大前天/ },
    { delta: -2, re: /前日|前天/ },
    { delta: -1, re: /昨日|昨天|昨晚|昨早|昨午|昨晚上/ },
    { delta: 0, re: /今日|今天|今早|今午|今晚|今晚上/ },
  ];
  const FUTURE_WORDS = /明日|明天|明早|明午|明晚|明晚上/;
  // 文字餐次：按出现顺序；加餐/夜宵/下午茶/零食一律归晚餐（只保留早/午/晚）。
  const MEAL_WORDS = [
    { type: "breakfast", re: /早餐|早饭|早上|早晨|清晨|一早|今早|昨早/g },
    { type: "lunch", re: /午餐|午饭|中午|晌午|中饭|今午|昨午/g },
    { type: "dinner", re: /晚餐|晚饭|晚上|傍晚|晚间|昨晚|今晚|昨晚上|今晚上/g },
    // 旧加餐别名只改变分类，不表示发生在晚餐时段；下午茶不能因此记到昨天。
    { type: "dinner", alias: true, re: /加餐|夜宵|宵夜|下午茶|零食/g },
  ];
  function mealFromText(text) {
    let best = null;
    for (const { type, alias = false, re } of MEAL_WORDS) {
      re.lastIndex = 0;
      const m = re.exec(text);
      if (!m) continue;
      if (!best || m.index < best.index) best = { type, alias, index: m.index };
    }
    return best;
  }
  // 整餐没吃（11-07 发起人报障：写「早餐没吃」只得到「没认出食物或热量」，记不进去）。
  // 只认紧贴餐次的否定说法，后面必须是标点、空白或句末：
  // 「早餐没吃」「没吃早饭」「今天早餐不吃了」「昨天晚餐没吃」「早餐跳过」算；
  // 「早餐没吃鸡蛋」「早餐没吃完」「早餐没吃饱」「早餐没吃多少」不算整餐未吃。
  const SKIP_TAIL = '(?:没吃|没有吃|未吃|不吃|没进食|未进食|没吃成|没吃上|吃不上|没来得及吃|来不及吃|没顾上吃|顾不上吃|忘了吃|忘吃|跳过|略过|免了|省了)';
  const SKIP_END = '(?:[，。,.!！？?；;、\\s]|$|了|呢|啊|呀|啦|吧)';
  const SKIP_RES = [
    new RegExp(`(早餐|早饭|早上|早晨|午餐|午饭|中午|晚餐|晚饭|晚上|夜宵|加餐)[^，。,.!！？?；;、\\n]{0,6}?${SKIP_TAIL}(?=${SKIP_END})`),
    new RegExp(`${SKIP_TAIL}(?:这|那)?(?:顿|餐|一餐)?\\s*(早餐|早饭|早上|早晨|午餐|午饭|中午|晚餐|晚饭|晚上|夜宵|加餐)(?=${SKIP_END})`),
  ];
  const SKIP_TYPES = {
    早餐: "breakfast", 早饭: "breakfast", 早上: "breakfast", 早晨: "breakfast",
    午餐: "lunch", 午饭: "lunch", 中午: "lunch",
    晚餐: "dinner", 晚饭: "dinner", 晚上: "dinner", 夜宵: "dinner", 加餐: "dinner",
  };
  // 句子里提到两餐时，以「没吃」的那一餐为准（「午餐吃了面，早餐没吃」记早餐未吃）。
  function notEatenFromText(text) {
    let best = null;
    for (const re of SKIP_RES) {
      const m = re.exec(text);
      if (m && (!best || m.index < best.index)) best = { type: SKIP_TYPES[m[1]], index: m.index };
    }
    return best;
  }
  // 有年份时严格使用该年；无年份的「10月31日」仍按本年/去年推断（跨年补记）。
  // 区分“没写日期”和“写了无效日期”，后者必须报错，不能悄悄按今天记录。
  function monthDay(text, today) {
    const m = text.match(/(?:^|[^\d])(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?(?!\d)/)
      || text.match(/(?:^|[^\d])(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?!\d)/);
    if (!m) return null;
    const year = m[1] || today.slice(0, 4), mm = Number(m[2]), dd = Number(m[3]);
    let date = `${year}-${pad(mm)}-${pad(dd)}`;
    if (!m[1] && date > today) date = `${Number(year) - 1}-${pad(mm)}-${pad(dd)}`;
    if (!validDate(date)) return { error: "日期无效，请检查年月日后重发。" };
    if (date > today) return { error: "不能记录未来日期的餐食，请检查年月日后重发。" };
    return { date };
  }
  /**
   * @param {string} text 用户输入
   * @param {number} [now] 时间戳，便于测试
   * @returns {{date:string,type:string,offset:number,explicitDate:boolean,shifted:boolean,skip:boolean,error?:string}}
   *   skip=true 表示这一餐明确没吃：页面直接记 0 千卡的「未吃」，不再请求识别服务。
   */
  function parse(text, now) {
    const raw = String(text || "").trim();
    const today = bjToday(now);
    const hour = bjParts(now).h;
    let offset = 0, explicitDate = false;
    if (FUTURE_WORDS.test(raw)) {
      return { date: today, type: "breakfast", offset: 0, explicitDate: true, shifted: false, skip: false, error: "不能记录未来的餐食；要补昨天的就写「昨天早餐 / 昨天晚餐」。" };
    }
    for (const w of DATE_WORDS) {
      if (w.re.test(raw)) { offset = w.delta; explicitDate = true; break; }
    }
    const absolute = monthDay(raw, today);
    const dateError = absolute?.error || (absolute && explicitDate && absolute.date !== addDays(today, offset)
      ? "文字中的日期不一致，请只保留本次要记录的日期。" : "");
    if (dateError) return { date: today, type: "breakfast", offset: 0, explicitDate: true, shifted: false, skip: false, error: dateError };
    if (absolute) { explicitDate = true; offset = Math.round((Date.parse(absolute.date) - Date.parse(today)) / DAY); }
    const meal = mealFromText(raw), notEaten = notEatenFromText(raw);
    const type = notEaten ? notEaten.type : meal ? meal.type : "";
    const beforeMeal = !!type && !(meal && meal.alias) && hour < START[type];
    // 没写日期：这一餐今天还没到（凌晨写「晚餐」），算昨天的；有明确日期就不猜。
    let shifted = false;
    if (!explicitDate && beforeMeal) { offset = -1; shifted = true; }
    const date = addDays(today, offset);
    if (!type) {
      // 只写了「昨天」没写哪一餐：凌晨/清晨补记多半是昨天的晚餐，不按当前钟点算成早餐。
      const fallback = offset < 0 && hour < 10.5 ? "dinner" : autoType(now);
      return { date, type: fallback, offset, explicitDate, shifted, skip: false };
    }
    if (explicitDate && offset === 0 && beforeMeal) {
      return { date, type, offset, explicitDate, shifted, skip: !!notEaten, error: `今天${MEALS[type]}还没到；要补昨天请写「昨天${MEALS[type]}」。` };
    }
    return { date, type, offset, explicitDate, shifted, skip: !!notEaten };
  }
  return { parse, autoType, today: bjToday, addDays, MEALS };
});
