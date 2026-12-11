let stateData = null;
let selectedPaceWindow = "30";
let activeView = "dashboard";
let activeSeriesFilter = "all";
let activeStatusFilter = "all";
let bookSearchQuery = "";
let selectedBookStem = null;
const DEFAULT_MILESTONE_NAME = "21巻までの道のり";
let milestoneName = DEFAULT_MILESTONE_NAME;
let milestoneStems = new Set();
let selectedHeatmapDate = null;
let dailyDetailsMap = new Map();
let bookLookupMap = new Map();
let bookSessionsMap = new Map();

const fmtNum = (n) => Math.round(n).toLocaleString("ja-JP");
const fmtDec = (n, d = 1) => Number(n).toFixed(d);

function getCoverUrl(stem, gen, coverFile) {
  const qs = `stem=${encodeURIComponent(stem)}&gen=${gen}&file=${encodeURIComponent(coverFile)}`;
  return `http://rezero.localhost/cover?${qs}`;
}

const DEFAULT_SHELF_PRESETS = {
  "Re:ゼロ": {
    slug: "main",
    name: "本編",
    categoryLabel: "本編",
    filterLabel: "本編",
  },
  "Re:ゼロ 短編集": {
    slug: "tanpenshuu",
    name: "短編集",
    categoryLabel: "短編集",
    filterLabel: "短編集",
  },
  "Re:ゼロ Ex": {
    slug: "ex",
    name: "Ex",
    categoryLabel: "Ex",
    filterLabel: "Ex",
  },
  "Re:ゼロ 小編集": {
    slug: "shouhenshuu",
    name: "小編集",
    categoryLabel: "小編集",
    filterLabel: "小編集",
  },
};

const SERIES_LABELS = {
  main: "本編",
  tanpenshuu: "短編集",
  ex: "Ex",
  shouhenshuu: "小編集",
};

const LEGACY_SERIES_LABEL_MAP = {
  "Main Novels": "本編",
  "本編 (Main Novels)": "本編",
  "本編 (MAIN)": "本編",
  "Tanpenshuu (短編集)": "短編集",
  "短編集 (Tanpenshuu)": "短編集",
  "短編集 (TANPENSHUU)": "短編集",
  "EX Novels": "Ex",
  "Ex (EX Novels)": "Ex",
  "EX (EX NOVELS)": "Ex",
  "Shouhenshuu (小編集)": "小編集",
  "小編集 (Shouhenshuu)": "小編集",
  "小編集 (ART BOX)": "小編集",
};

function localizeSeriesLabel(label, slug) {
  if (label && LEGACY_SERIES_LABEL_MAP[label]) {
    return LEGACY_SERIES_LABEL_MAP[label];
  }
  return label || SERIES_LABELS[slug] || slug;
}

function getSeriesCategoryLabel(slug) {
  if (stateData && stateData.series) {
    const found = stateData.series.find((s) => s.slug === slug);
    if (found && found.categoryLabel) {
      return localizeSeriesLabel(found.categoryLabel, slug);
    }
  }
  return SERIES_LABELS[slug] || slug;
}

const WEEKDAY_NAMES = ["日", "月", "火", "水", "木", "金", "土"];
const MONTH_NAMES = ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"];

function formatHHMM(totalSeconds) {
  const totalMin = Math.round((totalSeconds || 0) / 60);
  const hh = Math.floor(totalMin / 60);
  const mm = totalMin % 60;
  if (hh <= 0) return `${mm}分`;
  return `${hh}時間${String(mm).padStart(2, "0")}分`;
}

function formatCharsShortJP(val) {
  if (!val || val <= 0) return "0";
  if (val >= 100000) return `${Math.round(val / 10000)}万`;
  if (val >= 10000) return `${(val / 10000).toFixed(1).replace(/\.0$/, "")}万`;
  return fmtNum(val);
}

function toDateKey(tsMs) {
  const d = new Date(tsMs);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function shortBookTitle(title) {
  return (
    title
      .replace(/^Re[：:_]ゼロから始める異世界生活\s*/i, "")
      .replace(/^Ｒｅ[：:_]ゼロから始める異世界生活\s*/i, "")
      .trim() || title
  );
}

function formatDateEditorial(dateObj) {
  const yyyy = dateObj.getFullYear();
  const mm = String(dateObj.getMonth() + 1).padStart(2, "0");
  const dd = String(dateObj.getDate()).padStart(2, "0");
  return `${yyyy}.${mm}.${dd}`;
}

function switchView(viewId) {
  activeView = viewId;
  document.querySelectorAll("#sidebarNav .nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === viewId);
  });
  document.querySelectorAll(".view-pane").forEach((pane) => {
    pane.classList.toggle("active", pane.id === `view-${viewId}`);
  });
  if (viewId === "analytics" && stateData) {
    requestAnimationFrame(() => renderCharts());
  }
}

function inspectBookInLibrary(stem) {
  selectedBookStem = stem;
  switchView("library");
  renderBookshelf();
  renderBookInspector();
}

function buildDailyDetailsMap() {
  dailyDetailsMap = new Map();
  bookLookupMap = new Map();
  bookSessionsMap = new Map();
  if (!stateData) return;

  for (const s of stateData.series || []) {
    for (const b of s.books || []) {
      bookLookupMap.set(b.stem, b);
    }
  }

  for (const sess of stateData.sessions || []) {
    if (!bookSessionsMap.has(sess.stem)) {
      bookSessionsMap.set(sess.stem, []);
    }
    bookSessionsMap.get(sess.stem).push(sess);

    if (!sess.endedAt) continue;
    const dKey = toDateKey(sess.endedAt);
    if (!dailyDetailsMap.has(dKey)) {
      dailyDetailsMap.set(dKey, {
        date: dKey,
        totalChars: 0,
        totalSec: 0,
        sessionCount: 0,
        booksMap: new Map(),
      });
    }
    const dayEntry = dailyDetailsMap.get(dKey);
    dayEntry.totalChars += sess.charactersRead || 0;
    dayEntry.totalSec += sess.readingTime || 0;
    dayEntry.sessionCount += 1;

    if (!dayEntry.booksMap.has(sess.stem)) {
      dayEntry.booksMap.set(sess.stem, {
        stem: sess.stem,
        title: sess.title,
        series: sess.series,
        chars: 0,
        sec: 0,
        sessions: 0,
      });
    }
    const bEntry = dayEntry.booksMap.get(sess.stem);
    bEntry.chars += sess.charactersRead || 0;
    bEntry.sec += sess.readingTime || 0;
    bEntry.sessions += 1;
  }

  if (!selectedHeatmapDate && dailyDetailsMap.size > 0) {
    const sortedKeys = Array.from(dailyDetailsMap.keys()).sort();
    selectedHeatmapDate = sortedKeys[sortedKeys.length - 1];
  }

  // Pick default selected book for the Library Inspector
  if (!selectedBookStem || !bookLookupMap.has(selectedBookStem)) {
    const allBooks = (stateData.series || []).flatMap((s) => s.books || []);
    const inProg = allBooks.find((b) => b.status === "in_progress");
    selectedBookStem = inProg ? inProg.stem : allBooks.length > 0 ? allBooks[0].stem : null;
  }
}

function computePaceStats() {
  if (!stateData) return { cph: 0, charsPerDay: 0, hoursPerDay: 0, label: "" };

  const nowMs = stateData.generatedAt || Date.now();
  const sessions = stateData.sessions || [];

  let filtered = sessions;
  let daysCount = 30;
  let label = "30日間";

  if (selectedPaceWindow !== "all") {
    daysCount = parseInt(selectedPaceWindow, 10);
    const cutoff = nowMs - daysCount * 86400 * 1000;
    filtered = sessions.filter((s) => s.endedAt >= cutoff);
    label = `${daysCount}日間`;
  } else {
    if (sessions.length > 0) {
      const firstMs = sessions[0].endedAt;
      daysCount = Math.max(1, (nowMs - firstMs) / (86400 * 1000));
    }
    label = "全期間";
  }

  const totalChars = filtered.reduce((acc, s) => acc + s.charactersRead, 0);
  const totalSec = filtered.reduce((acc, s) => acc + s.readingTime, 0);
  const totalHours = totalSec / 3600;

  const cph = totalHours > 0 ? totalChars / totalHours : 0;
  const charsPerDay = daysCount > 0 ? totalChars / daysCount : 0;
  const hoursPerDay = daysCount > 0 ? totalHours / daysCount : 0;

  return {
    cph,
    charsPerDay,
    hoursPerDay,
    totalChars,
    totalHours,
    daysCount,
    label,
  };
}

async function saveChecklist() {
  const payload = {
    name: milestoneName,
    stems: Array.from(milestoneStems),
  };
  try {
    await window.__TAURI__.core.invoke("save_checklist", { payload });
  } catch (e) {
    console.error("Failed to save checklist:", e);
  }
}

function getOrderedChecklistBooks() {
  if (!stateData) return [];
  const books = [];
  for (const stem of milestoneStems) {
    const b = bookLookupMap.get(stem);
    if (b) books.push(b);
  }
  return books;
}

function toggleMilestoneStem(stem) {
  if (milestoneStems.has(stem)) {
    milestoneStems.delete(stem);
  } else {
    milestoneStems.add(stem);
  }
  saveChecklist();
  renderAll();
}

function renderSidebarAndStatus() {
  const ov = stateData.overall;
  const sessCount = (stateData.sessions || []).length;
  const orderedChecklistBooks = getOrderedChecklistBooks();

  document.getElementById("statePathSubtitle").textContent =
    `自動監視中：${stateData.stateDir}`;
  document.getElementById("statusTotalsLabel").textContent =
    `読了 ${ov.completedBooks}/${ov.totalBooks}冊・記録 ${sessCount}件`;

  document.getElementById("navChecklistCount").textContent = `(${orderedChecklistBooks.length})`;
  document.getElementById("navLibraryCount").textContent = `(${ov.totalBooks})`;

  // 現在読書中ミニカード
  const allBooks = (stateData.series || []).flatMap((s) => s.books || []);
  let activeBook = allBooks.find((b) => b.status === "in_progress");
  let eyebrowText = "現在読書中";

  if (!activeBook) {
    activeBook = orderedChecklistBooks.find((b) => b.status !== "completed") || allBooks[0];
    eyebrowText = activeBook ? "次の読書予定" : "読書中の巻なし";
  }

  const card = document.getElementById("nowReadingCard");
  if (!activeBook) {
    card.style.display = "none";
    return;
  }
  card.style.display = "block";
  document.getElementById("nrEyebrow").textContent = eyebrowText;
  document.getElementById("nrTitle").textContent = shortBookTitle(activeBook.title);
  document.getElementById("nrProgressBar").style.width = `${Math.min(100, activeBook.progressPct)}%`;
  document.getElementById("nrChars").textContent =
    `${fmtNum(activeBook.readChars)} / ${fmtNum(activeBook.totalChars)}`;
  document.getElementById("nrPct").textContent = `${fmtDec(activeBook.progressPct, 1)}%`;

  const coverEl = document.getElementById("nrCover");
  coverEl.style.display = "block";
  coverEl.src = getCoverUrl(activeBook.stem, activeBook.generation, activeBook.coverFile);

  card.onclick = () => inspectBookInLibrary(activeBook.stem);
}

function renderOverview(pace) {
  const ov = stateData.overall;

  document.getElementById("overallPctText").textContent = `${fmtDec(ov.progressPct, 2)}%`;
  document.getElementById("overallBooksPill").textContent =
    `${ov.completedBooks} / ${ov.totalBooks} 冊`;
  document.getElementById("overallProgressBar").style.width =
    `${Math.min(100, ov.progressPct)}%`;

  document.getElementById("overallReadChars").textContent = fmtNum(ov.readChars);
  document.getElementById("overallRemChars").textContent = fmtNum(ov.remainingChars);
  document.getElementById("overallTotalChars").textContent = fmtNum(ov.totalChars);
  document.getElementById("overallTimeLogged").textContent = formatHHMM(ov.readingTimeSec);

  document.getElementById("paceCardEyebrow").textContent =
    `読書ペース — ${pace.label}`;
  document.getElementById("paceCharsPerDay").textContent = fmtNum(pace.charsPerDay);
  document.getElementById("paceCharsPerHour").textContent =
    `${fmtNum(pace.cph)} 文字/時`;
  document.getElementById("paceHoursPerDay").textContent =
    `${formatHHMM(pace.hoursPerDay * 3600)} / 日`;

  const nowMs = stateData.generatedAt || Date.now();
  if (pace.charsPerDay > 0) {
    const daysRem = ov.remainingChars / pace.charsPerDay;
    const secRem = pace.cph > 0 ? (ov.remainingChars / pace.cph) * 3600 : 0;
    const finishDate = new Date(nowMs + daysRem * 86400 * 1000);
    document.getElementById("overallFinishDate").textContent =
      formatDateEditorial(finishDate);
    document.getElementById("overallTimeRemaining").textContent =
      `${formatHHMM(secRem)}（${fmtDec(daysRem, 1)}日）`;
  } else {
    document.getElementById("overallFinishDate").textContent = "—";
    document.getElementById("overallTimeRemaining").textContent = "—";
  }
}

const DEFAULT_WEEKDAY_BASE_TARGET = 50000;
let uiGoalPaceMode = "flat";
let uiGoalWeekdayBaseTarget = DEFAULT_WEEKDAY_BASE_TARGET;
let weekdayBaseSaveTimer = null;

function parseDateKeyToUtcDayNum(dateKey) {
  if (typeof dateKey !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!m) return null;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return Math.floor(dt.getTime() / 86400000);
}

function utcDayNumToDateKey(dayNum) {
  const dt = new Date(dayNum * 86400000);
  const yyyy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function addDaysToDateKey(dateKey, deltaDays) {
  const dayNum = parseDateKeyToUtcDayNum(dateKey);
  if (dayNum === null) return null;
  return utcDayNumToDateKey(dayNum + deltaDays);
}

function dayNumToDow(dayNum) {
  return new Date(dayNum * 86400000).getUTCDay();
}

function isWeekendDateKey(dateKey) {
  const dayNum = parseDateKeyToUtcDayNum(dateKey);
  if (dayNum === null) return false;
  const dow = dayNumToDow(dayNum);
  return dow === 0 || dow === 6;
}

function countCalendarDays(startKey, endKey) {
  const startNum = parseDateKeyToUtcDayNum(startKey);
  const endNum = parseDateKeyToUtcDayNum(endKey);
  if (startNum === null || endNum === null || endNum < startNum) {
    return { totalDays: 0, weekdays: 0, weekends: 0 };
  }
  const totalDays = endNum - startNum + 1;
  const fullWeeks = Math.floor(totalDays / 7);
  const rem = totalDays % 7;
  let weekdays = fullWeeks * 5;
  let weekends = fullWeeks * 2;
  const startDow = dayNumToDow(startNum);
  for (let i = 0; i < rem; i++) {
    const dow = (startDow + i) % 7;
    if (dow === 0 || dow === 6) weekends++;
    else weekdays++;
  }
  return { totalDays, weekdays, weekends };
}

function computeSplitPaceTargets(remainingChars, weekdays, weekends, weekdayBaseTarget) {
  const R = Math.max(0, Number(remainingChars) || 0);
  const W = Math.max(0, Math.floor(Number(weekdays) || 0));
  const E = Math.max(0, Math.floor(Number(weekends) || 0));
  const D = W + E;
  const B = Math.max(0, Math.round(Number(weekdayBaseTarget) || 0));

  if (D <= 0 || R <= 0) {
    return {
      totalDays: D,
      weekdays: W,
      weekends: E,
      weekdayTarget: 0,
      weekendTarget: 0,
      weekendBonus: 0,
      fallbackReason: D <= 0 ? "no_days" : "completed",
      isSplitActive: false,
    };
  }

  if (E === 0) {
    const flat = Math.ceil(R / D);
    return {
      totalDays: D,
      weekdays: W,
      weekends: E,
      weekdayTarget: flat,
      weekendTarget: flat,
      weekendBonus: 0,
      fallbackReason: "no_weekends",
      isSplitActive: false,
    };
  }

  if (W === 0) {
    const we = Math.ceil(R / E);
    return {
      totalDays: D,
      weekdays: W,
      weekends: E,
      weekdayTarget: 0,
      weekendTarget: we,
      weekendBonus: 0,
      fallbackReason: "weekend_only",
      isSplitActive: false,
    };
  }

  if (R <= D * B) {
    const flat = Math.ceil(R / D);
    return {
      totalDays: D,
      weekdays: W,
      weekends: E,
      weekdayTarget: flat,
      weekendTarget: flat,
      weekendBonus: 0,
      fallbackReason: "weekday_covers_goal",
      isSplitActive: false,
    };
  }

  const weekdayTarget = B;
  const weekendTarget = Math.ceil((R - W * B) / E);
  const weekendBonus = weekendTarget - weekdayTarget;
  return {
    totalDays: D,
    weekdays: W,
    weekends: E,
    weekdayTarget,
    weekendTarget,
    weekendBonus,
    fallbackReason: null,
    isSplitActive: true,
  };
}

function getQuotaForDate(dateKey, weekdayTarget, weekendTarget) {
  return isWeekendDateKey(dateKey) ? weekendTarget : weekdayTarget;
}

function sumLockedQuotaBeforeDate(
  lockedDateKey,
  todayKey,
  lockedWeekdayTarget,
  lockedWeekendTarget,
  dueDateKey = null
) {
  const startNum = parseDateKeyToUtcDayNum(lockedDateKey);
  const todayNum = parseDateKeyToUtcDayNum(todayKey);
  if (startNum === null || todayNum === null || todayNum <= startNum) {
    return { expectedBeforeToday: 0, elapsedDays: 0, elapsedWeekdays: 0, elapsedWeekends: 0 };
  }
  let endNum = todayNum - 1;
  if (dueDateKey) {
    const dueNum = parseDateKeyToUtcDayNum(dueDateKey);
    if (dueNum !== null && endNum > dueNum) endNum = dueNum;
  }
  if (endNum < startNum) {
    return { expectedBeforeToday: 0, elapsedDays: 0, elapsedWeekdays: 0, elapsedWeekends: 0 };
  }
  const endKey = utcDayNumToDateKey(endNum);
  const counts = countCalendarDays(lockedDateKey, endKey);
  const expectedBeforeToday =
    counts.weekdays * lockedWeekdayTarget + counts.weekends * lockedWeekendTarget;
  return {
    expectedBeforeToday,
    elapsedDays: counts.totalDays,
    elapsedWeekdays: counts.weekdays,
    elapsedWeekends: counts.weekends,
  };
}

function buildLockedDeadlineGoal(dueDateStr, todayKey, remStartOfToday, paceMode, weekdayBaseTarget) {
  const mode = paceMode === "weekday_weekend" ? "weekday_weekend" : "flat";
  const base = Math.max(
    0,
    Math.round(
      weekdayBaseTarget === null || weekdayBaseTarget === undefined || Number.isNaN(Number(weekdayBaseTarget))
        ? DEFAULT_WEEKDAY_BASE_TARGET
        : Number(weekdayBaseTarget)
    )
  );
  const rem = Math.max(0, Math.round(Number(remStartOfToday) || 0));

  if (mode === "weekday_weekend") {
    const cal = countCalendarDays(todayKey, dueDateStr);
    const split = computeSplitPaceTargets(rem, cal.weekdays, cal.weekends, base);
    return {
      dueDate: dueDateStr,
      startDate: todayKey,
      startRemainingChars: rem,
      paceMode: "weekday_weekend",
      weekdayBaseTarget: base,
      lockedWeekdayTarget: split.weekdayTarget,
      lockedWeekendTarget: split.weekendTarget,
      lockedWeekendBonus: split.weekendBonus,
      lockedPaceMode: "weekday_weekend",
      lockedWeekdayBaseTarget: base,
    };
  }

  return {
    dueDate: dueDateStr,
    startDate: todayKey,
    startRemainingChars: rem,
    paceMode: "flat",
    weekdayBaseTarget: base,
    lockedWeekdayTarget: null,
    lockedWeekendTarget: null,
    lockedWeekendBonus: null,
    lockedPaceMode: "flat",
    lockedWeekdayBaseTarget: null,
  };
}

function evaluateDeadlineGoal(goal, { todayKey, charsReadToday, remNow, remStartOfToday }) {
  if (!goal || !goal.dueDate) return null;
  const todayNum = parseDateKeyToUtcDayNum(todayKey);
  const dueNum = parseDateKeyToUtcDayNum(goal.dueDate);
  if (todayNum === null || dueNum === null) return null;

  const rawStartKey = goal.startDate || todayKey;
  const parsedStartNum = parseDateKeyToUtcDayNum(rawStartKey);
  const startKey = parsedStartNum !== null ? rawStartKey : todayKey;
  const startNum = parsedStartNum !== null ? parsedStartNum : todayNum;
  const startRem = goal.startRemainingChars > 0 ? goal.startRemainingChars : remStartOfToday;

  const paceMode = goal.paceMode === "weekday_weekend" ? "weekday_weekend" : "flat";
  const weekdayBaseTarget = Math.max(
    0,
    Math.round(
      goal.weekdayBaseTarget === null ||
        goal.weekdayBaseTarget === undefined ||
        Number.isNaN(Number(goal.weekdayBaseTarget))
        ? DEFAULT_WEEKDAY_BASE_TARGET
        : Number(goal.weekdayBaseTarget)
    )
  );

  const diffDays = dueNum - todayNum;
  const daysLeftInclToday = diffDays + 1;
  const daysLeftAfterToday = Math.max(0, diffDays);
  const liveCalendar = countCalendarDays(todayKey, goal.dueDate);
  const lockedCalendar = countCalendarDays(startKey, goal.dueDate);
  const totalGoalDays = Math.max(1, lockedCalendar.totalDays || dueNum - startNum + 1);
  const baselineDailyQuota = startRem / totalGoalDays;
  const isTodayWeekend = isWeekendDateKey(todayKey);

  const hasLockedSplit =
    goal.lockedWeekdayTarget !== null &&
    goal.lockedWeekdayTarget !== undefined &&
    goal.lockedWeekendTarget !== null &&
    goal.lockedWeekendTarget !== undefined;
  const lockedPaceMode =
    goal.lockedPaceMode === "weekday_weekend" || goal.lockedPaceMode === "flat"
      ? goal.lockedPaceMode
      : hasLockedSplit
      ? "weekday_weekend"
      : "flat";
  const useSplitBaseline = lockedPaceMode === "weekday_weekend" && hasLockedSplit;

  const lockedWeekdayTarget = useSplitBaseline ? Number(goal.lockedWeekdayTarget) : null;
  const lockedWeekendTarget = useSplitBaseline ? Number(goal.lockedWeekendTarget) : null;
  const lockedWeekendBonus = useSplitBaseline
    ? goal.lockedWeekendBonus !== null && goal.lockedWeekendBonus !== undefined
      ? Number(goal.lockedWeekendBonus)
      : Math.max(0, lockedWeekendTarget - lockedWeekdayTarget)
    : null;

  let baselineMismatch = null;
  if (paceMode !== lockedPaceMode) {
    baselineMismatch = {
      reason: "mode",
      lockedPaceMode,
      activePaceMode: paceMode,
    };
  } else if (paceMode === "weekday_weekend") {
    if (!hasLockedSplit) {
      baselineMismatch = {
        reason: "mode",
        lockedPaceMode: "flat",
        activePaceMode: paceMode,
      };
    } else if (
      goal.lockedWeekdayBaseTarget !== null &&
      goal.lockedWeekdayBaseTarget !== undefined
    ) {
      const lockedBase = Math.max(0, Math.round(Number(goal.lockedWeekdayBaseTarget)));
      if (lockedBase !== weekdayBaseTarget) {
        baselineMismatch = {
          reason: "weekday_base",
          lockedWeekdayBaseTarget: lockedBase,
          activeWeekdayBaseTarget: weekdayBaseTarget,
        };
      }
    } else {
      const recomputedLocked = computeSplitPaceTargets(
        startRem,
        lockedCalendar.weekdays,
        lockedCalendar.weekends,
        weekdayBaseTarget
      );
      if (
        recomputedLocked.weekdayTarget !== lockedWeekdayTarget ||
        recomputedLocked.weekendTarget !== lockedWeekendTarget
      ) {
        baselineMismatch = {
          reason: "weekday_base",
          lockedWeekdayBaseTarget: lockedWeekdayTarget,
          activeWeekdayBaseTarget: weekdayBaseTarget,
        };
      }
    }
  }

  const baseInfo = {
    dueDate: goal.dueDate,
    startKey,
    startRem,
    paceMode,
    weekdayBaseTarget,
    lockedPaceMode,
    useSplitBaseline,
    baselineDailyQuota,
    lockedWeekdayTarget,
    lockedWeekendTarget,
    lockedWeekendBonus,
    baselineMismatch,
    diffDays,
    daysLeftInclToday,
    daysLeftAfterToday,
    totalGoalDays,
    liveCalendar,
    lockedCalendar,
    isTodayWeekend,
  };

  if (remNow <= 0) {
    return { ...baseInfo, status: "completed" };
  }

  if (daysLeftInclToday <= 0) {
    return { ...baseInfo, status: "overdue", daysOverdue: Math.abs(diffDays) };
  }

  const liveFlatTarget = remStartOfToday / daysLeftInclToday;
  const liveSplit = computeSplitPaceTargets(
    remStartOfToday,
    liveCalendar.weekdays,
    liveCalendar.weekends,
    weekdayBaseTarget
  );
  const todayQuota =
    paceMode === "weekday_weekend"
      ? getQuotaForDate(todayKey, liveSplit.weekdayTarget, liveSplit.weekendTarget)
      : liveFlatTarget;
  const remTodayAdjusted = Math.max(0, todayQuota - charsReadToday);
  const todayPct =
    todayQuota > 0 ? Math.min(100, (charsReadToday / todayQuota) * 100) : 100;

  let expectedBeforeToday = 0;
  let idealRemStartOfToday = startRem;
  let idealRemEndOfToday = startRem;
  let lockedTodayQuota = baselineDailyQuota;
  let lockedTodayQuotaEffective = baselineDailyQuota;
  let elapsedWeekdays = 0;
  let elapsedWeekends = 0;

  if (useSplitBaseline) {
    const elapsed = sumLockedQuotaBeforeDate(
      startKey,
      todayKey,
      lockedWeekdayTarget,
      lockedWeekendTarget,
      goal.dueDate
    );
    elapsedWeekdays = elapsed.elapsedWeekdays;
    elapsedWeekends = elapsed.elapsedWeekends;
    lockedTodayQuota = getQuotaForDate(todayKey, lockedWeekdayTarget, lockedWeekendTarget);

    if (todayNum < startNum) {
      expectedBeforeToday = 0;
      idealRemStartOfToday = startRem;
      idealRemEndOfToday = startRem;
      lockedTodayQuotaEffective = 0;
    } else {
      expectedBeforeToday = Math.min(startRem, elapsed.expectedBeforeToday);
      const expectedThroughToday = Math.min(
        startRem,
        elapsed.expectedBeforeToday + lockedTodayQuota
      );
      idealRemStartOfToday = Math.max(0, startRem - expectedBeforeToday);
      idealRemEndOfToday = Math.max(0, startRem - expectedThroughToday);
      lockedTodayQuotaEffective = Math.max(0, idealRemStartOfToday - idealRemEndOfToday);
    }
  } else {
    idealRemStartOfToday = Math.min(startRem, baselineDailyQuota * daysLeftInclToday);
    idealRemEndOfToday = Math.min(startRem, baselineDailyQuota * daysLeftAfterToday);
    expectedBeforeToday = Math.max(0, startRem - idealRemStartOfToday);
    lockedTodayQuota = baselineDailyQuota;
    lockedTodayQuotaEffective = Math.max(0, idealRemStartOfToday - idealRemEndOfToday);
  }

  const actualProgressBeforeToday = startRem - remStartOfToday;
  const pastBacklog = Math.round(remStartOfToday - idealRemStartOfToday);
  const catchUpTotalToday = Math.max(0, remStartOfToday - idealRemEndOfToday);
  const catchUpRemToday = Math.max(0, remNow - idealRemEndOfToday);
  const aheadChars = Math.max(0, Math.round(idealRemEndOfToday - remNow));
  const isBehindBaseline = pastBacklog > 50 && catchUpRemToday > 0;
  const isCaughtUpToday = catchUpRemToday <= 50;

  return {
    ...baseInfo,
    status: "active",
    liveFlatTarget,
    liveSplit,
    todayQuota,
    remTodayAdjusted,
    todayPct,
    expectedBeforeToday,
    actualProgressBeforeToday,
    elapsedWeekdays,
    elapsedWeekends,
    idealRemStartOfToday,
    idealRemEndOfToday,
    lockedTodayQuota,
    lockedTodayQuotaEffective,
    pastBacklog,
    catchUpTotalToday,
    catchUpRemToday,
    aheadChars,
    isBehindBaseline,
    isCaughtUpToday,
  };
}

function getTodayReadingStats() {
  const nowMs = (stateData && stateData.generatedAt) || Date.now();
  const todayKey = toDateKey(nowMs);
  const todayEntry = dailyDetailsMap.get(todayKey);
  const charsReadToday = todayEntry ? todayEntry.totalChars : 0;
  const secReadToday = todayEntry ? todayEntry.totalSec : 0;
  const remNow = stateData && stateData.overall ? stateData.overall.remainingChars : 0;
  const remStartOfToday = remNow + charsReadToday;
  return { nowMs, todayKey, charsReadToday, secReadToday, remNow, remStartOfToday };
}

function syncGoalControlsUI(paceMode, weekdayBaseTarget) {
  const toggleGroup = document.getElementById("goalPaceModeToggle");
  if (toggleGroup) {
    toggleGroup.querySelectorAll(".goal-mode-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === paceMode);
    });
  }
  const baseGroup = document.getElementById("goalWeekdayBaseGroup");
  if (baseGroup) {
    baseGroup.style.display = paceMode === "weekday_weekend" ? "inline-flex" : "none";
  }
  const baseInput = document.getElementById("goalWeekdayBaseInput");
  if (baseInput && document.activeElement !== baseInput) {
    baseInput.value = String(weekdayBaseTarget);
  }
}

async function persistDeadlineGoal(goalPayload) {
  if (typeof window === "undefined" || !window.__TAURI__ || !window.__TAURI__.core) return;
  try {
    await window.__TAURI__.core.invoke("save_deadline_goal", { payload: goalPayload });
  } catch (e) {
    console.error("Failed to save deadline goal:", e);
  }
}

async function setDeadlineGoal(dueDateStr) {
  if (!dueDateStr || !stateData) return;
  if (weekdayBaseSaveTimer) {
    clearTimeout(weekdayBaseSaveTimer);
    weekdayBaseSaveTimer = null;
  }
  const baseInput = document.getElementById("goalWeekdayBaseInput");
  if (baseInput && baseInput.value.trim() !== "") {
    const parsed = Number(baseInput.value);
    if (!Number.isNaN(parsed) && parsed >= 0) {
      uiGoalWeekdayBaseTarget = Math.round(parsed);
    }
  }
  const { todayKey, remStartOfToday } = getTodayReadingStats();
  const goalPayload = buildLockedDeadlineGoal(
    dueDateStr,
    todayKey,
    remStartOfToday,
    uiGoalPaceMode,
    uiGoalWeekdayBaseTarget
  );
  if (!stateData.config) stateData.config = {};
  stateData.config.deadlineGoal = goalPayload;
  renderAll();
  await persistDeadlineGoal(goalPayload);
}

async function setGoalPaceMode(newMode) {
  uiGoalPaceMode = newMode === "weekday_weekend" ? "weekday_weekend" : "flat";
  syncGoalControlsUI(uiGoalPaceMode, uiGoalWeekdayBaseTarget);

  if (stateData && stateData.config && stateData.config.deadlineGoal) {
    stateData.config.deadlineGoal = {
      ...stateData.config.deadlineGoal,
      paceMode: uiGoalPaceMode,
      weekdayBaseTarget: uiGoalWeekdayBaseTarget,
    };
    renderDeadlineGoal(computePaceStats());
    await persistDeadlineGoal(stateData.config.deadlineGoal);
  }
}

function handleGoalWeekdayBaseChange(rawValue, { commit = false } = {}) {
  const trimmed = String(rawValue ?? "").trim();
  if (trimmed === "") {
    if (commit) {
      const baseInput = document.getElementById("goalWeekdayBaseInput");
      if (baseInput) baseInput.value = String(uiGoalWeekdayBaseTarget);
    }
    return;
  }
  const parsed = Number(trimmed);
  if (Number.isNaN(parsed)) {
    if (commit) {
      const baseInput = document.getElementById("goalWeekdayBaseInput");
      if (baseInput) baseInput.value = String(uiGoalWeekdayBaseTarget);
    }
    return;
  }

  const nextVal = Math.max(0, Math.round(parsed));
  uiGoalWeekdayBaseTarget = nextVal;
  if (commit) {
    const baseInput = document.getElementById("goalWeekdayBaseInput");
    if (baseInput) baseInput.value = String(nextVal);
  }

  if (stateData && stateData.config && stateData.config.deadlineGoal) {
    stateData.config.deadlineGoal = {
      ...stateData.config.deadlineGoal,
      paceMode: uiGoalPaceMode,
      weekdayBaseTarget: nextVal,
    };
    renderDeadlineGoal(computePaceStats());

    if (weekdayBaseSaveTimer) {
      clearTimeout(weekdayBaseSaveTimer);
      weekdayBaseSaveTimer = null;
    }
    if (commit) {
      persistDeadlineGoal(stateData.config.deadlineGoal);
    } else {
      weekdayBaseSaveTimer = setTimeout(() => {
        weekdayBaseSaveTimer = null;
        if (stateData && stateData.config && stateData.config.deadlineGoal) {
          persistDeadlineGoal(stateData.config.deadlineGoal);
        }
      }, 350);
    }
  }
}

async function clearDeadlineGoal() {
  if (!stateData) return;
  if (weekdayBaseSaveTimer) {
    clearTimeout(weekdayBaseSaveTimer);
    weekdayBaseSaveTimer = null;
  }
  if (!stateData.config) stateData.config = {};
  stateData.config.deadlineGoal = null;
  const input = document.getElementById("goalDueDateInput");
  if (input) input.value = "";
  renderAll();
  await persistDeadlineGoal(null);
}

function formatLockedBaselineSummary(evalRes) {
  if (evalRes.useSplitBaseline) {
    if (evalRes.lockedCalendar.totalDays <= 0) {
      return `平日 ${fmtNum(evalRes.lockedWeekdayTarget)} / 週末 ${fmtNum(evalRes.lockedWeekendTarget)}`;
    }
    if (evalRes.lockedCalendar.weekends === 0) {
      return `平日 ${fmtNum(evalRes.lockedWeekdayTarget)}`;
    }
    if (evalRes.lockedCalendar.weekdays === 0) {
      return `週末 ${fmtNum(evalRes.lockedWeekendTarget)}`;
    }
    return `平日 ${fmtNum(evalRes.lockedWeekdayTarget)} / 週末 ${fmtNum(evalRes.lockedWeekendTarget)}`;
  }
  return evalRes.baselineMismatch
    ? `${fmtNum(evalRes.baselineDailyQuota)}文字/日・均等`
    : `${fmtNum(evalRes.baselineDailyQuota)}文字/日`;
}

function renderDeadlineGoal(pace) {
  const goal = stateData && stateData.config ? stateData.config.deadlineGoal : null;
  const inputEl = document.getElementById("goalDueDateInput");
  const resetBtn = document.getElementById("resetGoalBaselineBtn");
  const clearBtn = document.getElementById("clearGoalBtn");
  const badgeEl = document.getElementById("goalStatusBadge");
  const emptyHintEl = document.getElementById("goalEmptyHint");
  const gridEl = document.getElementById("goalMetricsGrid");
  const catchupCell = document.getElementById("goalCatchupCell");
  const mismatchEl = document.getElementById("goalBaselineMismatch");
  const daysSplitMetaEl = document.getElementById("goalDaysSplitMeta");
  const reqPaceTagEl = document.getElementById("goalReqPaceTag");
  const todayTypeTagEl = document.getElementById("goalTodayTypeTag");

  if (!inputEl || !badgeEl || !emptyHintEl || !gridEl) return;

  if (!goal || !goal.dueDate) {
    inputEl.value = "";
    resetBtn.style.display = "none";
    resetBtn.classList.remove("needs-relock");
    clearBtn.style.display = "none";
    if (mismatchEl) mismatchEl.style.display = "none";
    emptyHintEl.style.display = "block";
    gridEl.style.display = "none";
    badgeEl.className = "goal-status-badge";
    badgeEl.textContent = "目標日未設定";
    syncGoalControlsUI(uiGoalPaceMode, uiGoalWeekdayBaseTarget);
    return;
  }

  const todayStats = getTodayReadingStats();
  const evalRes = evaluateDeadlineGoal(goal, todayStats);
  if (!evalRes) return;

  uiGoalPaceMode = evalRes.paceMode;
  uiGoalWeekdayBaseTarget = evalRes.weekdayBaseTarget;
  syncGoalControlsUI(evalRes.paceMode, evalRes.weekdayBaseTarget);

  inputEl.value = goal.dueDate;
  resetBtn.style.display = "inline-block";
  clearBtn.style.display = "inline-block";
  emptyHintEl.style.display = "none";
  gridEl.style.display = "grid";

  const { charsReadToday, remNow, remStartOfToday } = todayStats;
  const daysLeftValEl = document.getElementById("goalDaysLeftVal");
  const daysLeftSubEl = document.getElementById("goalDaysLeftSub");
  const reqPaceValEl = document.getElementById("goalReqPaceVal");
  const reqPaceSubEl = document.getElementById("goalReqPaceSub");
  const todayRemValEl = document.getElementById("goalTodayRemVal");
  const todayBarEl = document.getElementById("goalTodayBar");
  const todayRemSubEl = document.getElementById("goalTodayRemSub");
  const catchupValEl = document.getElementById("goalCatchupVal");
  const catchupSubEl = document.getElementById("goalCatchupSub");

  catchupCell.classList.remove("is-behind", "is-ontrack");

  const baselineSummary = formatLockedBaselineSummary(evalRes);
  const dueDisp = evalRes.dueDate.replace(/-/g, ".");
  const startDisp = evalRes.startKey.replace(/-/g, ".");

  // 設定変更と固定基準の不一致表示
  if (evalRes.baselineMismatch && evalRes.status === "active") {
    resetBtn.classList.add("needs-relock");
    if (mismatchEl) {
      mismatchEl.style.display = "inline-block";
      if (evalRes.baselineMismatch.reason === "mode") {
        if (evalRes.baselineMismatch.lockedPaceMode === "flat") {
          mismatchEl.textContent = `基準は「毎日均等（${fmtNum(
            evalRes.baselineDailyQuota
          )}文字/日）」で固定中・「基準を再固定」で切替`;
        } else {
          mismatchEl.textContent = `基準は「平日＋週末（${baselineSummary}）」で固定中・「基準を再固定」で切替`;
        }
      } else {
        mismatchEl.textContent = `基準は平日 ${fmtNum(
          evalRes.baselineMismatch.lockedWeekdayBaseTarget
        )}文字/日 で固定中・「基準を再固定」で反映`;
      }
    }
  } else {
    resetBtn.classList.remove("needs-relock");
    if (mismatchEl) mismatchEl.style.display = "none";
  }

  if (evalRes.status === "completed") {
    badgeEl.className = "goal-status-badge on-track";
    badgeEl.textContent = "全巻読了";
    daysLeftValEl.textContent = "全巻読了";
    if (daysSplitMetaEl) daysSplitMetaEl.style.display = "none";
    daysLeftSubEl.textContent = `目標 ${dueDisp}・対象の本棚をすべて読了`;
    reqPaceValEl.textContent = "0 文字/日";
    if (reqPaceTagEl) reqPaceTagEl.style.display = "none";
    reqPaceSubEl.textContent = "対象シリーズ読了済み";
    if (todayTypeTagEl) todayTypeTagEl.style.display = "none";
    todayRemValEl.textContent = "読了済み";
    todayBarEl.style.width = "100%";
    todayRemSubEl.textContent = `本日既読: ${fmtNum(charsReadToday)}文字`;
    catchupCell.classList.add("is-ontrack");
    catchupValEl.textContent = "順調（残り 0文字）";
    catchupSubEl.textContent = "全巻読了";
    return;
  }

  if (evalRes.status === "overdue") {
    const remSec = pace.cph > 0 ? (remNow / pace.cph) * 3600 : 0;
    badgeEl.className = "goal-status-badge overdue";
    badgeEl.textContent = `期限超過（${evalRes.daysOverdue}日経過）`;
    daysLeftValEl.textContent = "期限超過";
    if (daysSplitMetaEl) daysSplitMetaEl.style.display = "none";
    daysLeftSubEl.textContent = `目標 ${dueDisp}・基準固定 ${startDisp}（${baselineSummary}）`;
    reqPaceValEl.textContent = `残り ${fmtNum(remNow)}文字`;
    if (reqPaceTagEl) reqPaceTagEl.style.display = "none";
    reqPaceSubEl.textContent =
      pace.cph > 0 ? `残り合計 約${formatHHMM(remSec)}` : "目標読了日を過ぎています";
    if (todayTypeTagEl) todayTypeTagEl.style.display = "none";
    todayRemValEl.textContent = `${fmtNum(remNow)} 文字`;
    todayBarEl.style.width = `${
      remStartOfToday > 0 ? Math.min(100, (charsReadToday / remStartOfToday) * 100) : 0
    }%`;
    todayRemSubEl.textContent = `本日既読: ${fmtNum(charsReadToday)}文字`;
    catchupCell.classList.add("is-behind");
    catchupValEl.textContent = `本日 ${fmtNum(remNow)}文字`;
    catchupSubEl.textContent = `残りの全文字を読了して期限超過を解消${
      pace.cph > 0 ? `（約${formatHHMM(remSec)}）` : ""
    }`;
    return;
  }

  // ヘッダーステータスバッジ
  if (evalRes.isBehindBaseline) {
    badgeEl.className = "goal-status-badge behind";
    badgeEl.textContent = `遅れあり（+${fmtNum(evalRes.pastBacklog)}文字）`;
  } else if (evalRes.isCaughtUpToday && evalRes.aheadChars > 500) {
    badgeEl.className = "goal-status-badge ahead";
    badgeEl.textContent = `先行中（+${fmtNum(evalRes.aheadChars)}文字）`;
  } else if (evalRes.isCaughtUpToday) {
    badgeEl.className = "goal-status-badge on-track";
    badgeEl.textContent = "順調・本日達成";
  } else {
    badgeEl.className = "goal-status-badge on-track";
    badgeEl.textContent = "順調・本日進行中";
  }

  // カード1: 残り日数
  daysLeftValEl.textContent = `${evalRes.daysLeftInclToday}日`;
  if (daysSplitMetaEl) {
    if (evalRes.paceMode === "weekday_weekend") {
      const w = evalRes.liveCalendar.weekdays;
      const e = evalRes.liveCalendar.weekends;
      daysSplitMetaEl.textContent = `平日 ${w}日・週末 ${e}日`;
      daysSplitMetaEl.style.display = "inline-block";
    } else {
      daysSplitMetaEl.style.display = "none";
    }
  }
  daysLeftSubEl.textContent = `目標 ${dueDisp}・基準固定 ${startDisp}（${baselineSummary}）`;

  // カード2: 必要日次ペース（本日起点）
  if (evalRes.paceMode === "weekday_weekend") {
    const split = evalRes.liveSplit;
    const wdSec = pace.cph > 0 ? (split.weekdayTarget / pace.cph) * 3600 : 0;
    const weSec = pace.cph > 0 ? (split.weekendTarget / pace.cph) * 3600 : 0;

    if (split.fallbackReason === "no_weekends") {
      reqPaceValEl.innerHTML = `${fmtNum(split.weekdayTarget)} <span class="goal-val-unit">文字/日（平日）</span>`;
      if (reqPaceTagEl) {
        reqPaceTagEl.className = "goal-push-tag is-flat";
        reqPaceTagEl.textContent = "平日のみ";
        reqPaceTagEl.style.display = "inline-block";
      }
      reqPaceSubEl.textContent =
        pace.cph > 0
          ? `残りに週末なし・現在速度で 約${formatHHMM(wdSec)}/日`
          : `残りに週末なし（均等配分）`;
    } else if (split.fallbackReason === "weekend_only") {
      reqPaceValEl.innerHTML = `${fmtNum(split.weekendTarget)} <span class="goal-val-unit">文字/日（週末）</span>`;
      if (reqPaceTagEl) {
        reqPaceTagEl.className = "goal-push-tag";
        reqPaceTagEl.textContent = "週末のみ";
        reqPaceTagEl.style.display = "inline-block";
      }
      reqPaceSubEl.textContent =
        pace.cph > 0
          ? `残りは週末のみ・現在速度で 約${formatHHMM(weSec)}/日`
          : `残りは週末のみ`;
    } else if (split.fallbackReason === "weekday_covers_goal") {
      reqPaceValEl.innerHTML = `<span class="goal-val-unit">平日</span> ${fmtNum(
        split.weekdayTarget
      )}<span class="goal-val-sep">/</span><span class="goal-val-unit">週末</span> ${fmtNum(
        split.weekendTarget
      )}`;
      if (reqPaceTagEl) {
        reqPaceTagEl.className = "goal-push-tag is-flat";
        reqPaceTagEl.textContent = "平日ペースで達成可能";
        reqPaceTagEl.style.display = "inline-block";
      }
      reqPaceSubEl.textContent =
        pace.cph > 0
          ? `現在速度で 約${formatHHMM(wdSec)}/日・週末の加算不要`
          : `平日ペースのみで目標達成可能（均等配分）`;
    } else {
      reqPaceValEl.innerHTML = `<span class="goal-val-unit">平日</span> ${fmtNum(
        split.weekdayTarget
      )}<span class="goal-val-sep">/</span><span class="goal-val-unit">週末</span> ${fmtNum(
        split.weekendTarget
      )}`;
      if (reqPaceTagEl) {
        reqPaceTagEl.className = "goal-push-tag";
        reqPaceTagEl.textContent = `週末 +${fmtNum(split.weekendBonus)}文字`;
        reqPaceTagEl.style.display = "inline-block";
      }
      reqPaceSubEl.textContent =
        pace.cph > 0
          ? `現在速度で 平日 約${formatHHMM(wdSec)}・週末 約${formatHHMM(weSec)}`
          : `週末 +${fmtNum(split.weekendBonus)}文字・平均 ${fmtNum(pace.charsPerDay)}文字/日`;
    }
  } else {
    const reqSecPerDay = pace.cph > 0 ? (evalRes.liveFlatTarget / pace.cph) * 3600 : 0;
    reqPaceValEl.textContent = `${fmtNum(evalRes.liveFlatTarget)} 文字/日`;
    if (reqPaceTagEl) reqPaceTagEl.style.display = "none";
    reqPaceSubEl.textContent =
      pace.cph > 0
        ? `現在速度で 約${formatHHMM(reqSecPerDay)}/日（平均 ${fmtNum(pace.charsPerDay)}文字/日）`
        : `現在平均: ${fmtNum(pace.charsPerDay)} 文字/日`;
  }

  // カード3: 本日の残りノルマ
  if (todayTypeTagEl) {
    if (evalRes.paceMode === "weekday_weekend") {
      const isWeekendPush =
        evalRes.isTodayWeekend &&
        (evalRes.liveSplit.weekendBonus > 0 ||
          evalRes.liveSplit.fallbackReason === "weekend_only");
      todayTypeTagEl.textContent = evalRes.isTodayWeekend
        ? isWeekendPush
          ? "週末強化"
          : "週末"
        : "平日";
      todayTypeTagEl.className = `goal-day-tag${isWeekendPush ? " is-weekend" : ""}`;
      todayTypeTagEl.style.display = "inline-block";
    } else {
      todayTypeTagEl.style.display = "none";
    }
  }

  const remTodaySec = pace.cph > 0 ? (evalRes.remTodayAdjusted / pace.cph) * 3600 : 0;
  todayRemValEl.textContent =
    evalRes.remTodayAdjusted <= 0 ? "本日達成！" : `${fmtNum(evalRes.remTodayAdjusted)} 文字`;
  todayBarEl.style.width = `${evalRes.todayPct}%`;
  todayRemSubEl.textContent = `本日既読: ${fmtNum(charsReadToday)} / ${fmtNum(
    evalRes.todayQuota
  )}文字${evalRes.remTodayAdjusted > 0 && pace.cph > 0 ? `（残り約${formatHHMM(remTodaySec)}）` : ""}`;

  // カード4: 1日で軌道修正
  const catchUpRemSec = pace.cph > 0 ? (evalRes.catchUpRemToday / pace.cph) * 3600 : 0;
  const todayDayTypeJP = evalRes.isTodayWeekend ? "週末" : "平日";
  const todayBaselineDisplay = evalRes.useSplitBaseline
    ? `${todayDayTypeJP} ${fmtNum(evalRes.lockedTodayQuotaEffective)}`
    : `${fmtNum(evalRes.baselineDailyQuota)}`;

  if (evalRes.isBehindBaseline) {
    catchupCell.classList.add("is-behind");
    catchupValEl.textContent = `本日 ${fmtNum(evalRes.catchUpRemToday)}文字`;
    catchupSubEl.textContent = `既読 ${fmtNum(charsReadToday)} / ${fmtNum(
      evalRes.catchUpTotalToday
    )}（遅れ ${fmtNum(evalRes.pastBacklog)}＋本日基準 ${todayBaselineDisplay}）${
      pace.cph > 0 ? `・約${formatHHMM(catchUpRemSec)}` : ""
    }`;
  } else if (evalRes.isCaughtUpToday) {
    catchupCell.classList.add("is-ontrack");
    catchupValEl.textContent = "順調（残り 0文字）";
    if (evalRes.useSplitBaseline) {
      catchupSubEl.textContent =
        evalRes.aheadChars > 50
          ? `固定基準（${baselineSummary}）より ${fmtNum(evalRes.aheadChars)}文字先行`
          : `本日の${todayDayTypeJP}基準（${fmtNum(
              evalRes.lockedTodayQuotaEffective
            )}文字）を達成`;
    } else {
      catchupSubEl.textContent =
        evalRes.aheadChars > 50
          ? `${fmtNum(evalRes.baselineDailyQuota)}文字/日の基準より ${fmtNum(
              evalRes.aheadChars
            )}文字先行`
          : `${fmtNum(evalRes.baselineDailyQuota)}文字/日の基準を達成`;
    }
  } else {
    catchupCell.classList.add("is-ontrack");
    catchupValEl.textContent = `本日 ${fmtNum(evalRes.catchUpRemToday)}文字`;
    if (evalRes.useSplitBaseline) {
      if (evalRes.pastBacklog < -50) {
        catchupSubEl.textContent = `${fmtNum(
          Math.abs(evalRes.pastBacklog)
        )}文字先行・本日${todayDayTypeJP}基準 ${fmtNum(
          evalRes.lockedTodayQuotaEffective
        )}文字のうち ${fmtNum(evalRes.catchUpTotalToday)}文字${
          pace.cph > 0 ? `（残り約${formatHHMM(catchUpRemSec)}）` : ""
        }`;
      } else {
        catchupSubEl.textContent = `遅れなし・本日の${todayDayTypeJP}基準 ${fmtNum(
          evalRes.lockedTodayQuotaEffective
        )}文字を完了${
          pace.cph > 0 ? `（残り約${formatHHMM(catchUpRemSec)}）` : ""
        }`;
      }
    } else {
      catchupSubEl.textContent = `遅れなし・本日の基準 ${fmtNum(
        evalRes.baselineDailyQuota
      )}文字を完了${pace.cph > 0 ? `（残り約${formatHHMM(catchUpRemSec)}）` : ""}`;
    }
  }
}

function renderSeriesTable(pace) {
  const tbody = document.getElementById("seriesTableBody");
  const tfoot = document.getElementById("seriesTableFoot");
  tbody.innerHTML = "";
  const nowMs = stateData.generatedAt || Date.now();

  for (const s of stateData.series) {
    const secRem = pace.cph > 0 ? (s.remainingChars / pace.cph) * 3600 : 0;
    const daysRem = pace.charsPerDay > 0 ? s.remainingChars / pace.charsPerDay : 0;
    const finishStr =
      s.remainingChars === 0
        ? "読了"
        : pace.charsPerDay > 0
        ? `${formatDateEditorial(new Date(nowMs + daysRem * 86400 * 1000))}（${fmtDec(daysRem, 1)}日）`
        : "—";

    const displayName = localizeSeriesLabel(s.name, s.slug);
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="series-name-cell" data-slug="${s.slug}">
        ${displayName}
        <span class="series-sub-tag">[${s.shelf}]</span>
      </td>
      <td class="center">
        <strong>${s.completedBooks}</strong> / ${s.totalBooks}
        ${s.inProgressBooks > 0 ? `<span style="color:var(--crimson);font-size:12px"> (+${s.inProgressBooks})</span>` : ""}
      </td>
      <td class="num">${fmtNum(s.readChars)}</td>
      <td class="num">${fmtNum(s.totalChars)}</td>
      <td class="num">${fmtNum(s.remainingChars)}</td>
      <td>
        <div style="display:flex;align-items:center;gap:8px;">
          <div class="sharp-bar" style="flex:1;height:10px;">
            <div class="sharp-bar-fill" style="width:${Math.min(100, s.progressPct)}%"></div>
          </div>
          <span class="num" style="min-width:52px;font-weight:700;font-size:13px;">${fmtDec(s.progressPct, 2)}%</span>
        </div>
      </td>
      <td class="num">${formatHHMM(secRem)}</td>
      <td class="num">${finishStr}</td>
    `;

    tr.querySelector(".series-name-cell").onclick = () => {
      activeSeriesFilter = s.slug;
      updateFilterButtons();
      renderBookshelf();
      switchView("library");
    };

    tbody.appendChild(tr);
  }

  const ov = stateData.overall;
  const totSec = pace.cph > 0 ? (ov.remainingChars / pace.cph) * 3600 : 0;
  const totDays = pace.charsPerDay > 0 ? ov.remainingChars / pace.charsPerDay : 0;
  const totFinish =
    pace.charsPerDay > 0
      ? `${formatDateEditorial(new Date(nowMs + totDays * 86400 * 1000))}（${fmtDec(totDays, 1)}日）`
      : "—";

  tfoot.innerHTML = `
    <tr>
      <td>全シリーズ合計</td>
      <td class="center">${ov.completedBooks} / ${ov.totalBooks}</td>
      <td class="num">${fmtNum(ov.readChars)}</td>
      <td class="num">${fmtNum(ov.totalChars)}</td>
      <td class="num">${fmtNum(ov.remainingChars)}</td>
      <td>
        <div style="display:flex;align-items:center;gap:8px;">
          <div class="sharp-bar" style="flex:1;height:10px;">
            <div class="sharp-bar-fill" style="width:${Math.min(100, ov.progressPct)}%"></div>
          </div>
          <span class="num" style="min-width:52px;font-weight:700;font-size:13px;">${fmtDec(ov.progressPct, 2)}%</span>
        </div>
      </td>
      <td class="num">${formatHHMM(totSec)}</td>
      <td class="num">${totFinish}</td>
    </tr>
  `;
}

let isDraggingChecklist = false;
let suppressNextChecklistClick = false;

function updateChecklistRowNumbers(tbody) {
  Array.from(tbody.querySelectorAll("tr.checklist-row")).forEach((row, i) => {
    const numEl = row.querySelector(".row-num");
    if (numEl) numEl.textContent = String(i + 1).padStart(2, "0");
  });
}

function initChecklistDragAndDrop() {
  const tbody = document.getElementById("milestoneTableBody");
  if (!tbody) return;

  let dragRow = null;
  let dragStartY = 0;

  tbody.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    if (e.target.closest(".tbl-remove-btn")) return;
    const tr = e.target.closest("tr.checklist-row");
    if (!tr) return;

    dragRow = tr;
    dragStartY = e.clientY;
    isDraggingChecklist = false;
  });

  window.addEventListener("pointermove", (e) => {
    if (!dragRow) return;

    if (!isDraggingChecklist) {
      if (Math.abs(e.clientY - dragStartY) < 4) return;
      isDraggingChecklist = true;
      suppressNextChecklistClick = true;
      dragRow.classList.add("dragging-row");
      document.body.classList.add("is-dragging-checklist");
    }

    e.preventDefault();

    const siblings = Array.from(
      tbody.querySelectorAll("tr.checklist-row:not(.dragging-row)")
    );
    const nextSibling = siblings.find((sib) => {
      const rect = sib.getBoundingClientRect();
      return e.clientY < rect.top + rect.height / 2;
    });

    if (nextSibling) {
      if (dragRow.nextElementSibling !== nextSibling) {
        tbody.insertBefore(dragRow, nextSibling);
        updateChecklistRowNumbers(tbody);
      }
    } else if (tbody.lastElementChild !== dragRow) {
      tbody.appendChild(dragRow);
      updateChecklistRowNumbers(tbody);
    }
  });

  const finishDrag = () => {
    if (!dragRow) return;
    const wasDragging = isDraggingChecklist;

    dragRow.classList.remove("dragging-row");
    document.body.classList.remove("is-dragging-checklist");
    dragRow = null;
    isDraggingChecklist = false;

    if (wasDragging) {
      const domStems = Array.from(tbody.querySelectorAll("tr.checklist-row"))
        .map((r) => r.dataset.stem)
        .filter(Boolean);
      const domStemSet = new Set(domStems);
      for (const s of milestoneStems) {
        if (!domStemSet.has(s)) domStems.push(s);
      }
      milestoneStems = new Set(domStems);
      saveChecklist();
      renderSidebarAndStatus();
      if (activeStatusFilter === "milestone") {
        renderBookshelf();
      }
      setTimeout(() => {
        suppressNextChecklistClick = false;
      }, 0);
    }
  };

  window.addEventListener("pointerup", finishDrag);
  window.addEventListener("pointercancel", finishDrag);
}

function renderMilestone(pace) {
  const selectedBooks = getOrderedChecklistBooks();

  const totalChars = selectedBooks.reduce((a, b) => a + b.totalChars, 0);
  const readChars = selectedBooks.reduce((a, b) => a + b.readChars, 0);
  const remChars = selectedBooks.reduce((a, b) => a + b.remainingChars, 0);
  const pct = totalChars > 0 ? (readChars / totalChars) * 100 : 0;

  const activeSec = pace.cph > 0 ? (remChars / pace.cph) * 3600 : 0;
  const daysLeft = pace.charsPerDay > 0 ? remChars / pace.charsPerDay : 0;
  const nowMs = stateData.generatedAt || Date.now();
  const finishStr =
    remChars === 0
      ? "読了"
      : pace.charsPerDay > 0
      ? formatDateEditorial(new Date(nowMs + daysLeft * 86400 * 1000))
      : "—";

  document.getElementById("msRemChars").textContent = `${fmtNum(remChars)}`;
  document.getElementById("msActiveHours").textContent = formatHHMM(activeSec);
  document.getElementById("msDaysLeft").textContent = `${fmtDec(daysLeft, 1)}日`;
  document.getElementById("msFinishDate").textContent = finishStr;

  document.getElementById("msProgressBar").style.width = `${Math.min(100, pct)}%`;
  document.getElementById("msProgressLabel").textContent =
    `${fmtNum(readChars)} / ${fmtNum(totalChars)}文字 既読（${fmtDec(pct, 1)}%）`;
  document.getElementById("msBooksCountLabel").textContent =
    `課題登録：${selectedBooks.length}冊`;

  const tbody = document.getElementById("milestoneTableBody");
  tbody.innerHTML = "";

  selectedBooks.forEach((b, idx) => {
    const tr = document.createElement("tr");
    tr.className = "checklist-row";
    tr.dataset.stem = b.stem;
    const estSec = pace.cph > 0 ? (b.remainingChars / pace.cph) * 3600 : 0;
    const statusText =
      b.status === "completed"
        ? "読了"
        : b.status === "in_progress"
        ? `${fmtDec(b.progressPct, 1)}%`
        : "未読";

    tr.innerHTML = `
      <td class="center drag-cell" title="ドラッグして並び替え">
        <span class="drag-grip">⠿</span><span class="row-num">${String(idx + 1).padStart(2, "0")}</span>
      </td>
      <td class="series-name-cell">${shortBookTitle(b.title)}</td>
      <td>${getSeriesCategoryLabel(b.series)}</td>
      <td class="center"><span class="tbl-status ${b.status}">${statusText}</span></td>
      <td class="num">${fmtNum(b.readChars)}</td>
      <td class="num">${fmtNum(b.totalChars)}</td>
      <td class="num"><strong>${fmtNum(b.remainingChars)}</strong></td>
      <td class="num">${formatHHMM(estSec)}</td>
      <td class="center">
        <button class="tbl-remove-btn" data-stem="${b.stem}">解除</button>
      </td>
    `;
    tr.querySelector(".series-name-cell").onclick = () => {
      if (suppressNextChecklistClick) return;
      inspectBookInLibrary(b.stem);
    };
    tr.querySelector(".tbl-remove-btn").onclick = (e) => {
      e.stopPropagation();
      toggleMilestoneStem(b.stem);
    };
    tbody.appendChild(tr);
  });
}

function getHeatmapLevel(chars) {
  if (!chars || chars <= 0) return 0;
  if (chars < 15000) return 1;
  if (chars < 30000) return 2;
  if (chars < 45000) return 3;
  return 4;
}

function renderHeatmap() {
  const board = document.getElementById("heatmapBoard");
  if (!board) return;
  board.innerHTML = "";

  const allDates = Array.from(dailyDetailsMap.keys()).sort();
  const nowMs = stateData.generatedAt || Date.now();
  const endDate = new Date(nowMs);
  endDate.setHours(12, 0, 0, 0);

  let startDate;
  if (allDates.length > 0) {
    startDate = new Date(allDates[0] + "T12:00:00");
  } else {
    startDate = new Date(nowMs - 180 * 86400 * 1000);
    startDate.setHours(12, 0, 0, 0);
  }

  const firstSun = new Date(startDate);
  firstSun.setDate(firstSun.getDate() - firstSun.getDay());

  const lastSat = new Date(endDate);
  lastSat.setDate(lastSat.getDate() + (6 - lastSat.getDay()));

  const weeks = [];
  const monthLabels = [];
  let lastMonth = -1;

  let cursor = new Date(firstSun);
  let weekIdx = 0;

  while (cursor <= lastSat) {
    const weekDays = [];
    for (let dow = 0; dow < 7; dow++) {
      const dKey = toDateKey(cursor.getTime());
      const inRange = cursor >= startDate && cursor <= endDate;
      const month = cursor.getMonth();
      if (inRange && dow === 0 && month !== lastMonth) {
        monthLabels.push({ weekIdx, text: `${String(cursor.getFullYear()).slice(2)}年${MONTH_NAMES[month]}` });
        lastMonth = month;
      } else if (inRange && weekIdx === 0 && lastMonth === -1) {
        monthLabels.push({ weekIdx: 0, text: `${String(cursor.getFullYear()).slice(2)}年${MONTH_NAMES[month]}` });
        lastMonth = month;
      }

      weekDays.push({
        dKey,
        inRange,
        dayData: dailyDetailsMap.get(dKey) || null,
      });
      cursor.setDate(cursor.getDate() + 1);
    }
    weeks.push(weekDays);
    weekIdx++;
  }

  const totalSpanDays = Math.round((endDate - startDate) / (86400 * 1000)) + 1;
  document.getElementById("heatmapSummaryLabel").textContent =
    `読書日数 ${dailyDetailsMap.size}日 / 全${totalSpanDays}日間`;

  const monthsRow = document.createElement("div");
  monthsRow.className = "hm-months-row";
  for (const ml of monthLabels) {
    const span = document.createElement("span");
    span.className = "hm-month-label";
    span.style.left = `${34 + ml.weekIdx * 18}px`;
    span.textContent = ml.text;
    monthsRow.appendChild(span);
  }
  board.appendChild(monthsRow);

  const bodyRow = document.createElement("div");
  bodyRow.className = "hm-body-row";

  const weekdaysCol = document.createElement("div");
  weekdaysCol.className = "hm-weekdays";
  WEEKDAY_NAMES.forEach((w, i) => {
    const div = document.createElement("div");
    div.textContent = i % 2 === 1 ? w : "";
    weekdaysCol.appendChild(div);
  });
  bodyRow.appendChild(weekdaysCol);

  const weeksGrid = document.createElement("div");
  weeksGrid.className = "hm-weeks-grid";

  for (const week of weeks) {
    const col = document.createElement("div");
    col.className = "hm-week-col";

    for (const cell of week) {
      const tile = document.createElement("div");
      if (!cell.inRange) {
        tile.className = "hm-tile out-of-range";
      } else {
        const chars = cell.dayData ? cell.dayData.totalChars : 0;
        const sec = cell.dayData ? cell.dayData.totalSec : 0;
        const cph = sec > 0 ? chars / (sec / 3600) : 0;
        const lv = getHeatmapLevel(chars);
        const isSel = cell.dKey === selectedHeatmapDate;

        tile.className = `hm-tile lv-${lv}${isSel ? " selected" : ""}`;
        tile.dataset.date = cell.dKey;
        const dispDate = cell.dKey.replace(/-/g, ".");
        tile.title =
          chars > 0
            ? `${dispDate} — ${fmtNum(chars)}文字・${formatHHMM(sec)}・${fmtNum(cph)}文字/時`
            : `${dispDate} — 読書記録なし`;

        tile.onclick = () => {
          selectedHeatmapDate = cell.dKey;
          board.querySelectorAll(".hm-tile.selected").forEach((el) => el.classList.remove("selected"));
          tile.classList.add("selected");
          renderDayInspector(cell.dKey);
        };
      }
      col.appendChild(tile);
    }
    weeksGrid.appendChild(col);
  }

  bodyRow.appendChild(weeksGrid);
  board.appendChild(bodyRow);

  if (selectedHeatmapDate) {
    renderDayInspector(selectedHeatmapDate);
  }
}

function renderDayInspector(dateKey) {
  const dObj = new Date(dateKey + "T12:00:00");
  const dow = WEEKDAY_NAMES[dObj.getDay()];
  const dispDate = `${dateKey.replace(/-/g, ".")}（${dow}）`;

  const dayData = dailyDetailsMap.get(dateKey);
  const totalChars = dayData ? dayData.totalChars : 0;
  const totalSec = dayData ? dayData.totalSec : 0;
  const cph = totalSec > 0 ? totalChars / (totalSec / 3600) : 0;
  const sessCount = dayData ? dayData.sessionCount : 0;

  document.getElementById("inspDateTitle").textContent = dispDate;
  document.getElementById("inspTotalChars").textContent = `${fmtNum(totalChars)}文字`;
  document.getElementById("inspTotalTime").textContent = formatHHMM(totalSec);
  document.getElementById("inspSpeed").textContent = `${fmtNum(cph)}文字/時`;
  document.getElementById("inspSessions").textContent = `${sessCount}回`;

  const wrap = document.getElementById("inspBooksWrap");
  wrap.innerHTML = "";

  if (!dayData || dayData.booksMap.size === 0) {
    wrap.innerHTML = `<div class="day-empty-msg">${dispDate} の読書セッションは記録されていません。</div>`;
    return;
  }

  const grid = document.createElement("div");
  grid.className = "day-books-grid";

  const booksArr = Array.from(dayData.booksMap.values()).sort((a, b) => b.chars - a.chars);
  for (const b of booksArr) {
    const bookMeta = bookLookupMap.get(b.stem);
    const gen = bookMeta ? bookMeta.generation : 1;
    const coverFile = bookMeta ? bookMeta.coverFile : "cover.jpeg";
    const coverUrl = getCoverUrl(b.stem, gen, coverFile);
    const bookCph = b.sec > 0 ? b.chars / (b.sec / 3600) : 0;
    const bookPct = bookMeta && bookMeta.totalChars > 0 ? (b.chars / bookMeta.totalChars) * 100 : 0;

    const card = document.createElement("div");
    card.className = "day-book-card";
    card.title = "クリックして書庫で詳細を表示";
    card.innerHTML = `
      <img class="day-book-thumb" src="${coverUrl}" alt="${b.title}" loading="lazy" onerror="this.style.opacity='0.1'" />
      <div class="day-book-meta">
        <div class="day-book-title" title="${b.title}">${shortBookTitle(b.title)}</div>
        <div class="day-book-stats">
          <span>既読: <strong>${fmtNum(b.chars)}文字</strong></span>
          <span>時間: <strong>${formatHHMM(b.sec)}</strong></span>
          <span>速度: <strong>${fmtNum(bookCph)}文字/時</strong></span>
          <span>割合: <strong>${fmtDec(bookPct, 1)}%</strong></span>
        </div>
      </div>
    `;
    card.onclick = () => inspectBookInLibrary(b.stem);
    grid.appendChild(card);
  }

  wrap.appendChild(grid);
}

function renderCharts() {
  if (activeView !== "analytics") return;
  drawCumulativeChart();
  drawDailyChart();
}

function drawCumulativeChart() {
  const canvas = document.getElementById("cumulativeCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.parentElement.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.scale(dpr, dpr);

  const W = rect.width;
  const H = rect.height;
  ctx.clearRect(0, 0, W, H);

  const history = stateData.dailyHistory || [];
  if (history.length === 0) return;

  const totalSessionChars = history.reduce((a, d) => a + d.chars, 0);
  const baseOffset = Math.max(0, stateData.overall.readChars - totalSessionChars);

  let running = baseOffset;
  const points = history.map((d) => {
    running += d.chars;
    return {
      ts: new Date(d.date + "T12:00:00").getTime(),
      chars: running,
      date: d.date.replace(/-/g, "."),
    };
  });

  const minTs = points[0].ts;
  const maxTs = points[points.length - 1].ts;
  const maxChars = Math.max(stateData.overall.readChars * 1.05, 100000);

  const padL = 52, padR = 16, padT = 14, padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  ctx.strokeStyle = "#e2dde9";
  ctx.fillStyle = "#767087";
  ctx.font = '12px "Noto Sans JP", sans-serif';
  ctx.textAlign = "right";

  for (let i = 0; i <= 4; i++) {
    const val = (maxChars / 4) * i;
    const y = padT + plotH - (val / maxChars) * plotH;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(W - padR, y);
    ctx.stroke();
    ctx.fillText(formatCharsShortJP(val), padL - 8, y + 4);
  }

  const xFor = (ts) =>
    maxTs > minTs ? padL + ((ts - minTs) / (maxTs - minTs)) * plotW : padL + plotW / 2;
  const yFor = (c) => padT + plotH - (c / maxChars) * plotH;

  ctx.beginPath();
  ctx.moveTo(xFor(points[0].ts), padT + plotH);
  for (const p of points) {
    ctx.lineTo(xFor(p.ts), yFor(p.chars));
  }
  ctx.lineTo(xFor(points[points.length - 1].ts), padT + plotH);
  ctx.closePath();
  ctx.fillStyle = "rgba(85, 53, 134, 0.12)";
  ctx.fill();

  ctx.beginPath();
  points.forEach((p, idx) => {
    if (idx === 0) ctx.moveTo(xFor(p.ts), yFor(p.chars));
    else ctx.lineTo(xFor(p.ts), yFor(p.chars));
  });
  ctx.strokeStyle = "#553586";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = "#433e52";
  ctx.textAlign = "left";
  ctx.fillText(points[0].date, padL, H - 6);
  ctx.textAlign = "right";
  ctx.fillText(points[points.length - 1].date, W - padR, H - 6);
}

function drawDailyChart() {
  const canvas = document.getElementById("dailyCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.parentElement.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.scale(dpr, dpr);

  const W = rect.width;
  const H = rect.height;
  ctx.clearRect(0, 0, W, H);

  const historyMap = new Map(
    (stateData.dailyHistory || []).map((d) => [d.date, d])
  );

  const nowMs = stateData.generatedAt || Date.now();
  const days = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(nowMs - i * 86400 * 1000);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const key = `${yyyy}-${mm}-${dd}`;
    const entry = historyMap.get(key) || { date: key, chars: 0 };
    days.push(entry);
  }

  const maxChars = Math.max(...days.map((d) => d.chars), 40000);
  const avgChars = days.reduce((a, d) => a + d.chars, 0) / days.length;

  const padL = 46, padR = 14, padT = 14, padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  ctx.strokeStyle = "#e2dde9";
  ctx.fillStyle = "#767087";
  ctx.font = '12px "Noto Sans JP", sans-serif';
  ctx.textAlign = "right";

  for (let i = 0; i <= 3; i++) {
    const val = (maxChars / 3) * i;
    const y = padT + plotH - (val / maxChars) * plotH;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(W - padR, y);
    ctx.stroke();
    ctx.fillText(formatCharsShortJP(val), padL - 6, y + 4);
  }

  const barGap = 3;
  const barW = Math.max(4, (plotW - barGap * (days.length - 1)) / days.length);

  days.forEach((d, idx) => {
    const x = padL + idx * (barW + barGap);
    const barH = (d.chars / maxChars) * plotH;
    const y = padT + plotH - barH;

    ctx.fillStyle = d.chars >= avgChars ? "#553586" : "#a393bf";
    ctx.fillRect(x, y, barW, Math.max(1, barH));
  });

  if (avgChars > 0) {
    const avgY = padT + plotH - (avgChars / maxChars) * plotH;
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = "#a81c35";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padL, avgY);
    ctx.lineTo(W - padR, avgY);
    ctx.stroke();
    ctx.restore();
  }

  ctx.fillStyle = "#433e52";
  ctx.textAlign = "left";
  ctx.fillText(days[0].date.slice(5).replace("-", "."), padL, H - 6);
  ctx.textAlign = "right";
  ctx.fillText(days[days.length - 1].date.slice(5).replace("-", "."), W - padR, H - 6);
}

function renderSeriesFilterStrip() {
  const group = document.getElementById("seriesFilterGroup");
  if (!group || !stateData || !stateData.series) return;
  group.innerHTML = "";

  const allBtn = document.createElement("button");
  allBtn.className = `strip-btn${activeSeriesFilter === "all" ? " active" : ""}`;
  allBtn.dataset.series = "all";
  allBtn.textContent = "すべて";
  allBtn.onclick = () => {
    activeSeriesFilter = "all";
    updateFilterButtons();
    renderBookshelf();
  };
  group.appendChild(allBtn);

  for (const s of stateData.series) {
    const btn = document.createElement("button");
    btn.className = `strip-btn${activeSeriesFilter === s.slug ? " active" : ""}`;
    btn.dataset.series = s.slug;
    btn.textContent = localizeSeriesLabel(s.filterLabel || s.name, s.slug);
    btn.onclick = () => {
      activeSeriesFilter = s.slug;
      updateFilterButtons();
      renderBookshelf();
    };
    group.appendChild(btn);
  }
}

function renderBookshelf() {
  const grid = document.getElementById("booksGrid");
  grid.innerHTML = "";

  let books =
    activeStatusFilter === "milestone"
      ? getOrderedChecklistBooks()
      : stateData.series.flatMap((s) => s.books);
  if (activeSeriesFilter !== "all") {
    books = books.filter((b) => b.series === activeSeriesFilter);
  }
  if (activeStatusFilter !== "all" && activeStatusFilter !== "milestone") {
    books = books.filter((b) => b.status === activeStatusFilter);
  }
  if (bookSearchQuery.trim() !== "") {
    const q = bookSearchQuery.trim().toLowerCase();
    books = books.filter(
      (b) => b.title.toLowerCase().includes(q) || b.stem.toLowerCase().includes(q)
    );
  }

  document.getElementById("bookshelfCount").textContent = `${books.length}`;

  for (const b of books) {
    const inMilestone = milestoneStems.has(b.stem);
    const isSelected = b.stem === selectedBookStem;
    const item = document.createElement("div");
    item.className = `volume-item status-${b.status}${isSelected ? " selected-book" : ""}`;

    const coverUrl = getCoverUrl(b.stem, b.generation, b.coverFile);
    const ribbonText =
      b.status === "completed"
        ? "読了"
        : b.status === "in_progress"
        ? `読書中 ${fmtDec(b.progressPct, 0)}%`
        : "未読";

    item.innerHTML = `
      <div class="volume-cover-wrap">
        <img src="${coverUrl}" alt="${b.title}" loading="lazy" onerror="this.style.opacity='0.1'" />
        <span class="vol-ribbon ${b.status}">${ribbonText}</span>
      </div>
      <div class="volume-body">
        <div class="volume-title" title="${b.title}">${shortBookTitle(b.title)}</div>
        <div class="sharp-bar" style="height:6px;">
          <div class="sharp-bar-fill ${b.status === "in_progress" ? "crimson-fill" : ""}" style="width:${Math.min(100, b.progressPct)}%"></div>
        </div>
        <div class="volume-chars">
          <span>${fmtNum(b.readChars)} / ${fmtNum(b.totalChars)}</span>
          <span>${b.readingTimeSec > 0 ? formatHHMM(b.readingTimeSec) : ""}</span>
        </div>
        <div class="volume-actions">
          <button class="vol-btn ${inMilestone ? "in-queue" : ""}">
            ${inMilestone ? "◆ 課題登録済み" : "＋ 課題に追加"}
          </button>
        </div>
      </div>
    `;

    item.onclick = () => {
      selectedBookStem = b.stem;
      renderBookshelf();
      renderBookInspector();
    };

    item.querySelector(".vol-btn").onclick = (e) => {
      e.stopPropagation();
      toggleMilestoneStem(b.stem);
    };

    grid.appendChild(item);
  }
}

function renderBookInspector() {
  if (!stateData || !selectedBookStem) return;
  const b = bookLookupMap.get(selectedBookStem);
  if (!b) return;

  const pace = computePaceStats();
  const inMilestone = milestoneStems.has(b.stem);

  const biCoverEl = document.getElementById("biCover");
  biCoverEl.style.opacity = "1";
  biCoverEl.src = getCoverUrl(b.stem, b.generation, b.coverFile);
  document.getElementById("biSeriesTag").textContent = getSeriesCategoryLabel(b.series);
  document.getElementById("biTitle").textContent = shortBookTitle(b.title);

  const badge = document.getElementById("biStatusBadge");
  badge.className = `vol-ribbon bi-status-pill ${b.status}`;
  badge.textContent =
    b.status === "completed"
      ? "読了"
      : b.status === "in_progress"
      ? `読書中 ${fmtDec(b.progressPct, 1)}%`
      : "未読";

  const bar = document.getElementById("biProgressBar");
  bar.className = `sharp-bar-fill ${b.status === "in_progress" ? "crimson-fill" : ""}`;
  bar.style.width = `${Math.min(100, b.progressPct)}%`;

  document.getElementById("biCharsLabel").textContent =
    `${fmtNum(b.readChars)} / ${fmtNum(b.totalChars)}文字`;
  document.getElementById("biPctLabel").textContent = `${fmtDec(b.progressPct, 2)}%`;

  const clBtn = document.getElementById("biChecklistBtn");
  clBtn.className = `vol-btn bi-checklist-btn ${inMilestone ? "in-queue" : ""}`;
  clBtn.textContent = inMilestone ? "◆ 課題リストに登録済み" : "＋ 課題リストに追加";
  clBtn.onclick = () => toggleMilestoneStem(b.stem);

  const bookCph =
    b.readingTimeSec > 0 ? b.sessionChars / (b.readingTimeSec / 3600) : 0;
  const estRemSec =
    b.remainingChars > 0
      ? bookCph > 0
        ? (b.remainingChars / bookCph) * 3600
        : pace.cph > 0
        ? (b.remainingChars / pace.cph) * 3600
        : 0
      : 0;

  document.getElementById("biActiveTime").textContent = formatHHMM(b.readingTimeSec);
  document.getElementById("biAvgSpeed").textContent =
    bookCph > 0 ? `${fmtNum(bookCph)} 文字/時` : "—";
  document.getElementById("biFirstStarted").textContent = b.firstStartedAt
    ? formatDateEditorial(new Date(b.firstStartedAt))
    : "—";
  document.getElementById("biLastEnded").textContent = b.lastEndedAt
    ? formatDateEditorial(new Date(b.lastEndedAt))
    : "—";
  document.getElementById("biRemChars").textContent = fmtNum(b.remainingChars);
  document.getElementById("biEstTimeLeft").textContent =
    b.remainingChars === 0 ? "読了" : estRemSec > 0 ? formatHHMM(estRemSec) : "—";

  const sessions = (bookSessionsMap.get(b.stem) || [])
    .slice()
    .sort((a, b2) => b2.endedAt - a.endedAt);

  document.getElementById("biSessionCountLabel").textContent = `${sessions.length}件`;
  const listEl = document.getElementById("biSessionList");
  listEl.innerHTML = "";

  if (sessions.length === 0) {
    listEl.innerHTML = `<div class="day-empty-msg">この巻の読書セッションはまだ記録されていません。</div>`;
    return;
  }

  for (const s of sessions) {
    const dt = formatDateEditorial(new Date(s.endedAt));
    const row = document.createElement("div");
    row.className = "bi-session-item";
    row.innerHTML = `
      <strong>${dt}</strong>
      <span>${fmtNum(s.charactersRead)}文字</span>
      <span style="color:var(--ink-muted);">${formatHHMM(s.readingTime)}</span>
    `;
    listEl.appendChild(row);
  }
}

function updateFilterButtons() {
  document.querySelectorAll("#seriesFilterGroup .strip-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.series === activeSeriesFilter);
  });
  document.querySelectorAll("#statusFilterGroup .strip-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.status === activeStatusFilter);
  });
}

function openSettingsModal() {
  if (!stateData) return;
  const modal = document.getElementById("settingsModal");
  const cfg = stateData.config || { hoshiReaderDir: null, shelves: [] };

  document.getElementById("cfgHoshiDirInput").value = cfg.hoshiReaderDir || "";
  document.getElementById("cfgDiscoveredHint").textContent =
    `現在の参照先：${stateData.stateDir}`;

  const activeShelfSet = new Set((cfg.shelves || []).map((s) => s.shelf));
  const allShelves = Array.from(
    new Set([
      ...(stateData.availableShelves || []),
      ...(cfg.shelves || []).map((s) => s.shelf),
    ])
  );

  const listWrap = document.getElementById("cfgShelvesList");
  listWrap.innerHTML = "";

  for (const shelfName of allShelves) {
    const checked = activeShelfSet.has(shelfName);
    const label = document.createElement("label");
    label.className = `shelf-check-item${checked ? " checked" : ""}`;
    label.innerHTML = `
      <input type="checkbox" value="${shelfName}" ${checked ? "checked" : ""} />
      <span>${shelfName}</span>
    `;
    const cb = label.querySelector("input");
    cb.onchange = () => label.classList.toggle("checked", cb.checked);
    listWrap.appendChild(label);
  }

  modal.classList.add("open");
}

async function saveSettingsFromModal() {
  const dirVal = document.getElementById("cfgHoshiDirInput").value.trim();
  const checkedBoxes = Array.from(
    document.querySelectorAll("#cfgShelvesList input[type='checkbox']:checked")
  );

  if (checkedBoxes.length === 0) {
    alert("本棚は1つ以上選択してください。");
    return;
  }

  const existingMap = new Map(
    ((stateData && stateData.config && stateData.config.shelves) || []).map((s) => [s.shelf, s])
  );

  const shelves = checkedBoxes.map((cb, idx) => {
    const shelfKey = cb.value;
    if (existingMap.has(shelfKey)) {
      return existingMap.get(shelfKey);
    }
    if (DEFAULT_SHELF_PRESETS[shelfKey]) {
      return { shelf: shelfKey, ...DEFAULT_SHELF_PRESETS[shelfKey] };
    }
    return {
      shelf: shelfKey,
      slug: `shelf_${idx + 1}`,
      name: shelfKey,
      categoryLabel: shelfKey,
      filterLabel: shelfKey,
    };
  });

  const payload = {
    hoshiReaderDir: dirVal === "" ? null : dirVal,
    shelves,
    deadlineGoal: (stateData && stateData.config && stateData.config.deadlineGoal) || null,
  };

  try {
    await window.__TAURI__.core.invoke("save_config", { payload });
    document.getElementById("settingsModal").classList.remove("open");
    await fetchData();
  } catch (e) {
    console.error("Failed to save config:", e);
  }
}

function renderAll() {
  if (!stateData) return;
  buildDailyDetailsMap();
  const pace = computePaceStats();
  renderSidebarAndStatus();
  renderOverview(pace);
  renderDeadlineGoal(pace);
  renderSeriesTable(pace);
  renderMilestone(pace);
  renderHeatmap();
  renderCharts();
  renderSeriesFilterStrip();
  renderBookshelf();
  renderBookInspector();
}

async function fetchData() {
  const btn = document.getElementById("refreshBtn");
  if (!btn || !window.__TAURI__ || !window.__TAURI__.core) return;
  btn.textContent = "読込中...";
  try {
    const incoming = await window.__TAURI__.core.invoke("get_rezero_data");
    const weekdayInput = document.getElementById("goalWeekdayBaseInput");
    const editingWeekday =
      weekdayInput && (document.activeElement === weekdayInput || weekdayBaseSaveTimer !== null);
    if (editingWeekday && incoming && incoming.config && incoming.config.deadlineGoal) {
      incoming.config.deadlineGoal.paceMode = uiGoalPaceMode;
      incoming.config.deadlineGoal.weekdayBaseTarget = uiGoalWeekdayBaseTarget;
    }
    stateData = incoming;
    if (stateData.checklist) {
      milestoneName = stateData.checklist.name || DEFAULT_MILESTONE_NAME;
      document.getElementById("milestoneNameInput").value = milestoneName;
      milestoneStems = new Set(stateData.checklist.stems || []);
    }
    renderAll();
  } catch (e) {
    console.error("Error loading data:", e);
  } finally {
    btn.textContent = "再読込";
  }
}

const GoalSchedule = {
  DEFAULT_WEEKDAY_BASE_TARGET,
  parseDateKeyToUtcDayNum,
  utcDayNumToDateKey,
  addDaysToDateKey,
  dayNumToDow,
  isWeekendDateKey,
  countCalendarDays,
  computeSplitPaceTargets,
  getQuotaForDate,
  sumLockedQuotaBeforeDate,
  buildLockedDeadlineGoal,
  evaluateDeadlineGoal,
  formatLockedBaselineSummary,
};

if (typeof globalThis !== "undefined") {
  globalThis.GoalSchedule = GoalSchedule;
}
if (typeof module !== "undefined" && module.exports) {
  module.exports = GoalSchedule;
}

if (typeof document !== "undefined") {
document.addEventListener("DOMContentLoaded", () => {
  if (!document.getElementById("sidebarNav")) return;

  // Window Controls (Frameless Titlebar)
  if (window.__TAURI__ && window.__TAURI__.window) {
    const appWindow = window.__TAURI__.window.getCurrentWindow();
    document.getElementById("winMinBtn").onclick = () => appWindow.minimize();
    document.getElementById("winMaxBtn").onclick = () => appWindow.toggleMaximize();
    document.getElementById("winCloseBtn").onclick = () => appWindow.close();
  }

  // Sidebar View Navigation
  document.querySelectorAll("#sidebarNav .nav-item").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });

  // Pace Window Selector
  document.getElementById("paceWindow").addEventListener("change", (e) => {
    selectedPaceWindow = e.target.value;
    renderAll();
  });

  // Target Finish Due Date & Schedule Mode Controls
  document.getElementById("goalDueDateInput").addEventListener("change", (e) => {
    if (e.target.value) {
      setDeadlineGoal(e.target.value);
    } else {
      clearDeadlineGoal();
    }
  });
  document.getElementById("resetGoalBaselineBtn").addEventListener("click", () => {
    const val = document.getElementById("goalDueDateInput").value;
    if (val) setDeadlineGoal(val);
  });
  document.getElementById("clearGoalBtn").addEventListener("click", clearDeadlineGoal);

  document.querySelectorAll("#goalPaceModeToggle .goal-mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => setGoalPaceMode(btn.dataset.mode));
  });
  const weekdayBaseInput = document.getElementById("goalWeekdayBaseInput");
  if (weekdayBaseInput) {
    weekdayBaseInput.addEventListener("input", (e) => {
      handleGoalWeekdayBaseChange(e.target.value, { commit: false });
    });
    weekdayBaseInput.addEventListener("change", (e) => {
      handleGoalWeekdayBaseChange(e.target.value, { commit: true });
    });
    weekdayBaseInput.addEventListener("blur", (e) => {
      handleGoalWeekdayBaseChange(e.target.value, { commit: true });
    });
  }

  // Reload & Settings Modal
  document.getElementById("refreshBtn").addEventListener("click", fetchData);
  document.getElementById("openSettingsBtn").addEventListener("click", openSettingsModal);
  document.getElementById("closeSettingsBtn").addEventListener("click", () => {
    document.getElementById("settingsModal").classList.remove("open");
  });
  document.getElementById("cancelSettingsBtn").addEventListener("click", () => {
    document.getElementById("settingsModal").classList.remove("open");
  });
  document.getElementById("saveSettingsBtn").addEventListener("click", saveSettingsFromModal);

  // Target Milestone Name Input
  document.getElementById("milestoneNameInput").addEventListener("change", (e) => {
    milestoneName = e.target.value.trim() || DEFAULT_MILESTONE_NAME;
    saveChecklist();
  });

  // Library Status Filter Strip
  document.querySelectorAll("#statusFilterGroup .strip-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeStatusFilter = btn.dataset.status;
      updateFilterButtons();
      renderBookshelf();
    });
  });

  // Library Live Search
  document.getElementById("bookSearchInput").addEventListener("input", (e) => {
    bookSearchQuery = e.target.value;
    renderBookshelf();
  });

  // Keyboard Shortcuts
  window.addEventListener("keydown", (e) => {
    const tag = (document.activeElement && document.activeElement.tagName) || "";
    const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
      e.preventDefault();
      switchView("library");
      document.getElementById("bookSearchInput").focus();
      return;
    }

    if (e.key === "F5" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "r")) {
      e.preventDefault();
      fetchData();
      return;
    }

    if (e.key === "Escape") {
      document.getElementById("settingsModal").classList.remove("open");
      return;
    }

    if (!inInput && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === "1") switchView("dashboard");
      else if (e.key === "2") switchView("checklist");
      else if (e.key === "3") switchView("analytics");
      else if (e.key === "4") switchView("library");
    }
  });

  window.addEventListener("resize", () => {
    if (stateData && activeView === "analytics") renderCharts();
  });

  if (window.__TAURI__ && window.__TAURI__.event) {
    window.__TAURI__.event.listen("state-updated", () => {
      if (!isDraggingChecklist) fetchData();
    });
  }

  initChecklistDragAndDrop();
  fetchData();
});
}
