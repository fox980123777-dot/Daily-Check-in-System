// ===== 版本號 =====
// 要跟 index.html 裡的 ?v= 數字一樣；設定頁最下面會顯示，用來確認手機是不是已經更新到新版
const APP_VERSION = 52;

// ===== 現在時間（測試用：可以假裝今天是別天） =====
// 網址後面加 ?today=2026-11-13，整個 App 就會把那天當作「今天」，用來預覽明天、下個月的樣子
// 只改日期，幾點幾分還是真的時間；沒加就是平常的今天
// 程式裡要知道「現在」一律用 now()，不要直接寫 new Date()，這樣測試時只要改這一個地方
const FAKE_TODAY = (function() {
    const value = new URLSearchParams(location.search).get("today");
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return null;
    }
    // 檢查是不是真的有這一天（例如 2026-02-30 就不行）
    const parts = value.split("-").map(Number);
    const date = new Date(parts[0], parts[1] - 1, parts[2]);
    return date.getMonth() === parts[1] - 1 && date.getDate() === parts[2] ? value : null;
})();

function now() {
    const real = new Date();
    if (FAKE_TODAY === null) {
        return real;
    }
    const parts = FAKE_TODAY.split("-").map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2],
        real.getHours(), real.getMinutes(), real.getSeconds(), real.getMilliseconds());
}

// 測試模式：最上面顯示提醒，免得忘記自己在測試
if (FAKE_TODAY !== null) {
    document.addEventListener("DOMContentLoaded", function() {
        const banner = document.createElement("div");
        banner.className = "test-banner";
        banner.textContent = "測試模式：把今天當作 " + FAKE_TODAY + "（打卡、筆記會真的存下來）";
        document.body.prepend(banner);
    });
}

// ===== 第一次使用時的預設習慣 =====
// id：電腦用來分辨習慣的代號；icon：Lucide 圖示的名字（https://lucide.dev/icons）
// 短期目標也放在同一個清單裡，只是多了 type: "goal"、start（開始日期）、end（結束日期）
const DEFAULT_HABITS = [
    { id: "read",   name: "閱讀 30 分鐘",     note: "每日學習",     icon: "book-open" },
    { id: "sport",  name: "運動 20 分鐘",     note: "保持健康",     icon: "dumbbell" },
    { id: "eng",    name: "學習英文",         note: "每天 10 個單字", icon: "languages" },
    { id: "water",  name: "喝水 2000 ml",     note: "健康生活",     icon: "droplet" },
    { id: "sleep",  name: "晚上 11 點前睡覺", note: "規律作息",     icon: "moon" }
];

// 舊版圖示名字 → Lucide 的名字（已經存在手機裡的舊資料才能顯示正確圖示）
const OLD_ICON_NAMES = { book: "book-open", language: "languages", drop: "droplet" };

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

// ===== 讀取、儲存資料 =====
// habits：習慣 + 短期目標清單（陣列）
// records：每天完成了哪些項目，例如 { "2026-11-08": ["read", "sport"] }
// 刪除的項目不會真的丟掉，只是加上 deleted: "刪除的日期"，日曆和紀錄才查得到它的名字
// loadAllHabits：全部（含已刪除）；loadHabits：只有還在用的
function loadAllHabits() {
    const saved = localStorage.getItem("habits");
    if (saved === null) {
        return DEFAULT_HABITS;
    }
    return JSON.parse(saved);
}

function loadHabits() {
    return loadAllHabits().filter(function(h) { return !h.deleted; });
}

// 存檔時把已刪除的項目補回去，不然會被沒有它們的清單蓋掉
function saveHabits(habits) {
    const deleted = loadAllHabits().filter(function(h) {
        return h.deleted && !habits.some(function(x) { return x.id === h.id; });
    });
    localStorage.setItem("habits", JSON.stringify(habits.concat(deleted)));
    uploadToCloud();
}

// 已經不在清單裡的項目要顯示的圖示、名字和說明
function goneItemText(id) {
    if (id === "old-checkin") {
        return { name: "有打卡", note: "舊版紀錄", icon: "circle-check" };
    }
    const item = loadAllHabits().find(function(h) { return h.id === id; });
    if (item) {
        return { name: item.name, note: "已刪除", icon: item.icon };
    }
    return { name: "已刪除的項目", note: "以前刪的，沒有留下名字", icon: "circle-check" };
}

function loadRecords() {
    const saved = localStorage.getItem("records");
    if (saved === null) {
        return {};
    }
    return JSON.parse(saved);
}

function saveRecords(records) {
    localStorage.setItem("records", JSON.stringify(records));
    uploadToCloud();
}

// ===== 每日筆記 =====
// notes：某一天、某個項目寫的筆記，例如今天背了哪五個單字
// 格式：{ "2026-11-12": { "h123": "apple, banana…" } }
// 跟 records 分開存，打卡、日曆、統計、推播都不受影響
function loadNotes() {
    const saved = localStorage.getItem("notes");
    if (saved === null) {
        return {};
    }
    return JSON.parse(saved);
}

function saveNotes(notes) {
    localStorage.setItem("notes", JSON.stringify(notes));
    uploadToCloud();
}

// 拿某一天某個項目的筆記，沒寫過就是空字串
function getNote(key, id) {
    const day = loadNotes()[key];
    return (day && day[id]) || "";
}

// 存某一天某個項目的筆記；清成空白就把它刪掉
function setNote(key, id, text) {
    const notes = loadNotes();
    const day = notes[key] || {};
    if (text === "") {
        delete day[id];
    } else {
        day[id] = text;
    }
    if (Object.keys(day).length === 0) {
        delete notes[key]; // 那天一則筆記都沒有，就把這天拿掉
    } else {
        notes[key] = day;
    }
    saveNotes(notes);
}

// 在項目名稱和小字下面加上整段筆記（日曆、打卡紀錄用）
function addMemo(textBox, memo) {
    if (!memo) {
        return;
    }
    const memoEl = document.createElement("span");
    memoEl.className = "habit-memo";
    memoEl.textContent = memo;
    textBox.appendChild(memoEl);
}

// 做出筆記按鈕：按下去可以寫 / 改 dayKey 那天的筆記；那天寫過的話是主題色
function makeNoteButton(item, dayKey) {
    const btn = document.createElement("button");
    btn.className = "note-btn" + (getNote(dayKey, item.id) !== "" ? " has-note" : "");
    btn.setAttribute("aria-label", "寫筆記");
    btn.appendChild(makeIcon("notebook-pen"));
    btn.addEventListener("click", function() {
        openNoteDialog(item, dayKey);
    });
    return btn;
}

// 查出某個代號的項目（含已刪除的）；舊版紀錄、查不到的就是 undefined
function findAnyItem(id) {
    return loadAllHabits().find(function(h) { return h.id === id; });
}

// 某一天有寫筆記、但上面列表還沒出現的項目（例如沒打勾但有寫筆記、待辦事項）
// shownIds：已經列出來的項目代號
function appendNoteOnlyRows(list, dayKey, shownIds) {
    const dayNotes = loadNotes()[dayKey] || {};
    Object.keys(dayNotes).forEach(function(id) {
        if (shownIds.includes(id)) {
            return;
        }
        const item = loadAllHabits().find(function(h) { return h.id === id; });
        const info = item
            ? { name: item.name, note: item.deleted ? "已刪除" : "沒有打勾", icon: item.icon }
            : goneItemText(id);
        const row = document.createElement("li");
        row.className = "setting-row";
        row.appendChild(item ? makeItemIcon(item) : makeIcon(info.icon));
        const text = makeHabitText(info.name, info.note);
        addMemo(text, dayNotes[id]);
        row.appendChild(text);
        if (item) {
            row.appendChild(makeNoteButton(item, dayKey));
        }
        list.appendChild(row);
    });
}

// 有登入的話，順便把資料傳到雲端（cloudSave 是 firebase.js 提供的，沒登入時不存在）
function uploadToCloud() {
    if (window.cloudSave) {
        window.cloudSave();
    }
}

// ===== 日期小工具 =====

// 把日期轉成 "2026-11-08" 這種文字，方便存起來和比較
function toDateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0"); // 月份從 0 開始，所以要 +1
    const day = String(date.getDate()).padStart(2, "0");
    return year + "-" + month + "-" + day;
}

// 反過來：把 "2026-11-08" 變回日期（時間是當天 00:00）
function fromDateKey(key) {
    const parts = key.split("-");
    return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
}

// 兩個日期相差幾天
function daysBetween(a, b) {
    return Math.round((b - a) / (24 * 60 * 60 * 1000));
}

// 「11 月 8 日，星期日」
function formatDate(date) {
    return (date.getMonth() + 1) + " 月 " + date.getDate() + " 日，星期" + WEEKDAYS[date.getDay()];
}

// 某一天有沒有打卡成功：那天要做的項目「至少完成一項」就算
function hasCheckin(records, date) {
    const key = toDateKey(date);
    const doneIds = records[key] || [];

    // 舊版（第 4 階段）的紀錄只知道「有打卡」，照樣算成功，連續天數才不會斷掉
    if (doneIds.includes("old-checkin")) {
        return true;
    }

    // 那天需要做、而且算入連續打卡的項目（習慣 + 期間內的短期目標）
    const items = loadHabits().filter(function(h) { return isActiveOn(h, key) && countsForStreak(h); });
    if (items.length === 0) {
        return false;
    }
    // some：只要有一個符合就是 true
    return items.some(function(h) { return doneIds.includes(h.id); });
}

// 這個項目要不要算進「連續打卡」（設定裡關掉的話是 inStreak: false；舊資料沒有這個欄位 = 要算）
function countsForStreak(item) {
    return item.inStreak !== false;
}

// ===== 冷凍庫 =====
// 冷凍：暫時不做的項目，不顯示在今日頁、設定的分類清單，冷凍期間也不算進打卡、連續天數和統計
// frozen：送進冷凍庫的那一天（還在冷凍中才有）
// frozenRanges：以前冷凍過的期間 [{ from, to }]（解凍時記下來，那幾天才不會變成「沒做」害連續打卡斷掉）
function isFrozen(item) {
    return Boolean(item.frozen);
}

function isFrozenOn(item, key) {
    if (item.frozen && key >= item.frozen) {
        return true;
    }
    return (item.frozenRanges || []).some(function(r) { return key >= r.from && key <= r.to; });
}

// 解凍：把這次冷凍的期間（冷凍那天 ~ 昨天）記進 frozenRanges；今天冷凍今天解凍就不用記
function unfreeze(item) {
    if (!item.frozen) {
        return;
    }
    const yesterday = now();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayKey = toDateKey(yesterday);
    if (item.frozen <= yesterdayKey) {
        item.frozenRanges = (item.frozenRanges || []).concat([{ from: item.frozen, to: yesterdayKey }]);
    }
    delete item.frozen;
}

// 那一天有沒有需要做、而且算入連續打卡的項目
function hasItemsOn(date) {
    const key = toDateKey(date);
    return loadHabits().some(function(h) { return isActiveOn(h, key) && countsForStreak(h); });
}

// 計算連續打卡天數
function countStreak(records) {
    const day = now();

    // 今天還沒打卡的話，從昨天開始往回算（今天還有機會打，連續紀錄不算斷）
    if (!hasCheckin(records, day)) {
        day.setDate(day.getDate() - 1);
    }

    // 那天完全沒有要做的項目（例如習慣只選了一、三，今天是二）→ 跳過，不算斷
    // 連續空白超過 7 天就停（再往前就是還沒開始用的日子了）
    let count = 0;
    let emptyRun = 0;
    while (emptyRun <= 7) {
        if (hasCheckin(records, day)) {
            count = count + 1;
            emptyRun = 0;
        } else if (hasItemsOn(day)) {
            break; // 有要做的項目卻一項都沒完成，連續就斷了
        } else {
            emptyRun = emptyRun + 1;
        }
        day.setDate(day.getDate() - 1);
    }
    return count;
}

// ===== 短期目標 =====

function isGoal(item) {
    return item.type === "goal";
}

// 已經完成（結束日期過了）的短期目標：會自動收進設定的「收藏庫」，今日頁和設定的短期進度就不再顯示
// 把結束日期改到今天以後，就會回到短期進度
function isGoalEnded(item) {
    return isGoal(item) && item.end < toDateKey(now());
}

// 長期習慣和短期目標都可以只在每週某幾天做：days 是星期的數字（0 = 日、1 = 一 … 6 = 六）
// 舊資料沒有 days，就當作每天都要做
function isGoalDay(goal, key) {
    return !goal.days || goal.days.includes(fromDateKey(key).getDay());
}

// 「每週一、三、五」；每天都要做的話回傳空字串（不用特別顯示）
function goalDaysText(goal) {
    if (!goal.days || goal.days.length === 7) {
        return "";
    }
    return "每週" + goal.days.map(function(d) { return WEEKDAYS[d]; }).join("、");
}

// ===== 待辦事項 =====
// 跟短期目標一樣有開始日期、期限（start、end）和進度條
// 不一樣的地方：打勾後記在 item.done（那天的日期），到了隔天就從今日頁消失
// 待辦事項不算進「今日完成進度」、打卡成功和統計
function isTodo(item) {
    return item.type === "todo";
}

// 每天都要做的長期習慣（不是短期目標、也不是待辦事項）
function isDailyHabit(item) {
    return !isGoal(item) && !isTodo(item);
}

// 今日頁要不要顯示：還沒完成，或是今天才完成的（今天還可以取消打勾）
function isTodoVisible(todo) {
    return !todo.done || todo.done === toDateKey(now());
}

// 算出待辦事項的時間進度，格式跟 goalInfo 一樣
function todoInfo(todo) {
    const info = goalInfo(todo);
    const today = fromDateKey(toDateKey(now()));
    const late = daysBetween(fromDateKey(todo.end), today); // 超過期限幾天

    if (late > 0) {
        // 過了期限還是可以打勾，只是提醒已經超過
        return { active: true, percent: 100, text: "已超過期限 " + late + " 天" };
    }
    if (info.active) {
        info.text = info.text.replace("今天是最後一天！", "今天是期限！");
    }
    return info;
}

// 某一天完成的待辦事項（日曆、打卡紀錄用）
function todosDoneOn(dayKey) {
    return loadHabits().filter(function(h) { return isTodo(h) && h.done === dayKey; });
}

// 日曆、打卡紀錄裡「完成的待辦事項」那一列
function makeDoneTodoRow(todo, dayKey, memo) {
    const row = document.createElement("li");
    row.className = "setting-row";
    row.appendChild(makeItemIcon(todo));
    const text = makeHabitText(todo.name, "待辦事項 · 已完成");
    addMemo(text, memo);
    row.appendChild(text);
    row.appendChild(makeNoteButton(todo, dayKey));
    row.appendChild(makeIcon("circle-check"));
    return row;
}

// 待辦事項打勾 / 取消
function toggleTodo(id) {
    const habits = loadHabits();
    const todo = habits.find(function(h) { return h.id === id; });
    const today = toDateKey(now());

    if (todo.done === today) {
        delete todo.done; // 今天按錯了，可以反悔
    } else {
        todo.done = today;
    }

    saveHabits(habits);
    render();
}

// 算出短期目標的時間進度
// 回傳：active（今天在期間內嗎）、percent（進度條要多長）、text（顯示的文字）
function goalInfo(goal) {
    const today = fromDateKey(toDateKey(now()));
    const start = fromDateKey(goal.start);
    const end = fromDateKey(goal.end);
    const total = daysBetween(start, end) + 1; // 頭尾都算，所以 +1
    const dayNumber = daysBetween(start, today) + 1; // 今天是第幾天

    if (dayNumber < 1) {
        return { active: false, percent: 0, text: "還有 " + (1 - dayNumber) + " 天開始 · 共 " + total + " 天" };
    }
    if (dayNumber > total) {
        return { active: false, percent: 100, text: "已結束 · 共 " + total + " 天" };
    }

    const left = total - dayNumber;
    let text = "第 " + dayNumber + " / " + total + " 天 · ";
    text = text + (left === 0 ? "今天是最後一天！" : "剩 " + left + " 天");

    // 有選每週幾的話，前面加上「每週一、三」；今天不是要做的日子 → 休息，不能打卡
    const daysText = goalDaysText(goal);
    if (daysText !== "") {
        text = daysText + " · " + text;
    }
    if (!isGoalDay(goal, toDateKey(now()))) {
        return { active: false, percent: dayNumber / total * 100, text: "今天休息 · " + text };
    }
    return { active: true, percent: dayNumber / total * 100, text: text };
}

// 舊版（第 4 階段）只存「哪幾天有打卡」，把它搬到新的格式，連續天數才不會歸零
function migrateOldData() {
    const old = localStorage.getItem("checkins");
    if (old === null) {
        return;
    }
    const records = loadRecords();
    JSON.parse(old).forEach(function(date) {
        if (records[date] === undefined) {
            records[date] = ["old-checkin"];
        }
    });
    saveRecords(records);
    localStorage.removeItem("checkins");
    localStorage.removeItem("lastCheckinTime");
    localStorage.removeItem("checkedIn");
}

// 以前刪除項目會把它整個丟掉，打卡紀錄裡只剩一個查不到名字的代號（日曆顯示「已刪除的項目」）
// 現在刪除會保留項目（加上 deleted），不會再產生這種代號；這裡把以前留下來的清掉
// App 打開時、從雲端收到資料時都會跑一次
function removeUnknownRecords() {
    if (localStorage.getItem("habits") === null) {
        return; // 還沒有自己的清單（用的是預設習慣），先不要動紀錄
    }
    const ids = loadAllHabits().map(function(h) { return h.id; });
    const records = loadRecords();
    let changed = false;
    Object.keys(records).forEach(function(key) {
        const kept = records[key].filter(function(id) {
            return id === "old-checkin" || ids.includes(id);
        });
        if (kept.length !== records[key].length) {
            changed = true;
            if (kept.length === 0) {
                delete records[key]; // 那天一個都不剩，就把這天拿掉
            } else {
                records[key] = kept;
            }
        }
    });
    if (changed) {
        saveRecords(records);
    }
}

// ===== 做出畫面上的小零件 =====

// 做出一個小圖示，例如 makeIcon("book-open")
// 先放一個 <i data-lucide="...">，等 render() 最後呼叫 lucide.createIcons() 才會變成真的圖示
function makeIcon(name) {
    const icon = document.createElement("i");
    icon.setAttribute("data-lucide", OLD_ICON_NAMES[name] || name);
    return icon;
}

// 項目的圖示：有自己的圖片就用圖片，沒有（或這台裝置找不到那張圖）就用選的圖示
// imageURLs 是 image-crop.js 裡的，記著這台裝置有哪些圖片
function makeItemIcon(item) {
    if (item.image && imageURLs[item.image]) {
        const img = document.createElement("img");
        img.className = "item-image";
        img.src = imageURLs[item.image];
        img.alt = "";
        return img;
    }
    return makeIcon(item.icon);
}

// 做出名稱 + 小字說明
function makeHabitText(name, note) {
    const box = document.createElement("span");
    box.className = "habit-text";

    const nameEl = document.createElement("span");
    nameEl.className = "habit-name";
    nameEl.textContent = name; // 用 textContent，使用者打什麼字都會原樣顯示，不會被當成程式
    box.appendChild(nameEl);

    if (note) {
        const noteEl = document.createElement("span");
        noteEl.className = "habit-note";
        noteEl.textContent = note;
        box.appendChild(noteEl);
    }
    return box;
}

// 做出一個進度條，percent 是 0 ~ 100
function makeBar(percent, extraClass) {
    const bar = document.createElement("span");
    bar.className = "bar " + extraClass;
    bar.style.display = "block";
    const fill = document.createElement("span");
    fill.className = "bar-fill";
    fill.style.display = "block";
    fill.style.width = percent + "%";
    bar.appendChild(fill);
    return bar;
}

// 長期習慣開始到今天是第幾天，例如「第 12 天」（沒有建立日期的舊資料就不顯示）
function habitDayText(habit) {
    if (!habit.created) {
        return "";
    }
    const today = fromDateKey(toDateKey(now()));
    return "第 " + (daysBetween(fromDateKey(habit.created), today) + 1) + " 天";
}

// 做出一列可以點的項目（習慣、短期目標都用這個）
function makeRow(item, isDone) {
    const button = document.createElement("button");
    button.className = "habit";
    button.appendChild(makeItemIcon(item));

    if (isGoal(item) || isTodo(item)) {
        const info = isTodo(item) ? todoInfo(item) : goalInfo(item);
        // 有寫說明的話：「說明 · 第 7 / 21 天 · 剩 14 天」
        const text = makeHabitText(item.name, item.note ? item.note + " · " + info.text : info.text);
        text.appendChild(makeBar(info.percent, "goal-bar"));
        button.appendChild(text);
        button.disabled = !info.active; // 還沒開始或已結束，就不能打卡
    } else {
        // 長期習慣：「說明 · 每週一、三 · 從 11/01 開始 · 第 12 天」
        const startText = item.created ? "從 " + item.created.slice(5).replace("-", "/") + " 開始" : "";
        const note = [item.note, goalDaysText(item), startText, habitDayText(item)]
            .filter(function(t) { return t; }).join(" · ");
        button.appendChild(makeHabitText(item.name, note));
        button.disabled = !isGoalDay(item, toDateKey(now())); // 今天不是要做的星期幾，就不能打卡
    }


    // 不能打卡的項目（還沒開始、已結束的短期目標）就不放筆記按鈕
    const canNote = !button.disabled;
    if (canNote) {
        // 先留一塊空位，筆記按鈕會疊在這個位置上（按鈕裡面不能再放按鈕）
        const space = document.createElement("span");
        space.className = "note-space";
        button.appendChild(space);
    }

    // 右邊：完成 → 打勾圖示；沒完成 → 灰色圓點
    if (isDone) {
        button.appendChild(makeIcon("circle-check"));
    } else {
        const dot = document.createElement("span");
        dot.className = "dot";
        button.appendChild(dot);
    }

    button.addEventListener("click", function() {
        if (isTodo(item)) {
            toggleTodo(item.id);
        } else {
            toggleHabit(item.id);
        }
    });

    const li = document.createElement("li");
    li.className = "habit-row";
    li.appendChild(button);

    if (canNote) {
        li.appendChild(makeNoteButton(item, toDateKey(now())));
    }
    return li;
}

function makeEmpty(text) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = text;
    return li;
}

// ===== 畫出每一頁 =====

function renderToday() {
    const current = now();
    const habits = loadHabits().filter(function(h) { return !isFrozen(h); }); // 冷凍中的在冷凍庫
    const records = loadRecords();
    const doneToday = records[toDateKey(current)] || [];

    const dailyHabits = habits.filter(isDailyHabit);
    const goals = habits.filter(function(h) { return isGoal(h) && !isGoalEnded(h); }); // 已完成的在收藏庫
    const todos = habits.filter(function(h) { return isTodo(h) && isTodoVisible(h); });

    document.getElementById("date").textContent = formatDate(current);

    // 今日進度：今天要做的習慣（有選今天這個星期幾）+ 今天在期間內的短期目標
    const todayKey = toDateKey(current);
    const todayItems = dailyHabits.filter(function(h) {
        return isActiveOn(h, todayKey);
    }).concat(goals.filter(function(g) {
        return goalInfo(g).active;
    }));
    const doneCount = todayItems.filter(function(h) {
        return doneToday.includes(h.id);
    }).length;
    const total = todayItems.length;

    document.getElementById("progress-count").textContent = doneCount + " / " + total;
    document.getElementById("bar-fill").style.width =
        (total === 0 ? 0 : doneCount / total * 100) + "%";
    document.getElementById("streak").textContent = "已連續打卡 " + countStreak(records) + " 天";

    document.getElementById("greeting").textContent =
        (total > 0 && doneCount === total) ? "今天全部完成了，太棒了！🎉" : "今天也要繼續加油！";

    // 我的習慣
    const habitList = document.getElementById("habit-list");
    habitList.innerHTML = ""; // 先清空，再一個一個加回去
    if (dailyHabits.length === 0) {
        habitList.appendChild(makeEmpty("還沒有習慣，按右邊 ⊕ 新增一個吧"));
    }
    dailyHabits.forEach(function(habit) {
        habitList.appendChild(makeRow(habit, doneToday.includes(habit.id)));
    });

    // 短期進度
    const goalList = document.getElementById("goal-list");
    goalList.innerHTML = "";
    if (goals.length === 0) {
        goalList.appendChild(makeEmpty("還沒有短期目標，按右邊 ⊕ 新增一個吧"));
    }
    goals.forEach(function(goal) {
        goalList.appendChild(makeRow(goal, doneToday.includes(goal.id)));
    });

    // 待辦事項
    const todoList = document.getElementById("todo-list");
    todoList.innerHTML = "";
    if (todos.length === 0) {
        todoList.appendChild(makeEmpty("沒有待辦事項，按右邊 ⊕ 新增一個吧"));
    }
    todos.forEach(function(todo) {
        todoList.appendChild(makeRow(todo, todo.done !== undefined));
    });
}

// 日曆現在顯示哪個月、點選了哪一天
const calendarMonth = now();
calendarMonth.setDate(1);
let selectedDay = toDateKey(now());

function renderCalendar() {
    const records = loadRecords();
    const habits = loadHabits();
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    const todayKey = toDateKey(now());

    document.getElementById("cal-title").textContent = year + " 年 " + (month + 1) + " 月";

    const grid = document.getElementById("cal-days");
    grid.innerHTML = "";

    // 1 號之前的空格（例如 1 號是星期三，前面就要空 3 格）
    const firstWeekday = new Date(year, month, 1).getDay();
    for (let i = 0; i < firstWeekday; i++) {
        grid.appendChild(document.createElement("span"));
    }

    // 這個月有幾天：下個月的第 0 天 = 這個月的最後一天
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    let checkinDays = 0;

    for (let d = 1; d <= daysInMonth; d++) {
        const date = new Date(year, month, d);
        const key = toDateKey(date);

        const cell = document.createElement("button");
        cell.className = "cal-day";
        cell.textContent = d;

        if (hasCheckin(records, date)) {
            cell.classList.add("done");
            checkinDays = checkinDays + 1;
        } else if (records[key] !== undefined || todosDoneOn(key).length > 0) {
            cell.classList.add("partial"); // 有打勾，但只有不算入連續打卡的項目（或只完成了待辦事項）
        }
        if (key === todayKey) {
            cell.classList.add("today");
        }
        if (key > todayKey) {
            cell.classList.add("future"); // "2026-11-09" > "2026-11-08"，日期文字可以直接比大小
        }
        if (key === selectedDay) {
            cell.classList.add("selected");
        }

        cell.addEventListener("click", function() {
            selectedDay = key;
            render();
        });
        grid.appendChild(cell);
    }

    document.getElementById("cal-summary").textContent = "這個月打卡 " + checkinDays + " 天";

    // 下面列出點選那天完成了什麼
    document.getElementById("day-title").textContent = formatDate(fromDateKey(selectedDay));
    const list = document.getElementById("day-list");
    list.innerHTML = "";
    const doneIds = records[selectedDay] || [];
    const dayNotes = loadNotes()[selectedDay] || {};
    const doneTodos = todosDoneOn(selectedDay);

    if (doneIds.length === 0 && doneTodos.length === 0 && Object.keys(dayNotes).length === 0) {
        list.appendChild(makeEmpty("這天沒有打卡"));
    }
    doneIds.forEach(function(id) {
        const item = habits.find(function(h) { return h.id === id; });
        const row = document.createElement("li");
        row.className = "setting-row";
        let text;
        if (item) {
            row.appendChild(makeItemIcon(item));
            text = makeHabitText(item.name, isGoal(item) ? "短期目標" : item.note);
        } else {
            // 舊版的打卡，或已經被刪掉的習慣
            const gone = goneItemText(id);
            row.appendChild(makeIcon(gone.icon));
            text = makeHabitText(gone.name, gone.note);
        }
        addMemo(text, dayNotes[id]); // 那天有寫筆記就顯示
        row.appendChild(text);
        // 筆記按鈕：可以補寫或修改那天的筆記（舊版紀錄查不到項目就不放）
        const target = findAnyItem(id);
        if (target) {
            row.appendChild(makeNoteButton(target, selectedDay));
        }
        list.appendChild(row);
    });
    // 這天完成的待辦事項
    doneTodos.forEach(function(todo) {
        list.appendChild(makeDoneTodoRow(todo, selectedDay, dayNotes[todo.id]));
    });
    // 沒打勾、但有寫筆記的項目也列出來
    appendNoteOnlyRows(list, selectedDay, doneIds.concat(doneTodos.map(function(t) { return t.id; })));
}

// ===== 設定頁：排序模式 =====
// sortingType：正在排序哪一類（"habit" / "goal" / "todo"），null = 沒有在排序
// 排序模式中，那一類的每一列會藏起編輯、刪除，按住整列上下拖動就能調整順序
// 順序就是 habits 陣列裡的先後，今日頁、統計頁等也會跟著用新的順序
let sortingType = null;

function setSorting(type) {
    sortingType = type;
    document.querySelectorAll("#page-settings .sort-btn").forEach(function(btn) {
        const on = btn.dataset.sort === type;
        const title = btn.closest(".section-head").querySelector("h2").textContent;
        btn.classList.toggle("active", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
        btn.setAttribute("aria-label", on ? "完成排序" : "排序" + title);
        btn.innerHTML = '<i data-lucide="' + (on ? "check" : "arrow-up-right") + '"></i>';
        // 排序時先把 ⊕ 藏起來，免得按錯
        btn.parentElement.querySelector("[data-add]").hidden = on;
    });
    renderSettings();
    drawIcons();
}

// 把某一類的項目照 ids 的順序重新排；其他類的項目（和收藏庫裡已完成的短期目標）位置不動
function saveOrder(type, ids) {
    const habits = loadHabits();
    const sorted = ids.map(function(id) {
        return habits.find(function(h) { return h.id === id; });
    }).filter(function(h) { return h; });
    function isListed(h) {
        return (h.type || "habit") === type && !isGoalEnded(h) && !isFrozen(h);
    }
    const sameType = habits.filter(isListed);
    if (sorted.length !== sameType.length) {
        return; // 拖動途中資料被改過（例如別台裝置同步過來），這次就不存，免得弄丟項目
    }
    const result = habits.map(function(h) {
        return isListed(h) ? sorted.shift() : h;
    });
    saveHabits(result);
    render();
}

// 按住整列拖動：用 pointer 事件，手指和滑鼠都能用
function startDrag(event, row) {
    event.preventDefault();
    const list = row.parentElement;
    const before = Array.from(list.children).map(function(li) { return li.dataset.id; }).join(",");
    let startY = event.clientY;
    row.setPointerCapture(event.pointerId);
    row.classList.add("dragging");

    function onMove(e) {
        // 拖過旁邊那一列的一半，就跟它交換位置
        const prev = row.previousElementSibling;
        const next = row.nextElementSibling;
        const rowRect = row.getBoundingClientRect();
        const center = rowRect.top + rowRect.height / 2;
        const oldTop = row.offsetTop;
        if (next && e.clientY > startY && center > next.getBoundingClientRect().top + next.offsetHeight / 2) {
            list.insertBefore(next, row);
        } else if (prev && e.clientY < startY && center < prev.getBoundingClientRect().top + prev.offsetHeight / 2) {
            list.insertBefore(row, prev);
        }
        // 換了位置之後，起點跟著移動，列才不會跳
        startY += row.offsetTop - oldTop;
        row.style.transform = "translateY(" + (e.clientY - startY) + "px)";
    }

    function onEnd() {
        row.removeEventListener("pointermove", onMove);
        row.removeEventListener("pointerup", onEnd);
        row.removeEventListener("pointercancel", onEnd);
        row.classList.remove("dragging");
        row.style.transform = "";
        const ids = Array.from(list.children).map(function(li) { return li.dataset.id; });
        if (ids.join(",") !== before) {
            saveOrder(sortingType, ids);
        }
    }

    row.addEventListener("pointermove", onMove);
    row.addEventListener("pointerup", onEnd);
    row.addEventListener("pointercancel", onEnd);
}

function renderSettings() {
    // 已完成的短期目標在收藏庫（renderCollection）、冷凍中的在冷凍庫（renderFreezer），不放這裡
    // 已完成的待辦事項也不放這裡（資料還留著，日曆看得到哪天完成）
    const habits = loadHabits().filter(function(h) {
        return !isGoalEnded(h) && !isFrozen(h) && !(isTodo(h) && h.done);
    });
    // 分成三類，跟今日頁一樣：長期習慣、短期進度、待辦事項
    const lists = {
        habit: document.getElementById("manage-habit-list"),
        goal: document.getElementById("manage-goal-list"),
        todo: document.getElementById("manage-todo-list")
    };
    const emptyText = { habit: "還沒有長期習慣", goal: "還沒有短期目標", todo: "沒有待辦事項" };
    Object.keys(lists).forEach(function(type) {
        lists[type].innerHTML = "";
        const count = habits.filter(function(h) { return (h.type || "habit") === type; }).length;
        // 設定主清單那一列右邊顯示有幾項
        document.getElementById("count-" + type).textContent = count > 0 ? count + " 項" : "";
        if (count === 0) {
            lists[type].appendChild(makeEmpty(emptyText[type]));
        }
    });

    habits.forEach(function(item) {
        const list = lists[item.type || "habit"];
        const row = document.createElement("li");
        row.className = "setting-row";
        row.appendChild(makeItemIcon(item));

        let note = item.note;
        if (isDailyHabit(item) && item.created) {
            // 長期習慣：「說明 · 每週一、三 · 從 11/01 開始 · 第 12 天」
            note = [item.note, goalDaysText(item), "從 " + item.created.slice(5).replace("-", "/") + " 開始", habitDayText(item)]
                .filter(function(t) { return t; }).join(" · ");
        }
        if (isGoal(item)) {
            note = item.start.slice(5).replace("-", "/") + " ~ " + item.end.slice(5).replace("-", "/");
            if (goalDaysText(item) !== "") {
                note = note + " · " + goalDaysText(item);
            }
        }
        if (isTodo(item)) {
            note = "期限 " + item.end.slice(5).replace("-", "/");
        }
        row.appendChild(makeHabitText(item.name, note));
        row.dataset.id = item.id;

        // 排序模式：不顯示編輯、刪除，按住整列就能拖動
        if (sortingType === (item.type || "habit")) {
            row.classList.add("sorting");
            row.setAttribute("aria-label", "拖動調整「" + item.name + "」的順序");
            row.addEventListener("pointerdown", function(event) {
                startDrag(event, row);
            });
            list.appendChild(row);
            return;
        }

        const edit = document.createElement("button");
        edit.className = "edit-btn";
        edit.textContent = "編輯";
        edit.addEventListener("click", function() {
            openAddDialog(item.type || "habit", item);
        });
        row.appendChild(edit);

        const del = document.createElement("button");
        del.className = "delete-btn";
        del.textContent = "刪除";
        del.addEventListener("click", function() {
            deleteHabit(item);
        });
        row.appendChild(del);

        list.appendChild(row);
    });
}

// ===== 統計頁 =====
let statsRange = "week"; // "week" = 本週、"month" = 本月

// 某個項目在那一天要不要做？習慣每天都要；短期目標只有在期間內才要
function isActiveOn(item, key) {
    if (isFrozenOn(item, key)) {
        return false; // 冷凍期間不用做
    }
    if (isTodo(item)) {
        return false; // 待辦事項不算進打卡和統計
    }
    if (!isGoal(item)) {
        // 建立之前的日子不用做（沒有 created 的話就當作一直都有）；也要是有選的星期幾
        return (!item.created || key >= item.created) && isGoalDay(item, key);
    }
    // 日期文字可以直接比大小；還要是有選的星期幾
    return key >= item.start && key <= item.end && isGoalDay(item, key);
}

// 「2026/11/2」
function slashDate(key) {
    const date = fromDateKey(key);
    return date.getFullYear() + "/" + (date.getMonth() + 1) + "/" + date.getDate();
}

// 算出一個習慣從開始到現在的紀錄
function habitHistory(habit, records) {
    const today = fromDateKey(toDateKey(now()));

    // 某一天有沒有做這個習慣
    function doneOn(date) {
        return (records[toDateKey(date)] || []).includes(habit.id);
    }

    // 第幾天：開始那天算第 1 天
    const dayNumber = daysBetween(fromDateKey(habit.created), today) + 1;

    // 累計完成：所有紀錄裡有這個習慣的天數
    let totalDone = 0;
    Object.keys(records).forEach(function(key) {
        if (records[key].includes(habit.id)) {
            totalDone = totalDone + 1;
        }
    });

    // 那一天要不要做（沒選的星期幾就跳過，不會讓連續中斷，也不算停滯）
    function isHabitDay(date) {
        return isGoalDay(habit, toDateKey(date));
    }

    // 目前連續：跟首頁的連續天數一樣，今天還沒做就從昨天開始往回數
    // 只數「要做的那幾天」，例如每週一、三，就是連續幾次一和三都有做
    let streak = 0;
    const day = new Date(today);
    if (!doneOn(day)) {
        day.setDate(day.getDate() - 1);
    }
    while (!habit.created || toDateKey(day) >= habit.created) {
        if (doneOn(day)) {
            streak = streak + 1;
        } else if (isHabitDay(day)) {
            break; // 要做的那天沒做，連續就斷了
        }
        day.setDate(day.getDate() - 1);
    }

    // 停滯：今天還沒做的話，從昨天往回數「連續幾天沒做」（不算開始之前的日子）
    // 只算要做的那幾天
    let stalled = 0;
    if (!doneOn(today)) {
        const d = new Date(today);
        d.setDate(d.getDate() - 1);
        while (toDateKey(d) >= habit.created && !doneOn(d)) {
            if (isHabitDay(d)) {
                stalled = stalled + 1;
            }
            d.setDate(d.getDate() - 1);
        }
    }

    return { dayNumber: dayNumber, totalDone: totalDone, streak: streak, stalled: stalled };
}

// 小數字 + 下面的說明文字
function makeNumber(value, name, warn) {
    const box = document.createElement("div");
    const num = document.createElement("span");
    num.className = "stats-num";
    if (warn) {
        num.classList.add("warn");
    }
    num.textContent = value;
    const label = document.createElement("span");
    label.className = "stats-name";
    label.textContent = name;
    box.appendChild(num);
    box.appendChild(label);
    return box;
}

function renderHistory(habits, records) {
    const list = document.getElementById("history-list");
    list.innerHTML = "";
    const dailyHabits = habits.filter(isDailyHabit);

    if (dailyHabits.length === 0) {
        list.appendChild(makeEmpty("還沒有長期習慣"));
    }

    dailyHabits.forEach(function(habit) {
        const info = habitHistory(habit, records);

        const card = document.createElement("li");
        card.className = "history-card";

        const head = document.createElement("div");
        head.className = "history-head";
        head.appendChild(makeItemIcon(habit));
        head.appendChild(makeHabitText(habit.name,
            [goalDaysText(habit), "從 " + slashDate(habit.created) + " 開始", "第 " + info.dayNumber + " 天"].filter(function(t) { return t; }).join(" · ")));
        card.appendChild(head);

        const numbers = document.createElement("div");
        numbers.className = "stats-numbers";
        numbers.appendChild(makeNumber(info.streak + " 天", "目前連續", false));
        numbers.appendChild(makeNumber(info.totalDone + " 天", "累計完成", false));
        numbers.appendChild(makeNumber(info.stalled + " 天", "停滯", info.stalled >= 3)); // 停 3 天以上變橘色
        card.appendChild(numbers);

        list.appendChild(card);
    });
}

// 本週（星期一 ~ 星期日）或本月（1 號 ~ 月底）的每一天
function getStatsDays(range) {
    const today = now();
    const year = today.getFullYear();
    const month = today.getMonth();
    const days = [];

    if (range === "week") {
        // getDay()：星期日 = 0、星期一 = 1 …，算出今天離星期一幾天
        const fromMonday = (today.getDay() + 6) % 7;
        for (let i = 0; i < 7; i++) {
            // new Date 的日期超過月底或小於 1，會自動換到隔壁的月份
            days.push(new Date(year, month, today.getDate() - fromMonday + i));
        }
    } else {
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        for (let d = 1; d <= daysInMonth; d++) {
            days.push(new Date(year, month, d));
        }
    }
    return days;
}

// 「11/9（一）」
function shortDate(date) {
    return (date.getMonth() + 1) + "/" + date.getDate() + "（" + WEEKDAYS[date.getDay()] + "）";
}

// 長條圖的一欄
function makeChartColumn(label, percent, isToday, isFuture) {
    const col = document.createElement("div");
    col.className = "chart-col";
    if (isToday) {
        col.classList.add("today");
    }
    if (isFuture) {
        col.classList.add("future");
    }

    const track = document.createElement("div");
    track.className = "chart-track";
    const fill = document.createElement("div");
    fill.className = "chart-fill";
    fill.style.height = percent + "%";
    track.appendChild(fill);
    col.appendChild(track);

    const text = document.createElement("span");
    text.className = "chart-label";
    text.textContent = label;
    col.appendChild(text);
    return col;
}

function renderStats() {
    const habits = loadHabits();
    const records = loadRecords();
    const todayKey = toDateKey(now());
    const days = getStatsDays(statsRange);

    // 上方的日期範圍
    const first = days[0];
    const last = days[days.length - 1];
    let rangeText;
    if (statsRange === "week") {
        rangeText = shortDate(first) + " ~ " + shortDate(last);
    } else {
        rangeText = first.getFullYear() + " 年 " + (first.getMonth() + 1) + " 月";
    }
    document.getElementById("stats-range").textContent = rangeText + " · 統計到今天";

    // 一天一天看：那天要做幾項、做到幾項
    const chart = document.getElementById("stats-chart");
    chart.innerHTML = "";
    chart.classList.toggle("month", statsRange === "month");

    let doneTotal = 0;     // 總共完成幾次
    let needTotal = 0;     // 總共應該做幾次
    let checkinDays = 0;   // 打卡成功（100%）的天數
    let run = 0;           // 數到目前為止連續成功幾天
    let bestRun = 0;       // 這段時間最長連續成功幾天

    days.forEach(function(date) {
        const key = toDateKey(date);
        const isFuture = key > todayKey;
        const items = habits.filter(function(h) { return isActiveOn(h, key); });
        const doneIds = records[key] || [];
        const done = items.filter(function(h) { return doneIds.includes(h.id); }).length;

        if (!isFuture) {
            doneTotal = doneTotal + done;
            needTotal = needTotal + items.length;
            if (hasCheckin(records, date)) {
                checkinDays = checkinDays + 1;
                run = run + 1;
                bestRun = Math.max(bestRun, run);
            } else if (key !== todayKey && items.some(countsForStreak)) {
                run = 0; // 中斷了，重新數（今天還沒完成、那天沒有要做的項目，都不算中斷）
            }
        }

        // 本週顯示星期幾；本月只標 1、5、10、15… 號，不然字會擠在一起
        let label = "";
        if (statsRange === "week") {
            label = WEEKDAYS[date.getDay()];
        } else if (date.getDate() === 1 || date.getDate() % 5 === 0) {
            label = date.getDate();
        }

        const percent = (isFuture || items.length === 0) ? 0 : done / items.length * 100;
        chart.appendChild(makeChartColumn(label, percent, key === todayKey, isFuture));
    });

    const rate = needTotal === 0 ? 0 : Math.round(doneTotal / needTotal * 100);
    const pastDays = days.filter(function(d) { return toDateKey(d) <= todayKey; }).length;

    document.getElementById("stats-rate").textContent = rate + "%";
    document.getElementById("stats-bar").style.width = rate + "%";
    document.getElementById("stats-done").textContent = doneTotal;
    document.getElementById("stats-days").textContent = checkinDays + " / " + pastDays;
    document.getElementById("stats-best").textContent = bestRun + " 天";

    // 各項目完成率：只算到今天為止、而且那天需要做的日子
    const pastKeys = days.map(toDateKey).filter(function(k) { return k <= todayKey; });
    const list = document.getElementById("stats-list");
    list.innerHTML = "";

    habits.forEach(function(item) {
        const needKeys = pastKeys.filter(function(k) { return isActiveOn(item, k); });
        if (needKeys.length === 0) {
            return; // 短期目標在這段時間還沒開始，就不列出來
        }
        const doneDays = needKeys.filter(function(k) {
            return (records[k] || []).includes(item.id);
        }).length;
        const percent = Math.round(doneDays / needKeys.length * 100);

        const row = document.createElement("li");
        row.className = "setting-row";
        row.appendChild(makeItemIcon(item));

        const text = makeHabitText(item.name, "完成 " + doneDays + " / " + needKeys.length + " 天");
        text.appendChild(makeBar(percent, "goal-bar"));
        row.appendChild(text);

        const percentEl = document.createElement("span");
        percentEl.className = "stats-percent";
        percentEl.textContent = percent + "%";
        row.appendChild(percentEl);

        list.appendChild(row);
    });

    if (list.children.length === 0) {
        list.appendChild(makeEmpty("還沒有習慣，先到今日頁新增一個吧"));
    }

    renderHistory(habits, records);
}

function render() {
    renderToday();
    renderCalendar();
    renderStats();
    renderSettings();
    renderCollection();
    renderFreezer();
    renderTrash();
    if (recordDialog.open) {
        renderRecord(); // 紀錄視窗開著的話也要更新（例如其他裝置同步過來）
    }
    renderNotices();
    drawIcons();
}

// ===== 通知（右上角小鈴鐺） =====
// 通知不用存起來：每次畫面更新時，從習慣和打卡紀錄「算出」現在該提醒什麼
// 每則通知有一個 id，看過的 id 存在 localStorage 的 "readNotices"，沒看過的就顯示紅點
const noticeDialog = document.getElementById("notice-dialog");
const STREAK_MILESTONES = [3, 7, 14, 21, 30, 50, 100, 150, 200, 365];
let unreadWhenOpened = []; // 打開視窗那一刻還沒看過的通知，用來在列表上標紅點

function loadReadNotices() {
    const saved = localStorage.getItem("readNotices");
    return saved === null ? [] : JSON.parse(saved);
}

// 回傳現在所有的通知：[{ id, icon, text, note }]
function getNotices() {
    const habits = loadHabits().filter(function(h) { return !isFrozen(h); }); // 冷凍中的不提醒
    const records = loadRecords();
    const current = now();
    const todayKey = toDateKey(current);
    const today = fromDateKey(todayKey);
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayKey = toDateKey(yesterday);
    const notices = [];

    // 待辦事項：明天到期、今天到期、已經過期（還沒完成的才提醒）
    habits.filter(function(h) { return isTodo(h) && !h.done; }).forEach(function(todo) {
        const left = daysBetween(today, fromDateKey(todo.end));
        if (left === 1) {
            notices.push({ id: "todo-tomorrow-" + todo.id + "-" + todayKey, icon: "clock",
                text: "「" + todo.name + "」明天到期", note: "待辦事項" });
        } else if (left === 0) {
            notices.push({ id: "todo-today-" + todo.id + "-" + todayKey, icon: "alarm-clock",
                text: "「" + todo.name + "」今天到期", note: "待辦事項" });
        } else if (left < 0) {
            notices.push({ id: "todo-late-" + todo.id + "-" + todayKey, icon: "triangle-alert",
                text: "「" + todo.name + "」已超過期限 " + (-left) + " 天", note: "待辦事項" });
        }
    });

    // 短期目標：今天開始、今天是最後一天
    habits.filter(isGoal).forEach(function(goal) {
        if (goal.start === todayKey) {
            notices.push({ id: "goal-start-" + goal.id, icon: "flag",
                text: "「" + goal.name + "」今天開始", note: "短期目標" });
        }
        if (goal.end === todayKey) {
            notices.push({ id: "goal-end-" + goal.id, icon: "flag",
                text: "「" + goal.name + "」今天是最後一天，加油！", note: "短期目標" });
        }
    });

    // 昨天一項都沒完成（沒有打卡）
    const yesterdayItems = habits.filter(function(h) { return isActiveOn(h, yesterdayKey); });
    if (yesterdayItems.length > 0 && !hasCheckin(records, yesterday)) {
        const doneIds = records[yesterdayKey] || [];
        const done = yesterdayItems.filter(function(h) { return doneIds.includes(h.id); }).length;
        notices.push({ id: "missed-" + yesterdayKey, icon: "calendar-x",
            text: "昨天沒有打卡（" + done + " / " + yesterdayItems.length + "）",
            note: "可以按左上角選單查看昨天的紀錄" });
    }

    // 晚上 8 點以後，今天還沒打卡（一項都還沒完成）
    const todayItems = habits.filter(function(h) { return isActiveOn(h, todayKey); });
    if (current.getHours() >= 20 && todayItems.length > 0 && !hasCheckin(records, today)) {
        const doneIds = records[todayKey] || [];
        const left = todayItems.filter(function(h) { return !doneIds.includes(h.id); }).length;
        notices.push({ id: "evening-" + todayKey, icon: "moon",
            text: "今天還有 " + left + " 項沒完成", note: "睡前記得打卡喔" });
    }

    // 連續打卡里程碑：3、7、14、21、30… 天
    const streak = countStreak(records);
    if (STREAK_MILESTONES.includes(streak)) {
        // 連續紀錄的最後一天（今天打完了就是今天，不然是昨天），同一段連續紀錄只通知一次
        const lastDay = hasCheckin(records, today) ? todayKey : yesterdayKey;
        notices.push({ id: "streak-" + streak + "-" + lastDay, icon: "flame",
            text: "已經連續打卡 " + streak + " 天了，太厲害了！🎉", note: "連續打卡" });
    }

    return notices;
}

function renderNotices() {
    const notices = getNotices();
    const read = loadReadNotices();
    const hasUnread = notices.some(function(n) { return !read.includes(n.id); });
    document.getElementById("bell-badge").hidden = !hasUnread;

    if (!noticeDialog.open) {
        return;
    }
    const list = document.getElementById("notice-list");
    list.innerHTML = "";
    if (notices.length === 0) {
        list.appendChild(makeEmpty("目前沒有通知"));
    }
    notices.forEach(function(notice) {
        const row = document.createElement("li");
        row.className = "setting-row";
        row.appendChild(makeIcon(notice.icon));
        row.appendChild(makeHabitText(notice.text, notice.note));
        if (unreadWhenOpened.includes(notice.id)) {
            const dot = document.createElement("span");
            dot.className = "notice-dot"; // 這次才第一次看到的通知，右邊有小紅點
            row.appendChild(dot);
        }
        list.appendChild(row);
    });
}

// 按小鈴鐺：打開通知，並把現在的通知全部標成「看過了」
document.getElementById("bell-btn").addEventListener("click", function() {
    const notices = getNotices();
    const read = loadReadNotices();
    const ids = notices.map(function(n) { return n.id; });
    unreadWhenOpened = ids.filter(function(id) { return !read.includes(id); });

    // 只留下現在還存在的通知 id，舊的就不用記了，才不會越存越多
    localStorage.setItem("readNotices", JSON.stringify(ids));

    noticeDialog.showModal();
    render();
});

document.getElementById("notice-close").addEventListener("click", function() {
    noticeDialog.close();
});

// ===== 以前的打卡紀錄（左上角選單） =====
const recordDialog = document.getElementById("record-dialog");
let recordDay = ""; // 正在看哪一天，例如 "2026-11-08"

// 「昨天」「前天」或「3 天前」
function daysAgoText(key) {
    const ago = daysBetween(fromDateKey(key), fromDateKey(toDateKey(now())));
    if (ago === 0) return "今天";
    if (ago === 1) return "昨天";
    if (ago === 2) return "前天";
    return ago + " 天前";
}

function renderRecord() {
    const records = loadRecords();
    const habits = loadHabits();
    const todayKey = toDateKey(now());
    const doneIds = records[recordDay] || [];

    document.getElementById("record-title").textContent = daysAgoText(recordDay);
    document.getElementById("record-pick").value = recordDay;
    document.getElementById("record-pick").max = todayKey; // 不能選未來
    document.getElementById("record-next").disabled = (recordDay >= todayKey);

    // 那天要做的項目（習慣 + 期間內的短期目標）
    const items = habits.filter(function(h) { return isActiveOn(h, recordDay); });
    const doneCount = items.filter(function(h) { return doneIds.includes(h.id); }).length;

    const summary = document.getElementById("record-summary");
    let text = formatDate(fromDateKey(recordDay));
    if (items.length > 0) {
        text = text + " · 完成 " + doneCount + " / " + items.length;
    }
    if (hasCheckin(records, fromDateKey(recordDay))) {
        text = text + " · 打卡成功";
    }
    summary.textContent = text;
    summary.classList.toggle("success", hasCheckin(records, fromDateKey(recordDay)));

    const list = document.getElementById("record-list");
    list.innerHTML = "";

    const dayNotes = loadNotes()[recordDay] || {};
    const doneTodos = todosDoneOn(recordDay);
    if (items.length === 0 && doneIds.length === 0 && doneTodos.length === 0 && Object.keys(dayNotes).length === 0) {
        list.appendChild(makeEmpty("這天還沒有任何習慣"));
    }

    // 每個項目：完成 → 打勾；沒完成 → 灰色圓點（只能看，不能改）
    items.forEach(function(item) {
        const row = document.createElement("li");
        row.className = "setting-row";
        row.appendChild(makeItemIcon(item));
        const text = makeHabitText(item.name, isGoal(item) ? "短期目標" : item.note);
        addMemo(text, dayNotes[item.id]); // 那天有寫筆記就顯示
        row.appendChild(text);
        row.appendChild(makeNoteButton(item, recordDay)); // 可以補寫那天的筆記
        if (doneIds.includes(item.id)) {
            row.appendChild(makeIcon("circle-check"));
        } else {
            const dot = document.createElement("span");
            dot.className = "dot";
            row.appendChild(dot);
        }
        list.appendChild(row);
    });

    // 有完成、但現在已經不在清單裡的（舊版紀錄、已刪除的項目）
    doneIds.forEach(function(id) {
        if (items.some(function(h) { return h.id === id; })) {
            return;
        }
        const row = document.createElement("li");
        row.className = "setting-row";
        const gone = goneItemText(id);
        row.appendChild(makeIcon(gone.icon));
        const text = makeHabitText(gone.name, gone.note);
        addMemo(text, dayNotes[id]);
        row.appendChild(text);
        const target = findAnyItem(id);
        if (target) {
            row.appendChild(makeNoteButton(target, recordDay));
        }
        row.appendChild(makeIcon("circle-check"));
        list.appendChild(row);
    });

    // 那天完成的待辦事項
    doneTodos.forEach(function(todo) {
        list.appendChild(makeDoneTodoRow(todo, recordDay, dayNotes[todo.id]));
    });

    // 上面都沒列到、但那天有寫筆記的（例如沒完成的待辦事項）
    appendNoteOnlyRows(list, recordDay, items.map(function(h) { return h.id; })
        .concat(doneIds, doneTodos.map(function(t) { return t.id; })));

    drawIcons();
}

// 往前或往後移動幾天
function moveRecordDay(step) {
    const date = fromDateKey(recordDay);
    date.setDate(date.getDate() + step);
    recordDay = toDateKey(date);
    renderRecord();
}

// 按左上角選單 → 打開視窗，先顯示昨天
document.getElementById("menu-btn").addEventListener("click", function() {
    const yesterday = now();
    yesterday.setDate(yesterday.getDate() - 1);
    recordDay = toDateKey(yesterday);
    renderRecord();
    recordDialog.showModal();
});

document.getElementById("record-prev").addEventListener("click", function() {
    moveRecordDay(-1);
});

document.getElementById("record-next").addEventListener("click", function() {
    moveRecordDay(1);
});

// 用日期選擇器直接跳到某一天
document.getElementById("record-pick").addEventListener("change", function(event) {
    const key = event.target.value;
    if (key && key <= toDateKey(now())) {
        recordDay = key;
        renderRecord();
    }
});

document.getElementById("record-close").addEventListener("click", function() {
    recordDialog.close();
});

// 把畫面上所有 <i data-lucide="..."> 換成 Lucide 圖示
// （如果沒有網路、圖示庫載不到，就跳過，App 還是能用）
function drawIcons() {
    if (window.lucide) {
        lucide.createIcons();
    }
}

// ===== 動作 =====

// 點一下：沒完成 → 完成；已完成 → 取消（按錯可以反悔）
function toggleHabit(id) {
    const records = loadRecords();
    const today = toDateKey(now());
    const doneToday = records[today] || [];

    if (doneToday.includes(id)) {
        records[today] = doneToday.filter(function(x) { return x !== id; });
    } else {
        doneToday.push(id);
        records[today] = doneToday;
    }

    if (records[today].length === 0) {
        delete records[today]; // 一個都沒完成，就把這天刪掉，不算打卡
    }

    saveRecords(records);
    render();
}

function deleteHabit(item) {
    if (!confirm("確定要刪除「" + item.name + "」嗎？\n（會先放到設定頁的垃圾桶，之後還可以還原）")) {
        return;
    }
    // 不真的刪掉，標上刪除日期就好（其他畫面用 loadHabits 就看不到它了，垃圾桶看得到）
    const habits = loadAllHabits().map(function(h) {
        if (h.id === item.id) {
            return Object.assign({}, h, { deleted: toDateKey(now()) });
        }
        return h;
    });
    saveHabits(habits);
    render();
}

// ===== 垃圾桶 =====
// 垃圾桶裡的 = 有 deleted 標記的項目

// 還原：把 deleted 標記拿掉，打卡紀錄和筆記本來就都還在
function restoreHabit(item) {
    const habits = loadAllHabits().map(function(h) {
        if (h.id === item.id) {
            const copy = Object.assign({}, h);
            delete copy.deleted;
            return copy;
        }
        return h;
    });
    saveHabits(habits);
    render();
}

// 永久刪除：項目本身、它的打卡紀錄和筆記一起刪掉，不能復原
// ids：要刪掉的項目代號（清空垃圾桶時會一次給好幾個）
function purgeHabits(ids) {
    // 永久刪除的項目如果有自己的圖片，圖片也一起刪掉
    loadAllHabits().forEach(function(h) {
        if (ids.includes(h.id) && h.image) {
            deleteImage(h.image).catch(function(error) { console.error(error); });
        }
    });

    // 這裡不能用 saveHabits（它會把已刪除的項目補回去），直接寫進 localStorage
    const habits = loadAllHabits().filter(function(h) { return !ids.includes(h.id); });
    localStorage.setItem("habits", JSON.stringify(habits));

    const records = loadRecords();
    Object.keys(records).forEach(function(key) {
        records[key] = records[key].filter(function(id) { return !ids.includes(id); });
        if (records[key].length === 0) {
            delete records[key];
        }
    });
    localStorage.setItem("records", JSON.stringify(records));

    const notes = loadNotes();
    Object.keys(notes).forEach(function(key) {
        ids.forEach(function(id) { delete notes[key][id]; });
        if (Object.keys(notes[key]).length === 0) {
            delete notes[key];
        }
    });
    saveNotes(notes); // 會順便上傳雲端（三份資料一起傳）
    render();
}

// ===== 冷凍庫：送入冷凍庫的項目 =====
// 最近冷凍的放最上面；可以解凍（回到原本的分類）或刪除（放進垃圾桶）
function renderFreezer() {
    const items = loadHabits().filter(isFrozen).sort(function(a, b) {
        return a.frozen < b.frozen ? 1 : (a.frozen > b.frozen ? -1 : 0);
    });
    const list = document.getElementById("freezer-list");
    list.innerHTML = "";
    document.getElementById("count-freezer").textContent = items.length > 0 ? items.length + " 項" : "";

    if (items.length === 0) {
        list.appendChild(makeEmpty("冷凍庫是空的"));
        return;
    }

    const typeName = { habit: "長期習慣", goal: "短期目標", todo: "待辦事項" };
    items.forEach(function(item) {
        const row = document.createElement("li");
        row.className = "setting-row";
        row.appendChild(makeItemIcon(item));
        row.appendChild(makeHabitText(item.name,
            typeName[item.type || "habit"] + " · " + item.frozen.slice(5).replace("-", "/") + " 冷凍"));

        const thaw = document.createElement("button");
        thaw.className = "edit-btn";
        thaw.textContent = "解凍";
        thaw.addEventListener("click", function() {
            const habits = loadHabits();
            const target = habits.find(function(h) { return h.id === item.id; });
            if (target) {
                unfreeze(target);
                saveHabits(habits);
                render();
            }
        });
        row.appendChild(thaw);

        const del = document.createElement("button");
        del.className = "delete-btn";
        del.textContent = "刪除";
        del.addEventListener("click", function() {
            deleteHabit(item);
        });
        row.appendChild(del);

        list.appendChild(row);
    });
}

// ===== 收藏庫：已完成（結束日期過了）的短期目標 =====
// 最近結束的放最上面；可以編輯（把結束日期改到今天以後就會回到短期進度）或刪除（放進垃圾桶）
function renderCollection() {
    const records = loadRecords();
    const goals = loadHabits().filter(function(h) { return isGoalEnded(h) && !isFrozen(h); }).sort(function(a, b) {
        return a.end < b.end ? 1 : (a.end > b.end ? -1 : 0);
    });
    const list = document.getElementById("collection-list");
    list.innerHTML = "";
    document.getElementById("count-collection").textContent = goals.length > 0 ? goals.length + " 項" : "";

    if (goals.length === 0) {
        list.appendChild(makeEmpty("還沒有完成的短期目標"));
        return;
    }

    goals.forEach(function(goal) {
        // 期間內要做的日子有幾天、其中打卡了幾天
        let planned = 0;
        let done = 0;
        const day = fromDateKey(goal.start);
        const end = fromDateKey(goal.end);
        while (day <= end) {
            const key = toDateKey(day);
            if (isGoalDay(goal, key)) {
                planned++;
                if ((records[key] || []).includes(goal.id)) {
                    done++;
                }
            }
            day.setDate(day.getDate() + 1);
        }

        const row = document.createElement("li");
        row.className = "setting-row";
        row.appendChild(makeItemIcon(goal));
        row.appendChild(makeHabitText(goal.name,
            goal.start.slice(5).replace("-", "/") + " ~ " + goal.end.slice(5).replace("-", "/") + " · 打卡 " + done + " / " + planned + " 天"));

        const edit = document.createElement("button");
        edit.className = "edit-btn";
        edit.textContent = "編輯";
        edit.addEventListener("click", function() {
            openAddDialog("goal", goal);
        });
        row.appendChild(edit);

        const del = document.createElement("button");
        del.className = "delete-btn";
        del.textContent = "刪除";
        del.addEventListener("click", function() {
            deleteHabit(goal);
        });
        row.appendChild(del);

        list.appendChild(row);
    });
}

function renderTrash() {
    const trash = loadAllHabits().filter(function(h) { return h.deleted; });
    const list = document.getElementById("trash-list");
    list.innerHTML = "";
    document.getElementById("empty-trash-btn").hidden = (trash.length === 0);
    document.getElementById("count-trash").textContent = trash.length > 0 ? trash.length + " 項" : "";

    if (trash.length === 0) {
        list.appendChild(makeEmpty("垃圾桶是空的"));
        return;
    }

    const typeName = { habit: "長期習慣", goal: "短期目標", todo: "待辦事項" };
    trash.forEach(function(item) {
        const row = document.createElement("li");
        row.className = "setting-row";
        row.appendChild(makeItemIcon(item));
        row.appendChild(makeHabitText(item.name,
            typeName[item.type || "habit"] + " · " + item.deleted.slice(5).replace("-", "/") + " 刪除"));

        const restore = document.createElement("button");
        restore.className = "edit-btn";
        restore.textContent = "還原";
        restore.addEventListener("click", function() {
            restoreHabit(item);
        });
        row.appendChild(restore);

        const purge = document.createElement("button");
        purge.className = "delete-btn";
        purge.textContent = "永久刪除";
        purge.addEventListener("click", function() {
            if (confirm("確定要永久刪除「" + item.name + "」嗎？\n它的打卡紀錄和筆記也會一起刪掉，不能復原。")) {
                purgeHabits([item.id]);
            }
        });
        row.appendChild(purge);

        list.appendChild(row);
    });
}

document.getElementById("empty-trash-btn").addEventListener("click", function() {
    const ids = loadAllHabits().filter(function(h) { return h.deleted; }).map(function(h) { return h.id; });
    if (ids.length > 0 && confirm("確定要清空垃圾桶嗎？\n裡面 " + ids.length + " 個項目的打卡紀錄和筆記也會一起刪掉，不能復原。")) {
        purgeHabits(ids);
    }
});

// ===== 圖示下拉選單 =====
// 可以選的圖示：name 是 Lucide 的名字，label 是顯示的中文
// 想加更多圖示：到 https://lucide.dev/icons 找名字，照格式加一行就好
const ICON_OPTIONS = [
    { name: "star",           label: "星星" },
    { name: "target",         label: "目標" },
    { name: "list-todo",      label: "待辦" },
    { name: "book-open",      label: "閱讀" },
    { name: "pencil",         label: "寫字" },
    { name: "graduation-cap", label: "學習" },
    { name: "languages",      label: "語言" },
    { name: "code",           label: "程式" },
    { name: "brain",          label: "思考" },
    { name: "dumbbell",       label: "健身" },
    { name: "footprints",     label: "走路" },
    { name: "bike",           label: "騎車" },
    { name: "heart",          label: "健康" },
    { name: "droplet",        label: "喝水" },
    { name: "apple",          label: "水果" },
    { name: "salad",          label: "飲食" },
    { name: "coffee",         label: "咖啡" },
    { name: "pill",           label: "吃藥" },
    { name: "moon",           label: "睡覺" },
    { name: "bed",            label: "休息" },
    { name: "sun",            label: "早起" },
    { name: "smile",          label: "心情" },
    { name: "music",          label: "音樂" },
    { name: "guitar",         label: "樂器" },
    { name: "camera",         label: "拍照" },
    { name: "sprout",         label: "成長" },
    { name: "flower-2",       label: "植物" },
    { name: "dog",            label: "寵物" },
    { name: "piggy-bank",     label: "存錢" },
    { name: "briefcase",      label: "工作" }
];

const iconSelect = document.getElementById("icon-select");
const iconMenu = document.getElementById("icon-menu");
let selectedIcon = "star"; // 目前選的圖示

// 選一個圖示：更新按鈕上的圖示和名字、標出選中的格子
function chooseIcon(name) {
    selectedIcon = name;
    const option = ICON_OPTIONS.find(function(o) { return o.name === name; });

    const iconBox = document.getElementById("icon-select-icon");
    iconBox.innerHTML = "";
    iconBox.appendChild(makeIcon(name));
    document.getElementById("icon-select-name").textContent = option ? option.label : name;

    iconMenu.querySelectorAll(".icon-option").forEach(function(btn) {
        btn.classList.toggle("selected", btn.dataset.icon === name);
    });
    drawIcons();
}

function toggleIconMenu(open) {
    iconMenu.hidden = !open;
    iconSelect.setAttribute("aria-expanded", open ? "true" : "false");
}

// 一開始就把所有圖示格子做好
ICON_OPTIONS.forEach(function(option) {
    const btn = document.createElement("button");
    btn.type = "button"; // 不寫的話，在 form 裡按下去會被當成「送出」
    btn.className = "icon-option";
    btn.dataset.icon = option.name;
    btn.appendChild(makeIcon(option.name));
    btn.appendChild(document.createTextNode(option.label));
    btn.addEventListener("click", function() {
        chooseIcon(option.name);
        toggleIconMenu(false); // 選好就收起來
    });
    iconMenu.appendChild(btn);
});

iconSelect.addEventListener("click", function() {
    toggleIconMenu(iconMenu.hidden); // 關著就打開，開著就關掉
});

// ===== 自己的圖片（新增 / 編輯視窗裡） =====
// 按「儲存」之前都只是暫存，按「取消」就什麼都不會改
let originalImage = null; // 打開視窗時，這個項目原本的圖片代號（新增 = null）
let pickedImage = null;   // 現在選的圖片：null = 沒有圖片；{ id } = 沿用原本的；{ blob } = 剛裁好的新圖片
let pickedPreviewURL = null;

function showPickedImage() {
    const preview = document.getElementById("image-preview");
    if (pickedPreviewURL) {
        URL.revokeObjectURL(pickedPreviewURL);
        pickedPreviewURL = null;
    }
    let src = null;
    if (pickedImage && pickedImage.blob) {
        pickedPreviewURL = URL.createObjectURL(pickedImage.blob);
        src = pickedPreviewURL;
    } else if (pickedImage && pickedImage.id) {
        src = imageURLs[pickedImage.id] || null;
    }
    preview.hidden = (src === null);
    if (src) {
        preview.src = src;
    } else {
        preview.removeAttribute("src");
    }
    document.getElementById("image-pick-text").textContent = src ? "換一張" : "從相簿選擇";
    document.getElementById("image-remove-btn").hidden = (pickedImage === null);
}

document.getElementById("image-pick-btn").addEventListener("click", function() {
    document.getElementById("image-file").click();
});

document.getElementById("image-file").addEventListener("change", async function(event) {
    const file = event.target.files[0];
    event.target.value = ""; // 清掉，下次選同一張也會觸發
    if (!file) {
        return;
    }
    const blob = await openCropper(file);
    if (blob) {
        pickedImage = { blob: blob };
        showPickedImage();
    }
});

document.getElementById("image-remove-btn").addEventListener("click", function() {
    pickedImage = null;
    showPickedImage();
});

// ===== 新增 / 編輯視窗（共用同一個視窗） =====
const dialog = document.getElementById("add-dialog");
let addingType = "habit"; // 現在要新增的是 "habit"（習慣）、"goal"（短期目標）還是 "todo"（待辦事項）
let editingId = null;     // 正在編輯哪一個項目的 id；null 代表是「新增」

// 「每週幾」的 7 個勾選框（Array.from 把它變成陣列，才能用 filter、map）
function dayChecks() {
    return Array.from(document.querySelectorAll("#day-picks input"));
}

// 全部都勾了 → 按鈕顯示「全部取消」；還有沒勾的 → 顯示「全選」
function updateSelectAllText() {
    const allChecked = dayChecks().every(function(box) { return box.checked; });
    document.getElementById("select-all-days").textContent = allChecked ? "全部取消" : "全選";
}

// 按「全選」：全部勾起來；已經全選了再按一次就全部取消
document.getElementById("select-all-days").addEventListener("click", function() {
    const allChecked = dayChecks().every(function(box) { return box.checked; });
    dayChecks().forEach(function(box) {
        box.checked = !allChecked;
    });
    updateSelectAllText();
});

// 自己一個一個按的時候，也要更新按鈕上的字
document.getElementById("day-picks").addEventListener("change", updateSelectAllText);

// type："habit" 或 "goal"
// item：要編輯的項目；不給的話就是「新增」
function openAddDialog(type, item) {
    addingType = type;
    editingId = item ? item.id : null;
    const isEdit = (item !== undefined);
    const typeName = { habit: "習慣", goal: "短期目標", todo: "待辦事項" }[type];
    const hasDates = (type === "goal" || type === "todo");

    document.getElementById("add-form").reset(); // 清空上次打的字
    toggleIconMenu(false);
    originalImage = (isEdit && item.image) ? item.image : null;
    pickedImage = originalImage ? { id: originalImage } : null;
    showPickedImage();
    document.getElementById("dialog-title").textContent = (isEdit ? "編輯" : "新增") + typeName;
    document.getElementById("submit-btn").textContent = isEdit ? "儲存" : "新增";
    document.getElementById("date-fields").hidden = !hasDates; // 長期習慣不用選日期（從新增那天開始）
    document.getElementById("end-field").hidden = !hasDates; // 只有短期目標、待辦事項有結束日期
    document.getElementById("end-label").textContent = (type === "todo") ? "期限" : "結束日期";
    document.getElementById("weekday-field").hidden = (type === "todo"); // 長期習慣、短期目標可以選每週幾
    document.getElementById("streak-field").hidden = (type === "todo"); // 待辦事項本來就不算連續打卡
    document.getElementById("input-freeze").checked = isEdit && isFrozen(item);
    if (isEdit) {
        // 編輯：把原本的內容填進去
        document.getElementById("input-name").value = item.name;
        document.getElementById("input-note").value = item.note || "";
        chooseIcon(OLD_ICON_NAMES[item.icon] || item.icon);
        if (hasDates) {
            document.getElementById("input-start").value = item.start;
            document.getElementById("input-end").value = item.end;
        }
        if (type === "goal" || type === "habit") {
            // 把原本選的星期幾勾回去（沒有 days 的舊資料 = 全部勾選）
            dayChecks().forEach(function(box) {
                box.checked = !item.days || item.days.includes(Number(box.value));
            });
            document.getElementById("input-streak").checked = countsForStreak(item);
        }
    } else {
        // 新增：用預設值
        chooseIcon({ habit: "star", goal: "target", todo: "list-todo" }[type]);

        // 預設今天開始：短期目標 21 天、待辦事項 7 天
        const start = now();
        const end = now();
        end.setDate(end.getDate() + (type === "todo" ? 6 : 20));
        document.getElementById("input-start").value = toDateKey(start);
        document.getElementById("input-end").value = toDateKey(end);
    }

    updateSelectAllText(); // 依照現在勾了幾天，顯示「全選」或「全部取消」
    dialog.showModal();
}

document.getElementById("add-form").addEventListener("submit", function(event) {
    event.preventDefault(); // 不要讓表單重新整理頁面

    const name = document.getElementById("input-name").value.trim();
    const note = document.getElementById("input-note").value.trim();
    if (name === "") {
        return;
    }

    const newItem = {
        id: "h" + Date.now(), // 用現在的時間當代號，保證不會重複
        name: name,
        note: note,
        icon: selectedIcon, // 下拉選單選的圖示
        created: toDateKey(now()) // 建立日期：今天
    };

    if (addingType === "goal" || addingType === "todo") {
        const start = document.getElementById("input-start").value;
        const end = document.getElementById("input-end").value;
        if (start === "" || end === "") {
            alert("請選擇開始和結束日期");
            return;
        }
        if (end < start) {
            alert("結束日期不能比開始日期早");
            return;
        }
        newItem.type = addingType;
        newItem.start = start;
        newItem.end = end;
    }

    if (addingType === "goal" || addingType === "habit") {
        // 收集有勾選的星期幾，例如 [1, 3, 5]
        const days = dayChecks()
            .filter(function(box) { return box.checked; })
            .map(function(box) { return Number(box.value); });
        if (days.length === 0) {
            alert("每週至少要選一天");
            return;
        }
        newItem.days = days;
        if (!document.getElementById("input-streak").checked) {
            newItem.inStreak = false; // 只有關掉才記下來；沒有這個欄位 = 算入連續打卡
        }
    }

    // 自己的圖片：新裁好的才要存；換掉或移除的話，原本那張就用不到了
    if (pickedImage && pickedImage.blob) {
        newItem.image = newImageId();
        saveImage(newItem.image, pickedImage.blob).catch(function(error) {
            console.error(error);
            alert("圖片儲存失敗：" + error.message);
        });
    } else if (pickedImage && pickedImage.id) {
        newItem.image = pickedImage.id;
    }
    if (originalImage && originalImage !== newItem.image) {
        deleteImage(originalImage).catch(function(error) { console.error(error); });
    }

    const habits = loadHabits();

    if (editingId === null) {
        habits.push(newItem); // 新增：加到清單最後面
    } else {
        // 編輯：找到原本那一個，換掉內容（id 不變，所以以前的打卡紀錄都還在）
        const index = habits.findIndex(function(h) { return h.id === editingId; });
        newItem.id = editingId;
        if (habits[index].created) {
            // 建立日期要保留，不然會變成今天（長期習慣的打卡、統計都從這天開始算）
            newItem.created = habits[index].created;
        }
        if (habits[index].done) {
            newItem.done = habits[index].done; // 待辦事項的完成日期也要保留
        }
        // 冷凍的日期和以前冷凍過的期間也要保留
        if (habits[index].frozen) {
            newItem.frozen = habits[index].frozen;
        }
        if (habits[index].frozenRanges) {
            newItem.frozenRanges = habits[index].frozenRanges;
        }
        habits[index] = newItem;
    }

    // 送入冷凍庫：打開 → 從今天開始冷凍；關掉 → 解凍
    if (document.getElementById("input-freeze").checked) {
        if (!newItem.frozen) {
            newItem.frozen = toDateKey(now());
        }
    } else {
        unfreeze(newItem);
    }

    saveHabits(habits);
    dialog.close();
    render();
});

document.getElementById("cancel-btn").addEventListener("click", function() {
    dialog.close();
});

document.getElementById("add-habit-btn").addEventListener("click", function() {
    openAddDialog("habit");
});

// 設定頁每個分類右邊的 ⊕
document.querySelectorAll("#page-settings [data-add]").forEach(function(btn) {
    btn.addEventListener("click", function() {
        openAddDialog(btn.dataset.add);
    });
});

// 設定頁 ⊕ 旁邊的 ↗：進入排序模式；再按一次（變成 ✓）就結束
document.querySelectorAll("#page-settings .sort-btn").forEach(function(btn) {
    btn.addEventListener("click", function(event) {
        // 按鈕裡的圖示會被換掉，標題列就認不出點的是按鈕，所以不讓它收合
        event.stopPropagation();
        setSorting(sortingType === btn.dataset.sort ? null : btn.dataset.sort);
    });
});

document.getElementById("add-goal-btn").addEventListener("click", function() {
    openAddDialog("goal");
});

document.getElementById("add-todo-btn").addEventListener("click", function() {
    openAddDialog("todo");
});

// ===== 日曆：上個月、下個月 =====
document.getElementById("prev-month").addEventListener("click", function() {
    calendarMonth.setMonth(calendarMonth.getMonth() - 1);
    render();
});

document.getElementById("next-month").addEventListener("click", function() {
    calendarMonth.setMonth(calendarMonth.getMonth() + 1);
    render();
});

// ===== 設定頁：主清單 ↔ 子頁面 =====
// name：要打開哪一個子頁面（data-sub 的值）；null = 回到主清單
function openSettingsSub(name) {
    document.getElementById("settings-menu").hidden = (name !== null);
    document.querySelectorAll("#page-settings .settings-sub").forEach(function(sub) {
        sub.hidden = (sub.dataset.sub !== name);
        // 關閉動畫播到一半就切換的話，直接收掉
        sub.classList.remove("pinned", "closing");
        sub.removeAttribute("style");
    });
    if (sortingType) {
        setSorting(null); // 離開子頁面就結束排序模式
    }
    window.scrollTo(0, 0);
}

document.querySelectorAll("#page-settings [data-open]").forEach(function(row) {
    row.addEventListener("click", function() {
        openSettingsSub(row.dataset.open);
    });
});

// 按 ‹：子頁面往右滑出去（由左到右），底下直接露出主清單
// 做法：先把子頁面「釘」在畫面上原本的位置（position: fixed），再把主清單顯示出來墊在下面，
// 這樣滑出去的途中，後面看到的是主清單，不會是一片黑（空白）；播完再把子頁面藏起來
// 不卡頓的重點：釘住、顯示主清單、捲回最上面這些比較花時間的事，先在這一個畫面做完，
// 等瀏覽器畫好（兩次 requestAnimationFrame）才開始滑；結束排序模式（要重畫清單和圖示）留到滑完再做
// 手機開了「減少動態效果」就不播，直接回去
document.querySelectorAll("#page-settings .back-btn").forEach(function(btn) {
    btn.addEventListener("click", function() {
        const sub = btn.closest(".settings-sub");
        if (sub.classList.contains("pinned")) {
            return; // 已經在關了，連按不要重複處理
        }
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            openSettingsSub(null);
            return;
        }
        const rect = sub.getBoundingClientRect();
        sub.style.top = rect.top + "px";
        sub.style.left = rect.left + "px";
        sub.style.width = rect.width + "px";
        sub.style.minHeight = (window.innerHeight - rect.top) + "px"; // 蓋到畫面最下面，主清單才不會先露出來
        sub.classList.add("pinned");

        document.getElementById("settings-menu").hidden = false;
        window.scrollTo(0, 0); // 子頁面是釘住的，捲回最上面也不會跟著動

        requestAnimationFrame(function() {
            requestAnimationFrame(function() {
                if (!sub.classList.contains("pinned")) {
                    return; // 這中間已經切到別的分頁了
                }
                sub.addEventListener("animationend", function() {
                    if (sub.classList.contains("closing")) { // 中途切到別的分頁就不用再做
                        openSettingsSub(null);
                    }
                }, { once: true });
                sub.classList.add("closing");
            });
        });
    });
});

// ===== 底部選單：切換頁面 =====
const PAGE_TITLES = { home: "首頁", today: "今日", calendar: "日曆", stats: "統計", settings: "設定" };

document.querySelectorAll(".tab").forEach(function(tab) {
    tab.addEventListener("click", function() {
        const page = tab.dataset.page;

        document.querySelectorAll(".tab").forEach(function(t) {
            t.classList.toggle("active", t === tab);
        });
        Object.keys(PAGE_TITLES).forEach(function(name) {
            document.getElementById("page-" + name).hidden = (name !== page);
        });
        document.getElementById("page-title").textContent = PAGE_TITLES[page];
        openSettingsSub(null); // 設定頁每次都從主清單開始（也會結束排序模式、捲回最上面）
    });
});

// ===== 統計頁：本週 / 本月 切換 =====
document.querySelectorAll(".seg-btn").forEach(function(btn) {
    btn.addEventListener("click", function() {
        statsRange = btn.dataset.range;
        document.querySelectorAll(".seg-btn").forEach(function(b) {
            b.classList.toggle("active", b === btn);
        });
        render();
    });
});

// ===== 寫筆記的視窗 =====
const noteDialog = document.getElementById("note-dialog");
let noteItemId = null;   // 正在寫哪個項目的筆記
let noteDateKey = null;  // 寫的是哪一天（打開視窗那一刻的今天，就算剛好跨過半夜也不會寫錯天）

// dayKey：要寫哪一天的筆記；沒給就是今天（日曆、打卡紀錄可以補寫以前的）
function openNoteDialog(item, dayKey) {
    noteItemId = item.id;
    noteDateKey = dayKey || toDateKey(now());
    document.getElementById("note-title").textContent = item.name;
    document.getElementById("note-date").textContent = slashDate(noteDateKey) + " 的筆記";
    document.getElementById("note-input").value = getNote(noteDateKey, item.id);
    noteDialog.showModal();
}

document.getElementById("note-form").addEventListener("submit", function(event) {
    event.preventDefault();
    setNote(noteDateKey, noteItemId, document.getElementById("note-input").value.trim());
    noteDialog.close();
    render();
});

document.getElementById("note-cancel").addEventListener("click", function() {
    noteDialog.close();
});

// ===== 備份資料：匯出 =====
document.getElementById("export-btn").addEventListener("click", function() {
    // ① 把習慣和打卡紀錄打包成一個物件，再轉成文字（縮排 2 格比較好讀）
    const data = {
        habits: loadAllHabits(), // 含垃圾桶裡的，匯入後垃圾桶和舊紀錄的名字才會在
        records: loadRecords(),
        notes: loadNotes()
    };
    const text = JSON.stringify(data, null, 2);

    // ② 把文字變成「記憶體裡的檔案」（Blob），並產生一個暫時網址指向它
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);

    // ③ 做一個看不見的下載連結，假裝點它一下
    const a = document.createElement("a");
    a.href = url;
    a.download = "打卡備份-" + toDateKey(now()) + ".json";
    document.body.appendChild(a); // 有些手機瀏覽器要放進網頁裡才能點
    a.click();
    a.remove();
    URL.revokeObjectURL(url); // 用完就釋放暫時網址
});

// ===== 備份資料：匯入 =====
const importFile = document.getElementById("import-file");

// 檢查備份檔的每一筆資料：沒問題回傳 null，有問題回傳原因（給使用者看的文字）
function findBackupProblem(data) {
    const DATE = /^\d{4}-\d{2}-\d{2}$/;
    function isPlainObject(value) {
        return typeof value === "object" && value !== null && !Array.isArray(value);
    }
    function isDateOrMissing(value) {
        return value === undefined || (typeof value === "string" && DATE.test(value));
    }
    function isStringOrMissing(value) {
        return value === undefined || typeof value === "string";
    }

    if (!isPlainObject(data) || !Array.isArray(data.habits) || !isPlainObject(data.records)) {
        return "缺少習慣清單或打卡紀錄";
    }

    // ① 習慣、短期目標、待辦事項
    const ids = [];
    for (let i = 0; i < data.habits.length; i++) {
        const item = data.habits[i];
        const where = "第 " + (i + 1) + " 個項目";
        if (!isPlainObject(item)) return where + "格式不對";
        if (typeof item.id !== "string" || item.id === "") return where + "沒有代號";
        if (ids.includes(item.id)) return where + "的代號重複了";
        ids.push(item.id);
        if (typeof item.name !== "string") return where + "沒有名稱";
        if (!isStringOrMissing(item.note) || !isStringOrMissing(item.icon)) return where + "的說明或圖示格式不對";
        if (item.image !== undefined && !(typeof item.image === "string" && /^img_\d+$/.test(item.image))) {
            return where + "的圖片代號格式不對";
        }
        if (item.type !== undefined && item.type !== "goal" && item.type !== "todo") return where + "的種類不對";
        if (![item.created, item.start, item.end, item.done, item.deleted, item.frozen].every(isDateOrMissing)) {
            return where + "的日期格式不對";
        }
        if ((item.type === "goal" || item.type === "todo") && (item.start === undefined || item.end === undefined)) {
            return where + "缺少開始或結束日期";
        }
        if (item.days !== undefined && !(Array.isArray(item.days) && item.days.every(function(d) {
            return Number.isInteger(d) && d >= 0 && d <= 6;
        }))) {
            return where + "的星期幾格式不對";
        }
        if (item.inStreak !== undefined && typeof item.inStreak !== "boolean") return where + "的連續打卡設定不對";
        if (item.frozenRanges !== undefined && !(Array.isArray(item.frozenRanges) && item.frozenRanges.every(function(r) {
            return isPlainObject(r) && DATE.test(r.from) && DATE.test(r.to);
        }))) {
            return where + "的冷凍期間格式不對";
        }
    }

    // ② 打卡紀錄：{ "2026-11-08": ["read", "sport"] }
    for (const key of Object.keys(data.records)) {
        const list = data.records[key];
        if (!DATE.test(key)) return "打卡紀錄裡有不是日期的資料（" + key + "）";
        if (!Array.isArray(list) || !list.every(function(id) { return typeof id === "string"; })) {
            return key + " 的打卡紀錄格式不對";
        }
    }

    // ③ 筆記（舊的備份檔沒有，可以省略）：{ "2026-11-12": { "h123": "文字" } }
    if (data.notes !== undefined) {
        if (!isPlainObject(data.notes)) return "筆記格式不對";
        for (const key of Object.keys(data.notes)) {
            const day = data.notes[key];
            if (!DATE.test(key)) return "筆記裡有不是日期的資料（" + key + "）";
            if (!isPlainObject(day) || !Object.values(day).every(function(text) { return typeof text === "string"; })) {
                return key + " 的筆記格式不對";
            }
        }
    }
    return null;
}

// 按「匯入資料」→ 幫忙點藏起來的選擇檔案元件
document.getElementById("import-btn").addEventListener("click", function() {
    importFile.click();
});

// 選好檔案之後
importFile.addEventListener("change", function() {
    const file = importFile.files[0];
    if (!file) {
        return; // 使用者按了取消
    }

    // FileReader：用來讀取使用者選的檔案內容
    const reader = new FileReader();

    // 讀完之後會執行這裡（讀檔需要時間，所以不是馬上就有結果）
    reader.onload = function() {
        let data;
        try {
            data = JSON.parse(reader.result);
        } catch (error) {
            alert("這個檔案不是正確的備份檔，無法匯入。");
            return;
        }

        // 檢查內容是不是我們匯出的格式（每一筆都要檢查，壞掉的資料匯入後會同步到雲端、蓋掉所有裝置）
        const problem = findBackupProblem(data);
        if (problem !== null) {
            alert("這個檔案不是正確的打卡備份檔，無法匯入。\n\n原因：" + problem);
            return;
        }

        if (confirm("匯入會覆蓋目前所有的習慣、打卡紀錄和筆記，確定要匯入嗎？")) {
            // 直接整份覆蓋（用 saveHabits 會把這台裝置垃圾桶裡的項目混進來）
            localStorage.setItem("habits", JSON.stringify(data.habits));
            saveRecords(data.records);
            // 舊的備份檔沒有筆記，就清成空的
            saveNotes(data.notes || {});
            render();
            alert("匯入完成！");
        }
    };

    reader.readAsText(file);

    // 清空選擇，這樣下次選同一個檔案也會觸發 change
    importFile.value = "";
});

// 手機上 App 常常一直開著不關，切回來時重新畫一次，跨過半夜就會自動變成新的一天
document.addEventListener("visibilitychange", function() {
    if (document.visibilityState === "visible") {
        render();
    }
});

// 以前新增的習慣沒有建立日期：用「第一次打卡那天」補上，從沒打過卡就用今天
function fillCreatedDates() {
    const habits = loadHabits();
    const records = loadRecords();
    const days = Object.keys(records).sort(); // 由舊到新排好
    let changed = false;

    habits.forEach(function(habit) {
        if (isGoal(habit) || habit.created) {
            return;
        }
        const firstDay = days.find(function(key) {
            return records[key].includes(habit.id);
        });
        habit.created = firstDay || toDateKey(now());
        changed = true;
    });

    if (changed) {
        saveHabits(habits);
    }
}

// ===== 可收合的區塊 =====
// 哪些區塊收起來了記在這台裝置（localStorage 的 collapsedSections），不會同步到雲端
// 例如 ["today-goal", "manage-todo"]；讀不到（例如無痕模式）就當作全部展開
function loadCollapsed() {
    try {
        const saved = JSON.parse(localStorage.getItem("collapsedSections"));
        return Array.isArray(saved) ? saved : [];
    } catch (error) {
        return [];
    }
}

function saveCollapsed(list) {
    try {
        localStorage.setItem("collapsedSections", JSON.stringify(list));
    } catch (error) {
        // 存不了也沒關係，只是下次打開會恢復展開
    }
}

function setCollapsed(head, collapsed) {
    head.classList.toggle("collapsed", collapsed);
    const btn = head.querySelector(".collapse-btn");
    const title = head.querySelector("h2").textContent;
    btn.setAttribute("aria-expanded", collapsed ? "false" : "true");
    btn.setAttribute("aria-label", (collapsed ? "展開" : "收合") + title);
}

document.querySelectorAll(".section-head.collapsible").forEach(function(head) {
    const key = head.dataset.collapse;
    setCollapsed(head, loadCollapsed().includes(key));

    head.addEventListener("click", function(event) {
        // 點到 ⊕（新增）就交給它自己處理，不要順便收合
        const button = event.target.closest("button");
        if (button && !button.classList.contains("collapse-btn")) {
            return;
        }
        const collapsed = !head.classList.contains("collapsed");
        setCollapsed(head, collapsed);
        const list = loadCollapsed().filter(function(k) { return k !== key; });
        if (collapsed) {
            list.push(key);
        }
        saveCollapsed(list);
    });
});

// ===== 開始 =====
migrateOldData();
removeUnknownRecords();
fillCreatedDates();
render();
imagesLoaded.then(render); // 自己的圖片讀出來之後再畫一次（讀圖片要一點時間，先用圖示頂著）
document.getElementById("app-version").textContent = "版本 v" + APP_VERSION;
