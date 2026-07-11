/* 英語学習管理アプリ */
"use strict";

/* ---------- 定数 ---------- */
const STORAGE_KEY = "studyAppData";
const TIMER_KEY = "studyAppTimer";
const REVIEW_INTERVALS = [1, 3, 7, 14, 30]; // 日
const DEFAULT_FOLDER_ID = "18E1b_dYozKJtWB34WTU5zmipAhjHmqu-";

const DEFAULT_CATEGORIES = [
  { id: "c1", name: "音声知覚", color: "#2563eb" },
  { id: "c2", name: "意味理解", color: "#16a34a" },
  { id: "c3", name: "知識DB", color: "#9333ea" },
  { id: "c4", name: "文章化", color: "#ea580c" },
  { id: "c5", name: "概念化・実践力", color: "#db2777" },
];

/* ---------- 状態 ---------- */
let data = loadData();

function defaultData() {
  return {
    version: 1,
    categories: JSON.parse(JSON.stringify(DEFAULT_CATEGORIES)),
    sessions: [],   // {id, categoryId, date:"YYYY-MM-DD", minutes, memo, createdAt}
    tasks: [],      // {id, title, categoryId, due, done, createdAt, completedAt}
    reviews: [],    // {id, title, categoryId, learnedDate, stage, nextDate, finished}
    routines: [],   // {id, title, categoryIds:[], minutes, timeOfDay:"morning"|"evening"|"anytime", createdAt}
    routineLog: {}, // {"YYYY-MM-DD": {routineId: sessionId}}
    goal: { weeklyMinutes: 0 },
    settings: { driveClientId: "", driveFolderId: DEFAULT_FOLDER_ID },
  };
}

function loadData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultData();
    const d = JSON.parse(raw);
    return Object.assign(defaultData(), d, {
      goal: Object.assign({ weeklyMinutes: 0 }, d.goal),
      settings: Object.assign({ driveClientId: "", driveFolderId: DEFAULT_FOLDER_ID }, d.settings),
    });
  } catch (e) {
    console.error("データ読込エラー", e);
    return defaultData();
  }
}

function saveData() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

/* ---------- ユーティリティ ---------- */
const $ = (id) => document.getElementById(id);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function fmtDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
}
const todayStr = () => fmtDate(new Date());

function addDays(dateStr, n) {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + n);
  return fmtDate(d);
}

function jpDate(dateStr) {
  const d = new Date(dateStr + "T00:00:00");
  const w = ["日", "月", "火", "水", "木", "金", "土"][d.getDay()];
  return `${d.getMonth() + 1}/${d.getDate()}(${w})`;
}

function minutesLabel(min) {
  if (min >= 60) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return m ? `${h}時間${m}分` : `${h}時間`;
  }
  return `${min}分`;
}

function catById(id) {
  return data.categories.find((c) => c.id === id) || { name: "（削除済み）", color: "#94a3b8" };
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

let toastTimer = null;
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("hidden"), 2500);
}

/* 週の開始日（月曜）を返す */
function weekStart(dateStr) {
  const d = new Date(dateStr + "T00:00:00");
  const day = (d.getDay() + 6) % 7; // 月=0
  d.setDate(d.getDate() - day);
  return fmtDate(d);
}

/* ---------- タブ切替 ---------- */
const TAB_TITLES = { home: "ホーム", log: "記録", tasks: "タスク", charts: "グラフ", settings: "設定" };

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

function switchTab(tab) {
  document.querySelectorAll(".tab-page").forEach((p) => p.classList.add("hidden"));
  $(`tab-${tab}`).classList.remove("hidden");
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  $("header-title").textContent = TAB_TITLES[tab];
  renderAll();
  window.scrollTo(0, 0);
}

/* ---------- 分野セレクト ---------- */
function fillCategorySelect(sel, selectedId) {
  sel.innerHTML = data.categories
    .map((c) => `<option value="${c.id}" ${c.id === selectedId ? "selected" : ""}>${escapeHtml(c.name)}</option>`)
    .join("");
}

/* ---------- タイマー ---------- */
let timerInterval = null;

function getTimerState() {
  try {
    return JSON.parse(localStorage.getItem(TIMER_KEY));
  } catch { return null; }
}

function renderTimer() {
  const st = getTimerState();
  if (st && st.startedAt) {
    $("timer-idle").classList.add("hidden");
    $("timer-running").classList.remove("hidden");
    $("timer-cat-label").textContent = catById(st.categoryId).name;
    updateTimerDisplay();
    if (!timerInterval) timerInterval = setInterval(updateTimerDisplay, 1000);
  } else {
    $("timer-idle").classList.remove("hidden");
    $("timer-running").classList.add("hidden");
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

function updateTimerDisplay() {
  const st = getTimerState();
  if (!st) return;
  const sec = Math.floor((Date.now() - st.startedAt) / 1000);
  const h = String(Math.floor(sec / 3600)).padStart(2, "0");
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  $("timer-display").textContent = `${h}:${m}:${s}`;
}

$("timer-start").addEventListener("click", () => {
  const categoryId = $("timer-category").value;
  if (!categoryId) { toast("分野を選択してください"); return; }
  localStorage.setItem(TIMER_KEY, JSON.stringify({ categoryId, startedAt: Date.now() }));
  renderTimer();
});

$("timer-stop").addEventListener("click", () => {
  const st = getTimerState();
  if (!st) return;
  const minutes = Math.max(1, Math.round((Date.now() - st.startedAt) / 60000));
  data.sessions.push({
    id: uid(),
    categoryId: st.categoryId,
    date: todayStr(),
    minutes,
    memo: "",
    createdAt: Date.now(),
  });
  saveData();
  localStorage.removeItem(TIMER_KEY);
  renderTimer();
  renderAll();
  toast(`${minutesLabel(minutes)} を記録しました`);
});

$("timer-cancel").addEventListener("click", () => {
  if (!confirm("タイマーを破棄しますか？（記録されません）")) return;
  localStorage.removeItem(TIMER_KEY);
  renderTimer();
});

/* ---------- 手入力記録 ---------- */
$("log-add").addEventListener("click", () => {
  const date = $("log-date").value;
  const minutes = parseInt($("log-minutes").value, 10);
  if (!date) { toast("日付を入力してください"); return; }
  if (!minutes || minutes < 1) { toast("時間（分）を入力してください"); return; }
  data.sessions.push({
    id: uid(),
    categoryId: $("log-category").value,
    date,
    minutes,
    memo: $("log-memo").value.trim(),
    createdAt: Date.now(),
  });
  saveData();
  $("log-minutes").value = "";
  $("log-memo").value = "";
  renderAll();
  toast("記録しました");
});

/* 履歴表示（直近30日分を日付ごとにグループ表示） */
function renderLogHistory() {
  const wrap = $("log-history");
  const byDate = {};
  data.sessions.forEach((s) => { (byDate[s.date] = byDate[s.date] || []).push(s); });
  const dates = Object.keys(byDate).sort().reverse().slice(0, 30);
  if (!dates.length) {
    wrap.innerHTML = '<p class="muted empty-msg">まだ記録がありません</p>';
    return;
  }
  wrap.innerHTML = dates.map((date) => {
    const items = byDate[date];
    const total = items.reduce((a, s) => a + s.minutes, 0);
    const rows = items.map((s) => {
      const c = catById(s.categoryId);
      return `<li data-session="${s.id}">
        <span class="cat-dot" style="background:${c.color}"></span>
        <div class="grow">
          <div class="title">${escapeHtml(c.name)} ・ ${minutesLabel(s.minutes)}</div>
          ${s.memo ? `<div class="sub">${escapeHtml(s.memo)}</div>` : ""}
        </div>
        <button class="icon-btn" data-edit="${s.id}" aria-label="編集">✏️</button>
      </li>`;
    }).join("");
    return `<div class="day-group-head"><span>${jpDate(date)}</span><span>${minutesLabel(total)}</span></div><ul class="list">${rows}</ul>`;
  }).join("");

  wrap.querySelectorAll("[data-edit]").forEach((btn) => {
    btn.addEventListener("click", () => openSessionDialog(btn.dataset.edit));
  });
}

/* 記録編集ダイアログ */
let editingSessionId = null;

function openSessionDialog(id) {
  const s = data.sessions.find((x) => x.id === id);
  if (!s) return;
  editingSessionId = id;
  $("edit-date").value = s.date;
  fillCategorySelect($("edit-category"), s.categoryId);
  $("edit-minutes").value = s.minutes;
  $("edit-memo").value = s.memo || "";
  $("session-dialog").showModal();
}

$("edit-save").addEventListener("click", () => {
  const s = data.sessions.find((x) => x.id === editingSessionId);
  if (!s) return;
  const minutes = parseInt($("edit-minutes").value, 10);
  if (!$("edit-date").value || !minutes || minutes < 1) { toast("入力内容を確認してください"); return; }
  s.date = $("edit-date").value;
  s.categoryId = $("edit-category").value;
  s.minutes = minutes;
  s.memo = $("edit-memo").value.trim();
  saveData();
  $("session-dialog").close();
  renderAll();
  toast("保存しました");
});

$("edit-delete").addEventListener("click", () => {
  if (!confirm("この記録を削除しますか？")) return;
  data.sessions = data.sessions.filter((x) => x.id !== editingSessionId);
  saveData();
  $("session-dialog").close();
  renderAll();
  toast("削除しました");
});

$("edit-cancel").addEventListener("click", () => $("session-dialog").close());

/* ---------- タスク ---------- */
$("task-add").addEventListener("click", () => {
  const title = $("task-title").value.trim();
  if (!title) { toast("内容を入力してください"); return; }
  data.tasks.push({
    id: uid(),
    title,
    categoryId: $("task-category").value,
    due: $("task-due").value || "",
    done: false,
    createdAt: Date.now(),
    completedAt: null,
  });
  saveData();
  $("task-title").value = "";
  $("task-due").value = "";
  renderAll();
  toast("タスクを追加しました");
});

function renderTasks() {
  const open = data.tasks.filter((t) => !t.done)
    .sort((a, b) => (a.due || "9999") < (b.due || "9999") ? -1 : 1);
  const done = data.tasks.filter((t) => t.done)
    .sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0)).slice(0, 30);

  $("task-empty").classList.toggle("hidden", open.length > 0);

  const today = todayStr();
  $("task-open-list").innerHTML = open.map((t) => {
    const c = catById(t.categoryId);
    const overdue = t.due && t.due < today;
    return `<li>
      <input type="checkbox" class="check" data-task="${t.id}">
      <span class="cat-dot" style="background:${c.color}"></span>
      <div class="grow">
        <div class="title">${escapeHtml(t.title)}</div>
        <div class="sub ${overdue ? "overdue" : ""}">${escapeHtml(c.name)}${t.due ? " ・ 期限 " + jpDate(t.due) + (overdue ? "（超過）" : "") : ""}</div>
      </div>
      <button class="icon-btn" data-del-task="${t.id}" aria-label="削除">🗑</button>
    </li>`;
  }).join("");

  $("task-done-list").innerHTML = done.map((t) => `
    <li>
      <input type="checkbox" class="check" checked data-task="${t.id}">
      <div class="grow"><div class="title" style="text-decoration:line-through;color:var(--muted)">${escapeHtml(t.title)}</div></div>
      <button class="icon-btn" data-del-task="${t.id}" aria-label="削除">🗑</button>
    </li>`).join("") || '<li><span class="muted">なし</span></li>';

  document.querySelectorAll("[data-task]").forEach((cb) => {
    cb.addEventListener("change", () => {
      const t = data.tasks.find((x) => x.id === cb.dataset.task);
      if (!t) return;
      t.done = cb.checked;
      t.completedAt = cb.checked ? Date.now() : null;
      saveData();
      renderAll();
    });
  });
  document.querySelectorAll("[data-del-task]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!confirm("このタスクを削除しますか？")) return;
      data.tasks = data.tasks.filter((x) => x.id !== btn.dataset.delTask);
      saveData();
      renderAll();
    });
  });
}

/* ---------- 毎日のルーティン ---------- */
const TIME_OF_DAY = { morning: "☀️ 朝", evening: "🌙 夜", anytime: "🔁 いつでも" };
const TIME_ORDER = { morning: 0, anytime: 1, evening: 2 };
let editingRoutineId = null;

function todayRoutineLog() {
  if (!data.routineLog[todayStr()]) data.routineLog[todayStr()] = {};
  return data.routineLog[todayStr()];
}

/* 60日より前のログは削除 */
function pruneRoutineLog() {
  const limit = addDays(todayStr(), -60);
  Object.keys(data.routineLog).forEach((d) => { if (d < limit) delete data.routineLog[d]; });
}

function routineCats(r) {
  const cats = r.categoryIds.map((id) => data.categories.find((c) => c.id === id)).filter(Boolean);
  return cats.length ? cats : [data.categories[0]];
}

function renderRoutines() {
  const log = data.routineLog[todayStr()] || {};
  const routines = [...data.routines].sort(
    (a, b) => (TIME_ORDER[a.timeOfDay] - TIME_ORDER[b.timeOfDay]) || (a.createdAt - b.createdAt)
  );
  $("routine-empty").classList.toggle("hidden", routines.length > 0);
  const doneCount = routines.filter((r) => log[r.id]).length;
  $("routine-progress").textContent = routines.length ? `${doneCount}/${routines.length} 完了` : "";

  $("routine-list").innerHTML = routines.map((r) => {
    const cats = routineCats(r);
    const done = !!log[r.id];
    return `<li class="${done ? "routine-done" : ""}">
      <input type="checkbox" class="check" data-routine="${r.id}" ${done ? "checked" : ""}>
      <span class="cat-dot" style="background:${cats[0].color}"></span>
      <div class="grow">
        <div class="title">${escapeHtml(r.title)}</div>
        <div class="sub">${TIME_OF_DAY[r.timeOfDay] || ""} ・ ${minutesLabel(r.minutes)} ・ ${cats.map((c) => escapeHtml(c.name)).join(" / ")}</div>
      </div>
      <button class="icon-btn" data-routine-edit="${r.id}" aria-label="編集">✏️</button>
      <button class="icon-btn" data-routine-del="${r.id}" aria-label="削除">🗑</button>
    </li>`;
  }).join("");

  document.querySelectorAll("[data-routine]").forEach((cb) => {
    cb.addEventListener("change", () => {
      const r = data.routines.find((x) => x.id === cb.dataset.routine);
      if (!r) return;
      if (cb.checked) {
        const cats = routineCats(r);
        if (cats.length > 1) {
          cb.checked = false; // 選択ダイアログの結果を待つ
          openRoutinePick(r, cats);
        } else {
          completeRoutine(r, cats[0].id);
        }
      } else {
        uncompleteRoutine(r);
      }
    });
  });
  document.querySelectorAll("[data-routine-edit]").forEach((btn) => {
    btn.addEventListener("click", () => openRoutineDialog(btn.dataset.routineEdit));
  });
  document.querySelectorAll("[data-routine-del]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const r = data.routines.find((x) => x.id === btn.dataset.routineDel);
      if (!r || !confirm(`ルーティン「${r.title}」を削除しますか？\n（過去の学習記録は残ります）`)) return;
      data.routines = data.routines.filter((x) => x.id !== r.id);
      saveData();
      renderAll();
    });
  });
}

function completeRoutine(routine, categoryId) {
  const session = {
    id: uid(),
    categoryId,
    date: todayStr(),
    minutes: routine.minutes,
    memo: routine.title,
    createdAt: Date.now(),
  };
  data.sessions.push(session);
  todayRoutineLog()[routine.id] = session.id;
  saveData();
  renderAll();
  toast(`${routine.title}（${minutesLabel(routine.minutes)}）を記録しました`);
}

function uncompleteRoutine(routine) {
  const log = todayRoutineLog();
  const sessionId = log[routine.id];
  data.sessions = data.sessions.filter((s) => s.id !== sessionId);
  delete log[routine.id];
  saveData();
  renderAll();
  toast("チェックを取り消しました");
}

/* 分野が複数あるルーティンの完了時: どの分野をやったか選ぶ */
function openRoutinePick(routine, cats) {
  $("routine-pick-options").innerHTML = cats.map((c) =>
    `<button class="btn" data-pick="${c.id}"><span class="cat-dot" style="background:${c.color};display:inline-block;margin-right:8px"></span>${escapeHtml(c.name)}</button>`
  ).join("");
  $("routine-pick-options").querySelectorAll("[data-pick]").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("routine-pick-dialog").close();
      completeRoutine(routine, btn.dataset.pick);
    });
  });
  $("routine-pick-dialog").showModal();
}

$("routine-pick-cancel").addEventListener("click", () => $("routine-pick-dialog").close());

/* 追加・編集ダイアログ */
function openRoutineDialog(routineId) {
  editingRoutineId = routineId || null;
  const r = data.routines.find((x) => x.id === routineId);
  $("routine-dialog-title").textContent = r ? "ルーティンを編集" : "ルーティンを追加";
  $("routine-title").value = r ? r.title : "";
  $("routine-minutes").value = r ? r.minutes : "";
  $("routine-time").value = r ? r.timeOfDay : "morning";
  const selected = r ? r.categoryIds : [];
  $("routine-cats").innerHTML = data.categories.map((c) =>
    `<label class="cat-check"><input type="checkbox" value="${c.id}" ${selected.includes(c.id) ? "checked" : ""}>
     <span class="cat-dot" style="background:${c.color}"></span>${escapeHtml(c.name)}</label>`
  ).join("");
  $("routine-dialog").showModal();
}

$("routine-add-btn").addEventListener("click", () => openRoutineDialog(null));
$("routine-cancel").addEventListener("click", () => $("routine-dialog").close());

$("routine-save").addEventListener("click", () => {
  const title = $("routine-title").value.trim();
  const minutes = parseInt($("routine-minutes").value, 10);
  const categoryIds = [...$("routine-cats").querySelectorAll("input:checked")].map((i) => i.value);
  if (!title) { toast("内容を入力してください"); return; }
  if (!minutes || minutes < 1) { toast("時間（分）を入力してください"); return; }
  if (!categoryIds.length) { toast("分野を1つ以上選んでください"); return; }
  const existing = data.routines.find((x) => x.id === editingRoutineId);
  if (existing) {
    Object.assign(existing, { title, minutes, categoryIds, timeOfDay: $("routine-time").value });
  } else {
    data.routines.push({
      id: uid(), title, minutes, categoryIds,
      timeOfDay: $("routine-time").value,
      createdAt: Date.now(),
    });
  }
  saveData();
  $("routine-dialog").close();
  renderAll();
  toast(existing ? "保存しました" : "ルーティンを追加しました");
});

/* ---------- 復習リマインド ---------- */
$("review-add-btn").addEventListener("click", () => {
  $("review-title").value = "";
  fillCategorySelect($("review-category"));
  $("review-date").value = todayStr();
  $("review-dialog").showModal();
});

$("review-cancel").addEventListener("click", () => $("review-dialog").close());

$("review-save").addEventListener("click", () => {
  const title = $("review-title").value.trim();
  const learnedDate = $("review-date").value;
  if (!title) { toast("内容を入力してください"); return; }
  if (!learnedDate) { toast("学習日を入力してください"); return; }
  data.reviews.push({
    id: uid(),
    title,
    categoryId: $("review-category").value,
    learnedDate,
    stage: 0,
    nextDate: addDays(learnedDate, REVIEW_INTERVALS[0]),
    finished: false,
  });
  saveData();
  $("review-dialog").close();
  renderAll();
  toast("復習アイテムを追加しました");
});

function renderReviews() {
  const today = todayStr();
  const due = data.reviews.filter((r) => !r.finished && r.nextDate <= today);
  $("review-empty").classList.toggle("hidden", due.length > 0);

  $("review-due-list").innerHTML = due.map((r) => {
    const c = catById(r.categoryId);
    const late = r.nextDate < today;
    return `<li>
      <span class="cat-dot" style="background:${c.color}"></span>
      <div class="grow">
        <div class="title">${escapeHtml(r.title)}</div>
        <div class="sub">${r.stage + 1}回目の復習${late ? `（${jpDate(r.nextDate)}予定）` : ""} ・ ${jpDate(r.learnedDate)}に学習</div>
      </div>
      <button class="btn btn-small" data-review-later="${r.id}">明日</button>
      <button class="btn btn-small btn-primary" data-review-done="${r.id}">完了</button>
    </li>`;
  }).join("");

  const all = data.reviews.filter((r) => !r.finished).sort((a, b) => a.nextDate < b.nextDate ? -1 : 1);
  $("review-all-list").innerHTML = all.map((r) => {
    const c = catById(r.categoryId);
    return `<li>
      <span class="cat-dot" style="background:${c.color}"></span>
      <div class="grow">
        <div class="title">${escapeHtml(r.title)}</div>
        <div class="sub">次回 ${jpDate(r.nextDate)}（${r.stage + 1}回目）</div>
      </div>
      <button class="icon-btn" data-review-del="${r.id}" aria-label="削除">🗑</button>
    </li>`;
  }).join("") || '<li><span class="muted">なし</span></li>';

  document.querySelectorAll("[data-review-done]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const r = data.reviews.find((x) => x.id === btn.dataset.reviewDone);
      if (!r) return;
      r.stage += 1;
      if (r.stage >= REVIEW_INTERVALS.length) {
        r.finished = true;
        toast(`「${r.title}」の復習が完了しました 🎉`);
      } else {
        r.nextDate = addDays(todayStr(), REVIEW_INTERVALS[r.stage]);
        toast(`次回は ${jpDate(r.nextDate)} です`);
      }
      saveData();
      renderAll();
    });
  });
  document.querySelectorAll("[data-review-later]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const r = data.reviews.find((x) => x.id === btn.dataset.reviewLater);
      if (!r) return;
      r.nextDate = addDays(todayStr(), 1);
      saveData();
      renderAll();
      toast("明日に延期しました");
    });
  });
  document.querySelectorAll("[data-review-del]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!confirm("この復習アイテムを削除しますか？")) return;
      data.reviews = data.reviews.filter((x) => x.id !== btn.dataset.reviewDel);
      saveData();
      renderAll();
    });
  });
}

/* ---------- ホーム ---------- */
function renderHome() {
  // 今日の学習
  const today = todayStr();
  const todaySessions = data.sessions.filter((s) => s.date === today);
  const total = todaySessions.reduce((a, s) => a + s.minutes, 0);
  $("today-total").textContent = minutesLabel(total) || "0分";
  $("today-sessions").innerHTML = todaySessions.map((s) => {
    const c = catById(s.categoryId);
    return `<li><span class="cat-dot" style="background:${c.color}"></span>
      <div class="grow"><div class="title">${escapeHtml(c.name)} ・ ${minutesLabel(s.minutes)}</div></div></li>`;
  }).join("");

  // 週間目標
  const ws = weekStart(today);
  const weekTotal = data.sessions
    .filter((s) => s.date >= ws && s.date <= today)
    .reduce((a, s) => a + s.minutes, 0);
  const goal = data.goal.weeklyMinutes;
  $("goal-done").textContent = minutesLabel(weekTotal) || "0分";
  if (goal > 0) {
    const pct = Math.min(100, Math.round((weekTotal / goal) * 100));
    $("goal-progress").style.width = pct + "%";
    $("goal-target").textContent = `目標 ${minutesLabel(goal)}（${pct}%）`;
    $("goal-label").textContent = `${jpDate(ws)}〜`;
  } else {
    $("goal-progress").style.width = "0%";
    $("goal-target").textContent = "目標未設定（設定タブから）";
    $("goal-label").textContent = "";
  }

  // 連続日数
  $("streak-count").textContent = calcStreak();
}

function calcStreak() {
  const days = new Set(data.sessions.map((s) => s.date));
  let streak = 0;
  let d = todayStr();
  if (!days.has(d)) d = addDays(d, -1); // 今日まだ学習していなければ昨日から数える
  while (days.has(d)) { streak += 1; d = addDays(d, -1); }
  return streak;
}

/* ---------- グラフ ---------- */
let chartRange = "day";

document.querySelectorAll("#chart-range .seg-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    chartRange = btn.dataset.range;
    document.querySelectorAll("#chart-range .seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
    renderCharts();
  });
});

function renderCharts() {
  renderBarChart();
  renderHeatmap();
  renderCategoryTotals();
}

function collectBuckets() {
  // 期間ごとの {label, key} 一覧と、keyへの変換関数
  const buckets = [];
  let keyOf;
  if (chartRange === "day") {
    for (let i = 13; i >= 0; i--) {
      const key = addDays(todayStr(), -i);
      buckets.push({ key, label: key.slice(5).replace("-", "/") });
    }
    keyOf = (s) => s.date;
  } else if (chartRange === "week") {
    const thisWeek = weekStart(todayStr());
    for (let i = 11; i >= 0; i--) {
      const key = addDays(thisWeek, -7 * i);
      buckets.push({ key, label: key.slice(5).replace("-", "/") + "〜" });
    }
    keyOf = (s) => weekStart(s.date);
  } else {
    const now = new Date();
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      buckets.push({ key, label: `${d.getMonth() + 1}月` });
    }
    keyOf = (s) => s.date.slice(0, 7);
  }
  return { buckets, keyOf };
}

function renderBarChart() {
  const { buckets, keyOf } = collectBuckets();
  // bucketキー × 分野 の集計
  const sums = {}; // key -> catId -> minutes
  buckets.forEach((b) => (sums[b.key] = {}));
  data.sessions.forEach((s) => {
    const k = keyOf(s);
    if (sums[k]) sums[k][s.categoryId] = (sums[k][s.categoryId] || 0) + s.minutes;
  });

  const totals = buckets.map((b) => Object.values(sums[b.key]).reduce((a, v) => a + v, 0));
  const maxV = Math.max(60, ...totals);

  const W = Math.max(560, buckets.length * 44);
  const H = 220, padL = 42, padB = 26, padT = 10;
  const plotW = W - padL - 8, plotH = H - padT - padB;
  const bw = plotW / buckets.length;

  let svg = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg" font-size="11">`;
  // 目盛り（時間単位）
  const stepMin = maxV > 300 ? 120 : 60;
  for (let v = 0; v <= maxV; v += stepMin) {
    const y = padT + plotH - (v / maxV) * plotH;
    svg += `<line x1="${padL}" y1="${y}" x2="${W - 4}" y2="${y}" stroke="var(--border)" stroke-width="1"/>`;
    svg += `<text x="${padL - 6}" y="${y + 4}" text-anchor="end" fill="var(--muted)">${v / 60}h</text>`;
  }
  // 積み上げバー
  buckets.forEach((b, i) => {
    let yTop = padT + plotH;
    data.categories.forEach((c) => {
      const v = sums[b.key][c.id] || 0;
      if (!v) return;
      const h = (v / maxV) * plotH;
      yTop -= h;
      svg += `<rect x="${padL + i * bw + bw * 0.15}" y="${yTop}" width="${bw * 0.7}" height="${h}" fill="${c.color}" rx="2"><title>${escapeHtml(c.name)}: ${minutesLabel(v)}</title></rect>`;
    });
    if (totals[i] > 0) {
      svg += `<text x="${padL + i * bw + bw / 2}" y="${yTop - 4}" text-anchor="middle" fill="var(--muted)" font-size="10">${Math.round(totals[i] / 6) / 10}</text>`;
    }
    svg += `<text x="${padL + i * bw + bw / 2}" y="${H - 8}" text-anchor="middle" fill="var(--muted)" font-size="10">${b.label}</text>`;
  });
  svg += "</svg>";
  $("bar-chart").innerHTML = svg;

  // 凡例
  $("chart-legend").innerHTML = data.categories
    .map((c) => `<span class="legend-item"><span class="cat-dot" style="background:${c.color}"></span>${escapeHtml(c.name)}</span>`)
    .join("");
}

function renderHeatmap() {
  // 直近15週（105日）の学習カレンダー
  const byDate = {};
  data.sessions.forEach((s) => { byDate[s.date] = (byDate[s.date] || 0) + s.minutes; });

  const weeks = 15;
  const cell = 16, gap = 3, padL = 24, padT = 16;
  const W = padL + weeks * (cell + gap) + 4;
  const H = padT + 7 * (cell + gap) + 4;

  // 今週の月曜から遡る
  const thisMonday = weekStart(todayStr());
  let svg = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg" font-size="9">`;
  ["月", "水", "金"].forEach((lbl, i) => {
    svg += `<text x="2" y="${padT + (i * 2) * (cell + gap) + cell - 3}" fill="var(--muted)">${lbl}</text>`;
  });
  let lastMonth = "";
  for (let w = 0; w < weeks; w++) {
    const monday = addDays(thisMonday, -7 * (weeks - 1 - w));
    const month = monday.slice(5, 7);
    if (month !== lastMonth) {
      svg += `<text x="${padL + w * (cell + gap)}" y="10" fill="var(--muted)">${parseInt(month, 10)}月</text>`;
      lastMonth = month;
    }
    for (let dow = 0; dow < 7; dow++) {
      const dateStr = addDays(monday, dow);
      if (dateStr > todayStr()) continue;
      const min = byDate[dateStr] || 0;
      let color = "var(--border)";
      if (min > 0) color = "#bfdbfe";
      if (min >= 30) color = "#60a5fa";
      if (min >= 60) color = "#2563eb";
      if (min >= 120) color = "#1e3a8a";
      const x = padL + w * (cell + gap);
      const y = padT + dow * (cell + gap);
      svg += `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3" fill="${color}"><title>${jpDate(dateStr)}: ${minutesLabel(min) || "0分"}</title></rect>`;
    }
  }
  svg += "</svg>";
  $("calendar-heatmap").innerHTML = svg;
}

function renderCategoryTotals() {
  const sums = {};
  let grand = 0;
  data.sessions.forEach((s) => {
    sums[s.categoryId] = (sums[s.categoryId] || 0) + s.minutes;
    grand += s.minutes;
  });
  if (!grand) {
    $("category-totals").innerHTML = '<p class="muted empty-msg">まだ記録がありません</p>';
    return;
  }
  const rows = data.categories
    .map((c) => ({ c, v: sums[c.id] || 0 }))
    .filter((x) => x.v > 0)
    .sort((a, b) => b.v - a.v);
  $("category-totals").innerHTML = rows.map(({ c, v }) => {
    const pct = Math.round((v / grand) * 100);
    return `<div class="cat-total-row">
      <div class="cat-total-head"><span>${escapeHtml(c.name)}</span><span class="muted">${minutesLabel(v)}（${pct}%）</span></div>
      <div class="progress-outer"><div class="progress-inner" style="width:${pct}%;background:${c.color}"></div></div>
    </div>`;
  }).join("");
}

/* ---------- 設定 ---------- */
$("setting-goal-save").addEventListener("click", () => {
  data.goal.weeklyMinutes = Math.max(0, parseInt($("setting-goal").value, 10) || 0);
  saveData();
  renderAll();
  toast("目標を保存しました");
});

$("cat-add-btn").addEventListener("click", () => {
  const name = prompt("新しい分野の名前");
  if (!name || !name.trim()) return;
  const colors = ["#2563eb", "#16a34a", "#ea580c", "#9333ea", "#0891b2", "#ca8a04", "#db2777", "#64748b", "#dc2626", "#059669"];
  data.categories.push({
    id: uid(),
    name: name.trim(),
    color: colors[data.categories.length % colors.length],
  });
  saveData();
  renderAll();
});

function renderCategories() {
  $("category-list").innerHTML = data.categories.map((c) => `
    <li>
      <input type="color" value="${c.color}" data-cat-color="${c.id}" style="width:28px;height:28px;border:none;background:transparent;padding:0;cursor:pointer">
      <div class="grow"><div class="title">${escapeHtml(c.name)}</div></div>
      <button class="icon-btn" data-cat-rename="${c.id}" aria-label="名前変更">✏️</button>
      <button class="icon-btn" data-cat-del="${c.id}" aria-label="削除">🗑</button>
    </li>`).join("");

  document.querySelectorAll("[data-cat-color]").forEach((inp) => {
    inp.addEventListener("change", () => {
      const c = data.categories.find((x) => x.id === inp.dataset.catColor);
      if (c) { c.color = inp.value; saveData(); renderAll(); }
    });
  });
  document.querySelectorAll("[data-cat-rename]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const c = data.categories.find((x) => x.id === btn.dataset.catRename);
      if (!c) return;
      const name = prompt("分野の名前", c.name);
      if (name && name.trim()) { c.name = name.trim(); saveData(); renderAll(); }
    });
  });
  document.querySelectorAll("[data-cat-del]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const c = data.categories.find((x) => x.id === btn.dataset.catDel);
      if (!c) return;
      const used = data.sessions.some((s) => s.categoryId === c.id);
      if (data.categories.length <= 1) { toast("分野は1つ以上必要です"); return; }
      if (!confirm(`「${c.name}」を削除しますか？${used ? "\n※過去の記録は「削除済み」表示になります" : ""}`)) return;
      data.categories = data.categories.filter((x) => x.id !== c.id);
      saveData();
      renderAll();
    });
  });
}

/* ---------- データの初期化 ---------- */
$("reset-categories").addEventListener("click", () => {
  const names = DEFAULT_CATEGORIES.map((c) => c.name).join("、");
  if (!confirm(`分野一覧を初期設定（${names}）に置き換えます。\n記録・タスク等のデータは残りますが、旧分野との紐付けは「削除済み」表示になります。よろしいですか？`)) return;
  // IDを新規発行し、旧分野の記録が新分野に誤って紐付かないようにする
  data.categories = DEFAULT_CATEGORIES.map((c) => ({ ...c, id: uid() }));
  saveData();
  renderAll();
  toast("分野を初期設定に戻しました");
});

$("reset-all").addEventListener("click", () => {
  if (!confirm("記録・タスク・ルーティンを含むすべてのデータを削除して初期状態に戻します。\n本当によろしいですか？")) return;
  if (!confirm("この操作は取り消せません。実行しますか？")) return;
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(TIMER_KEY);
  data = defaultData();
  saveData();
  renderAll();
  toast("初期化しました");
});

/* ---------- エクスポート / インポート ---------- */
$("export-json").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `study-backup-${todayStr()}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast("エクスポートしました");
});

$("import-json").addEventListener("click", () => $("import-file").click());

$("import-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    importDataFromJson(text);
  } catch (err) {
    toast("読み込みに失敗しました: " + err.message);
  }
  e.target.value = "";
});

function importDataFromJson(text) {
  const d = JSON.parse(text);
  if (!d || !Array.isArray(d.categories) || !Array.isArray(d.sessions)) {
    throw new Error("バックアップファイルの形式が不正です");
  }
  if (!confirm("現在のデータを取り込んだ内容で置き換えます。よろしいですか？")) return;
  data = Object.assign(defaultData(), d);
  saveData();
  renderAll();
  toast("インポートしました");
}

/* ---------- 初期化 ---------- */
function renderSelects() {
  const timerSel = $("timer-category");
  const prevTimer = timerSel.value;
  fillCategorySelect(timerSel, prevTimer);
  fillCategorySelect($("log-category"), $("log-category").value);
  fillCategorySelect($("task-category"), $("task-category").value);
}

function renderSettingsInputs() {
  $("setting-goal").value = data.goal.weeklyMinutes || "";
  $("drive-client-id").value = data.settings.driveClientId || "";
  $("drive-folder-id").value = data.settings.driveFolderId || "";
}

function renderAll() {
  renderSelects();
  renderTimer();
  renderHome();
  renderRoutines();
  renderReviews();
  renderLogHistory();
  renderTasks();
  renderCharts();
  renderCategories();
  renderSettingsInputs();
}

$("log-date").value = todayStr();
pruneRoutineLog();
renderAll();

/* PWA: Service Worker 登録（https/localhostのみ） */
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
