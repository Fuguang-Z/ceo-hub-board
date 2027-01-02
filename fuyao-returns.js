/* 扶摇两页共用《收入明细》回本计划的区间收益口径。 */
(() => {
  const finite = Number.isFinite;
  const cents = value => Math.round(value * 100);

  function daily(row) {
    if (!row || row.confirmed === false) return null;
    // G 列以本日 F 为分母。用整分金额复算，避免导出比例提前四舍五入。
    if (finite(row.pnl) && finite(row.equity) && row.equity > 0) return row.pnl / row.equity;
    return finite(row.ret) ? row.ret : null;
  }

  // 旧导出、预填与持仓平盘都没有这一原表证据。
  function emptyFlatRed(row) {
    return row?.confirmed === true && row.pnl === 0 && row.emptyFlatRed === true;
  }

  function range() {
    let started = false, basisKnown = true, basisCents = 0, pnlCents = 0;
    const rate = () => started && basisKnown && basisCents > 0 ? pnlCents / basisCents : null;
    function add(row) {
      if (!row) return null;
      const hasFlow = finite(row.flow) && row.flow !== 0;
      if (row.confirmed === false || !finite(row.pnl)) {
        if ((row.confirmed === true && !finite(row.pnl)) || (started && (hasFlow || row.flowNote))) basisKnown = false;
        return null;
      }
      const adjustment = hasFlow ? row.returnBaseFlow : 0;
      if (!started) {
        started = true;
        basisKnown = basisKnown && finite(row.equity) && row.equity > 0;
        basisCents = basisKnown ? cents(row.equity) : 0;
        // 区间首日 F 若已含当天转账，首日本金已就位。
        if (hasFlow && row.openingIncludesFlow !== true && adjustment !== 0) {
          if (row.openingIncludesFlow === false && finite(adjustment)) basisCents += cents(adjustment);
          else basisKnown = false;
        }
      } else if (finite(adjustment)) {
        basisCents += cents(adjustment);
      } else {
        // 旧导出或原表尚未定性该笔转账，金额仍可独立统计。
        basisKnown = false;
      }
      pnlCents += cents(row.pnl);
      return rate();
    }
    return { add, rate };
  }

  window.CEO_FUYAO_RETURNS = { daily, range, emptyFlatRed };
})();
