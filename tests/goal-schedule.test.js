(function (root) {
  const GS =
    typeof module !== "undefined" && module.exports
      ? require("../app.js")
      : root.GoalSchedule;

  if (!GS) {
    throw new Error("GoalSchedule exports not found. Load app.js first.");
  }

  const results = [];

  function assert(cond, msg) {
    if (!cond) throw new Error(msg || "Assertion failed");
  }

  function assertEqual(actual, expected, msg) {
    if (actual !== expected) {
      throw new Error(`${msg || "Mismatch"}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    }
  }

  function test(name, fn) {
    try {
      fn();
      results.push({ name, ok: true });
    } catch (err) {
      results.push({ name, ok: false, error: err && err.message ? err.message : String(err) });
    }
  }

  // Reference brute-force day-by-day calendar counter using UTC calendar dates
  function bruteForceCount(startKey, endKey) {
    const [sy, sm, sd] = startKey.split("-").map(Number);
    const [ey, em, ed] = endKey.split("-").map(Number);
    const cur = new Date(Date.UTC(sy, sm - 1, sd));
    const end = new Date(Date.UTC(ey, em - 1, ed));
    let totalDays = 0;
    let weekdays = 0;
    let weekends = 0;
    while (cur <= end) {
      totalDays++;
      const dow = cur.getUTCDay();
      if (dow === 0 || dow === 6) weekends++;
      else weekdays++;
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    return { totalDays, weekdays, weekends };
  }

  // Reference brute-force day-by-day quota sum strictly before todayKey
  function bruteForceSumBefore(startKey, todayKey, wdTarget, weTarget) {
    const [sy, sm, sd] = startKey.split("-").map(Number);
    const [ty, tm, td] = todayKey.split("-").map(Number);
    const cur = new Date(Date.UTC(sy, sm - 1, sd));
    const today = new Date(Date.UTC(ty, tm - 1, td));
    let sum = 0;
    while (cur < today) {
      const dow = cur.getUTCDay();
      sum += dow === 0 || dow === 6 ? weTarget : wdTarget;
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    return sum;
  }

  test("Calendar counting: Dec 2026 -> Mar 2027 across year boundary and non-leap Feb 2027", () => {
    // 2026-12-11 (Fri) -> 2027-03-07 (Sun)
    const c1 = GS.countCalendarDays("2026-12-11", "2027-03-07");
    const ref1 = bruteForceCount("2026-12-11", "2027-03-07");
    assertEqual(c1.totalDays, 87, "totalDays 2026-12-11..2027-03-07");
    assertEqual(c1.weekdays, 61, "weekdays 2026-12-11..2027-03-07");
    assertEqual(c1.weekends, 26, "weekends 2026-12-11..2027-03-07");
    assertEqual(c1.totalDays, ref1.totalDays, "matches brute force totalDays");
    assertEqual(c1.weekdays, ref1.weekdays, "matches brute force weekdays");
    assertEqual(c1.weekends, ref1.weekends, "matches brute force weekends");

    // 2026-12-09 (Wed) -> 2027-03-07 (Sun)
    const c2 = GS.countCalendarDays("2026-12-09", "2027-03-07");
    const ref2 = bruteForceCount("2026-12-09", "2027-03-07");
    assertEqual(c2.totalDays, 89, "totalDays 2026-12-09..2027-03-07");
    assertEqual(c2.weekdays, 63, "weekdays 2026-12-09..2027-03-07");
    assertEqual(c2.weekends, 26, "weekends 2026-12-09..2027-03-07");
    assertEqual(c2.weekdays, ref2.weekdays, "matches brute force");
    assertEqual(c2.weekends, ref2.weekends, "matches brute force");

    // Non-leap Feb 2027 (28 days: 2027-02-01 Mon -> 2027-02-28 Sun)
    const feb2027 = GS.countCalendarDays("2027-02-01", "2027-02-28");
    assertEqual(feb2027.totalDays, 28, "Feb 2027 has 28 days");
    assertEqual(feb2027.weekdays, 20, "Feb 2027 has 20 weekdays");
    assertEqual(feb2027.weekends, 8, "Feb 2027 has 8 weekend days");
    assertEqual(GS.parseDateKeyToUtcDayNum("2027-02-29"), null, "2027-02-29 is invalid");

    // Leap Feb 2028 (29 days: 2028-02-01 Tue -> 2028-02-29 Tue)
    const feb2028 = GS.countCalendarDays("2028-02-01", "2028-02-29");
    const refFeb2028 = bruteForceCount("2028-02-01", "2028-02-29");
    assertEqual(feb2028.totalDays, 29, "Feb 2028 has 29 days");
    assertEqual(feb2028.weekdays, refFeb2028.weekdays, "Feb 2028 weekdays");
    assertEqual(feb2028.weekends, refFeb2028.weekends, "Feb 2028 weekends");
  });

  test("Standard split-pace math matches exact prompt example (50,000 wd / 69,541 we)", () => {
    // 61 wkdays * 50,000 + 26 wkends * 69,541 = 3,050,000 + 1,808,066 = 4,858,066
    const split = GS.computeSplitPaceTargets(4858066, 61, 26, 50000);
    assertEqual(split.weekdayTarget, 50000, "weekdayTarget");
    assertEqual(split.weekendTarget, 69541, "weekendTarget");
    assertEqual(split.weekendBonus, 19541, "weekendBonus");
    assertEqual(split.fallbackReason, null, "no fallback");
    assertEqual(split.isSplitActive, true, "isSplitActive");

    // Verify weekendBonus equivalence: Math.ceil((R - D * B) / E)
    const D = 61 + 26;
    const altBonus = Math.ceil((4858066 - D * 50000) / 26);
    assertEqual(split.weekendBonus, altBonus, "weekendBonus === ceil((R - D*B)/E)");

    // Non-divisible R triggers Math.ceil upward rounding
    const splitCeil = GS.computeSplitPaceTargets(4858067, 61, 26, 50000);
    assertEqual(splitCeil.weekendTarget, 69542, "ceil rounding up by 1");
    assertEqual(splitCeil.weekendBonus, 19542, "bonus matches ceil");
  });

  test("Calendar-aware backlog calculation after mixed weekdays and weekends since lock date", () => {
    // Lock on Fri 2026-12-11 through Sun 2026-12-20: W=6, E=4, D=10, R=600,000, B=50,000
    // lockedWeekdayTarget = 50,000; lockedWeekendTarget = (600,000 - 300,000)/4 = 75,000
    const goal = GS.buildLockedDeadlineGoal("2026-12-20", "2026-12-11", 600000, "weekday_weekend", 50000);
    assertEqual(goal.lockedWeekdayTarget, 50000, "locked wd");
    assertEqual(goal.lockedWeekendTarget, 75000, "locked we");
    assertEqual(goal.lockedWeekendBonus, 25000, "locked bonus");

    // Jump to Mon 2026-12-14: elapsed = Fri(50k) + Sat(75k) + Sun(75k) = 200,000
    const sumRes = GS.sumLockedQuotaBeforeDate("2026-12-11", "2026-12-14", 50000, 75000, "2026-12-20");
    assertEqual(sumRes.elapsedWeekdays, 1, "1 elapsed weekday");
    assertEqual(sumRes.elapsedWeekends, 2, "2 elapsed weekend days");
    assertEqual(sumRes.expectedBeforeToday, 200000, "expectedBeforeToday = 200k");
    assertEqual(
      sumRes.expectedBeforeToday,
      bruteForceSumBefore("2026-12-11", "2026-12-14", 50000, 75000),
      "matches brute force sum"
    );

    // User read 185,000 before today (15,000 behind) and 10,000 so far today (Mon)
    const evalBehind = GS.evaluateDeadlineGoal(goal, {
      todayKey: "2026-12-14",
      charsReadToday: 10000,
      remNow: 405000,
      remStartOfToday: 415000,
    });
    assertEqual(evalBehind.pastBacklog, 15000, "positive backlog when behind");
    assertEqual(evalBehind.lockedTodayQuota, 50000, "Mon locked baseline share is wd 50k");
    assertEqual(evalBehind.catchUpTotalToday, 65000, "15k backlog + 50k wd today");
    assertEqual(evalBehind.catchUpRemToday, 55000, "65k - 10k read today");
    assertEqual(evalBehind.isBehindBaseline, true, "flagged behind");

    // User read 220,000 before today (20,000 ahead) and 40,000 today (Mon)
    const evalAhead = GS.evaluateDeadlineGoal(goal, {
      todayKey: "2026-12-14",
      charsReadToday: 40000,
      remNow: 340000,
      remStartOfToday: 380000,
    });
    assertEqual(evalAhead.pastBacklog, -20000, "negative backlog when ahead");
    assertEqual(evalAhead.catchUpTotalToday, 30000, "only 30k needed to stay on track");
    assertEqual(evalAhead.catchUpRemToday, 0, "already caught up today");
    assertEqual(evalAhead.aheadChars, 10000, "10k ahead through end of Mon");
    assertEqual(evalAhead.isBehindBaseline, false, "not behind");
    assertEqual(evalAhead.isCaughtUpToday, true, "caught up today");

    // Check Sat 2026-12-12 when behind by 10,000 from Fri (read 40,000 on Fri):
    // Today (Sat) baseline share must be lockedWeekendTarget = 75,000!
    const evalSat = GS.evaluateDeadlineGoal(goal, {
      todayKey: "2026-12-12",
      charsReadToday: 0,
      remNow: 560000,
      remStartOfToday: 560000,
    });
    assertEqual(evalSat.expectedBeforeToday, 50000, "Fri expected 50k");
    assertEqual(evalSat.pastBacklog, 10000, "10k backlog from Fri");
    assertEqual(evalSat.lockedTodayQuota, 75000, "Sat baseline share is 75k we");
    assertEqual(evalSat.catchUpTotalToday, 85000, "10k backlog + 75k we today");
    assertEqual(evalSat.isTodayWeekend, true, "Sat is weekend");
  });

  test("Today's quota switches cleanly across Friday (wd), Saturday (we), Sunday (we), Monday (wd)", () => {
    const goal = GS.buildLockedDeadlineGoal("2026-12-20", "2026-12-11", 600000, "weekday_weekend", 50000);

    // Friday 2026-12-11 (weekday): W=6, E=4, R=600k -> wd=50k, we=75k -> todayQuota=50k
    const fri = GS.evaluateDeadlineGoal(goal, {
      todayKey: "2026-12-11",
      charsReadToday: 0,
      remNow: 600000,
      remStartOfToday: 600000,
    });
    assertEqual(fri.isTodayWeekend, false, "Fri is weekday");
    assertEqual(fri.todayQuota, 50000, "Fri uses weekday target");

    // Saturday 2026-12-12 (weekend): W=5, E=4, R=550k -> wd=50k, we=75k -> todayQuota=75k
    const sat = GS.evaluateDeadlineGoal(goal, {
      todayKey: "2026-12-12",
      charsReadToday: 25000,
      remNow: 525000,
      remStartOfToday: 550000,
    });
    assertEqual(sat.isTodayWeekend, true, "Sat is weekend");
    assertEqual(sat.todayQuota, 75000, "Sat uses weekend target");
    assertEqual(sat.remTodayAdjusted, 50000, "Sat remaining = 75k - 25k");

    // Sunday 2026-12-13 (weekend): W=5, E=3, R=475k -> wd=50k, we=75k -> todayQuota=75k
    const sun = GS.evaluateDeadlineGoal(goal, {
      todayKey: "2026-12-13",
      charsReadToday: 0,
      remNow: 475000,
      remStartOfToday: 475000,
    });
    assertEqual(sun.isTodayWeekend, true, "Sun is weekend");
    assertEqual(sun.todayQuota, 75000, "Sun uses weekend target");

    // Monday 2026-12-14 (weekday): W=5, E=2, R=400k -> wd=50k, we=75k -> todayQuota=50k
    const mon = GS.evaluateDeadlineGoal(goal, {
      todayKey: "2026-12-14",
      charsReadToday: 0,
      remNow: 400000,
      remStartOfToday: 400000,
    });
    assertEqual(mon.isTodayWeekend, false, "Mon is weekday");
    assertEqual(mon.todayQuota, 50000, "Mon switches back to weekday target");
  });

  test("Edge case E === 0 (no weekend days left) falls back to flat daily ceil(R / D)", () => {
    // Mon 2026-12-14 -> Fri 2026-12-18 (5 weekdays, 0 weekends)
    const cal = GS.countCalendarDays("2026-12-14", "2026-12-18");
    assertEqual(cal.weekdays, 5, "5 weekdays");
    assertEqual(cal.weekends, 0, "0 weekends");

    const split = GS.computeSplitPaceTargets(310001, cal.weekdays, cal.weekends, 50000);
    assertEqual(split.fallbackReason, "no_weekends", "fallbackReason");
    assertEqual(split.weekdayTarget, Math.ceil(310001 / 5), "flat ceil(R / D) = 62001");
    assertEqual(split.weekendBonus, 0, "bonus = 0");
    assertEqual(split.isSplitActive, false, "not split active");
  });

  test("Edge case W === 0 (only weekend days left) sets weekendTarget = ceil(R / E)", () => {
    // Sat 2026-12-12 -> Sun 2026-12-13 (0 weekdays, 2 weekends)
    const cal = GS.countCalendarDays("2026-12-12", "2026-12-13");
    assertEqual(cal.weekdays, 0, "0 weekdays");
    assertEqual(cal.weekends, 2, "2 weekends");

    const split = GS.computeSplitPaceTargets(150001, cal.weekdays, cal.weekends, 50000);
    assertEqual(split.fallbackReason, "weekend_only", "fallbackReason");
    assertEqual(split.weekendTarget, Math.ceil(150001 / 2), "ceil(R / E) = 75001");
    assertEqual(split.weekendBonus, 0, "bonus = 0");

    const goal = GS.buildLockedDeadlineGoal("2026-12-13", "2026-12-12", 150001, "weekday_weekend", 50000);
    const evalSat = GS.evaluateDeadlineGoal(goal, {
      todayKey: "2026-12-12",
      charsReadToday: 0,
      remNow: 150001,
      remStartOfToday: 150001,
    });
    assertEqual(evalSat.todayQuota, 75001, "todayQuota on Sat uses weekendTarget");
  });

  test("Edge case R <= D * B (weekday pace alone covers goal) falls back to flat ceil(R / D)", () => {
    // 3 weekdays + 2 weekends = 5 days; B = 50,000 => D * B = 250,000; R = 200,001 <= 250,000
    const split = GS.computeSplitPaceTargets(200001, 3, 2, 50000);
    assertEqual(split.fallbackReason, "weekday_covers_goal", "fallbackReason");
    assertEqual(split.weekdayTarget, Math.ceil(200001 / 5), "flat ceil(R / D) = 40001");
    assertEqual(split.weekendTarget, Math.ceil(200001 / 5), "weekend also flat 40001");
    assertEqual(split.weekendBonus, 0, "weekendBonus = 0");
    assertEqual(split.isSplitActive, false, "not split active");

    // Boundary R === D * B (exact equality)
    const splitEq = GS.computeSplitPaceTargets(250000, 3, 2, 50000);
    assertEqual(splitEq.fallbackReason, "weekday_covers_goal", "exact boundary R === D * B");
    assertEqual(splitEq.weekdayTarget, 50000, "50k");
    assertEqual(splitEq.weekendTarget, 50000, "50k");
    assertEqual(splitEq.weekendBonus, 0, "bonus 0");
  });

  test("Edge case B === 0 (weekends-only pace) pushes entire load to weekends", () => {
    const split = GS.computeSplitPaceTargets(200000, 5, 2, 0);
    assertEqual(split.weekdayTarget, 0, "0 on weekdays");
    assertEqual(split.weekendTarget, 100000, "100k on weekends");
    assertEqual(split.weekendBonus, 100000, "bonus = 100k");
    assertEqual(split.isSplitActive, true, "split active");
  });

  test("Baseline mismatch detection when switching modes or editing weekdayBaseTarget before re-lock", () => {
    // Legacy flat goal switched to weekday_weekend without re-locking
    const legacySwitched = {
      dueDate: "2027-03-07",
      startDate: "2026-12-09",
      startRemainingChars: 4963935,
      paceMode: "weekday_weekend",
      weekdayBaseTarget: 50000,
    };
    const evalModeMismatch = GS.evaluateDeadlineGoal(legacySwitched, {
      todayKey: "2026-12-11",
      charsReadToday: 0,
      remNow: 4858066,
      remStartOfToday: 4858066,
    });
    assert(evalModeMismatch.baselineMismatch !== null, "detects mode mismatch");
    assertEqual(evalModeMismatch.baselineMismatch.reason, "mode", "reason is mode");
    assertEqual(evalModeMismatch.useSplitBaseline, false, "keeps flat baseline until re-lock");
    assertEqual(evalModeMismatch.liveSplit.weekendTarget, 69541, "live pace updates immediately");
    assertEqual(evalModeMismatch.todayQuota, 50000, "today quota updates immediately");

    // Re-lock clears mismatch
    const relocked = GS.buildLockedDeadlineGoal("2027-03-07", "2026-12-11", 4858066, "weekday_weekend", 50000);
    const evalSynced = GS.evaluateDeadlineGoal(relocked, {
      todayKey: "2026-12-11",
      charsReadToday: 0,
      remNow: 4858066,
      remStartOfToday: 4858066,
    });
    assertEqual(evalSynced.baselineMismatch, null, "no mismatch after re-lock");
    assertEqual(evalSynced.useSplitBaseline, true, "split baseline active");

    // Editing weekdayBaseTarget without re-locking flags weekday_base mismatch
    const editedBase = { ...relocked, weekdayBaseTarget: 45000 };
    const evalBaseMismatch = GS.evaluateDeadlineGoal(editedBase, {
      todayKey: "2026-12-11",
      charsReadToday: 0,
      remNow: 4858066,
      remStartOfToday: 4858066,
    });
    assert(evalBaseMismatch.baselineMismatch !== null, "detects weekday_base mismatch");
    assertEqual(evalBaseMismatch.baselineMismatch.reason, "weekday_base", "reason is weekday_base");
    assertEqual(evalBaseMismatch.liveSplit.weekdayTarget, 45000, "live wd updates to 45k");
    assertEqual(evalBaseMismatch.lockedWeekdayTarget, 50000, "locked wd stays 50k until re-lock");
  });

  test("Final day clamping prevents Math.ceil rounding overshoot from exceeding remaining chars", () => {
    // W=3, E=2, B=50000, R=300001 => we=ceil(150001/2)=75001; total sum = 300002 (1 char overshoot)
    // Fri 2026-12-11 -> Tue 2026-12-15: Fri(wd), Sat(we), Sun(we), Mon(wd), Tue(wd)
    const goal = GS.buildLockedDeadlineGoal("2026-12-15", "2026-12-11", 300001, "weekday_weekend", 50000);
    assertEqual(goal.lockedWeekdayTarget, 50000, "locked wd");
    assertEqual(goal.lockedWeekendTarget, 75001, "locked we");

    // On final day Tue 2026-12-15: elapsed = Fri(50k) + Sat(75001) + Sun(75001) + Mon(50k) = 250,002
    // User read exactly 250,002 before today => remStartOfToday = 49,999
    const evalLast = GS.evaluateDeadlineGoal(goal, {
      todayKey: "2026-12-15",
      charsReadToday: 0,
      remNow: 49999,
      remStartOfToday: 49999,
    });
    assertEqual(evalLast.idealRemStartOfToday, 49999, "idealRemStartOfToday = 49,999");
    assertEqual(evalLast.idealRemEndOfToday, 0, "idealRemEndOfToday clamped to 0");
    assertEqual(evalLast.pastBacklog, 0, "no false backlog");
    assertEqual(evalLast.catchUpTotalToday, 49999, "exact remaining chars, not 50,000");
    assertEqual(evalLast.lockedTodayQuotaEffective, 49999, "clamped effective quota");
  });

  const passed = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok);

  if (typeof module !== "undefined" && module.exports) {
    for (const r of results) {
      console.log(`${r.ok ? "PASS" : "FAIL"}: ${r.name}${r.ok ? "" : " -> " + r.error}`);
    }
    console.log(`\nTotal: ${passed}/${results.length} passed`);
    if (failed.length > 0) process.exit(1);
  } else {
    root.__GOAL_TEST_REPORT__ = {
      passed,
      total: results.length,
      failed,
      results,
    };
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
